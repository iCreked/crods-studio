import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Film, Mic, Music, Play, Sparkles, Square, Volume2, X } from 'lucide-react';
import { AnimatedModal } from './AnimatedModal';
import { formatDurationSec } from '../data/presets';
import { useI18n, type StudioTranslations } from '../i18n';
import type { CanvasCard, SceneAudioTrackPlacement } from '../types/studio';

export interface MixerTrackDraft {
  id: string;
  label: string;
  subtitle: string;
  kind: 'voice' | 'music';
  audioUrl?: string;
  durationSec?: number;
  startSec: number;
  volume: number; // 0..1.5
}

interface PreRenderAudioMixerModalProps {
  isOpen: boolean;
  card: CanvasCard | null;
  linkedAudioCards: CanvasCard[];
  inheritedAudioPlacements?: SceneAudioTrackPlacement[];
  inheritedSfxVolume?: number;
  hasConfiguredMixer?: boolean;
  hasEmbeddedSfx: boolean;
  onCancel: () => void;
  onConfirmRender: (result: {
    card: CanvasCard;
    audioTracks: SceneAudioTrackPlacement[];
    sfxVolume: number;
  }) => void;
}

export function hasSceneEmbeddedWebAudio(code?: string): boolean {
  if (!code) return false;
  return /\b(?:webkit)?AudioContext\b|createOscillator|createBufferSource|createBiquadFilter/i.test(
    code
  );
}

export function inferAudioTrackKind(audioCard: CanvasCard): 'voice' | 'music' {
  const combinedName = `${audioCard.customName || ''} ${audioCard.title || ''} ${audioCard.fileName || ''} ${audioCard.voiceLabel || ''}`.toLowerCase();
  if (
    /\b(sfx|music|музык|фон|бит|beat|whoosh|вуш|boom|бум|ambient|эмбиент|soundtrack|трек)\b/i.test(
      combinedName
    )
  ) {
    return 'music';
  }
  if (
    audioCard.modelId === 'local-audio' &&
    !audioCard.voiceId &&
    !audioCard.ttsModelId &&
    !audioCard.audioText
  ) {
    return 'music';
  }
  return 'voice';
}

function resolveDisplayAudioName(audioCard: CanvasCard, t: StudioTranslations): string {
  if (audioCard.customName?.trim()) return audioCard.customName.trim();
  if (
    audioCard.voiceLabel &&
    audioCard.voiceLabel !== 'Локальный файл' &&
    audioCard.voiceLabel !== 'Local file'
  ) {
    const cleanTitle = (audioCard.title || '').trim();
    if (cleanTitle && !cleanTitle.toLowerCase().includes(audioCard.voiceLabel.toLowerCase())) {
      return `${t.mixer.voicePrefix(audioCard.voiceLabel)} · ${cleanTitle}`;
    }
    return t.mixer.voicePrefix(audioCard.voiceLabel);
  }
  return audioCard.title || audioCard.fileName || t.cards.audioTrackFallback;
}

function buildPreviewSfxHtml(rawCode: string, initialGain: number): string {
  const shim = `<script>
(function () {
  var masterGainVal = ${Math.max(0, Math.min(1.5, initialGain)).toFixed(3)};
  var masterGainNodes = [];
  window.__setMixerSfxVolume = function (v) {
    masterGainVal = Math.max(0, Math.min(1.5, Number(v) || 0));
    for (var i = 0; i < masterGainNodes.length; i++) {
      try { masterGainNodes[i].gain.value = masterGainVal; } catch (e) {}
    }
  };
  var NativeAC = window.AudioContext || window.webkitAudioContext;
  if (NativeAC) {
    var WrappedAC = function () {
      var ctx = new NativeAC();
      try {
        var master = ctx.createGain();
        master.gain.value = masterGainVal;
        master.connect(ctx.destination);
        masterGainNodes.push(master);
        Object.defineProperty(ctx, 'destination', {
          get: function () { return master; },
          configurable: true
        });
      } catch (e) {}
      return ctx;
    };
    WrappedAC.prototype = NativeAC.prototype;
    window.AudioContext = WrappedAC;
    if (window.webkitAudioContext) window.webkitAudioContext = WrappedAC;
  }
})();
</script>`;
  if (/<head[^>]*>/i.test(rawCode)) {
    return rawCode.replace(/<head[^>]*>/i, (m) => `${m}\n${shim}`);
  }
  return shim + rawCode;
}

