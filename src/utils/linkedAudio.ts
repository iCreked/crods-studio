/**
 * Single source of truth for Unreal Engine Blueprints typed node connections.
 *
 * Pin types:
 *   - White (`exec`, #F8FAFC): Video chronology & video references (v1 -> v2 -> v3)
 *   - Orange (`audio`, #F97316): Audio tracks / voiceover / SFX (many-to-many)
 *   - Purple (`image`, #A855F7): Image / Asset cards (.png, .jpg, .webp, AI images)
 *   - Yellow (`data`, #EAB308): Data / File cards (.xml, .json, .srt, .md, etc.)
 *
 * Pins appear symmetrically on BOTH left and right sides of every card so wires
 * can be dragged cleanly regardless of spatial arrangement.
 */

import type {
  CanvasCard,
  CanvasConnection,
  ConnectionColor,
  InheritanceFilterConfig,
  PinType,
  PortSide,
  SceneAudioTrackPlacement,
} from '../types/studio';

export const DEFAULT_INHERITANCE_FILTER_CONFIG: InheritanceFilterConfig = {
  allowImages: true,
  allowAudios: true,
  allowFiles: true,
  disabledAssetIds: [],
};

export function normalizeFilterConfig(
  config?: Partial<InheritanceFilterConfig>
): InheritanceFilterConfig {
  return {
    allowImages: config?.allowImages !== false,
    allowAudios: config?.allowAudios !== false,
    allowFiles: config?.allowFiles !== false,
    disabledAssetIds: Array.isArray(config?.disabledAssetIds)
      ? config.disabledAssetIds.filter((id): id is string => typeof id === 'string')
      : [],
  };
}

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'svg']);

/** True if a file card represents an image asset (purple Blueprint pin). */
export function isImageCard(card: CanvasCard | undefined): boolean {
  if (!card || card.cardType !== 'file') return false;
  if (card.previewImageUrl) return true;
  const ext = (card.fileExt || '').replace(/^\./, '').toLowerCase();
  if (ext && IMAGE_EXTS.has(ext)) return true;
  const nameExt = card.fileName?.split('.').pop()?.toLowerCase() || '';
  return IMAGE_EXTS.has(nameExt);
}

/** Primary Blueprint pin kind carried by a source (non-video) card. */
export function getCardSourcePinType(card: CanvasCard | undefined): PinType {
  if (!card) return 'exec';
  if (card.cardType === 'audio') return 'audio';
  if (card.cardType === 'file') return isImageCard(card) ? 'image' : 'data';
  return 'exec';
}

export function getPinDefaultColor(pinType: PinType): ConnectionColor {
  switch (pinType) {
    case 'audio':
      return 'orange';
    case 'image':
      return 'purple';
    case 'data':
      return 'yellow';
    default:
      return 'white';
  }
}

export function getPinHexColor(pinType: PinType): string {
  switch (pinType) {
    case 'audio':
      return '#F97316';
    case 'image':
      return '#A855F7';
    case 'data':
      return '#EAB308';
    default:
      return '#F8FAFC';
  }
}

export function getPinLabelRu(pinType: PinType): string {
  switch (pinType) {
    case 'audio':
      return 'Аудио';
    case 'image':
      return 'Картинка';
    case 'data':
      return 'Файл';
    default:
      return 'Видео / Exec';
  }
}

/** Result of resolving a scene's primary voiceover; `card` is absent when none is wired. */
export interface LinkedAudioResolution {
  card?: CanvasCard;
  source: 'connection' | 'attached' | 'none';
}

function isUsableAudioCard(card: CanvasCard | undefined): card is CanvasCard {
  if (!card || card.cardType !== 'audio') return false;
  return Boolean(card.audioUrl || card.diskPath || card.workspaceRelPath);
}

/** Infers the effective Blueprint pin type for new and legacy connections. */
export function resolveConnectionPinType(
  conn: CanvasConnection,
  cardMap: Map<string, CanvasCard>
): PinType {
  if (
    conn.pinType === 'audio' ||
    conn.pinType === 'image' ||
    conn.pinType === 'data' ||
    conn.pinType === 'exec'
  ) {
    return conn.pinType;
  }
  const fromCard = cardMap.get(conn.fromCardId);
  const toCard = cardMap.get(conn.toCardId);
  if (fromCard?.cardType === 'audio' || toCard?.cardType === 'audio') return 'audio';
  if (isImageCard(fromCard) || isImageCard(toCard)) return 'image';
  if (fromCard?.cardType === 'file' || toCard?.cardType === 'file') return 'data';
  return 'exec';
}

