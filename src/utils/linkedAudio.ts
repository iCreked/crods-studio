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
  AudioDuckingRule,
  CanvasCard,
  CanvasConnection,
  ConnectionColor,
  ImagePrepConfig,
  InheritanceFilterConfig,
  PinType,
  PortSide,
  SceneAudioTrackPlacement,
  StyleVariablesConfig,
  SubtitlesStyleConfig,
  VideoTrimConfig,
} from '../types/studio';
import {
  DEFAULT_IMAGE_PREP_CONFIG,
  DEFAULT_STYLE_CONFIG,
  DEFAULT_SUBTITLES_CONFIG,
} from './scriptSplitter';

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
  if (card.cardType === 'audio' || card.cardType === 'ducking') return 'audio';
  if (
    card.cardType === 'style' ||
    card.cardType === 'splitter' ||
    card.cardType === 'subtitles' ||
    card.cardType === 'premiere-xml' ||
    card.cardType === 'prompt'
  ) {
    return 'data';
  }
  if (card.cardType === 'image-prep') return 'image';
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
  return Boolean(
    card &&
      (card.cardType === 'video' ||
        card.cardType === 'filter' ||
        card.cardType === 'sequence' ||
        card.cardType === 'generator' ||
        card.cardType === 'trim')
  );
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
  if (card.cardType === 'generator') {
    if (side === 'left') return true; // Left inputs: Exec, Audio, Image, Data
    return pinType === 'exec' || pinType === 'data'; // Right outputs: white Exec + yellow Data pipeline pin
  }
  if (card.cardType === 'filter') {
    return pinType === 'exec'; // Left input & Right output: white Exec flow only
  }
  if (card.cardType === 'sequence') {
    if (side === 'left') return pinType === 'exec' || pinType === 'audio';
    return pinType === 'exec';
  }
  if (card.cardType === 'style' || card.cardType === 'subtitles') {
    return side === 'right' && pinType === 'data';
  }
  if (card.cardType === 'splitter') {
    if (side === 'left') return pinType === 'data' || pinType === 'audio' || pinType === 'exec';
    return pinType === 'data' || pinType === 'audio';
  }
  if (card.cardType === 'ducking') {
    return pinType === 'audio';
  }
  if (card.cardType === 'trim') {
    if (side === 'left') return pinType === 'exec' || pinType === 'image';
    return pinType === 'exec';
  }
  if (card.cardType === 'image-prep') {
    return pinType === 'image';
  }
  if (card.cardType === 'premiere-xml') {
    if (side === 'left') return pinType === 'exec' || pinType === 'audio' || pinType === 'data';
    return pinType === 'data';
  }
  if (card.cardType === 'prompt') {
    return pinType === 'data';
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

  // Typed asset pins (audio / image / data) connect Output (right) -> Input (left).
  if (fromPin !== 'exec') {
    const outCard = fromSide === 'right' ? fromCard : toCard;
    const inCard = fromSide === 'left' ? fromCard : toCard;
    if (fromPin === 'data') {
      if (inCard.cardType === 'splitter') {
        return outCard.cardType === 'file' && !isImageCard(outCard);
      }
      if (inCard.cardType === 'prompt') {
        return (
          (outCard.cardType === 'file' && !isImageCard(outCard)) ||
          outCard.cardType === 'splitter' ||
          outCard.cardType === 'style' ||
          outCard.cardType === 'subtitles' ||
          outCard.cardType === 'premiere-xml'
        );
      }
      if (inCard.cardType === 'premiere-xml') {
        return (
          (outCard.cardType === 'file' && !isImageCard(outCard)) ||
          outCard.cardType === 'splitter'
        );
      }
      if (inCard.cardType === 'video' || inCard.cardType === 'generator') {
        return (
          (outCard.cardType === 'file' && !isImageCard(outCard)) ||
          outCard.cardType === 'style' ||
          outCard.cardType === 'subtitles' ||
          outCard.cardType === 'splitter' ||
          outCard.cardType === 'premiere-xml' ||
          outCard.cardType === 'prompt' ||
          (inCard.cardType === 'video' && outCard.cardType === 'generator')
        );
      }
      return false;
    }
    if (fromPin === 'audio') {
      if (inCard.cardType === 'ducking') {
        return outCard.cardType === 'audio' || outCard.cardType === 'splitter';
      }
      if (inCard.cardType === 'splitter') {
        return outCard.cardType === 'audio';
      }
      if (
        inCard.cardType === 'video' ||
        inCard.cardType === 'sequence' ||
        inCard.cardType === 'generator' ||
        inCard.cardType === 'premiere-xml'
      ) {
        return (
          outCard.cardType === 'audio' ||
          outCard.cardType === 'ducking' ||
          outCard.cardType === 'splitter'
        );
      }
      return false;
    }
    // image pin
    const validImageOut = isImageCard(outCard) || outCard.cardType === 'image-prep';
    if (inCard.cardType === 'image-prep') {
      return isImageCard(outCard);
    }
    return (
      (inCard.cardType === 'video' ||
        inCard.cardType === 'generator' ||
        inCard.cardType === 'trim') &&
      validImageOut
    );
  }

  // White Exec pin connects exec-flow nodes (or into premiere-xml left input).
  const outCard = fromSide === 'right' ? fromCard : toCard;
  const inCard = fromSide === 'left' ? fromCard : toCard;
  if (!isExecFlowNode(outCard)) return false;
  if (!isExecFlowNode(inCard) && inCard.cardType !== 'premiere-xml' && inCard.cardType !== 'splitter') {
    return false;
  }

  const outputCardId = outCard.id;
  const inputCardId = inCard.id;
  const resolvedMap = cardMap ?? new Map<string, CanvasCard>([[fromCard.id, fromCard], [toCard.id, toCard]]);
  return !wouldCreateExecCycle(outputCardId, inputCardId, existingConnections, resolvedMap);
}