export const PreRenderAudioMixerModal: React.FC<PreRenderAudioMixerModalProps> = ({
  isOpen,
  card,
  linkedAudioCards,
  inheritedAudioPlacements,
  inheritedSfxVolume,
  hasConfiguredMixer = false,
  hasEmbeddedSfx,
  onCancel,
  onConfirmRender,
}) => {
  const { t } = useI18n();
  const [tracks, setTracks] = useState<MixerTrackDraft[]>([]);
  const [sfxVolume, setSfxVolume] = useState<number>(0.35);
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);
  const [previewProgressSec, setPreviewProgressSec] = useState(0);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const previewCtxRef = useRef<AudioContext | null>(null);
  const previewSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const previewTimerRef = useRef<number | null>(null);
  const previewTickRef = useRef<number | null>(null);
  const sfxIframeRef = useRef<HTMLIFrameElement | null>(null);
  const tracksRef = useRef<MixerTrackDraft[]>([]);
  tracksRef.current = tracks;
  const gainNodesRef = useRef<Map<string, GainNode>>(new Map());

  const stopPreview = useCallback(() => {
    if (previewTimerRef.current !== null) {
      window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = null;
    }
    if (previewTickRef.current !== null) {
      window.clearInterval(previewTickRef.current);
      previewTickRef.current = null;
    }
    for (const src of previewSourcesRef.current) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore already stopped
      }
    }
    previewSourcesRef.current = [];
    gainNodesRef.current.clear();
    if (previewCtxRef.current) {
      try {
        void previewCtxRef.current.close();
      } catch {
        // ignore
      }
      previewCtxRef.current = null;
    }
    if (sfxIframeRef.current) {
      try {
        sfxIframeRef.current.remove();
      } catch {
        // ignore
      }
      sfxIframeRef.current = null;
    }
    setIsPreviewPlaying(false);
    setPreviewProgressSec(0);
  }, []);

  useEffect(() => {
    if (!isOpen || !card) {
      stopPreview();
      return;
    }

    const placementMap = new Map<string, SceneAudioTrackPlacement>();
    for (const p of inheritedAudioPlacements ?? []) {
      if (p?.id) placementMap.set(p.id, p);
    }
    for (const p of card.audioTracks ?? []) {
      if (p?.id) placementMap.set(p.id, p);
    }

    const wasMixerConfiguredBefore =
      hasConfiguredMixer ||
      typeof inheritedSfxVolume === 'number' ||
      typeof card.sfxVolume === 'number';
    const nextTracks: MixerTrackDraft[] = linkedAudioCards.map((audioCard) => {
      const kind = inferAudioTrackKind(audioCard);
      const saved = placementMap.get(audioCard.id);
      const startSec =
        saved && Number.isFinite(saved.startSec) && saved.startSec >= 0
          ? Number(saved.startSec.toFixed(2))
          : 0;

      const defaultVol = kind === 'voice' ? 0.8 : 0.35;
      let volume = defaultVol;
      if (saved && typeof saved.volume === 'number' && Number.isFinite(saved.volume)) {
        if (wasMixerConfiguredBefore || Math.abs(saved.volume - 1) > 0.001) {
          volume = Math.min(1.5, Math.max(0, saved.volume));
        }
      }

      const subParts: string[] = [];
      if (audioCard.durationSec && audioCard.durationSec > 0) {
        subParts.push(formatDurationSec(audioCard.durationSec));
      }
      if (audioCard.fileName) {
        subParts.push(audioCard.fileName);
      } else if (audioCard.voiceLabel) {
        subParts.push(audioCard.voiceLabel);
      }

      return {
        id: audioCard.id,
        label: resolveDisplayAudioName(audioCard, t),
        subtitle:
          subParts.join(' · ') ||
          (kind === 'voice' ? t.mixer.voiceoverLabel : t.cards.audioFileFallback),
        kind,
        audioUrl: audioCard.audioUrl,
        durationSec: audioCard.durationSec,
        startSec,
        volume,
      };
    });

    const initialSfxVolume =
      typeof card.sfxVolume === 'number' && Number.isFinite(card.sfxVolume)
        ? card.sfxVolume
        : typeof inheritedSfxVolume === 'number' && Number.isFinite(inheritedSfxVolume)
          ? inheritedSfxVolume
          : 0.35;

    setTracks(nextTracks);
    setSfxVolume(Math.min(1.5, Math.max(0, initialSfxVolume)));
    setPreviewError(null);
  }, [
    isOpen,
    card,
    linkedAudioCards,
    inheritedAudioPlacements,
    inheritedSfxVolume,
    hasConfiguredMixer,
    stopPreview,
    t,
  ]);

  useEffect(() => {
    return () => stopPreview();
  }, [stopPreview]);

  const updateTrack = (id: string, patch: Partial<MixerTrackDraft>) => {
    setTracks((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
    if (typeof patch.volume === 'number') {
      const node = gainNodesRef.current.get(id);
      if (node) {
        try {
          node.gain.value = Math.max(0, Math.min(1.5, patch.volume));
        } catch {
          // ignore
        }
      }
    }
  };

  const handleSfxVolumeChange = (nextVal: number) => {
    const clamped = Math.max(0, Math.min(1.5, nextVal));
    setSfxVolume(clamped);
    try {
      const win = sfxIframeRef.current?.contentWindow as
        | (Window & { __setMixerSfxVolume?: (v: number) => void })
        | null
        | undefined;
      win?.__setMixerSfxVolume?.(clamped);
    } catch {
      // ignore cross-frame issues
    }
  };

  const handleTogglePreview = async () => {
    if (isPreviewPlaying) {
      stopPreview();
      return;
    }

    setPreviewError(null);
    const PREVIEW_SEC = 5;

    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      previewCtxRef.current = ctx;

      const activeTracks = tracksRef.current.filter((t) => Boolean(t.audioUrl) && t.startSec < PREVIEW_SEC);
      const decoded = await Promise.all(
        activeTracks.map(async (track) => {
          try {
            const resp = await fetch(track.audioUrl!);
            if (!resp.ok) return null;
            const buf = await resp.arrayBuffer();
            const audioBuf = await ctx.decodeAudioData(buf);
            return { track, audioBuf };
          } catch {
            return null;
          }
        })
      );

      if (previewCtxRef.current !== ctx) return;

      const now = ctx.currentTime + 0.03;
      const startedSources: AudioBufferSourceNode[] = [];
      for (const item of decoded) {
        if (!item) continue;
        const { track, audioBuf } = item;
        const source = ctx.createBufferSource();
        source.buffer = audioBuf;
        const gain = ctx.createGain();
        gain.gain.value = Math.max(0, Math.min(1.5, track.volume));
        source.connect(gain);
        gain.connect(ctx.destination);
        gainNodesRef.current.set(track.id, gain);

        const offsetStart = Math.max(0, track.startSec);
        const remaining = PREVIEW_SEC - offsetStart;
        if (remaining > 0.02) {
          source.start(now + offsetStart, 0, Math.min(audioBuf.duration, remaining));
          startedSources.push(source);
        }
      }
      previewSourcesRef.current = startedSources;

      if (hasEmbeddedSfx && card?.code) {
        try {
          const iframe = document.createElement('iframe');
          iframe.setAttribute('sandbox', 'allow-scripts');
          iframe.setAttribute('aria-hidden', 'true');
          iframe.style.cssText =
            'position:fixed;left:-9999px;top:-9999px;width:320px;height:180px;opacity:0;pointer-events:none;';
          iframe.srcdoc = buildPreviewSfxHtml(card.code, sfxVolume);
          document.body.appendChild(iframe);
          sfxIframeRef.current = iframe;
        } catch {
          // ignore SFX preview failure
        }
      }

      setIsPreviewPlaying(true);
      setPreviewProgressSec(0);
      const startedMs = performance.now();
      previewTickRef.current = window.setInterval(() => {
        const elapsed = Math.min(PREVIEW_SEC, (performance.now() - startedMs) / 1000);
        setPreviewProgressSec(elapsed);
      }, 80);

      previewTimerRef.current = window.setTimeout(() => {
        stopPreview();
      }, PREVIEW_SEC * 1000);
    } catch {
      stopPreview();
      setPreviewError(t.mixer.previewError);
    }
  };

  const handleConfirm = () => {
    if (!card) return;
    stopPreview();
    onConfirmRender({
      card,
      audioTracks: tracks.map((t) => ({
        id: t.id,
        startSec: Math.max(0, Number.isFinite(t.startSec) ? t.startSec : 0),
        volume: Math.max(0, Math.min(1.5, Number.isFinite(t.volume) ? t.volume : 1)),
      })),
      sfxVolume: Math.max(0, Math.min(1.5, Number.isFinite(sfxVolume) ? sfxVolume : 0.35)),
    });
  };

  return (
    <AnimatedModal isOpen={isOpen && Boolean(card)} onClose={() => { stopPreview(); onCancel(); }}>
      <div className="mx-auto flex max-h-[88vh] w-full max-w-[92vw] sm:max-w-[520px] flex-col overflow-y-auto rounded-2xl border border-white/[0.1] bg-[#0F0F13] shadow-2xl select-none">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-orange-500/30 bg-orange-500/12 text-orange-300">
              <Volume2 className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-[13.5px] font-semibold text-zinc-100">
                {t.mixer.title}
              </h2>
              <p className="truncate text-[11px] text-zinc-500">
                {t.mixer.subtitle(card?.title || t.mixer.sceneFallback)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopPreview();
              onCancel();
            }}
            aria-label={t.mixer.closeAria}
            className="rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tracks List */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-3">
          {tracks.map((track) => {
            const pct = Math.round(track.volume * 100);
            const sliderFillPct = Math.round((track.volume / 1.5) * 100);
            return (
              <div
                key={track.id}
                className="rounded-xl border border-white/[0.07] bg-[#141418] p-3 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border ${
                        track.kind === 'voice'
                          ? 'border-orange-500/35 bg-orange-500/12 text-orange-300'
                          : 'border-purple-500/35 bg-purple-500/12 text-purple-300'
                      }`}
                    >
                      {track.kind === 'voice' ? (
                        <Mic className="h-3 w-3" />
                      ) : (
                        <Music className="h-3 w-3" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-[12px] font-medium text-zinc-100">
                        {track.label}
                      </div>
                      <div className="truncate font-mono text-[10px] text-zinc-500">
                        {track.subtitle}
                      </div>
                    </div>
                  </div>

                  {/* Start Timecode (sec) */}
                  <label className="flex shrink-0 items-center gap-1.5 text-[10.5px] text-zinc-400">
                    <span>{t.mixer.startSec}</span>
                    <input
                      type="number"
                      min={0}
                      max={120}
                      step={0.1}
                      value={track.startSec}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        updateTrack(track.id, {
                          startSec: Number.isFinite(val) ? Math.max(0, Math.min(120, val)) : 0,
                        });
                      }}
                      className="h-6 w-16 rounded-md border border-white/[0.1] bg-[#0D0D12] px-2 text-right font-mono text-[11px] tabular-nums text-zinc-100 focus:border-blue-500/60 focus:outline-none select-text"
                    />
                  </label>
                </div>

                {/* Volume Slider 0% - 150% */}
                <div className="flex items-center gap-3">
                  <span className="w-16 shrink-0 text-[10.5px] text-zinc-500">{t.mixer.volume}</span>
                  <input
                    type="range"
                    min={0}
                    max={1.5}
                    step={0.01}
                    value={track.volume}
                    aria-label={t.mixer.volumeForAria(track.label)}
                    onChange={(e) => updateTrack(track.id, { volume: Number(e.target.value) })}
                    className="timeline-scrubber flex-1"
                    style={{
                      background: `linear-gradient(to right, ${
                        track.kind === 'voice' ? '#f97316' : '#a855f7'
                      } ${sliderFillPct}%, rgba(255,255,255,0.14) ${sliderFillPct}%)`,
                    }}
                  />
                  <span className="w-11 shrink-0 text-right font-mono text-[11px] tabular-nums text-zinc-200">
                    {pct}%
                  </span>
                </div>
              </div>
            );
          })}

          {hasEmbeddedSfx && (
            <div className="rounded-xl border border-white/[0.07] bg-[#141418] p-3 space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-sky-500/35 bg-sky-500/12 text-sky-300">
                    <Sparkles className="h-3 w-3" />
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-[12px] font-medium text-zinc-100">
                      {t.mixer.embeddedSfxTitle}
                    </div>
                    <div className="truncate font-mono text-[10px] text-zinc-500">
                      {t.mixer.embeddedSfxSubtitle}
                    </div>
                  </div>
                </div>
                <span className="shrink-0 rounded-md border border-white/[0.06] bg-white/[0.03] px-2 py-0.5 font-mono text-[10px] text-zinc-400">
                  {t.mixer.zeroSec}
                </span>
              </div>

              <div className="flex items-center gap-3">
                <span className="w-16 shrink-0 text-[10.5px] text-zinc-500">{t.mixer.volume}</span>
                <input
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.01}
                  value={sfxVolume}
                  aria-label={t.mixer.sfxVolumeAria}
                  onChange={(e) => handleSfxVolumeChange(Number(e.target.value))}
                  className="timeline-scrubber flex-1"
                  style={{
                    background: `linear-gradient(to right, #38bdf8 ${Math.round(
                      (sfxVolume / 1.5) * 100
                    )}%, rgba(255,255,255,0.14) ${Math.round((sfxVolume / 1.5) * 100)}%)`,
                  }}
                />
                <span className="w-11 shrink-0 text-right font-mono text-[11px] tabular-nums text-zinc-200">
                  {Math.round(sfxVolume * 100)}%
                </span>
              </div>
            </div>
          )}

          {previewError && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300">
              {previewError}
            </div>
          )}
        </div>

        {/* Footer: 5s Mix Preview + Cancel / Confirm */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-t border-white/[0.06] px-5 py-3.5">
          <button
            type="button"
            onClick={() => void handleTogglePreview()}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-[11.5px] font-medium transition-colors ${
              isPreviewPlaying
                ? 'border-orange-500/50 bg-orange-500/15 text-orange-200'
                : 'border-white/[0.1] bg-white/[0.04] text-zinc-200 hover:bg-white/[0.08]'
            }`}
          >
            {isPreviewPlaying ? (
              <>
                <Square className="h-3 w-3 fill-current" />
                <span className="tabular-nums">
                  {t.mixer.previewStop(previewProgressSec.toFixed(1))}
                </span>
              </>
            ) : (
              <>
                <Play className="h-3 w-3 fill-current" />
                <span>{t.mixer.previewMix}</span>
              </>
            )}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                stopPreview();
                onCancel();
              }}
              className="inline-flex h-8 items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.03] px-3.5 text-[11.5px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.07] hover:text-white"
            >
              {t.common.cancel}
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-100 px-4 text-[11.5px] font-semibold text-zinc-950 transition-colors hover:bg-white"
            >
              <Film className="h-3.5 w-3.5" />
              <span>{t.mixer.startRender}</span>
            </button>
          </div>
        </div>
      </div>
    </AnimatedModal>
  );
};
