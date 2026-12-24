import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  FileCode2,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Pencil,
  Scissors,
  SlidersHorizontal,
  Trash2,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import { formatBytes, formatRub, getFormatDimensions } from '../data/presets';
import { useI18n } from '../i18n';
import { useNodeScrollGuard } from '../hooks/useNodeScrollGuard';
import { buildSandboxedSceneHtml } from '../utils/iframeWrapper';
import {
  getCardSourcePinType,
  getPinHexColor,
  normalizeFilterConfig,
  type FilterUpstreamAssets,
} from '../utils/linkedAudio';
import { getSplitterBodyHeight, getSplitterChunkCenterY } from '../utils/scriptSplitter';
import { estimateSceneDurationSec } from '../utils/sceneDuration';
import { useSyncedAudioTracks, type SyncedAudioTrackItem } from '../hooks/useSyncedAudioTracks';
import { AudioCardPlayer } from './AudioCardPlayer';
import {
  AudioDuckingNodeBody,
  EXTRA_NODE_ICONS,
  GeneratorNodeBody,
  ImagePrepNodeBody,
  PremiereXmlNodeBody,
  PromptNodeBody,
  ScriptSplitterNodeBody,
  SequenceNodeBody,
  StyleVariablesNodeBody,
  SubtitlesStyleNodeBody,
  VideoTrimNodeBody,
} from './BlueprintExtraNodes';
import { ScenePlayerControls } from './ScenePlayerControls';
import type {
  AudioDuckingConfig,
  CanvasCard as CanvasCardType,
  CanvasConnection,
  GeneratorConfig,
  ImagePrepConfig,
  InheritanceFilterConfig,
  PinType,
  PortSide,
  PremiereXmlConfig,
  PromptNodeConfig,
  SceneFormat,
  ScriptChunk,
  ScriptSplitterConfig,
  SequenceConfig,
  StyleVariablesConfig,
  SubtitlesStyleConfig,
  VideoTrimConfig,
} from '../types/studio';

export interface ActiveDraftWireInfo {
  fromCardId: string;
  fromCardIds?: string[];
  fromSide: PortSide;
  pinType: PinType;
  fromPinId?: string;
}

export interface ConnectedPinFlags {
  leftExec: boolean;
  rightExec: boolean;
  leftAudio: boolean;
  rightAudio: boolean;
  leftImage: boolean;
  rightImage: boolean;
  leftData: boolean;
  rightData: boolean;
  pinIds?: Record<string, boolean>;
}

interface CanvasCardProps {
  card: CanvasCardType;
  zoom: number;
  isSelectedForEdit: boolean;
  /** True when card is included in the active marquee / Ctrl+click multi-selection. */
  isMultiSelected?: boolean;
  /** Explicit stacking z-index managed by InfiniteCanvas so clicked/dragged cards stay on top. */
  zIndex?: number;
  /** Audio card has at least one orange wire connected to a video scene. */
  isAudioAttached?: boolean;
  /** Stable label such as "Аудио #1", "Аудио #2" for audio cards. */
  audioBadgeLabel?: string;
  /** Connected pin states so wired pins remain cleanly visible. */
  connectedPins?: ConnectedPinFlags;
  /** Attached TTS voiceover URL: played in sync with the live scene preview. */
  linkedAudioUrl?: string;
  /** Real duration of the attached voiceover, in seconds. */
  linkedAudioDurationSec?: number;
  /** ALL orange-pin wired audio tracks (played & seeked synchronously on the host). */
  linkedAudioTracks?: SyncedAudioTrackItem[];
  /** Number of audio tracks currently wired to this video card. */
  linkedAudioCount?: number;
  /** True while this card is open in the fullscreen modal (mutes/pauses mini-player). */
  isPausedByFullscreen?: boolean;
  /** False when card sits well outside the current viewport (skips mounting heavy iframe). */
  isInViewport?: boolean;
  /** Incremented by InfiniteCanvas on a quick Space tap for the selected video card. */
  playToggleSignal?: number;
  isCanvasInteracting: boolean;
  draftWireInfo?: ActiveDraftWireInfo | null;
  compatiblePins?: Partial<Record<PinType, { left: boolean; right: boolean }>>;
  onMove: (cardId: string, x: number, y: number) => void;
  onBringToFront?: (cardId: string) => void;
  onSelectSingleCard?: (cardId: string) => void;
  onToggleMultiSelect?: (cardId: string) => void;
  /** Returns true if InfiniteCanvas took over dragging the entire multi-selection. */
  onStartGroupDrag?: (cardId: string, clientX: number, clientY: number) => boolean;
  onOpenFullscreen: (cardId: string) => void;
  onSelectForEdit: (cardId: string) => void;
  onRenderVideo?: (card: CanvasCardType) => void;
  onCancelRender?: (cardId: string) => void;
  onOpenFolder?: (card: CanvasCardType) => void;
  onRequestDelete: (card: CanvasCardType) => void;
  onRuntimeError: (cardId: string, message: string) => void;
  onDismissError?: (cardId: string) => void;
  onRenameCard?: (cardId: string, customName: string) => void;
  onChangeFormat?: (cardId: string, format: SceneFormat) => void;
  /** Upstream inherited assets arriving into an Inheritance Filter node (before its own toggles). */
  filterUpstreamAssets?: FilterUpstreamAssets;
  /** Stable "Аудио #1", "Аудио #2" labels so filter checklists display exact audio track names. */
  audioLabelMap?: Map<string, string>;
  onUpdateFilterConfig?: (cardId: string, config: InheritanceFilterConfig) => void;
  // Extended Blueprint nodes props
  sequenceSlotCount?: number;
  sequenceConnectedScenes?: Array<{ slotIndex: number; pinId: string; card: CanvasCardType }>;
  sequenceGlobalAudioCount?: number;
  promptLinks?: { targetScenes: CanvasCardType[]; inputCount: number };
  promptProgress?: { current: number; total: number } | null;
  duckingVoiceCard?: CanvasCardType;
  duckingMusicCard?: CanvasCardType;
  splitterLinkedFileText?: string;
  splitterLinkedAudioCard?: CanvasCardType;
  isSplitterSplittingAudio?: boolean;
  isSplitterTranscribing?: boolean;
  generatorContextCounts?: {
    audios: number;
    images: number;
    files: number;
    hasStyle: boolean;
    chunks: number;
  };
  trimSourceCard?: CanvasCardType;
  imagePrepInputCard?: CanvasCardType;
  xmlMediaCard?: CanvasCardType;
  xmlScriptCard?: CanvasCardType;
  onUpdatePromptConfig?: (cardId: string, config: PromptNodeConfig) => void;
  onRunPromptGeneration?: (card: CanvasCardType) => void;
  onCancelPromptGeneration?: (cardId: string) => void;
  onUpdateFileContent?: (cardId: string, content: string) => void;
  onUpdateSequenceConfig?: (cardId: string, config: SequenceConfig) => void;
  onUpdateStyleConfig?: (cardId: string, config: StyleVariablesConfig) => void;
  onUpdateSplitterConfig?: (cardId: string, config: ScriptSplitterConfig) => void;
  onSplitScriptWithAudio?: (card: CanvasCardType, chunks: ScriptSplitterConfig['chunks']) => void;
  onTranscribeSplitter?: (card: CanvasCardType, autoSplitAfter?: boolean) => void;
  onUpdateDuckingConfig?: (cardId: string, config: AudioDuckingConfig) => void;
  onUpdateGeneratorConfig?: (cardId: string, config: GeneratorConfig) => void;
  onUpdateSubtitlesConfig?: (cardId: string, config: SubtitlesStyleConfig) => void;
  onUpdateTrimConfig?: (cardId: string, config: VideoTrimConfig) => void;
  onUpdateImagePrepConfig?: (cardId: string, config: ImagePrepConfig) => void;
  onUpdatePremiereXmlConfig?: (cardId: string, config: PremiereXmlConfig) => void;
  onGeneratePremiereXml?: (card: CanvasCardType) => void;
  onRenderSequence?: (card: CanvasCardType) => void;
  onStartConnection: (
    cardId: string,
    side: PortSide,
    pinType: PinType,
    clientX: number,
    clientY: number,
    pinId?: string
  ) => void;
  onCompleteConnection: (cardId: string, side: PortSide, pinType: PinType, pinId?: string) => void;
}

export function getCardPreviewBox(
  format: CanvasCardType['format'],
  cardType: CanvasCardType['cardType'],
  splitterChunks?: ScriptChunk[]
): { width: number; height: number } {
  if (cardType === 'audio') {
    return { width: 328, height: 152 };
  }
  if (cardType === 'file') {
    return { width: 320, height: 112 };
  }
  if (cardType === 'filter') {
    return { width: 296, height: 224 };
  }
  if (cardType === 'prompt') {
    return { width: 320, height: 268 };
  }
  if (cardType === 'sequence') {
    return { width: 288, height: 220 };
  }
  if (cardType === 'style') {
    return { width: 292, height: 222 };
  }
  if (cardType === 'splitter') {
    return { width: 316, height: getSplitterBodyHeight(splitterChunks ?? []) };
  }
  if (cardType === 'ducking') {
    return { width: 296, height: 186 };
  }
  if (cardType === 'generator') {
    return { width: 316, height: 288 };
  }
  if (cardType === 'subtitles') {
    return { width: 296, height: 266 };
  }
  if (cardType === 'trim') {
    return { width: 292, height: 214 };
  }
  if (cardType === 'image-prep') {
    return { width: 288, height: 218 };
  }
  if (cardType === 'premiere-xml') {
    return { width: 304, height: 282 };
  }
  if (format === '9:16') return { width: 280, height: 498 };
  if (format === '1:1') return { width: 330, height: 330 };
  return { width: 432, height: 243 };
}

function getCardFooterHeight(cardType: CanvasCardType['cardType']): number {
  if (cardType === 'video') return 72;
  if (
    cardType === 'audio' ||
    cardType === 'filter' ||
    cardType === 'prompt' ||
    cardType === 'sequence' ||
    cardType === 'style' ||
    cardType === 'splitter' ||
    cardType === 'ducking' ||
    cardType === 'generator' ||
    cardType === 'subtitles' ||
    cardType === 'trim' ||
    cardType === 'image-prep' ||
    cardType === 'premiere-xml'
  ) {
    return 0;
  }
  return 44;
}

const VIDEO_PIN_OFFSETS: Record<PinType, number> = {
  exec: -48,
  audio: -16,
  image: 16,
  data: 48,
};