function isExecFlowNode(card: CanvasCard | undefined): boolean {
  return Boolean(card && (card.cardType === 'video' || card.cardType === 'filter'));
}

/** Checks whether a card exposes the given pin type on a specific side (Input = left, Output = right). */
export function cardSupportsSidePin(
  card: CanvasCard | undefined,
  side: PortSide,
  pinType: PinType
): boolean {
  if (!card) return false;
  if (card.cardType === 'video') {
    if (side === 'left') return true; // Left inputs: Exec, Audio, Image, Data
    return pinType === 'exec'; // Right output: white Exec flow only
  }
  if (card.cardType === 'filter') {
    return pinType === 'exec'; // Left input & Right output: white Exec flow only
  }
  // Source cards (audio / image / file) expose Output pin strictly on the right side
  return side === 'right' && getCardSourcePinType(card) === pinType;
}

/** Checks whether a card exposes the given pin type on either side. */
export function cardSupportsPinType(card: CanvasCard | undefined, pinType: PinType): boolean {
  return cardSupportsSidePin(card, 'left', pinType) || cardSupportsSidePin(card, 'right', pinType);
}

/**
 * Checks whether adding a directed white Exec edge `outputCardId -> inputCardId`
 * would introduce a cycle (`inputCardId -> ... -> outputCardId`) in the flow graph.
 */
export function wouldCreateExecCycle(
  outputCardId: string,
  inputCardId: string,
  connections: CanvasConnection[],
  cardMap: Map<string, CanvasCard>
): boolean {
  if (outputCardId === inputCardId) return true;
  const visited = new Set<string>();
  const queue: string[] = [inputCardId];

  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (curr === outputCardId) return true;
    if (visited.has(curr)) continue;
    visited.add(curr);

    for (const conn of connections) {
      if (resolveConnectionPinType(conn, cardMap) !== 'exec') continue;
      if (conn.fromCardId === curr && !visited.has(conn.toCardId)) {
        queue.push(conn.toCardId);
      }
    }
  }
  return false;
}

/**
 * Strict Blueprints directional validation:
 * - Output pins live ONLY on the right; Input pins live ONLY on the left.
 * - Right -> Right and Left -> Left connections are strictly forbidden.
 * - White Exec wires also check DAG acyclicity so no graph cycles can be formed.
 */
export function isCompatiblePinConnection(
  fromCard: CanvasCard | undefined,
  fromSide: PortSide,
  fromPin: PinType,
  toCard: CanvasCard | undefined,
  toSide: PortSide,
  toPin: PinType,
  existingConnections: CanvasConnection[] = [],
  cardMap?: Map<string, CanvasCard>
): boolean {
  if (!fromCard || !toCard) return false;
  if (fromCard.id === toCard.id) return false;
  if (fromPin !== toPin) return false;
  // Never connect Output->Output (right->right) or Input->Input (left->left)
  if (fromSide === toSide) return false;
  if (
    !cardSupportsSidePin(fromCard, fromSide, fromPin) ||
    !cardSupportsSidePin(toCard, toSide, toPin)
  ) {
    return false;
  }

  // Typed asset pins (audio / image / data) connect source (right) <-> video (left).
  if (fromPin !== 'exec') {
    const fromIsVideo = fromCard.cardType === 'video';
    const toIsVideo = toCard.cardType === 'video';
    return fromIsVideo !== toIsVideo;
  }

  // White Exec pin connects video/filter (right Output) -> video/filter (left Input).
  if (!isExecFlowNode(fromCard) || !isExecFlowNode(toCard)) return false;

  const outputCardId = fromSide === 'right' ? fromCard.id : toCard.id;
  const inputCardId = toSide === 'left' ? toCard.id : fromCard.id;
  const resolvedMap = cardMap ?? new Map<string, CanvasCard>([[fromCard.id, fromCard], [toCard.id, toCard]]);
  return !wouldCreateExecCycle(outputCardId, inputCardId, existingConnections, resolvedMap);
}

