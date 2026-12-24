export type ModelKind = 'text' | 'image' | 'video';

export interface ModelPricing {
  inputPer1M: number | null; // ₽ per 1M prompt_tokens (null = empty, manual input)
  cachedPer1M: number | null; // ₽ per 1M cached_tokens
  outputPer1M: number | null; // ₽ per 1M completion_tokens
  /**
   * Price per produced item for image/3D models that are billed per unit
   * instead of per token (null for token-billed chat models).
   */
  perUnit?: number | null;
  /** Label for perUnit ("изобр." / "3D"). */
  unitLabel?: string | null;
}

export interface StudioModel {
  id: string;
  label: string;
  provider: string;
  /** Owning ApiProviderConfig.id when multi-provider settings are enabled. */
  providerId?: string;
  /** Currency symbol reported by this model's provider ("₽" | "$"). */
  currencyLabel?: string;
  kind: ModelKind;
  enabled: boolean;
  pricing: ModelPricing;
}

export interface ApiProviderConfig {
  id: string;
  name: string;
  apiKey: string;
  apiBaseUrl: string;
  models: StudioModel[];
  currency?: { code: string; label: string };
}

export type SceneFormat = '9:16' | '16:9' | '1:1';

export interface TokenUsage {
  prompt_tokens: number;
  completion_tokens: number;
  cached_tokens: number;
}

export interface WorkspaceRule {
  id: string;
  name: string;
  path: string;
  content: string;
  enabled: boolean;
}

export interface TtsSettings {
  apiKey: string;
  apiBaseUrl: string;
  ratePer1kCharsRub: number;
}

export interface TtsVoiceSettings {
  voiceId: string;
  customVoiceId: string;
  modelId: string;
  stability: number; // 0.00 - 1.00
  similarityBoost: number; // 0.00 - 1.00
  style: number; // 0.00 - 1.00
  speed: number; // 0.70 - 1.20
}

export type ComposerMode = 'media' | 'tts';
export type StudioLanguage = 'en' | 'ru';

export interface StudioSettings {
  apiKey: string;
  apiBaseUrl: string;
  models: StudioModel[];
  /** Multi-provider list (up to 5 OpenAI-compatible providers). */
  providers?: ApiProviderConfig[];
  tts?: TtsSettings;
  /** Currency reported by the provider, so the tariff table can label it. */
  currency?: { code: string; label: string };
  /** Interface language ('en' by default). */
  language?: StudioLanguage;
  /** Glassmorphism & UI animations toggle (true by default; false enables .perf-mode). */
  uiEffectsEnabled?: boolean;
}

export interface AttachmentItem {
  id: string;
  name: string;
  type: 'image' | 'video' | 'markdown';
  mimeType: string;
  content: string; // data URL for image/video, text for markdown
  sizeBytes: number;
  /**
   * Path relative to the workspace folder, when the file was written to disk.
   * Videos are sent to the model by path (never as base64) so the render step
   * can read them locally.
   */
  workspaceRelPath?: string;
  /** Absolute path on disk, used by "открыть в Проводнике". */
  diskPath?: string;
  /** Reference duration in seconds (videos / audio), when known. */
  durationSec?: number;
}

export type CardType =
  | 'video'
  | 'file'
  | 'audio'
  | 'filter'
  | 'sequence'
  | 'style'
  | 'splitter'
  | 'ducking'
  | 'generator'
  | 'subtitles'
  | 'trim'
  | 'image-prep'
  | 'premiere-xml'
  | 'prompt';
export type CardStatus = 'rendering' | 'ready' | 'error';

export type PromptGenerationMode = 'sequential' | 'parallel';

export interface PromptNodeConfig {
  promptText: string;
  mode: PromptGenerationMode;
  autoRenderSequence: boolean;
}

export interface InheritanceFilterConfig {
  allowImages: boolean;
  allowAudios: boolean;
  allowFiles: boolean;
  disabledAssetIds: string[];
}

export type SequenceTransition = 'cut' | 'crossfade' | 'whip';

export interface SequenceConfig {
  transition: SequenceTransition;
  outputUrl?: string;
  outputFileName?: string;
  outputDurationSec?: number;
}

export type StyleFontFamily = 'inter' | 'mono' | 'serif';
export type StyleTempo = 'calm' | 'dynamic' | 'fast';

export interface StyleVariablesConfig {
  backgroundColor: string;
  accentColor: string;
  textColor: string;
  fontFamily: StyleFontFamily;
  tempo: StyleTempo;
}

