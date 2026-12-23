import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FolderOpen,
  Loader2,
  Pause,
  Play,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { formatDurationSec } from '../data/presets';
import { useI18n } from '../i18n';
import { useNodeScrollGuard } from '../hooks/useNodeScrollGuard';
import { normalizeWaveformBars, WAVEFORM_BAR_COUNT } from '../utils/audioWaveform';
import type { CanvasCard } from '../types/studio';

interface AudioCardPlayerProps {
  card: CanvasCard;
  width: number;
  height: number;
  isNodeSelected?: boolean;
  onOpenFolder?: () => void;
}

const WaveformBars = React.memo<{ bars: number[]; activeCount: number }>(({ bars, activeCount }) => (
  <>
    {bars.map((amp, idx) => (
      <div
        key={idx}
        className={`flex-1 rounded-full transition-colors duration-75 ${
          idx < activeCount ? 'bg-blue-400' : 'bg-white/[0.16]'
        }`}
        style={{ height: `${Math.max(16, Math.round(amp * 100))}%` }}
      />
    ))}
  </>
));

const AudioCardPlayerInner: React.FC<AudioCardPlayerProps> = ({
  card,
  width,
  height,
  isNodeSelected = false,
  onOpenFolder,
}) => {
  const { t } = useI18n();
  const audioRef = useRef<HTMLAudioElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const expandedTextRef = useRef<HTMLParagraphElement>(null);
  const copyTimerRef = useRef<number | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState<number>(card.durationSec ?? 0);
  const [volume, setVolume] = useState<number>(0.5);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [isTextExpanded, setIsTextExpanded] = useState(false);
  const [isCopied, setIsCopied] = useState(false);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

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

  const bars = useMemo(() => {
    return normalizeWaveformBars(
      card.waveform,
      `${card.id}:${card.title}:${card.audioText || ''}`,
      WAVEFORM_BAR_COUNT
    );
  }, [card.audioText, card.id, card.title, card.waveform]);

  const fullText = (card.audioText || card.summary || '').trim();
  const displayText = fullText || card.fileName || t.cards.audioTrackFallback;
  const canExpandText = fullText.length > 0;

  useNodeScrollGuard(expandedTextRef, isNodeSelected, `${canExpandText}:${isTextExpanded}`);

  const handleCopyText = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!fullText) return;
    const onSuccess = () => {
      setIsCopied(true);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setIsCopied(false), 1800);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(fullText).then(onSuccess).catch(() => {
        try {
          const ta = document.createElement('textarea');
          ta.value = fullText;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
          onSuccess();
        } catch {
          // Ignore clipboard fallback errors
        }
      });
    }
  };

  const progressRatio = duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0;
  const activeBarCount = Math.round(progressRatio * bars.length);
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

  useEffect(() => {
    if (!isScrubbing) return;
    const onMove = (e: PointerEvent) => seekByClientX(e.clientX);
    const onUp = () => setIsScrubbing(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  });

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
        {card.audioText && (
          <p className="line-clamp-2 text-[11px] leading-relaxed text-zinc-600">
            {card.audioText}
          </p>
        )}
      </div>
    );
  }

  return (
    <div
      className="flex flex-col justify-between gap-2 bg-[#0E0F14] px-3.5 py-2.5"
      style={{
        width: `${width}px`,
        ...(isTextExpanded ? { minHeight: `${height}px` } : { height: `${height}px` }),
      }}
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

      {/* Expandable voiceover text + one-click copy + voice metadata */}
      <div className="space-y-1.5 min-w-0">
        {canExpandText ? (
          <div
            role="button"
            tabIndex={0}
            onClick={(e) => {
              e.stopPropagation();
              setIsTextExpanded((prev) => !prev);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setIsTextExpanded((prev) => !prev);
              }
            }}
            title={isTextExpanded ? t.cards.collapseText : t.cards.expandTextTitle}
            className={`group/text cursor-pointer rounded-lg transition-colors ${
              isTextExpanded
                ? 'bg-white/[0.04] px-2.5 py-2 ring-1 ring-white/[0.08]'
                : 'hover:bg-white/[0.03]'
            }`}
          >
            <p
              ref={expandedTextRef}
              className={`text-[11px] leading-relaxed text-zinc-300 ${
                isTextExpanded
                  ? 'max-h-52 overflow-y-auto whitespace-pre-wrap break-words pr-1'
                  : 'line-clamp-2'
              }`}
            >
              {displayText}
            </p>
            {isTextExpanded && (
              <div className="mt-2 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-1.5">
                <button
                  type="button"
                  onClick={handleCopyText}
                  className={`inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-[10px] font-medium transition-colors ${
                    isCopied
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-white/[0.08] text-zinc-200 hover:bg-white/[0.14] hover:text-white'
                  }`}
                >
                  {isCopied ? (
                    <>
                      <Check className="h-3 w-3 shrink-0" />
                      <span>{t.common.copied}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3 shrink-0" />
                      <span>{t.cards.copyVoiceText}</span>
                    </>
                  )}
                </button>
                <span className="inline-flex items-center gap-0.5 text-[10px] text-zinc-500">
                  <ChevronUp className="h-3 w-3" />
                  <span>{t.cards.collapseText}</span>
                </span>
              </div>
            )}
          </div>
        ) : (
          <p className="line-clamp-2 text-[11px] leading-relaxed text-zinc-300">{displayText}</p>
        )}

        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-1.5 font-mono text-[10px] text-zinc-500 truncate min-w-0">
            <Volume2 className="h-3 w-3 shrink-0 text-orange-400/80" />
            <span className="truncate">{card.voiceLabel || t.cards.audioFileFallback}</span>
            {card.ttsModelId && (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate">{card.ttsModelId}</span>
              </>
            )}
          </div>
          {canExpandText && !isTextExpanded && (
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={handleCopyText}
                title={t.cards.copyVoiceText}
                aria-label={t.cards.copyVoiceText}
                className={`inline-flex h-5 items-center gap-1 rounded px-1.5 text-[10px] transition-colors ${
                  isCopied
                    ? 'text-emerald-300'
                    : 'text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200'
                }`}
              >
                {isCopied ? <Check className="h-2.5 w-2.5" /> : <Copy className="h-2.5 w-2.5" />}
                <span>{isCopied ? t.common.copied : t.common.copy}</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsTextExpanded(true);
                }}
                title={t.cards.showFullText}
                aria-label={t.cards.showFullText}
                className="inline-flex h-5 w-5 items-center justify-center rounded text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200"
              >
                <ChevronDown className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Play button + Interactive Waveform Scrubber */}
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={togglePlay}
          disabled={!card.audioUrl}
          aria-label={isPlaying ? t.cards.pause : t.cards.play}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white transition-colors hover:bg-blue-500 disabled:bg-zinc-800 disabled:text-zinc-500"
        >
          {isPlaying ? (
            <Pause className="h-3.5 w-3.5 fill-current" />
          ) : (
            <Play className="h-3.5 w-3.5 translate-x-[1px] fill-current" />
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
          className="relative flex h-9 flex-1 cursor-pointer items-center gap-[2px] select-none"
        >
          <WaveformBars bars={bars} activeCount={activeBarCount} />
        </div>
      </div>

      {/* Timecode, Volume & Workspace Path */}
      <div className="flex items-center justify-between gap-2 font-mono text-[10px] tabular-nums text-zinc-500 min-w-0">
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-zinc-300">
            {formatDurationSec(currentTime)} / {formatDurationSec(duration)}
          </span>
          <div
            className="flex items-center gap-1"
            title={t.cards.volumeTitle(volumePct)}
          >
            <button
              type="button"
              onClick={() => setIsMuted((m) => !m)}
              aria-label={isMuted || volume === 0 ? t.cards.unmuteAudio : t.cards.muteAudio}
              className="text-zinc-400 hover:text-zinc-100"
            >
              {isMuted || volume <= 0.001 ? (
                <VolumeX className="h-3 w-3 text-rose-300" />
              ) : (
                <Volume2 className="h-3 w-3" />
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
              className="timeline-scrubber w-12"
              style={{
                background: `linear-gradient(to right, #3b82f6 ${volumePct}%, rgba(255,255,255,0.16) ${volumePct}%)`,
              }}
            />
          </div>
        </div>

        <div className="flex items-center gap-1 min-w-0">
          <span
            className="truncate text-right"
            title={card.workspaceRelPath || card.fileName || undefined}
          >
            {card.workspaceRelPath || card.fileName || t.common.folderNotConnected}
          </span>
          {onOpenFolder && (card.workspaceRelPath || card.diskPath) && (
            <button
              type="button"
              onClick={onOpenFolder}
              title={t.common.openFolderTooltip}
              aria-label={t.common.openFolder}
              className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100"
            >
              <FolderOpen className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export const AudioCardPlayer = React.memo(AudioCardPlayerInner);