/**
 * Canonicalizes every wire so `fromCardId` is ALWAYS the Output (right side)
 * and `toCardId` is ALWAYS the Input (left side).
 */
export function normalizeAssetConnectionDirection(
  fromCard: CanvasCard,
  fromSide: PortSide,
  toCard: CanvasCard,
  toSide: PortSide,
  _pinType: PinType
): {
  fromCardId: string;
  fromSide: PortSide;
  toCardId: string;
  toSide: PortSide;
} {
  if (fromSide === 'left' && toSide === 'right') {
    return {
      fromCardId: toCard.id,
      fromSide: 'right',
      toCardId: fromCard.id,
      toSide: 'left',
    };
  }
  return {
    fromCardId: fromCard.id,
    fromSide: 'right',
    toCardId: toCard.id,
    toSide: 'left',
  };
}

export interface InheritedAssetsResult {
  audios: CanvasCard[];
  images: CanvasCard[];
  files: CanvasCard[];
  videoRefs: CanvasCard[];
  /** Merged audio track timing/volume placements inherited along `v1 -> v2 -> v3` (child overrides ancestor). */
  audioTrackPlacements: SceneAudioTrackPlacement[];
  /** Inherited or direct embedded Web Audio SFX volume (child overrides ancestor). */
  sfxVolume?: number;
  /** True when this node or an ancestor has saved mixer settings (`sfxVolume` or `audioTracks`). */
  hasConfiguredMixer: boolean;
  /** True when at least one asset was inherited from an upstream parent node. */
  hasInherited: boolean;
  inheritedCount: number;
}

export interface FilterUpstreamAssets {
  images: CanvasCard[];
  audios: CanvasCard[];
  files: CanvasCard[];
}

interface BranchStreamResult {
  audios: CanvasCard[];
  images: CanvasCard[];
  files: CanvasCard[];
  videoRefs: CanvasCard[];
  placementMap: Map<string, SceneAudioTrackPlacement>;
  sfxVolume?: number;
  hasConfiguredMixer: boolean;
}

function createEmptyStream(): BranchStreamResult {
  return {
    audios: [],
    images: [],
    files: [],
    videoRefs: [],
    placementMap: new Map<string, SceneAudioTrackPlacement>(),
    sfxVolume: undefined,
    hasConfiguredMixer: false,
  };
}

function pushUniqueCards(target: CanvasCard[], items: CanvasCard[], seen: Set<string>): void {
  for (const item of items) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      target.push(item);
    }
  }
}

/**
 * Recursively resolves an upstream white-wire (`Exec / Video Flow`) branch,
 * walking seamlessly through both `video` and `filter` nodes (`v1 -> filter -> v2 -> v3`).
 * Any `filter` node filters ONLY the upstream stream passing through it, never
 * affecting parallel branches or assets wired directly to downstream video cards.
 */