export interface ScriptChunk {
  id: string;
  index: number;
  label: string;
  startSec: number;
  endSec: number;
  timecode: string;
  text: string;
  audioUrl?: string;
  audioFileName?: string;
  workspaceRelPath?: string;
  diskPath?: string;
  audioDurationSec?: number;
}

export type ScriptChunkDurationSec = 4 | 6 | 8 | 10 | 12;

export interface ScriptSplitterConfig {
  rawText: string;
  targetDurationSec: ScriptChunkDurationSec;
  chunks: ScriptChunk[];
}

export interface AudioDuckingConfig {
  duckingLevel: number; // 0.10 to 0.50 (default 0.20)
}

export interface AudioDuckingRule {
  duckingNodeId: string;
  voiceCardId: string;
  musicCardId: string;
  level: number; // 0.10 to 0.50
}

export type GeneratorOutputMode = 'video' | 'image' | 'markdown' | 'txt';

export interface GeneratorConfig {
  mode: GeneratorOutputMode;
  outputName: string;
  useStudioArchitecture?: boolean;
  promptText?: string;
  pipelineMode?: PromptGenerationMode;
  autoRenderSequence?: boolean;
}

export type SubtitleStyleMode = 'karaoke' | 'classic' | 'headline' | 'none';
export type SubtitlePosition = 'bottom' | 'center' | 'top';
export type SubtitleFontSize = 'S' | 'M' | 'L';

export interface SubtitlesStyleConfig {
  mode: SubtitleStyleMode;
  position: SubtitlePosition;
  accentColor: string;
  fontSize: SubtitleFontSize;
}

export type VideoTrimSpeed = 0.75 | 1 | 1.25 | 1.5;

export interface VideoTrimConfig {
  startSec: number;
  endSec: number;
  speed: VideoTrimSpeed;
  mute: boolean;
}

export interface ImagePrepConfig {
  bwContrast: boolean;
  filmGrain: boolean;
  vignette: boolean;
  frameRadius: boolean;
}

export type PremiereSilenceThresholdDb = -35 | -30 | -25;
export type PremiereMinPauseSec = 0.3 | 0.5 | 0.8;

export interface PremiereXmlConfig {
  silenceThresholdDb: PremiereSilenceThresholdDb;
  minPauseSec: PremiereMinPauseSec;
  xmlUrl?: string;
  xmlFileName?: string;
  xmlContent?: string;
  clipsCount?: number;
  keptDurationSec?: number;
  sourceDurationSec?: number;
  sourceFps?: number;
  workspaceRelPath?: string;
  diskPath?: string;
  errorMessage?: string;
}

export interface CanvasCard {
  id: string;
  cardType: CardType;
  x: number;
  y: number;
  title: string;
  summary: string;
  version: number;
  format: SceneFormat;
  status: CardStatus;
  costRub: number;
  usage: TokenUsage;
  modelId: string;
  modelLabel: string;
  createdAt: string;
  parentId?: string;
  /** Explicit group frame membership (dragging a group only moves members with this ID). */
  groupId?: string;
  errorMessage?: string;
  progressPercent?: number;
  progressStage?: string;

  // Video card fields (can be AI-generated HTML/GSAP scene OR video file .mp4/.mov/.webm)
  videoSourceType?: 'scene' | 'media-video';
  runtime?: 'html-gsap' | 'react-motion';
  code?: string;
  mediaUrl?: string;
  /**
   * Voiceover explicitly bound to this scene with «Привязать к сцене».
   *
   * This is the only *manual* binding: a scene never borrows an audio card on
   * its own, because a random voiceover is worse than a silent render. When the
   * scene has neither this id/path nor a node wire to an audio card, the render
   * produces a clean video track without any audio.
   */
  linkedAudioId?: string;
  /** Disk path of the bound voiceover, kept next to `linkedAudioId` for the renderer. */
  attachedAudioPath?: string;
  /** Multi-track audio timing returned by AI for ffmpeg adelay/amix mixing. */
  audioTracks?: SceneAudioTrackPlacement[];
  /** Custom volume (0..1.5) for embedded Web Audio SFX captured during MP4 render. */
  sfxVolume?: number;

  // File card fields (.xml, .json, .srt, .md, images .png/.jpg)
  fileName?: string;
  fileExt?: string;
  fileSizeBytes?: number;
  workspaceRelPath?: string;
  diskPath?: string;
  fileContent?: string;
  previewImageUrl?: string;
  durationLabel?: string;
  cutsCount?: number;

  // Audio card fields (TTS synthesis or dropped .mp3/.wav/.ogg)
  customName?: string;
  audioUrl?: string;
  audioText?: string;
  voiceId?: string;
  voiceLabel?: string;
  ttsModelId?: string;
  durationSec?: number;
  waveform?: number[];