/** Exact world-space center coordinates for symmetric Blueprints typed pins & multi-slot pins. */
export function getCardPinPosition(
  card: CanvasCardType,
  side: PortSide,
  pinType: PinType = 'exec',
  pinId?: string,
  allConnections?: CanvasConnection[]
): { x: number; y: number } {
  const box = getCardPreviewBox(card.format, card.cardType, card.splitterConfig?.chunks);
  const headerH = 42;
  const footerH = getCardFooterHeight(card.cardType);
  const totalH = headerH + box.height + footerH;
  const x = side === 'left' ? card.x : card.x + box.width;

  if (card.cardType === 'video') {
    const center = Math.round(totalH * 0.44);
    const offset = VIDEO_PIN_OFFSETS[pinType] ?? 0;
    return { x, y: card.y + center + offset };
  }

  if (card.cardType === 'prompt') {
    return { x, y: card.y + Math.round(totalH / 2) };
  }

  if (card.cardType === 'generator') {
    const center = Math.round(totalH / 2);
    if (side === 'right') {
      return { x, y: card.y + center + (pinType === 'data' ? 18 : -18) };
    }
    const offset = VIDEO_PIN_OFFSETS[pinType] ?? 0;
    return { x, y: card.y + center + offset };
  }

  if (card.cardType === 'sequence') {
    if (side === 'right') {
      return { x, y: card.y + 66 };
    }
    if (pinType === 'audio' || pinId === 'audio-global') {
      let maxIdx = -1;
      for (const c of allConnections ?? []) {
        if (c.toCardId !== card.id || (c.pinType && c.pinType !== 'exec')) continue;
        const m = /^then-(\d+)$/.exec(c.toPinId || '');
        if (m) maxIdx = Math.max(maxIdx, Number(m[1]));
      }
      const slotCount = Math.max(2, maxIdx + 2);
      return { x, y: card.y + 66 + slotCount * 28 };
    }
    const m = /^then-(\d+)$/.exec(pinId || '');
    const slotIdx = m ? Number(m[1]) : 0;
    return { x, y: card.y + 66 + slotIdx * 28 };
  }

  if (card.cardType === 'splitter') {
    if (side === 'left') {
      if (pinType === 'exec' || pinId === 'video-in') {
        return { x, y: card.y + 154 };
      }
      if (pinType === 'audio' || pinId === 'audio-in') {
        return { x, y: card.y + 124 };
      }
      return { x, y: card.y + 88 };
    }
    const chunks = card.splitterConfig?.chunks ?? [];
    const cleanId = (pinId || '').replace(/^audio-/, '');
    const m = /^scene-(\d+)$/.exec(cleanId);
    const chunkIdx = m ? Number(m[1]) : 0;
    const baseY = card.y + getSplitterChunkCenterY(chunks, chunkIdx);
    if (pinType === 'audio' || (pinId || '').startsWith('audio-')) {
      return { x, y: baseY + 8 };
    }
    return { x, y: baseY - 8 };
  }

  if (card.cardType === 'ducking') {
    if (side === 'right') {
      return { x, y: card.y + 80 };
    }
    if (pinId === 'music-in') {
      return { x, y: card.y + 94 };
    }
    return { x, y: card.y + 66 };
  }

  if (card.cardType === 'trim') {
    const center = Math.round(totalH / 2);
    if (side === 'right') return { x, y: card.y + center };
    return { x, y: card.y + center + (pinType === 'image' ? 18 : -18) };
  }

  if (card.cardType === 'premiere-xml') {
    const center = Math.round(totalH / 2);
    if (side === 'right') return { x, y: card.y + center };
    const off = pinType === 'exec' ? -30 : pinType === 'audio' ? 0 : 30;
    return { x, y: card.y + center + off };
  }

  // Audio, Image, Style, Subtitles, Image Prep, Filter, and Data/File cards place their typed pin vertically centered.
  return { x, y: card.y + Math.round(totalH / 2) };
}

export function getCardPortPosition(
  card: CanvasCardType,
  side: PortSide
): { x: number; y: number } {
  return getCardPinPosition(card, side, getCardSourcePinType(card));
}

const EMPTY_AUDIO_TRACKS: SyncedAudioTrackItem[] = [];

