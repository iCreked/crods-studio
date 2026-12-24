import React from 'react';
import {
  Check,
  Clapperboard,
  FolderOpen,
  Maximize2,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  ShieldCheck,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n';
import type { SceneFormat } from '../types/studio';

interface ScenePlayerControlsProps {
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  format: SceneFormat;
  showSafeZones: boolean;
  isSelectedForEdit: boolean;
  isFullscreen?: boolean;
  compact?: boolean;
  isRendering?: boolean;
  canRenderVideo?: boolean;
  linkedAudioCount?: number;
  workspaceRelPath?: string;
  onTogglePlay: () => void;
  onSeek: (timeSec: number) => void;
  onRestart: () => void;
  onVolumeChange: (volume: number) => void;
  onToggleMute: () => void;
  onToggleSafeZones: () => void;
  onOpenFullscreen?: () => void;
  onRenderVideo?: () => void;
  onCancelRender?: () => void;
  onOpenFolder?: () => void;
  onSelectForEdit: () => void;
}

function formatTimecode(sec: number): string {
  const clamped = Math.max(0, Math.floor(sec));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const ScenePlayerControls: React.FC<ScenePlayerControlsProps> = ({
  isPlaying,
  currentTime,
  duration,
  volume,
  isMuted,
  format,
  showSafeZones,
  isSelectedForEdit,
  isFullscreen = false,
  compact = false,
  isRendering = false,
  canRenderVideo = false,
  linkedAudioCount = 0,
  workspaceRelPath,
  onTogglePlay,
  onSeek,
  onRestart,
  onVolumeChange,
  onToggleMute,
  onToggleSafeZones,
  onOpenFullscreen,
  onRenderVideo,
  onCancelRender,
  onOpenFolder,
  onSelectForEdit,
}) => {
  const { t } = useI18n();
  const safeDuration = Math.max(1, duration || 15);
  const progressPct = Math.min(100, Math.max(0, (currentTime / safeDuration) * 100));
  const effectiveVolume = isMuted ? 0 : Math.max(0, Math.min(1, volume));
  const volumePct = Math.round(effectiveVolume * 100);

  return (
    <div
      className="flex flex-col gap-1.5 border-t border-white/[0.06] bg-[#101014] px-2.5 py-2 select-none"
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* Thin Timeline Scrubber */}
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={isPlaying ? t.cards.pause : t.cards.play}
          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/[0.1] text-zinc-100 transition-colors hover:bg-white/[0.18] hover:text-white"
        >
          {isPlaying ? <Pause className="h-2.5 w-2.5 fill-current" /> : <Play className="h-2.5 w-2.5 translate-x-[0.5px] fill-current" />}
        </button>

        <input
          type="range"
          aria-label={t.cards.timelineScrubAria}
          min={0}
          max={safeDuration}
          step={0.05}
          value={Math.min(safeDuration, currentTime)}
          onChange={(e) => onSeek(Number(e.target.value))}
          className="timeline-scrubber min-w-0 flex-1"
          style={{
            background: `linear-gradient(to right, #60a5fa ${progressPct}%, rgba(255,255,255,0.12) ${progressPct}%)`,
          }}
        />

        {linkedAudioCount > 0 && (
          <span className="inline-flex shrink-0 items-center rounded bg-orange-500/15 px-1.5 py-0.5 font-mono text-[9.5px] font-medium tabular-nums text-orange-300">
            {linkedAudioCount} {t.cards.audioCountSuffix}
          </span>
        )}

        <span className="shrink-0 font-mono text-[10px] tabular-nums text-zinc-500">
          {formatTimecode(currentTime)}/{formatTimecode(safeDuration)}
        </span>
      </div>

      {/* Single non-wrapping control row */}
      <div className="flex flex-nowrap items-center justify-between gap-1 min-w-0">
        <div className="flex flex-nowrap items-center gap-0.5 min-w-0">
          <button
            type="button"
            onClick={onRestart}
            title={t.cards.restartFromZero}
            aria-label={t.cards.restartFromZero}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-zinc-100"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          {format === '9:16' && (
            <button
              type="button"
              onClick={onToggleSafeZones}
              title={t.cards.safeZonesReels}
              aria-label={t.cards.safeZonesReels}
              className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors ${
                showSafeZones
                  ? 'bg-blue-500/18 text-blue-300'
                  : 'text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
            </button>
          )}

          {isRendering && onCancelRender ? (
            <button
              type="button"
              onClick={onCancelRender}
              title={t.cards.cancelRenderTitle}
              aria-label={t.cards.cancelRenderTitle}
              className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full bg-rose-500/20 px-2 text-[10px] font-medium text-rose-200 transition-colors hover:bg-rose-600 hover:text-white"
            >
              <X className="h-3 w-3" />
              {!compact && <span>{t.common.stop}</span>}
            </button>
          ) : canRenderVideo && onRenderVideo ? (
            <button
              type="button"
              disabled={isRendering}
              onClick={onRenderVideo}
              title={t.cards.renderVideoTooltip}
              aria-label={t.cards.renderVideoAria}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-blue-300 disabled:opacity-40"
            >
              <Clapperboard className="h-3.5 w-3.5" />
            </button>
          ) : null}

          {!isFullscreen && onOpenFullscreen && (
            <button
              type="button"
              onClick={onOpenFullscreen}
              title={t.cards.openFullscreenTooltip}
              aria-label={t.cards.openFullscreenTooltip}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-zinc-100"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          )}

          {/* Compact Mute + Volume */}
          <div
            className="flex items-center gap-1 px-1 h-6 shrink-0"
            title={t.cards.volumeTitle(volumePct)}
          >
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={isMuted || volume === 0 ? t.cards.unmuteAudio : t.cards.muteAudio}
              className="inline-flex items-center justify-center text-zinc-400 transition-colors hover:text-zinc-100"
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
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              className={`timeline-scrubber ${compact ? 'w-9' : 'w-14'}`}
              style={{
                background: `linear-gradient(to right, #a1a1aa ${volumePct}%, rgba(255,255,255,0.14) ${volumePct}%)`,
              }}
            />
          </div>
        </div>

        <button
          type="button"
          onClick={onSelectForEdit}
          title={isSelectedForEdit ? t.cards.selectedForEdit : t.cards.selectForEdit}
          className={`inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
            isSelectedForEdit
              ? 'bg-blue-500 text-white'
              : 'bg-white/[0.08] text-zinc-200 hover:bg-white/[0.15] hover:text-white'
          }`}
        >
          {isSelectedForEdit ? (
            <Check className="h-3 w-3 shrink-0" />
          ) : (
            <Pencil className="h-2.5 w-2.5 shrink-0" />
          )}
          <span>{isSelectedForEdit ? t.common.selected : t.common.edit}</span>
        </button>
      </div>

      {/* Subtle workspace file path row */}
      {workspaceRelPath && (
        <div className="flex items-center justify-between gap-1.5 pt-0.5 text-[10px] font-mono text-zinc-500/90 min-w-0">
          <span className="truncate" title={workspaceRelPath}>
            {workspaceRelPath}
          </span>
          {onOpenFolder && (
            <button
              type="button"
              onClick={onOpenFolder}
              title={t.common.openFolderTooltip}
              aria-label={t.common.openFolder}
              className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-zinc-500 transition-colors hover:bg-white/[0.08] hover:text-zinc-100"
            >
              <FolderOpen className="h-2.5 w-2.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
};
