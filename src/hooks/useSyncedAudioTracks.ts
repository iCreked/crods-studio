import { useEffect, useMemo, useRef } from 'react';

export interface SyncedAudioTrackItem {
  id: string;
  url: string;
  startSec?: number;
  volume?: number;
  durationSec?: number;
  /** Optional live-preview Audio Ducking: track IDs of voice tracks that lower this music track. */
  duckByTrackIds?: string[];
  /** Attenuation factor when voice is active (0.10..0.50). */
  duckLevel?: number;
}

interface UseSyncedAudioTracksOptions {
  tracks: SyncedAudioTrackItem[];
  isPlaying: boolean;
  currentTime: number;
  volume: number;
  isMuted: boolean;
  /** Increment/change on manual seek or restart so tracks snap accurately right away. */
  seekVersion?: number;
  /** Disable audio playback entirely (e.g. while fullscreen modal owns playback). */
  disabled?: boolean;
}

/**
 * Plays and seeks ALL orange-pin connected audio tracks on the host page
 * in lockstep with the scene timeline. Running on the host avoids sandboxed
 * iframe opaque-origin URL issues and preserves user-gesture autoplay unlock.
 */
export function useSyncedAudioTracks({
  tracks,
  isPlaying,
  currentTime,
  volume,
  isMuted,
  seekVersion = 0,
  disabled = false,
}: UseSyncedAudioTracksOptions): void {
  const elementsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const isMutedRef = useRef(isMuted);
  isMutedRef.current = isMuted;
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;

  const trackKey = useMemo(
    () =>
      tracks
        .filter((t) => Boolean(t.url))
        .map(
          (t) =>
            `${t.id}|${t.url}|${t.startSec ?? 0}|${t.volume ?? 1}|${t.durationSec ?? 0}|${(
              t.duckByTrackIds ?? []
            ).join(',')}|${t.duckLevel ?? ''}`
        )
        .join('||'),
    [tracks]
  );

  const normalizedTracks = useMemo(
    () =>
      tracks
        .filter((t) => Boolean(t.url && t.url.trim()))
        .map((t) => ({
          id: t.id,
          url: t.url.trim(),
          startSec: Number.isFinite(t.startSec) && (t.startSec as number) >= 0 ? (t.startSec as number) : 0,
          volume:
            typeof t.volume === 'number' && Number.isFinite(t.volume)
              ? Math.max(0, Math.min(2, t.volume))
              : 1,
          durationSec:
            typeof t.durationSec === 'number' && Number.isFinite(t.durationSec) && t.durationSec > 0
              ? t.durationSec
              : 0,
          duckByTrackIds: Array.isArray(t.duckByTrackIds) ? t.duckByTrackIds : [],
          duckLevel:
            typeof t.duckLevel === 'number' && Number.isFinite(t.duckLevel)
              ? Math.max(0.1, Math.min(0.5, t.duckLevel))
              : 0.2,
        })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [trackKey]
  );

  const computeEffectiveVolume = (
    track: (typeof normalizedTracks)[number],
    timeSec: number
  ): number => {
    let gain = volume * track.volume;
    if (track.duckByTrackIds.length > 0) {
      const voiceActive = track.duckByTrackIds.some((voiceId) => {
        const vTrack = normalizedTracks.find((t) => t.id === voiceId);
        if (!vTrack) return false;
        const vt = timeSec - vTrack.startSec;
        const vEl = elementsRef.current.get(voiceId);
        const vDur =
          vEl && Number.isFinite(vEl.duration) && vEl.duration > 0 ? vEl.duration : vTrack.durationSec;
        return vt >= -0.02 && (!vDur || vt < vDur - 0.04);
      });
      if (voiceActive) {
        gain *= track.duckLevel;
      }
    }
    return Math.max(0, Math.min(1, gain));
  };

  // Create / update / clean up HTMLAudioElements for the wired tracks.
  useEffect(() => {
    const map = elementsRef.current;
    const activeIds = new Set(normalizedTracks.map((t) => t.id));

    for (const [id, el] of map.entries()) {
      if (!activeIds.has(id)) {
        try {
          el.pause();
          el.removeAttribute('src');
          el.load();
        } catch {
          // Ignore cleanup errors
        }
        map.delete(id);
      }
    }

    for (const track of normalizedTracks) {
      let el = map.get(track.id);
      if (!el) {
        el = new Audio();
        el.preload = 'auto';
        el.src = track.url;
        map.set(track.id, el);
      } else if (el.getAttribute('data-track-url') !== track.url) {
        try {
          el.pause();
        } catch {
          // Ignore
        }
        el.src = track.url;
      }
      el.setAttribute('data-track-url', track.url);

      const handleReady = () => {
        if (disabledRef.current || !isPlayingRef.current) return;
        const localT = currentTimeRef.current - track.startSec;
        const dur = Number.isFinite(el!.duration) && el!.duration > 0 ? el!.duration : track.durationSec;
        if (localT >= -0.02 && (!dur || localT < dur - 0.04)) {
          try {
            el!.currentTime = Math.max(0, localT);
          } catch {
            // Ignore seek before ready
          }
          el!.muted = isMutedRef.current;
          el!.volume = Math.max(0, Math.min(1, volumeRef.current * track.volume));
          void el!.play().catch(() => {});
        }
      };

      el.addEventListener('canplay', handleReady, { once: true });
    }
  }, [normalizedTracks]);

  // Pause and clean up all elements on unmount.
  useEffect(() => {
    const map = elementsRef.current;
    return () => {
      for (const el of map.values()) {
        try {
          el.pause();
          el.removeAttribute('src');
          el.load();
        } catch {
          // Ignore
        }
      }
      map.clear();
    };
  }, []);

  // Synchronize volume / mute immediately.
  useEffect(() => {
    const map = elementsRef.current;
    for (const track of normalizedTracks) {
      const el = map.get(track.id);
      if (!el) continue;
      el.muted = isMuted || disabled;
      el.volume = Math.max(0, Math.min(1, volume * track.volume));
    }
  }, [disabled, isMuted, normalizedTracks, volume]);

  // Synchronize play / pause and handle hard seeks cleanly.
  useEffect(() => {
    const map = elementsRef.current;
    for (const track of normalizedTracks) {
      const el = map.get(track.id);
      if (!el) continue;

      if (disabled || !isPlaying) {
        try {
          el.pause();
        } catch {
          // Ignore
        }
        continue;
      }

      const localT = Math.max(0, currentTimeRef.current - track.startSec);
      const rawT = currentTimeRef.current - track.startSec;
      const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : track.durationSec;

      if (rawT < -0.02 || (dur > 0 && rawT >= dur - 0.04)) {
        try {
          el.pause();
        } catch {
          // Ignore
        }
        continue;
      }

      el.muted = isMuted;
      el.volume = Math.max(0, Math.min(1, volume * track.volume));

      if (el.readyState >= 1) {
        try {
          if (!Number.isFinite(el.currentTime) || Math.abs(el.currentTime - localT) > 0.08) {
            el.currentTime = localT;
          }
        } catch {
          // Ignore
        }
      }
      if (el.paused) {
        void el.play().catch(() => {});
      }
    }
  }, [disabled, isMuted, isPlaying, normalizedTracks, seekVersion, volume]);

  // Gentle drift sync & track start/end gating while the scene plays.
  useEffect(() => {
    if (disabled || !isPlaying || normalizedTracks.length === 0) return;
    const map = elementsRef.current;
    for (const track of normalizedTracks) {
      const el = map.get(track.id);
      if (!el) continue;
      const rawT = currentTime - track.startSec;
      const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : track.durationSec;

      if (rawT < -0.02 || (dur > 0 && rawT >= dur - 0.04)) {
        if (!el.paused) {
          try {
            el.pause();
          } catch {
            // Ignore
          }
        }
        continue;
      }

      if (el.readyState >= 1 && Math.abs(el.currentTime - rawT) > 0.28) {
        try {
          el.currentTime = Math.max(0, rawT);
        } catch {
          // Ignore
        }
      }
      el.volume = computeEffectiveVolume(track, currentTime);
      if (el.paused && el.readyState >= 2) {
        el.muted = isMuted;
        void el.play().catch(() => {});
      }
    }
  }, [currentTime, disabled, isMuted, isPlaying, normalizedTracks, volume]);
}
