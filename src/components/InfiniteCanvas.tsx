import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Focus, Frame, Minus, Plus, Trash2, Type, Upload, X } from 'lucide-react';
import { CONNECTION_COLORS } from '../data/presets';
import { useI18n } from '../i18n';
import { GroupFrameNode, TextStickerNode } from './CanvasAnnotations';
import { CanvasCard, getCardPinPosition, getCardPreviewBox, type ConnectedPinFlags } from './CanvasCard';
import { NODE_PRESET_DRAG_MIME, type NodeLibraryPresetKind } from './NodeLibraryDrawer';
import {
  buildAudioLabelMap,
  getCardSourcePinType,
  getDuckingInputs,
  getFilterUpstreamAssets,
  getImagePrepInput,
  getInheritedAssets,
  getPinDefaultColor,
  getPinHexColor,
  getPremiereXmlInputs,
  getPromptNodeLinks,
  getSequenceInputs,
  getSequenceSlotCount,
  getSplitterInputAudio,
  getTrimInputCard,
  isCompatiblePinConnection,
  normalizeAssetConnectionDirection,
  resolveConnectionPinType,
  resolveLinkedAudioCard,
} from '../utils/linkedAudio';
import type { SyncedAudioTrackItem } from '../hooks/useSyncedAudioTracks';
import type {
  AudioDuckingConfig,
  CanvasCamera,
  CanvasCard as CanvasCardType,
  CanvasConnection,
  CanvasGroupFrame,
  CanvasTextSticker,
  ConnectionColor,
  GeneratorConfig,
  ImagePrepConfig,
  InheritanceFilterConfig,
  PinType,
  PortSide,
  PremiereXmlConfig,
  PromptNodeConfig,
  SceneFormat,
  ScriptSplitterConfig,
  SequenceConfig,
  StyleVariablesConfig,
  SubtitlesStyleConfig,
  VideoTrimConfig,
} from '../types/studio';

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 3.0;
const MAX_PAN_MARGIN = 5000;

interface InfiniteCanvasProps {
  cards: CanvasCardType[];
  connections: CanvasConnection[];
  textStickers: CanvasTextSticker[];
  groupFrames: CanvasGroupFrame[];
  camera: CanvasCamera;
  /** Width in px currently occluded on the left by the floating chat overlay. */
  leftSafeInsetPx?: number;
  /** Width in px currently occluded on the right by the floating Node Library drawer. */
  rightSafeInsetPx?: number;
  activeCanvasId?: string;
  selectedForEditId: string | null;
  fullscreenCardId?: string | null;
  attachedAudioIds?: string[];
  onCameraChange: (camera: CanvasCamera) => void;
  onInteractionChange?: (active: boolean) => void;
  onCopySelection?: (cardIds: string[], stickerIds: string[]) => void;
  onPasteClipboard?: () => { cardIds: string[]; stickerIds: string[] } | void;
  onUndo?: () => void;
  onRedo?: () => void;
  onMoveCard: (cardId: string, x: number, y: number) => void;
  onMoveBatch?: (
    cardPositions: Record<string, { x: number; y: number }>,
    stickerPositions: Record<string, { x: number; y: number }>
  ) => void;
  onOpenFullscreen: (cardId: string) => void;
  onSelectForEdit: (cardId: string) => void;
  onRenderVideo: (card: CanvasCardType) => void;
  onCancelRender?: (cardId: string) => void;
  onOpenFolderCard: (card: CanvasCardType) => void;
  onRequestDeleteCard: (card: CanvasCardType) => void;
  onRequestBulkDelete?: (cards: CanvasCardType[], stickers: CanvasTextSticker[]) => void;
  onRuntimeError: (cardId: string, message: string) => void;
  onDismissError?: (cardId: string) => void;
  onRenameCard?: (cardId: string, customName: string) => void;
  onChangeFormat?: (cardId: string, format: SceneFormat) => void;
  onUpdateFilterConfig?: (cardId: string, config: InheritanceFilterConfig) => void;
  onUpdatePromptConfig?: (cardId: string, config: PromptNodeConfig) => void;
  onRunPromptGeneration?: (card: CanvasCardType) => void;
  onCancelPromptGeneration?: (cardId: string) => void;
  promptProgressById?: Record<string, { current: number; total: number }>;
  onUpdateFileContent?: (cardId: string, content: string) => void;
  onGroupSelectedCards?: (cardIds: string[], stickerIds: string[]) => void;
  onUpdateSequenceConfig?: (cardId: string, config: SequenceConfig) => void;
  onUpdateStyleConfig?: (cardId: string, config: StyleVariablesConfig) => void;
  onUpdateSplitterConfig?: (cardId: string, config: ScriptSplitterConfig) => void;
  onUpdateDuckingConfig?: (cardId: string, config: AudioDuckingConfig) => void;
  onUpdateGeneratorConfig?: (cardId: string, config: GeneratorConfig) => void;
  onUpdateSubtitlesConfig?: (cardId: string, config: SubtitlesStyleConfig) => void;
  onUpdateTrimConfig?: (cardId: string, config: VideoTrimConfig) => void;
  onUpdateImagePrepConfig?: (cardId: string, config: ImagePrepConfig) => void;
  onUpdatePremiereXmlConfig?: (cardId: string, config: PremiereXmlConfig) => void;
  onGeneratePremiereXml?: (card: CanvasCardType) => void;
  onRenderSequence?: (card: CanvasCardType) => void;
  splittingAudioCardIds?: Record<string, boolean>;
  transcribingCardIds?: Record<string, boolean>;
  onSplitScriptWithAudio?: (card: CanvasCardType, chunks: ScriptSplitterConfig['chunks']) => void;
  onTranscribeSplitter?: (card: CanvasCardType, autoSplitAfter?: boolean) => void;
  onAddConnection: (conn: Omit<CanvasConnection, 'id'>) => void;
  onUpdateConnection: (id: string, patch: Partial<CanvasConnection>) => void;
  onDeleteConnection: (id: string) => void;
  onDeleteConnections?: (ids: string[]) => void;
  onRequestBulkBreakConnections?: (connIds: string[]) => void;
  onAddTextSticker: (worldX: number, worldY: number) => void;
  onUpdateTextSticker: (stickerId: string, patch: Partial<CanvasTextSticker>) => void;
  onDeleteTextSticker: (stickerId: string) => void;
  onAddGroupFrame: (worldX: number, worldY: number) => void;
  onDropNodePreset?: (preset: NodeLibraryPresetKind, worldX: number, worldY: number) => void;
  onUpdateGroupFrame: (frameId: string, patch: Partial<CanvasGroupFrame>) => void;
  onMoveGroupFrame: (frameId: string, dx: number, dy: number) => void;
  onDeleteGroupFrame: (frameId: string) => void;
  onDropFilesOnCanvas: (files: File[], worldX: number, worldY: number) => void;
}

interface BezierPoints {
  p0: { x: number; y: number };
  c1: { x: number; y: number };
  c2: { x: number; y: number };
  p3: { x: number; y: number };
}

function getBezierPath(
  p1: { x: number; y: number },
  side1: PortSide,
  p2: { x: number; y: number },
  side2: PortSide
): { path: string; midX: number; midY: number; pts: BezierPoints } {
  const dist = Math.max(80, Math.abs(p2.x - p1.x) * 0.52);
  const c1x = side1 === 'right' ? p1.x + dist : p1.x - dist;
  const c2x = side2 === 'right' ? p2.x + dist : p2.x - dist;
  const path = `M ${p1.x} ${p1.y} C ${c1x} ${p1.y}, ${c2x} ${p2.y}, ${p2.x} ${p2.y}`;

  const midX = 0.125 * p1.x + 0.375 * c1x + 0.375 * c2x + 0.125 * p2.x;
  const midY = 0.125 * p1.y + 0.375 * p1.y + 0.375 * p2.y + 0.125 * p2.y;
  return {
    path,
    midX,
    midY,
    pts: {
      p0: p1,
      c1: { x: c1x, y: p1.y },
      c2: { x: c2x, y: p2.y },
      p3: p2,
    },
  };
}

function doesSegmentIntersectRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const p = [-dx, dx, -dy, dy];
  const q = [x1 - minX, maxX - x1, y1 - minY, maxY - y1];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return false;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) {
        if (t > t1) return false;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return false;
        if (t < t1) t1 = t;
      }
    }
  }
  return t0 <= t1;
}

function doesBezierIntersectRect(
  pts: BezierPoints,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): boolean {
  const steps = 24;
  let prevX = pts.p0.x;
  let prevY = pts.p0.y;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    const u2 = u * u;
    const t2 = t * t;
    const x =
      u2 * u * pts.p0.x +
      3 * u2 * t * pts.c1.x +
      3 * u * t2 * pts.c2.x +
      t2 * t * pts.p3.x;
    const y =
      u2 * u * pts.p0.y +
      3 * u2 * t * pts.c1.y +
      3 * u * t2 * pts.c2.y +
      t2 * t * pts.p3.y;
    if (doesSegmentIntersectRect(prevX, prevY, x, y, minX, minY, maxX, maxY)) {
      return true;
    }
    prevX = x;
    prevY = y;
  }
  return false;
}