function resolveExecBranchStream(
  nodeId: string,
  cardMap: Map<string, CanvasCard>,
  connections: CanvasConnection[],
  visitedPath: Set<string>,
  applySelfFilter: boolean
): BranchStreamResult {
  if (visitedPath.has(nodeId)) return createEmptyStream();
  const node = cardMap.get(nodeId);
  if (!isExecFlowNode(node) || !node) return createEmptyStream();

  const nextVisited = new Set(visitedPath);
  nextVisited.add(nodeId);

  const merged = createEmptyStream();
  const seen = {
    audio: new Set<string>(),
    image: new Set<string>(),
    file: new Set<string>(),
    video: new Set<string>(),
  };

  // 1. Collect upstream white Exec parent streams in ancestor-first order.
  for (const conn of connections) {
    if (resolveConnectionPinType(conn, cardMap) !== 'exec') continue;
    if (conn.toCardId !== nodeId || conn.fromCardId === nodeId) continue;
    const parentStream = resolveExecBranchStream(
      conn.fromCardId,
      cardMap,
      connections,
      nextVisited,
      true
    );
    pushUniqueCards(merged.audios, parentStream.audios, seen.audio);
    pushUniqueCards(merged.images, parentStream.images, seen.image);
    pushUniqueCards(merged.files, parentStream.files, seen.file);
    pushUniqueCards(merged.videoRefs, parentStream.videoRefs, seen.video);
    parentStream.placementMap.forEach((p, id) => {
      merged.placementMap.set(id, p);
    });
    if (typeof parentStream.sfxVolume === 'number' && Number.isFinite(parentStream.sfxVolume)) {
      merged.sfxVolume = parentStream.sfxVolume;
    }
    if (parentStream.hasConfiguredMixer) {
      merged.hasConfiguredMixer = true;
    }
  }

  // 2. If this node is an Inheritance Filter, apply its toggles strictly to the incoming upstream branch.
  if (node.cardType === 'filter') {
    if (!applySelfFilter) {
      return merged;
    }
    const cfg = normalizeFilterConfig(node.filterConfig);
    const disabledSet = new Set(cfg.disabledAssetIds);
    const filteredAudios = cfg.allowAudios
      ? merged.audios.filter((a) => !disabledSet.has(a.id))
      : [];
    const filteredImages = cfg.allowImages
      ? merged.images.filter((img) => !disabledSet.has(img.id))
      : [];
    const filteredFiles = cfg.allowFiles
      ? merged.files.filter((f) => !disabledSet.has(f.id))
      : [];

    const survivingAudioIds = new Set(filteredAudios.map((a) => a.id));
    const filteredPlacements = new Map<string, SceneAudioTrackPlacement>();
    merged.placementMap.forEach((p, id) => {
      if (survivingAudioIds.has(id)) {
        filteredPlacements.set(id, p);
      }
    });

    return {
      audios: filteredAudios,
      images: filteredImages,
      files: filteredFiles,
      videoRefs: merged.videoRefs,
      placementMap: filteredPlacements,
      sfxVolume: merged.sfxVolume,
      hasConfiguredMixer: merged.hasConfiguredMixer,
    };
  }

  // 3. Video node: apply node's own mixer settings and append directly wired assets AFTER ancestors.
  if (typeof node.sfxVolume === 'number' && Number.isFinite(node.sfxVolume)) {
    merged.sfxVolume = node.sfxVolume;
    merged.hasConfiguredMixer = true;
  }
  for (const placement of node.audioTracks ?? []) {
    if (placement?.id) {
      merged.placementMap.set(placement.id, placement);
      merged.hasConfiguredMixer = true;
    }
  }

  for (const conn of connections) {
    const pinType = resolveConnectionPinType(conn, cardMap);
    if (pinType === 'exec') continue;
    const peerId =
      conn.fromCardId === node.id
        ? conn.toCardId
        : conn.toCardId === node.id
          ? conn.fromCardId
          : null;
    if (!peerId) continue;
    const peer = cardMap.get(peerId);
    if (!peer) continue;

    if (pinType === 'audio' && peer.cardType === 'audio' && !seen.audio.has(peer.id)) {
      seen.audio.add(peer.id);
      merged.audios.push(peer);
    } else if (pinType === 'image' && isImageCard(peer) && !seen.image.has(peer.id)) {
      seen.image.add(peer.id);
      merged.images.push(peer);
    } else if (
      pinType === 'data' &&
      peer.cardType === 'file' &&
      !isImageCard(peer) &&
      !seen.file.has(peer.id)
    ) {
      seen.file.add(peer.id);
      merged.files.push(peer);
    }
  }

  if (!seen.video.has(node.id)) {
    seen.video.add(node.id);
    merged.videoRefs.push(node);
  }

  return merged;
}

/**
 * Returns all upstream inherited assets arriving at a Filter ("Контроллер связей") node
 * BEFORE applying that filter node's own toggles, so disabled items remain visible in its checklist.
 */
export function getFilterUpstreamAssets(
  filterNodeId: string | null | undefined,
  cards: CanvasCard[],
  connections: CanvasConnection[]
): FilterUpstreamAssets {
  if (!filterNodeId) return { images: [], audios: [], files: [] };
  const cardMap = new Map(cards.map((c) => [c.id, c]));
  const node = cardMap.get(filterNodeId);
  if (!node || node.cardType !== 'filter') return { images: [], audios: [], files: [] };

  const upstream = resolveExecBranchStream(node.id, cardMap, connections, new Set(), false);
  return {
    images: upstream.images,
    audios: upstream.audios,
    files: upstream.files,
  };
}