/**
 * Canonicalizes every wire so `fromCardId` is ALWAYS the Output (right side)
 * and `toCardId` is ALWAYS the Input (left side). Preserves optional slot IDs.
 */
export function normalizeAssetConnectionDirection(
  fromCard: CanvasCard,
  fromSide: PortSide,
  toCard: CanvasCard,
  toSide: PortSide,
  _pinType: PinType,
  fromPinId?: string,
  toPinId?: string
): {
  fromCardId: string;
  fromSide: PortSide;
  toCardId: string;
  toSide: PortSide;
  fromPinId?: string;
  toPinId?: string;
} {
  if (fromSide === 'left' && toSide === 'right') {
    return {
      fromCardId: toCard.id,
      fromSide: 'right',
      toCardId: fromCard.id,
      toSide: 'left',
      ...(toPinId ? { fromPinId: toPinId } : {}),
      ...(fromPinId ? { toPinId: fromPinId } : {}),
    };
  }
  return {
    fromCardId: fromCard.id,
    fromSide: 'right',
    toCardId: toCard.id,
    toSide: 'left',
    ...(fromPinId ? { fromPinId } : {}),
    ...(toPinId ? { toPinId } : {}),
  };
}

export interface InheritedScriptChunkRef {
  id: string; // `${splitterId}:${chunkId}`
  splitterId: string;
  chunkId: string;
  label: string;
  timecode: string;
  text: string;
  targetDurationSec?: number;
}

export interface InheritedAssetsResult {
  audios: CanvasCard[];
  images: CanvasCard[];
  files: CanvasCard[];
  videoRefs: CanvasCard[];
  /** Inherited or directly wired Style Variables (child overrides ancestor). */
  styleConfig?: StyleVariablesConfig;
  styleNodeId?: string;
  /** Inherited or directly wired Subtitles Style (child overrides ancestor). */
  subtitlesConfig?: SubtitlesStyleConfig;
  subtitlesNodeId?: string;
  /** Inherited or directly wired Video Trim / Speed settings. */
  videoTrim?: VideoTrimConfig & { nodeId: string; sourceCard?: CanvasCard };
  /** Per-image CSS Image Prep configs keyed by source image card id. */
  imagePreps: Record<string, ImagePrepConfig>;
  /** Inherited or directly wired Script Splitter scene chunks (specific Scene K output pin). */
  scriptChunks: InheritedScriptChunkRef[];
  /** Active Audio Ducking rules arriving directly or inherited along white Exec wires. */
  duckingRules: AudioDuckingRule[];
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
  styleConfig?: StyleVariablesConfig;
  styleNodeId?: string;
  subtitlesConfig?: SubtitlesStyleConfig;
  subtitlesNodeId?: string;
  videoTrim?: VideoTrimConfig & { nodeId: string; sourceCard?: CanvasCard };
  imagePreps: Record<string, ImagePrepConfig>;
  scriptChunks: InheritedScriptChunkRef[];
  duckingRules: AudioDuckingRule[];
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
    styleConfig: undefined,
    styleNodeId: undefined,
    subtitlesConfig: undefined,
    subtitlesNodeId: undefined,
    videoTrim: undefined,
    imagePreps: {},
    scriptChunks: [],
    duckingRules: [],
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
    chunk: new Set<string>(),
    ducking: new Set<string>(),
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
    if (parentStream.styleConfig) {
      merged.styleConfig = parentStream.styleConfig;
      merged.styleNodeId = parentStream.styleNodeId;
    }
    if (parentStream.subtitlesConfig) {
      merged.subtitlesConfig = parentStream.subtitlesConfig;
      merged.subtitlesNodeId = parentStream.subtitlesNodeId;
    }
    if (parentStream.videoTrim) {
      merged.videoTrim = parentStream.videoTrim;
    }
    Object.assign(merged.imagePreps, parentStream.imagePreps);
    for (const chunk of parentStream.scriptChunks) {
      if (!seen.chunk.has(chunk.id)) {
        seen.chunk.add(chunk.id);
        merged.scriptChunks.push(chunk);
      }
    }
    for (const rule of parentStream.duckingRules) {
      const key = `${rule.duckingNodeId}:${rule.voiceCardId}:${rule.musicCardId}`;
      if (!seen.ducking.has(key)) {
        seen.ducking.add(key);
        merged.duckingRules.push(rule);
      }
    }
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

