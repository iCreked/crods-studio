import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FolderOpen,
  Loader2,
  Pause,
  Play,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { formatDurationSec } from '../data/presets';
import { useI18n } from '../i18n';
import {
  normalizeWaveformBars,
  renderWaveformDataUrl,
  WAVEFORM_BAR_COUNT,
} from '../utils/audioWaveform';
import type { CanvasCard } from '../types/studio';

interface AudioCardPlayerProps {
  card: CanvasCard;
  width: number;
  height: number;
  isNodeSelected?: boolean;
  onOpenFolder?: () => void;
}

const StaticWaveform = React.memo<{
  cacheKey: string;
  bars: number[];
  progressRatio: number;
}>(({ cacheKey, bars, progressRatio }) => {
  const baseSrc = useMemo(
    () => renderWaveformDataUrl(cacheKey, bars, 'rgba(255,255,255,0.18)', 240, 48),
    [bars, cacheKey]
  );
  const activeSrc = useMemo(
    () => renderWaveformDataUrl(cacheKey, bars, '#60a5fa', 240, 48),
    [bars, cacheKey]
  );
  const rightInsetPct = Math.max(0, Math.min(100, (1 - progressRatio) * 100));

  return (
    <>
      {baseSrc && (
        <img
          src={baseSrc}
          alt=""
          draggable={false}
          decoding="async"
          className="pointer-events-none h-full w-full select-none object-fill"
        />
      )}
      {activeSrc && progressRatio > 0 && (
        <img
          src={activeSrc}
          alt=""
          draggable={false}
          decoding="async"
          className="pointer-events-none absolute inset-0 h-full w-full select-none object-fill"
          style={{ clipPath: `inset(0 ${rightInsetPct}% 0 0)` }}
        />
      )}
    </>
  );
});