/**
 * Single recursive source of truth for cumulative (`v1 -> v2 -> v3`) asset inheritance:
 * 1. Climbs upstream white Exec wires (walking through video & filter nodes) from ancestors first.
 * 2. Applies any Inheritance Filter nodes strictly along the upstream branches passing through them.
 * 3. Appends assets directly connected to `videoNodeId`, deduplicating by card ID.
 * 4. Merges saved mixer placements (`startSec`, `volume`) and `sfxVolume` from ancestors to child.
 */
export function getInheritedAssets(
  videoNodeId: string | null | undefined,
  cards: CanvasCard[],
  connections: CanvasConnection[]
): InheritedAssetsResult {
  if (!videoNodeId) {
    return {
      audios: [],
      images: [],
      files: [],
      videoRefs: [],
      audioTrackPlacements: [],
      sfxVolume: undefined,
      hasConfiguredMixer: false,
      hasInherited: false,
      inheritedCount: 0,
    };
  }

  const cardMap = new Map(cards.map((c) => [c.id, c]));
  const rootVideo = cardMap.get(videoNodeId);
  if (!rootVideo || rootVideo.cardType !== 'video') {
    return {
      audios: [],
      images: [],
      files: [],
      videoRefs: [],
      audioTrackPlacements: [],
      sfxVolume: undefined,
      hasConfiguredMixer: false,
      hasInherited: false,
      inheritedCount: 0,
    };
  }

  const directPeerIds = new Set<string>();
  for (const conn of connections) {
    if (resolveConnectionPinType(conn, cardMap) === 'exec') continue;
    if (conn.fromCardId === rootVideo.id) directPeerIds.add(conn.toCardId);
    else if (conn.toCardId === rootVideo.id) directPeerIds.add(conn.fromCardId);
  }

  const stream = resolveExecBranchStream(rootVideo.id, cardMap, connections, new Set(), true);
  const videoRefs = stream.videoRefs.filter((n) => n.id !== rootVideo.id);
  let inheritedCount = 0;
  for (const a of stream.audios) {
    if (!directPeerIds.has(a.id)) inheritedCount++;
  }
  for (const img of stream.images) {
    if (!directPeerIds.has(img.id)) inheritedCount++;
  }
  for (const f of stream.files) {
    if (!directPeerIds.has(f.id)) inheritedCount++;
  }

  return {
    audios: stream.audios,
    images: stream.images,
    files: stream.files,
    videoRefs,
    audioTrackPlacements: Array.from(stream.placementMap.values()),
    sfxVolume: stream.sfxVolume,
    hasConfiguredMixer: stream.hasConfiguredMixer,
    hasInherited: inheritedCount > 0,
    inheritedCount,
  };
}

/**
 * Returns ALL usable audio cards wired to a video card's orange Audio pin, including
 * audio tracks inherited cumulatively along incoming white Exec wires (`v1 -> v2 -> v3`).
 */
export function resolveAllLinkedAudioCards(
  card: CanvasCard | null | undefined,
  cards: CanvasCard[],
  connections: CanvasConnection[]
): CanvasCard[] {
  if (!card || card.cardType !== 'video') return [];
  return getInheritedAssets(card.id, cards, connections).audios.filter(isUsableAudioCard);
}

/**
 * Returns all connected nodes (inherited upstream along white Exec wires + direct)
 * grouped by Blueprint pin type for AI prompt context and UI indicators.
 */
export function resolveConnectedNodesForVideo(
  videoCard: CanvasCard | null | undefined,
  cards: CanvasCard[],
  connections: CanvasConnection[]
): InheritedAssetsResult {
  return getInheritedAssets(videoCard?.id, cards, connections);
}

/**
 * Resolves the primary voiceover for live preview (first audio card wired to orange pin).
 */
export function resolveLinkedAudioCard(
  card: CanvasCard | null | undefined,
  cards: CanvasCard[],
  connections: CanvasConnection[]
): LinkedAudioResolution {
  if (!card || card.cardType !== 'video') return { source: 'none' };

  const all = resolveAllLinkedAudioCards(card, cards, connections);
  if (all.length > 0) {
    return { card: all[0], source: 'connection' };
  }

  // Legacy compatibility fallback (migrated on load).
  const cardMap = new Map(cards.map((c) => [c.id, c]));
  const boundId = card.linkedAudioId?.trim();
  if (boundId) {
    const bound = cardMap.get(boundId);
    if (isUsableAudioCard(bound)) return { card: bound, source: 'attached' };
  }
  const boundPath = card.attachedAudioPath?.trim();
  if (boundPath) {
    const bound = cards.find(
      (c) =>
        isUsableAudioCard(c) &&
        (c.diskPath === boundPath || c.workspaceRelPath === boundPath)
    );
    if (bound) return { card: bound, source: 'attached' };
  }

  return { source: 'none' };
}

