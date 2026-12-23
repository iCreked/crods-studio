/**
 * Builds the HTML document that runs a generated scene inside a sandboxed
 * iframe on the canvas card or in the fullscreen player.
 *
 * It injects two things:
 *
 * 1) Runtime error monitoring (`window.onerror`, `unhandledrejection`,
 *    React/Babel console errors) reported back to the host.
 *
 * 2) A controllable timeline bridge. The scene is *frozen at 00:00* on load and
 *    only moves when the host says so:
 *      - `performance.now()` / `Date.now()` are served from a virtual clock
 *      - `requestAnimationFrame`, `setTimeout` and `setInterval` are driven by
 *        that clock (paused = frozen, seek = jump, catch-up timers fire once)
 *      - GSAP's global timeline and every Web/CSS animation are seeked/paused
 *      - the attached voiceover (`options.audioUrl`) plays/pauses/seeks with it
 *
 * Host -> iframe commands (`source: 'ai-canvas-host'`):
 *   PLAYER_PLAY | PLAYER_PAUSE | PLAYER_SEEK {timeSec} | PLAYER_RESTART
 *   PLAYER_VOLUME {volume, muted}
 * iframe -> host (`source: 'ai-canvas-runtime'`):
 *   PLAYER_STATE {currentTime, duration, isPlaying} | RUNTIME_ERROR
 */
export interface SandboxedSceneOptions {
  autoPlay?: boolean;
  defaultDuration?: number;
  /** Authoritative duration (from AI durationSec, prompt, or wired audio). */
  explicitDuration?: number;
  /** Attached TTS voiceover; played in sync with the scene when provided. */
  audioUrl?: string;
  /** When true, silences any <audio> tags embedded inside scene HTML (host handles wired audio tracks). */
  muteEmbeddedAudio?: boolean;
  /** Initial voiceover volume (0..1). */
  audioVolume?: number;
  audioMuted?: boolean;
}