const AudioCardPlayerInner: React.FC<AudioCardPlayerProps> = ({
  card,
  width,
  height,
  onOpenFolder,
}) => {
  const { t } = useI18n();
  const audioRef = useRef<HTMLAudioElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState<number>(card.durationSec ?? 0);
  const [volume, setVolume] = useState<number>(0.5);
  const [isMuted, setIsMuted] = useState<boolean>(false);

  useEffect(() => {
    if (card.durationSec && card.durationSec > 0 && duration === 0) {
      setDuration(card.durationSec);
    }
  }, [card.durationSec, duration]);

  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
  }, [card.audioUrl]);

  useEffect(() => {
    if (!audioRef.current) return;
    audioRef.current.volume = Math.max(0, Math.min(1, volume));
    audioRef.current.muted = isMuted;
  }, [volume, isMuted, card.audioUrl]);

  useEffect(() => {
    const el = audioRef.current;
    return () => {
      if (el) {
        try {
          el.pause();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const waveformCacheKey = `${card.id}:${card.audioUrl || ''}:${card.title}`;
  const bars = useMemo(() => {
    return normalizeWaveformBars(
      card.waveform,
      `${card.id}:${card.title}:${card.audioText || ''}`,
      WAVEFORM_BAR_COUNT
    );
  }, [card.audioText, card.id, card.title, card.waveform]);

  const progressRatio = duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0;
  const effectiveVolume = isMuted ? 0 : volume;
  const volumePct = Math.round(effectiveVolume * 100);

  const togglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    const el = audioRef.current;
    if (!el || !card.audioUrl) return;
    if (el.paused) {
      el.volume = Math.max(0, Math.min(1, volume));
      el.muted = isMuted;
      void el.play().catch(() => setIsPlaying(false));
    } else {
      el.pause();
    }
  };

  const seekByClientX = (clientX: number) => {
    const track = trackRef.current;
    const el = audioRef.current;
    if (!track || !el) return;
    const rect = track.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)));
    const targetDur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration;
    if (targetDur > 0) {
      el.currentTime = ratio * targetDur;
      setCurrentTime(ratio * targetDur);
    }
  };

  const seekByClientXRef = useRef(seekByClientX);
  seekByClientXRef.current = seekByClientX;

  useEffect(() => {
    if (!isScrubbing) return;
    const onMove = (e: PointerEvent) => seekByClientXRef.current(e.clientX);
    const onUp = () => setIsScrubbing(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [isScrubbing]);

  if (card.status === 'rendering') {
    const pct = Math.min(100, Math.max(0, Math.round(card.progressPercent ?? 20)));
    return (
      <div
        className="flex flex-col justify-center gap-2.5 bg-[#0D0F14] px-4"
        style={{ width: `${width}px`, height: `${height}px` }}
      >
        <div className="flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
          <span className="inline-flex min-w-0 items-center gap-1.5 text-zinc-400">
            <Loader2 className="h-3 w-3 shrink-0 animate-spin text-zinc-300" />
            <span className="truncate">
              <span className="font-medium text-zinc-100">{pct}%</span>
              <span className="mx-1.5 text-zinc-600">·</span>
              <span>{card.progressStage || t.cards.ttsSynthesizing}</span>
            </span>
          </span>
        </div>
        <div className="h-[2px] w-full overflow-hidden rounded-full bg-white/[0.1]">
          <div
            className="h-full rounded-full bg-zinc-200 transition-[width] duration-300 ease-out"
            style={{ width: `${Math.max(4, pct)}%` }}
          />
        </div>
      </div>
    );
  }

  return (
    <div
      className="flex flex-col justify-center gap-3.5 bg-[#0E0F14] px-4 py-3"
      style={{ width: `${width}px`, height: `${height}px` }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {card.audioUrl && (
        <audio
          ref={audioRef}
          src={card.audioUrl}
          preload="metadata"
          onLoadedMetadata={() => {
            if (audioRef.current) {
              audioRef.current.volume = Math.max(0, Math.min(1, volume));
              audioRef.current.muted = isMuted;
              if (Number.isFinite(audioRef.current.duration)) {
                setDuration(audioRef.current.duration);
              }
            }
          }}
          onTimeUpdate={() => {
            if (audioRef.current && !isScrubbing) {
              setCurrentTime(audioRef.current.currentTime);
            }
          }}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={() => {
            setIsPlaying(false);
            setCurrentTime(0);
          }}
        />
      )}

      {/* Play button + Interactive Waveform Scrubber */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={togglePlay}
          disabled={!card.audioUrl}
          aria-label={isPlaying ? t.cards.pause : t.cards.play}
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white transition-colors hover:bg-blue-500 disabled:bg-zinc-800 disabled:text-zinc-500"
        >
          {isPlaying ? (
            <Pause className="h-4 w-4 fill-current" />
          ) : (
            <Play className="h-4 w-4 translate-x-[1px] fill-current" />
          )}
        </button>

        <div
          ref={trackRef}
          role="slider"
          aria-label={t.cards.audioScrubAria}
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(currentTime)}
          tabIndex={0}
          onPointerDown={(e) => {
            e.stopPropagation();
            setIsScrubbing(true);
            seekByClientX(e.clientX);
          }}
          className="relative flex h-12 flex-1 cursor-pointer items-center select-none overflow-hidden"
        >
          <StaticWaveform
            cacheKey={waveformCacheKey}
            bars={bars}
            progressRatio={progressRatio}
          />
        </div>
      </div>

      {/* Timecode, Volume & Optional Open Folder Button */}
      <div className="flex items-center justify-between gap-2 font-mono text-[10.5px] tabular-nums text-zinc-500 min-w-0">
        <span className="text-zinc-300 shrink-0">
          {formatDurationSec(currentTime)} / {formatDurationSec(duration)}
        </span>

        <div className="flex items-center gap-2 shrink-0">
          <div
            className="flex items-center gap-1.5"
            title={t.cards.volumeTitle(volumePct)}
          >
            <button
              type="button"
              onClick={() => setIsMuted((m) => !m)}
              aria-label={isMuted || volume === 0 ? t.cards.unmuteAudio : t.cards.muteAudio}
              className="text-zinc-400 hover:text-zinc-100"
            >
              {isMuted || volume <= 0.001 ? (
                <VolumeX className="h-3.5 w-3.5 text-rose-300" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" />
              )}
            </button>
            <input
              type="range"
              aria-label={t.cards.volumeAria}
              min={0}
              max={1}
              step={0.01}
              value={effectiveVolume}
              onChange={(e) => {
                const v = Number(e.target.value);
                setVolume(v);
                if (v > 0 && isMuted) setIsMuted(false);
              }}
              className="timeline-scrubber w-16"
              style={{
                background: `linear-gradient(to right, #3b82f6 ${volumePct}%, rgba(255,255,255,0.16) ${volumePct}%)`,
              }}
            />
          </div>

          {onOpenFolder && (card.workspaceRelPath || card.diskPath) && (
            <button
              type="button"
              onClick={onOpenFolder}
              title={t.common.openFolderTooltip}
              aria-label={t.common.openFolder}
              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100"
            >
              <FolderOpen className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export const AudioCardPlayer = React.memo(AudioCardPlayerInner);