/**
 * Builds stable numbering labels (`Аудио #1`, `Аудио #2`, ...) for every audio card on the canvas.
 */
export function buildAudioLabelMap(cards: CanvasCard[]): Map<string, string> {
  const map = new Map<string, string>();
  let idx = 1;
  for (const c of cards) {
    if (c.cardType === 'audio') {
      map.set(c.id, `Аудио #${idx++}`);
    }
  }
  return map;
}

/**
 * Migrates legacy `linkedAudioId` / `attachedAudioPath` bindings into orange wires
 * and normalizes existing connections to the full typed Blueprint palette.
 */
export function migrateLegacyAudioBindingsToWires(
  cards: CanvasCard[],
  connections: CanvasConnection[]
): { cards: CanvasCard[]; connections: CanvasConnection[]; changed: boolean } {
  const cardMap = new Map(cards.map((c) => [c.id, c]));
  let nextConnections = connections;
  let changed = false;

  const nextCards = cards.map((card) => {
    if (card.cardType !== 'video') return card;
    const hasLegacy = Boolean(card.linkedAudioId || card.attachedAudioPath);
    if (!hasLegacy) return card;

    const alreadyWired = nextConnections.some((conn) => {
      if (resolveConnectionPinType(conn, cardMap) !== 'audio') return false;
      return conn.fromCardId === card.id || conn.toCardId === card.id;
    });

    if (!alreadyWired) {
      let audioCard: CanvasCard | undefined;
      if (card.linkedAudioId) {
        audioCard = cardMap.get(card.linkedAudioId.trim());
      }
      if (!isUsableAudioCard(audioCard) && card.attachedAudioPath) {
        audioCard = cards.find(
          (c) =>
            isUsableAudioCard(c) &&
            (c.diskPath === card.attachedAudioPath || c.workspaceRelPath === card.attachedAudioPath)
        );
      }
      if (isUsableAudioCard(audioCard)) {
        nextConnections = [
          ...nextConnections,
          {
            id: `conn-audio-${audioCard.id}-${card.id}`,
            fromCardId: audioCard.id,
            fromSide: 'right',
            toCardId: card.id,
            toSide: 'left',
            color: 'orange',
            label: 'Аудио',
            pinType: 'audio',
          },
        ];
      }
    }

    changed = true;
    const cleared: CanvasCard = { ...card };
    delete cleared.linkedAudioId;
    delete cleared.attachedAudioPath;
    return cleared;
  });

  const normalizedConnections = nextConnections.map((conn) => {
    const inferred = resolveConnectionPinType(conn, cardMap);
    const fromCard = cardMap.get(conn.fromCardId);
    const toCard = cardMap.get(conn.toCardId);
    const needsAssetFlip =
      inferred !== 'exec' && fromCard?.cardType === 'video' && toCard?.cardType !== 'video';
    const nextFromId = needsAssetFlip ? conn.toCardId : conn.fromCardId;
    const nextToId = needsAssetFlip ? conn.fromCardId : conn.toCardId;
    // Enforce Output (right) -> Input (left) pin anchoring for all persisted connections
    const nextFromSide: PortSide = 'right';
    const nextToSide: PortSide = 'left';
    const nextColor: ConnectionColor =
      conn.pinType !== inferred &&
      (conn.color === 'emerald' || conn.color === 'blue' || !conn.color)
        ? getPinDefaultColor(inferred)
        : conn.color;

    if (
      conn.pinType !== inferred ||
      needsAssetFlip ||
      conn.fromSide !== nextFromSide ||
      conn.toSide !== nextToSide ||
      nextColor !== conn.color
    ) {
      changed = true;
      return {
        ...conn,
        fromCardId: nextFromId,
        fromSide: nextFromSide,
        toCardId: nextToId,
        toSide: nextToSide,
        pinType: inferred,
        color: nextColor,
      };
    }
    return conn;
  });

  return { cards: nextCards, connections: normalizedConnections, changed };
}