const CanvasCardInner: React.FC<CanvasCardProps> = ({
  card,
  zoom,
  isSelectedForEdit,
  isMultiSelected = false,
  zIndex = 1,
  isAudioAttached = false,
  audioBadgeLabel,
  connectedPins,
  linkedAudioUrl,
  linkedAudioDurationSec,
  linkedAudioTracks = EMPTY_AUDIO_TRACKS,
  linkedAudioCount = 0,
  isPausedByFullscreen = false,
  isInViewport = true,
  playToggleSignal = 0,
  isCanvasInteracting: _isCanvasInteracting,
  draftWireInfo = null,
  compatiblePins,
  onMove,
  onBringToFront,
  onSelectSingleCard,
  onToggleMultiSelect,
  onStartGroupDrag,
  onOpenFullscreen,
  onSelectForEdit,
  onRenderVideo,
  onCancelRender,
  onOpenFolder,
  onRequestDelete,
  onRuntimeError,
  onDismissError,
  onRenameCard,
  onChangeFormat,
  filterUpstreamAssets,
  audioLabelMap,
  onUpdateFilterConfig,
  sequenceSlotCount = 2,
  sequenceConnectedScenes = [],
  sequenceGlobalAudioCount = 0,
  promptLinks,
  promptProgress,
  duckingVoiceCard,
  duckingMusicCard,
  splitterLinkedFileText,
  splitterLinkedAudioCard,
  isSplitterSplittingAudio,
  isSplitterTranscribing,
  generatorContextCounts,
  trimSourceCard,
  imagePrepInputCard,
  xmlMediaCard,
  xmlScriptCard,
  onUpdatePromptConfig,
  onRunPromptGeneration,
  onCancelPromptGeneration,
  onUpdateFileContent,
  onUpdateSequenceConfig,
  onUpdateStyleConfig,
  onUpdateSplitterConfig,
  onSplitScriptWithAudio,
  onTranscribeSplitter,
  onUpdateDuckingConfig,
  onUpdateGeneratorConfig,
  onUpdateSubtitlesConfig,
  onUpdateTrimConfig,
  onUpdateImagePrepConfig,
  onUpdatePremiereXmlConfig,
  onGeneratePremiereXml,
  onRenderSequence,
  onStartConnection,
  onCompleteConnection,
}) => {
  const { t } = useI18n();
  const [isDragging, setIsDragging] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [volume, setVolume] = useState(0.5);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [sceneDuration, setSceneDuration] = useState(0);
  const [showSafeZones, setShowSafeZones] = useState(false);
  const [replayKey, setReplayKey] = useState(1);
  const [seekVersion, setSeekVersion] = useState(0);
  const [isRenaming, setIsRenaming] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [isFormatMenuOpen, setIsFormatMenuOpen] = useState(false);
  const [isFileExpanded, setIsFileExpanded] = useState(false);
  const [fileDraft, setFileDraft] = useState(card.fileContent ?? '');
  const [fileSavedBadge, setFileSavedBadge] = useState(false);
  const fileSaveTimerRef = useRef<number | null>(null);
  const fileSavedBadgeTimerRef = useRef<number | null>(null);
  const fileTextareaRef = useRef<HTMLTextAreaElement>(null);
  const [formatMenuPos, setFormatMenuPos] = useState<{
    top: number;
    left: number;
    width: number;
    flipUp: boolean;
  } | null>(null);
  const [expandedFilterCategories, setExpandedFilterCategories] = useState<{
    images: boolean;
    audios: boolean;
    files: boolean;
  }>({ images: false, audios: false, files: false });
  const renameInputRef = useRef<HTMLInputElement>(null);
  const formatTriggerRef = useRef<HTMLButtonElement>(null);
  const formatMenuRef = useRef<HTMLDivElement>(null);
  const filterScrollRef = useRef<HTMLDivElement>(null);
  const lastToggleSignalRef = useRef(playToggleSignal);

  useNodeScrollGuard(filterScrollRef, isMultiSelected, card.cardType);
  useNodeScrollGuard(fileTextareaRef, isFileExpanded && (isMultiSelected || isSelectedForEdit), `${fileDraft.length}`);

  useEffect(() => {
    setFileDraft(card.fileContent ?? '');
  }, [card.fileContent, card.id]);

  useEffect(() => {
    return () => {
      if (fileSaveTimerRef.current) window.clearTimeout(fileSaveTimerRef.current);
      if (fileSavedBadgeTimerRef.current) window.clearTimeout(fileSavedBadgeTimerRef.current);
    };
  }, []);

  const isEditableTextFile =
    card.cardType === 'file' &&
    ['txt', 'md'].includes((card.fileExt || card.fileName?.split('.').pop() || '').toLowerCase());

  const flushFileSave = useCallback(
    (nextVal: string) => {
      if (fileSaveTimerRef.current) {
        window.clearTimeout(fileSaveTimerRef.current);
        fileSaveTimerRef.current = null;
      }
      if (!onUpdateFileContent) return;
      if (nextVal === (card.fileContent ?? '')) return;
      onUpdateFileContent(card.id, nextVal);
      setFileSavedBadge(true);
      if (fileSavedBadgeTimerRef.current) window.clearTimeout(fileSavedBadgeTimerRef.current);
      fileSavedBadgeTimerRef.current = window.setTimeout(() => setFileSavedBadge(false), 1800);
    },
    [card.fileContent, card.id, onUpdateFileContent]
  );

  useEffect(() => {
    if (isRenaming && renameInputRef.current) {
      renameInputRef.current.focus();
      renameInputRef.current.select();
    }
  }, [isRenaming]);

  const isMediaVideo = card.cardType === 'video' && card.videoSourceType === 'media-video';
  const showHeaderFormatDropdown = Boolean(
    onChangeFormat &&
      ((card.cardType === 'video' && !isMediaVideo) ||
        (card.cardType === 'generator' &&
          card.generatorConfig?.mode !== 'image' &&
          card.generatorConfig?.mode !== 'markdown' &&
          card.generatorConfig?.mode !== 'txt'))
  );

  const updateFormatMenuPosition = useCallback(() => {
    const el = formatTriggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const width = Math.max(rect.width, 84);
    const estimatedH = 3 * 28 + 10;
    const spaceBelow = window.innerHeight - rect.bottom;
    const flipUp = spaceBelow < estimatedH && rect.top > estimatedH;
    const maxLeft = Math.max(8, window.innerWidth - width - 8);
    setFormatMenuPos({
      top: flipUp ? rect.top - 4 : rect.bottom + 4,
      left: Math.min(Math.max(8, rect.right - width), maxLeft),
      width,
      flipUp,
    });
  }, []);

  useLayoutEffect(() => {
    if (!isFormatMenuOpen) return;
    updateFormatMenuPosition();
  }, [isFormatMenuOpen, updateFormatMenuPosition]);

  useEffect(() => {
    if (!isFormatMenuOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (formatTriggerRef.current?.contains(target) || formatMenuRef.current?.contains(target)) {
        return;
      }
      setIsFormatMenuOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setIsFormatMenuOpen(false);
      }
    };
    const handleViewportChange = () => {
      setIsFormatMenuOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('wheel', handleViewportChange, { passive: true });
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('wheel', handleViewportChange);
    };
  }, [isFormatMenuOpen]);

  const canRenameCard = Boolean(
    onRenameCard &&
      (card.cardType === 'audio' ||
        card.cardType === 'file' ||
        (card.cardType === 'video' && (isMediaVideo || card.diskPath || card.workspaceRelPath)))
  );

  const startRename = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!canRenameCard) return;
    const baseName =
      card.cardType === 'audio' && !card.diskPath && !card.workspaceRelPath
        ? card.customName ?? ''
        : (card.fileName || card.customName || card.title || '').replace(/\.[^.]+$/, '');
    setDraftName(baseName);
    setIsRenaming(true);
  };

  const commitRename = () => {
    if (!isRenaming) return;
    setIsRenaming(false);
    if (onRenameCard) {
      onRenameCard(card.id, draftName.trim());
    }
  };

  const cancelRename = () => {
    setIsRenaming(false);
    setDraftName(card.customName ?? '');
  };

  const iframeRef = useRef<HTMLIFrameElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = videoRef.current;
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
  /** Latest playhead position, readable from iframe-sync effects without re-running them. */
  const currentTimeRef = useRef(0);
  const dragOriginRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const nativeDims = useMemo(() => getFormatDimensions(card.format), [card.format]);
  const previewBox = useMemo(
    () => getCardPreviewBox(card.format, card.cardType, card.splitterConfig?.chunks),
    [card.cardType, card.format, card.splitterConfig?.chunks]
  );
  const iframeScale = previewBox.width / nativeDims.width;

  // Normalize all wired audio tracks (supports legacy single-url prop too).
  const effectiveAudioTracks = useMemo<SyncedAudioTrackItem[]>(() => {
    if (linkedAudioTracks.length > 0) return linkedAudioTracks;
    if (linkedAudioUrl) {
      return [{ id: `${card.id}-primary`, url: linkedAudioUrl, startSec: 0, volume: 1, durationSec: linkedAudioDurationSec }];
    }
    return EMPTY_AUDIO_TRACKS;
  }, [card.id, linkedAudioDurationSec, linkedAudioTracks, linkedAudioUrl]);
  const hasWiredAudio = effectiveAudioTracks.length > 0;

  const explicitDurationSec =
    typeof card.durationSec === 'number' && Number.isFinite(card.durationSec) && card.durationSec > 0
      ? card.durationSec
      : 0;

  // Fallback length for a scene: wired audio max end, else explicit durationSec, else static HTML estimate.
  const fallbackDurationSec = useMemo(() => {
    const maxAudioEnd = effectiveAudioTracks.reduce((acc, t) => {
      const end = (t.startSec ?? 0) + (Number(t.durationSec) > 0 ? Number(t.durationSec) : 0);
      return Math.max(acc, end);
    }, 0);
    const singleAudio = Number(linkedAudioDurationSec);
    const audioEst = Math.max(maxAudioEnd, Number.isFinite(singleAudio) && singleAudio > 0 ? singleAudio : 0);
    const baseSceneDur = explicitDurationSec > 0 ? explicitDurationSec : estimateSceneDurationSec(card.code);
    return Math.max(1, Math.ceil(Math.max(audioEst, baseSceneDur)));
  }, [card.code, effectiveAudioTracks, explicitDurationSec, linkedAudioDurationSec]);

  // The scrubber length: what the scene reports, else the resolved duration.
  const duration = useMemo(
    () =>
      explicitDurationSec > 0
        ? Math.max(1, fallbackDurationSec)
        : Math.max(1, sceneDuration, fallbackDurationSec),
    [explicitDurationSec, fallbackDurationSec, sceneDuration]
  );

  // Play ALL orange-pin connected audio tracks on the host in lockstep with the mini-player.
  useSyncedAudioTracks({
    tracks: effectiveAudioTracks,
    isPlaying: isPlaying && !isPausedByFullscreen,
    currentTime,
    volume,
    isMuted,
    seekVersion,
    disabled: card.cardType !== 'video' || isPausedByFullscreen,
  });

  const srcDoc = useMemo(() => {
    if (card.cardType !== 'video' || isMediaVideo || !card.code) {
      return '';
    }
    return buildSandboxedSceneHtml(card.code, card.id, {
      autoPlay: false,
      defaultDuration: fallbackDurationSec,
      explicitDuration: explicitDurationSec > 0 ? fallbackDurationSec : undefined,
      muteEmbeddedAudio: hasWiredAudio,
      audioVolume: volume,
      audioMuted: isMuted,
    });
    // Volume/mute/audio tracks are managed via host hook & PLAYER_VOLUME so wiring audio never restarts the iframe.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card.cardType, card.code, card.id, isMediaVideo, fallbackDurationSec, explicitDurationSec, hasWiredAudio]);

  useEffect(() => {
    if (card.cardType !== 'video' || isMediaVideo) return;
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
      if (!data || data.source !== 'ai-canvas-runtime' || data.cardId !== card.id) return;

      if (data.type === 'PLAYER_STATE') {
        if (typeof data.currentTime === 'number') {
          setCurrentTime(data.currentTime);
          currentTimeRef.current = data.currentTime;
        }
        if (typeof data.duration === 'number') setSceneDuration(data.duration);
        if (typeof data.isPlaying === 'boolean') setIsPlaying(data.isPlaying);
      } else if (data.type === 'RUNTIME_ERROR' && data.message) {
        onRuntimeError(card.id, data.message);
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [card.cardType, card.id, isMediaVideo, onRuntimeError]);

  useEffect(() => {
    if (!isDragging) return;
    const handleMove = (e: PointerEvent) => {
      if (!dragOriginRef.current) return;
      const dx = (e.clientX - dragOriginRef.current.startX) / zoom;
      const dy = (e.clientY - dragOriginRef.current.startY) / zoom;
      onMove(
        card.id,
        Math.round(dragOriginRef.current.origX + dx),
        Math.round(dragOriginRef.current.origY + dy)
      );
    };
    const handleUp = () => {
      setIsDragging(false);
      dragOriginRef.current = null;
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [card.id, isDragging, onMove, zoom]);

  const sendSceneCmd = (type: string, extra?: Record<string, unknown>) => {
    iframeRef.current?.contentWindow?.postMessage(
      { source: 'ai-canvas-host', cardId: card.id, type, ...extra },
      '*'
    );
  };

  useEffect(() => {
    if (isMediaVideo && videoRef.current) {
      videoRef.current.volume = Math.max(0, Math.min(1, volume));
      videoRef.current.muted = isMuted;
    } else if (card.cardType === 'video') {
      sendSceneCmd('PLAYER_VOLUME', { volume, muted: isMuted });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [volume, isMuted, isMediaVideo, card.cardType, replayKey]);

  // A freshly mounted iframe starts frozen at 00:00. Re-assert pause, the
  // initial volume and the current seek position as soon as it says hello.
  useEffect(() => {
    if (card.cardType !== 'video' || isMediaVideo) return;
    setCurrentTime(0);
    currentTimeRef.current = 0;
    setSceneDuration(0);
    setIsPlaying(false);
    const sync = () => {
      sendSceneCmd('PLAYER_VOLUME', { volume, muted: isMuted });
      sendSceneCmd('PLAYER_PAUSE');
      sendSceneCmd('PLAYER_SEEK', { timeSec: currentTimeRef.current });
      sendSceneCmd('PLAYER_CSS_PAUSE', { paused: !(isPlaying || isHovered) });
    };
    const timers = [120, 500, 1500].map((delay) => window.setTimeout(sync, delay));
    return () => timers.forEach((t) => window.clearTimeout(t));
    // Volume/mute changes are handled by the PLAYER_VOLUME effect above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replayKey, srcDoc, card.cardType, isMediaVideo]);

  // Smart GPU pause: freeze CSS animations inside inactive unhovered video iframes.
  useEffect(() => {
    if (card.cardType !== 'video' || isMediaVideo || !shouldMountIframe) return;
    sendSceneCmd('PLAYER_CSS_PAUSE', { paused: !(isPlaying || isHovered) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, isHovered, card.cardType, isMediaVideo]);

  const handleTogglePlay = () => {
    const next = !isPlaying;
    setIsPlaying(next);
    setSeekVersion((v) => v + 1);
    if (isMediaVideo && videoRef.current) {
      videoRef.current.volume = Math.max(0, Math.min(1, volume));
      videoRef.current.muted = isMuted;
      if (next) void videoRef.current.play();
      else videoRef.current.pause();
    } else {
      sendSceneCmd('PLAYER_VOLUME', { volume, muted: isMuted });
      sendSceneCmd(
        next ? 'PLAYER_PLAY' : 'PLAYER_PAUSE',
        next ? { currentTime: currentTimeRef.current } : undefined
      );
    }
  };

  // Pause mini-player automatically when this card opens in fullscreen modal.
  useEffect(() => {
    if (!isPausedByFullscreen || !isPlaying) return;
    setIsPlaying(false);
    if (isMediaVideo && videoRef.current) {
      videoRef.current.pause();
    } else {
      sendSceneCmd('PLAYER_PAUSE');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPausedByFullscreen]);

  // Quick Space tap toggles Play / Pause on the selected video card.
  useEffect(() => {
    if (playToggleSignal === lastToggleSignalRef.current) return;
    lastToggleSignalRef.current = playToggleSignal;
    if (card.cardType !== 'video' || isPausedByFullscreen) return;
    handleTogglePlay();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playToggleSignal]);

  const handleSeek = (timeSec: number) => {
    setCurrentTime(timeSec);
    currentTimeRef.current = timeSec;
    setSeekVersion((v) => v + 1);
    if (isMediaVideo && videoRef.current) {
      videoRef.current.currentTime = timeSec;
    } else {
      sendSceneCmd('PLAYER_SEEK', { timeSec });
    }
  };

  const handleRestart = () => {
    setCurrentTime(0);
    currentTimeRef.current = 0;
    setIsPlaying(true);
    setSeekVersion((v) => v + 1);
    if (isMediaVideo && videoRef.current) {
      videoRef.current.currentTime = 0;
      void videoRef.current.play();
    } else if (card.runtime === 'react-motion') {
      setReplayKey((k) => k + 1);
    } else {
      sendSceneCmd('PLAYER_RESTART');
    }
  };

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button, input')) return;
    e.stopPropagation();
    onBringToFront?.(card.id);
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      onToggleMultiSelect?.(card.id);
      return;
    }
    if (onStartGroupDrag && onStartGroupDrag(card.id, e.clientX, e.clientY)) {
      return;
    }
    setIsDragging(true);
    dragOriginRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: card.x,
      origY: card.y,
    };
  };

  const isRendering = card.status === 'rendering';
  const progressPct = Math.min(100, Math.max(0, Math.round(card.progressPercent ?? 0)));
  const progressStage = card.progressStage || t.cards.generatingStage;
  const hasLiveVideoPreview =
    card.cardType === 'video' && Boolean((!isMediaVideo && card.code) || (isMediaVideo && card.mediaUrl));
  const isEmptyVideo =
    card.cardType === 'video' && !hasLiveVideoPreview && !isRendering && card.status !== 'error';
  const shouldMountIframe =
    isInViewport || isSelectedForEdit || isPlaying || isRendering || isPausedByFullscreen;
  const visibleErrorMessage =
    card.errorMessage && !(hasLiveVideoPreview && /Прервано при перезагрузке/i.test(card.errorMessage))
      ? card.errorMessage
      : undefined;

  const headerH = 42;
  const footerH = getCardFooterHeight(card.cardType);
  const totalH = headerH + previewBox.height + footerH;
  const pinCenterY = card.cardType === 'video' ? Math.round(totalH * 0.44) : Math.round(totalH / 2);

  const renderFileTypeIcon = () => {
    const ext = (card.fileExt || '').toLowerCase();
    if (card.previewImageUrl) {
      return (
        <img
          src={card.previewImageUrl}
          alt={card.fileName || card.title}
          draggable={false}
          onDragStart={(e) => e.preventDefault()}
          onError={(e) => {
            const imgEl = e.currentTarget;
            if (imgEl.dataset.fallbackAttempted) return;
            imgEl.dataset.fallbackAttempted = '1';
            const fallbackHint = card.diskPath || card.workspaceRelPath || card.fileName || '';
            if (fallbackHint) {
              imgEl.src = `/api/media?path=${encodeURIComponent(fallbackHint)}`;
            }
          }}
          className="h-12 w-12 shrink-0 rounded-lg border border-white/[0.1] object-cover"
        />
      );
    }
    if (ext === 'xml') {
      return (
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-indigo-400/40 bg-[#1B1535] font-mono text-sm font-bold text-indigo-300">
          Pr
        </div>
      );
    }
    if (ext === 'srt' || ext === 'json') {
      return (
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-emerald-400/35 bg-emerald-950/45 font-mono text-[11px] font-bold uppercase text-emerald-300">
          {ext}
        </div>
      );
    }
    if (ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'webp') {
      return (
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-sky-400/35 bg-sky-950/45 text-sky-300">
          <ImageIcon className="h-5 w-5" />
        </div>
      );
    }
    return (
      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-white/[0.12] bg-[#191920] text-zinc-300">
        {ext === 'md' ? <FileText className="h-5 w-5" /> : <FileCode2 className="h-5 w-5" />}
      </div>
    );
  };

  const cardInner = (
    <div
      className={`group relative flex flex-col overflow-hidden rounded-[14px] bg-[#0F0F13] select-none transition-[border-color,box-shadow] duration-150 ${
        isRendering
          ? 'border-0'
          : isMultiSelected
            ? 'border border-blue-400/85 shadow-[0_0_0_1px_rgba(96,165,250,0.4),0_22px_54px_rgba(0,0,0,0.78)]'
            : card.cardType === 'audio' && isAudioAttached
              ? 'border border-orange-500/70 shadow-[0_0_0_1px_rgba(249,115,22,0.25),0_20px_50px_rgba(0,0,0,0.75)]'
              : isSelectedForEdit
                ? 'border border-blue-500/80 shadow-[0_0_0_1px_rgba(59,130,246,0.32),0_20px_50px_rgba(0,0,0,0.75)]'
                : 'border border-white/[0.08] shadow-[0_18px_46px_rgba(0,0,0,0.68)] hover:border-white/[0.15]'
      }`}
      style={{ width: `${previewBox.width}px` }}
      onPointerDown={(e) => {
        onBringToFront?.(card.id);
        if (e.button === 0) e.stopPropagation();
        if (e.button === 0 && (e.ctrlKey || e.metaKey || e.shiftKey)) {
          onToggleMultiSelect?.(card.id);
        }
      }}
    >
      {/* Minimalist Single-Row Draggable Header */}
      <div
        onPointerDown={handleHeaderPointerDown}
        className="crods-glass-header flex h-[42px] cursor-grab items-center justify-between gap-2 border-b border-white/10 bg-[#101014] px-3 active:cursor-grabbing select-none"
      >
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          {card.cardType === 'audio' && isRenaming ? (
            <input
              ref={renameInputRef}
              type="text"
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onBlur={commitRename}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitRename();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  cancelRename();
                }
              }}
              placeholder={t.cards.renameAudioPlaceholder}
              aria-label={t.cards.renameAudioBtn}
              className="h-5 w-full min-w-0 rounded border border-orange-400/70 bg-[#0D0D12] px-1.5 text-[11px] font-medium text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-orange-400/60 select-text"
            />
          ) : card.cardType === 'audio' ? (
            <>
              {audioBadgeLabel && (
                <span
                  onDoubleClick={startRename}
                  title={t.cards.renameAudioTitle}
                  className="shrink-0 rounded border border-[#F97316]/45 bg-[#F97316]/18 px-1.5 py-0.5 font-mono text-[9px] font-semibold leading-none text-orange-300"
                >
                  {audioBadgeLabel}
                </span>
              )}
              <div
                onDoubleClick={startRename}
                title={
                  card.customName
                    ? `${card.customName} (${card.fileName || card.title}) — ${t.cards.renameAudioTitle}`
                    : `${card.title} — ${t.cards.renameAudioTitle}`
                }
                className="truncate text-[12px] font-medium text-zinc-100"
              >
                {card.customName || card.title}
              </div>
              {onRenameCard && (
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={startRename}
                  title={t.cards.renameAudioBtn}
                  aria-label={t.cards.renameAudioBtn}
                  className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-zinc-500 opacity-0 transition-opacity hover:bg-white/[0.08] hover:text-orange-300 group-hover:opacity-100"
                >
                  <Pencil className="h-2.5 w-2.5" />
                </button>
              )}
            </>
          ) : card.cardType === 'filter' ? (
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-blue-400" />
              <span className="truncate text-[12px] font-medium text-zinc-100">
                {card.title || t.cards.filterTitle}
              </span>
            </div>
          ) : card.cardType === 'prompt' ||
            card.cardType === 'sequence' ||
            card.cardType === 'style' ||
            card.cardType === 'splitter' ||
            card.cardType === 'ducking' ||
            card.cardType === 'generator' ||
            card.cardType === 'subtitles' ||
            card.cardType === 'trim' ||
            card.cardType === 'image-prep' ||
            card.cardType === 'premiere-xml' ? (
            (() => {
              const Icon = EXTRA_NODE_ICONS[card.cardType];
              const accent =
                card.cardType === 'sequence' || card.cardType === 'trim'
                  ? 'text-zinc-200'
                  : card.cardType === 'ducking'
                    ? 'text-orange-400'
                    : card.cardType === 'generator'
                      ? 'text-blue-400'
                      : card.cardType === 'image-prep'
                        ? 'text-purple-400'
                        : 'text-amber-400';
              return (
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <Icon className={`h-3.5 w-3.5 shrink-0 ${accent}`} />
                  <span
                    title={card.title}
                    className="min-w-0 flex-1 truncate text-[12px] font-medium text-zinc-100"
                  >
                    {card.title}
                  </span>
                </div>
              );
            })()
          ) : (
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              {canRenameCard && isRenaming ? (
                <input
                  ref={renameInputRef}
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                  onBlur={commitRename}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitRename();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      cancelRename();
                    }
                  }}
                  placeholder={t.cards.renameFilePlaceholder}
                  aria-label={t.cards.renameFileBtn}
                  className="h-5 w-full min-w-0 rounded border border-blue-400/70 bg-[#0D0D12] px-1.5 text-[11px] font-medium text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-blue-400/60 select-text"
                />
              ) : (
                <>
                  <span
                    onDoubleClick={canRenameCard ? startRename : undefined}
                    title={
                      canRenameCard
                        ? `${card.fileName || card.title} — ${t.cards.renameFileTitle}`
                        : (card.customName || card.title)
                    }
                    className={`min-w-0 flex-1 truncate text-[12px] font-medium text-zinc-100 ${canRenameCard ? 'cursor-text' : ''}`}
                  >
                    {card.cardType === 'file' ? (card.fileName || card.title) : (card.customName || card.title)}
                  </span>
                  {canRenameCard && (
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={startRename}
                      title={t.cards.renameFileBtn}
                      aria-label={t.cards.renameFileBtn}
                      className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-zinc-500 opacity-0 pointer-events-none transition-opacity hover:bg-white/[0.08] hover:text-zinc-200 group-hover:opacity-100 group-hover:pointer-events-auto"
                    >
                      <Pencil className="h-2.5 w-2.5" />
                    </button>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {showHeaderFormatDropdown && onChangeFormat ? (
            <>
              {/* Metadata slot replaced in-place by hover icons so 9:16 ⌄ never shifts horizontally */}
              <div className="relative flex shrink-0 items-center justify-end">
                {(card.cardType === 'video' || card.cardType === 'file') && !isRenaming && (
                  <span className="shrink-0 whitespace-nowrap font-mono text-[10px] tabular-nums text-zinc-500 transition-opacity group-hover:opacity-0">
                    v{card.version}
                    {card.cardType === 'file' ? ` · .${card.fileExt ?? 'file'}` : ''}
                    {card.costRub > 0 ? ` · ${formatRub(card.costRub)}` : ''}
                  </span>
                )}
                {isRendering && (
                  <span className="ml-1 inline-flex items-center gap-1 font-mono text-[10px] tabular-nums text-blue-400 transition-opacity group-hover:opacity-0">
                    <Loader2 className="h-2.5 w-2.5 animate-spin" />
                    <span>{progressPct}%</span>
                  </span>
                )}
                <div className="pointer-events-none absolute right-0 top-1/2 flex -translate-y-1/2 items-center gap-0.5 rounded bg-[#101014]/95 pl-1 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100">
                  {onOpenFolder && (card.workspaceRelPath || card.diskPath) && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenFolder(card);
                      }}
                      title={t.common.openFolderTooltip}
                      aria-label={t.common.openFolder}
                      className="rounded p-1 text-zinc-500 transition-colors hover:bg-white/[0.08] hover:text-zinc-100"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRequestDelete(card);
                    }}
                    title={t.cards.removeFromCanvasTitle}
                    className="rounded p-1 text-zinc-500 transition-colors hover:bg-white/[0.08] hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <button
                ref={formatTriggerRef}
                type="button"
                aria-haspopup="listbox"
                aria-expanded={isFormatMenuOpen}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  setIsFormatMenuOpen((prev) => !prev);
                }}
                title={t.cards.changeFormatTitle}
                className={`inline-flex w-[48px] shrink-0 items-center justify-center gap-0.5 rounded border px-1 py-0.5 font-mono text-[9.5px] font-medium tabular-nums transition-colors ${
                  isFormatMenuOpen
                    ? 'border-blue-400/60 bg-blue-500/15 text-blue-200'
                    : 'border-white/[0.1] bg-white/[0.05] text-zinc-300 hover:border-blue-400/50 hover:bg-blue-500/15 hover:text-blue-200'
                }`}
              >
                <span>{card.format}</span>
                <ChevronDown
                  className={`h-2.5 w-2.5 shrink-0 text-zinc-400 transition-transform duration-150 ${
                    isFormatMenuOpen ? 'rotate-180 text-blue-200' : ''
                  }`}
                />
              </button>

              {isFormatMenuOpen &&
                formatMenuPos &&
                createPortal(
                  <div
                    ref={formatMenuRef}
                    role="listbox"
                    onPointerDown={(e) => e.stopPropagation()}
                    onWheel={(e) => e.stopPropagation()}
                    onContextMenu={(e) => e.preventDefault()}
                    style={{
                      position: 'fixed',
                      top: `${formatMenuPos.top}px`,
                      left: `${formatMenuPos.left}px`,
                      width: `${formatMenuPos.width}px`,
                      transform: formatMenuPos.flipUp ? 'translateY(-100%)' : 'translateY(0)',
                    }}
                    className="custom-select-pop z-[9999] overflow-hidden rounded-lg border border-white/10 bg-[#141417]/98 py-1 shadow-[0_16px_40px_rgba(0,0,0,0.85)] backdrop-blur-xl"
                  >
                    {(['9:16', '16:9', '1:1'] as SceneFormat[]).map((fmt) => {
                      const isSelected = fmt === card.format;
                      return (
                        <button
                          key={fmt}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (fmt !== card.format) {
                              onChangeFormat(card.id, fmt);
                            }
                            setIsFormatMenuOpen(false);
                          }}
                          className={`flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left font-mono text-[11px] tabular-nums transition-colors ${
                            isSelected
                              ? 'bg-white/[0.1] font-medium text-white'
                              : 'text-zinc-300 hover:bg-white/[0.06] hover:text-white'
                          }`}
                        >
                          <span>{fmt}</span>
                          {isSelected && <Check className="h-3 w-3 shrink-0 text-blue-400" />}
                        </button>
                      );
                    })}
                  </div>,
                  document.body
                )}
            </>
          ) : (
            <>
              {(card.cardType === 'video' || card.cardType === 'file') && !isRenaming && (
                <span className="shrink-0 whitespace-nowrap font-mono text-[10px] tabular-nums text-zinc-500 group-hover:hidden">
                  v{card.version}
                  {card.cardType === 'file' ? ` · .${card.fileExt ?? 'file'}` : ` · ${card.format}`}
                  {card.costRub > 0 ? ` · ${formatRub(card.costRub)}` : ''}
                </span>
              )}
              {card.cardType === 'audio' && (
                <span className="font-mono text-[10px] tabular-nums text-zinc-500 group-hover:hidden">
                  .{card.fileExt ?? 'mp3'}
                </span>
              )}
              {card.cardType === 'filter' && (
                <span className="font-mono text-[10px] tabular-nums text-zinc-500 group-hover:hidden">
                  {t.cards.filterBadge}
                </span>
              )}
              {card.cardType === 'prompt' && (
                <span className="font-mono text-[10px] text-amber-300/80 group-hover:hidden">
                  {t.nodeLibrary.extraNodes.promptBadge}
                </span>
              )}
              {card.cardType === 'sequence' && (
                <span className="font-mono text-[10px] text-zinc-500 group-hover:hidden">
                  {t.nodeLibrary.extraNodes.sequenceBadge}
                </span>
              )}
              {card.cardType === 'style' && (
                <span className="font-mono text-[10px] text-amber-300/80 group-hover:hidden">
                  {t.nodeLibrary.extraNodes.styleBadge}
                </span>
              )}
              {card.cardType === 'splitter' && (
                <span className="font-mono text-[10px] text-amber-300/80 group-hover:hidden">
                  {t.nodeLibrary.extraNodes.splitterBadge}
                </span>
              )}
              {card.cardType === 'ducking' && (
                <span className="font-mono text-[10px] text-orange-300/80 group-hover:hidden">
                  {t.nodeLibrary.extraNodes.duckingBadge}
                </span>
              )}
              {card.cardType === 'generator' && (
                <span className="font-mono text-[10px] text-blue-300/85 group-hover:hidden">
                  {t.nodeLibrary.extraNodes.generatorBadge}
                </span>
              )}
              {card.cardType === 'subtitles' && (
                <span className="font-mono text-[10px] text-amber-300/80 group-hover:hidden">
                  {t.nodeLibrary.extraNodes.subtitlesBadge}
                </span>
              )}
              {card.cardType === 'trim' && (
                <span className="font-mono text-[10px] text-zinc-400 group-hover:hidden">
                  {t.nodeLibrary.extraNodes.trimBadge}
                </span>
              )}
              {card.cardType === 'image-prep' && (
                <span className="font-mono text-[10px] text-purple-300/85 group-hover:hidden">
                  {t.nodeLibrary.extraNodes.imagePrepBadge}
                </span>
              )}
              {card.cardType === 'premiere-xml' && (
                <span className="font-mono text-[10px] text-amber-300/85 group-hover:hidden">
                  {t.nodeLibrary.extraNodes.xmlBadge}
                </span>
              )}
              {isRendering && (
                <span className="inline-flex items-center gap-1 font-mono text-[10px] tabular-nums text-blue-400">
                  <Loader2 className="h-2.5 w-2.5 animate-spin" />
                  <span>{progressPct}%</span>
                </span>
              )}
              <div className="hidden shrink-0 items-center gap-0.5 group-hover:flex">
                {onOpenFolder && (card.workspaceRelPath || card.diskPath) && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenFolder(card);
                    }}
                    title={t.common.openFolderTooltip}
                    aria-label={t.common.openFolder}
                    className="rounded p-1 text-zinc-500 transition-colors hover:bg-white/[0.08] hover:text-zinc-100"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRequestDelete(card);
                  }}
                  title={t.cards.removeFromCanvasTitle}
                  className="rounded p-1 text-zinc-500 transition-colors hover:bg-white/[0.08] hover:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Card Body */}
      {card.status === 'error' && !hasLiveVideoPreview ? (
        <div
          onClick={() => card.cardType === 'video' && onOpenFullscreen(card.id)}
          className="relative flex flex-col items-center justify-center gap-2 bg-[#140D10] px-5 text-center"
          style={{ width: `${previewBox.width}px`, height: `${previewBox.height}px` }}
        >
          <AlertTriangle className="h-5 w-5 text-rose-400" />
          <p className="text-xs font-medium text-rose-200">{t.cards.generationError}</p>
          <p className="line-clamp-3 font-mono text-[10px] text-rose-300/80">
            {card.errorMessage || t.cards.checkApiSettings}
          </p>
        </div>
      ) : card.cardType === 'audio' ? (
        /* AUDIO CARD (waveform player & seek scrubber) */
        <AudioCardPlayer
          card={card}
          width={previewBox.width}
          height={previewBox.height}
          isNodeSelected={isMultiSelected}
          onOpenFolder={onOpenFolder ? () => onOpenFolder(card) : undefined}
        />
      ) : card.cardType === 'file' ? (
        /* FILE CARD (no video player, no scrollbar) */
        isRendering ? (
          <div
            className="flex flex-col justify-center gap-2.5 bg-[#0D0F14] px-4"
            style={{ width: `${previewBox.width}px`, height: `${previewBox.height}px` }}
          >
            <div className="flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
              <span className="truncate text-zinc-400">
                <span className="text-zinc-100 font-medium">{progressPct}%</span>
                <span className="mx-1.5 text-zinc-600">·</span>
                <span>{progressStage}</span>
              </span>
            </div>
            <div className="h-[2px] w-full overflow-hidden rounded-full bg-white/[0.1]">
              <div
                className="h-full rounded-full bg-zinc-200 transition-[width] duration-300 ease-out"
                style={{ width: `${Math.max(3, progressPct)}%` }}
              />
            </div>
            <div className="font-mono text-[10px] text-zinc-600">
              {t.cards.savingToFolder}
            </div>
          </div>
        ) : (
          <div
            className="flex flex-col bg-[#0E0F14]"
            style={{ width: `${previewBox.width}px`, minHeight: `${previewBox.height}px` }}
          >
            <div
              className="flex items-center gap-3.5 px-3.5"
              style={{ height: `${previewBox.height}px` }}
            >
              {renderFileTypeIcon()}
              <div className="min-w-0 flex-1 space-y-1">
                <div className="truncate font-mono text-xs font-semibold text-zinc-100">
                  {card.fileName || card.title}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums text-zinc-400">
                  <span>{formatBytes(card.fileSizeBytes ?? fileDraft.length)}</span>
                  {typeof card.cutsCount === 'number' && card.cutsCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1">
                        <Scissors className="h-3 w-3 text-indigo-400" />
                        {card.cutsCount} {t.cards.cutSuffix}
                      </span>
                    </>
                  )}
                  {card.durationLabel && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{card.durationLabel}</span>
                    </>
                  )}
                </div>
                {(card.workspaceRelPath || (onOpenFolder && card.diskPath)) && (
                  <div className="flex items-center justify-between gap-1 font-mono text-[10px] text-zinc-500 min-w-0">
                    <span className="truncate" title={card.workspaceRelPath || undefined}>
                      {card.workspaceRelPath || ''}
                    </span>
                    {onOpenFolder && (card.workspaceRelPath || card.diskPath) && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenFolder(card);
                        }}
                        title={t.common.openFolderTooltip}
                        aria-label={t.common.openFolder}
                        className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100"
                      >
                        <FolderOpen className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {isEditableTextFile && isFileExpanded && (
              <div
                className="border-t border-white/[0.06] bg-[#0B0C10] px-3 py-2.5 space-y-1.5"
                onPointerDown={(e) => e.stopPropagation()}
              >
                <textarea
                  ref={fileTextareaRef}
                  value={fileDraft}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setFileDraft(nextVal);
                    if (fileSaveTimerRef.current) window.clearTimeout(fileSaveTimerRef.current);
                    fileSaveTimerRef.current = window.setTimeout(() => {
                      flushFileSave(nextVal);
                    }, 700);
                  }}
                  onBlur={() => flushFileSave(fileDraft)}
                  placeholder={t.cards.emptyFilePlaceholder}
                  rows={8}
                  className="min-h-[140px] max-h-[260px] w-full resize-y overflow-y-auto rounded-lg border border-white/[0.1] bg-[#0F1016] px-2.5 py-2 font-mono text-[11px] leading-relaxed text-zinc-200 placeholder:text-zinc-600 focus:border-amber-400/60 focus:outline-none select-text"
                />
                {fileSavedBadge && (
                  <div className="flex items-center justify-end gap-1 font-mono text-[9.5px] text-emerald-400">
                    <Check className="h-2.5 w-2.5" />
                    <span>{t.cards.savedToDisk}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        )
      ) : card.cardType === 'filter' ? (
        /* INHERITANCE FILTER ("Контроллер связей") NODE */
        (() => {
          const cfg = normalizeFilterConfig(card.filterConfig);
          const disabledSet = new Set(cfg.disabledAssetIds);
          const upstream = filterUpstreamAssets ?? { images: [], audios: [], files: [] };

          const updateCfg = (patch: Partial<InheritanceFilterConfig>) => {
            if (!onUpdateFilterConfig) return;
            onUpdateFilterConfig(card.id, { ...cfg, ...patch });
          };

          const toggleAssetItem = (assetId: string) => {
            const nextDisabled = disabledSet.has(assetId)
              ? cfg.disabledAssetIds.filter((id) => id !== assetId)
              : [...cfg.disabledAssetIds, assetId];
            updateCfg({ disabledAssetIds: nextDisabled });
          };

          const categories: Array<{
            key: 'images' | 'audios' | 'files';
            label: string;
            allowKey: 'allowImages' | 'allowAudios' | 'allowFiles';
            dotColor: string;
            items: CanvasCardType[];
          }> = [
            {
              key: 'images',
              label: t.cards.filterCategories.images,
              allowKey: 'allowImages',
              dotColor: '#A855F7',
              items: upstream.images,
            },
            {
              key: 'audios',
              label: t.cards.filterCategories.audios,
              allowKey: 'allowAudios',
              dotColor: '#F97316',
              items: upstream.audios,
            },
            {
              key: 'files',
              label: t.cards.filterCategories.files,
              allowKey: 'allowFiles',
              dotColor: '#EAB308',
              items: upstream.files,
            },
          ];

          return (
            <div
              ref={filterScrollRef}
              onPointerDown={(e) => e.stopPropagation()}
              className="flex flex-col gap-1.5 overflow-y-auto bg-[#0D0E13] p-2.5"
              style={{ width: `${previewBox.width}px`, height: `${previewBox.height}px` }}
            >
              {categories.map((cat) => {
                const isCategoryOn = cfg[cat.allowKey];
                const isExpanded = expandedFilterCategories[cat.key];
                const enabledItemsCount = isCategoryOn
                  ? cat.items.filter((item) => !disabledSet.has(item.id)).length
                  : 0;

                return (
                  <div
                    key={cat.key}
                    className="rounded-lg border border-white/[0.07] bg-[#13141B] transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2 px-2.5 py-2">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedFilterCategories((prev) => ({
                            ...prev,
                            [cat.key]: !prev[cat.key],
                          }))
                        }
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                      >
                        {isExpanded ? (
                          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                        )}
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{
                            backgroundColor: cat.dotColor,
                            opacity: isCategoryOn ? 1 : 0.35,
                          }}
                        />
                        <span
                          className={`truncate text-[11.5px] font-medium ${
                            isCategoryOn ? 'text-zinc-200' : 'text-zinc-500 line-through'
                          }`}
                        >
                          {cat.label}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] tabular-nums text-zinc-500">
                          {cat.items.length > 0 ? `${enabledItemsCount}/${cat.items.length}` : '0'}
                        </span>
                      </button>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={isCategoryOn}
                        aria-label={t.cards.filterToggleAria(cat.label)}
                        onClick={() => updateCfg({ [cat.allowKey]: !isCategoryOn })}
                        className={`relative inline-flex h-4 w-7 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
                          isCategoryOn
                            ? 'border-blue-400/50 bg-blue-500/80'
                            : 'border-white/[0.1] bg-white/[0.08]'
                        }`}
                      >
                        <span
                          style={{
                            transform: isCategoryOn ? 'translateX(14px)' : 'translateX(2px)',
                          }}
                          className="inline-block h-2.5 w-2.5 rounded-full bg-white shadow transition-transform duration-150"
                        />
                      </button>
                    </div>

                    {isExpanded && (
                      <div className="border-t border-white/[0.06] px-2 py-1.5 space-y-1">
                        {cat.items.length === 0 ? (
                          <div className="px-1 py-1 text-[10.5px] text-zinc-600">
                            {t.cards.filterNoUpstream}
                          </div>
                        ) : (
                          cat.items.map((item) => {
                            const isItemEnabled = !disabledSet.has(item.id);
                            const badge =
                              item.cardType === 'audio'
                                ? audioLabelMap?.get(item.id)
                                : undefined;
                            const itemLabel =
                              item.customName?.trim() ||
                              item.fileName ||
                              item.title ||
                              'Ассет';

                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => toggleAssetItem(item.id)}
                                className={`flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-white/[0.05] ${
                                  isCategoryOn ? '' : 'opacity-45'
                                }`}
                              >
                                <span
                                  className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border transition-colors ${
                                    isItemEnabled
                                      ? 'border-blue-400 bg-blue-500 text-white'
                                      : 'border-white/[0.2] bg-[#0B0C10] text-transparent'
                                  }`}
                                >
                                  <Check className="h-2.5 w-2.5" />
                                </span>

                                {cat.key === 'images' && item.previewImageUrl ? (
                                  <img
                                    src={item.previewImageUrl}
                                    alt={itemLabel}
                                    draggable={false}
                                    onDragStart={(e) => e.preventDefault()}
                                    className="h-4 w-4 shrink-0 rounded border border-white/[0.1] object-cover"
                                  />
                                ) : cat.key === 'audios' ? (
                                  <Volume2 className="h-3 w-3 shrink-0 text-orange-400/80" />
                                ) : (
                                  <FileText className="h-3 w-3 shrink-0 text-yellow-400/80" />
                                )}

                                <span
                                  className={`min-w-0 flex-1 truncate font-mono text-[10.5px] ${
                                    isItemEnabled && isCategoryOn
                                      ? 'text-zinc-200'
                                      : 'text-zinc-500 line-through'
                                  }`}
                                  title={badge ? `${badge} · ${itemLabel}` : itemLabel}
                                >
                                  {badge ? `${badge} · ${itemLabel}` : itemLabel}
                                </span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })()
      ) : card.cardType === 'prompt' ? (
        <div className="bg-[#0D0E13]" style={{ width: `${previewBox.width}px` }}>
          <PromptNodeBody
            card={card}
            isSelected={isMultiSelected || isSelectedForEdit}
            targetScenes={promptLinks?.targetScenes ?? []}
            inputCount={promptLinks?.inputCount ?? 0}
            progress={promptProgress}
            onUpdatePromptConfig={onUpdatePromptConfig}
            onRunPromptGeneration={onRunPromptGeneration}
            onCancelPromptGeneration={onCancelPromptGeneration}
          />
        </div>
      ) : card.cardType === 'sequence' ? (
        <div className="bg-[#0D0E13]" style={{ width: `${previewBox.width}px` }}>
          <SequenceNodeBody
            card={card}
            slotCount={sequenceSlotCount}
            connectedScenes={sequenceConnectedScenes}
            globalAudioCount={sequenceGlobalAudioCount}
            onUpdateSequenceConfig={onUpdateSequenceConfig}
            onRenderSequence={onRenderSequence}
            onCancelRender={onCancelRender}
          />
        </div>
      ) : card.cardType === 'style' ? (
        <div className="bg-[#0D0E13]" style={{ width: `${previewBox.width}px` }}>
          <StyleVariablesNodeBody
            card={card}
            onUpdateStyleConfig={onUpdateStyleConfig}
          />
        </div>
      ) : card.cardType === 'splitter' ? (
        <div className="bg-[#0D0E13]" style={{ width: `${previewBox.width}px` }}>
          <ScriptSplitterNodeBody
            card={card}
            isSelected={isMultiSelected || isSelectedForEdit}
            linkedFileText={splitterLinkedFileText}
            linkedAudioCard={splitterLinkedAudioCard}
            isSplittingAudio={isSplitterSplittingAudio}
            isTranscribing={isSplitterTranscribing}
            onUpdateSplitterConfig={onUpdateSplitterConfig}
            onSplitScriptWithAudio={onSplitScriptWithAudio}
            onTranscribeSplitter={onTranscribeSplitter}
          />
        </div>
      ) : card.cardType === 'ducking' ? (
        <div className="bg-[#0D0E13]" style={{ width: `${previewBox.width}px` }}>
          <AudioDuckingNodeBody
            card={card}
            voiceCard={duckingVoiceCard}
            musicCard={duckingMusicCard}
            onUpdateDuckingConfig={onUpdateDuckingConfig}
          />
        </div>
      ) : card.cardType === 'generator' ? (
        <div className="bg-[#0D0E13]" style={{ width: `${previewBox.width}px` }}>
          <GeneratorNodeBody
            card={card}
            isSelectedForEdit={isSelectedForEdit}
            isNodeSelected={isMultiSelected || isSelectedForEdit}
            contextCounts={generatorContextCounts}
            targetScenes={promptLinks?.targetScenes ?? []}
            progress={promptProgress}
            onUpdateGeneratorConfig={onUpdateGeneratorConfig}
            onSelectForEdit={onSelectForEdit}
            onRunGenerator={onRunPromptGeneration}
            onCancelGenerator={onCancelPromptGeneration}
          />
        </div>
      ) : card.cardType === 'subtitles' ? (
        <div className="bg-[#0D0E13]" style={{ width: `${previewBox.width}px` }}>
          <SubtitlesStyleNodeBody
            card={card}
            onUpdateSubtitlesConfig={onUpdateSubtitlesConfig}
          />
        </div>
      ) : card.cardType === 'trim' ? (
        <div className="bg-[#0D0E13]" style={{ width: `${previewBox.width}px` }}>
          <VideoTrimNodeBody
            card={card}
            sourceCard={trimSourceCard}
            onUpdateTrimConfig={onUpdateTrimConfig}
          />
        </div>
      ) : card.cardType === 'image-prep' ? (
        <div className="bg-[#0D0E13]" style={{ width: `${previewBox.width}px` }}>
          <ImagePrepNodeBody
            card={card}
            imageCard={imagePrepInputCard}
            onUpdateImagePrepConfig={onUpdateImagePrepConfig}
          />
        </div>
      ) : card.cardType === 'premiere-xml' ? (
        <div className="bg-[#0D0E13]" style={{ width: `${previewBox.width}px` }}>
          <PremiereXmlNodeBody
            card={card}
            isSelectedForEdit={isSelectedForEdit}
            mediaCard={xmlMediaCard}
            scriptCard={xmlScriptCard}
            onUpdatePremiereXmlConfig={onUpdatePremiereXmlConfig}
            onGeneratePremiereXml={onGeneratePremiereXml}
            onSelectForEdit={onSelectForEdit}
          />
        </div>
      ) : (
        /* VIDEO CARD (live preview shown immediately once code exists, even during background render) */
        <div
          onClick={() => (isEmptyVideo ? onSelectForEdit(card.id) : onOpenFullscreen(card.id))}
          className={`relative cursor-pointer overflow-hidden bg-[#0C0D12]`}
          style={{ width: `${previewBox.width}px`, height: `${previewBox.height}px` }}
          title={
            isEmptyVideo
              ? t.cards.emptySceneTitleAttr
              : isRendering
                ? t.cards.fullscreenRenderHint
                : t.cards.fullscreenHint
          }
        >
          {isEmptyVideo && (
            <div className="flex h-full w-full flex-col items-center justify-center p-4">
              <div className="flex h-full w-full flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-white/[0.12] bg-white/[0.015] px-5 text-center">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/[0.09] bg-[#13151C] text-zinc-400">
                  <Video className="h-5 w-5" />
                </div>
                <div className="space-y-1">
                  <div className="text-[13px] font-medium text-zinc-200">
                    {t.cards.emptyScene}
                  </div>
                  <div className="font-mono text-[11px] text-zinc-500">
                    {t.cards.awaitingGeneration} · {card.format}
                  </div>
                </div>
                <p className="max-w-[220px] text-[10.5px] leading-relaxed text-zinc-500">
                  {t.cards.emptySceneHint}
                </p>
              </div>
            </div>
          )}

          {hasLiveVideoPreview && (
            isMediaVideo && card.mediaUrl ? (
              <video
                ref={videoRef}
                src={card.mediaUrl}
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
                  }
                }}
                onTimeUpdate={() => {
                  if (videoRef.current) {
                    setCurrentTime(videoRef.current.currentTime);
                  }
                }}
                className="h-full w-full object-cover"
              />
            ) : shouldMountIframe ? (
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
                  transform: `scale(${iframeScale})`,
                  pointerEvents: 'none',
                }}
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[#0C0D12] px-4 text-center">
                <div className="font-mono text-[11px] font-medium text-zinc-400">
                  {card.format} · v{card.version}
                </div>
                <div className="text-[10px] text-zinc-600">{t.cards.zoomForPreview}</div>
              </div>
            )
          )}

          {/* Full-area progress overlay while waiting for initial scene code */}
          {isRendering && !hasLiveVideoPreview && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-[#0D0F14]/96 px-6 text-center">
              <div className="flex w-full max-w-[200px] items-center justify-between gap-2">
                <span className="truncate font-mono text-[11px] tabular-nums text-zinc-400">
                  <span className="font-medium text-zinc-100">{progressPct}%</span>
                  <span className="mx-1.5 text-zinc-600">·</span>
                  <span>{progressStage}</span>
                </span>
                {onCancelRender && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCancelRender(card.id);
                    }}
                    title={t.cards.cancelRenderTitle}
                    aria-label={t.cards.cancelRenderTitle}
                    className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-white/[0.12] bg-white/[0.04] text-zinc-400 transition-colors hover:border-rose-500/40 hover:bg-rose-500/15 hover:text-rose-200"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
              <div className="h-[2px] w-full max-w-[200px] overflow-hidden rounded-full bg-white/[0.1]">
                <div
                  className="h-full rounded-full bg-zinc-200 transition-[width] duration-300 ease-out"
                  style={{ width: `${Math.max(3, progressPct)}%` }}
                />
              </div>
              <p className="text-[10px] text-zinc-600">
                {t.cards.previewNoStopHint}
              </p>
            </div>
          )}

          {/* Minimal floating progress bar overlay when live preview is ALREADY running during render */}
          {isRendering && hasLiveVideoPreview && (
            <div className="absolute inset-x-2.5 bottom-2.5 z-20 rounded-lg border border-white/[0.1] bg-[#0D0F14]/94 px-3 py-2 shadow-xl">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-mono text-[11px] tabular-nums text-zinc-400">
                  <span className="font-medium text-zinc-100">{progressPct}%</span>
                  <span className="mx-1.5 text-zinc-600">·</span>
                  <span>{progressStage}</span>
                </span>
                {onCancelRender && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCancelRender(card.id);
                    }}
                    title={t.cards.cancelRenderTitle}
                    aria-label={t.cards.cancelRenderTitle}
                    className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-white/[0.12] bg-white/[0.04] text-zinc-400 transition-colors hover:border-rose-500/40 hover:bg-rose-500/15 hover:text-rose-200"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
              <div className="mt-2 h-[2px] w-full overflow-hidden rounded-full bg-white/[0.1]">
                <div
                  className="h-full rounded-full bg-zinc-200 transition-[width] duration-300 ease-out"
                  style={{ width: `${Math.max(3, progressPct)}%` }}
                />
              </div>
            </div>
          )}

          {showSafeZones && card.format === '9:16' && (
            <div className="pointer-events-none absolute inset-0 z-10">
              <div
                className="absolute left-0 right-0 top-0 border-b border-dashed border-rose-400/75 bg-rose-500/15"
                style={{ height: '11.45%' }}
              />
              <div
                className="absolute right-0 border-l border-dashed border-amber-400/70 bg-amber-500/10"
                style={{ top: '45%', bottom: '17.7%', width: '12.96%' }}
              />
              <div
                className="absolute bottom-0 left-0 right-0 border-t border-dashed border-rose-400/75 bg-rose-500/15"
                style={{ height: '17.7%' }}
              />
            </div>
          )}

          {visibleErrorMessage && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute bottom-2 left-2 right-2 z-20 flex items-center justify-between gap-2 rounded-lg border border-white/[0.12] bg-[#121218]/95 px-2.5 py-1.5 font-mono text-[10px] text-amber-200/90 shadow-lg"
            >
              <div className="flex min-w-0 items-center gap-1.5">
                <AlertTriangle className="h-3 w-3 shrink-0 text-amber-400" />
                <span className="truncate" title={visibleErrorMessage}>
                  {visibleErrorMessage}
                </span>
              </div>
              {onDismissError && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDismissError(card.id);
                  }}
                  title={t.common.dismissNotice}
                  aria-label={t.common.dismissNotice}
                  className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-zinc-400 transition-colors hover:bg-white/[0.1] hover:text-white"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Card Footer */}
      {card.cardType === 'video' ? (
        isEmptyVideo || (card.status === 'error' && !hasLiveVideoPreview) ? (
          <div
            className="flex h-[72px] flex-col justify-center gap-2 border-t border-white/[0.06] bg-[#101014] px-3"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-zinc-500">
              <span className="truncate">
                {card.status === 'error' ? t.cards.generationError : t.cards.awaitingGeneration}
              </span>
              <div className="flex shrink-0 items-center gap-1.5">
                {linkedAudioCount > 0 && (
                  <span className="rounded bg-orange-500/15 px-1.5 py-0.5 text-[9.5px] font-medium tabular-nums text-orange-300">
                    {linkedAudioCount} {t.cards.audioCountSuffix}
                  </span>
                )}
                <span className="tabular-nums">{card.format}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onSelectForEdit(card.id)}
              className={`inline-flex h-7 w-full items-center justify-center gap-1.5 rounded-full text-[11px] font-medium transition-colors ${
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
              <span className="truncate">
                {isSelectedForEdit ? t.common.selected : t.common.select}
              </span>
            </button>
          </div>
        ) : (
          <ScenePlayerControls
            isPlaying={isPlaying}
            currentTime={currentTime}
            duration={duration}
            volume={volume}
            isMuted={isMuted}
            format={card.format}
            showSafeZones={showSafeZones}
            isSelectedForEdit={isSelectedForEdit}
            compact={card.format === '9:16'}
            isRendering={isRendering}
            canRenderVideo={Boolean(card.code && !isMediaVideo)}
            linkedAudioCount={linkedAudioCount}
            workspaceRelPath={card.workspaceRelPath}
            onTogglePlay={handleTogglePlay}
            onSeek={handleSeek}
            onRestart={handleRestart}
            onVolumeChange={(v) => {
              setVolume(v);
              if (v > 0 && isMuted) setIsMuted(false);
            }}
            onToggleMute={() => setIsMuted((m) => !m)}
            onToggleSafeZones={() => setShowSafeZones((prev) => !prev)}
            onOpenFullscreen={() => onOpenFullscreen(card.id)}
            onRenderVideo={onRenderVideo ? () => onRenderVideo(card) : undefined}
            onCancelRender={onCancelRender ? () => onCancelRender(card.id) : undefined}
            onOpenFolder={onOpenFolder ? () => onOpenFolder(card) : undefined}
            onSelectForEdit={() => onSelectForEdit(card.id)}
          />
        )
      ) : card.cardType === 'file' ? (
        <div
          className="flex h-[44px] items-center justify-between gap-2 border-t border-white/[0.06] bg-[#101014] px-3"
          onPointerDown={(e) => e.stopPropagation()}
        >
          {isEditableTextFile && (
            <button
              type="button"
              onClick={() => setIsFileExpanded((prev) => !prev)}
              title={isFileExpanded ? t.cards.collapseFilePreview : t.cards.expandFilePreview}
              aria-label={isFileExpanded ? t.cards.collapseFilePreview : t.cards.expandFilePreview}
              className={`inline-flex h-6 shrink-0 items-center gap-1 rounded-full border px-2 text-[10.5px] font-medium transition-colors ${
                isFileExpanded
                  ? 'border-amber-400/40 bg-amber-500/15 text-amber-200'
                  : 'border-white/[0.1] bg-white/[0.04] text-zinc-300 hover:bg-white/[0.09] hover:text-white'
              }`}
            >
              {isFileExpanded ? (
                <ChevronUp className="h-3 w-3" />
              ) : (
                <ChevronDown className="h-3 w-3" />
              )}
              <span>{isFileExpanded ? t.cards.collapseFilePreview : t.cards.expandFilePreview}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onSelectForEdit(card.id)}
            className={`inline-flex h-6 flex-1 min-w-0 items-center justify-center gap-1.5 rounded-full text-[11px] font-medium transition-colors ${
              isSelectedForEdit
                ? 'bg-blue-500 text-white'
                : 'bg-white/[0.08] text-zinc-200 hover:bg-white/[0.15] hover:text-white'
            }`}
          >
            {isSelectedForEdit ? <Check className="h-3 w-3" /> : <Pencil className="h-2.5 w-2.5" />}
            <span className="truncate">
              {isSelectedForEdit ? t.common.selected : t.common.edit}
            </span>
          </button>
        </div>
      ) : null}
    </div>
  );

  const isWiring = Boolean(draftWireInfo);
  const getPinClasses = (_connected: boolean, isCompatible: boolean, kind: PinType, side: PortSide) => {
    if (isWiring) {
      if (isCompatible) {
        const ringColor =
          kind === 'audio'
            ? 'ring-orange-400/75'
            : kind === 'image'
              ? 'ring-purple-400/75'
              : kind === 'data'
                ? 'ring-yellow-400/75'
                : 'ring-white/70';
        return `opacity-100 scale-125 pointer-events-auto ring-2 ${ringColor}`;
      }
      const isDraggedSourceCard =
        draftWireInfo?.fromCardId === card.id ||
        Boolean(draftWireInfo?.fromCardIds?.includes(card.id));
      const isSource =
        isDraggedSourceCard &&
        draftWireInfo?.pinType === kind &&
        draftWireInfo?.fromSide === side;
      return isSource
        ? 'opacity-100 scale-110 pointer-events-none'
        : 'opacity-20 scale-90 pointer-events-none';
    }
    if (isSelectedForEdit || isMultiSelected) {
      return 'opacity-100 scale-100 pointer-events-auto';
    }
    return 'opacity-0 scale-75 pointer-events-none group-hover/node:opacity-100 group-hover/node:scale-100 group-hover/node:pointer-events-auto';
  };

  const isPinConnected = (kind: PinType, side: PortSide, pinId?: string): boolean => {
    if (!connectedPins) return false;
    if (pinId && connectedPins.pinIds && pinId in connectedPins.pinIds) {
      return Boolean(connectedPins.pinIds[pinId]);
    }
    if (kind === 'exec') return side === 'left' ? connectedPins.leftExec : connectedPins.rightExec;
    if (kind === 'audio') return side === 'left' ? connectedPins.leftAudio : connectedPins.rightAudio;
    if (kind === 'image') return side === 'left' ? connectedPins.leftImage : connectedPins.rightImage;
    return side === 'left' ? connectedPins.leftData : connectedPins.rightData;
  };

  const renderTypedPin = (
    kind: PinType,
    side: PortSide,
    yPx: number,
    pinId?: string,
    customTitle?: string
  ) => {
    const connected = isPinConnected(kind, side, pinId);
    const isCompatible = Boolean(compatiblePins?.[kind]?.[side]);
    const hex = getPinHexColor(kind);
    const label = customTitle || t.canvas.pinLabels[kind];
    const sideLabel = side === 'left' ? t.canvas.pinInput : t.canvas.pinOutput;
    const posStyle: React.CSSProperties = {
      top: `${yPx - 8}px`,
      ...(side === 'left' ? { left: kind === 'exec' ? '-9px' : '-8px' } : { right: kind === 'exec' ? '-9px' : '-8px' }),
    };
    const keyName = `${side}-${kind}-${pinId ?? 'default'}`;

    if (kind === 'exec') {
      return (
        <button
          key={keyName}
          type="button"
          title={`${sideLabel} · ${label} (${t.canvas.pinWhiteLabel})`}
          aria-label={`${sideLabel} ${label}`}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.stopPropagation();
            onStartConnection(card.id, side, 'exec', e.clientX, e.clientY, pinId);
          }}
          onPointerUp={(e) => {
            if (e.button !== 0) return;
            e.stopPropagation();
            onCompleteConnection(card.id, side, 'exec', pinId);
          }}
          style={posStyle}
          className={`group/pin absolute z-30 flex h-4 w-4 items-center justify-center rounded-sm transition-all duration-150 hover:!scale-125 ${getPinClasses(
            connected,
            isCompatible,
            'exec',
            side
          )}`}
        >
          <svg
            viewBox="0 0 16 14"
            className={`h-[14px] w-[15px] transition-all ${
              connected || isCompatible
                ? 'drop-shadow-[0_0_6px_rgba(248,250,252,0.75)]'
                : 'group-hover/pin:drop-shadow-[0_0_6px_rgba(248,250,252,0.75)]'
            }`}
          >
            <path
              d="M 1.5 1.5 L 9.2 1.5 L 14.5 7 L 9.2 12.5 L 1.5 12.5 Z"
              fill={connected ? '#F8FAFC' : '#0D0D11'}
              stroke="#F8FAFC"
              strokeWidth="1.9"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      );
    }

    const shapeClass = kind === 'data' ? 'rounded-[4px]' : kind === 'image' ? 'rounded-md' : 'rounded-full';
    const glowStyle =
      connected || isCompatible ? { boxShadow: `0 0 10px ${hex}CC`, borderColor: hex } : { borderColor: hex };

    return (
      <button
        key={keyName}
        type="button"
        title={`${sideLabel} · ${label}`}
        aria-label={`${sideLabel} ${label}`}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          onStartConnection(card.id, side, kind, e.clientX, e.clientY, pinId);
        }}
        onPointerUp={(e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          onCompleteConnection(card.id, side, kind, pinId);
        }}
        style={{ ...posStyle, ...glowStyle }}
        className={`group/pin absolute z-30 flex h-4 w-4 items-center justify-center border-2 bg-[#0D0D11] transition-all duration-150 hover:!scale-125 ${shapeClass} ${getPinClasses(
          connected,
          isCompatible,
          kind,
          side
        )}`}
      >
        <span
          className={`h-1.5 w-1.5 transition-opacity ${shapeClass} ${
            connected || isCompatible ? 'opacity-100' : 'opacity-45 group-hover/pin:opacity-100'
          }`}
          style={{ backgroundColor: hex }}
        />
      </button>
    );
  };

  const renderCardPinsForSide = (side: PortSide) => {
    if (card.cardType === 'generator') {
      if (side === 'left') {
        return (
          <>
            {renderTypedPin('exec', 'left', pinCenterY + VIDEO_PIN_OFFSETS.exec)}
            {renderTypedPin('audio', 'left', pinCenterY + VIDEO_PIN_OFFSETS.audio)}
            {renderTypedPin('image', 'left', pinCenterY + VIDEO_PIN_OFFSETS.image)}
            {renderTypedPin('data', 'left', pinCenterY + VIDEO_PIN_OFFSETS.data)}
          </>
        );
      }
      return (
        <>
          {renderTypedPin('exec', 'right', pinCenterY - 18, 'gen-exec-out', 'Exec')}
          {renderTypedPin('data', 'right', pinCenterY + 18, 'gen-data-out', 'Scene Batch Pipeline')}
        </>
      );
    }

    if (card.cardType === 'video') {
      if (side === 'left') {
        return (
          <>
            {renderTypedPin('exec', 'left', pinCenterY + VIDEO_PIN_OFFSETS.exec)}
            {renderTypedPin('audio', 'left', pinCenterY + VIDEO_PIN_OFFSETS.audio)}
            {renderTypedPin('image', 'left', pinCenterY + VIDEO_PIN_OFFSETS.image)}
            {renderTypedPin('data', 'left', pinCenterY + VIDEO_PIN_OFFSETS.data)}
          </>
        );
      }
      // Video cards expose ONLY white Exec output on the right
      return renderTypedPin('exec', 'right', pinCenterY + VIDEO_PIN_OFFSETS.exec);
    }

    if (card.cardType === 'filter') {
      return renderTypedPin('exec', side, pinCenterY);
    }

    if (card.cardType === 'prompt') {
      return renderTypedPin(
        'data',
        side,
        pinCenterY,
        side === 'left' ? 'prompt-in' : 'prompt-out',
        side === 'left' ? 'Context Data' : 'Prompt Output'
      );
    }

    if (card.cardType === 'sequence') {
      if (side === 'left') {
        return (
          <>
            {Array.from({ length: sequenceSlotCount }).map((_, idx) =>
              renderTypedPin('exec', 'left', 66 + idx * 28, `then-${idx}`, `Then ${idx}`)
            )}
            {renderTypedPin(
              'audio',
              'left',
              66 + sequenceSlotCount * 28,
              'audio-global',
              t.nodeLibrary.extraNodes.sequenceGlobalAudio
            )}
          </>
        );
      }
      return renderTypedPin('exec', 'right', 66, 'exec-out', 'Out');
    }

    if (card.cardType === 'style') {
      if (side === 'left') return null;
      return renderTypedPin('data', 'right', pinCenterY, 'style-out', 'Style Data');
    }

    if (card.cardType === 'splitter') {
      if (side === 'left') {
        return (
          <>
            {renderTypedPin('data', 'left', 88, 'script-in', 'Script File')}
            {renderTypedPin('audio', 'left', 124, 'audio-in', 'Audio Track')}
            {renderTypedPin('exec', 'left', 154, 'video-in', 'Video / MP4')}
          </>
        );
      }
      const chunks = card.splitterConfig?.chunks ?? [];
      return (
        <>
          {chunks.map((ch, idx) => {
            const cy = getSplitterChunkCenterY(chunks, idx);
            return (
              <React.Fragment key={ch.id}>
                {renderTypedPin(
                  'data',
                  'right',
                  cy - 8,
                  ch.id,
                  `${ch.label} Text (${ch.timecode})`
                )}
                {renderTypedPin(
                  'audio',
                  'right',
                  cy + 8,
                  `audio-${ch.id}`,
                  `${ch.label} Audio (${ch.timecode})`
                )}
              </React.Fragment>
            );
          })}
        </>
      );
    }

    if (card.cardType === 'ducking') {
      if (side === 'left') {
        return (
          <>
            {renderTypedPin(
              'audio',
              'left',
              66,
              'voice-in',
              t.nodeLibrary.extraNodes.duckingVoice
            )}
            {renderTypedPin(
              'audio',
              'left',
              94,
              'music-in',
              t.nodeLibrary.extraNodes.duckingMusic
            )}
          </>
        );
      }
      return renderTypedPin('audio', 'right', 80, 'mixed-out', 'Mixed Audio');
    }

    if (card.cardType === 'subtitles') {
      if (side === 'left') return null;
      return renderTypedPin('data', 'right', pinCenterY, 'subtitles-out', 'Style Data');
    }

    if (card.cardType === 'trim') {
      if (side === 'left') {
        return (
          <>
            {renderTypedPin('exec', 'left', pinCenterY - 18, 'trim-video-in', 'Video')}
            {renderTypedPin('image', 'left', pinCenterY + 18, 'trim-image-in', 'Image')}
          </>
        );
      }
      return renderTypedPin('exec', 'right', pinCenterY, 'trim-out', 'Clip Data');
    }

    if (card.cardType === 'image-prep') {
      if (side === 'left') {
        return renderTypedPin('image', 'left', pinCenterY, 'image-in', 'Image');
      }
      return renderTypedPin('image', 'right', pinCenterY, 'image-out', 'Processed Image');
    }

    if (card.cardType === 'premiere-xml') {
      if (side === 'left') {
        return (
          <>
            {renderTypedPin('exec', 'left', pinCenterY - 30, 'xml-video-in', 'Video')}
            {renderTypedPin('audio', 'left', pinCenterY, 'xml-audio-in', 'Audio')}
            {renderTypedPin('data', 'left', pinCenterY + 30, 'xml-script-in', 'Script')}
          </>
        );
      }
      return renderTypedPin('data', 'right', pinCenterY, 'xml-out', 'XML File');
    }

    // Source cards (Audio, Image, Data/File) expose ONLY their Output pin on the right
    if (side === 'left') return null;
    const sourcePin = getCardSourcePinType(card);
    return renderTypedPin(sourcePin, 'right', pinCenterY);
  };

  return (
    <div
      data-node-id={card.id}
      data-card-id={card.id}
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        transform: `translate3d(${card.x}px, ${card.y}px, 0)`,
        zIndex,
        contain: 'style',
        willChange: 'auto',
      }}
      onPointerDownCapture={(e) => {
        onBringToFront?.(card.id);
        if (e.button === 0 && !(e.ctrlKey || e.metaKey) && !e.shiftKey) {
          onSelectSingleCard?.(card.id);
        }
      }}
      onPointerEnter={() => setIsHovered(true)}
      onPointerLeave={() => setIsHovered(false)}
      onContextMenu={(e) => {
        const tag = ((e.target as HTMLElement | null)?.tagName ?? '').toLowerCase();
        if (isRenaming || tag === 'input' || tag === 'textarea') return;
        e.preventDefault();
      }}
      className="group/node"
    >
      <div className="relative node-reveal">
        {/* Input pins on LEFT side */}
        {renderCardPinsForSide('left')}

        <div className={isRendering ? 'rendering-glow-border' : undefined}>{cardInner}</div>

        {/* Output pins on RIGHT side */}
        {renderCardPinsForSide('right')}
      </div>
    </div>
  );
};

export const CanvasCard = React.memo(CanvasCardInner);