function sanitizeSceneHtmlForIframe(rawCode: string): string {
  let code = (rawCode || '').trim();
  if (!code) return '';

  // Strip stray markdown fences if stored verbatim
  const fenceMatch = /^```(?:html|htm)?\s*\r?\n([\s\S]*?)```\s*$/i.exec(code);
  if (fenceMatch) {
    code = fenceMatch[1].trim();
  }

  // Recover JSON-wrapped {"code": "..."} if ever passed raw
  if (code.startsWith('{') && /"code"\s*:/.test(code)) {
    try {
      const parsed = JSON.parse(code) as { code?: unknown };
      if (typeof parsed.code === 'string' && parsed.code.trim()) {
        code = parsed.code.trim();
      }
    } catch {
      // Fall through to HTML check below
    }
  }

  // Unescape double-escaped JSON string payloads (literal \n and \" with no real newlines)
  if ((/\\n/.test(code) || /\\"/.test(code)) && !code.includes('\n')) {
    code = code
      .replace(/\\r\\n/g, '\n')
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, '\n')
      .replace(/\\t/g, '\t')
      .replace(/\\"/g, '"')
      .replace(/\\\//g, '/')
      .replace(/\\\\/g, '\\');
  }

  // Decode HTML-entity-encoded documents if returned escaped
  if (/^&lt;(?:!doctype|html)/i.test(code)) {
    code = code
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&');
  }

  // Normalize stale localhost/127.0.0.1 ports from backups so local media loads on any active port
  code = code.replace(
    /https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(\/api\/(?:media|images|renders|audio|files)(?:[/?#][^\s"'`<>]*)?)/gi,
    '$1'
  );

  return code.trim();
}

export function buildSandboxedSceneHtml(
  rawCode: string,
  cardId: string,
  options?: SandboxedSceneOptions
): string {
  const autoPlay = options?.autoPlay ?? false;
  const defaultDuration = options?.defaultDuration ?? 15;
  const explicitDuration =
    typeof options?.explicitDuration === 'number' &&
    Number.isFinite(options.explicitDuration) &&
    options.explicitDuration > 0
      ? options.explicitDuration
      : 0;
  const audioUrl = (options?.audioUrl ?? '').trim();
  const muteEmbeddedAudio = options?.muteEmbeddedAudio ? 'true' : 'false';
  const audioVolume = Math.max(0, Math.min(1, options?.audioVolume ?? 0.5));
  const audioMuted = options?.audioMuted ? 'true' : 'false';
  const trimmed = sanitizeSceneHtmlForIframe(rawCode);
  const hasHtmlShell = /<!doctype|<html/i.test(trimmed);

  const normalizedHtml = hasHtmlShell
    ? trimmed
    : `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <style>html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:#0c0d12;color:#f4f4f5;font-family:system-ui,sans-serif;}</style>
</head>
<body>
${trimmed}
</body>
</html>`;

  const safeCardId = JSON.stringify(cardId);
  const safeAudioUrl = JSON.stringify(audioUrl);

  const bridgeScript = `
<script>
(function() {
  if (window.__AI_CANVAS_BRIDGE__) return;
  window.__AI_CANVAS_BRIDGE__ = true;

  var CARD_ID = ${safeCardId};
  var DEFAULT_DURATION = ${defaultDuration};
  var EXPLICIT_DURATION = ${explicitDuration};
  var VOICEOVER_URL = ${safeAudioUrl};
  var MUTE_EMBEDDED_AUDIO = ${muteEmbeddedAudio};
  var INITIAL_VOLUME = ${audioVolume};
  var INITIAL_MUTED = ${audioMuted};

  // ---- controllable timeline state -------------------------------------
  var isPlaying = ${autoPlay ? 'true' : 'false'};
  var currentTime = 0;            // seconds, the scene's own clock
  var duration = EXPLICIT_DURATION > 0 ? EXPLICIT_DURATION : DEFAULT_DURATION;
  var virtualNow = 0;             // ms, what performance.now() returns
  var realAnchor = 0;             // real ms when the virtual clock was anchored
  var virtualBase = 0;            // virtual ms at that anchor
  var currentVolume = INITIAL_VOLUME;
  var isMuted = INITIAL_MUTED;
  var gsapConfigured = false;
  var voiceoverEl = null;
  var voiceoverApplied = false;
  var pendingSeekTime = null;
  var playRafId = null;
  var pumpCount = 0;
  var triggeredEvents = new Set();
  var lastNotifiedTime = -1;
  var inSetTime = false;
  var audioContextEntries = [];
  var activeSources = [];
  var recentSourceSignatures = Object.create(null);
  var MAX_ACTIVE_SOURCES = 4;
  var MAX_SOURCE_LIFETIME_MS = 1200;
  var REPEAT_DEBOUNCE_MS = 150;

  // Keep the real timing primitives: the play loop must keep running while
  // the scene's own clock is frozen.
  var REAL_PERF_NOW = window.performance && window.performance.now
    ? window.performance.now.bind(window.performance)
    : function() { return Date.now(); };
  var realSetTimeout = window.setTimeout.bind(window);
  var realClearTimeout = window.clearTimeout.bind(window);
  var realSetInterval = window.setInterval.bind(window);
  var realRequestAnimationFrame = window.requestAnimationFrame
    ? window.requestAnimationFrame.bind(window)
    : function(cb) { return realSetTimeout(function() { cb(REAL_PERF_NOW()); }, 16); };
  var realCancelAnimationFrame = window.cancelAnimationFrame
    ? window.cancelAnimationFrame.bind(window)
    : function(id) { realClearTimeout(id); };
  var realDateNow = Date.now;
  var epochBase = realDateNow() - 0;

  // ---- Web Audio API tracking, anti-spam & strict pause silencing --------
  function cleanupSourceEntry(entry) {
    if (!entry || entry.cleaned) return;
    entry.cleaned = true;
    if (entry.timerId !== null) {
      try { realClearTimeout(entry.timerId); } catch (_) {}
      entry.timerId = null;
    }
    var idx = activeSources.indexOf(entry);
    if (idx !== -1) activeSources.splice(idx, 1);
    if (entry.started) {
      try { entry.stopRaw(); } catch (_) {}
    }
    try {
      if (entry.node && typeof entry.node.disconnect === 'function') {
        entry.node.disconnect();
      }
    } catch (_) {}
  }

  function stopAllActiveSources() {
    while (activeSources.length > 0) {
      cleanupSourceEntry(activeSources[0]);
    }
    recentSourceSignatures = Object.create(null);
  }

  function findContextEntry(ctx) {
    for (var i = 0; i < audioContextEntries.length; i++) {
      if (audioContextEntries[i].ctx === ctx) return audioContextEntries[i];
    }
    return null;
  }

  function resumeEntry(entry) {
    if (!entry || !entry.ctx || !isPlaying) return;
    if (entry.ctx.state === 'running' || entry.ctx.state === 'closed') return;
    try {
      var rp = entry.rawResume();
      if (rp && typeof rp.catch === 'function') rp.catch(function() {});
    } catch (_) {}
  }

  function suspendEntry(entry) {
    if (!entry || !entry.ctx) return;
    if (entry.ctx.state === 'suspended' || entry.ctx.state === 'closed') return;
    try {
      var sp = entry.rawSuspend();
      if (sp && typeof sp.catch === 'function') sp.catch(function() {});
    } catch (_) {}
  }

  function wrapSourceNode(node, kind) {
    if (!node || node.__aiCanvasWrapped) return node;
    node.__aiCanvasWrapped = true;
    var stopRaw = typeof node.stop === 'function' ? node.stop.bind(node) : function() {};
    var startRaw = typeof node.start === 'function' ? node.start.bind(node) : function() {};
    var entry = {
      node: node,
      stopRaw: stopRaw,
      timerId: null,
      started: false,
      suppressed: false,
      cleaned: false
    };

    if (kind === 'osc' && node.frequency && typeof node.frequency.setValueAtTime === 'function') {
      var origSetVal = node.frequency.setValueAtTime.bind(node.frequency);
      node.frequency.setValueAtTime = function(value, startTime) {
        node.__aiInitFreq = Number(value) || 0;
        return origSetVal(value, startTime);
      };
    }

    node.start = function() {
      if (entry.started || entry.suppressed || entry.cleaned) return;
      // Paused / background cards must stay completely silent.
      if (!isPlaying) {
        entry.suppressed = true;
        try { node.disconnect(); } catch (_) {}
        return;
      }

      var nowMs = REAL_PERF_NOW();
      var sig;
      if (kind === 'osc') {
        var freq = (typeof node.__aiInitFreq === 'number' && isFinite(node.__aiInitFreq))
          ? node.__aiInitFreq
          : ((node.frequency && isFinite(node.frequency.value)) ? node.frequency.value : 0);
        sig = 'osc:' + String(node.type || 'sine') + ':' + (Math.round(freq / 10) * 10);
      } else {
        var bufLen = node.buffer && node.buffer.length ? Math.round(node.buffer.length / 200) : 0;
        sig = 'buf:' + bufLen;
      }

      // Anti-spam debounce: drop duplicate re-triggers of the same sound inside 150ms.
      var lastSigAt = recentSourceSignatures[sig];
      if (typeof lastSigAt === 'number' && (nowMs - lastSigAt) < REPEAT_DEBOUNCE_MS) {
        entry.suppressed = true;
        try { node.disconnect(); } catch (_) {}
        return;
      }
      recentSourceSignatures[sig] = nowMs;

      // Hard voice cap: keep at most MAX_ACTIVE_SOURCES (4) concurrent nodes.
      while (activeSources.length >= MAX_ACTIVE_SOURCES) {
        cleanupSourceEntry(activeSources[0]);
      }

      entry.started = true;
      activeSources.push(entry);

      if (typeof node.addEventListener === 'function') {
        try {
          node.addEventListener('ended', function() { cleanupSourceEntry(entry); }, { once: true });
        } catch (_) {}
      }

      // Mandatory failsafe: stop & disconnect every oscillator/buffer after 1.2s max.
      entry.timerId = realSetTimeout(function() {
        cleanupSourceEntry(entry);
      }, MAX_SOURCE_LIFETIME_MS);

      try {
        return startRaw.apply(node, arguments);
      } catch (_) {
        cleanupSourceEntry(entry);
      }
    };

    node.stop = function() {
      if (entry.suppressed || entry.cleaned || !entry.started) return;
      var hasFutureWhen = arguments.length > 0 && isFinite(Number(arguments[0])) &&
        node.context && Number(arguments[0]) > node.context.currentTime + 0.02;
      if (hasFutureWhen) {
        var maxAllowed = node.context.currentTime + (MAX_SOURCE_LIFETIME_MS / 1000);
        var clampedWhen = Math.min(Number(arguments[0]), maxAllowed);
        try {
          return stopRaw(clampedWhen);
        } catch (_) {
          cleanupSourceEntry(entry);
        }
      } else {
        try {
          stopRaw.apply(node, arguments);
        } catch (_) {}
        cleanupSourceEntry(entry);
      }
    };

    return node;
  }

  function trackAudioContext(ctx) {
    if (!ctx || typeof ctx.resume !== 'function') return ctx;
    var existing = findContextEntry(ctx);
    if (existing) {
      if (isPlaying) resumeEntry(existing);
      else suspendEntry(existing);
      return ctx;
    }

    var rawResume = ctx.resume.bind(ctx);
    var rawSuspend = typeof ctx.suspend === 'function'
      ? ctx.suspend.bind(ctx)
      : function() { return Promise.resolve(); };
    var entry = { ctx: ctx, rawResume: rawResume, rawSuspend: rawSuspend };
    audioContextEntries.push(entry);

    // Block scene code from waking its own AudioContext while the card is paused.
    try {
      ctx.resume = function() {
        if (!isPlaying) {
          suspendEntry(entry);
          return Promise.resolve();
        }
        return rawResume();
      };
    } catch (_) {}

    if (typeof ctx.createOscillator === 'function') {
      var origCreateOsc = ctx.createOscillator.bind(ctx);
      try {
        ctx.createOscillator = function() {
          return wrapSourceNode(origCreateOsc(), 'osc');
        };
      } catch (_) {}
    }

    if (typeof ctx.createBufferSource === 'function') {
      var origCreateBuf = ctx.createBufferSource.bind(ctx);
      try {
        ctx.createBufferSource = function() {
          return wrapSourceNode(origCreateBuf(), 'buf');
        };
      } catch (_) {}
    }

    if (isPlaying) {
      resumeEntry(entry);
    } else {
      suspendEntry(entry);
    }
    return ctx;
  }

  function scanGlobalAudioContexts() {
    try {
      var globalCtxKeys = ['audioCtx', 'audioContext', '__audioCtx', '__audioContext', 'sfxCtx', 'actx', 'ctx'];
      for (var k = 0; k < globalCtxKeys.length; k++) {
        var gCtx = window[globalCtxKeys[k]];
        if (gCtx && typeof gCtx.resume === 'function' && typeof gCtx.createGain === 'function') {
          trackAudioContext(gCtx);
        }
      }
    } catch (_) {}
    try {
      var sa = window.__sceneAudio;
      if (sa) {
        if (sa.ctx) trackAudioContext(sa.ctx);
        if (sa.context) trackAudioContext(sa.context);
        if (sa.audioCtx) trackAudioContext(sa.audioCtx);
      }
    } catch (_) {}
  }

  function resumeAllAudioContexts() {
    if (!isPlaying) return;
    scanGlobalAudioContexts();
    for (var i = 0; i < audioContextEntries.length; i++) {
      resumeEntry(audioContextEntries[i]);
    }
    try {
      var sa = window.__sceneAudio;
      if (sa) {
        if (typeof sa.resume === 'function') sa.resume();
        if (typeof sa.unlock === 'function') sa.unlock();
      }
    } catch (_) {}
  }

  function suspendAllAudioContexts() {
    stopAllActiveSources();
    scanGlobalAudioContexts();
    for (var i = 0; i < audioContextEntries.length; i++) {
      suspendEntry(audioContextEntries[i]);
    }
    try {
      var sa = window.__sceneAudio;
      if (sa && typeof sa.suspend === 'function') sa.suspend();
    } catch (_) {}
  }

  function wrapAudioContextCtor(name) {
    var Native = window[name];
    if (typeof Native !== 'function') return;
    try {
      var Wrapped = function(options) {
        var instance;
        if (typeof Reflect !== 'undefined' && typeof Reflect.construct === 'function') {
          instance = Reflect.construct(Native, arguments, Native);
        } else {
          instance = arguments.length > 0 ? new Native(options) : new Native();
        }
        return trackAudioContext(instance);
      };
      Wrapped.prototype = Native.prototype;
      try {
        Object.setPrototypeOf(Wrapped, Native);
      } catch (_) {}
      window[name] = Wrapped;
    } catch (_) {}
  }
  wrapAudioContextCtor('AudioContext');
  wrapAudioContextCtor('webkitAudioContext');

  window.__resumeAllAudioContexts = resumeAllAudioContexts;
  window.__suspendAllAudioContexts = suspendAllAudioContexts;
  window.__triggeredEvents = triggeredEvents;

  // Unlock AudioContext on direct user interaction ONLY while playing.
  ['pointerdown', 'mousedown', 'click', 'touchstart', 'keydown'].forEach(function(evtName) {
    try {
      window.addEventListener(evtName, function() {
        if (isPlaying) resumeAllAudioContexts();
      }, { capture: true, passive: true });
    } catch (_) {}
  });

  function postToHost(type, payload) {
    try {
      window.parent.postMessage(Object.assign({
        source: 'ai-canvas-runtime',
        cardId: CARD_ID,
        type: type
      }, payload || {}), '*');
    } catch (_) {}
  }

  function reportError(message, detail) {
    postToHost('RUNTIME_ERROR', {
      message: String(message || 'Ошибка выполнения сцены'),
      detail: detail ? String(detail) : ''
    });
  }

  // ---- virtual clock: replaces performance.now / Date.now ---------------
  try {
    if (window.performance && typeof window.performance.now === 'function') {
      window.performance.now = function() { return virtualNow; };
    }
  } catch (_) {}

  try {
    Date.now = function() { return epochBase + virtualNow; };
  } catch (_) {}

  function advanceVirtualClock() {
    virtualNow = virtualBase + (REAL_PERF_NOW() - realAnchor);
  }

  function setVirtualNow(ms) {
    virtualNow = ms;
    virtualBase = ms;
    realAnchor = REAL_PERF_NOW();
  }

  // ---- timers on the virtual clock --------------------------------------
  var timers = Object.create(null);
  var nextTimerId = 1;

  function scheduleTimer(cb, delay, args, repeating) {
    var id = nextTimerId++;
    var wait = Number(delay);
    if (!isFinite(wait) || wait < 0) wait = 0;
    timers[id] = {
      cb: cb,
      args: args,
      at: virtualNow + wait,
      every: repeating ? Math.max(1, wait) : 0
    };
    return id;
  }

  function clearTimer(id) {
    if (id !== undefined && id !== null) delete timers[id];
  }

  window.setTimeout = function(cb, delay) {
    return scheduleTimer(cb, delay, Array.prototype.slice.call(arguments, 2), false);
  };
  window.setInterval = function(cb, delay) {
    return scheduleTimer(cb, delay, Array.prototype.slice.call(arguments, 2), true);
  };
  window.clearTimeout = clearTimer;
  window.clearInterval = clearTimer;

  /** Runs every timer whose virtual deadline has passed (catch-up on seek). */
  function flushDueTimers() {
    var guard = 0;
    for (;;) {
      var dueId = null;
      var dueAt = Infinity;
      for (var id in timers) {
        var t = timers[id];
        if (t.at <= virtualNow && t.at < dueAt) { dueAt = t.at; dueId = id; }
      }
      if (dueId === null) break;
      if (guard++ > 4000) break; // never let a runaway interval lock the thread
      var timer = timers[dueId];
      if (timer.every > 0) {
        // A repeating timer fires once per elapsed period, never in a burst.
        timer.at = timer.at + timer.every;
        if (timer.at <= virtualNow) {
          var periods = Math.floor((virtualNow - timer.at) / timer.every) + 1;
          timer.at += periods * timer.every;
        }
      } else {
        delete timers[dueId];
      }
      try {
        if (typeof timer.cb === 'function') timer.cb.apply(null, timer.args);
        else if (typeof timer.cb === 'string') (0, eval)(timer.cb);
      } catch (err) {
        reportError(err && err.message ? err.message : String(err), err && err.stack ? err.stack : '');
      }
    }
  }

  // ---- requestAnimationFrame on the virtual clock ------------------------
  var rafCallbacks = Object.create(null);
  var nextRafId = 1;

  window.requestAnimationFrame = function(cb) {
    var id = nextRafId++;
    rafCallbacks[id] = cb;
    return id;
  };
  window.cancelAnimationFrame = function(id) {
    if (id !== undefined && id !== null) delete rafCallbacks[id];
  };

  function flushAnimationFrame() {
    var ids = [];
    for (var id in rafCallbacks) ids.push(id);
    for (var i = 0; i < ids.length; i++) {
      var cb = rafCallbacks[ids[i]];
      delete rafCallbacks[ids[i]];
      try {
        if (typeof cb === 'function') cb(virtualNow);
      } catch (err) {
        reportError(err && err.message ? err.message : String(err), err && err.stack ? err.stack : '');
      }
    }
  }

  window.addEventListener('error', function(event) {
    var msg = event.message || 'Неизвестная ошибка скрипта';
    var loc = event.lineno ? (' (строка ' + event.lineno + (event.colno ? ':' + event.colno : '') + ')') : '';
    var stack = event.error && event.error.stack ? event.error.stack : '';
    reportError(msg + loc, stack);
  });

  window.addEventListener('unhandledrejection', function(event) {
    var reason = event.reason;
    var msg = reason && reason.message ? reason.message : String(reason || 'Unhandled Promise Rejection');
    var stack = reason && reason.stack ? reason.stack : '';
    reportError(msg, stack);
  });

  var origConsoleError = console.error;
  console.error = function() {
    origConsoleError.apply(console, arguments);
    try {
      var text = Array.prototype.slice.call(arguments).map(function(a) {
        return typeof a === 'object' ? (a && a.message ? a.message : JSON.stringify(a)) : String(a);
      }).join(' ');
      if (/SyntaxError|ReferenceError|TypeError|Babel|Uncaught|Minified React error/i.test(text)) {
        reportError(text.slice(0, 360), text);
      }
    } catch (_) {}
  };

  // ---- media / animation plumbing ---------------------------------------
  function ensureGsapPersistent() {
    try {
      if (window.gsap && window.gsap.globalTimeline && !gsapConfigured) {
        window.gsap.globalTimeline.autoRemoveChildren = false;
        gsapConfigured = true;
      }
    } catch (_) {}
  }

  function collectMedia() {
    try {
      var all = document.querySelectorAll('video, audio');
      var list = [];
      for (var i = 0; i < all.length; i++) {
        // Ignore elements without a usable source: setting currentTime on them
        // throws and would abort the sync loop.
        if (all[i].currentSrc || all[i].src) list.push(all[i]);
      }
      return list;
    } catch (_) {
      return [];
    }
  }

  function applyVolume() {
    try {
      var els = collectMedia();
      for (var i = 0; i < els.length; i++) {
        if (MUTE_EMBEDDED_AUDIO && els[i].tagName === 'AUDIO' && els[i] !== voiceoverEl) {
          els[i].volume = 0;
          els[i].muted = true;
          try { els[i].pause(); } catch (_) {}
          continue;
        }
        els[i].volume = Math.max(0, Math.min(1, currentVolume));
        els[i].muted = isMuted;
      }
    } catch (_) {}
  }

  /**
   * Injects the voiceover attached via the card's orange Audio pin.
   * When an explicit VOICEOVER_URL is wired, it is authoritative: any broken or
   * stale <audio> element shipped inside the scene HTML is silenced so the
   * preview strictly matches what the orange pin renders into .mp4.
   */
  function ensureVoiceoverElement() {
    if (!VOICEOVER_URL || voiceoverEl) return;
    try {
      var existing = document.querySelectorAll('audio');
      for (var j = 0; j < existing.length; j++) {
        var other = existing[j];
        if (other.id === '__ai_canvas_voiceover') continue;
        try {
          other.pause();
          other.muted = true;
          other.volume = 0;
        } catch (_) {}
      }
      var el = document.createElement('audio');
      el.id = '__ai_canvas_voiceover';
      el.setAttribute('playsinline', '');
      el.setAttribute('preload', 'auto');
      el.src = VOICEOVER_URL;
      el.style.display = 'none';
      var onReady = function() {
        applyVolume();
        if (pendingSeekTime !== null) {
          try {
            var d = el.duration;
            var target = isFinite(d) && d > 0 ? Math.min(pendingSeekTime, Math.max(0, d - 0.02)) : pendingSeekTime;
            el.currentTime = target;
            pendingSeekTime = null;
          } catch (_) {}
        }
        if (isPlaying) {
          try {
            var p = el.play();
            if (p && p.catch) p.catch(function() {});
          } catch (_) {}
        }
      };
      el.addEventListener('loadedmetadata', onReady);
      el.addEventListener('canplay', onReady);
      (document.body || document.documentElement).appendChild(el);
      voiceoverEl = el;
      voiceoverApplied = true;
    } catch (_) {}
  }

  function computeDuration() {
    ensureGsapPersistent();
    if (EXPLICIT_DURATION > 0) {
      var explicitMax = EXPLICIT_DURATION;
      try {
        var evids = collectMedia();
        for (var ei = 0; ei < evids.length; ei++) {
          if (isFinite(evids[ei].duration) && evids[ei].duration > explicitMax) {
            explicitMax = evids[ei].duration;
          }
        }
      } catch (_) {}
      return Math.max(1, Math.min(3600, explicitMax));
    }
    var maxD = DEFAULT_DURATION;
    try {
      if (isFinite(window.__sceneDuration) && window.__sceneDuration > 0 && window.__sceneDuration < 3600) {
        maxD = window.__sceneDuration;
      } else {
        if (window.gsap && window.gsap.globalTimeline) {
          var gd = window.gsap.globalTimeline.totalDuration();
          if (isFinite(gd) && gd > maxD && gd < 3600) maxD = gd;
        }
        var vids = collectMedia();
        for (var i = 0; i < vids.length; i++) {
          if (isFinite(vids[i].duration) && vids[i].duration > maxD) {
            maxD = vids[i].duration;
          }
        }
      }
    } catch (_) {}
    return Math.max(1, Math.min(3600, maxD));
  }

  /** Freezes every Web/CSS animation at tSec (and mirrors it onto inline style). */
  function applyAnimationsAt(tSec, playing) {
    try {
      if (document.getAnimations) {
        var anims = document.getAnimations();
        for (var i = 0; i < anims.length; i++) {
          var anim = anims[i];
          if (!anim) continue;
          try {
            anim.currentTime = tSec * 1000;
          } catch (_) {}
          try { if (playing) anim.play(); else anim.pause(); } catch (_) {}
        }
      }
    } catch (_) {}

    // Belt and braces for engines that report a CSS animation through
    // getAnimations but still paint it running.
    try {
      var nodes = document.querySelectorAll('*');
      for (var n = 0; n < nodes.length; n++) {
        var st = nodes[n].style;
        if (st && (st.animationName || st.animationDuration)) {
          st.animationPlayState = playing ? 'running' : 'paused';
        }
      }
    } catch (_) {}
  }

  function applyMediaAt(tSec, playing) {
    var media = collectMedia();
    for (var i = 0; i < media.length; i++) {
      var m = media[i];
      if ((voiceoverEl || MUTE_EMBEDDED_AUDIO) && m !== voiceoverEl && m.tagName === 'AUDIO') {
        try { m.pause(); m.muted = true; m.volume = 0; } catch (_) {}
        continue;
      }
      try {
        if (m.readyState < 1) {
          if (m === voiceoverEl) pendingSeekTime = tSec;
        } else {
          var d = m.duration;
          var target = isFinite(d) && d > 0 ? Math.min(tSec, Math.max(0, d - 0.02)) : tSec;
          if (!isFinite(m.currentTime) || Math.abs(m.currentTime - target) > 0.05) {
            m.currentTime = target;
          }
          if (m === voiceoverEl) pendingSeekTime = null;
        }
      } catch (_) {
        if (m === voiceoverEl) pendingSeekTime = tSec;
      }
      applyVolume();
      try {
        if (playing) {
          if (m === voiceoverEl && isFinite(m.duration) && m.duration > 0 && tSec >= m.duration - 0.05) {
            m.pause();
          } else {
            var pr = m.play();
            if (pr && pr.catch) pr.catch(function() {});
          }
        } else {
          m.pause();
        }
      } catch (_) {}
    }
  }

  function resetTriggeredEvents() {
    triggeredEvents.clear();
    recentSourceSignatures = Object.create(null);
    lastNotifiedTime = -1;
  }

  /**
   * Unified timeline & SFX tick called identically on SEEK and on every
   * requestAnimationFrame during PLAY. Fires each SFX cue STRICTLY ONCE
   * on edge crossing (prevTime < eventTime && currentTime >= eventTime).
   */
  function notifySceneTimeline(tSec, isExplicitSeek) {
    if (inSetTime) return;
    var safeT = Math.max(0, Number(tSec) || 0);
    if (!isExplicitSeek && lastNotifiedTime >= 0 && Math.abs(safeT - lastNotifiedTime) < 0.001) {
      return;
    }
    var prevTime = lastNotifiedTime;
    if (prevTime >= 0 && safeT < prevTime - 0.05) {
      triggeredEvents.clear();
      recentSourceSignatures = Object.create(null);
    }
    lastNotifiedTime = safeT;
    inSetTime = true;

    try {
      if (typeof window.__setTime === 'function') {
        window.__setTime(safeT);
      }
    } catch (_) {}

    try {
      var sceneAudio = window.__sceneAudio;
      if (sceneAudio) {
        if (typeof sceneAudio.update === 'function') {
          sceneAudio.update(safeT);
        } else if (typeof sceneAudio.onTime === 'function') {
          sceneAudio.onTime(safeT);
        }
        if (isExplicitSeek && typeof sceneAudio.seek === 'function') {
          sceneAudio.seek(safeT);
        }
      }
    } catch (_) {}

    if (isPlaying && !isExplicitSeek) {
      try {
        var cueList = window.__sfxEvents || window.__audioEvents;
        if (Array.isArray(cueList)) {
          for (var ci = 0; ci < cueList.length; ci++) {
            var cue = cueList[ci];
            if (!cue || (typeof cue.fn !== 'function' && typeof cue.play !== 'function')) continue;
            var rawTime = cue.time !== undefined ? cue.time : (cue.at !== undefined ? cue.at : cue.sec);
            var cueTime = Number(rawTime);
            if (!isFinite(cueTime)) continue;
            var baseId = cue.id !== undefined ? cue.id : (cue.name || ci);
            var cueId = String(baseId) + '@' + cueTime.toFixed(2);
            var crossedNow = prevTime < 0
              ? (cueTime === 0 && safeT >= 0 && safeT < 0.08)
              : (prevTime < cueTime && safeT >= cueTime);
            if (crossedNow && !triggeredEvents.has(cueId)) {
              triggeredEvents.add(cueId);
              resumeAllAudioContexts();
              try {
                if (typeof cue.fn === 'function') cue.fn(safeT);
                else cue.play(safeT);
              } catch (_) {}
            }
          }
        }
      } catch (_) {}
    }

    inSetTime = false;
  }

  /**
   * Single entry point: pins the scene (virtual clock, __setTime/SFX hooks,
   * GSAP, CSS animations, media) to tSec and optionally lets it run.
   */
  function applyTimeToAnimations(tSec, playing) {
    var prevTime = currentTime;
    setVirtualNow(Math.max(0, tSec) * 1000);
    ensureGsapPersistent();
    ensureVoiceoverElement();

    if (tSec < prevTime - 0.05) {
      resetTriggeredEvents();
    }
    if (playing) {
      resumeAllAudioContexts();
    } else {
      suspendAllAudioContexts();
    }

    // 1. Scene-provided hooks & SFX triggers.
    notifySceneTimeline(tSec, true);

    // 2. GSAP global timeline.
    try {
      if (window.gsap && window.gsap.globalTimeline) {
        window.gsap.globalTimeline.totalTime(tSec, false);
        if (playing) window.gsap.globalTimeline.play();
        else window.gsap.globalTimeline.pause();
      }
    } catch (_) {}

    // 3. Web / CSS animations.
    applyAnimationsAt(tSec, playing);

    // 4. Timers scheduled for this moment fire now; rAF redraws once.
    flushDueTimers();
    flushAnimationFrame();

    // 5. The voiceover and any embedded media follow the same clock.
    applyMediaAt(tSec, playing);
    currentTime = tSec;
  }

  // ---- unified requestAnimationFrame ticker during PLAY ------------------
  function stopPlayLoop() {
    if (playRafId !== null) {
      try { realCancelAnimationFrame(playRafId); } catch (_) {}
      playRafId = null;
    }
  }

  function stepPlayFrame() {
    if (!isPlaying) {
      playRafId = null;
      return;
    }
    pumpCount++;
    advanceVirtualClock();

    var sceneDuration = computeDuration();
    var nextTime = virtualNow / 1000;

    if (nextTime >= sceneDuration) {
      // Loop the scene cleanly and reset per-second SFX trigger guards.
      resetTriggeredEvents();
      applyTimeToAnimations(0, true);
    } else {
      currentTime = nextTime;
      // Drive the exact same timeline/SFX updater as SEEK on every frame.
      notifySceneTimeline(currentTime, false);
      flushDueTimers();
      flushAnimationFrame();

      // Keep the orange-pin voiceover tightly synced if audio buffered or drifted.
      if (voiceoverEl && voiceoverEl.readyState >= 2 && pumpCount % 15 === 0) {
        try {
          var vd = voiceoverEl.duration;
          if (isFinite(vd) && vd > 0 && currentTime < vd - 0.1) {
            if (voiceoverEl.paused) {
              var rp = voiceoverEl.play();
              if (rp && rp.catch) rp.catch(function() {});
            }
            if (Math.abs(voiceoverEl.currentTime - currentTime) > 0.3) {
              voiceoverEl.currentTime = currentTime;
            }
          }
        } catch (_) {}
      }
    }

    if (pumpCount % 4 === 0) {
      duration = computeDuration();
      postToHost('PLAYER_STATE', {
        currentTime: currentTime,
        duration: duration,
        isPlaying: isPlaying
      });
    }

    playRafId = realRequestAnimationFrame(stepPlayFrame);
  }

  function startPlayLoop() {
    if (playRafId !== null) return;
    playRafId = realRequestAnimationFrame(stepPlayFrame);
  }

  // Lightweight heartbeat so host always receives state updates while paused.
  realSetInterval(function() {
    if (isPlaying) {
      if (playRafId === null) startPlayLoop();
      return;
    }
    duration = computeDuration();
    postToHost('PLAYER_STATE', {
      currentTime: currentTime,
      duration: duration,
      isPlaying: false
    });
  }, 250);

  // ---- initial state: frozen at 00:00 ------------------------------------
  function applyInitialState() {
    ensureGsapPersistent();
    ensureVoiceoverElement();
    applyVolume();
    if (isPlaying) {
      setVirtualNow(currentTime * 1000);
      applyTimeToAnimations(currentTime, true);
      startPlayLoop();
    } else {
      stopPlayLoop();
      suspendAllAudioContexts();
      applyTimeToAnimations(0, false);
    }
    // These bootstrap reports must use the REAL clock: while the scene is
    // paused virtual time never advances, so a virtual timer would never fire.
    realSetTimeout(function() {
      applyVolume();
      if (!isPlaying) applyTimeToAnimations(0, false);
      duration = computeDuration();
      postToHost('PLAYER_STATE', { currentTime: currentTime, duration: duration, isPlaying: isPlaying });
    }, 80);
    realSetTimeout(function() {
      applyVolume();
      if (!isPlaying) applyTimeToAnimations(0, false);
      duration = computeDuration();
      postToHost('PLAYER_STATE', { currentTime: currentTime, duration: duration, isPlaying: isPlaying });
    }, 400);
    realSetTimeout(function() {
      duration = computeDuration();
      postToHost('PLAYER_STATE', { currentTime: currentTime, duration: duration, isPlaying: isPlaying });
    }, 1200);
  }

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    realSetTimeout(applyInitialState, 0);
  } else {
    document.addEventListener('DOMContentLoaded', applyInitialState, { once: true });
  }
  // Safety net for scenes whose DOMContentLoaded already fired.
  realSetTimeout(function() { if (!voiceoverApplied) { voiceoverApplied = true; ensureVoiceoverElement(); } }, 1200);

  // ---- host commands ------------------------------------------------------
  window.addEventListener('message', function(event) {
    var data = event.data;
    if (!data || data.source !== 'ai-canvas-host') return;
    if (data.cardId && data.cardId !== CARD_ID) return;

    if (data.type === 'PLAYER_PLAY') {
      if (typeof data.currentTime === 'number' && isFinite(data.currentTime)) {
        currentTime = Math.max(0, data.currentTime);
      }
      isPlaying = true;
      recentSourceSignatures = Object.create(null);
      resumeAllAudioContexts();
      setVirtualNow(currentTime * 1000);
      applyTimeToAnimations(currentTime, true);
      startPlayLoop();
      postToHost('PLAYER_STATE', { currentTime: currentTime, duration: computeDuration(), isPlaying: true });
      return;
    }

    if (data.type === 'PLAYER_PAUSE') {
      isPlaying = false;
      stopPlayLoop();
      suspendAllAudioContexts();
      applyTimeToAnimations(currentTime, false);
      postToHost('PLAYER_STATE', { currentTime: currentTime, duration: computeDuration(), isPlaying: false });
      return;
    }

    if (data.type === 'PLAYER_CSS_PAUSE') {
      var pauseId = 'crods-css-pause';
      var existing = document.getElementById(pauseId);
      if (data.paused) {
        if (!existing) {
          var st = document.createElement('style');
          st.id = pauseId;
          st.textContent = '*,*::before,*::after{animation-play-state:paused!important;}';
          (document.head || document.documentElement).appendChild(st);
        }
      } else if (existing && existing.parentNode) {
        existing.parentNode.removeChild(existing);
      }
      return;
    }

    if (data.type === 'PLAYER_SEEK') {
      duration = computeDuration();
      var target = Math.max(0, Math.min(duration, Number(data.timeSec) || 0));
      if (target < currentTime - 0.05) {
        resetTriggeredEvents();
      } else {
        recentSourceSignatures = Object.create(null);
      }
      currentTime = target;
      if (isPlaying) resumeAllAudioContexts();
      else suspendAllAudioContexts();
      applyTimeToAnimations(target, isPlaying);
      postToHost('PLAYER_STATE', { currentTime: target, duration: duration, isPlaying: isPlaying });
      return;
    }

    if (data.type === 'PLAYER_RESTART') {
      resetTriggeredEvents();
      currentTime = 0;
      isPlaying = true;
      resumeAllAudioContexts();
      applyTimeToAnimations(0, true);
      startPlayLoop();
      postToHost('PLAYER_STATE', { currentTime: 0, duration: computeDuration(), isPlaying: true });
      return;
    }

    if (data.type === 'PLAYER_VOLUME') {
      if (typeof data.volume === 'number' && isFinite(data.volume)) {
        currentVolume = Math.max(0, Math.min(1, data.volume));
      }
      if (typeof data.muted === 'boolean') {
        isMuted = data.muted;
      }
      applyVolume();
      return;
    }
  });

  // The scene's own clock is authoritative for the ticker state, but the host
  // must learn about time changes that happen without a command too.
  realSetInterval(function() {
    if (!isPlaying) return;
    try {
      if (window.gsap && window.gsap.globalTimeline && window.gsap.globalTimeline.totalDuration() > 0.2) {
        var t = window.gsap.globalTimeline.totalTime();
        if (isFinite(t) && Math.abs(t - currentTime) > 0.5) currentTime = t;
      }
    } catch (_) {}
  }, 250);
})();
</script>`;

  if (/<head[^>]*>/i.test(normalizedHtml)) {
    return normalizedHtml.replace(/<head([^>]*)>/i, (_m, attrs: string) => `<head${attrs}>${bridgeScript}`);
  }
  if (/<body[^>]*>/i.test(normalizedHtml)) {
    return normalizedHtml.replace(/<body([^>]*)>/i, (_m, attrs: string) => `<body${attrs}>${bridgeScript}`);
  }
  return bridgeScript + normalizedHtml;
}