  // Inheritance Filter ("Контроллер связей") node fields
  filterConfig?: InheritanceFilterConfig;

  // Extended Blueprint nodes
  sequenceConfig?: SequenceConfig;
  styleConfig?: StyleVariablesConfig;
  splitterConfig?: ScriptSplitterConfig;
  duckingConfig?: AudioDuckingConfig;
  generatorConfig?: GeneratorConfig;
  subtitlesConfig?: SubtitlesStyleConfig;
  trimConfig?: VideoTrimConfig;
  imagePrepConfig?: ImagePrepConfig;
  premiereXmlConfig?: PremiereXmlConfig;
  promptConfig?: PromptNodeConfig;
}

export type GroupColor = 'blue' | 'emerald' | 'amber' | 'violet' | 'rose' | 'slate';
export type StickerFont = 'sans' | 'serif' | 'mono';
export type StickerSize = 'sm' | 'md' | 'lg' | 'xl';
export type StickerStyle = 'plain' | 'glass' | 'badge';

export interface CanvasTextSticker {
  id: string;
  x: number;
  y: number;
  width?: number;
  text: string;
  font: StickerFont;
  size: StickerSize;
  style: StickerStyle;
  color: GroupColor;
  /** Explicit group frame membership. */
  groupId?: string;
}

export interface CanvasGroupFrame {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  color: GroupColor;
}

export interface SceneAudioTrackPlacement {
  id: string;
  startSec: number;
  volume?: number;
}

export type PinType = 'exec' | 'audio' | 'image' | 'data';
export type ConnectionColor =
  | 'white'
  | 'orange'
  | 'purple'
  | 'yellow'
  | 'blue'
  | 'emerald'
  | 'amber'
  | 'rose';
export type PortSide = 'left' | 'right';

export interface CanvasConnection {
  id: string;
  fromCardId: string;
  fromSide: PortSide;
  toCardId: string;
  toSide: PortSide;
  color: ConnectionColor;
  label: string;
  /** Strictly typed Blueprint pin kind. */
  pinType?: PinType;
  /** Optional slot IDs for multi-pin nodes (e.g. 'then-0', 'scene-1', 'voice-in', 'music-in'). */
  fromPinId?: string;
  toPinId?: string;
}

export interface CanvasCamera {
  x: number;
  y: number;
  zoom: number; // 0.25 to 2.0
}

export type MessageStatus = 'generating' | 'updated' | 'aborted' | 'error';

export interface GenerationTelemetry {
  promptTokens: number;
  completionTokens: number;
  tokensPerSec: number;
  elapsedSec: number;
  stage?: string;
  progressPercent?: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  status?: MessageStatus;
  modelLabel?: string;
  cardId?: string;
  costRub?: number;
  usage?: TokenUsage;
  thinking?: string;
  telemetry?: GenerationTelemetry;
  attachments?: Array<{
    name: string;
    type: 'image' | 'video' | 'markdown';
    previewUrl?: string;
  }>;
  errorDetail?: string;
}

export interface ChatSession {
  id: string;
  title: string;
  isCustomTitle?: boolean;
  createdAt: string;
  messages: ChatMessage[];
  lastCostRub: number;
  sessionCostRub: number;
}

export interface CanvasTab {
  id: string;
  name: string;
  camera: CanvasCamera;
  cards: CanvasCard[];
  connections: CanvasConnection[];
  textStickers: CanvasTextSticker[];
  groupFrames: CanvasGroupFrame[];
}

export interface PersistedStudioState {
  schemaVersion: number;
  language?: StudioLanguage;
  selectedModelId: string;
  selectedFormat: SceneFormat;
  settings: StudioSettings;
  ttsVoiceSettings?: TtsVoiceSettings;
  camera: CanvasCamera;
  cards: CanvasCard[];
  connections: CanvasConnection[];
  textStickers?: CanvasTextSticker[];
  groupFrames?: CanvasGroupFrame[];
  canvases?: CanvasTab[];
  activeCanvasId?: string;
  chatSessions: ChatSession[];
  activeChatId: string;
  // Legacy fields kept optional for smooth migration
  messages?: ChatMessage[];
  workspaceRules: WorkspaceRule[];
  workspaceFolderName: string;
  workspaceFolderPath: string;
  chatPanelWidth?: number;
  welcomeDismissed?: boolean;
  favoriteNodePresets?: string[];
  lastCostRub?: number;
  sessionCostRub?: number;
}