    const filteredDucking = merged.duckingRules.filter(
      (r) => survivingAudioIds.has(r.voiceCardId) && survivingAudioIds.has(r.musicCardId)
    );
    const allowStyle = !merged.styleNodeId || !disabledSet.has(merged.styleNodeId);
    const filteredChunks = cfg.allowFiles
      ? merged.scriptChunks.filter((ch) => !disabledSet.has(ch.splitterId))
      : [];

    const allowSubtitles = !merged.subtitlesNodeId || !disabledSet.has(merged.subtitlesNodeId);
    return {
      audios: filteredAudios,
      images: filteredImages,
      files: filteredFiles,
      videoRefs: merged.videoRefs,
      styleConfig: allowStyle ? merged.styleConfig : undefined,
      styleNodeId: allowStyle ? merged.styleNodeId : undefined,
      subtitlesConfig: allowSubtitles ? merged.subtitlesConfig : undefined,
      subtitlesNodeId: allowSubtitles ? merged.subtitlesNodeId : undefined,
      videoTrim: merged.videoTrim,
      imagePreps: merged.imagePreps,
      scriptChunks: filteredChunks,
      duckingRules: filteredDucking,
      placementMap: filteredPlacements,
      sfxVolume: merged.sfxVolume,
      hasConfiguredMixer: merged.hasConfiguredMixer,
    };
  }

  // 2b. Sequence node passes upstream stream cleanly through.
  if (node.cardType === 'sequence') {
    return merged;
  }

  // 2c. Trim node captures its own trim/speed/mute settings and passes upstream media through.
  if (node.cardType === 'trim') {
    const rawTrim = node.trimConfig;
    const directImageConn = connections.find(
      (c) => c.toCardId === node.id && resolveConnectionPinType(c, cardMap) === 'image'
    );
    const directImageCard = directImageConn ? cardMap.get(directImageConn.fromCardId) : undefined;
    const sourceCard =
      merged.videoRefs[merged.videoRefs.length - 1] ??
      (directImageCard && isImageCard(directImageCard) ? directImageCard : undefined);
    if (directImageCard && isImageCard(directImageCard) && !seen.image.has(directImageCard.id)) {
      seen.image.add(directImageCard.id);
      merged.images.push(directImageCard);
    }
    merged.videoTrim = {
      nodeId: node.id,
      sourceCard,
      startSec: typeof rawTrim?.startSec === 'number' && Number.isFinite(rawTrim.startSec) ? Math.max(0, rawTrim.startSec) : 0,
      endSec: typeof rawTrim?.endSec === 'number' && Number.isFinite(rawTrim.endSec) ? Math.max(0, rawTrim.endSec) : 10,
      speed: rawTrim?.speed ?? 1,
      mute: Boolean(rawTrim?.mute),
    };
    return merged;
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
    const isFrom = conn.fromCardId === node.id;
    const isTo = conn.toCardId === node.id;
    if (!isFrom && !isTo) continue;
    const peerId = isFrom ? conn.toCardId : conn.fromCardId;
    const peer = cardMap.get(peerId);
    if (!peer) continue;

    if (pinType === 'audio' && peer.cardType === 'audio' && !seen.audio.has(peer.id)) {
      seen.audio.add(peer.id);
      merged.audios.push(peer);
    } else if (pinType === 'audio' && peer.cardType === 'ducking') {
      const duckIn = getDuckingInputs(peer.id, Array.from(cardMap.values()), connections);
      if (duckIn.voiceCard && !seen.audio.has(duckIn.voiceCard.id)) {
        seen.audio.add(duckIn.voiceCard.id);
        merged.audios.push(duckIn.voiceCard);
      }
      if (duckIn.musicCard && !seen.audio.has(duckIn.musicCard.id)) {
        seen.audio.add(duckIn.musicCard.id);
        merged.audios.push(duckIn.musicCard);
      }
      if (duckIn.voiceCard && duckIn.musicCard) {
        const key = `${peer.id}:${duckIn.voiceCard.id}:${duckIn.musicCard.id}`;
        if (!seen.ducking.has(key)) {
          seen.ducking.add(key);
          const rawLvl = peer.duckingConfig?.duckingLevel;
          const level =
            typeof rawLvl === 'number' && Number.isFinite(rawLvl)
              ? Math.max(0.1, Math.min(0.5, rawLvl))
              : 0.2;
          merged.duckingRules.push({
            duckingNodeId: peer.id,
            voiceCardId: duckIn.voiceCard.id,
            musicCardId: duckIn.musicCard.id,
            level,
          });
        }
      }
    } else if (pinType === 'audio' && peer.cardType === 'splitter') {
      const sourcePinId = (isTo ? conn.fromPinId : conn.toPinId) || '';
      const chunkId = sourcePinId.replace(/^audio-/, '');
      const chunks = peer.splitterConfig?.chunks ?? [];
      const matched = chunkId ? chunks.find((ch) => ch.id === chunkId) : chunks[0];
      const syntheticId = matched ? `${peer.id}:audio:${matched.id}` : '';
      if (
        matched &&
        (matched.audioUrl || matched.diskPath || matched.workspaceRelPath) &&
        !seen.audio.has(syntheticId)
      ) {
        seen.audio.add(syntheticId);
        merged.audios.push({
          ...peer,
          id: syntheticId,
          cardType: 'audio',
          title: `${matched.label} (Audio)`,
          fileName: matched.audioFileName || `${matched.label}.mp3`,
          audioUrl: matched.audioUrl,
          workspaceRelPath: matched.workspaceRelPath,
          diskPath: matched.diskPath,
          durationSec: matched.audioDurationSec ?? Math.max(1, matched.endSec - matched.startSec),
          audioText: matched.text,
        });
      }
    } else if (pinType === 'image' && isImageCard(peer) && !seen.image.has(peer.id)) {
      seen.image.add(peer.id);
      merged.images.push(peer);
    } else if (pinType === 'image' && peer.cardType === 'image-prep') {
      const prepIn = getImagePrepInput(peer.id, Array.from(cardMap.values()), connections);
      if (prepIn && !seen.image.has(prepIn.id)) {
        seen.image.add(prepIn.id);
        merged.images.push(prepIn);
      }
      if (prepIn) {
        merged.imagePreps[prepIn.id] = peer.imagePrepConfig ?? DEFAULT_IMAGE_PREP_CONFIG;
      }
    } else if (pinType === 'data' && peer.cardType === 'style') {
      // Directly wired Style Variables ALWAYS override inherited ancestor style
      merged.styleConfig = peer.styleConfig ?? DEFAULT_STYLE_CONFIG;
      merged.styleNodeId = peer.id;
    } else if (pinType === 'data' && peer.cardType === 'subtitles') {
      // Directly wired Subtitles Style ALWAYS overrides inherited ancestor subtitles
      merged.subtitlesConfig = peer.subtitlesConfig ?? DEFAULT_SUBTITLES_CONFIG;
      merged.subtitlesNodeId = peer.id;
    } else if (pinType === 'data' && peer.cardType === 'splitter') {
      const sourcePinId = isTo ? conn.fromPinId : conn.toPinId;
      const chunks = peer.splitterConfig?.chunks ?? [];
      const matched = sourcePinId
        ? chunks.find((ch) => ch.id === sourcePinId)
        : chunks[0];
      if (matched) {
        const refId = `${peer.id}:${matched.id}`;
        if (!seen.chunk.has(refId)) {
          seen.chunk.add(refId);
          merged.scriptChunks.push({
            id: refId,
            splitterId: peer.id,
            chunkId: matched.id,
            label: matched.label,
            timecode: matched.timecode,
            text: matched.text,
            targetDurationSec: peer.splitterConfig?.targetDurationSec,
          });
        }
      }
    } else if (pinType === 'data' && (peer.cardType === 'prompt' || peer.cardType === 'generator')) {
      // Ordered downstream video scenes wired from this Generator/Prompt node's right yellow Data pin
      const uniqueTargets: CanvasCard[] = [];
      const seenTargets = new Set<string>();
      for (const tConn of connections) {
        if (tConn.fromCardId !== peer.id) continue;
        if (resolveConnectionPinType(tConn, cardMap) !== 'data') continue;
        const target = cardMap.get(tConn.toCardId);
        if (target && target.cardType === 'video' && target.id !== peer.id && !seenTargets.has(target.id)) {
          seenTargets.add(target.id);
          uniqueTargets.push(target);
        }
      }
      uniqueTargets.sort((a, b) => (a.y !== b.y ? a.y - b.y : a.x - b.x));
      const myTargetIdx = uniqueTargets.findIndex((t) => t.id === node.id);

      // Forward upstream exec/audio/image assets wired into Generator if peer is a Generator node
      if (peer.cardType === 'generator' && !nextVisited.has(peer.id)) {
        const genStream = resolveExecBranchStream(peer.id, cardMap, connections, nextVisited, true);
        for (const a of genStream.audios) {
          // Splitter chunk audio is distributed per scene index below, not broadcast to all scenes
          if (a.id.includes(':audio:')) continue;
          if (!seen.audio.has(a.id)) {
            seen.audio.add(a.id);
            merged.audios.push(a);
          }
        }
        pushUniqueCards(merged.images, genStream.images, seen.image);
        Object.assign(merged.imagePreps, genStream.imagePreps);
        pushUniqueCards(merged.videoRefs, genStream.videoRefs, seen.video);
        if (!merged.videoTrim && genStream.videoTrim) {
          merged.videoTrim = genStream.videoTrim;
        }
        for (const rule of genStream.duckingRules) {
          const key = `${rule.duckingNodeId}:${rule.voiceCardId}:${rule.musicCardId}`;
          if (!seen.ducking.has(key)) {
            seen.ducking.add(key);
            merged.duckingRules.push(rule);
          }
        }
      }

      // Track Script Splitter connections into peer so multiple scenes receive ordered chunks cleanly
      const splitterConnsById = new Map<string, CanvasConnection[]>();

      // Forward upstream Style / Subtitles / Files / Script Splitter wired into Generator/Prompt's left Data pin
      for (const pConn of connections) {
        if (pConn.toCardId !== peer.id) continue;
        if (resolveConnectionPinType(pConn, cardMap) !== 'data') continue;
        const pSrc = cardMap.get(pConn.fromCardId);
        if (!pSrc) continue;
        if (pSrc.cardType === 'style' && !merged.styleConfig) {
          merged.styleConfig = pSrc.styleConfig ?? DEFAULT_STYLE_CONFIG;
          merged.styleNodeId = pSrc.id;
        } else if (pSrc.cardType === 'subtitles' && !merged.subtitlesConfig) {
          merged.subtitlesConfig = pSrc.subtitlesConfig ?? DEFAULT_SUBTITLES_CONFIG;
          merged.subtitlesNodeId = pSrc.id;
        } else if (pSrc.cardType === 'file' && !isImageCard(pSrc) && !seen.file.has(pSrc.id)) {
          seen.file.add(pSrc.id);
          merged.files.push(pSrc);
        } else if (
          pSrc.cardType === 'premiere-xml' &&
          Boolean(pSrc.premiereXmlConfig?.xmlContent) &&
          !seen.file.has(pSrc.id)
        ) {
          seen.file.add(pSrc.id);
          merged.files.push({
            ...pSrc,
            cardType: 'file',
            fileExt: 'xml',
            fileName: pSrc.premiereXmlConfig!.xmlFileName || 'rough_cut.xml',
            fileContent: pSrc.premiereXmlConfig!.xmlContent,
            workspaceRelPath: pSrc.premiereXmlConfig!.workspaceRelPath,
            diskPath: pSrc.premiereXmlConfig!.diskPath,
          });
        } else if (pSrc.cardType === 'splitter') {
          const list = splitterConnsById.get(pSrc.id) ?? [];
          list.push(pConn);
          splitterConnsById.set(pSrc.id, list);
        }
      }

      for (const [splitterId, sConns] of splitterConnsById.entries()) {
        const pSrc = cardMap.get(splitterId);
        if (!pSrc || pSrc.cardType !== 'splitter') continue;
        const pChunks = pSrc.splitterConfig?.chunks ?? [];
        if (pChunks.length === 0) continue;

        let pMatched = undefined;
        if (sConns.length === 1 && uniqueTargets.length > 1 && myTargetIdx >= 0) {
          // Single wire bus from Script Splitter -> Generator -> multiple scenes: assign chunk[myTargetIdx]
          pMatched = myTargetIdx < pChunks.length ? pChunks[myTargetIdx] : undefined;
        } else if (sConns.length > 1 && myTargetIdx >= 0) {
          const orderedExplicit = sConns
            .map((sc) => (sc.fromPinId ? pChunks.find((ch) => ch.id === sc.fromPinId) : pChunks[0]))
            .filter((ch): ch is NonNullable<typeof ch> => Boolean(ch));
          pMatched =
            myTargetIdx < orderedExplicit.length
              ? orderedExplicit[myTargetIdx]
              : myTargetIdx < pChunks.length
                ? pChunks[myTargetIdx]
                : undefined;
        } else {
          const pPinId = sConns[0]?.fromPinId;
          pMatched = pPinId ? pChunks.find((ch) => ch.id === pPinId) ?? pChunks[0] : pChunks[0];
        }

        if (pMatched) {
          const refId = `${pSrc.id}:${pMatched.id}`;
          if (!seen.chunk.has(refId)) {
            seen.chunk.add(refId);
            merged.scriptChunks.push({
              id: refId,
              splitterId: pSrc.id,
              chunkId: pMatched.id,
              label: pMatched.label,
              timecode: pMatched.timecode,
              text: pMatched.text,
              targetDurationSec: pSrc.splitterConfig?.targetDurationSec,
            });
          }
          const synthAudioId = `${pSrc.id}:audio:${pMatched.id}`;
          if (
            (pMatched.audioUrl || pMatched.diskPath || pMatched.workspaceRelPath) &&
            !seen.audio.has(synthAudioId)
          ) {
            seen.audio.add(synthAudioId);
            merged.audios.push({
              ...pSrc,
              id: synthAudioId,
              cardType: 'audio',
              title: `${pMatched.label} (Audio)`,
              fileName: pMatched.audioFileName || `${pMatched.label}.mp3`,
              audioUrl: pMatched.audioUrl,
              workspaceRelPath: pMatched.workspaceRelPath,
              diskPath: pMatched.diskPath,
              durationSec:
                pMatched.audioDurationSec ?? Math.max(1, pMatched.endSec - pMatched.startSec),
              audioText: pMatched.text,
            });
          }
        }
      }
    } else if (
      pinType === 'data' &&
      ((peer.cardType === 'file' && !isImageCard(peer)) ||
        (peer.cardType === 'premiere-xml' && Boolean(peer.premiereXmlConfig?.xmlContent))) &&
      !seen.file.has(peer.id)
    ) {
      seen.file.add(peer.id);
      if (peer.cardType === 'premiere-xml' && peer.premiereXmlConfig?.xmlContent) {
        merged.files.push({
          ...peer,
          cardType: 'file',
          fileExt: 'xml',
          fileName: peer.premiereXmlConfig.xmlFileName || 'rough_cut.xml',
          fileContent: peer.premiereXmlConfig.xmlContent,
          workspaceRelPath: peer.premiereXmlConfig.workspaceRelPath,
          diskPath: peer.premiereXmlConfig.diskPath,
        });
      } else {
        merged.files.push(peer);
      }
    }
  }

  if (node.cardType === 'video' && !seen.video.has(node.id)) {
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
  const emptyResult: InheritedAssetsResult = {
    audios: [],
    images: [],
    files: [],
    videoRefs: [],
    styleConfig: undefined,
    styleNodeId: undefined,
    subtitlesConfig: undefined,
    subtitlesNodeId: undefined,
    videoTrim: undefined,
    imagePreps: {},
    scriptChunks: [],
    duckingRules: [],
    audioTrackPlacements: [],
    sfxVolume: undefined,
    hasConfiguredMixer: false,
    hasInherited: false,
    inheritedCount: 0,
  };
  if (!videoNodeId) {
    return emptyResult;
  }

  const cardMap = new Map(cards.map((c) => [c.id, c]));
  const rootVideo = cardMap.get(videoNodeId);
  if (
    !rootVideo ||
    (rootVideo.cardType !== 'video' && rootVideo.cardType !== 'generator')
  ) {
    return emptyResult;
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
  if (stream.styleNodeId && !directPeerIds.has(stream.styleNodeId)) {
    inheritedCount++;
  }
  if (stream.subtitlesNodeId && !directPeerIds.has(stream.subtitlesNodeId)) {
    inheritedCount++;
  }
  if (stream.videoTrim && !directPeerIds.has(stream.videoTrim.nodeId)) {
    inheritedCount++;
  }
  for (const ch of stream.scriptChunks) {
    if (!directPeerIds.has(ch.splitterId)) inheritedCount++;
  }

  return {
    audios: stream.audios,
    images: stream.images,
    files: stream.files,
    videoRefs,
    styleConfig: stream.styleConfig,
    styleNodeId: stream.styleNodeId,
    subtitlesConfig: stream.subtitlesConfig,
    subtitlesNodeId: stream.subtitlesNodeId,
    videoTrim: stream.videoTrim,
    imagePreps: stream.imagePreps,
    scriptChunks: stream.scriptChunks,
    duckingRules: stream.duckingRules,
    audioTrackPlacements: Array.from(stream.placementMap.values()),
    sfxVolume: stream.sfxVolume,
    hasConfiguredMixer: stream.hasConfiguredMixer,
    hasInherited: inheritedCount > 0,
    inheritedCount,
  };
}

/** Resolves the source image card wired into an Image Prep node's left purple input. */
export function getImagePrepInput(
  imagePrepCardId: string | null | undefined,
  cards: CanvasCard[],
  connections: CanvasConnection[]
): CanvasCard | undefined {
  if (!imagePrepCardId) return undefined;
  const cardMap = new Map(cards.map((c) => [c.id, c]));
  for (const conn of connections) {
    if (conn.toCardId !== imagePrepCardId) continue;
    if (resolveConnectionPinType(conn, cardMap) !== 'image') continue;
    const src = cardMap.get(conn.fromCardId);
    if (src && isImageCard(src)) return src;
  }
  return undefined;
}

/** Resolves the media source card wired into a Video Trim / Speed node's left pin. */
export function getTrimInputCard(
  trimCardId: string | null | undefined,
  cards: CanvasCard[],
  connections: CanvasConnection[]
): CanvasCard | undefined {
  if (!trimCardId) return undefined;
  const cardMap = new Map(cards.map((c) => [c.id, c]));
  for (const conn of connections) {
    if (conn.toCardId !== trimCardId) continue;
    const pt = resolveConnectionPinType(conn, cardMap);
    if (pt !== 'exec' && pt !== 'image') continue;
    const src = cardMap.get(conn.fromCardId);
    if (src && (src.cardType === 'video' || isImageCard(src))) return src;
  }
  return undefined;
}

/** Resolves the media source (video/audio) and optional script file wired into Premiere XML Cut. */
export function getPremiereXmlInputs(
  xmlCardId: string | null | undefined,
  cards: CanvasCard[],
  connections: CanvasConnection[]
): { mediaCard?: CanvasCard; scriptCard?: CanvasCard } {
  if (!xmlCardId) return {};
  const cardMap = new Map(cards.map((c) => [c.id, c]));
  let mediaCard: CanvasCard | undefined;
  let scriptCard: CanvasCard | undefined;
  for (const conn of connections) {
    if (conn.toCardId !== xmlCardId) continue;
    const pt = resolveConnectionPinType(conn, cardMap);
    const src = cardMap.get(conn.fromCardId);
    if (!src) continue;
    if (pt === 'audio' && src.cardType === 'audio' && !mediaCard) {
      mediaCard = src;
    } else if (pt === 'exec' && src.cardType === 'video' && !mediaCard) {
      mediaCard = src;
    } else if (
      pt === 'data' &&
      ((src.cardType === 'file' && !isImageCard(src)) || src.cardType === 'splitter') &&
      !scriptCard
    ) {
      scriptCard = src;
    }
  }
  return { mediaCard, scriptCard };
}

/** Resolves downstream target scenes (`video` / `generator`) and upstream data inputs wired to a Generator/Prompt node. */
export function getPromptNodeLinks(
  promptCardId: string | null | undefined,
  cards: CanvasCard[],
  connections: CanvasConnection[]
): {
  targetScenes: CanvasCard[];
  inputCount: number;
} {
  if (!promptCardId) return { targetScenes: [], inputCount: 0 };
  const cardMap = new Map(cards.map((c) => [c.id, c]));
  const targets: CanvasCard[] = [];
  const seenTargets = new Set<string>();
  let inputCount = 0;

  for (const conn of connections) {
    if (resolveConnectionPinType(conn, cardMap) !== 'data') continue;
    if (conn.fromCardId === promptCardId) {
      const target = cardMap.get(conn.toCardId);
      if (target && target.cardType === 'video' && target.id !== promptCardId && !seenTargets.has(target.id)) {
        seenTargets.add(target.id);
        targets.push(target);
      }
    } else if (conn.toCardId === promptCardId) {
      inputCount++;
    }
  }

  targets.sort((a, b) => (a.y !== b.y ? a.y - b.y : a.x - b.x));
  return { targetScenes: targets, inputCount };
}

/** Resolves the optional Audio or Video card wired into a Script Splitter node's left orange/white pin. */
export function getSplitterInputAudio(
  splitterCardId: string | null | undefined,
  cards: CanvasCard[],
  connections: CanvasConnection[]
): CanvasCard | undefined {
  if (!splitterCardId) return undefined;
  const cardMap = new Map(cards.map((c) => [c.id, c]));
  let videoFallback: CanvasCard | undefined;
  for (const conn of connections) {
    if (conn.toCardId !== splitterCardId) continue;
    const pinType = resolveConnectionPinType(conn, cardMap);
    const src = cardMap.get(conn.fromCardId);
    if (!src) continue;
    if (pinType === 'audio' && src.cardType === 'audio') return src;
    if (pinType === 'exec' && src.cardType === 'video' && !videoFallback) {
      videoFallback = src;
    }
  }
  return videoFallback;
}

/**
 * Resolves the Voice/Main and Background Music audio cards wired into an Audio Ducking node.
 */
export function getDuckingInputs(
  duckingCardId: string | null | undefined,
  cards: CanvasCard[],
  connections: CanvasConnection[]
): { voiceCard?: CanvasCard; musicCard?: CanvasCard } {
  if (!duckingCardId) return {};
  const cardMap = new Map(cards.map((c) => [c.id, c]));
  let voiceCard: CanvasCard | undefined;
  let musicCard: CanvasCard | undefined;

  for (const conn of connections) {
    if (conn.toCardId !== duckingCardId) continue;
    if (resolveConnectionPinType(conn, cardMap) !== 'audio') continue;
    const src = cardMap.get(conn.fromCardId);
    if (!src) continue;

    let resolvedCard: CanvasCard | undefined;
    if (src.cardType === 'audio') {
      resolvedCard = src;
    } else if (src.cardType === 'splitter') {
      const chunkId = (conn.fromPinId || '').replace(/^audio-/, '');
      const chunks = src.splitterConfig?.chunks ?? [];
      const matched = chunkId ? chunks.find((ch) => ch.id === chunkId) : chunks[0];
      if (matched && (matched.audioUrl || matched.diskPath || matched.workspaceRelPath)) {
        resolvedCard = {
          ...src,
          id: `${src.id}:audio:${matched.id}`,
          cardType: 'audio',
          title: `${matched.label} (Audio)`,
          fileName: matched.audioFileName || `${matched.label}.mp3`,
          audioUrl: matched.audioUrl,
          workspaceRelPath: matched.workspaceRelPath,
          diskPath: matched.diskPath,
          durationSec: matched.audioDurationSec ?? Math.max(1, matched.endSec - matched.startSec),
          audioText: matched.text,
        };
      }
    }
    if (!resolvedCard) continue;

    if (conn.toPinId === 'voice-in') {
      voiceCard = resolvedCard;
    } else if (conn.toPinId === 'music-in') {
      musicCard = resolvedCard;
    } else if (!voiceCard) {
      voiceCard = resolvedCard;
    } else if (!musicCard) {
      musicCard = resolvedCard;
    }
  }
  return { voiceCard, musicCard };
}

/**
 * Returns the dynamic number of `Then 0..N-1` exec input slots to render on a Sequence node.
 * Always keeps at least 2 slots, and auto-expands by 1 whenever the last slot is connected.
 */
export function getSequenceSlotCount(
  sequenceCardId: string,
  connections: CanvasConnection[]
): number {
  let maxConnectedIdx = -1;
  for (const conn of connections) {
    if (conn.toCardId !== sequenceCardId) continue;
    if (conn.pinType && conn.pinType !== 'exec') continue;
    const match = /^then-(\d+)$/.exec(conn.toPinId || '');
    if (match) {
      maxConnectedIdx = Math.max(maxConnectedIdx, Number(match[1]));
    }
  }
  return Math.max(2, maxConnectedIdx + 2);
}

/**
 * Resolves the ordered video scenes (`Then 0`, `Then 1`, ...) and optional global music/audio
 * wired into a Sequence node.
 */
export function getSequenceInputs(
  sequenceCardId: string | null | undefined,
  cards: CanvasCard[],
  connections: CanvasConnection[]
): {
  scenes: Array<{ slotIndex: number; pinId: string; card: CanvasCard }>;
  globalAudios: CanvasCard[];
  duckingRules: AudioDuckingRule[];
} {
  if (!sequenceCardId) return { scenes: [], globalAudios: [], duckingRules: [] };
  const cardMap = new Map(cards.map((c) => [c.id, c]));
  const slotMap = new Map<number, { slotIndex: number; pinId: string; card: CanvasCard }>();
  const globalAudios: CanvasCard[] = [];
  const seenAudio = new Set<string>();
  const duckingRules: AudioDuckingRule[] = [];
  const seenDucking = new Set<string>();

  for (const conn of connections) {
    if (conn.toCardId !== sequenceCardId) continue;
    const pinType = resolveConnectionPinType(conn, cardMap);
    const src = cardMap.get(conn.fromCardId);
    if (!src) continue;

    if (pinType === 'exec' && src.cardType === 'video') {
      const match = /^then-(\d+)$/.exec(conn.toPinId || '');
      const slotIndex = match ? Number(match[1]) : slotMap.size;
      if (!slotMap.has(slotIndex)) {
        slotMap.set(slotIndex, { slotIndex, pinId: `then-${slotIndex}`, card: src });
      }
    } else if (pinType === 'audio') {
      if (src.cardType === 'audio' && !seenAudio.has(src.id)) {
        seenAudio.add(src.id);
        globalAudios.push(src);
      } else if (src.cardType === 'ducking') {
        const dIn = getDuckingInputs(src.id, cards, connections);
        if (dIn.voiceCard && !seenAudio.has(dIn.voiceCard.id)) {
          seenAudio.add(dIn.voiceCard.id);
          globalAudios.push(dIn.voiceCard);
        }
        if (dIn.musicCard && !seenAudio.has(dIn.musicCard.id)) {
          seenAudio.add(dIn.musicCard.id);
          globalAudios.push(dIn.musicCard);
        }
        if (dIn.voiceCard && dIn.musicCard) {
          const key = `${src.id}:${dIn.voiceCard.id}:${dIn.musicCard.id}`;
          if (!seenDucking.has(key)) {
            seenDucking.add(key);
            const rawLvl = src.duckingConfig?.duckingLevel;
            duckingRules.push({
              duckingNodeId: src.id,
              voiceCardId: dIn.voiceCard.id,
              musicCardId: dIn.musicCard.id,
              level:
                typeof rawLvl === 'number' && Number.isFinite(rawLvl)
                  ? Math.max(0.1, Math.min(0.5, rawLvl))
                  : 0.2,
            });
          }
        }
      }
    }
  }

  const scenes = Array.from(slotMap.values()).sort((a, b) => a.slotIndex - b.slotIndex);
  return { scenes, globalAudios, duckingRules };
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
      inferred !== 'exec' &&
      (fromCard?.cardType === 'video' || fromCard?.cardType === 'sequence') &&
      toCard?.cardType !== 'video' &&
      toCard?.cardType !== 'sequence';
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