export const InfiniteCanvas: React.FC<InfiniteCanvasProps> = ({
  cards,
  connections,
  textStickers,
  groupFrames,
  camera,
  leftSafeInsetPx = 0,
  rightSafeInsetPx = 0,
  activeCanvasId,
  selectedForEditId,
  fullscreenCardId = null,
  attachedAudioIds = [],
  onCameraChange,
  onInteractionChange,
  onCopySelection,
  onPasteClipboard,
  onUndo,
  onRedo,
  onMoveCard,
  onMoveBatch,
  onOpenFullscreen,
  onSelectForEdit,
  onRenderVideo,
  onCancelRender,
  onOpenFolderCard,
  onRequestDeleteCard,
  onRequestBulkDelete,
  onRuntimeError,
  onDismissError,
  onRenameCard,
  onChangeFormat,
  onUpdateFilterConfig,
  onUpdatePromptConfig,
  onRunPromptGeneration,
  onCancelPromptGeneration,
  promptProgressById,
  onUpdateFileContent,
  onGroupSelectedCards,
  onUpdateSequenceConfig,
  onUpdateStyleConfig,
  onUpdateSplitterConfig,
  onUpdateDuckingConfig,
  onUpdateGeneratorConfig,
  onUpdateSubtitlesConfig,
  onUpdateTrimConfig,
  onUpdateImagePrepConfig,
  onUpdatePremiereXmlConfig,
  onGeneratePremiereXml,
  onRenderSequence,
  splittingAudioCardIds,
  transcribingCardIds,
  onSplitScriptWithAudio,
  onTranscribeSplitter,
  onAddConnection,
  onUpdateConnection,
  onDeleteConnection,
  onDeleteConnections,
  onRequestBulkBreakConnections,
  onAddTextSticker,
  onUpdateTextSticker,
  onDeleteTextSticker,
  onAddGroupFrame,
  onDropNodePreset,
  onUpdateGroupFrame,
  onMoveGroupFrame,
  onDeleteGroupFrame,
  onDropFilesOnCanvas,
}) => {
  const { t } = useI18n();
  const viewportRef = useRef<HTMLDivElement>(null);
  const [spacePressed, setSpacePressed] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [isDragOverFiles, setIsDragOverFiles] = useState(false);
  const [playToggleSignal, setPlayToggleSignal] = useState(0);
  const [viewportSize, setViewportSize] = useState({ width: 1200, height: 800 });

  const worldLayerRef = useRef<HTMLDivElement>(null);
  const wheelCommitTimerRef = useRef<number | null>(null);
  const isWheelZoomingRef = useRef(false);
  const cameraRef = useRef<CanvasCamera>(camera);
  cameraRef.current = camera;
  const liveCameraRef = useRef<CanvasCamera>(camera);
  const animRafRef = useRef<number | null>(null);
  const isPanningRef = useRef(false);
  const onInteractionChangeRef = useRef(onInteractionChange);
  onInteractionChangeRef.current = onInteractionChange;
  const lastReportedInteractionRef = useRef(false);
  const syncInteractionState = useCallback(() => {
    const active = Boolean(
      isPanningRef.current ||
        isWheelZoomingRef.current ||
        activeDirectDragCleanupRef.current !== null
    );
    if (lastReportedInteractionRef.current !== active) {
      lastReportedInteractionRef.current = active;
      onInteractionChangeRef.current?.(active);
    }
  }, []);
  const spaceDidPanRef = useRef(false);
  const spaceDownRef = useRef(false);
  const fullscreenOpenRef = useRef(Boolean(fullscreenCardId));
  fullscreenOpenRef.current = Boolean(fullscreenCardId);
  const selectedIdRef = useRef<string | null>(selectedForEditId);
  selectedIdRef.current = selectedForEditId;

  const [draftWire, setDraftWire] = useState<{
    fromCardId: string;
    fromCardIds: string[];
    fromSide: PortSide;
    pinType: PinType;
    fromPinId?: string;
    cursorWorldX: number;
    cursorWorldY: number;
  } | null>(null);
  const draftWireCursorScreenRef = useRef<{ clientX: number; clientY: number } | null>(null);

  const [contextMenu, setContextMenu] = useState<{
    screenX: number;
    screenY: number;
    worldX: number;
    worldY: number;
    hitCardId: string | null;
  } | null>(null);
  const [renderedContextMenu, setRenderedContextMenu] = useState<{
    screenX: number;
    screenY: number;
    worldX: number;
    worldY: number;
    hitCardId: string | null;
  } | null>(null);
  const [ctxMenuVisible, setCtxMenuVisible] = useState(false);
  const rmbPendingRef = useRef<{
    clientX: number;
    clientY: number;
    camX: number;
    camY: number;
    worldX: number;
    worldY: number;
    hitCardId: string | null;
    startedPan: boolean;
  } | null>(null);

  const [selectedConnIds, setSelectedConnIds] = useState<Set<string>>(() => new Set());
  const [activeConnMenuId, setActiveConnMenuId] = useState<string | null>(null);
  const [selectedCardIds, setSelectedCardIds] = useState<Set<string>>(() => new Set());
  const [selectedStickerIds, setSelectedStickerIds] = useState<Set<string>>(() => new Set());
  const [cardZOrder, setCardZOrder] = useState<string[]>([]);
  const [marquee, setMarquee] = useState<{
    startScreenX: number;
    startScreenY: number;
    currScreenX: number;
    currScreenY: number;
    startWorldX: number;
    startWorldY: number;
    additive: boolean;
    baseCardIds: Set<string>;
    baseStickerIds: Set<string>;
    baseConnIds: Set<string>;
  } | null>(null);
  const activeConnMenuIdRef = useRef<string | null>(activeConnMenuId);
  activeConnMenuIdRef.current = activeConnMenuId;
  const activeDirectDragCleanupRef = useRef<(() => void) | null>(null);
  const pendingDragClearRef = useRef<{
    elements: Array<{ el: HTMLElement; resetWillChange: boolean; resetTransform?: string }>;
    rafId: number | null;
  } | null>(null);

  const panStartRef = useRef<{
    clientX: number;
    clientY: number;
    camX: number;
    camY: number;
  } | null>(null);

  const cardsRef = useRef(cards);
  cardsRef.current = cards;
  const stickersRef = useRef(textStickers);
  stickersRef.current = textStickers;
  const groupFramesRef = useRef(groupFrames);
  groupFramesRef.current = groupFrames;
  const selectedCardIdsRef = useRef(selectedCardIds);
  selectedCardIdsRef.current = selectedCardIds;
  const selectedStickerIdsRef = useRef(selectedStickerIds);
  selectedStickerIdsRef.current = selectedStickerIds;
  const selectedConnIdsRef = useRef(selectedConnIds);
  selectedConnIdsRef.current = selectedConnIds;

  const clampCamera = useCallback(
    (next: CanvasCamera): CanvasCamera => {
      const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next.zoom));
      const rect = viewportRef.current?.getBoundingClientRect();
      const viewW = rect?.width ?? viewportSize.width;
      const viewH = rect?.height ?? viewportSize.height;
      const safeLeft = Math.min(leftSafeInsetPx, Math.max(0, viewW - 240));
      const safeRight = Math.min(rightSafeInsetPx, Math.max(0, viewW - safeLeft - 200));
      const centerScreenX = safeLeft + Math.max(120, viewW - safeLeft - safeRight) / 2;
      const centerScreenY = viewH / 2;

      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;

      for (const c of cardsRef.current) {
        const box = getCardPreviewBox(c.format, c.cardType, c.splitterConfig?.chunks);
        const totalH = box.height + 128;
        minX = Math.min(minX, c.x);
        minY = Math.min(minY, c.y);
        maxX = Math.max(maxX, c.x + box.width);
        maxY = Math.max(maxY, c.y + totalH);
      }
      for (const f of groupFramesRef.current) {
        minX = Math.min(minX, f.x);
        minY = Math.min(minY, f.y - 36);
        maxX = Math.max(maxX, f.x + f.width);
        maxY = Math.max(maxY, f.y + f.height);
      }
      for (const s of stickersRef.current) {
        minX = Math.min(minX, s.x);
        minY = Math.min(minY, s.y);
        maxX = Math.max(maxX, s.x + 180);
        maxY = Math.max(maxY, s.y + 48);
      }

      if (!Number.isFinite(minX)) {
        minX = 0;
        minY = 0;
        maxX = 800;
        maxY = 600;
      }

      const minCenterWorldX = minX - MAX_PAN_MARGIN;
      const maxCenterWorldX = maxX + MAX_PAN_MARGIN;
      const minCenterWorldY = minY - MAX_PAN_MARGIN;
      const maxCenterWorldY = maxY + MAX_PAN_MARGIN;

      const rawCenterWorldX = (centerScreenX - next.x) / zoom;
      const rawCenterWorldY = (centerScreenY - next.y) / zoom;
      const clampedWorldX = Math.min(maxCenterWorldX, Math.max(minCenterWorldX, rawCenterWorldX));
      const clampedWorldY = Math.min(maxCenterWorldY, Math.max(minCenterWorldY, rawCenterWorldY));

      return {
        zoom,
        x:
          clampedWorldX !== rawCenterWorldX
            ? Math.round(centerScreenX - clampedWorldX * zoom)
            : next.x,
        y:
          clampedWorldY !== rawCenterWorldY
            ? Math.round(centerScreenY - clampedWorldY * zoom)
            : next.y,
      };
    },
    [leftSafeInsetPx, rightSafeInsetPx, viewportSize.height, viewportSize.width]
  );

  // Keep selection sets and z-order synchronized when cards/stickers are added or removed.
  useEffect(() => {
    const validIds = new Set(cards.map((c) => c.id));
    setSelectedCardIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (validIds.has(id)) next.add(id);
        else changed = true;
      });
      return changed ? next : prev;
    });
    setCardZOrder((prev) => {
      const filtered = prev.filter((id) => validIds.has(id));
      const existing = new Set(filtered);
      let added = false;
      for (const c of cards) {
        if (!existing.has(c.id)) {
          filtered.push(c.id);
          added = true;
        }
      }
      return added || filtered.length !== prev.length ? filtered : prev;
    });
  }, [cards]);

  useEffect(() => {
    const validIds = new Set(textStickers.map((s) => s.id));
    setSelectedStickerIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (validIds.has(id)) next.add(id);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [textStickers]);

  useEffect(() => {
    const validConnIds = new Set(connections.map((c) => c.id));
    setSelectedConnIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (validConnIds.has(id)) next.add(id);
        else changed = true;
      });
      return changed ? next : prev;
    });
    setActiveConnMenuId((prev) => (prev && !validConnIds.has(prev) ? null : prev));
  }, [connections]);

  const clearConnectionSelection = useCallback(() => {
    if (selectedConnIdsRef.current.size > 0) {
      setSelectedConnIds(new Set());
    }
    setActiveConnMenuId(null);
  }, []);

  const bringCardToFront = useCallback(
    (cardId: string) => {
      clearConnectionSelection();
      setCardZOrder((prev) => {
        if (prev.length > 0 && prev[prev.length - 1] === cardId) return prev;
        return [...prev.filter((id) => id !== cardId), cardId];
      });
    },
    [clearConnectionSelection]
  );

  const selectSingleCard = useCallback(
    (cardId: string) => {
      clearConnectionSelection();
      const selCards = selectedCardIdsRef.current;
      const selStickers = selectedStickerIdsRef.current;
      if (selCards.has(cardId) && selCards.size + selStickers.size > 1) {
        return;
      }
      if (!(selCards.size === 1 && selCards.has(cardId) && selStickers.size === 0)) {
        setSelectedCardIds(new Set([cardId]));
      }
      if (selStickers.size > 0) {
        setSelectedStickerIds(new Set());
      }
    },
    [clearConnectionSelection]
  );

  const cardZIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    cardZOrder.forEach((id, idx) => map.set(id, idx + 1));
    return map;
  }, [cardZOrder]);

  const toggleCardMultiSelect = useCallback(
    (cardId: string) => {
      clearConnectionSelection();
      setSelectedCardIds((prev) => {
        const next = new Set(prev);
        if (next.has(cardId)) next.delete(cardId);
        else next.add(cardId);
        return next;
      });
    },
    [clearConnectionSelection]
  );

  const toggleStickerMultiSelect = useCallback(
    (stickerId: string) => {
      clearConnectionSelection();
      setSelectedStickerIds((prev) => {
        const next = new Set(prev);
        if (next.has(stickerId)) next.delete(stickerId);
        else next.add(stickerId);
        return next;
      });
    },
    [clearConnectionSelection]
  );

  const flushPendingDragTransforms = useCallback(() => {
    const pending = pendingDragClearRef.current;
    if (!pending) return;
    pendingDragClearRef.current = null;
    if (pending.rafId !== null) {
      window.cancelAnimationFrame(pending.rafId);
    }
    for (const item of pending.elements) {
      if (item.resetTransform !== undefined) {
        item.el.style.transform = item.resetTransform;
      }
      if (item.resetWillChange) {
        item.el.style.willChange = 'auto';
        item.el.style.backfaceVisibility = '';
      }
    }
  }, []);

  // Clear temporary drag translate3d transforms right after React commits updated left/top
  // coordinates so dragged cards/stickers/frames never flicker back for a frame on drop.
  useLayoutEffect(() => {
    if (pendingDragClearRef.current) {
      flushPendingDragTransforms();
    }
  }, [cards, textStickers, groupFrames, flushPendingDragTransforms]);

  useEffect(() => {
    return () => {
      activeDirectDragCleanupRef.current?.();
      flushPendingDragTransforms();
    };
  }, [flushPendingDragTransforms]);

  const startDirectDrag = useCallback(
    (params: {
      kind: 'single-card' | 'single-sticker' | 'group-selection' | 'group-frame';
      frameId?: string;
      startClientX: number;
      startClientY: number;
      cardSnaps: Array<{ id: string; x: number; y: number }>;
      stickerSnaps: Array<{ id: string; x: number; y: number }>;
    }): boolean => {
      const worldEl = worldLayerRef.current;
      const viewportEl = viewportRef.current;
      if (!worldEl || !viewportEl) return false;

      // Safety: abort any stale drag before starting a new one.
      activeDirectDragCleanupRef.current?.();
      flushPendingDragTransforms();

      // Cache DOM elements once at pointerdown via data-node-id (with legacy attr fallbacks).
      const cardElMap = new Map<string, HTMLElement>();
      if (params.cardSnaps.length > 0) {
        worldEl.querySelectorAll<HTMLElement>('[data-node-id][data-card-id], [data-card-id]').forEach((el) => {
          const id = el.getAttribute('data-node-id') || el.getAttribute('data-card-id');
          if (id) cardElMap.set(id, el);
        });
      }
      const stickerElMap = new Map<string, HTMLElement>();
      if (params.stickerSnaps.length > 0) {
        worldEl.querySelectorAll<HTMLElement>('[data-node-id][data-sticker-id], [data-sticker-id]').forEach((el) => {
          const id = el.getAttribute('data-node-id') || el.getAttribute('data-sticker-id');
          if (id) stickerElMap.set(id, el);
        });
      }
      let frameEl: HTMLElement | null = null;
      let frameSnap: { x: number; y: number } | null = null;
      if (params.frameId) {
        const frameObj = groupFramesRef.current.find((f) => f.id === params.frameId);
        if (frameObj) frameSnap = { x: frameObj.x, y: frameObj.y };
        worldEl
          .querySelectorAll<HTMLElement>('[data-node-id][data-group-frame-id], [data-group-frame-id]')
          .forEach((el) => {
            const id = el.getAttribute('data-node-id') || el.getAttribute('data-group-frame-id');
            if (id === params.frameId) {
              frameEl = el;
            }
          });
      }

      const draggedCards: Array<{ id: string; x: number; y: number; el: HTMLElement }> = [];
      const movedCardIds = new Set<string>();
      for (const snap of params.cardSnaps) {
        const el = cardElMap.get(snap.id);
        if (el) {
          el.style.willChange = 'transform';
          el.style.backfaceVisibility = 'hidden';
          draggedCards.push({ ...snap, el });
          movedCardIds.add(snap.id);
        }
      }

      const draggedStickers: Array<{ id: string; x: number; y: number; el: HTMLElement }> = [];
      for (const snap of params.stickerSnaps) {
        const el = stickerElMap.get(snap.id);
        if (el) {
          el.style.willChange = 'transform';
          el.style.backfaceVisibility = 'hidden';
          draggedStickers.push({ ...snap, el });
        }
      }

      if (frameEl) {
        (frameEl as HTMLElement).style.willChange = 'transform';
        (frameEl as HTMLElement).style.backfaceVisibility = 'hidden';
      }

      if (draggedCards.length === 0 && draggedStickers.length === 0 && !frameEl) {
        return false;
      }

      // Pre-collect only the SVG edges touching moved cards for zero-React-render wire updates.
      const connGroupMap = new Map<string, SVGGElement>();
      if (movedCardIds.size > 0) {
        worldEl.querySelectorAll<SVGGElement>('[data-conn-id]').forEach((g) => {
          const id = g.getAttribute('data-conn-id');
          if (id) connGroupMap.set(id, g);
        });
      }

      const activeMenuId = activeConnMenuIdRef.current;
      const activeConnMenuEl = activeMenuId
        ? worldEl.querySelector<HTMLElement>('[data-conn-menu="true"]')
        : null;
      let activeMenuBaseMidX = 0;
      let activeMenuBaseMidY = 0;

      const edges: Array<{
        fromMoved: boolean;
        toMoved: boolean;
        p1: { x: number; y: number };
        p2: { x: number; y: number };
        fromSide: PortSide;
        toSide: PortSide;
        paths: SVGPathElement[];
        labelGroup: SVGGElement | null;
        isActiveMenu: boolean;
      }> = [];

      if (movedCardIds.size > 0) {
        for (const item of renderedConnectionsRef.current) {
          const fromMoved = movedCardIds.has(item.conn.fromCardId);
          const toMoved = movedCardIds.has(item.conn.toCardId);
          if (!fromMoved && !toMoved) continue;
          const group = connGroupMap.get(item.conn.id);
          if (!group) continue;
          const paths = Array.from(group.querySelectorAll<SVGPathElement>('[data-conn-path="true"]'));
          const labelGroup = group.querySelector<SVGGElement>('[data-conn-label="true"]');
          const isActiveMenu = Boolean(activeConnMenuEl && item.conn.id === activeMenuId);
          if (isActiveMenu) {
            activeMenuBaseMidX = item.bezier.midX;
            activeMenuBaseMidY = item.bezier.midY;
          }
          edges.push({
            fromMoved,
            toMoved,
            p1: item.bezier.pts.p0,
            p2: item.bezier.pts.p3,
            fromSide: item.conn.fromSide,
            toSide: item.conn.toSide,
            paths,
            labelGroup,
            isActiveMenu,
          });
        }
      }

      // Isolate heavy <iframe>, <video>, and <audio> elements while dragging.
      viewportEl.classList.add('is-dragging-node');

      let lastDx = 0;
      let lastDy = 0;
      let hasMoved = false;
      let ended = false;

      const detachListeners = () => {
        window.removeEventListener('pointermove', handleMove);
        window.removeEventListener('mousemove', handleMove);
        window.removeEventListener('pointerup', handleUp);
        window.removeEventListener('mouseup', handleUp);
        window.removeEventListener('pointercancel', handleUp);
        window.removeEventListener('blur', handleUp);
      };

      const collectElsToClear = (restoreToOrigin: boolean) => {
        const list: Array<{ el: HTMLElement; resetWillChange: boolean; resetTransform?: string }> = [];
        if (frameEl) {
          list.push({
            el: frameEl,
            resetWillChange: true,
            resetTransform: restoreToOrigin && frameSnap ? `translate3d(${frameSnap.x}px, ${frameSnap.y}px, 0)` : undefined,
          });
        }
        for (const c of draggedCards) {
          list.push({
            el: c.el,
            resetWillChange: true,
            resetTransform: restoreToOrigin ? `translate3d(${c.x}px, ${c.y}px, 0)` : undefined,
          });
        }
        for (const s of draggedStickers) {
          list.push({
            el: s.el,
            resetWillChange: true,
            resetTransform: restoreToOrigin ? `translate3d(${s.x}px, ${s.y}px, 0)` : undefined,
          });
        }
        if (activeConnMenuEl) {
          list.push({ el: activeConnMenuEl, resetWillChange: false, resetTransform: 'translateX(-50%)' });
        }
        return list;
      };

      const abortWithoutCommit = () => {
        if (ended) return;
        ended = true;
        detachListeners();
        viewportEl.classList.remove('is-dragging-node');
        if (activeDirectDragCleanupRef.current === abortWithoutCommit) {
          activeDirectDragCleanupRef.current = null;
        }
        syncInteractionState();
        for (const item of collectElsToClear(true)) {
          if (item.resetTransform !== undefined) item.el.style.transform = item.resetTransform;
          if (item.resetWillChange) {
            item.el.style.willChange = 'auto';
            item.el.style.backfaceVisibility = '';
          }
        }
      };

      const handleMove = (e: PointerEvent | MouseEvent) => {
        if (ended) return;
        if (e.buttons === 0) {
          handleUp();
          return;
        }
        const zoom = liveCameraRef.current.zoom || 1;
        const dx = Math.round((e.clientX - params.startClientX) / zoom);
        const dy = Math.round((e.clientY - params.startClientY) / zoom);
        if (hasMoved && dx === lastDx && dy === lastDy) return;
        if (!hasMoved && dx === 0 && dy === 0) return;

        hasMoved = true;
        lastDx = dx;
        lastDy = dy;

        if (frameEl && frameSnap) {
          frameEl.style.transform = `translate3d(${frameSnap.x + dx}px, ${frameSnap.y + dy}px, 0)`;
        }
        for (const c of draggedCards) {
          c.el.style.transform = `translate3d(${c.x + dx}px, ${c.y + dy}px, 0)`;
        }
        for (const s of draggedStickers) {
          s.el.style.transform = `translate3d(${s.x + dx}px, ${s.y + dy}px, 0)`;
        }

        for (const edge of edges) {
          const p1 = edge.fromMoved ? { x: edge.p1.x + dx, y: edge.p1.y + dy } : edge.p1;
          const p2 = edge.toMoved ? { x: edge.p2.x + dx, y: edge.p2.y + dy } : edge.p2;
          const bezier = getBezierPath(p1, edge.fromSide, p2, edge.toSide);
          for (const pathEl of edge.paths) {
            pathEl.setAttribute('d', bezier.path);
          }
          if (edge.labelGroup) {
            edge.labelGroup.setAttribute('transform', `translate(${bezier.midX}, ${bezier.midY})`);
          }
          if (edge.isActiveMenu && activeConnMenuEl) {
            const mdx = bezier.midX - activeMenuBaseMidX;
            const mdy = bezier.midY - activeMenuBaseMidY;
            activeConnMenuEl.style.transform = `translate3d(calc(-50% + ${mdx}px), ${mdy}px, 0)`;
          }
        }
      };

      const handleUp = () => {
        if (ended) return;
        ended = true;
        detachListeners();
        viewportEl.classList.remove('is-dragging-node');
        if (activeDirectDragCleanupRef.current === abortWithoutCommit) {
          activeDirectDragCleanupRef.current = null;
        }
        syncInteractionState();

        if (!hasMoved || (lastDx === 0 && lastDy === 0)) {
          for (const item of collectElsToClear(true)) {
            if (item.resetTransform !== undefined) item.el.style.transform = item.resetTransform;
            if (item.resetWillChange) {
              item.el.style.willChange = 'auto';
              item.el.style.backfaceVisibility = '';
            }
          }
          return;
        }

        // Resting inline style uses the exact same translate3d(x, y, 0), so keep it untouched on drop
        // and only clear temporary will-change flags & restore activeConnMenu transform after React commits.
        const toClear = collectElsToClear(false);
        const rafId = window.requestAnimationFrame(() => {
          flushPendingDragTransforms();
        });
        pendingDragClearRef.current = { elements: toClear, rafId };

        // Commit coordinates strictly ONCE on pointerup.
        if (params.kind === 'single-card' && draggedCards.length === 1) {
          const c = draggedCards[0];
          onMoveCard(c.id, c.x + lastDx, c.y + lastDy);
        } else if (params.kind === 'single-sticker' && draggedStickers.length === 1) {
          const s = draggedStickers[0];
          onUpdateTextSticker(s.id, { x: s.x + lastDx, y: s.y + lastDy });
        } else if (params.kind === 'group-frame' && params.frameId) {
          onMoveGroupFrame(params.frameId, lastDx, lastDy);
        } else if (params.kind === 'group-selection') {
          const cardPositions: Record<string, { x: number; y: number }> = {};
          for (const c of draggedCards) {
            cardPositions[c.id] = { x: c.x + lastDx, y: c.y + lastDy };
          }
          const stickerPositions: Record<string, { x: number; y: number }> = {};
          for (const s of draggedStickers) {
            stickerPositions[s.id] = { x: s.x + lastDx, y: s.y + lastDy };
          }
          if (onMoveBatch) {
            onMoveBatch(cardPositions, stickerPositions);
          } else {
            Object.entries(cardPositions).forEach(([cid, pos]) => onMoveCard(cid, pos.x, pos.y));
            Object.entries(stickerPositions).forEach(([sid, pos]) =>
              onUpdateTextSticker(sid, { x: pos.x, y: pos.y })
            );
          }
        }
      };

      activeDirectDragCleanupRef.current = abortWithoutCommit;
      syncInteractionState();
      window.addEventListener('pointermove', handleMove);
      window.addEventListener('mousemove', handleMove);
      window.addEventListener('pointerup', handleUp);
      window.addEventListener('mouseup', handleUp);
      window.addEventListener('pointercancel', handleUp);
      window.addEventListener('blur', handleUp);
      return true;
    },
    [
      flushPendingDragTransforms,
      onMoveBatch,
      onMoveCard,
      onMoveGroupFrame,
      onUpdateTextSticker,
      syncInteractionState,
    ]
  );

  const handleStartNodeDrag = useCallback(
    (kind: 'card' | 'sticker', id: string, clientX: number, clientY: number): boolean => {
      const selCards = selectedCardIdsRef.current;
      const selStickers = selectedStickerIdsRef.current;
      const inSelection = kind === 'card' ? selCards.has(id) : selStickers.has(id);
      const totalSelected = selCards.size + selStickers.size;

      if (inSelection && totalSelected >= 2) {
        const cardSnaps = cardsRef.current
          .filter((c) => selCards.has(c.id))
          .map((c) => ({ id: c.id, x: c.x, y: c.y }));
        const stickerSnaps = stickersRef.current
          .filter((s) => selStickers.has(s.id))
          .map((s) => ({ id: s.id, x: s.x, y: s.y }));
        return startDirectDrag({
          kind: 'group-selection',
          startClientX: clientX,
          startClientY: clientY,
          cardSnaps,
          stickerSnaps,
        });
      }

      if (!inSelection && totalSelected > 0) {
        setSelectedCardIds(new Set());
        setSelectedStickerIds(new Set());
      }

      if (kind === 'card') {
        const targetCard = cardsRef.current.find((c) => c.id === id);
        if (!targetCard) return false;
        return startDirectDrag({
          kind: 'single-card',
          startClientX: clientX,
          startClientY: clientY,
          cardSnaps: [{ id: targetCard.id, x: targetCard.x, y: targetCard.y }],
          stickerSnaps: [],
        });
      }

      const targetSticker = stickersRef.current.find((s) => s.id === id);
      if (!targetSticker) return false;
      return startDirectDrag({
        kind: 'single-sticker',
        startClientX: clientX,
        startClientY: clientY,
        cardSnaps: [],
        stickerSnaps: [{ id: targetSticker.id, x: targetSticker.x, y: targetSticker.y }],
      });
    },
    [startDirectDrag]
  );

  const handleStartGroupFrameDrag = useCallback(
    (frameId: string, clientX: number, clientY: number): boolean => {
      const cardSnaps = cardsRef.current
        .filter((c) => c.groupId === frameId)
        .map((c) => ({ id: c.id, x: c.x, y: c.y }));
      const stickerSnaps = stickersRef.current
        .filter((s) => s.groupId === frameId)
        .map((s) => ({ id: s.id, x: s.x, y: s.y }));
      return startDirectDrag({
        kind: 'group-frame',
        frameId,
        startClientX: clientX,
        startClientY: clientY,
        cardSnaps,
        stickerSnaps,
      });
    },
    [startDirectDrag]
  );

  const animateCameraTo = useCallback(
    (target: CanvasCamera) => {
      if (animRafRef.current) {
        cancelAnimationFrame(animRafRef.current);
      }
      const start = { ...cameraRef.current };
      const startTime = performance.now();
      const durationMs = 120;

      const step = (now: number) => {
        const rawT = Math.min(1, (now - startTime) / durationMs);
        const eased = 1 - Math.pow(1 - rawT, 3);
        onCameraChange({
          x: start.x + (target.x - start.x) * eased,
          y: start.y + (target.y - start.y) * eased,
          zoom: start.zoom + (target.zoom - start.zoom) * eased,
        });
        if (rawT < 1) {
          animRafRef.current = requestAnimationFrame(step);
        } else {
          animRafRef.current = null;
        }
      };

      animRafRef.current = requestAnimationFrame(step);
    },
    [onCameraChange]
  );

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const update = () => {
      const r = el.getBoundingClientRect();
      setViewportSize({ width: r.width, height: r.height });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    return () => {
      if (animRafRef.current) cancelAnimationFrame(animRafRef.current);
    };
  }, []);

  useEffect(() => {
    const isEditableFocused = (target: EventTarget | null) => {
      const el = (target ?? document.activeElement) as HTMLElement | null;
      const tag = (el?.tagName ?? '').toLowerCase();
      return tag === 'textarea' || tag === 'input' || tag === 'select' || Boolean(el?.isContentEditable);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (fullscreenOpenRef.current) return;
      if (isEditableFocused(e.target)) return;

      const mod = e.ctrlKey || e.metaKey;
      if (mod && !e.altKey) {
        if (e.code === 'KeyA' || e.key.toLowerCase() === 'a') {
          e.preventDefault();
          const allCards = new Set(cardsRef.current.map((c) => c.id));
          const allStickers = new Set(stickersRef.current.map((s) => s.id));
          setSelectedCardIds(allCards);
          setSelectedStickerIds(allStickers);
          setSelectedConnIds(new Set());
          setActiveConnMenuId(null);
          return;
        }
        if (e.code === 'KeyC' || e.key.toLowerCase() === 'c') {
          const selCards = Array.from(selectedCardIdsRef.current);
          const selStickers = Array.from(selectedStickerIdsRef.current);
          if (selCards.length > 0 || selStickers.length > 0) {
            e.preventDefault();
            onCopySelection?.(selCards, selStickers);
          }
          return;
        }
        if (e.code === 'KeyV' || e.key.toLowerCase() === 'v') {
          if (onPasteClipboard) {
            e.preventDefault();
            const pasted = onPasteClipboard();
            if (pasted && (pasted.cardIds.length > 0 || pasted.stickerIds.length > 0)) {
              setSelectedCardIds(new Set(pasted.cardIds));
              setSelectedStickerIds(new Set(pasted.stickerIds));
              setSelectedConnIds(new Set());
              setActiveConnMenuId(null);
            }
          }
          return;
        }
        if ((e.code === 'KeyZ' || e.key.toLowerCase() === 'z') && e.shiftKey) {
          if (onRedo) {
            e.preventDefault();
            onRedo();
          }
          return;
        }
        if ((e.code === 'KeyY' || e.key.toLowerCase() === 'y') && !e.shiftKey) {
          if (onRedo) {
            e.preventDefault();
            onRedo();
          }
          return;
        }
        if ((e.code === 'KeyZ' || e.key.toLowerCase() === 'z') && !e.shiftKey) {
          if (onUndo) {
            e.preventDefault();
            onUndo();
          }
          return;
        }
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        const selConns = selectedConnIdsRef.current;
        if (selConns.size > 0) {
          e.preventDefault();
          const ids = Array.from(selConns);
          if (ids.length === 1) {
            if (onDeleteConnections) onDeleteConnections(ids);
            else onDeleteConnection(ids[0]);
            setSelectedConnIds(new Set());
            setActiveConnMenuId(null);
          } else if (onRequestBulkBreakConnections) {
            onRequestBulkBreakConnections(ids);
          } else if (onDeleteConnections) {
            onDeleteConnections(ids);
            setSelectedConnIds(new Set());
            setActiveConnMenuId(null);
          }
          return;
        }

        const selCards = selectedCardIdsRef.current;
        const selStickers = selectedStickerIdsRef.current;
        const total = selCards.size + selStickers.size;
        if (total === 0) return;

        e.preventDefault();
        const pickedCards = cardsRef.current.filter((c) => selCards.has(c.id));
        const pickedStickers = stickersRef.current.filter((s) => selStickers.has(s.id));
        if (pickedCards.length === 1 && pickedStickers.length === 0) {
          onRequestDeleteCard(pickedCards[0]);
        } else if (onRequestBulkDelete && (pickedCards.length + pickedStickers.length > 0)) {
          onRequestBulkDelete(pickedCards, pickedStickers);
        }
        return;
      }

      if (e.code !== 'Space') return;
      e.preventDefault();
      if (!spaceDownRef.current) {
        spaceDownRef.current = true;
        spaceDidPanRef.current = false;
      }
      setSpacePressed(true);
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      const wasDown = spaceDownRef.current;
      const didPan = spaceDidPanRef.current;
      spaceDownRef.current = false;
      spaceDidPanRef.current = false;
      setSpacePressed(false);
      // Quick Space tap (no pan drag) toggles Play/Pause on the selected video card.
      if (wasDown && !didPan && !fullscreenOpenRef.current && selectedIdRef.current && !isEditableFocused(e.target)) {
        setPlayToggleSignal((n) => n + 1);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [
    onCopySelection,
    onDeleteConnection,
    onDeleteConnections,
    onPasteClipboard,
    onRequestBulkBreakConnections,
    onRequestBulkDelete,
    onRequestDeleteCard,
    onRedo,
    onUndo,
  ]);

  useEffect(() => {
    setSelectedCardIds(new Set());
    setSelectedStickerIds(new Set());
    setSelectedConnIds(new Set());
    setActiveConnMenuId(null);
    setContextMenu(null);
  }, [activeCanvasId]);

  // Smooth enter/exit animation state for RMB context menu
  useEffect(() => {
    if (contextMenu) {
      setRenderedContextMenu(contextMenu);
      const raf = requestAnimationFrame(() => setCtxMenuVisible(true));
      return () => cancelAnimationFrame(raf);
    }
    setCtxMenuVisible(false);
    const timer = window.setTimeout(() => setRenderedContextMenu(null), 180);
    return () => window.clearTimeout(timer);
  }, [contextMenu]);

  const setWorldLayerActive = useCallback((active: boolean) => {
    const el = worldLayerRef.current;
    if (!el) return;
    if (active) {
      el.style.willChange = 'transform';
      el.style.backfaceVisibility = 'hidden';
    } else {
      el.style.willChange = 'auto';
      el.style.backfaceVisibility = 'visible';
    }
  }, []);

  const applyCameraDom = useCallback(
    (nextCam: CanvasCamera) => {
      liveCameraRef.current = nextCam;
      if (worldLayerRef.current) {
        if (worldLayerRef.current.style.willChange !== 'transform') {
          worldLayerRef.current.style.willChange = 'transform';
          worldLayerRef.current.style.backfaceVisibility = 'hidden';
        }
        worldLayerRef.current.style.transform = `translate3d(${nextCam.x}px, ${nextCam.y}px, 0) scale(${nextCam.zoom})`;
      }
      if (viewportRef.current) {
        const nextDotStep = Math.max(18, Math.round(28 * nextCam.zoom));
        viewportRef.current.style.backgroundSize = `${nextDotStep}px ${nextDotStep}px`;
        viewportRef.current.style.backgroundPosition = `${nextCam.x}px ${nextCam.y}px`;
      }
    },
    []
  );

  const commitLiveCamera = useCallback(() => {
    if (wheelCommitTimerRef.current !== null) {
      window.clearTimeout(wheelCommitTimerRef.current);
      wheelCommitTimerRef.current = null;
    }
    isWheelZoomingRef.current = false;
    setWorldLayerActive(false);
    syncInteractionState();
    onCameraChange(liveCameraRef.current);
  }, [onCameraChange, setWorldLayerActive, syncInteractionState]);

  useEffect(() => {
    if (!isPanningRef.current && !isWheelZoomingRef.current) {
      liveCameraRef.current = camera;
    }
  }, [camera.x, camera.y, camera.zoom]);

  useEffect(() => {
    return () => {
      if (wheelCommitTimerRef.current !== null) {
        window.clearTimeout(wheelCommitTimerRef.current);
      }
    };
  }, []);

  // Global fail-safe reset so RMB/MMB panning never sticks under fast flicks or focus loss
  useEffect(() => {
    const forceReleasePan = () => {
      if (isPanningRef.current || panStartRef.current || rmbPendingRef.current) {
        const wasPanning = isPanningRef.current;
        isPanningRef.current = false;
        panStartRef.current = null;
        setIsPanning(false);
        setWorldLayerActive(false);
        syncInteractionState();
        if (wasPanning) {
          onCameraChange(liveCameraRef.current);
        }
      }
    };
    window.addEventListener('mouseup', forceReleasePan);
    window.addEventListener('pointerup', forceReleasePan);
    window.addEventListener('pointercancel', forceReleasePan);
    window.addEventListener('blur', forceReleasePan);
    return () => {
      window.removeEventListener('mouseup', forceReleasePan);
      window.removeEventListener('pointerup', forceReleasePan);
      window.removeEventListener('pointercancel', forceReleasePan);
      window.removeEventListener('blur', forceReleasePan);
    };
  }, [onCameraChange, setWorldLayerActive, syncInteractionState]);

  useEffect(() => {
    if (!isPanning) return;
    setWorldLayerActive(true);
    syncInteractionState();
    const handleUp = () => {
      isPanningRef.current = false;
      panStartRef.current = null;
      setIsPanning(false);
      setWorldLayerActive(false);
      syncInteractionState();
      onCameraChange(liveCameraRef.current);
    };
    const handleMove = (e: PointerEvent | MouseEvent) => {
      if (isPanning && e.buttons === 0) {
        handleUp();
        return;
      }
      if (!panStartRef.current) return;
      const dx = e.clientX - panStartRef.current.clientX;
      const dy = e.clientY - panStartRef.current.clientY;
      const nextCam = clampCamera({
        ...liveCameraRef.current,
        x: Math.round(panStartRef.current.camX + dx),
        y: Math.round(panStartRef.current.camY + dy),
      });
      // Direct GPU transform update — zero React setState / re-renders per frame
      applyCameraDom(nextCam);
    };
    const preventContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('mouseup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    window.addEventListener('blur', handleUp);
    window.addEventListener('contextmenu', preventContextMenu, true);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('mouseup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      window.removeEventListener('blur', handleUp);
      window.removeEventListener('contextmenu', preventContextMenu, true);
    };
  }, [applyCameraDom, clampCamera, isPanning, onCameraChange, setWorldLayerActive, syncInteractionState]);

  useEffect(() => {
    if (!draftWire) {
      draftWireCursorScreenRef.current = null;
      return;
    }
    const isActive = true;
    let rafId = 0;

    const handleUp = () => {
      draftWireCursorScreenRef.current = null;
      setDraftWire(null);
    };
    const handleMove = (e: PointerEvent) => {
      if (e.buttons === 0) {
        handleUp();
        return;
      }
      draftWireCursorScreenRef.current = { clientX: e.clientX, clientY: e.clientY };
      if (!viewportRef.current) return;
      const rect = viewportRef.current.getBoundingClientRect();
      const worldX = (e.clientX - rect.left - cameraRef.current.x) / cameraRef.current.zoom;
      const worldY = (e.clientY - rect.top - cameraRef.current.y) / cameraRef.current.zoom;
      setDraftWire((prev) =>
        prev ? { ...prev, cursorWorldX: worldX, cursorWorldY: worldY } : null
      );
    };

    const EDGE_PX = 50;
    const MIN_SPEED = 4;
    const MAX_SPEED = 10;
    const tickEdgePan = () => {
      if (!isActive) return;
      const cur = draftWireCursorScreenRef.current;
      const vp = viewportRef.current;
      if (cur && vp) {
        const rect = vp.getBoundingClientRect();
        const distLeft = cur.clientX - rect.left;
        const distRight = rect.right - cur.clientX;
        const distTop = cur.clientY - rect.top;
        const distBottom = rect.bottom - cur.clientY;
        let panDx = 0;
        let panDy = 0;
        if (distLeft >= 0 && distLeft < EDGE_PX) {
          const factor = (EDGE_PX - distLeft) / EDGE_PX;
          panDx += MIN_SPEED + (MAX_SPEED - MIN_SPEED) * factor;
        } else if (distRight >= 0 && distRight < EDGE_PX) {
          const factor = (EDGE_PX - distRight) / EDGE_PX;
          panDx -= MIN_SPEED + (MAX_SPEED - MIN_SPEED) * factor;
        }
        if (distTop >= 0 && distTop < EDGE_PX) {
          const factor = (EDGE_PX - distTop) / EDGE_PX;
          panDy += MIN_SPEED + (MAX_SPEED - MIN_SPEED) * factor;
        } else if (distBottom >= 0 && distBottom < EDGE_PX) {
          const factor = (EDGE_PX - distBottom) / EDGE_PX;
          panDy -= MIN_SPEED + (MAX_SPEED - MIN_SPEED) * factor;
        }
        if (panDx !== 0 || panDy !== 0) {
          const nextCam = clampCamera({
            ...cameraRef.current,
            x: Math.round(cameraRef.current.x + panDx),
            y: Math.round(cameraRef.current.y + panDy),
          });
          if (nextCam.x !== cameraRef.current.x || nextCam.y !== cameraRef.current.y) {
            cameraRef.current = nextCam;
            onCameraChange(nextCam);
            const worldX = (cur.clientX - rect.left - nextCam.x) / nextCam.zoom;
            const worldY = (cur.clientY - rect.top - nextCam.y) / nextCam.zoom;
            setDraftWire((prev) =>
              prev ? { ...prev, cursorWorldX: worldX, cursorWorldY: worldY } : null
            );
          }
        }
      }
      rafId = window.requestAnimationFrame(tickEdgePan);
    };
    rafId = window.requestAnimationFrame(tickEdgePan);

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('mouseup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    window.addEventListener('blur', handleUp);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('mouseup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      window.removeEventListener('blur', handleUp);
    };
  }, [Boolean(draftWire), clampCamera, onCameraChange]);

  useEffect(() => {
    if (!marquee) return;
    const handleMove = (e: PointerEvent) => {
      if (!viewportRef.current) return;
      const rect = viewportRef.current.getBoundingClientRect();
      const currScreenX = e.clientX - rect.left;
      const currScreenY = e.clientY - rect.top;
      const currWorldX = (currScreenX - cameraRef.current.x) / cameraRef.current.zoom;
      const currWorldY = (currScreenY - cameraRef.current.y) / cameraRef.current.zoom;

      const minX = Math.min(marquee.startWorldX, currWorldX);
      const maxX = Math.max(marquee.startWorldX, currWorldX);
      const minY = Math.min(marquee.startWorldY, currWorldY);
      const maxY = Math.max(marquee.startWorldY, currWorldY);

      setMarquee((prev) => (prev ? { ...prev, currScreenX, currScreenY } : null));

      const movedDist = Math.hypot(
        currScreenX - marquee.startScreenX,
        currScreenY - marquee.startScreenY
      );
      if (movedDist < 4) return;

      const hitCardIds: string[] = [];
      for (const c of cardsRef.current) {
        const box = getCardPreviewBox(c.format, c.cardType, c.splitterConfig?.chunks);
        const h =
          box.height +
          (c.cardType === 'audio' || c.cardType === 'filter' || c.cardType === 'prompt' || c.cardType === 'splitter'
            ? 42
            : c.cardType === 'file'
              ? 86
              : 114);
        if (c.x <= maxX && c.x + box.width >= minX && c.y <= maxY && c.y + h >= minY) {
          hitCardIds.push(c.id);
        }
      }

      const hitStickerIds: string[] = [];
      for (const s of stickersRef.current) {
        const sw = s.width ?? Math.min(480, Math.max(120, s.text.length * 11));
        const sh = s.size === 'xl' ? 48 : s.size === 'lg' ? 36 : 26;
        if (s.x <= maxX && s.x + sw >= minX && s.y <= maxY && s.y + sh >= minY) {
          hitStickerIds.push(s.id);
        }
      }

      // Mutually exclusive selection:
      // - If at least one node/sticker is inside the marquee -> select ONLY nodes/stickers & clear wires.
      // - If ZERO nodes/stickers are inside the marquee -> check wires intersecting the marquee.
      if (hitCardIds.length > 0 || hitStickerIds.length > 0) {
        const nextCards = new Set<string>(marquee.additive ? marquee.baseCardIds : []);
        for (const id of hitCardIds) {
          if (marquee.additive && marquee.baseCardIds.has(id)) nextCards.delete(id);
          else nextCards.add(id);
        }
        const nextStickers = new Set<string>(marquee.additive ? marquee.baseStickerIds : []);
        for (const id of hitStickerIds) {
          if (marquee.additive && marquee.baseStickerIds.has(id)) nextStickers.delete(id);
          else nextStickers.add(id);
        }
        setSelectedCardIds(nextCards);
        setSelectedStickerIds(nextStickers);
        setSelectedConnIds(new Set());
        setActiveConnMenuId(null);
      } else {
        const hitConnIds: string[] = [];
        for (const item of renderedConnectionsRef.current) {
          if (doesBezierIntersectRect(item.bezier.pts, minX, minY, maxX, maxY)) {
            hitConnIds.push(item.conn.id);
          }
        }
        if (hitConnIds.length > 0) {
          const nextConns = new Set<string>(marquee.additive ? marquee.baseConnIds : []);
          for (const id of hitConnIds) {
            if (marquee.additive && marquee.baseConnIds.has(id)) nextConns.delete(id);
            else nextConns.add(id);
          }
          setSelectedConnIds(nextConns);
          setActiveConnMenuId(null);
          setSelectedCardIds(new Set());
          setSelectedStickerIds(new Set());
        } else if (!marquee.additive) {
          setSelectedCardIds(new Set());
          setSelectedStickerIds(new Set());
          setSelectedConnIds(new Set());
          setActiveConnMenuId(null);
        } else {
          setSelectedCardIds(new Set(marquee.baseCardIds));
          setSelectedStickerIds(new Set(marquee.baseStickerIds));
          setSelectedConnIds(new Set(marquee.baseConnIds));
        }
      }
    };
    const handleUp = () => setMarquee(null);
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('mouseup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    window.addEventListener('blur', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('mouseup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      window.removeEventListener('blur', handleUp);
    };
  }, [marquee]);

  const startPan = (e: React.PointerEvent<HTMLDivElement>) => {
    setDraftWire(null);
    if (animRafRef.current) {
      cancelAnimationFrame(animRafRef.current);
      animRafRef.current = null;
    }
    e.preventDefault();
    isPanningRef.current = true;
    setIsPanning(true);
    panStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      camX: camera.x,
      camY: camera.y,
    };
  };

  const handlePointerDownCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    const targetEl = e.target as HTMLElement | null;
    const isEditableTarget = Boolean(
      targetEl?.closest('input, textarea, select, [contenteditable="true"]')
    );
    if (e.button === 2 && !isEditableTarget) {
      e.stopPropagation();
      const rect = viewportRef.current?.getBoundingClientRect();
      const hitCardEl = targetEl?.closest('[data-card-id]') as HTMLElement | null;
      const hitCardId = hitCardEl?.dataset.cardId ?? null;
      rmbPendingRef.current = {
        clientX: e.clientX,
        clientY: e.clientY,
        camX: cameraRef.current.x,
        camY: cameraRef.current.y,
        worldX: rect ? Math.round((e.clientX - rect.left - cameraRef.current.x) / cameraRef.current.zoom) : 0,
        worldY: rect ? Math.round((e.clientY - rect.top - cameraRef.current.y) / cameraRef.current.zoom) : 0,
        hitCardId,
        startedPan: false,
      };
      const cleanupRmb = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('mouseup', onUp);
        window.removeEventListener('pointercancel', cleanupOnly);
        window.removeEventListener('blur', cleanupOnly);
      };
      const cleanupOnly = () => {
        cleanupRmb();
        rmbPendingRef.current = null;
        if (isPanningRef.current) {
          isPanningRef.current = false;
          panStartRef.current = null;
          setIsPanning(false);
        }
      };
      const onMove = (ev: PointerEvent) => {
        if (ev.buttons === 0) {
          cleanupOnly();
          return;
        }
        const pending = rmbPendingRef.current;
        if (!pending) return;
        const dist = Math.hypot(ev.clientX - pending.clientX, ev.clientY - pending.clientY);
        if (!pending.startedPan && dist >= 5) {
          pending.startedPan = true;
          setContextMenu(null);
          setDraftWire(null);
          if (animRafRef.current) {
            cancelAnimationFrame(animRafRef.current);
            animRafRef.current = null;
          }
          isPanningRef.current = true;
          setIsPanning(true);
          panStartRef.current = {
            clientX: pending.clientX,
            clientY: pending.clientY,
            camX: pending.camX,
            camY: pending.camY,
          };
        }
      };
      const onUp = (ev: PointerEvent | MouseEvent) => {
        cleanupRmb();
        const pending = rmbPendingRef.current;
        rmbPendingRef.current = null;
        if (!pending || pending.startedPan) return;
        const vpRect = viewportRef.current?.getBoundingClientRect();
        if (!vpRect) return;
        setActiveConnMenuId(null);
        setContextMenu({
          screenX: Math.min(Math.max(8, ev.clientX - vpRect.left), Math.max(8, vpRect.width - 216)),
          screenY: Math.min(Math.max(8, ev.clientY - vpRect.top), Math.max(8, vpRect.height - 130)),
          worldX: pending.worldX,
          worldY: pending.worldY,
          hitCardId: pending.hitCardId,
        });
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('mouseup', onUp);
      window.addEventListener('pointercancel', cleanupOnly);
      window.addEventListener('blur', cleanupOnly);
      return;
    }
    if (e.button === 1 || (spacePressed && e.button === 0 && !isEditableTarget)) {
      if (e.button === 0) spaceDidPanRef.current = true;
      setContextMenu(null);
      e.stopPropagation();
      startPan(e);
    }
  };

  useEffect(() => {
    if (!contextMenu) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-canvas-ctx-menu]')) return;
      setContextMenu(null);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [contextMenu]);

  const handleBackgroundPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    setActiveConnMenuId(null);
    setContextMenu(null);
    if (e.button === 0 && e.target === e.currentTarget && viewportRef.current) {
      e.preventDefault();
      const rect = viewportRef.current.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const wx = (sx - camera.x) / camera.zoom;
      const wy = (sy - camera.y) / camera.zoom;
      const additive = e.ctrlKey || e.metaKey;
      if (!additive) {
        setSelectedCardIds(new Set());
        setSelectedStickerIds(new Set());
        setSelectedConnIds(new Set());
      }
      setMarquee({
        startScreenX: sx,
        startScreenY: sy,
        currScreenX: sx,
        currScreenY: sy,
        startWorldX: wx,
        startWorldY: wy,
        additive,
        baseCardIds: new Set(selectedCardIdsRef.current),
        baseStickerIds: new Set(selectedStickerIdsRef.current),
        baseConnIds: new Set(selectedConnIdsRef.current),
      });
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (isPanning || isPanningRef.current || panStartRef.current) return;
    setContextMenu(null);
    if (!viewportRef.current) return;
    if (animRafRef.current) {
      cancelAnimationFrame(animRafRef.current);
      animRafRef.current = null;
    }
    const rect = viewportRef.current.getBoundingClientRect();
    const cursorX = e.clientX - rect.left;
    const cursorY = e.clientY - rect.top;

    // 2.5x faster wheel zoom with smooth proportional curve (10% - 300%).
    const currCam = liveCameraRef.current;
    const clampedDelta = Math.max(-180, Math.min(180, e.deltaY));
    const zoomFactor = Math.exp(-clampedDelta * 0.0022);
    const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number((currCam.zoom * zoomFactor).toFixed(3))));
    if (nextZoom === currCam.zoom) return;

    const worldX = (cursorX - currCam.x) / currCam.zoom;
    const worldY = (cursorY - currCam.y) / currCam.zoom;

    const nextCam = clampCamera({
      zoom: nextZoom,
      x: Math.round(cursorX - worldX * nextZoom),
      y: Math.round(cursorY - worldY * nextZoom),
    });

    // Direct GPU transform update during wheel zooming; commit & re-rasterize crisp vectors after 120ms settle
    isWheelZoomingRef.current = true;
    syncInteractionState();
    applyCameraDom(nextCam);
    if (wheelCommitTimerRef.current !== null) {
      window.clearTimeout(wheelCommitTimerRef.current);
    }
    wheelCommitTimerRef.current = window.setTimeout(() => {
      commitLiveCamera();
    }, 120);
  };

  const zoomToTarget = (nextZoomRaw: number) => {
    if (!viewportRef.current) return;
    const rect = viewportRef.current.getBoundingClientRect();
    const safeLeft = Math.min(leftSafeInsetPx, Math.max(0, rect.width - 240));
    const safeRight = Math.min(rightSafeInsetPx, Math.max(0, rect.width - safeLeft - 200));
    const cx = safeLeft + Math.max(120, rect.width - safeLeft - safeRight) / 2;
    const cy = rect.height / 2;
    const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(nextZoomRaw.toFixed(2))));
    const worldX = (cx - camera.x) / camera.zoom;
    const worldY = (cy - camera.y) / camera.zoom;
    animateCameraTo(
      clampCamera({
        zoom: nextZoom,
        x: Math.round(cx - worldX * nextZoom),
        y: Math.round(cy - worldY * nextZoom),
      })
    );
  };

  const getViewportCenterWorld = (): { x: number; y: number } => {
    if (!viewportRef.current) return { x: 120, y: 120 };
    const rect = viewportRef.current.getBoundingClientRect();
    const safeLeft = Math.min(leftSafeInsetPx, Math.max(0, rect.width - 240));
    const safeRight = Math.min(rightSafeInsetPx, Math.max(0, rect.width - safeLeft - 200));
    const cx = safeLeft + Math.max(120, rect.width - safeLeft - safeRight) / 2;
    return {
      x: Math.round((cx - camera.x) / camera.zoom),
      y: Math.round((rect.height / 2 - camera.y) / camera.zoom),
    };
  };

  const centerAll = () => {
    if (!viewportRef.current) return;
    const rect = viewportRef.current.getBoundingClientRect();
    const safeLeft = Math.min(leftSafeInsetPx, Math.max(0, rect.width - 240));
    const safeRight = Math.min(rightSafeInsetPx, Math.max(0, rect.width - safeLeft - 200));
    const usableW = Math.max(200, rect.width - safeLeft - safeRight);

    if (cards.length === 0 && textStickers.length === 0 && groupFrames.length === 0) {
      animateCameraTo({ x: Math.round(safeLeft), y: 0, zoom: 1 });
      return;
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const c of cards) {
      const box = getCardPreviewBox(c.format, c.cardType, c.splitterConfig?.chunks);
      const totalH = box.height + 128;
      minX = Math.min(minX, c.x);
      minY = Math.min(minY, c.y);
      maxX = Math.max(maxX, c.x + box.width);
      maxY = Math.max(maxY, c.y + totalH);
    }

    for (const f of groupFrames) {
      minX = Math.min(minX, f.x);
      minY = Math.min(minY, f.y - 36);
      maxX = Math.max(maxX, f.x + f.width);
      maxY = Math.max(maxY, f.y + f.height);
    }

    for (const s of textStickers) {
      minX = Math.min(minX, s.x);
      minY = Math.min(minY, s.y);
      maxX = Math.max(maxX, s.x + 180);
      maxY = Math.max(maxY, s.y + 48);
    }

    const contentW = Math.max(200, maxX - minX);
    const contentH = Math.max(200, maxY - minY);
    const padding = 90;

    const fitZoom = Math.min(
      1.2,
      Math.max(
        MIN_ZOOM,
        Math.min((usableW - padding) / contentW, (rect.height - padding) / contentH)
      )
    );

    const centerX = minX + contentW / 2;
    const centerY = minY + contentH / 2;

    animateCameraTo(
      clampCamera({
        zoom: Number(fitZoom.toFixed(2)),
        x: Math.round(safeLeft + usableW / 2 - centerX * fitZoom),
        y: Math.round(rect.height / 2 - centerY * fitZoom),
      })
    );
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.dataTransfer.types.includes(NODE_PRESET_DRAG_MIME)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      return;
    }
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      if (!isDragOverFiles) setIsDragOverFiles(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node)) {
      setIsDragOverFiles(false);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOverFiles(false);
    if (!viewportRef.current) return;
    const rect = viewportRef.current.getBoundingClientRect();
    const worldX = Math.round((e.clientX - rect.left - camera.x) / camera.zoom);
    const worldY = Math.round((e.clientY - rect.top - camera.y) / camera.zoom);

    const preset = e.dataTransfer.getData(NODE_PRESET_DRAG_MIME);
    if (
      preset === 'prompt' ||
      preset === 'empty-video' ||
      preset === 'generator' ||
      preset === 'filter' ||
      preset === 'sequence' ||
      preset === 'style' ||
      preset === 'splitter' ||
      preset === 'ducking' ||
      preset === 'subtitles' ||
      preset === 'trim' ||
      preset === 'image-prep' ||
      preset === 'premiere-xml'
    ) {
      onDropNodePreset?.(preset, worldX, worldY);
      return;
    }

    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length === 0) return;
    onDropFilesOnCanvas(files, worldX, worldY);
  };

  const cardMap = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards]);

  const handleStartConnection = (
    cardId: string,
    side: PortSide,
    pinType: PinType,
    clientX: number,
    clientY: number,
    fromPinId?: string
  ) => {
    if (!viewportRef.current) return;
    const rect = viewportRef.current.getBoundingClientRect();
    clearConnectionSelection();

    let fromCardIds = [cardId];
    if (!fromPinId && selectedCardIds.has(cardId) && selectedCardIds.size > 1) {
      const selectedCards = Array.from(selectedCardIds)
        .map((id) => cardMap.get(id))
        .filter((c): c is CanvasCardType => Boolean(c));
      if (
        selectedCards.length > 1 &&
        selectedCards.every((c) => getCardSourcePinType(c) === pinType)
      ) {
        fromCardIds = selectedCards.map((c) => c.id);
      }
    }

    draftWireCursorScreenRef.current = { clientX, clientY };
    setDraftWire({
      fromCardId: cardId,
      fromCardIds,
      fromSide: side,
      pinType,
      fromPinId,
      cursorWorldX: (clientX - rect.left - camera.x) / camera.zoom,
      cursorWorldY: (clientY - rect.top - camera.y) / camera.zoom,
    });
  };

  const audioLabelMap = useMemo(() => buildAudioLabelMap(cards), [cards]);

  const handleCompleteConnection = (
    toCardId: string,
    toSide: PortSide,
    toPinType: PinType,
    toPinId?: string
  ) => {
    if (!draftWire) return;
    const toCard = cardMap.get(toCardId);
    if (!toCard) {
      setDraftWire(null);
      return;
    }

    const sourceIds =
      draftWire.fromCardIds.length > 0 ? draftWire.fromCardIds : [draftWire.fromCardId];
    for (const srcId of sourceIds) {
      const fromCard = cardMap.get(srcId);
      if (!fromCard) continue;
      if (
        isCompatiblePinConnection(
          fromCard,
          draftWire.fromSide,
          draftWire.pinType,
          toCard,
          toSide,
          toPinType,
          connections,
          cardMap
        )
      ) {
        const normalized = normalizeAssetConnectionDirection(
          fromCard,
          draftWire.fromSide,
          toCard,
          toSide,
          draftWire.pinType,
          draftWire.fromPinId,
          toPinId
        );
        const pinType = draftWire.pinType;
        const defaultColor = getPinDefaultColor(pinType);

        onAddConnection({
          ...normalized,
          color: defaultColor,
          label: '',
          pinType,
        });
      }
    }
    setDraftWire(null);
  };

  /**
   * ALL orange-pin connected audio tracks merged with saved timing/volume placements.
   */
  const linkedAudioByCardId = useMemo(() => {
    const map = new Map<
      string,
      {
        cardId: string;
        url: string;
        durationSec?: number;
        count: number;
        tracks: SyncedAudioTrackItem[];
      }
    >();
    for (const card of cards) {
      if (card.cardType !== 'video') continue;
      const inherited = getInheritedAssets(card.id, cards, connections);
      const allAudios = inherited.audios.filter((a) =>
        Boolean(a.audioUrl || a.diskPath || a.workspaceRelPath)
      );
      const primary = allAudios[0] ?? resolveLinkedAudioCard(card, cards, connections).card;
      const placementMap = new Map(inherited.audioTrackPlacements.map((p) => [p.id, p]));
      const duckMap = new Map<string, { voiceIds: string[]; level: number }>();
      for (const rule of inherited.duckingRules) {
        const cur = duckMap.get(rule.musicCardId);
        if (cur) {
          if (!cur.voiceIds.includes(rule.voiceCardId)) cur.voiceIds.push(rule.voiceCardId);
          cur.level = Math.min(cur.level, rule.level);
        } else {
          duckMap.set(rule.musicCardId, { voiceIds: [rule.voiceCardId], level: rule.level });
        }
      }
      const tracks: SyncedAudioTrackItem[] = allAudios
        .filter((a) => Boolean(a.audioUrl))
        .map((a) => {
          const p = placementMap.get(a.id);
          const d = duckMap.get(a.id);
          return {
            id: a.id,
            url: a.audioUrl!,
            startSec: p && Number.isFinite(p.startSec) && p.startSec >= 0 ? p.startSec : 0,
            volume:
              p && typeof p.volume === 'number' && Number.isFinite(p.volume)
                ? Math.max(0, Math.min(2, p.volume))
                : 1,
            durationSec: a.durationSec,
            ...(d ? { duckByTrackIds: d.voiceIds, duckLevel: d.level } : {}),
          };
        });

      if (primary?.audioUrl || tracks.length > 0 || allAudios.length > 0) {
        map.set(card.id, {
          cardId: primary?.id ?? allAudios[0].id,
          url: primary?.audioUrl ?? '',
          durationSec: primary?.durationSec,
          count: allAudios.length,
          tracks,
        });
      }
    }
    return map;
  }, [cards, connections]);

  const filterUpstreamByCardId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof getFilterUpstreamAssets>>();
    for (const card of cards) {
      if (card.cardType !== 'filter') continue;
      map.set(card.id, getFilterUpstreamAssets(card.id, cards, connections));
    }
    return map;
  }, [cards, connections]);

  /** Connected pin flags so pins attached to wires stay visibly anchored. */
  const connectedPinsByCard = useMemo(() => {
    const map = new Map<string, ConnectedPinFlags>();
    const ensure = (id: string) => {
      let entry = map.get(id);
      if (!entry) {
        entry = {
          leftExec: false,
          rightExec: false,
          leftAudio: false,
          rightAudio: false,
          leftImage: false,
          rightImage: false,
          leftData: false,
          rightData: false,
          pinIds: {},
        };
        map.set(id, entry);
      }
      return entry;
    };
    const mark = (entry: ConnectedPinFlags, pinType: PinType, side: PortSide, pinId?: string) => {
      if (pinId) {
        if (!entry.pinIds) entry.pinIds = {};
        entry.pinIds[pinId] = true;
      }
      if (pinType === 'audio') {
        if (side === 'left') entry.leftAudio = true;
        else entry.rightAudio = true;
      } else if (pinType === 'image') {
        if (side === 'left') entry.leftImage = true;
        else entry.rightImage = true;
      } else if (pinType === 'data') {
        if (side === 'left') entry.leftData = true;
        else entry.rightData = true;
      } else {
        if (side === 'left') entry.leftExec = true;
        else entry.rightExec = true;
      }
    };
    for (const conn of connections) {
      const pinType = resolveConnectionPinType(conn, cardMap);
      mark(ensure(conn.fromCardId), pinType, conn.fromSide, conn.fromPinId);
      mark(ensure(conn.toCardId), pinType, conn.toSide, conn.toPinId);
    }
    return map;
  }, [cardMap, connections]);

  /** Audio cards connected to at least one video/ducking/sequence card's orange pin. */
  const boundAudioIds = useMemo(() => {
    const set = new Set<string>();
    for (const conn of connections) {
      if (resolveConnectionPinType(conn, cardMap) === 'audio') {
        const f = cardMap.get(conn.fromCardId);
        const t = cardMap.get(conn.toCardId);
        if (f?.cardType === 'audio') set.add(f.id);
        if (t?.cardType === 'audio') set.add(t.id);
      }
    }
    return set;
  }, [cardMap, connections]);

  const renderedConnections = useMemo(() => {
    return connections
      .map((conn) => {
        const fromCard = cardMap.get(conn.fromCardId);
        const toCard = cardMap.get(conn.toCardId);
        if (!fromCard || !toCard) return null;
        const pinType = resolveConnectionPinType(conn, cardMap);
        const p1 = getCardPinPosition(fromCard, conn.fromSide, pinType, conn.fromPinId, connections);
        const p2 = getCardPinPosition(toCard, conn.toSide, pinType, conn.toPinId, connections);
        const bezier = getBezierPath(p1, conn.fromSide, p2, conn.toSide);
        const isSequenceExec =
          pinType === 'exec' &&
          (fromCard.cardType === 'sequence' || toCard.cardType === 'sequence');
        const isInheritanceExec = pinType === 'exec' && !isSequenceExec;
        const isDefaultWhite = !conn.color || conn.color === 'white';
        const defaultStroke =
          pinType === 'audio'
            ? '#F97316'
            : isInheritanceExec
              ? '#38BDF8'
              : '#F8FAFC';
        const stroke =
          isInheritanceExec && isDefaultWhite
            ? '#38BDF8'
            : isSequenceExec && isDefaultWhite
              ? '#F8FAFC'
              : CONNECTION_COLORS.find((c) => c.id === conn.color)?.stroke ?? defaultStroke;
        const markerColorId =
          isInheritanceExec && isDefaultWhite ? 'blue' : conn.color || 'white';
        return {
          conn,
          pinType,
          bezier,
          stroke,
          markerColorId,
          isDashed: isInheritanceExec,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [cardMap, connections]);

  const renderedConnectionsRef = useRef(renderedConnections);
  renderedConnectionsRef.current = renderedConnections;

  useEffect(() => {
    const validIds = new Set(connections.map((c) => c.id));
    setSelectedConnIds((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
    setActiveConnMenuId((prev) => (prev && !validIds.has(prev) ? null : prev));
  }, [connections]);

  const activeConnObj = useMemo(
    () => renderedConnections.find((item) => item.conn.id === activeConnMenuId) ?? null,
    [activeConnMenuId, renderedConnections]
  );

  const handleSelectWire = useCallback((connId: string, e: React.PointerEvent) => {
    e.stopPropagation();
    setSelectedCardIds(new Set());
    setSelectedStickerIds(new Set());
    const additive = e.ctrlKey || e.metaKey;
    if (additive) {
      const next = new Set(selectedConnIdsRef.current);
      if (next.has(connId)) {
        next.delete(connId);
      } else {
        next.add(connId);
      }
      setSelectedConnIds(next);
      if (next.has(connId)) {
        setActiveConnMenuId(connId);
      } else {
        const arr = Array.from(next);
        setActiveConnMenuId(arr.length > 0 ? arr[arr.length - 1] : null);
      }
      return;
    }

    if (selectedConnIdsRef.current.has(connId) && selectedConnIdsRef.current.size > 1) {
      setActiveConnMenuId(connId);
      return;
    }
    setSelectedConnIds(new Set([connId]));
    setActiveConnMenuId(connId);
  }, []);

  const draftBeziers = useMemo(() => {
    if (!draftWire) return [];
    const targetSide: PortSide = draftWire.fromSide === 'right' ? 'left' : 'right';
    const p2 = { x: draftWire.cursorWorldX, y: draftWire.cursorWorldY };
    const sourceIds =
      draftWire.fromCardIds.length > 0 ? draftWire.fromCardIds : [draftWire.fromCardId];
    return sourceIds
      .map((id) => {
        const fromCard = cardMap.get(id);
        if (!fromCard) return null;
        const p1 = getCardPinPosition(
          fromCard,
          draftWire.fromSide,
          draftWire.pinType,
          draftWire.fromPinId,
          connections
        );
        return {
          id,
          bezier: getBezierPath(p1, draftWire.fromSide, p2, targetSide),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [cardMap, connections, draftWire]);

  const dotStep = Math.max(10, 24 * camera.zoom);
  const dotAlpha = camera.zoom < 0.2 ? 0.03 : camera.zoom < 0.35 ? 0.055 : 0.085;

  // Viewport culling bounds in world coordinates (generous padding keeps panning seamless).
  const cullPad = 420 / Math.max(0.15, camera.zoom);
  const worldMinX = -camera.x / camera.zoom - cullPad;
  const worldMinY = -camera.y / camera.zoom - cullPad;
  const worldMaxX = (viewportSize.width - camera.x) / camera.zoom + cullPad;
  const worldMaxY = (viewportSize.height - camera.y) / camera.zoom + cullPad;

  return (
    <div
      ref={viewportRef}
      onPointerDownCapture={handlePointerDownCapture}
      onPointerDown={handleBackgroundPointerDown}
      onMouseMove={(e) => {
        if (isPanning && e.buttons === 0) {
          isPanningRef.current = false;
          panStartRef.current = null;
          setIsPanning(false);
          return;
        }
      }}
      onPointerMove={(e) => {
        if (isPanning && e.buttons === 0) {
          isPanningRef.current = false;
          panStartRef.current = null;
          setIsPanning(false);
          return;
        }
      }}
      onWheel={handleWheel}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onDragStart={(e) => e.preventDefault()}
      onContextMenu={(e) => {
        const tag = ((e.target as HTMLElement | null)?.tagName ?? '').toLowerCase();
        if (tag === 'input' || tag === 'textarea' || (e.target as HTMLElement | null)?.isContentEditable) {
          return;
        }
        e.preventDefault();
      }}
      onAuxClick={(e) => {
        if (e.button === 1) e.preventDefault();
      }}
      className={`relative h-full w-full overflow-hidden bg-[#08080A] select-none ${
        isPanning ? 'cursor-grabbing' : spacePressed ? 'cursor-grab' : 'cursor-default'
      }`}
      style={{
        backgroundImage: `radial-gradient(rgba(255, 255, 255, ${dotAlpha}) 1px, transparent 1px)`,
        backgroundSize: `${dotStep}px ${dotStep}px`,
        backgroundPosition: `${camera.x}px ${camera.y}px`,
      }}
    >
      {/* Infinite World Layer */}
      <div
        ref={worldLayerRef}
        className="pointer-events-none absolute left-0 top-0 origin-top-left"
        style={{
          transform: `translate3d(${camera.x}px, ${camera.y}px, 0) scale(${camera.zoom})`,
          transformOrigin: '0 0',
          willChange: 'auto',
          backfaceVisibility: 'visible',
        }}
      >
        {/* Group / Zone Frames (rendered behind arrows and cards) */}
        <div className="pointer-events-none relative z-0">
          {groupFrames.map((frame) => (
            <GroupFrameNode
              key={frame.id}
              frame={frame}
              zoom={camera.zoom}
              onStartDrag={handleStartGroupFrameDrag}
              onMoveDelta={onMoveGroupFrame}
              onUpdate={onUpdateGroupFrame}
              onDelete={onDeleteGroupFrame}
            />
          ))}
        </div>

        <svg
          className="pointer-events-none absolute left-0 top-0 z-[5] overflow-visible"
          width={1}
          height={1}
          shapeRendering="geometricPrecision"
          textRendering="geometricPrecision"
        >
          <defs>
            {CONNECTION_COLORS.map((col) => (
              <marker
                key={col.id}
                id={`arrow-${col.id}`}
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill={col.stroke} />
              </marker>
            ))}
          </defs>

          {renderedConnections.map(({ conn, pinType, bezier, stroke, markerColorId, isDashed }) => {
            const isSelected = selectedConnIds.has(conn.id);
            return (
              <g key={conn.id} data-conn-id={conn.id} className="pointer-events-auto cursor-pointer">
                <path
                  data-conn-path="true"
                  d={bezier.path}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={18}
                  onPointerDown={(e) => handleSelectWire(conn.id, e)}
                />
                {/* Blueprint wire glow (stronger when selected) */}
                <path
                  data-conn-path="true"
                  d={bezier.path}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={isSelected ? 9 : pinType === 'audio' ? 5 : 4}
                  strokeOpacity={isSelected ? 0.36 : pinType === 'audio' ? 0.16 : 0.1}
                  strokeDasharray={isDashed ? '6 4' : undefined}
                  className="pointer-events-none"
                />
                <path
                  data-conn-path="true"
                  d={bezier.path}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={isSelected ? 3.7 : 2.2}
                  strokeOpacity={isSelected ? 1 : 0.88}
                  strokeDasharray={isDashed ? '6 4' : undefined}
                  markerEnd={`url(#arrow-${markerColorId})`}
                  onPointerDown={(e) => handleSelectWire(conn.id, e)}
                />
                {conn.label && (
                  <g
                    data-conn-label="true"
                    transform={`translate(${bezier.midX}, ${bezier.midY})`}
                    onPointerDown={(e) => handleSelectWire(conn.id, e)}
                  >
                    <rect
                      x={-(conn.label.length * 3.8 + 12)}
                      y={-11}
                      width={conn.label.length * 7.6 + 24}
                      height={22}
                      rx={7}
                      fill="#121218"
                      stroke={stroke}
                      strokeOpacity={isSelected ? 1 : 0.7}
                      strokeWidth={isSelected ? 1.5 : 1}
                    />
                    <text
                      textAnchor="middle"
                      dominantBaseline="central"
                      fill="#f4f4f5"
                      fontSize="11"
                      fontFamily="Plus Jakarta Sans, sans-serif"
                      fontWeight="500"
                    >
                      {conn.label}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {draftWire &&
            draftBeziers.map((item) => (
              <path
                key={`draft-${item.id}`}
                d={item.bezier.path}
                fill="none"
                stroke={getPinHexColor(draftWire.pinType)}
                strokeWidth={2.5}
                strokeDasharray="6 4"
                markerEnd={`url(#arrow-${getPinDefaultColor(draftWire.pinType)})`}
              />
            ))}
        </svg>

        <div className="pointer-events-auto relative z-10">
          {cards.map((card) => {
            const fromCard = draftWire ? cardMap.get(draftWire.fromCardId) : undefined;
            const compatiblePins = draftWire
              ? {
                  exec: {
                    left: isCompatiblePinConnection(fromCard, draftWire.fromSide, draftWire.pinType, card, 'left', 'exec', connections, cardMap),
                    right: isCompatiblePinConnection(fromCard, draftWire.fromSide, draftWire.pinType, card, 'right', 'exec', connections, cardMap),
                  },
                  audio: {
                    left: isCompatiblePinConnection(fromCard, draftWire.fromSide, draftWire.pinType, card, 'left', 'audio', connections, cardMap),
                    right: isCompatiblePinConnection(fromCard, draftWire.fromSide, draftWire.pinType, card, 'right', 'audio', connections, cardMap),
                  },
                  image: {
                    left: isCompatiblePinConnection(fromCard, draftWire.fromSide, draftWire.pinType, card, 'left', 'image', connections, cardMap),
                    right: isCompatiblePinConnection(fromCard, draftWire.fromSide, draftWire.pinType, card, 'right', 'image', connections, cardMap),
                  },
                  data: {
                    left: isCompatiblePinConnection(fromCard, draftWire.fromSide, draftWire.pinType, card, 'left', 'data', connections, cardMap),
                    right: isCompatiblePinConnection(fromCard, draftWire.fromSide, draftWire.pinType, card, 'right', 'data', connections, cardMap),
                  },
                }
              : undefined;
            const audioMeta = linkedAudioByCardId.get(card.id);
            const box = getCardPreviewBox(card.format, card.cardType, card.splitterConfig?.chunks);
            const totalH = box.height + 128;
            const isInViewport =
              card.x + box.width >= worldMinX &&
              card.x <= worldMaxX &&
              card.y + totalH >= worldMinY &&
              card.y <= worldMaxY;

            const promptLinks =
              card.cardType === 'prompt' || card.cardType === 'generator'
                ? getPromptNodeLinks(card.id, cards, connections)
                : undefined;
            const seqInputs =
              card.cardType === 'sequence' ? getSequenceInputs(card.id, cards, connections) : null;
            const seqSlotCount =
              card.cardType === 'sequence' ? getSequenceSlotCount(card.id, connections) : 2;
            const duckInputs =
              card.cardType === 'ducking' ? getDuckingInputs(card.id, cards, connections) : null;
            const splitterLinkedFileText =
              card.cardType === 'splitter'
                ? (() => {
                    const edge = connections.find(
                      (c) => c.toCardId === card.id && (c.pinType === 'data' || !c.pinType)
                    );
                    const fileCard = edge ? cardMap.get(edge.fromCardId) : undefined;
                    return fileCard?.fileContent || undefined;
                  })()
                : undefined;
            const splitterLinkedAudioCard =
              card.cardType === 'splitter'
                ? getSplitterInputAudio(card.id, cards, connections)
                : undefined;
            const generatorContextCounts =
              card.cardType === 'generator'
                ? (() => {
                    const inh = getInheritedAssets(card.id, cards, connections);
                    return {
                      audios: inh.audios.length,
                      images: inh.images.length,
                      files: inh.files.length,
                      hasStyle: Boolean(inh.styleConfig),
                      chunks: inh.scriptChunks.length,
                    };
                  })()
                : undefined;
            const trimSourceCard =
              card.cardType === 'trim' ? getTrimInputCard(card.id, cards, connections) : undefined;
            const imagePrepInputCard =
              card.cardType === 'image-prep'
                ? getImagePrepInput(card.id, cards, connections)
                : undefined;
            const xmlInputs =
              card.cardType === 'premiere-xml'
                ? getPremiereXmlInputs(card.id, cards, connections)
                : null;

            return (
              <CanvasCard
                key={card.id}
                card={card}
                zoom={camera.zoom}
                isSelectedForEdit={card.id === selectedForEditId}
                isMultiSelected={selectedCardIds.has(card.id)}
                zIndex={cardZIndexMap.get(card.id) ?? 1}
                isAudioAttached={attachedAudioIds.includes(card.id) || boundAudioIds.has(card.id)}
                audioBadgeLabel={audioLabelMap.get(card.id)}
                connectedPins={connectedPinsByCard.get(card.id)}
                linkedAudioUrl={audioMeta?.url || undefined}
                linkedAudioDurationSec={audioMeta?.durationSec}
                linkedAudioTracks={audioMeta?.tracks}
                linkedAudioCount={audioMeta?.count ?? 0}
                isPausedByFullscreen={card.id === fullscreenCardId}
                isInViewport={isInViewport}
                playToggleSignal={card.id === selectedForEditId ? playToggleSignal : 0}
                isCanvasInteracting={isPanning || spacePressed}
                draftWireInfo={
                  draftWire
                    ? {
                        fromCardId: draftWire.fromCardId,
                        fromCardIds: draftWire.fromCardIds,
                        fromSide: draftWire.fromSide,
                        pinType: draftWire.pinType,
                        fromPinId: draftWire.fromPinId,
                      }
                    : null
                }
                compatiblePins={compatiblePins}
                onMove={onMoveCard}
                onBringToFront={bringCardToFront}
                onSelectSingleCard={selectSingleCard}
                onToggleMultiSelect={toggleCardMultiSelect}
                onStartGroupDrag={(cardId, clientX, clientY) =>
                  handleStartNodeDrag('card', cardId, clientX, clientY)
                }
                onOpenFullscreen={onOpenFullscreen}
                onSelectForEdit={onSelectForEdit}
                onRenderVideo={onRenderVideo}
                onCancelRender={onCancelRender}
                onOpenFolder={onOpenFolderCard}
                onRequestDelete={(targetCard) => {
                  const selCards = selectedCardIdsRef.current;
                  const selStickers = selectedStickerIdsRef.current;
                  if (
                    onRequestBulkDelete &&
                    selCards.has(targetCard.id) &&
                    selCards.size + selStickers.size > 1
                  ) {
                    const pickedCards = cardsRef.current.filter((c) => selCards.has(c.id));
                    const pickedStickers = stickersRef.current.filter((s) => selStickers.has(s.id));
                    onRequestBulkDelete(pickedCards, pickedStickers);
                  } else {
                    onRequestDeleteCard(targetCard);
                  }
                }}
                onRuntimeError={onRuntimeError}
                onDismissError={onDismissError}
                onRenameCard={onRenameCard}
                onChangeFormat={onChangeFormat}
                filterUpstreamAssets={
                  card.cardType === 'filter' ? filterUpstreamByCardId.get(card.id) : undefined
                }
                audioLabelMap={card.cardType === 'filter' ? audioLabelMap : undefined}
                onUpdateFilterConfig={onUpdateFilterConfig}
                sequenceSlotCount={seqSlotCount}
                sequenceConnectedScenes={seqInputs?.scenes ?? []}
                sequenceGlobalAudioCount={seqInputs?.globalAudios.length ?? 0}
                promptLinks={promptLinks}
                promptProgress={promptProgressById?.[card.id] ?? null}
                duckingVoiceCard={duckInputs?.voiceCard}
                duckingMusicCard={duckInputs?.musicCard}
                splitterLinkedFileText={splitterLinkedFileText}
                splitterLinkedAudioCard={splitterLinkedAudioCard}
                isSplitterSplittingAudio={Boolean(splittingAudioCardIds?.[card.id])}
                isSplitterTranscribing={Boolean(transcribingCardIds?.[card.id])}
                generatorContextCounts={generatorContextCounts}
                trimSourceCard={trimSourceCard}
                imagePrepInputCard={imagePrepInputCard}
                xmlMediaCard={xmlInputs?.mediaCard}
                xmlScriptCard={xmlInputs?.scriptCard}
                onUpdatePromptConfig={onUpdatePromptConfig}
                onRunPromptGeneration={onRunPromptGeneration}
                onCancelPromptGeneration={onCancelPromptGeneration}
                onUpdateFileContent={onUpdateFileContent}
                onUpdateSequenceConfig={onUpdateSequenceConfig}
                onUpdateStyleConfig={onUpdateStyleConfig}
                onUpdateSplitterConfig={onUpdateSplitterConfig}
                onSplitScriptWithAudio={onSplitScriptWithAudio}
                onTranscribeSplitter={onTranscribeSplitter}
                onUpdateDuckingConfig={onUpdateDuckingConfig}
                onUpdateGeneratorConfig={onUpdateGeneratorConfig}
                onUpdateSubtitlesConfig={onUpdateSubtitlesConfig}
                onUpdateTrimConfig={onUpdateTrimConfig}
                onUpdateImagePrepConfig={onUpdateImagePrepConfig}
                onUpdatePremiereXmlConfig={onUpdatePremiereXmlConfig}
                onGeneratePremiereXml={onGeneratePremiereXml}
                onRenderSequence={onRenderSequence}
                onStartConnection={handleStartConnection}
                onCompleteConnection={handleCompleteConnection}
              />
            );
          })}
        </div>

        {/* Text Stickers / Headings */}
        <div className="pointer-events-none relative z-20">
          {textStickers.map((sticker) => (
            <TextStickerNode
              key={sticker.id}
              sticker={sticker}
              zoom={camera.zoom}
              isMultiSelected={selectedStickerIds.has(sticker.id)}
              onToggleMultiSelect={toggleStickerMultiSelect}
              onStartGroupDrag={(stickerId, clientX, clientY) =>
                handleStartNodeDrag('sticker', stickerId, clientX, clientY)
              }
              onUpdate={onUpdateTextSticker}
              onDelete={onDeleteTextSticker}
            />
          ))}
        </div>

        {activeConnObj && (
          <div
            data-conn-menu="true"
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              position: 'absolute',
              left: `${activeConnObj.bezier.midX}px`,
              top: `${activeConnObj.bezier.midY + 18}px`,
              transform: 'translateX(-50%)',
            }}
            className="crods-glass pointer-events-auto z-40 w-64 rounded-[14px] border border-white/10 bg-[#121215]/75 p-3 shadow-2xl backdrop-blur-md space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className="inline-block h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: getPinHexColor(activeConnObj.pinType) }}
                />
                <span className="truncate text-[11px] font-medium text-zinc-200">
                  {selectedConnIds.size > 1
                    ? t.canvas.wireSelectedMany(selectedConnIds.size)
                    : t.canvas.wireSingle(t.canvas.pinLabels[activeConnObj.pinType])}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveConnMenuId(null)}
                className="rounded p-0.5 text-zinc-500 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              {CONNECTION_COLORS.map((col) => (
                <button
                  key={col.id}
                  type="button"
                  title={t.canvas.connColors[col.id as ConnectionColor] ?? col.label}
                  onClick={() =>
                    onUpdateConnection(activeConnObj.conn.id, {
                      color: col.id as ConnectionColor,
                    })
                  }
                  className={`h-5 w-5 rounded-full border transition-transform hover:scale-110 ${
                    activeConnObj.conn.color === col.id
                      ? 'border-white scale-110'
                      : 'border-white/20'
                  }`}
                  style={{ backgroundColor: col.stroke }}
                />
              ))}
            </div>

            <input
              type="text"
              value={activeConnObj.conn.label}
              onChange={(e) =>
                onUpdateConnection(activeConnObj.conn.id, { label: e.target.value })
              }
              placeholder={t.canvas.wireLabelPlaceholder}
              className="w-full rounded-lg border border-white/[0.1] bg-[#1B1B22] px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500/60 focus:outline-none select-text"
            />

            <button
              type="button"
              onClick={() => {
                const ids =
                  selectedConnIds.size > 1
                    ? Array.from(selectedConnIds)
                    : [activeConnObj.conn.id];
                if (onDeleteConnections) {
                  onDeleteConnections(ids);
                } else {
                  ids.forEach((id) => onDeleteConnection(id));
                }
                setSelectedConnIds(new Set());
                setActiveConnMenuId(null);
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/10 py-1.5 text-[11px] font-medium text-rose-300 hover:bg-rose-500/20"
            >
              <Trash2 className="h-3 w-3" />
              <span>
                {selectedConnIds.size > 1
                  ? t.canvas.breakSelectedWires(selectedConnIds.size)
                  : t.canvas.deleteWire}
              </span>
            </button>
          </div>
        )}
      </div>

      {/* Empty Clean Canvas Prompt (No stub cards) */}
      {cards.length === 0 && textStickers.length === 0 && groupFrames.length === 0 && !isDragOverFiles && (
        <div
          style={{ left: `${leftSafeInsetPx}px`, right: `${rightSafeInsetPx}px` }}
          className="pointer-events-none absolute inset-y-0 flex items-center justify-center p-6 transition-[left,right] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
        >
          <div className="max-w-sm rounded-2xl border border-white/[0.08] bg-[#111115]/85 px-6 py-5 text-center backdrop-blur-md">
            <p className="text-xs font-medium text-zinc-200">{t.canvas.emptyTitle}</p>
            <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-500">
              {t.canvas.emptyDescBeforeAudio}
              <span className="font-mono text-zinc-300">.mp3</span> /{' '}
              <span className="font-mono text-zinc-300">.wav</span>
              {t.canvas.emptyDescMiddle}
              <span className="font-mono text-zinc-300">.xml</span>
              {t.canvas.emptyDescAfterXml}
            </p>
          </div>
        </div>
      )}

      {/* Drag-and-Drop Overlay */}
      {isDragOverFiles && (
        <div
          style={{ left: `${leftSafeInsetPx + 12}px`, right: `${rightSafeInsetPx + 12}px` }}
          className="pointer-events-none absolute top-3 bottom-3 z-40 flex items-center justify-center rounded-2xl border-2 border-dashed border-blue-500/70 bg-blue-500/10 backdrop-blur-sm"
        >
          <div className="flex items-center gap-2.5 rounded-xl border border-blue-400/30 bg-[#121218]/90 px-5 py-3 text-xs font-medium text-blue-100 shadow-2xl">
            <Upload className="h-4 w-4 text-blue-400" />
            <span>{t.canvas.dropFilesOverlay}</span>
          </div>
        </div>
      )}

      {/* Translucent Blue Marquee Selection Rectangle */}
      {marquee &&
        Math.hypot(
          marquee.currScreenX - marquee.startScreenX,
          marquee.currScreenY - marquee.startScreenY
        ) >= 4 && (
          <div
            className="pointer-events-none absolute z-30 rounded-md border border-blue-400/75 bg-blue-500/12"
            style={{
              left: `${Math.min(marquee.startScreenX, marquee.currScreenX)}px`,
              top: `${Math.min(marquee.startScreenY, marquee.currScreenY)}px`,
              width: `${Math.abs(marquee.currScreenX - marquee.startScreenX)}px`,
              height: `${Math.abs(marquee.currScreenY - marquee.startScreenY)}px`,
            }}
          />
        )}

      {/* Dark Glass Floating RMB Context Menu (animated fade+scale on open & close) */}
      {renderedContextMenu && (() => {
        const totalSelected = selectedCardIds.size + selectedStickerIds.size;
        const isBulk = totalSelected >= 2;
        const hitCard = renderedContextMenu.hitCardId ? cardMap.get(renderedContextMenu.hitCardId) : undefined;
        return (
          <div
            data-canvas-ctx-menu="true"
            onPointerDown={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.preventDefault()}
            style={{
              left: `${renderedContextMenu.screenX}px`,
              top: `${renderedContextMenu.screenY}px`,
            }}
            className={`crods-glass crods-ctx-menu absolute z-50 min-w-[204px] rounded-xl border border-white/10 bg-[#121215]/75 p-1.5 shadow-2xl backdrop-blur-md ${
              ctxMenuVisible ? 'crods-ctx-menu-open' : 'crods-ctx-menu-closed'
            }`}
          >
            {isBulk ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onGroupSelectedCards?.(
                      Array.from(selectedCardIds),
                      Array.from(selectedStickerIds)
                    );
                    setContextMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-blue-200 transition-colors hover:bg-blue-500/20"
                >
                  <Frame className="h-3.5 w-3.5 shrink-0 text-blue-400" />
                  <span className="truncate">{t.canvas.ctxGroupSelected(totalSelected)}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const pickedCards = cardsRef.current.filter((c) => selectedCardIds.has(c.id));
                    const pickedStickers = stickersRef.current.filter((s) =>
                      selectedStickerIds.has(s.id)
                    );
                    if (onRequestBulkDelete) {
                      onRequestBulkDelete(pickedCards, pickedStickers);
                    }
                    setContextMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-rose-300 transition-colors hover:bg-rose-500/15"
                >
                  <Trash2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{t.canvas.ctxDeleteSelected(totalSelected)}</span>
                </button>
              </>
            ) : hitCard ? (
              <button
                type="button"
                onClick={() => {
                  onRequestDeleteCard(hitCard);
                  setContextMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-rose-300 transition-colors hover:bg-rose-500/15"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{t.canvas.ctxDeleteNode}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onAddTextSticker(renderedContextMenu.worldX, renderedContextMenu.worldY);
                    setContextMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-zinc-200 transition-colors hover:bg-white/[0.08] hover:text-white"
                >
                  <Type className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                  <span className="truncate">{t.canvas.ctxAddText}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onAddGroupFrame(renderedContextMenu.worldX, renderedContextMenu.worldY);
                    setContextMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-zinc-200 transition-colors hover:bg-white/[0.08] hover:text-white"
                >
                  <Frame className="h-3.5 w-3.5 shrink-0 text-blue-400" />
                  <span className="truncate">{t.canvas.ctxCreateGroup}</span>
                </button>
              </>
            )}
          </div>
        );
      })()}

      {viewportSize.width - leftSafeInsetPx - rightSafeInsetPx >= 520 && (
        <div
          style={{
            left: `${leftSafeInsetPx + 16}px`,
            maxWidth: `${Math.max(140, viewportSize.width - leftSafeInsetPx - rightSafeInsetPx - 400)}px`,
          }}
          className="pointer-events-none absolute bottom-3.5 hidden xl:flex items-center truncate text-[11px] font-mono text-zinc-500 transition-[left] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
        >
          {t.canvas.bottomHint}
        </div>
      )}

      {/* Zoom & Center All HUD */}
      <div
        style={{ right: `${rightSafeInsetPx + 16}px` }}
        className="crods-glass absolute bottom-3.5 z-20 flex max-w-[calc(100%-32px)] items-center gap-1 overflow-x-auto no-scrollbar rounded-xl border border-white/10 bg-[#121215]/75 p-1 shadow-2xl backdrop-blur-md transition-[right] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] select-none"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => zoomToTarget(camera.zoom - 0.15)}
          aria-label={t.canvas.zoomOut}
          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.07] hover:text-zinc-100"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => zoomToTarget(0.5)}
          className={`rounded-lg px-2 py-1 font-mono text-[11px] tabular-nums transition-colors ${
            Math.round(camera.zoom * 100) === 50
              ? 'bg-white/[0.08] text-white'
              : 'text-zinc-400 hover:text-zinc-100'
          }`}
        >
          50%
        </button>

        <button
          type="button"
          onClick={() => zoomToTarget(1)}
          className={`rounded-lg px-2 py-1 font-mono text-[11px] tabular-nums transition-colors ${
            Math.round(camera.zoom * 100) === 100
              ? 'bg-white/[0.08] text-white'
              : 'text-zinc-400 hover:text-zinc-100'
          }`}
        >
          100%
        </button>

        <span className="min-w-[42px] text-center font-mono text-[11px] tabular-nums text-zinc-300">
          {Math.round(camera.zoom * 100)}%
        </span>

        <button
          type="button"
          onClick={() => zoomToTarget(camera.zoom + 0.15)}
          aria-label={t.canvas.zoomIn}
          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.07] hover:text-zinc-100"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>

        <div className="mx-0.5 h-4 w-px bg-white/[0.08]" />

        <button
          type="button"
          onClick={centerAll}
          className="inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.07] hover:text-white whitespace-nowrap"
        >
          <Focus className="h-3.5 w-3.5" />
          <span>{t.canvas.centerAll}</span>
        </button>
      </div>
    </div>
  );
};
