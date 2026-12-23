import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Code2,
  Eye,
  Film,
  FolderOpen,
  Frame,
  Loader2,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import { formatRub, getFormatDimensions } from '../data/presets';
import { buildSandboxedSceneHtml } from '../utils/iframeWrapper';
import { estimateSceneDurationSec } from '../utils/sceneDuration';
import { useSyncedAudioTracks, type SyncedAudioTrackItem } from '../hooks/useSyncedAudioTracks';
import { AnimatedModal } from './AnimatedModal';
import { useI18n } from '../i18n';
import type { CanvasCard } from '../types/studio';

function formatTimecode(sec: number): string {
  const safe = Number.isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

interface FullscreenSceneModalProps {
  card: CanvasCard | null;
  isSelectedForEdit: boolean;
  onClose: () => void;
  onSelectForEdit: (cardId: string) => void;
  onAutoFixCard: (card: CanvasCard, errorMsg: string) => void;
  onUpdateCode: (cardId: string, newCode: string) => void;
  onRenderVideo?: (card: CanvasCard) => void;
  onCancelRender?: (cardId: string) => void;
  onOpenFolder?: (card: CanvasCard) => void;
  onDismissError?: (cardId: string) => void;
  isFixing: boolean;
  /** Voiceover attached to this scene (legacy single-track fallback). */
  linkedAudioUrl?: string;
  linkedAudioDurationSec?: number;
  /** ALL orange-pin connected audio tracks played synchronously with the scene. */
  linkedAudioTracks?: SyncedAudioTrackItem[];
}

const EMPTY_FS_AUDIO_TRACKS: SyncedAudioTrackItem[] = [];

export const FullscreenSceneModal: React.FC<FullscreenSceneModalProps> = ({
  card,
  isSelectedForEdit,
  onClose,
  onSelectForEdit,
  onAutoFixCard,
  onUpdateCode,
  onRenderVideo,
  onCancelRender,
  onOpenFolder,
  onDismissError,
  isFixing,
  linkedAudioUrl,
  linkedAudioDurationSec,
  linkedAudioTracks = EMPTY_FS_AUDIO_TRACKS,
}) => {
  const { t } = useI18n();
  const [viewMode, setViewMode] = useState<'preview' | 'code'>('preview');
  const [isPlaying, setIsPlaying] = useState(false);
  const [volume, setVolume] = useState(0.75);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [sceneDuration, setSceneDuration] = useState(0);
  const [showSafeZones, setShowSafeZones] = useState(false);
  const [replayKey, setReplayKey] = useState(1);
  const [seekVersion, setSeekVersion] = useState(0);
  const [editableCode, setEditableCode] = useState('');
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [hoverTime, setHoverTime] = useState<{ ratio: number; time: number } | null>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const scrubberRef = useRef<HTMLDivElement>(null);
  const currentTimeRef = useRef(0);
  const isPlayingRef = useRef(false);
  isPlayingRef.current = isPlaying;
  const lastOpenedCardIdRef = useRef<string | null>(null);
  const [stageSize, setStageSize] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1200,
    height: typeof window !== 'undefined' ? Math.max(420, window.innerHeight - 170) : 760,
  }));

  useEffect(() => {
    if (!card) {
      lastOpenedCardIdRef.current = null;
      setIsPlaying(false);
      if (videoRef.current) {
        try {
          videoRef.current.pause();
        } catch {
          // Ignore
        }
      }
      return;
    }
    const isFreshOpen = lastOpenedCardIdRef.current !== card.id;
    lastOpenedCardIdRef.current = card.id;

    setEditableCode(card.code ?? '');
    const staleReloadError =
      Boolean(card.code) && Boolean(card.errorMessage && /Прервано при перезагрузке/i.test(card.errorMessage));
    setRuntimeError(staleReloadError ? null : (card.errorMessage ?? null));

    if (isFreshOpen) {
      setViewMode('preview');
      setCurrentTime(0);
      currentTimeRef.current = 0;
      setSceneDuration(0);
      setIsMuted(false);
      setIsPlaying(true);
      setSeekVersion((v) => v + 1);
    } else {
      setSceneDuration(0);
    }
  }, [card?.id, card?.code, card?.durationSec, card?.errorMessage]);

  useEffect(() => {
    if (!card) return;
    const updateSize = () => {
      if (!stageRef.current) return;
      const rect = stageRef.current.getBoundingClientRect();
      setStageSize({ width: rect.width, height: rect.height });
    };
    updateSize();
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, [card, viewMode]);

  useEffect(() => {
    if (!card || card.videoSourceType === 'media-video') return;
    const handleMessage = (event: MessageEvent) => {
      const data = event.data as
        | {
            source?: string;
            cardId?: string;
            type?: string;
            currentTime?: number;
            duration?: number;
            isPlaying?: boolean;
            message?: string;
          }
        | undefined;
      if (!data || data.source !== 'ai-canvas-runtime') return;
      if (data.cardId !== `fs-${card.id}`) return;

      if (data.type === 'PLAYER_STATE') {
        if (typeof data.currentTime === 'number') {
          setCurrentTime(data.currentTime);
          currentTimeRef.current = data.currentTime;
        }
        if (typeof data.duration === 'number') setSceneDuration(data.duration);
        if (typeof data.isPlaying === 'boolean') setIsPlaying(data.isPlaying);
      } else if (data.type === 'RUNTIME_ERROR' && data.message) {
        setRuntimeError(data.message);
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [card]);

  const nativeDims = useMemo(
    () => (card ? getFormatDimensions(card.format) : { width: 1080, height: 1920 }),
    [card]
  );

  const fitScale = useMemo(() => {
    const availW = Math.max(220, stageSize.width - 32);
    const availH = Math.max(200, stageSize.height - 16);
    return Math.min(1.5, availW / nativeDims.width, availH / nativeDims.height);
  }, [nativeDims.height, nativeDims.width, stageSize.height, stageSize.width]);

  const isMediaVideo = card?.videoSourceType === 'media-video';

  const effectiveAudioTracks = useMemo<SyncedAudioTrackItem[]>(() => {
    if (linkedAudioTracks.length > 0) return linkedAudioTracks;
    if (card && linkedAudioUrl) {
      return [
        {
          id: `${card.id}-primary`,
          url: linkedAudioUrl,
          startSec: 0,
          volume: 1,
          durationSec: linkedAudioDurationSec,
        },
      ];
    }
    return EMPTY_FS_AUDIO_TRACKS;
  }, [card, linkedAudioDurationSec, linkedAudioTracks, linkedAudioUrl]);
  const hasWiredAudio = effectiveAudioTracks.length > 0;

  const explicitDurationSec =
    card && typeof card.durationSec === 'number' && Number.isFinite(card.durationSec) && card.durationSec > 0
      ? card.durationSec
      : 0;

  // Fallback length when the scene never reports one: max end across all wired audio tracks or explicit durationSec.
  const fallbackDurationSec = useMemo(() => {
    const maxAudioEnd = effectiveAudioTracks.reduce((acc, t) => {
      const end = (t.startSec ?? 0) + (Number(t.durationSec) > 0 ? Number(t.durationSec) : 0);
      return Math.max(acc, end);
    }, 0);
    const singleAudio = Number(linkedAudioDurationSec);
    const audioEst = Math.max(
      maxAudioEnd,
      Number.isFinite(singleAudio) && singleAudio > 0 ? singleAudio : 0
    );
    const baseSceneDur = explicitDurationSec > 0 ? explicitDurationSec : estimateSceneDurationSec(card?.code);
    return Math.max(1, Math.ceil(Math.max(audioEst, baseSceneDur)));
  }, [card?.code, effectiveAudioTracks, explicitDurationSec, linkedAudioDurationSec]);

  /** Scrubber length: the scene's real length when known, otherwise the estimate. */
  const duration = useMemo(
    () =>
      explicitDurationSec > 0
        ? Math.max(1, fallbackDurationSec)
        : Math.max(1, sceneDuration, fallbackDurationSec),
    [explicitDurationSec, fallbackDurationSec, sceneDuration]
  );

  // Play ALL orange-pin connected audio tracks on the host in sync with the fullscreen player.
  useSyncedAudioTracks({
    tracks: effectiveAudioTracks,
    isPlaying: Boolean(card) && viewMode === 'preview' && isPlaying,
    currentTime,
    volume,
    isMuted,
    seekVersion,
    disabled: !card || viewMode !== 'preview',
  });

  const srcDoc = useMemo(() => {
    if (!card || isMediaVideo || !card.code) return '';
    return buildSandboxedSceneHtml(card.code, `fs-${card.id}`, {
      autoPlay: true,
      defaultDuration: fallbackDurationSec,
      explicitDuration: explicitDurationSec > 0 ? fallbackDurationSec : undefined,
      muteEmbeddedAudio: hasWiredAudio,
      audioVolume: volume,
      audioMuted: isMuted,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card?.id, card?.code, isMediaVideo, fallbackDurationSec, explicitDurationSec, hasWiredAudio]);

  const fsCardId = card ? `fs-${card.id}` : '';
  const sendCmd = (type: string, extra?: Record<string, unknown>) => {
    iframeRef.current?.contentWindow?.postMessage(
      { source: 'ai-canvas-host', cardId: fsCardId, type, ...extra },
      '*'
    );
  };

  useEffect(() => {
    if (!card) return;
    if (isMediaVideo && videoRef.current) {
      videoRef.current.volume = Math.max(0, Math.min(1, volume));
      videoRef.current.muted = isMuted;
    } else {
      sendCmd('PLAYER_VOLUME', { volume, muted: isMuted });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [volume, isMuted, card?.id, isMediaVideo, replayKey]);

  // Auto-start playback when the fullscreen preview mounts, and pause immediately on unmount/close.
  useEffect(() => {
    if (!card || isMediaVideo || viewMode !== 'preview') return;
    const syncPlay = () => {
      sendCmd('PLAYER_VOLUME', { volume, muted: isMuted });
      if (isPlayingRef.current) {
        sendCmd('PLAYER_PLAY', { currentTime: currentTimeRef.current });
      } else {
        sendCmd('PLAYER_PAUSE');
      }
    };
    const timers = [100, 380, 950].map((delay) => window.setTimeout(syncPlay, delay));
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      sendCmd('PLAYER_PAUSE');
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replayKey, srcDoc, card?.id, isMediaVideo, viewMode]);

  const handleTogglePlay = () => {
    const next = !isPlayingRef.current;
    setIsPlaying(next);
    setSeekVersion((v) => v + 1);
    if (isMediaVideo && videoRef.current) {
      videoRef.current.volume = Math.max(0, Math.min(1, volume));
      videoRef.current.muted = isMuted;
      if (next) void videoRef.current.play().catch(() => {});
      else videoRef.current.pause();
    } else {
      sendCmd('PLAYER_VOLUME', { volume, muted: isMuted });
      sendCmd(
        next ? 'PLAYER_PLAY' : 'PLAYER_PAUSE',
        next ? { currentTime: currentTimeRef.current } : undefined
      );
    }
  };

  // Space hotkey toggles Play / Pause instantly inside the fullscreen preview.
  useEffect(() => {
    if (!card) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      const target = e.target as HTMLElement | null;
      const tag = (target?.tagName ?? '').toLowerCase();
      if (
        tag === 'textarea' ||
        tag === 'input' ||
        tag === 'select' ||
        target?.isContentEditable
      ) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      handleTogglePlay();
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card?.id, isMediaVideo, volume, isMuted]);

  const handleCloseModal = () => {
    setIsPlaying(false);
    if (videoRef.current) {
      try {
        videoRef.current.pause();
      } catch {
        // Ignore
      }
    }
    sendCmd('PLAYER_PAUSE');
    onClose();
  };

  const handleSeek = (timeSec: number) => {
    setCurrentTime(timeSec);
    currentTimeRef.current = timeSec;
    setSeekVersion((v) => v + 1);
    if (isMediaVideo && videoRef.current) {
      videoRef.current.currentTime = timeSec;
    } else {
      sendCmd('PLAYER_SEEK', { timeSec });
    }
  };

  const handleRestart = () => {
    setCurrentTime(0);
    currentTimeRef.current = 0;
    setIsPlaying(true);
    setSeekVersion((v) => v + 1);
    if (isMediaVideo && videoRef.current) {
      videoRef.current.currentTime = 0;
      void videoRef.current.play().catch(() => {});
    } else if (card?.runtime === 'react-motion') {
      setReplayKey((k) => k + 1);
    } else {
      sendCmd('PLAYER_RESTART');
    }
  };

  const isRendering = card?.status === 'rendering';
  const progressPct = Math.max(0, Math.min(100, Math.round(card?.progressPercent ?? 0)));
  const progressStage = card?.progressStage || t.cards.generatingStage;
  const hasLivePreview = Boolean(
    card && ((isMediaVideo && card.mediaUrl) || (!isMediaVideo && card.code))
  );
  const canRenderVideo = Boolean(card?.code && !isMediaVideo);
  const clampedCurrent = Math.max(0, Math.min(duration, currentTime));
  const playedRatio = duration > 0 ? clampedCurrent / duration : 0;

  const getRatioFromClientX = (clientX: number): number => {
    const el = scrubberRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };

  useEffect(() => {
    if (!isScrubbing) return;
    const onMove = (e: PointerEvent) => {
      const ratio = getRatioFromClientX(e.clientX);
      const t = ratio * duration;
      setHoverTime({ ratio, time: t });
      handleSeek(t);
    };
    const onUp = () => setIsScrubbing(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isScrubbing, duration]);

  return (
    <AnimatedModal
      isOpen={Boolean(card)}
      onClose={handleCloseModal}
      containerClassName="flex items-center justify-center p-2 sm:p-4"
    >
      {card && (
        <div className="mx-auto flex h-[88vh] max-h-[88vh] w-full max-w-[92vw] flex-col overflow-y-auto rounded-2xl border border-white/[0.1] bg-[#08090C]/98 shadow-[0_32px_90px_rgba(0,0,0,0.88)]">
          <header className="shrink-0 flex flex-wrap items-center justify-between gap-2 sm:gap-4 border-b border-white/[0.08] bg-[#0D0F14] px-4 sm:px-5 py-2.5">
            <div className="flex items-center gap-3 min-w-0">
              <h2 className="truncate text-[13px] font-medium text-zinc-100">{card.title}</h2>
              <span className="font-mono text-[11px] tabular-nums text-zinc-500 whitespace-nowrap">
                v{card.version} · {card.format} · {formatRub(card.costRub)}
                {hasWiredAudio ? ` · ${effectiveAudioTracks.length} ${t.cards.audioCountSuffix}` : ''}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="hidden md:inline-block rounded-md border border-white/[0.08] bg-white/[0.02] px-2 py-1 font-mono text-[10px] text-zinc-500">
                Space — Play/Pause
              </span>

              {canRenderVideo && onRenderVideo && (
                isRendering ? (
                  onCancelRender && (
                    <button
                      type="button"
                      onClick={() => onCancelRender(card.id)}
                      title={t.cards.cancelRenderTitle}
                      className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.03] px-2.5 text-[11px] font-medium text-zinc-300 transition-colors hover:border-rose-500/40 hover:bg-rose-500/15 hover:text-rose-200"
                    >
                      <X className="h-3 w-3" />
                      <span>{t.common.stop}</span>
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    onClick={() => onRenderVideo(card)}
                    title={t.fullscreen.renderBtn}
                    className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 text-[11px] font-medium text-zinc-300 transition-colors hover:border-white/[0.16] hover:bg-white/[0.06] hover:text-zinc-100"
                  >
                    <Film className="h-3 w-3" />
                    <span className="hidden sm:inline">{t.fullscreen.renderShort}</span>
                  </button>
                )
              )}

              {onOpenFolder && card.workspaceRelPath && (
                <button
                  type="button"
                  onClick={() => onOpenFolder(card)}
                  title={t.common.openFolderTooltip}
                  aria-label={t.common.openFolder}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-zinc-400 transition-colors hover:bg-white/[0.07] hover:text-zinc-100"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                </button>
              )}

              {!isMediaVideo && (
                <div className="flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-white/[0.02] p-0.5">
                  <button
                    type="button"
                    onClick={() => setViewMode('preview')}
                    className={`inline-flex h-6 items-center gap-1.5 rounded-[6px] px-2.5 text-[11.5px] font-medium transition-colors ${
                      viewMode === 'preview' ? 'bg-white/[0.1] text-zinc-100' : 'text-zinc-500 hover:text-zinc-200'
                    }`}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>{t.fullscreen.previewTab}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('code')}
                    className={`inline-flex h-6 items-center gap-1.5 rounded-[6px] px-2.5 text-[11.5px] font-medium transition-colors ${
                      viewMode === 'code' ? 'bg-white/[0.1] text-zinc-100' : 'text-zinc-500 hover:text-zinc-200'
                    }`}
                  >
                    <Code2 className="h-3.5 w-3.5" />
                    <span>{t.fullscreen.codeTab}</span>
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={handleCloseModal}
                aria-label={t.common.close}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-zinc-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </header>

          <div
            ref={stageRef}
            className="relative flex flex-1 min-h-0 overflow-hidden items-center justify-center px-3 py-3 sm:px-5"
          >
            {viewMode === 'preview' ? (
              isRendering && !hasLivePreview ? (
                <div className="rendering-glow-border">
                  <div className="flex h-[400px] w-[340px] flex-col items-center justify-center gap-3.5 rounded-[12px] bg-[#0D0F14] px-7 text-center">
                    <span className="font-mono text-[12px] tabular-nums text-zinc-400">
                      <span className="font-medium text-zinc-100">{progressPct}%</span>
                      <span className="mx-1.5 text-zinc-600">·</span>
                      <span>{progressStage}</span>
                    </span>
                    <div className="h-[2px] w-full overflow-hidden rounded-full bg-white/[0.1]">
                      <div
                        className="h-full rounded-full bg-zinc-200 transition-[width] duration-300 ease-out"
                        style={{ width: `${Math.max(4, progressPct)}%` }}
                      />
                    </div>
                    <p className="text-[11px] leading-relaxed text-zinc-600">
                      {t.fullscreen.interactivePendingHint}
                    </p>
                  </div>
                </div>
              ) : (
                <div
                  className={`relative overflow-hidden rounded-xl border bg-[#0C0D12] shadow-2xl ${
                    isRendering ? 'border-white/[0.26] ring-1 ring-white/[0.12]' : 'border-white/[0.08]'
                  }`}
                  style={{
                    width: `${Math.round(nativeDims.width * fitScale)}px`,
                    height: `${Math.round(nativeDims.height * fitScale)}px`,
                  }}
                >
                  {isMediaVideo && card.mediaUrl ? (
                    <video
                      ref={videoRef}
                      src={card.mediaUrl}
                      autoPlay
                      loop
                      playsInline
                      preload="metadata"
                      onLoadedMetadata={() => {
                        if (videoRef.current) {
                          videoRef.current.volume = Math.max(0, Math.min(1, volume));
                          videoRef.current.muted = isMuted;
                          if (isFinite(videoRef.current.duration)) {
                            setSceneDuration(Math.max(1, videoRef.current.duration));
                          }
                          if (isPlayingRef.current) {
                            void videoRef.current.play().catch(() => {});
                          }
                        }
                      }}
                      onTimeUpdate={() => {
                        if (videoRef.current) setCurrentTime(videoRef.current.currentTime);
                      }}
                      className="h-full w-full object-contain bg-black"
                    />
                  ) : (
                    <iframe
                      key={replayKey}
                      ref={iframeRef}
                      title={card.title}
                      sandbox="allow-scripts"
                      allow="autoplay"
                      srcDoc={srcDoc}
                      className="origin-top-left border-0 bg-[#0C0D12]"
                      style={{
                        width: `${nativeDims.width}px`,
                        height: `${nativeDims.height}px`,
                        transform: `scale(${fitScale})`,
                      }}
                    />
                  )}

                  {showSafeZones && card.format === '9:16' && (
                    <div className="pointer-events-none absolute inset-0 z-20">
                      <div
                        className="absolute left-0 right-0 top-0 border-b border-dashed border-rose-400/75 bg-rose-500/[0.12] px-3 pb-1 flex items-end justify-between"
                        style={{ height: '11.45%' }}
                      >
                        <span className="font-mono text-[10px] text-rose-200">Top Safe · 220px</span>
                      </div>
                      <div
                        className="absolute right-0 border-l border-dashed border-amber-400/70 bg-amber-500/[0.08]"
                        style={{ top: '45%', bottom: '17.7%', width: '12.96%' }}
                      />
                      <div
                        className="absolute bottom-0 left-0 right-0 border-t border-dashed border-rose-400/75 bg-rose-500/[0.12] px-3 pt-1"
                        style={{ height: '17.7%' }}
                      >
                        <span className="font-mono text-[10px] text-rose-200">
                          Bottom Safe · 340px
                        </span>
                      </div>
                    </div>
                  )}

                  {isRendering && (
                    <div className="absolute top-3 right-3 z-30 w-64 rounded-lg border border-white/[0.1] bg-[#0D0F14]/92 px-3 py-2.5 shadow-2xl backdrop-blur-md">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex min-w-0 items-center gap-1.5 font-mono text-[11px] tabular-nums text-zinc-400">
                          <Loader2 className="h-3 w-3 shrink-0 animate-spin text-zinc-300" />
                          <span className="truncate">
                            <span className="font-medium text-zinc-100">{progressPct}%</span>
                            <span className="mx-1.5 text-zinc-600">·</span>
                            <span>{progressStage}</span>
                          </span>
                        </span>
                        {onCancelRender && (
                          <button
                            type="button"
                            onClick={() => onCancelRender(card.id)}
                            title={t.cards.cancelRenderTitle}
                            aria-label={t.cards.cancelRenderTitle}
                            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border border-white/[0.12] bg-white/[0.04] text-zinc-400 transition-colors hover:border-rose-500/40 hover:bg-rose-500/15 hover:text-rose-200"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                      <div className="mt-2 h-[2px] w-full overflow-hidden rounded-full bg-white/[0.1]">
                        <div
                          className="h-full rounded-full bg-zinc-200 transition-[width] duration-200 ease-out"
                          style={{ width: `${Math.max(4, progressPct)}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )
            ) : (
              <div className="flex h-full w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#0D0F14]">
                <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-2 text-xs">
                  <span className="font-mono text-zinc-500">index.html</span>
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateCode(card.id, editableCode);
                      setViewMode('preview');
                    }}
                    className="rounded-md bg-zinc-100 px-3 py-1 text-xs font-medium text-zinc-950 transition-colors hover:bg-white"
                  >
                    {t.fullscreen.applyCode}
                  </button>
                </div>
                <textarea
                  value={editableCode}
                  onChange={(e) => setEditableCode(e.target.value)}
                  spellCheck={false}
                  className="flex-1 w-full resize-none bg-transparent p-4 font-mono text-xs leading-relaxed text-zinc-200 focus:outline-none"
                />
              </div>
            )}

            {runtimeError && !isMediaVideo && (
              <div className="absolute bottom-4 left-1/2 z-30 flex w-[min(600px,94%)] -translate-x-1/2 items-center justify-between gap-2.5 rounded-xl border border-white/[0.1] bg-[#0D0F14]/95 px-3.5 py-2.5 shadow-2xl backdrop-blur-md">
                <div className="flex items-center gap-2 min-w-0">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                  <p className="truncate font-mono text-xs text-zinc-200" title={runtimeError}>
                    {runtimeError}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isFixing}
                    onClick={() => onAutoFixCard(card, runtimeError)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-2.5 py-1.5 text-[11px] font-medium text-zinc-950 hover:bg-white disabled:opacity-50"
                  >
                    {isFixing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Wrench className="h-3.5 w-3.5" />
                    )}
                    <span>{t.fullscreen.fixBtn}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRuntimeError(null);
                      onDismissError?.(card.id);
                    }}
                    title={t.common.dismissNotice}
                    aria-label={t.common.dismissNotice}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Sleek minimalist bottom dock */}
          <div className="mx-auto w-full max-w-4xl shrink-0 px-4 pb-3.5">
            <div className="rounded-xl border border-white/[0.08] bg-[#0D0F14]/96 px-4 pt-2 pb-2.5 shadow-[0_18px_50px_rgba(0,0,0,0.65)] backdrop-blur-xl">
              {/* Wide smooth timeline scrubber with enlarged hit area & hover time tooltip */}
              <div
                ref={scrubberRef}
                role="slider"
                aria-label={t.fullscreen.scrubAria}
                aria-valuemin={0}
                aria-valuemax={Math.round(duration)}
                aria-valuenow={Math.round(clampedCurrent)}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowRight') handleSeek(Math.min(duration, clampedCurrent + 1));
                  if (e.key === 'ArrowLeft') handleSeek(Math.max(0, clampedCurrent - 1));
                }}
                onPointerMove={(e) => {
                  const ratio = getRatioFromClientX(e.clientX);
                  setHoverTime({ ratio, time: ratio * duration });
                }}
                onPointerLeave={() => {
                  if (!isScrubbing) setHoverTime(null);
                }}
                onPointerDown={(e) => {
                  e.preventDefault();
                  const ratio = getRatioFromClientX(e.clientX);
                  const t = ratio * duration;
                  setHoverTime({ ratio, time: t });
                  setIsScrubbing(true);
                  handleSeek(t);
                }}
                className="group relative flex h-6 w-full cursor-pointer items-center select-none focus:outline-none"
              >
                {hoverTime && (
                  <div
                    className="pointer-events-none absolute -top-6 -translate-x-1/2 rounded-md border border-white/[0.1] bg-[#14171F] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-zinc-100 shadow-lg"
                    style={{ left: `${Math.max(3, Math.min(97, hoverTime.ratio * 100))}%` }}
                  >
                    {formatTimecode(hoverTime.time)}
                  </div>
                )}

                <div className="relative h-[3px] w-full overflow-visible rounded-full bg-white/[0.12] transition-[height] duration-100 group-hover:h-[4px]">
                  {hoverTime && (
                    <div
                      className="pointer-events-none absolute inset-y-0 left-0 rounded-full bg-white/[0.16]"
                      style={{ width: `${hoverTime.ratio * 100}%` }}
                    />
                  )}
                  <div
                    className="absolute inset-y-0 left-0 rounded-full bg-zinc-100"
                    style={{ width: `${playedRatio * 100}%` }}
                  />
                  <div
                    className="pointer-events-none absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-zinc-100 shadow-[0_0_0_2px_rgba(13,15,20,0.95)] transition-transform duration-100 group-hover:scale-125"
                    style={{ left: `${playedRatio * 100}%` }}
                  />
                </div>
              </div>

              {/* Single compact controls row */}
              <div className="mt-1 flex flex-wrap items-center justify-between gap-2 sm:gap-3">
                <div className="flex min-w-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleTogglePlay}
                    title={isPlaying ? t.fullscreen.pauseSpace : t.fullscreen.playSpace}
                    aria-label={isPlaying ? t.cards.pause : t.cards.play}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-zinc-100 text-zinc-950 transition-colors hover:bg-white"
                  >
                    {isPlaying ? (
                      <Pause className="h-3.5 w-3.5" />
                    ) : (
                      <Play className="h-3.5 w-3.5 translate-x-[0.5px]" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleRestart}
                    title={t.fullscreen.restartFromStart}
                    aria-label={t.fullscreen.restartFromStart}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>

                  {card.format === '9:16' && (
                    <button
                      type="button"
                      onClick={() => setShowSafeZones((prev) => !prev)}
                      title={t.fullscreen.safeZones916}
                      aria-label={t.fullscreen.safeZones916}
                      aria-pressed={showSafeZones}
                      className={`inline-flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
                        showSafeZones
                          ? 'bg-white/[0.12] text-zinc-100'
                          : 'text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100'
                      }`}
                    >
                      <Frame className="h-3.5 w-3.5" />
                    </button>
                  )}

                  <span aria-hidden="true" className="mx-1 h-4 w-px bg-white/[0.08]" />

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setIsMuted((m) => !m)}
                      title={isMuted || volume === 0 ? t.cards.unmuteAudio : t.cards.muteAudio}
                      aria-label={isMuted || volume === 0 ? t.cards.unmuteAudio : t.cards.muteAudio}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
                    >
                      {isMuted || volume === 0 ? (
                        <VolumeX className="h-3.5 w-3.5" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={isMuted ? 0 : volume}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setVolume(v);
                        if (v > 0 && isMuted) setIsMuted(false);
                      }}
                      aria-label={t.cards.volumeAria}
                      className="timeline-scrubber h-1 w-16 cursor-pointer sm:w-20"
                    />
                  </div>

                  <span className="ml-2 font-mono text-[11px] tabular-nums text-zinc-400 whitespace-nowrap">
                    <span className="text-zinc-100">{formatTimecode(clampedCurrent)}</span>
                    <span className="mx-1 text-zinc-600">/</span>
                    <span>{formatTimecode(duration)}</span>
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onSelectForEdit(card.id);
                    handleCloseModal();
                  }}
                  className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg px-3 text-[12px] font-medium transition-colors ${
                    isSelectedForEdit
                      ? 'border border-white/[0.16] bg-white/[0.1] text-zinc-100 hover:bg-white/[0.14]'
                      : 'bg-zinc-100 text-zinc-950 hover:bg-white'
                  }`}
                >
                  {isSelectedForEdit ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      <span>{t.common.selected}</span>
                    </>
                  ) : (
                    <>
                      <Pencil className="h-3 w-3" />
                      <span>{t.common.edit}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </AnimatedModal>
  );
};
