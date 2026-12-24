import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HelpCircle, Layers, PanelLeftOpen, Pencil, Plus, Trash2, X } from 'lucide-react';
import { AnimatedModal } from './components/AnimatedModal';
import { ChatPanel } from './components/ChatPanel';
import { getCardPreviewBox } from './components/CanvasCard';
import { ConfirmDeleteChatModal } from './components/ConfirmDeleteChatModal';
import { ConfirmDeleteModal } from './components/ConfirmDeleteModal';
import { FullscreenSceneModal } from './components/FullscreenSceneModal';
import { InfiniteCanvas } from './components/InfiniteCanvas';
import {
  NodeLibraryDrawer,
  type NodeLibraryPresetKind,
} from './components/NodeLibraryDrawer';
import {
  PreRenderAudioMixerModal,
  hasSceneEmbeddedWebAudio,
} from './components/PreRenderAudioMixerModal';
import { QuickStartModal, type ExampleGraphPreset } from './components/QuickStartModal';
import { SettingsModal } from './components/SettingsModal';
import { WelcomeModal } from './components/WelcomeModal';
import { WorkspaceModal } from './components/WorkspaceModal';
import {
  DEFAULT_SETTINGS,
  DEFAULT_TTS_SETTINGS,
  DEFAULT_TTS_VOICE_SETTINGS,
  INITIAL_STARTER_CARDS,
  INITIAL_STARTER_CONNECTIONS,
  calculateCostRub,
  ensureProvidersInSettings,
  findModelBySelectionKey,
  getModelSelectionKey,
  inferProviderLabelFromUrl,
  migrateTtsVoiceSettings,
  resolveTtsCostRub,
  resolveTtsRatePer1kChars,
  resolveVoicePresetLabel,
} from './data/presets';
import {
  WAVEFORM_BAR_COUNT,
  analyzeAudioBufferSource,
  buildFallbackWaveform,
} from './utils/audioWaveform';
import {
  DEFAULT_INHERITANCE_FILTER_CONFIG,
  buildAudioLabelMap,
  getCardSourcePinType,
  getInheritedAssets,
  getPinDefaultColor,
  getPremiereXmlInputs,
  getPromptNodeLinks,
  getSequenceInputs,
  getSplitterInputAudio,
  migrateLegacyAudioBindingsToWires,
  resolveConnectionPinType,
  resolveLinkedAudioCard,
  wouldCreateExecCycle,
} from './utils/linkedAudio';
import {
  DEFAULT_DUCKING_CONFIG,
  DEFAULT_GENERATOR_CONFIG,
  DEFAULT_IMAGE_PREP_CONFIG,
  DEFAULT_PREMIERE_XML_CONFIG,
  DEFAULT_PROMPT_CONFIG,
  DEFAULT_SEQUENCE_CONFIG,
  DEFAULT_SPLITTER_CONFIG,
  DEFAULT_STYLE_CONFIG,
  DEFAULT_SUBTITLES_CONFIG,
  DEFAULT_TRIM_CONFIG,
  splitScriptLocally,
} from './utils/scriptSplitter';
import { I18nProvider, getTranslations } from './i18n';
import { estimateSceneDurationSec, extractDurationSecFromPrompt } from './utils/sceneDuration';
import type {
  AttachmentItem,
  AudioDuckingConfig,
  CanvasCamera,
  CanvasCard,
  CanvasConnection,
  CanvasGroupFrame,
  CanvasTab,
  CanvasTextSticker,
  ChatMessage,
  ChatSession,
  ComposerMode,
  GenerationTelemetry,
  GeneratorConfig,
  GeneratorOutputMode,
  ImagePrepConfig,
  InheritanceFilterConfig,
  PersistedStudioState,
  PremiereXmlConfig,
  PromptNodeConfig,
  SceneAudioTrackPlacement,
  SceneFormat,
  ScriptSplitterConfig,
  SequenceConfig,
  StudioLanguage,
  StudioSettings,
  StyleVariablesConfig,
  SubtitlesStyleConfig,
  TokenUsage,
  TtsVoiceSettings,
  VideoTrimConfig,
  WorkspaceRule,
} from './types/studio';

const STORAGE_KEY = 'crods-ai-live:v4';
const CHAT_PANEL_WIDTH_KEY = 'crods-ai-live:chatPanelWidth';
const WELCOME_DISMISSED_KEY = 'crods-studio:welcomeDismissed';
const CURRENT_SCHEMA_VERSION = 4;
const MAX_UNDO_STEPS = 30;

interface CanvasSnapshot {
  cards: CanvasCard[];
  connections: CanvasConnection[];
  textStickers: CanvasTextSticker[];
  groupFrames: CanvasGroupFrame[];
}

function cloneCanvasSnapshot(snapshot: CanvasSnapshot): CanvasSnapshot {
  return JSON.parse(JSON.stringify(snapshot)) as CanvasSnapshot;
}

function findEnclosingGroupId(
  worldX: number,
  worldY: number,
  frames: CanvasGroupFrame[]
): string | undefined {
  for (let i = frames.length - 1; i >= 0; i--) {
    const f = frames[i];
    if (worldX >= f.x && worldX <= f.x + f.width && worldY >= f.y && worldY <= f.y + f.height) {
      return f.id;
    }
  }
  return undefined;
}

function clampChatPanelWidth(value: unknown, fallback = 33): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(50, Math.max(24, Number(num.toFixed(2))));
}

function pluralRu(count: number, one: string, few: string, many: string): string {
  const mod100 = count % 100;
  const mod10 = count % 10;
  if (mod100 >= 11 && mod100 <= 14) return many;
  if (mod10 === 1) return one;
  if (mod10 >= 2 && mod10 <= 4) return few;
  return many;
}

function resetStuckRenderingCards(cards: CanvasCard[]): { cards: CanvasCard[]; changed: boolean } {
  let changed = false;
  const next = cards.map((c) => {
    const hasValidPreview = Boolean(c.code || c.mediaUrl);
    const hasStaleReloadError = Boolean(
      c.errorMessage && /Прервано при перезагрузке/i.test(c.errorMessage)
    );
    const isStuckRendering = c.status === 'rendering';
    const isErrorWithValidCode = c.status === 'error' && hasValidPreview;

    if (isStuckRendering || isErrorWithValidCode || (hasValidPreview && hasStaleReloadError)) {
      changed = true;
      return {
        ...c,
        status: 'ready' as const,
        progressPercent: undefined,
        progressStage: undefined,
        errorMessage: hasStaleReloadError || isErrorWithValidCode ? undefined : c.errorMessage,
      };
    }
    return c;
  });
  return { cards: next, changed };
}

/** Server-held credentials and tariffs reported by GET /api/config. */
interface ServerConfig {
  hasServerApiKey: boolean;
  apiBaseUrl: string;
  currency: { code: string; label: string };
  hasServerTtsKey: boolean;
  ttsBaseUrl: string;
  ratesPer1kCharsRub?: Record<string, number>;
  defaultRatePer1kCharsRub?: number;
}

const SUPPORTED_CANVAS_EXTS = new Set([
  'mp4',
  'mov',
  'webm',
  'mp3',
  'wav',
  'ogg',
  'm4a',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'xml',
  'json',
  'srt',
  'md',
]);

function formatTime(date = new Date()): string {
  return date.toLocaleTimeString('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function createEmptyChatSession(title = 'New chat'): ChatSession {
  return {
    id: `chat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title,
    isCustomTitle: false,
    createdAt: formatTime(),
    messages: [],
    lastCostRub: 0,
    sessionCostRub: 0,
  };
}

function deriveChatTitle(prompt: string, fallback = 'New chat'): string {
  const compact = prompt.trim().replace(/\s+/g, ' ');
  if (!compact) return fallback;
  return compact.length > 34 ? `${compact.slice(0, 34)}…` : compact;
}

function normalizeLoadedSessions(
  proj?: Partial<PersistedStudioState> | null,
  lang: StudioLanguage = 'en'
): {
  sessions: ChatSession[];
  activeId: string;
} {
  const defaultTitle = lang === 'ru' ? 'Новый чат' : 'New chat';
  if (proj?.chatSessions && proj.chatSessions.length > 0) {
    const cleaned = proj.chatSessions.map((s) => ({
      ...s,
      messages: (s.messages ?? []).map((m) =>
        m.status === 'generating'
          ? {
              ...m,
              status: 'aborted' as const,
              text: lang === 'ru' ? 'Прервано при перезагрузке' : 'Interrupted on reload',
            }
          : m
      ),
      lastCostRub: typeof s.lastCostRub === 'number' ? s.lastCostRub : 0,
      sessionCostRub: typeof s.sessionCostRub === 'number' ? s.sessionCostRub : 0,
    }));
    const validActive =
      proj.activeChatId && cleaned.some((s) => s.id === proj.activeChatId)
        ? proj.activeChatId
        : cleaned[0].id;
    return { sessions: cleaned, activeId: validActive };
  }

  if (proj?.messages && proj.messages.length > 0) {
    const firstUser = proj.messages.find((m) => m.role === 'user');
    const migrated: ChatSession = {
      id: `chat-${Date.now()}`,
      title: firstUser ? deriveChatTitle(firstUser.text, defaultTitle) : defaultTitle,
      isCustomTitle: false,
      createdAt: proj.messages[0]?.timestamp || formatTime(),
      messages: proj.messages,
      lastCostRub: typeof proj.lastCostRub === 'number' ? proj.lastCostRub : 0,
      sessionCostRub: typeof proj.sessionCostRub === 'number' ? proj.sessionCostRub : 0,
    };
    return { sessions: [migrated], activeId: migrated.id };
  }

  const fresh = createEmptyChatSession(defaultTitle);
  return { sessions: [fresh], activeId: fresh.id };
}

function stripCardTransientFields(card: CanvasCard): CanvasCard {
  const { waveform: _waveform, progressPercent: _pp, progressStage: _ps, ...clean } = card;
  return clean as CanvasCard;
}

function sanitizeCanvasTabForSave(tab: CanvasTab): CanvasTab {
  return {
    ...tab,
    cards: Array.isArray(tab.cards) ? tab.cards.map(stripCardTransientFields) : [],
  };
}

function loadInitialLocalState(): Partial<PersistedStudioState> | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedStudioState>;
    if (parsed.schemaVersion !== CURRENT_SCHEMA_VERSION) return null;
    return parsed;
  } catch {
    return null;
  }
}

function getFileExt(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot !== -1 ? name.slice(dot + 1).toLowerCase() : '';
}

function sanitizeBaseName(title: string, fallback: string): string {
  const clean = title
    .toLowerCase()
    .replace(/[^a-zа-яё0-9_-]+/gi, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return clean || fallback;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error(`Не удалось прочитать файл ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error(`Не удалось прочитать файл ${file.name}`));
    reader.readAsText(file, 'utf-8');
  });
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, raw] = dataUrl.includes(',') ? dataUrl.split(',') : ['', dataUrl];
  const mimeMatch = header.match(/data:([^;]+)/);
  const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
  const binary = atob(raw);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([buffer], { type: mime });
}

export default function App() {
  const [isStateLoaded, setIsStateLoaded] = useState<boolean>(false);

  const [splitPercent, setSplitPercent] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(CHAT_PANEL_WIDTH_KEY);
      if (saved !== null) return clampChatPanelWidth(saved, 33);
    } catch {
      // Ignore storage read errors
    }
    return 33;
  });
  const [isResizingSplit, setIsResizingSplit] = useState<boolean>(false);
  const [windowWidth, setWindowWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );

  const [settings, setSettings] = useState<StudioSettings>(() => ensureProvidersInSettings(undefined));
  const activeLang: StudioLanguage = settings.language ?? 'en';
  const t = useMemo(() => getTranslations(activeLang), [activeLang]);
  const tRef = useRef(t);
  tRef.current = t;

  const [composerMode, setComposerMode] = useState<ComposerMode>('media');
  const [ttsVoiceSettings, setTtsVoiceSettings] = useState<TtsVoiceSettings>(
    DEFAULT_TTS_VOICE_SETTINGS
  );

  const [selectedModelId, setSelectedModelId] = useState<string>('');
  const [selectedFormat, setSelectedFormat] = useState<SceneFormat>('9:16');

  const [camera, setCamera] = useState<CanvasCamera>({ x: 40, y: 30, zoom: 0.85 });
  const [cards, setCards] = useState<CanvasCard[]>([]);
  const [connections, setConnections] = useState<CanvasConnection[]>([]);
  const [textStickers, setTextStickers] = useState<CanvasTextSticker[]>([]);
  const [groupFrames, setGroupFrames] = useState<CanvasGroupFrame[]>([]);
  // Keep canvases empty until GET /api/state resolves so a default tab never collides with saved tabs.
  const [canvases, setCanvases] = useState<CanvasTab[]>([]);
  const [activeCanvasId, setActiveCanvasId] = useState<string>('');
  const [editingCanvasTabId, setEditingCanvasTabId] = useState<string | null>(null);
  const [editingCanvasName, setEditingCanvasName] = useState<string>('');
  const [canvasPendingDeleteId, setCanvasPendingDeleteId] = useState<string | null>(null);
  const [attachedAudioIds, setAttachedAudioIds] = useState<string[]>([]);

  const initialEmptyChat = useMemo(() => createEmptyChatSession(), []);
  const [chatSessions, setChatSessions] = useState<ChatSession[]>([initialEmptyChat]);
  const [activeChatId, setActiveChatId] = useState<string>(initialEmptyChat.id);

  const [workspaceRules, setWorkspaceRules] = useState<WorkspaceRule[]>([]);
  const [workspaceFolderName, setWorkspaceFolderName] = useState<string>('');
  const [workspaceFolderPath, setWorkspaceFolderPath] = useState<string>('');
  const dirHandleRef = useRef<FileSystemDirectoryHandle | null>(null);

  const [selectedForEditId, setSelectedForEditId] = useState<string | null>(null);
  const [fullscreenCardId, setFullscreenCardId] = useState<string | null>(null);
  const [cardPendingDelete, setCardPendingDelete] = useState<CanvasCard | null>(null);
  const [bulkPendingDelete, setBulkPendingDelete] = useState<{
    cards: CanvasCard[];
    stickers: CanvasTextSticker[];
  } | null>(null);
  const [bulkConnPendingDelete, setBulkConnPendingDelete] = useState<string[]>([]);
  const [chatPendingDelete, setChatPendingDelete] = useState<ChatSession | null>(null);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [welcomeDismissed, setWelcomeDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(WELCOME_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [workspaceOpen, setWorkspaceOpen] = useState<boolean>(false);
  const [isChatCollapsed, setIsChatCollapsed] = useState<boolean>(false);
  const [isLibraryOpen, setIsLibraryOpen] = useState<boolean>(false);
  const [quickStartOpen, setQuickStartOpen] = useState<boolean>(false);
  const [favoriteNodePresets, setFavoriteNodePresets] = useState<string[]>([]);
  const [promptProgressById, setPromptProgressById] = useState<
    Record<string, { current: number; total: number }>
  >({});
  const [splittingAudioCardIds, setSplittingAudioCardIds] = useState<Record<string, boolean>>({});
  const [transcribingCardIds, setTranscribingCardIds] = useState<Record<string, boolean>>({});
  const [mixerPendingCardId, setMixerPendingCardId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [isFixing, setIsFixing] = useState<boolean>(false);
  const [serverConfig, setServerConfig] = useState<ServerConfig | null>(null);
  const [serverConfigChecked, setServerConfigChecked] = useState<boolean>(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const renderControllersRef = useRef<Record<string, AbortController>>({});
  const promptAbortControllersRef = useRef<Record<string, AbortController>>({});
  const cameraAnimRef = useRef<number | null>(null);
  const hasHydratedBackendRef = useRef<boolean>(false);
  const allowServerSaveRef = useRef<boolean>(false);
  const skipNextSaveRef = useRef<boolean>(false);
  const isCanvasInteractingRef = useRef<boolean>(false);
  const autosaveTimerRef = useRef<number | null>(null);
  const pendingAutosavePayloadRef = useRef<PersistedStudioState | null>(null);
  const pendingUploadsRef = useRef<
    Record<
      string,
      Promise<{ diskPath?: string; workspaceRelPath?: string; mediaUrl?: string; fileName?: string } | undefined>
    >
  >({});
  const appliedConfigFallbackRef = useRef<boolean>(false);
  const undoStacksRef = useRef<Record<string, CanvasSnapshot[]>>({});
  const redoStacksRef = useRef<Record<string, CanvasSnapshot[]>>({});
  const lastDragUndoAtRef = useRef<number>(0);
  const clipboardRef = useRef<{
    cards: CanvasCard[];
    stickers: CanvasTextSticker[];
    connections: CanvasConnection[];
    pasteCount: number;
  } | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((curr) => (curr === msg ? null : curr)), 2600);
  }, []);

  // Pull server-side (.env) credential presence and default endpoints.
  useEffect(() => {
    let cancelled = false;
    fetch('/api/config', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((cfg: ServerConfig | null) => {
        if (cancelled || !cfg) return;
        setServerConfig(cfg);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setServerConfigChecked(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Apply server default endpoints ONLY after server studio_state.json has hydrated,
  // and only when the user has not already configured their own providers/endpoints.
  useEffect(() => {
    if (!isStateLoaded || !serverConfig || appliedConfigFallbackRef.current) return;
    appliedConfigFallbackRef.current = true;
    setSettings((prev) => {
      const normalized = ensureProvidersInSettings(prev);
      const nextTts = {
        ...DEFAULT_TTS_SETTINGS,
        ...(normalized.tts ?? {}),
      };

      const prevProviders = normalized.providers ?? [];
      const hasMultipleProviders = prevProviders.length > 1;
      const firstProvider = prevProviders[0];
      const hasUserCustomBase = Boolean(
        firstProvider &&
          (firstProvider.apiBaseUrl ?? '').trim() &&
          (firstProvider.apiBaseUrl ?? '').trim() !== DEFAULT_SETTINGS.apiBaseUrl
      );
      const hasUserModelsOrKey = Boolean(
        firstProvider &&
          ((firstProvider.apiKey ?? '').trim() || firstProvider.models.length > 0)
      );

      let nextProviders = prevProviders;
      let nextApiBase = normalized.apiBaseUrl;
      let nextCurrency = normalized.currency ?? serverConfig.currency;
      let changed = false;

      if (!hasMultipleProviders && !hasUserCustomBase && !hasUserModelsOrKey && serverConfig.apiBaseUrl) {
        const resolvedUrl = serverConfig.apiBaseUrl;
        if (resolvedUrl !== firstProvider?.apiBaseUrl || !firstProvider?.currency) {
          changed = true;
          nextApiBase = resolvedUrl;
          nextCurrency = serverConfig.currency;
          nextProviders = prevProviders.map((p, idx) =>
            idx === 0
              ? {
                  ...p,
                  apiBaseUrl: resolvedUrl,
                  name: p.name || inferProviderLabelFromUrl(resolvedUrl),
                  currency: p.currency ?? serverConfig.currency,
                }
              : p
          );
        }
      }

      const prevTtsBase = (nextTts.apiBaseUrl ?? '').trim();
      const keepTtsBase =
        Boolean(prevTtsBase) && prevTtsBase !== DEFAULT_TTS_SETTINGS.apiBaseUrl;
      const resolvedTtsBase = keepTtsBase ? nextTts.apiBaseUrl : serverConfig.ttsBaseUrl;
      if (resolvedTtsBase !== nextTts.apiBaseUrl) {
        changed = true;
      }

      if (!changed) return prev;
      return {
        ...normalized,
        apiBaseUrl: nextApiBase,
        currency: nextCurrency,
        providers: nextProviders,
        tts: {
          ...nextTts,
          apiBaseUrl: resolvedTtsBase,
        },
      };
    });
  }, [isStateLoaded, serverConfig]);

  // Apply a complete studio state object (either from server studio_state.json or first-launch migration)
  const applyHydratedState = useCallback((proj: Partial<PersistedStudioState>) => {
    const hydratedLang: StudioLanguage =
      proj.language === 'ru' || proj.settings?.language === 'ru' ? 'ru' : 'en';
    const nextSettings = ensureProvidersInSettings(
      proj.settings
        ? ({
            ...proj.settings,
            language: hydratedLang,
          } as StudioSettings & {
            routerAiKey?: string;
            routerAiEndpoint?: string;
          })
        : ({ language: hydratedLang } as StudioSettings)
    );
    setSettings(nextSettings);

    const defaultTabName = hydratedLang === 'ru' ? 'Холст 1' : 'Canvas 1';
    if (Array.isArray(proj.canvases) && proj.canvases.length > 0) {
      const normalizedTabs: CanvasTab[] = proj.canvases.map((tab, idx) => {
        const tabReset = resetStuckRenderingCards(Array.isArray(tab.cards) ? tab.cards : []);
        const tabMigrated = migrateLegacyAudioBindingsToWires(
          tabReset.cards,
          Array.isArray(tab.connections) ? tab.connections : []
        );
        const migratedPromptCards = tabMigrated.cards.map((c) => {
          if (c.cardType !== 'prompt') return c;
          const legacyCfg = c.promptConfig ?? DEFAULT_PROMPT_CONFIG;
          return {
            ...c,
            cardType: 'generator' as const,
            generatorConfig: {
              ...DEFAULT_GENERATOR_CONFIG,
              promptText: legacyCfg.promptText ?? '',
              pipelineMode: legacyCfg.mode ?? 'sequential',
              autoRenderSequence: Boolean(legacyCfg.autoRenderSequence),
            },
          };
        });
        return {
          id: typeof tab.id === 'string' && tab.id ? tab.id : `canvas-${idx + 1}`,
          name:
            typeof tab.name === 'string' && tab.name.trim()
              ? tab.name.trim()
              : hydratedLang === 'ru'
              ? `Холст ${idx + 1}`
              : `Canvas ${idx + 1}`,
          camera: tab.camera ?? { x: 40, y: 30, zoom: 0.85 },
          cards: migratedPromptCards,
          connections: tabMigrated.connections,
          textStickers: Array.isArray(tab.textStickers) ? tab.textStickers : [],
          groupFrames: Array.isArray(tab.groupFrames) ? tab.groupFrames : [],
        };
      });
      const activeTab =
        normalizedTabs.find((tab) => tab.id === proj.activeCanvasId) ?? normalizedTabs[0];
      setCanvases(normalizedTabs);
      setActiveCanvasId(activeTab.id);
      setCards(activeTab.cards);
      setConnections(activeTab.connections);
      setTextStickers(activeTab.textStickers);
      setGroupFrames(activeTab.groupFrames);
      setCamera(activeTab.camera);
    } else {
      const resetResult = resetStuckRenderingCards(
        Array.isArray(proj.cards) ? proj.cards : INITIAL_STARTER_CARDS
      );
      const migrated = migrateLegacyAudioBindingsToWires(
        resetResult.cards,
        Array.isArray(proj.connections) ? proj.connections : INITIAL_STARTER_CONNECTIONS
      );
      const nextStickers = Array.isArray(proj.textStickers) ? proj.textStickers : [];
      const nextGroups = Array.isArray(proj.groupFrames) ? proj.groupFrames : [];
      const nextCam = proj.camera ?? { x: 40, y: 30, zoom: 0.85 };
      const initialTab: CanvasTab = {
        id: 'canvas-1',
        name: defaultTabName,
        camera: nextCam,
        cards: migrated.cards,
        connections: migrated.connections,
        textStickers: nextStickers,
        groupFrames: nextGroups,
      };
      setCanvases([initialTab]);
      setActiveCanvasId(initialTab.id);
      setCards(initialTab.cards);
      setConnections(initialTab.connections);
      setTextStickers(initialTab.textStickers);
      setGroupFrames(initialTab.groupFrames);
      setCamera(initialTab.camera);
    }
    undoStacksRef.current = {};
    redoStacksRef.current = {};

    if (typeof proj.chatPanelWidth === 'number') {
      setSplitPercent(clampChatPanelWidth(proj.chatPanelWidth, 33));
    }

    const normalizedChats = normalizeLoadedSessions(proj, hydratedLang);
    setChatSessions(normalizedChats.sessions);
    setActiveChatId(normalizedChats.activeId);

    if (proj.ttsVoiceSettings) {
      setTtsVoiceSettings(migrateTtsVoiceSettings(proj.ttsVoiceSettings));
    }

    const enabledModels = nextSettings.models.filter((m) => m.enabled);
    if (enabledModels.length > 0) {
      const matched =
        typeof proj.selectedModelId === 'string' && proj.selectedModelId
          ? findModelBySelectionKey(enabledModels, proj.selectedModelId)
          : undefined;
      setSelectedModelId(getModelSelectionKey(matched ?? enabledModels[0]));
    } else {
      setSelectedModelId(typeof proj.selectedModelId === 'string' ? proj.selectedModelId : '');
    }

    if (proj.selectedFormat) setSelectedFormat(proj.selectedFormat);
    setWorkspaceRules(Array.isArray(proj.workspaceRules) ? proj.workspaceRules : []);
    setWorkspaceFolderName(proj.workspaceFolderName ?? '');
    setWorkspaceFolderPath(proj.workspaceFolderPath ?? '');
    if (typeof proj.welcomeDismissed === 'boolean') {
      setWelcomeDismissed(proj.welcomeDismissed);
    }
    setFavoriteNodePresets(
      Array.isArray(proj.favoriteNodePresets)
        ? proj.favoriteNodePresets.filter((x): x is string => typeof x === 'string')
        : []
    );
  }, []);

  const initDefaultFirstCanvas = useCallback((lang: StudioLanguage) => {
    const initialTab: CanvasTab = {
      id: 'canvas-1',
      name: lang === 'ru' ? 'Холст 1' : 'Canvas 1',
      camera: { x: 40, y: 30, zoom: 0.85 },
      cards: INITIAL_STARTER_CARDS,
      connections: INITIAL_STARTER_CONNECTIONS,
      textStickers: [],
      groupFrames: [],
    };
    setCanvases((prev) => (prev.length > 0 ? prev : [initialTab]));
    setActiveCanvasId((prev) => prev || initialTab.id);
    setCards((prev) => (prev.length > 0 ? prev : initialTab.cards));
    setConnections((prev) => (prev.length > 0 ? prev : initialTab.connections));
    setTextStickers((prev) => (prev.length > 0 ? prev : initialTab.textStickers));
    setGroupFrames((prev) => (prev.length > 0 ? prev : initialTab.groupFrames));
    setCamera(initialTab.camera);
  }, []);

  // Single Source of Truth hydration: ALWAYS wait for GET /api/state first.
  // Create the default first canvas ONLY when the server returned 0 canvases.
  useEffect(() => {
    if (hasHydratedBackendRef.current) return;
    hasHydratedBackendRef.current = true;

    let cancelled = false;
    fetch('/api/state', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as {
          project?: Partial<PersistedStudioState> | null;
          exists?: boolean;
        };
      })
      .then((data) => {
        if (cancelled) return;
        const proj = data?.project ?? null;
        const fileExists = Boolean(data?.exists);

        if (proj) {
          // Server file exists and is authoritative — never let stale localStorage override it
          applyHydratedState(proj);
          skipNextSaveRef.current = true;
          allowServerSaveRef.current = true;
          return;
        }

        if (fileExists) {
          // File exists on disk but could not be parsed: keep it safe and load backup read-only
          const backup = loadInitialLocalState();
          if (backup) {
            applyHydratedState(backup);
          } else {
            initDefaultFirstCanvas('en');
          }
          skipNextSaveRef.current = true;
          allowServerSaveRef.current = false;
          showToast(tRef.current.toasts.corruptedBackupLoaded);
          return;
        }

        // First launch (no data/studio_state.json yet): migrate from localStorage once if available
        const legacyLocal = loadInitialLocalState();
        if (legacyLocal) {
          applyHydratedState(legacyLocal);
          skipNextSaveRef.current = false; // Persist migrated data to data/studio_state.json immediately
        } else {
          initDefaultFirstCanvas('en');
          skipNextSaveRef.current = true; // Avoid creating an empty file until first edit
        }
        allowServerSaveRef.current = true;
      })
      .catch(() => {
        if (cancelled) return;
        const backup = loadInitialLocalState();
        if (backup) {
          applyHydratedState(backup);
        } else {
          initDefaultFirstCanvas('en');
        }
        skipNextSaveRef.current = true;
        allowServerSaveRef.current = false; // Never overwrite server state when we couldn't read it
        showToast(tRef.current.toasts.serverUnreachableBackup);
      })
      .finally(() => {
        if (!cancelled) {
          setIsStateLoaded(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [applyHydratedState, initDefaultFirstCanvas, showToast]);

  // Sync global performance mode class on <body> with Settings toggle
  useEffect(() => {
    document.body.classList.toggle('perf-mode', settings.uiEffectsEnabled === false);
  }, [settings.uiEffectsEnabled]);

  const flushScheduledAutosave = useCallback(() => {
    if (autosaveTimerRef.current !== null) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    const payload = pendingAutosavePayloadRef.current;
    if (!payload) return;

    // Defer serialization and network save while dragging, panning, or zooming.
    if (isCanvasInteractingRef.current) {
      autosaveTimerRef.current = window.setTimeout(flushScheduledAutosave, 1500);
      return;
    }

    pendingAutosavePayloadRef.current = null;

    let serialized: string;
    try {
      serialized = JSON.stringify(payload);
    } catch {
      return;
    }

    try {
      localStorage.setItem(STORAGE_KEY, serialized);
    } catch {
      // Ignore quota errors (e.g. large dropped video DataURLs still save to server)
    }

    if (!allowServerSaveRef.current) return;

    fetch('/api/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: serialized,
    }).catch(() => {});
  }, []);

  const scheduleAutosave = useCallback(
    (payload?: PersistedStudioState) => {
      if (payload) {
        pendingAutosavePayloadRef.current = payload;
      }
      if (!pendingAutosavePayloadRef.current) return;
      if (autosaveTimerRef.current !== null) {
        window.clearTimeout(autosaveTimerRef.current);
      }
      autosaveTimerRef.current = window.setTimeout(flushScheduledAutosave, 1500);
    },
    [flushScheduledAutosave]
  );

  const handleCanvasInteractionChange = useCallback(
    (active: boolean) => {
      isCanvasInteractingRef.current = active;
      if (active) {
        if (autosaveTimerRef.current !== null) {
          window.clearTimeout(autosaveTimerRef.current);
          autosaveTimerRef.current = null;
        }
      } else if (pendingAutosavePayloadRef.current) {
        scheduleAutosave();
      }
    },
    [scheduleAutosave]
  );

  useEffect(() => {
    return () => {
      if (autosaveTimerRef.current !== null) {
        window.clearTimeout(autosaveTimerRef.current);
      }
    };
  }, []);

  // Auto-save state to server data/studio_state.json (1500ms debounce, zero JSON.stringify during drag/pan/zoom).
  // Strips transient/cached fields (waveform arrays, progress flags) and avoids duplicating active canvas HTML.
  useEffect(() => {
    if (!isStateLoaded || canvases.length === 0 || !activeCanvasId) return;
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }

    const normalizedSettings = ensureProvidersInSettings(settings);
    const hasActiveTab = canvases.some((c) => c.id === activeCanvasId);
    const targetTabId = hasActiveTab ? activeCanvasId : canvases[0].id;
    const liveTabSnapshot: CanvasTab = {
      id: targetTabId,
      name:
        canvases.find((c) => c.id === targetTabId)?.name ??
        (normalizedSettings.language === 'ru' ? 'Холст 1' : 'Canvas 1'),
      camera,
      cards,
      connections,
      textStickers,
      groupFrames,
    };
    const syncedCanvases = canvases
      .map((c) => (c.id === targetTabId ? liveTabSnapshot : c))
      .map(sanitizeCanvasTabForSave);

    // Avoid duplicating active canvas cards/HTML at both top level and inside `canvases`.
    const stateToSave: PersistedStudioState = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      selectedModelId,
      selectedFormat,
      language: normalizedSettings.language ?? 'en',
      settings: normalizedSettings,
      ttsVoiceSettings,
      camera,
      cards: [],
      connections: [],
      textStickers: [],
      groupFrames: [],
      canvases: syncedCanvases,
      activeCanvasId: targetTabId,
      chatSessions,
      activeChatId,
      workspaceRules,
      workspaceFolderName,
      workspaceFolderPath,
      chatPanelWidth: splitPercent,
      welcomeDismissed,
      favoriteNodePresets,
    };

    scheduleAutosave(stateToSave);
  }, [
    activeCanvasId,
    activeChatId,
    camera,
    canvases,
    cards,
    chatSessions,
    connections,
    favoriteNodePresets,
    groupFrames,
    isStateLoaded,
    scheduleAutosave,
    selectedFormat,
    selectedModelId,
    settings,
    splitPercent,
    textStickers,
    ttsVoiceSettings,
    welcomeDismissed,
    workspaceFolderName,
    workspaceFolderPath,
    workspaceRules,
  ]);

  // Keep selectedModelId synchronized with enabled models (using composite providerId::modelId key)
  useEffect(() => {
    if (!isStateLoaded) return;
    const active = settings.models.filter((m) => m.enabled);
    if (active.length === 0) {
      if (selectedModelId !== '') setSelectedModelId('');
      return;
    }
    const matched = findModelBySelectionKey(active, selectedModelId);
    const targetKey = getModelSelectionKey(matched ?? active[0]);
    if (selectedModelId !== targetKey) {
      setSelectedModelId(targetKey);
    }
  }, [isStateLoaded, selectedModelId, settings.models]);

  // Split resize
  useEffect(() => {
    if (!isResizingSplit) return;
    const handleMove = (e: PointerEvent) => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const rawPct = ((e.clientX - rect.left) / rect.width) * 100;
      const nextWidth = clampChatPanelWidth(rawPct, 33);
      setSplitPercent(nextWidth);
      try {
        localStorage.setItem(CHAT_PANEL_WIDTH_KEY, String(nextWidth));
      } catch {
        // Ignore storage write errors
      }
    };
    const handleUp = () => setIsResizingSplit(false);
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [isResizingSplit]);

  useEffect(() => {
    const updateWidth = () => {
      const nextW = containerRef.current?.clientWidth || window.innerWidth;
      if (nextW > 0) setWindowWidth(nextW);
    };
    updateWidth();
    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, []);

  const chatOverlayWidthPx = useMemo(() => {
    if (isChatCollapsed) return 0;
    if (windowWidth >= 1200) {
      return Math.round((windowWidth * splitPercent) / 100);
    }
    if (windowWidth < 640) {
      return Math.min(Math.round(windowWidth * 0.92), 360);
    }
    return Math.min(360, Math.max(270, Math.round(windowWidth * 0.24)));
  }, [isChatCollapsed, splitPercent, windowWidth]);

  const libraryPanelWidthPx = useMemo(
    () =>
      Math.min(
        windowWidth - 16,
        windowWidth < 1200
          ? Math.min(360, Math.max(300, Math.round(windowWidth * 0.36)))
          : Math.min(420, Math.max(360, Math.round(windowWidth * 0.28)))
      ),
    [windowWidth]
  );

  const libraryOverlayWidthPx = isLibraryOpen ? libraryPanelWidthPx : 0;

  useEffect(() => {
    if (windowWidth < 1150 && isLibraryOpen && !isChatCollapsed) {
      setIsChatCollapsed(true);
    }
  }, [windowWidth, isLibraryOpen, isChatCollapsed]);

  const handleOpenLibrary = useCallback(() => {
    if (windowWidth < 1150) {
      setIsChatCollapsed(true);
    }
    setIsLibraryOpen(true);
  }, [windowWidth]);

  const handleExpandChat = useCallback(() => {
    if (windowWidth < 1150) {
      setIsLibraryOpen(false);
    }
    setIsChatCollapsed(false);
  }, [windowWidth]);

  const computeNextCardPosition = useCallback(
    (
      format: SceneFormat,
      parentCard?: CanvasCard | null,
      overrideCardType?: CanvasCard['cardType']
    ): { x: number; y: number } => {
      if (parentCard) {
        if (parentCard.cardType === 'generator') {
          return { x: parentCard.x + 420, y: parentCard.y };
        }
        const parentBox = getCardPreviewBox(parentCard.format, parentCard.cardType);
        return { x: parentCard.x + parentBox.width + 72, y: parentCard.y };
      }
      const rect = containerRef.current?.getBoundingClientRect();
      const viewW = rect?.width ?? windowWidth;
      const viewH = rect?.height ?? 800;
      const safeLeft = Math.min(chatOverlayWidthPx, Math.max(0, viewW - 240));
      const safeRight = Math.min(libraryOverlayWidthPx, Math.max(0, viewW - safeLeft - 200));
      const screenCenterX = safeLeft + Math.max(120, viewW - safeLeft - safeRight) / 2;
      const screenCenterY = viewH / 2;
      const worldCenterX = (screenCenterX - camera.x) / camera.zoom;
      const worldCenterY = (screenCenterY - camera.y) / camera.zoom;
      const nextBox = getCardPreviewBox(format, overrideCardType ?? 'video');
      const totalH = 42 + nextBox.height + (overrideCardType === 'file' ? 44 : 72);
      let x = Math.round(worldCenterX - nextBox.width / 2);
      let y = Math.round(worldCenterY - totalH / 2);
      for (let i = 0; i < 25; i++) {
        const overlaps = cards.some((c) => Math.abs(c.x - x) < 28 && Math.abs(c.y - y) < 28);
        if (!overlaps) break;
        x += 30;
        y += 30;
      }
      return { x, y };
    },
    [camera.x, camera.y, camera.zoom, cards, chatOverlayWidthPx, libraryOverlayWidthPx, windowWidth]
  );

  const saveFileToWorkspace = useCallback(
    async (
      fileName: string,
      content: string,
      options?: { isBase64?: boolean; remoteUrl?: string; rawFile?: File; subDir?: string }
    ): Promise<{ relPath: string; diskPath?: string } | undefined> => {
      const safeName = fileName.replace(/[\\/]/g, '_');
      const subDir = options?.subDir?.replace(/[^a-zA-Z0-9_-]/g, '') || '';
      const relPath = subDir ? `${subDir}/${safeName}` : safeName;

      if (dirHandleRef.current) {
        try {
          const targetDir = subDir
            ? await dirHandleRef.current.getDirectoryHandle(subDir, { create: true })
            : dirHandleRef.current;
          const fh = await targetDir.getFileHandle(safeName, { create: true });
          const writable = await fh.createWritable();
          if (options?.rawFile) {
            await writable.write(options.rawFile);
          } else if (options?.remoteUrl && /^(https?:\/\/|\/)/i.test(options.remoteUrl)) {
            const resp = await fetch(options.remoteUrl);
            const blob = await resp.blob();
            await writable.write(blob);
          } else if (options?.isBase64) {
            await writable.write(dataUrlToBlob(content));
          } else {
            await writable.write(content);
          }
          await writable.close();
          return { relPath };
        } catch {
          // Fall through to backend save
        }
      }

      if (workspaceFolderPath) {
        try {
          let payloadContent = content;
          let payloadBase64 = Boolean(options?.isBase64);

          if (options?.rawFile && !payloadContent) {
            const ext = getFileExt(safeName);
            const isBinary = ['mp4', 'mov', 'webm', 'mp3', 'wav', 'ogg', 'm4a', 'png', 'jpg', 'jpeg', 'webp'].includes(ext);
            if (isBinary) {
              payloadContent = await readFileAsDataUrl(options.rawFile);
              payloadBase64 = true;
            } else {
              payloadContent = await readFileAsText(options.rawFile);
              payloadBase64 = false;
            }
          }

          const res = await fetch('/api/workspace/save-file', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              folderPath: workspaceFolderPath,
              fileName: safeName,
              subDir: subDir || undefined,
              content: payloadContent,
              isBase64: payloadBase64,
              remoteUrl: options?.remoteUrl,
            }),
          });
          if (res.ok) {
            const data = (await res.json()) as {
              relPath?: string;
              diskPath?: string;
              savedPath?: string;
            };
            return {
              relPath: data.relPath || relPath,
              diskPath: data.diskPath || data.savedPath,
            };
          }
        } catch {
          // Ignore backend write error
        }
      }

      return undefined;
    },
    [workspaceFolderPath]
  );

  const handleOpenFolder = useCallback(
    async (card: CanvasCard) => {
      try {
        const res = await fetch('/api/open-folder', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            filePath: card.diskPath,
            workspaceFolderPath: workspaceFolderPath || undefined,
            relPath: card.workspaceRelPath,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
        if (!res.ok || !data.ok) {
          showToast(data.error || tRef.current.toasts.openFolderError);
          return;
        }
        showToast(
          card.workspaceRelPath
            ? tRef.current.toasts.folderOpenedPath(card.workspaceRelPath)
            : tRef.current.toasts.folderOpened
        );
      } catch {
        showToast(tRef.current.toasts.localServerError);
      }
    },
    [showToast, workspaceFolderPath]
  );

  const handleSaveReferenceFile = useCallback(
    async (file: File): Promise<{ relPath: string; diskPath?: string } | undefined> => {
      if (!dirHandleRef.current && !workspaceFolderPath) return undefined;
      const saved = await saveFileToWorkspace(file.name, '', { rawFile: file, subDir: 'output' });
      if (saved?.relPath) {
        showToast(tRef.current.toasts.refSaved(saved.relPath));
      }
      return saved;
    },
    [saveFileToWorkspace, showToast, workspaceFolderPath]
  );

  const handleDropFilesOnCanvas = useCallback(
    async (files: File[], worldX: number, worldY: number) => {
      const currT = tRef.current;
      const validFiles = files.filter((f) => SUPPORTED_CANVAS_EXTS.has(getFileExt(f.name)));
      if (validFiles.length === 0) {
        showToast(currT.toasts.unsupportedExts);
        return;
      }

      const nowStr = formatTime();
      const createdCards: CanvasCard[] = [];
      let savedCount = 0;

      for (let idx = 0; idx < validFiles.length; idx++) {
        const file = validFiles[idx];
        const ext = getFileExt(file.name);
        const isVideo = ext === 'mp4' || ext === 'mov' || ext === 'webm';
        const isAudio = ext === 'mp3' || ext === 'wav' || ext === 'ogg' || ext === 'm4a';
        const isImage = ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'webp';

        const cardId = `drop-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
        const x = Math.round(worldX + idx * 48);
        const y = Math.round(worldY + idx * 48);

        const uploadRawMediaToServer = async (
          rawFile: File,
          kind: 'video' | 'audio' | 'image' | 'file'
        ): Promise<{ diskPath?: string; workspaceRelPath?: string; mediaUrl?: string; fileName?: string } | undefined> => {
          try {
            const resp = await fetch(
              `/api/media/upload?name=${encodeURIComponent(rawFile.name)}&kind=${encodeURIComponent(kind)}`,
              {
                method: 'POST',
                headers: { 'Content-Type': rawFile.type || 'application/octet-stream' },
                body: rawFile,
              }
            );
            const data = (await resp.json().catch(() => ({}))) as {
              ok?: boolean;
              url?: string;
              mediaUrl?: string;
              diskPath?: string;
              workspaceRelPath?: string;
              fileName?: string;
            };
            if (!resp.ok || !data.ok) return undefined;
            return {
              diskPath: data.diskPath,
              workspaceRelPath: data.workspaceRelPath,
              mediaUrl: data.mediaUrl || data.url,
              fileName: data.fileName,
            };
          } catch {
            return undefined;
          }
        };

        const patchUploadedCardMeta = (
          targetCardId: string,
          kind: 'video' | 'audio' | 'image',
          uploaded: { diskPath?: string; workspaceRelPath?: string; mediaUrl?: string; fileName?: string },
          blobUrlToRevoke?: string
        ) => {
          const applyPatch = (c: CanvasCard): CanvasCard => {
            if (c.id !== targetCardId) return c;
            const next: CanvasCard = {
              ...c,
              diskPath: uploaded.diskPath || c.diskPath,
              workspaceRelPath: uploaded.workspaceRelPath || c.workspaceRelPath,
              fileName: uploaded.fileName || c.fileName,
            };
            if (uploaded.mediaUrl) {
              if (kind === 'video') next.mediaUrl = uploaded.mediaUrl;
              else if (kind === 'audio') next.audioUrl = uploaded.mediaUrl;
              else if (kind === 'image') next.previewImageUrl = uploaded.mediaUrl;
            }
            return next;
          };
          setCards((prev) => prev.map(applyPatch));
          setCanvases((prev) =>
            prev.map((tab) => ({ ...tab, cards: tab.cards.map(applyPatch) }))
          );
          if (blobUrlToRevoke && blobUrlToRevoke.startsWith('blob:') && uploaded.mediaUrl) {
            window.setTimeout(() => {
              try {
                URL.revokeObjectURL(blobUrlToRevoke);
              } catch {
                // ignore
              }
            }, 1500);
          }
        };

        if (isAudio) {
          const arrayBuf = await file.arrayBuffer();
          const analyzed = await analyzeAudioBufferSource(arrayBuf, WAVEFORM_BAR_COUNT);
          const hasCustomWorkspace = Boolean(dirHandleRef.current || workspaceFolderPath);
          let saved: { relPath: string; diskPath?: string } | undefined;
          let initialAudioUrl = URL.createObjectURL(file);

          if (hasCustomWorkspace) {
            const dataUrl = await readFileAsDataUrl(file);
            saved = await saveFileToWorkspace(file.name, dataUrl, {
              isBase64: true,
              rawFile: file,
              subDir: 'output',
            });
            if (saved) savedCount++;
            initialAudioUrl = dataUrl;
          }

          if (!saved?.diskPath) {
            const tempBlob = initialAudioUrl.startsWith('blob:') ? initialAudioUrl : undefined;
            const uploadPromise = uploadRawMediaToServer(file, 'audio').then((uploaded) => {
              delete pendingUploadsRef.current[cardId];
              if (uploaded) {
                patchUploadedCardMeta(cardId, 'audio', uploaded, tempBlob);
              }
              return uploaded;
            });
            pendingUploadsRef.current[cardId] = uploadPromise;
            savedCount++;
          }

          createdCards.push({
            id: cardId,
            cardType: 'audio',
            x,
            y,
            title: file.name,
            summary: currT.cards.audioTrackFallback,
            version: 1,
            format: selectedFormat,
            status: 'ready',
            costRub: 0,
            usage: { prompt_tokens: 0, completion_tokens: 0, cached_tokens: 0 },
            modelId: 'local-audio',
            modelLabel: currT.toasts.localAudioLabel,
            createdAt: nowStr,
            audioUrl: initialAudioUrl,
            voiceLabel: currT.toasts.localFileLabel,
            durationSec: analyzed?.durationSec ?? 0,
            waveform: analyzed?.waveform ?? buildFallbackWaveform(file.name, WAVEFORM_BAR_COUNT),
            fileName: file.name,
            fileExt: ext,
            fileSizeBytes: file.size,
            workspaceRelPath: saved?.relPath,
            diskPath: saved?.diskPath,
          });
        } else if (isVideo) {
          const hasCustomWorkspace = Boolean(dirHandleRef.current || workspaceFolderPath);
          let saved: { relPath: string; diskPath?: string } | undefined;
          const previewBlobUrl = URL.createObjectURL(file);

          if (hasCustomWorkspace) {
            saved = await saveFileToWorkspace(file.name, '', {
              isBase64: true,
              rawFile: file,
              subDir: 'output',
            });
            if (saved) savedCount++;
          }

          if (!saved?.diskPath) {
            const uploadPromise = uploadRawMediaToServer(file, 'video').then((uploaded) => {
              delete pendingUploadsRef.current[cardId];
              if (uploaded) {
                patchUploadedCardMeta(cardId, 'video', uploaded, previewBlobUrl);
              }
              return uploaded;
            });
            pendingUploadsRef.current[cardId] = uploadPromise;
            savedCount++;
          }

          createdCards.push({
            id: cardId,
            cardType: 'video',
            videoSourceType: 'media-video',
            x,
            y,
            title: file.name,
            summary: currT.toasts.videoInWorkspaceSummary,
            version: 1,
            format: selectedFormat,
            status: 'ready',
            costRub: 0,
            usage: { prompt_tokens: 0, completion_tokens: 0, cached_tokens: 0 },
            modelId: 'local-file',
            modelLabel: currT.toasts.localFileLabel,
            createdAt: nowStr,
            mediaUrl: previewBlobUrl,
            fileName: file.name,
            fileExt: ext,
            fileSizeBytes: file.size,
            workspaceRelPath: saved?.relPath,
            diskPath: saved?.diskPath,
          });
        } else if (isImage) {
          const hasCustomWorkspace = Boolean(dirHandleRef.current || workspaceFolderPath);
          let saved: { relPath: string; diskPath?: string } | undefined;
          const previewBlobUrl = URL.createObjectURL(file);

          if (hasCustomWorkspace) {
            const dataUrl = await readFileAsDataUrl(file);
            saved = await saveFileToWorkspace(file.name, dataUrl, {
              isBase64: true,
              rawFile: file,
              subDir: 'output',
            });
            if (saved) savedCount++;
          }

          if (!saved?.diskPath) {
            const uploadPromise = uploadRawMediaToServer(file, 'image').then((uploaded) => {
              delete pendingUploadsRef.current[cardId];
              if (uploaded) {
                patchUploadedCardMeta(cardId, 'image', uploaded, previewBlobUrl);
              }
              return uploaded;
            });
            pendingUploadsRef.current[cardId] = uploadPromise;
            savedCount++;
          }

          createdCards.push({
            id: cardId,
            cardType: 'file',
            x,
            y,
            title: file.name,
            summary: currT.toasts.imageSummary,
            version: 1,
            format: selectedFormat,
            status: 'ready',
            costRub: 0,
            usage: { prompt_tokens: 0, completion_tokens: 0, cached_tokens: 0 },
            modelId: 'local-file',
            modelLabel: currT.toasts.localFileLabel,
            createdAt: nowStr,
            previewImageUrl: previewBlobUrl,
            fileName: file.name,
            fileExt: ext,
            fileSizeBytes: file.size,
            workspaceRelPath: saved?.relPath,
            diskPath: saved?.diskPath,
          });
        } else {
          const textContent = await readFileAsText(file);
          const saved = await saveFileToWorkspace(file.name, textContent, {
            rawFile: file,
            subDir: 'output',
          });
          if (saved) savedCount++;

          let cutsCount: number | undefined;
          if (ext === 'xml') {
            const matches = textContent.match(/<clipitem\b/gi);
            if (matches && matches.length > 0) cutsCount = matches.length;
          } else if (ext === 'srt') {
            const blocks = textContent.trim().split(/\r?\n\r?\n/);
            if (blocks.length > 0) cutsCount = blocks.length;
          }

          createdCards.push({
            id: cardId,
            cardType: 'file',
            x,
            y,
            title: file.name,
            summary: currT.toasts.fileExtSummary(ext),
            version: 1,
            format: selectedFormat,
            status: 'ready',
            costRub: 0,
            usage: { prompt_tokens: 0, completion_tokens: 0, cached_tokens: 0 },
            modelId: 'local-file',
            modelLabel: currT.toasts.localFileLabel,
            createdAt: nowStr,
            fileName: file.name,
            fileExt: ext,
            fileSizeBytes: file.size,
            workspaceRelPath: saved?.relPath,
            diskPath: saved?.diskPath,
            fileContent: textContent,
            cutsCount,
          });
        }
      }

      if (createdCards.length > 0) {
        setCards((prev) => [...prev, ...createdCards]);
        if (savedCount > 0) {
          showToast(
            createdCards.length === 1
              ? currT.toasts.fileAddedAndSaved
              : currT.toasts.filesAddedAndSaved(createdCards.length)
          );
        } else {
          showToast(
            createdCards.length === 1
              ? currT.toasts.fileAddedCanvas
              : currT.toasts.filesAddedCanvas(createdCards.length)
          );
        }
      }
    },
    [saveFileToWorkspace, selectedFormat, showToast, workspaceFolderPath]
  );

  const runGeneration = useCallback(
    async (
      prompt: string,
      attachments: AttachmentItem[],
      options?: { fixCard?: CanvasCard; errorMsg?: string; targetCard?: CanvasCard }
    ) => {
      const currT = tRef.current;
      const enabledModels = settings.models.filter((m) => m.enabled);
      const modelMeta =
        findModelBySelectionKey(enabledModels, selectedModelId) ?? enabledModels[0];

      const owningProvider =
        (settings.providers ?? []).find((p) => p.id === modelMeta?.providerId) ??
        settings.providers?.[0];
      const targetApiBaseUrl = (owningProvider?.apiBaseUrl ?? settings.apiBaseUrl).trim();
      const targetApiKey = (owningProvider?.apiKey ?? settings.apiKey).trim();

      const getHost = (urlStr: string): string => {
        try {
          return new URL(urlStr.trim()).hostname.toLowerCase();
        } catch {
          return '';
        }
      };

      const targetHost = getHost(targetApiBaseUrl);
      const isLocalProvider =
        targetHost === 'localhost' ||
        targetHost === '127.0.0.1' ||
        targetHost === '::1' ||
        targetHost === '[::1]';
      const serverHost = serverConfig?.apiBaseUrl ? getHost(serverConfig.apiBaseUrl) : '';
      const canUseServerKey = Boolean(
        serverConfig?.hasServerApiKey &&
          (!settings.providers?.length || (targetHost && targetHost === serverHost))
      );

      if (!targetApiKey && !canUseServerKey && !isLocalProvider) {
        showToast(
          owningProvider?.name
            ? currT.toasts.missingApiKeyForProvider(owningProvider.name)
            : currT.toasts.missingApiKeyGeneric
        );
        setSettingsOpen(true);
        return;
      }

      if (!modelMeta) {
        showToast(currT.toasts.enableModelFirst);
        setSettingsOpen(true);
        return;
      }

      const activeTarget =
        options?.fixCard ??
        options?.targetCard ??
        (selectedForEditId ? cards.find((c) => c.id === selectedForEditId) ?? null : null);
      const isGeneratorTarget = Boolean(!options?.fixCard && activeTarget?.cardType === 'generator');
      const isPremiereXmlTarget = Boolean(
        !options?.fixCard && activeTarget?.cardType === 'premiere-xml'
      );
      const generatorMode: GeneratorOutputMode = isGeneratorTarget
        ? (activeTarget?.generatorConfig?.mode ?? 'video')
        : 'video';
      const generatorOutputName = isGeneratorTarget
        ? (activeTarget?.generatorConfig?.outputName?.trim() || '')
        : '';
      const isFillingEmptyNode = Boolean(
        !options?.fixCard &&
          activeTarget &&
          activeTarget.cardType === 'video' &&
          !activeTarget.code &&
          !activeTarget.mediaUrl
      );
      const targetFormat: SceneFormat =
        activeTarget &&
        activeTarget.cardType !== 'audio' &&
        activeTarget.cardType !== 'premiere-xml' &&
        !(activeTarget.cardType === 'generator' && generatorMode !== 'video')
          ? activeTarget.format
          : selectedFormat;
      const nextVersion = isFillingEmptyNode
        ? Math.max(1, activeTarget?.version || 1)
        : activeTarget &&
            activeTarget.cardType !== 'audio' &&
            activeTarget.cardType !== 'generator' &&
            activeTarget.cardType !== 'premiere-xml'
          ? activeTarget.version + 1
          : 1;

      const xmlTargetInputs =
        isPremiereXmlTarget && activeTarget
          ? getPremiereXmlInputs(activeTarget.id, cards, connections)
          : null;

      // Strict Blueprint pin isolation:
      // - When a video or Generator card is selected, AI sees ONLY cards wired/inherited to it.
      // - When an audio card is selected for edit, AI sees ONLY that audio card.
      // - When a Premiere XML Cut node is selected, AI receives ONLY metadata of wired media + optional script.
      // - When NO card is selected for edit, AI receives NO canvas node context at all
      //   and creates a brand-new independent scene from scratch.
      const audioLabelMap = buildAudioLabelMap(cards);
      const connectedNodes =
        activeTarget?.cardType === 'video' || activeTarget?.cardType === 'generator'
          ? getInheritedAssets(activeTarget.id, cards, connections)
          : {
              audios: [],
              images: [],
              files: xmlTargetInputs?.scriptCard ? [xmlTargetInputs.scriptCard] : [],
              videoRefs: [],
              styleConfig: undefined,
              styleNodeId: undefined,
              subtitlesConfig: undefined,
              subtitlesNodeId: undefined,
              videoTrim: undefined,
              imagePreps: {} as Record<string, ImagePrepConfig>,
              scriptChunks: [],
              duckingRules: [],
            };

      const linkedAudioMap = new Map<string, CanvasCard>();
      if (activeTarget?.cardType === 'video' || activeTarget?.cardType === 'generator') {
        for (const audioCard of connectedNodes.audios) {
          linkedAudioMap.set(audioCard.id, audioCard);
        }
      } else if (activeTarget?.cardType === 'audio') {
        linkedAudioMap.set(activeTarget.id, activeTarget);
      }
      const linkedAudioPayload = Array.from(linkedAudioMap.values()).map((a) => ({
        id: a.id,
        label: audioLabelMap.get(a.id),
        customName: a.customName,
        title: a.title,
        fileName: a.fileName,
        modelId: a.modelId,
        audioUrl: a.audioUrl,
        workspaceRelPath: a.workspaceRelPath,
        durationSec: a.durationSec,
        voiceLabel: a.voiceLabel,
        audioText: a.audioText,
      }));
      const linkedImagesPayload = connectedNodes.images.map((img) => ({
        id: img.id,
        title: img.title,
        fileName: img.fileName,
        workspaceRelPath: img.workspaceRelPath,
        diskPath: img.diskPath,
        previewImageUrl: img.previewImageUrl,
        ...(connectedNodes.imagePreps[img.id]
          ? { imagePrep: connectedNodes.imagePreps[img.id] }
          : {}),
      }));
      const linkedFilesPayload = connectedNodes.files.map((file) => ({
        id: file.id,
        title: file.title,
        fileName: file.fileName,
        fileExt: file.fileExt,
        workspaceRelPath: file.workspaceRelPath,
        fileContent: file.fileContent,
      }));
      const linkedVideoRefsPayload = connectedNodes.videoRefs.map((ref) => ({
        id: ref.id,
        title: ref.title,
        version: ref.version,
        format: ref.format,
        workspaceRelPath: ref.workspaceRelPath,
        mediaUrl:
          ref.mediaUrl ||
          (ref.workspaceRelPath && /^(?:media|videos)\//i.test(ref.workspaceRelPath)
            ? `/${ref.workspaceRelPath.replace(/^\/+/, '')}`
            : undefined),
        videoSourceType: ref.videoSourceType,
        fileName: ref.fileName,
        durationSec: ref.durationSec,
      }));

      const expectsFile = isGeneratorTarget
        ? generatorMode === 'image' || generatorMode === 'markdown' || generatorMode === 'txt'
        : modelMeta.kind === 'image' ||
          /\b(xml|premiere|srt|json|md|markdown|rough cut|нарезк|субтитр)\b/i.test(prompt) ||
          (activeTarget?.cardType === 'file' && modelMeta.kind === 'text');

      const expectedCardType: CanvasCard['cardType'] =
        isFillingEmptyNode && modelMeta.kind !== 'image'
          ? 'video'
          : expectsFile
            ? 'file'
            : 'video';

      const pos =
        isFillingEmptyNode && activeTarget
          ? { x: activeTarget.x, y: activeTarget.y }
          : computeNextCardPosition(targetFormat, activeTarget, expectedCardType);

      const newCardId =
        (isFillingEmptyNode || isPremiereXmlTarget) && activeTarget
          ? activeTarget.id
          : `card-${Date.now()}`;
      const userMsgId = `u-${Date.now()}`;
      const assistantMsgId = `a-${Date.now() + 1}`;
      const nowStr = formatTime();

      const pendingCard: CanvasCard = {
        id: newCardId,
        cardType: expectedCardType,
        videoSourceType:
          expectedCardType === 'video'
            ? modelMeta.kind === 'video'
              ? 'media-video'
              : 'scene'
            : undefined,
        x: pos.x,
        y: pos.y,
        title:
          generatorOutputName ||
          (isFillingEmptyNode
            ? prompt.slice(0, 34) || currT.toasts.newSceneFallback
            : activeTarget && activeTarget.cardType !== 'audio' && activeTarget.cardType !== 'generator'
              ? activeTarget.title
              : prompt.slice(0, 34) || currT.toasts.newCardFallback),
        ...(isGeneratorTarget && generatorMode === 'image' ? { fileExt: 'png' } : {}),
        ...(isGeneratorTarget && generatorMode === 'markdown' ? { fileExt: 'md' } : {}),
        ...(isGeneratorTarget && generatorMode === 'txt' ? { fileExt: 'txt' } : {}),
        summary: currT.toasts.generatingShort,
        version: nextVersion,
        format: targetFormat,
        status: 'rendering',
        progressPercent: 1,
        progressStage: currT.cards.generatingStage,
        costRub: 0,
        usage: { prompt_tokens: 0, completion_tokens: 0, cached_tokens: 0 },
        modelId: modelMeta.id,
        modelLabel: modelMeta.label,
        createdAt: nowStr,
        parentId: activeTarget?.id,
      };

      const userMessage: ChatMessage = {
        id: userMsgId,
        role: 'user',
        text: prompt,
        timestamp: nowStr,
        attachments: attachments.map((a) => ({
          name: a.name,
          type: a.type,
          previewUrl: a.type === 'image' ? a.content : undefined,
        })),
      };

      const pendingAssistant: ChatMessage = {
        id: assistantMsgId,
        role: 'assistant',
        text: '',
        timestamp: nowStr,
        status: 'generating',
        modelLabel: modelMeta.label,
        cardId: newCardId,
      };

      const targetChatId = activeChatId;
      const targetChat = chatSessions.find((s) => s.id === targetChatId) ?? chatSessions[0];
      const historyPayload = (targetChat?.messages ?? [])
        .filter((m) => m.status !== 'generating')
        .slice(-6)
        .map((m) => ({ role: m.role, text: m.text }));

      if (isPremiereXmlTarget && activeTarget) {
        // Update the Premiere XML Cut node in-place without spawning a duplicate card or wire.
        setCards((prev) =>
          prev.map((c) =>
            c.id === activeTarget.id
              ? {
                  ...c,
                  status: 'rendering',
                  errorMessage: undefined,
                  progressPercent: 1,
                  progressStage: currT.nodeLibrary.extraNodes.xmlGenerating,
                  premiereXmlConfig: {
                    ...(c.premiereXmlConfig ?? DEFAULT_PREMIERE_XML_CONFIG),
                    errorMessage: undefined,
                  },
                }
              : c
          )
        );
      } else if (isFillingEmptyNode && activeTarget) {
        // Fill the existing placeholder node in-place so all wired Blueprint pins stay connected.
        setCards((prev) =>
          prev.map((c) =>
            c.id === activeTarget.id
              ? {
                  ...c,
                  cardType: expectedCardType,
                  videoSourceType:
                    expectedCardType === 'video'
                      ? modelMeta.kind === 'video'
                        ? 'media-video'
                        : 'scene'
                      : undefined,
                  title: prompt.slice(0, 34) || currT.toasts.newSceneFallback,
                  summary: currT.toasts.generatingShort,
                  version: nextVersion,
                  status: 'rendering',
                  errorMessage: undefined,
                  progressPercent: 1,
                  progressStage: currT.cards.generatingStage,
                  modelId: modelMeta.id,
                  modelLabel: modelMeta.label,
                }
              : c
          )
        );
      } else {
        setCards((prev) => [...prev, pendingCard]);
        if (activeTarget && !options?.fixCard) {
          const sourcePin = getCardSourcePinType(activeTarget);
          const wireLabel =
            sourcePin === 'audio'
              ? currT.canvas.defaultWireLabels.audio
              : sourcePin === 'image'
                ? currT.canvas.defaultWireLabels.image
                : sourcePin === 'data'
                  ? currT.canvas.defaultWireLabels.data
                  : `v${nextVersion}`;
          setConnections((prev) => [
            ...prev,
            {
              id: `conn-${Date.now()}`,
              fromCardId: activeTarget.id,
              fromSide: 'right',
              toCardId: newCardId,
              toSide: 'left',
              color: getPinDefaultColor(sourcePin),
              label: wireLabel,
              pinType: sourcePin,
            },
          ]);
        }
      }

      setChatSessions((prev) =>
        prev.map((s) => {
          if (s.id !== targetChatId) return s;
          const nextTitle =
            !s.isCustomTitle && s.messages.length === 0
              ? deriveChatTitle(prompt, currT.chat.newChat)
              : s.title;
          return {
            ...s,
            title: nextTitle,
            messages: [...s.messages, userMessage, pendingAssistant],
          };
        })
      );
      setIsGenerating(true);
      if (options?.fixCard) setIsFixing(true);

      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        const enabledRules = workspaceRules
          .filter((r) => r.enabled)
          .map((r) => ({ name: r.name, content: r.content }));

        if (isGeneratorTarget && generatorMode === 'image') {
          const imgResp = await fetch('/api/generate-image', {
            method: 'POST',
            signal: controller.signal,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              prompt,
              format: targetFormat,
              modelId: modelMeta.id,
              modelKind: modelMeta.kind,
              outputName: generatorOutputName || undefined,
              linkedImages: linkedImagesPayload.length > 0 ? linkedImagesPayload : undefined,
              styleVariables: connectedNodes.styleConfig || undefined,
              apiKey: targetApiKey,
              apiBaseUrl: targetApiBaseUrl,
            }),
          });
          const imgData = (await imgResp.json()) as {
            result?: {
              cardType: 'file';
              title: string;
              summary: string;
              fileName: string;
              fileExt: string;
              previewImageUrl: string;
              workspaceRelPath?: string;
              diskPath?: string;
              sizeBytes?: number;
            };
            usage?: TokenUsage;
            error?: string;
          };
          if (!imgResp.ok || !imgData.result) {
            throw new Error(imgData.error || 'Не удалось сгенерировать изображение.');
          }
          const imgRes = imgData.result;
          const imgUsage: TokenUsage = imgData.usage ?? {
            prompt_tokens: 0,
            completion_tokens: 0,
            cached_tokens: 0,
          };
          const imgCostRub = calculateCostRub(imgUsage, modelMeta.pricing);

          setCards((prev) =>
            prev.map((c) =>
              c.id === newCardId
                ? {
                    ...c,
                    cardType: 'file',
                    title: imgRes.title,
                    summary: imgRes.summary,
                    fileName: imgRes.fileName,
                    fileExt: imgRes.fileExt,
                    fileSizeBytes: imgRes.sizeBytes,
                    previewImageUrl: imgRes.previewImageUrl,
                    workspaceRelPath: imgRes.workspaceRelPath,
                    diskPath: imgRes.diskPath,
                    status: 'ready',
                    progressPercent: 100,
                    progressStage: undefined,
                    costRub: imgCostRub,
                    usage: imgUsage,
                  }
                : c
            )
          );
          if (imgRes.workspaceRelPath) {
            showToast(currT.toasts.savedPath(imgRes.workspaceRelPath));
          }
          setChatSessions((prev) =>
            prev.map((s) =>
              s.id !== targetChatId
                ? s
                : {
                    ...s,
                    lastCostRub: imgCostRub,
                    sessionCostRub: Math.round((s.sessionCostRub + imgCostRub) * 10000) / 10000,
                    messages: s.messages.map((m) =>
                      m.id === assistantMsgId
                        ? {
                            ...m,
                            status: 'updated',
                            text: imgRes.summary,
                            costRub: imgCostRub,
                            usage: imgUsage,
                            timestamp: formatTime(),
                          }
                        : m
                    ),
                  }
            )
          );
          return;
        }

        const response = await fetch('/api/generate', {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt,
            modelId: modelMeta.id,
            modelKind: modelMeta.kind,
            format: targetFormat,
            ...(isPremiereXmlTarget
              ? {
                  outputMode: 'premiere-xml',
                  outputName: 'rough_cut',
                  ...(xmlTargetInputs?.mediaCard
                    ? {
                        premiereSource: {
                          title: xmlTargetInputs.mediaCard.title,
                          fileName: xmlTargetInputs.mediaCard.fileName,
                          diskPath: xmlTargetInputs.mediaCard.diskPath,
                          workspaceRelPath: xmlTargetInputs.mediaCard.workspaceRelPath,
                          mediaUrl: xmlTargetInputs.mediaCard.mediaUrl,
                          audioUrl: xmlTargetInputs.mediaCard.audioUrl,
                          durationSec: xmlTargetInputs.mediaCard.durationSec,
                        },
                      }
                    : {}),
                }
              : isGeneratorTarget && generatorMode === 'markdown'
                ? { outputMode: 'markdown', outputName: generatorOutputName || undefined }
                : isGeneratorTarget && generatorMode === 'txt'
                  ? {
                      outputMode: 'txt',
                      outputName: generatorOutputName || undefined,
                      useStudioArchitecture:
                        activeTarget?.generatorConfig?.useStudioArchitecture !== false,
                    }
                  : {}),
            currentCode:
              activeTarget?.cardType === 'video' && activeTarget.videoSourceType !== 'media-video'
                ? activeTarget.code
                : undefined,
            currentFileContent:
              activeTarget?.cardType === 'file' ? activeTarget.fileContent : undefined,
            runtimeError: options?.errorMsg,
            attachments: attachments.map((a) => ({
              name: a.name,
              type: a.type,
              mimeType: a.mimeType,
              // Videos travel by workspace path, never as base64: the model
              // only needs the reference so the render step can read it locally.
              content:
                a.type === 'video' || /^data:video\//i.test(a.content) ? '' : a.content,
              workspaceRelPath:
                a.type === 'video' ? a.workspaceRelPath || a.name : a.workspaceRelPath,
              diskPath: a.diskPath,
              durationSec: a.durationSec,
              sizeBytes: a.sizeBytes,
            })),
            linkedAudio: linkedAudioPayload.length > 0 ? linkedAudioPayload : undefined,
            linkedImages: linkedImagesPayload.length > 0 ? linkedImagesPayload : undefined,
            linkedFiles: linkedFilesPayload.length > 0 ? linkedFilesPayload : undefined,
            linkedVideoRefs:
              linkedVideoRefsPayload.length > 0 ? linkedVideoRefsPayload : undefined,
            styleVariables: connectedNodes.styleConfig || undefined,
            subtitlesStyle: connectedNodes.subtitlesConfig || undefined,
            videoTrim: connectedNodes.videoTrim
              ? {
                  startSec: connectedNodes.videoTrim.startSec,
                  endSec: connectedNodes.videoTrim.endSec,
                  speed: connectedNodes.videoTrim.speed,
                  mute: connectedNodes.videoTrim.mute,
                }
              : undefined,
            scriptChunks:
              connectedNodes.scriptChunks.length > 0
                ? connectedNodes.scriptChunks.map((ch) => ({
                    id: ch.id,
                    label: ch.label,
                    timecode: ch.timecode,
                    text: ch.text,
                    ...(typeof ch.targetDurationSec === 'number' &&
                    Number.isFinite(ch.targetDurationSec) &&
                    ch.targetDurationSec > 0
                      ? { targetDurationSec: ch.targetDurationSec }
                      : {}),
                  }))
                : undefined,
            workspaceFolderPath: workspaceFolderPath || undefined,
            workspaceRules: enabledRules,
            history: historyPayload,
            apiKey: targetApiKey,
            apiBaseUrl: targetApiBaseUrl,
          }),
        });

        type DonePayload = {
          result?:
            | {
                cardType: 'video';
                videoSourceType: 'scene';
                title: string;
                summary: string;
                runtime: 'html-gsap' | 'react-motion';
                code: string;
                durationSec?: number;
                audioTracks?: SceneAudioTrackPlacement[];
              }
            | {
                cardType: 'video';
                videoSourceType: 'media-video';
                title: string;
                summary: string;
                mediaUrl: string;
              }
            | {
                cardType: 'file';
                title: string;
                summary: string;
                fileName: string;
                fileExt: string;
                fileContent?: string;
                previewImageUrl?: string;
                workspaceRelPath?: string;
                diskPath?: string;
                durationLabel?: string;
                cutsCount?: number;
              };
          usage?: TokenUsage;
          thinkingText?: string;
          telemetry?: GenerationTelemetry;
          error?: string;
        };

        let payload: DonePayload | null = null;
        const respType = (response.headers.get('content-type') || '').toLowerCase();

        if (respType.includes('text/event-stream') && response.body) {
          const reader = response.body.getReader();
          const decoder = new TextDecoder('utf-8');
          let sseBuffer = '';

          const processSseBlock = (block: string) => {
            const lines = block.split(/\r?\n/);
            let eventName = 'message';
            const dataLines: string[] = [];
            for (const line of lines) {
              if (line.startsWith('event:')) {
                eventName = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataLines.push(line.slice(5).trim());
              }
            }
            if (dataLines.length === 0) return;
            const parsed = JSON.parse(dataLines.join('\n')) as DonePayload & {
              thinkingText?: string;
              telemetry?: GenerationTelemetry;
              partialCode?: string;
            };

            if (eventName === 'progress') {
              setChatSessions((prev) =>
                prev.map((s) => {
                  if (s.id !== targetChatId) return s;
                  return {
                    ...s,
                    messages: s.messages.map((m) =>
                      m.id === assistantMsgId
                        ? {
                            ...m,
                            thinking: parsed.thinkingText ?? m.thinking,
                            telemetry: parsed.telemetry ?? m.telemetry,
                          }
                        : m
                    ),
                  };
                })
              );

              if (
                parsed.telemetry?.progressPercent !== undefined ||
                parsed.telemetry?.stage ||
                parsed.partialCode
              ) {
                setCards((prev) =>
                  prev.map((c) => {
                    if (c.id !== newCardId) return c;
                    return {
                      ...c,
                      progressPercent: parsed.telemetry?.progressPercent ?? c.progressPercent,
                      progressStage: parsed.telemetry?.stage ?? c.progressStage,
                      code:
                        parsed.partialCode && parsed.partialCode !== c.code
                          ? parsed.partialCode
                          : c.code,
                    };
                  })
                );
              }
            } else if (eventName === 'done') {
              payload = parsed;
            } else if (eventName === 'error') {
              throw new Error(parsed.error || 'Не удалось выполнить генерацию.');
            }
          };

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            sseBuffer += decoder.decode(value, { stream: true });
            const blocks = sseBuffer.split(/\r?\n\r?\n/);
            sseBuffer = blocks.pop() ?? '';
            for (const block of blocks) {
              if (block.trim()) processSseBlock(block);
            }
          }
          if (sseBuffer.trim()) {
            processSseBlock(sseBuffer);
          }
        } else {
          payload = (await response.json()) as DonePayload;
        }

        if (!response.ok || !payload?.result) {
          throw new Error(payload?.error || 'Не удалось выполнить генерацию.');
        }

        const usage: TokenUsage = payload.usage ?? {
          prompt_tokens: 0,
          completion_tokens: 0,
          cached_tokens: 0,
        };
        const costRub = calculateCostRub(usage, modelMeta.pricing);

        const res = payload.result;
        let savedMeta: { relPath: string; diskPath?: string } | undefined;

        if (res.cardType === 'file') {
          if (res.workspaceRelPath) {
            savedMeta = { relPath: res.workspaceRelPath, diskPath: res.diskPath };
          } else if (res.fileContent) {
            savedMeta = await saveFileToWorkspace(res.fileName, res.fileContent, { subDir: 'output' });
          } else if (res.previewImageUrl) {
            const isData = res.previewImageUrl.startsWith('data:');
            savedMeta = await saveFileToWorkspace(
              res.fileName,
              isData ? res.previewImageUrl : '',
              isData
                ? { isBase64: true, subDir: 'output' }
                : { remoteUrl: res.previewImageUrl, subDir: 'output' }
            );
          }
        } else if (res.videoSourceType === 'scene') {
          const sceneFileName = `${sanitizeBaseName(res.title, 'scene')}_v${nextVersion}.html`;
          savedMeta = await saveFileToWorkspace(sceneFileName, res.code, { subDir: 'output' });
        } else if (res.videoSourceType === 'media-video' && res.mediaUrl) {
          const videoFileName = `${sanitizeBaseName(res.title, 'video')}_v${nextVersion}.mp4`;
          const isData = res.mediaUrl.startsWith('data:');
          savedMeta = await saveFileToWorkspace(
            videoFileName,
            isData ? res.mediaUrl : '',
            isData
              ? { isBase64: true, subDir: 'output' }
              : { remoteUrl: res.mediaUrl, subDir: 'output' }
          );
        }

        const savedRelPath = savedMeta?.relPath;
        const savedDiskPath = savedMeta?.diskPath;

        setCards((prev) =>
          prev.map((c) => {
            if (c.id !== newCardId) return c;
            if (isPremiereXmlTarget && res.cardType === 'file') {
              const xmlFileName = res.fileName;
              const xmlUrl = `/api/files/${encodeURIComponent(xmlFileName)}`;
              return {
                ...c,
                status: 'ready',
                progressPercent: 100,
                progressStage: undefined,
                errorMessage: undefined,
                costRub,
                usage,
                premiereXmlConfig: {
                  ...(c.premiereXmlConfig ?? DEFAULT_PREMIERE_XML_CONFIG),
                  xmlUrl,
                  xmlFileName,
                  xmlContent: res.fileContent,
                  clipsCount: res.cutsCount,
                  workspaceRelPath: savedRelPath,
                  diskPath: savedDiskPath,
                  errorMessage: undefined,
                },
              };
            }
            if (res.cardType === 'file') {
              const sizeBytes = res.fileContent
                ? new TextEncoder().encode(res.fileContent).length
                : res.previewImageUrl?.length;
              return {
                ...c,
                cardType: 'file',
                title: res.title,
                summary: res.summary,
                fileName: res.fileName,
                fileExt: res.fileExt,
                fileSizeBytes: sizeBytes,
                workspaceRelPath: savedRelPath,
                diskPath: savedDiskPath,
                fileContent: res.fileContent,
                previewImageUrl: res.previewImageUrl,
                durationLabel: res.durationLabel,
                cutsCount: res.cutsCount,
                status: 'ready',
                progressPercent: 100,
                progressStage: undefined,
                costRub,
                usage,
              };
            }
            if (res.videoSourceType === 'media-video') {
              return {
                ...c,
                cardType: 'video',
                videoSourceType: 'media-video',
                title: res.title,
                summary: res.summary,
                mediaUrl: res.mediaUrl,
                workspaceRelPath: savedRelPath,
                diskPath: savedDiskPath,
                status: 'ready',
                progressPercent: 100,
                progressStage: undefined,
                costRub,
                usage,
              };
            }
            const nextAudioTracks =
              Array.isArray(res.audioTracks) && res.audioTracks.length > 0
                ? res.audioTracks
                : activeTarget?.cardType === 'video'
                  ? activeTarget.audioTracks
                  : undefined;
            const promptDur = extractDurationSecFromPrompt(prompt);
            const maxLinkedAudioDur = linkedAudioPayload.reduce((acc, a) => {
              const d = Number(a.durationSec);
              return Number.isFinite(d) && d > acc ? d : acc;
            }, 0);
            const splitterTargetDur = connectedNodes.scriptChunks.reduce<number | null>(
              (best, ch) => {
                const d = Number(ch.targetDurationSec);
                if (!Number.isFinite(d) || d <= 0) return best;
                const clamped = Math.min(120, Math.max(1, d));
                return best === null || clamped > best ? clamped : best;
              },
              null
            );
            const serverDur =
              typeof res.durationSec === 'number' &&
              Number.isFinite(res.durationSec) &&
              res.durationSec > 0
                ? Math.min(120, Math.max(1, res.durationSec))
                : null;
            const resolvedDurationSec =
              (isFillingEmptyNode && promptDur === null && maxLinkedAudioDur <= 0 && splitterTargetDur !== null
                ? splitterTargetDur
                : null) ??
              serverDur ??
              promptDur ??
              splitterTargetDur ??
              (maxLinkedAudioDur > 0
                ? Math.min(120, Math.ceil(maxLinkedAudioDur * 10) / 10)
                : null) ??
              estimateSceneDurationSec(res.code);
            return {
              ...c,
              cardType: 'video',
              videoSourceType: 'scene',
              title: res.title,
              summary: res.summary,
              runtime: res.runtime,
              code: res.code,
              durationSec: resolvedDurationSec,
              audioTracks: nextAudioTracks,
              workspaceRelPath: savedRelPath,
              diskPath: savedDiskPath,
              status: 'ready',
              progressPercent: 100,
              progressStage: undefined,
              costRub,
              usage,
            };
          })
        );

        if (savedRelPath) {
          showToast(currT.toasts.savedPath(savedRelPath));
        }

        setChatSessions((prev) =>
          prev.map((s) => {
            if (s.id !== targetChatId) return s;
            return {
              ...s,
              lastCostRub: costRub,
              sessionCostRub: Math.round((s.sessionCostRub + costRub) * 10000) / 10000,
              messages: s.messages.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      status: 'updated',
                      text: res.summary,
                      costRub,
                      usage,
                      thinking: payload?.thinkingText || m.thinking,
                      telemetry: payload?.telemetry ?? m.telemetry,
                      timestamp: formatTime(),
                    }
                  : m
              ),
            };
          })
        );

        if (activeTarget && !options?.fixCard && !isGeneratorTarget && !isPremiereXmlTarget) {
          setSelectedForEditId(newCardId);
        }
      } catch (err) {
        const isAborted = err instanceof Error && err.name === 'AbortError';
        const message = isAborted
          ? currT.toasts.stoppedByUser
          : err instanceof Error
            ? err.message
            : currT.toasts.generationErrorFallback;

        setCards((prev) =>
          prev.map((c) => {
            if (c.id !== newCardId) return c;
            if (isFillingEmptyNode && isAborted && !c.code && !c.mediaUrl) {
              return {
                ...c,
                title: currT.cards.emptyScene,
                summary: currT.cards.awaitingGeneration,
                status: 'ready',
                progressPercent: undefined,
                progressStage: undefined,
                errorMessage: message,
              };
            }
            if (isPremiereXmlTarget) {
              return {
                ...c,
                status: 'error',
                progressPercent: undefined,
                progressStage: undefined,
                errorMessage: message,
                premiereXmlConfig: {
                  ...(c.premiereXmlConfig ?? DEFAULT_PREMIERE_XML_CONFIG),
                  errorMessage: message,
                },
              };
            }
            return { ...c, status: 'error', errorMessage: message };
          })
        );

        setChatSessions((prev) =>
          prev.map((s) => {
            if (s.id !== targetChatId) return s;
            return {
              ...s,
              messages: s.messages.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      status: isAborted ? 'aborted' : 'error',
                      text: message,
                      errorDetail: message,
                      timestamp: formatTime(),
                    }
                  : m
              ),
            };
          })
        );
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        setIsGenerating(false);
        setIsFixing(false);
      }
    },
    [
      activeChatId,
      cards,
      chatSessions,
      computeNextCardPosition,
      connections,
      saveFileToWorkspace,
      selectedFormat,
      selectedForEditId,
      selectedModelId,
      serverConfig,
      settings,
      showToast,
      workspaceFolderPath,
      workspaceRules,
    ]
  );

  const runTtsGeneration = useCallback(
    async (text: string, voiceSettings: TtsVoiceSettings) => {
      const trimmed = text.trim();
      if (!trimmed || isGenerating) return;
      const currT = tRef.current;

      const activeVoiceId = voiceSettings.customVoiceId.trim() || voiceSettings.voiceId;
      const voiceLabel = resolveVoicePresetLabel(activeVoiceId);
      const titleSnippet =
        trimmed.length > 34 ? `${trimmed.slice(0, 34)}…` : trimmed;
      const pos = computeNextCardPosition(selectedFormat, null);

      const newCardId = `audio-${Date.now()}`;
      const userMsgId = `u-${Date.now()}`;
      const assistantMsgId = `a-${Date.now() + 1}`;
      const nowStr = formatTime();
      const targetChatId = activeChatId;

      const pendingAudioCard: CanvasCard = {
        id: newCardId,
        cardType: 'audio',
        x: pos.x,
        y: pos.y,
        title: titleSnippet,
        summary: currT.toasts.ttsVoiceSummary(voiceLabel),
        version: 1,
        format: selectedFormat,
        status: 'rendering',
        progressPercent: 18,
        progressStage: currT.cards.ttsSynthesizing,
        costRub: 0,
        usage: { prompt_tokens: 0, completion_tokens: 0, cached_tokens: 0 },
        modelId: voiceSettings.modelId,
        modelLabel: voiceLabel,
        createdAt: nowStr,
        audioText: trimmed,
        voiceId: activeVoiceId,
        voiceLabel,
        ttsModelId: voiceSettings.modelId,
        waveform: buildFallbackWaveform(trimmed, WAVEFORM_BAR_COUNT),
        fileExt: 'mp3',
      };

      const userMessage: ChatMessage = {
        id: userMsgId,
        role: 'user',
        text: `${currT.mixer.voiceoverLabel} (${voiceLabel}): ${trimmed}`,
        timestamp: nowStr,
      };

      const pendingAssistant: ChatMessage = {
        id: assistantMsgId,
        role: 'assistant',
        text: '',
        timestamp: nowStr,
        status: 'generating',
        modelLabel: `${voiceSettings.modelId} · ${voiceLabel}`,
        cardId: newCardId,
      };

      setCards((prev) => [...prev, pendingAudioCard]);
      setChatSessions((prev) =>
        prev.map((s) => {
          if (s.id !== targetChatId) return s;
          const nextTitle =
            !s.isCustomTitle && s.messages.length === 0
              ? deriveChatTitle(`${currT.mixer.voiceoverLabel}: ${trimmed}`, currT.chat.newChat)
              : s.title;
          return {
            ...s,
            title: nextTitle,
            messages: [...s.messages, userMessage, pendingAssistant],
          };
        })
      );

      setIsGenerating(true);
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const progressTimer = window.setInterval(() => {
        setCards((prev) =>
          prev.map((c) => {
            if (c.id !== newCardId || c.status !== 'rendering') return c;
            const next = Math.min(86, (c.progressPercent ?? 18) + 12);
            return {
              ...c,
              progressPercent: next,
              progressStage: next >= 60 ? 'Обработка аудиодорожки...' : 'Синтез речи...',
            };
          })
        );
      }, 650);

      try {
        const ttsCfg = settings.tts ?? DEFAULT_TTS_SETTINGS;
        // The server knows the real RouterAI tariff for this model; only fall
        // back to whatever the user has stored when it has no opinion.
        const serverRate = serverConfig?.ratesPer1kCharsRub?.[voiceSettings.modelId];
        const effectiveTtsRate =
          typeof serverRate === 'number' && serverRate > 0
            ? serverRate
            : resolveTtsRatePer1kChars(voiceSettings.modelId) || ttsCfg.ratePer1kCharsRub;
        const response = await fetch('/api/tts', {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: trimmed,
            title: titleSnippet,
            voiceId: activeVoiceId,
            modelId: voiceSettings.modelId,
            stability: voiceSettings.stability,
            similarityBoost: voiceSettings.similarityBoost,
            style: voiceSettings.style,
            speed: voiceSettings.speed,
            apiKey: ttsCfg.apiKey.trim(),
            apiBaseUrl: ttsCfg.apiBaseUrl.trim(),
            ratePer1kCharsRub: effectiveTtsRate,
            workspaceFolderPath: workspaceFolderPath || undefined,
          }),
        });

        const data = (await response.json()) as {
          ok?: boolean;
          fileName?: string;
          audioUrl?: string;
          workspaceRelPath?: string;
          diskPath?: string;
          charCount?: number;
          costRub?: number;
          costSource?: 'api' | 'tariff';
          sizeBytes?: number;
          durationSecEstimate?: number;
          error?: string;
        };

        if (!response.ok || !data.audioUrl) {
          throw new Error(data.error || 'Не удалось синтезировать озвучку.');
        }

        let finalRelPath = data.workspaceRelPath;
        let finalDiskPath = data.diskPath;
        if (!finalRelPath && dirHandleRef.current && data.fileName) {
          const saved = await saveFileToWorkspace(data.fileName, '', {
            remoteUrl: data.audioUrl,
            subDir: 'output',
          });
          finalRelPath = saved?.relPath;
          finalDiskPath = finalDiskPath || saved?.diskPath;
        }

        let decodedDuration = data.durationSecEstimate ?? 0;
        let decodedWaveform = buildFallbackWaveform(`${trimmed}:${data.fileName}`, WAVEFORM_BAR_COUNT);
        try {
          const audioResp = await fetch(data.audioUrl, { signal: controller.signal });
          if (audioResp.ok) {
            const buf = await audioResp.arrayBuffer();
            const analyzed = await analyzeAudioBufferSource(buf, WAVEFORM_BAR_COUNT);
            if (analyzed) {
              if (analyzed.durationSec > 0) decodedDuration = analyzed.durationSec;
              if (analyzed.waveform.length > 0) decodedWaveform = analyzed.waveform;
            }
          }
        } catch {
          // Fallback waveform and estimated duration already prepared
        }

        // Prefer the provider's real charge (costSource === 'api'); otherwise
        // fall back to the model's true tariff rather than a guessed number.
        const costRub = resolveTtsCostRub(
          data.charCount ?? trimmed.length,
          typeof serverRate === 'number' && serverRate > 0 ? serverRate : ttsCfg.ratePer1kCharsRub,
          data.costSource === 'api' ? (data.costRub ?? null) : null
        );
        const ext = data.fileName ? getFileExt(data.fileName) || 'mp3' : 'mp3';

        setCards((prev) =>
          prev.map((c) =>
            c.id === newCardId
              ? {
                  ...c,
                  status: 'ready',
                  progressPercent: 100,
                  progressStage: undefined,
                  audioUrl: data.audioUrl,
                  durationSec: decodedDuration,
                  waveform: decodedWaveform,
                  costRub,
                  fileName: data.fileName,
                  fileExt: ext,
                  fileSizeBytes: data.sizeBytes,
                  workspaceRelPath: finalRelPath,
                  diskPath: finalDiskPath,
                }
              : c
          )
        );

        setChatSessions((prev) =>
          prev.map((s) => {
            if (s.id !== targetChatId) return s;
            return {
              ...s,
              lastCostRub: costRub,
              sessionCostRub: Math.round((s.sessionCostRub + costRub) * 10000) / 10000,
              messages: s.messages.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      status: 'updated',
                      text: currT.toasts.ttsReadySummary(voiceLabel, data.charCount ?? trimmed.length),
                      costRub,
                      timestamp: formatTime(),
                    }
                  : m
              ),
            };
          })
        );

        if (finalRelPath) {
          showToast(currT.toasts.ttsSavedToFolder(finalRelPath));
        } else {
          showToast(currT.toasts.ttsAddedToCanvas);
        }
      } catch (err) {
        const isAborted = err instanceof Error && err.name === 'AbortError';
        const message = isAborted
          ? currT.toasts.stoppedByUser
          : err instanceof Error
            ? err.message
            : currT.toasts.ttsErrorFallback;

        setCards((prev) =>
          prev.map((c) =>
            c.id === newCardId
              ? {
                  ...c,
                  status: 'error',
                  errorMessage: message,
                  progressPercent: undefined,
                  progressStage: undefined,
                }
              : c
          )
        );

        setChatSessions((prev) =>
          prev.map((s) => {
            if (s.id !== targetChatId) return s;
            return {
              ...s,
              messages: s.messages.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      status: isAborted ? 'aborted' : 'error',
                      text: message,
                      errorDetail: message,
                      timestamp: formatTime(),
                    }
                  : m
              ),
            };
          })
        );
      } finally {
        window.clearInterval(progressTimer);
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        setIsGenerating(false);
      }
    },
    [
      activeChatId,
      computeNextCardPosition,
      isGenerating,
      saveFileToWorkspace,
      selectedFormat,
      settings.tts,
      showToast,
      workspaceFolderPath,
    ]
  );

  const handleStopGeneration = () => {
    abortControllerRef.current?.abort();
  };

  const executeRenderVideo = useCallback(
    async (
      card: CanvasCard,
      overrideAudioTracks?: SceneAudioTrackPlacement[],
      overrideSfxVolume?: number
    ) => {
      if (card.status === 'rendering') return;
      const controller = new AbortController();
      renderControllersRef.current[card.id] = controller;

      setCards((prev) =>
        prev.map((c) =>
          c.id === card.id
            ? {
                ...c,
                status: 'rendering',
                progressPercent: 1,
                progressStage: 'Подготовка рендера...',
                errorMessage: undefined,
                ...(overrideAudioTracks ? { audioTracks: overrideAudioTracks } : {}),
                ...(typeof overrideSfxVolume === 'number' ? { sfxVolume: overrideSfxVolume } : {}),
              }
            : c
        )
      );

      // Resolve ALL audio cards wired directly or inherited along white Exec wires (`v1 -> v2 -> v3`).
      // No wired/inherited audio => empty audioTracks and a silent render (unless embedded Web Audio SFX are captured).
      const inheritedAssets = getInheritedAssets(card.id, cards, connections);
      const linkedAudioCards = inheritedAssets.audios.filter((a) =>
        Boolean(a.audioUrl || a.diskPath || a.workspaceRelPath)
      );
      const savedPlacements = new Map<string, SceneAudioTrackPlacement>();
      for (const p of inheritedAssets.audioTrackPlacements) {
        if (p?.id) savedPlacements.set(p.id, p);
      }
      for (const p of overrideAudioTracks ?? []) {
        if (p?.id) savedPlacements.set(p.id, p);
      }

      const audioTracksPayload = linkedAudioCards.map((audioCard) => {
        const placement = savedPlacements.get(audioCard.id);
        const startSec =
          placement && Number.isFinite(placement.startSec) && placement.startSec >= 0
            ? placement.startSec
            : 0;
        const volume =
          placement && typeof placement.volume === 'number' && Number.isFinite(placement.volume)
            ? Math.min(2, Math.max(0, placement.volume))
            : 1;
        return {
          id: audioCard.id,
          diskPath: audioCard.diskPath || undefined,
          workspaceRelPath: audioCard.workspaceRelPath || undefined,
          audioUrl:
            audioCard.audioUrl && audioCard.audioUrl.startsWith('/')
              ? audioCard.audioUrl
              : undefined,
          audioDataUrl:
            audioCard.audioUrl && /^data:audio\//i.test(audioCard.audioUrl)
              ? audioCard.audioUrl
              : undefined,
          startSec,
          volume,
          durationSec: Number(audioCard.durationSec) || 0,
        };
      });

      try {
        // Send the scene document itself: the server renders this HTML
        // frame-by-frame. Without it there is nothing to capture.
        const sceneHtml =
          card.videoSourceType === 'media-video'
            ? undefined
            : (card.code ?? card.fileContent ?? '').trim();
        if (card.videoSourceType !== 'media-video' && !sceneHtml) {
          throw new Error('В карточке нет HTML-сцены для рендера.');
        }
        const sceneDurationSec =
          typeof card.durationSec === 'number' &&
          Number.isFinite(card.durationSec) &&
          card.durationSec > 0
            ? Math.min(120, Math.max(1, card.durationSec))
            : estimateSceneDurationSec(sceneHtml);
        const maxTrackEndSec = audioTracksPayload.reduce((acc, t) => {
          const end = t.startSec + (Number.isFinite(t.durationSec) && t.durationSec > 0 ? t.durationSec : 0);
          return Math.max(acc, end);
        }, 0);
        const effectiveDurationSec = Math.max(
          1,
          Math.min(120, Math.max(sceneDurationSec, maxTrackEndSec))
        );

        const sfxVol =
          typeof overrideSfxVolume === 'number'
            ? Math.min(2, Math.max(0, overrideSfxVolume))
            : typeof card.sfxVolume === 'number'
              ? Math.min(2, Math.max(0, card.sfxVolume))
              : typeof inheritedAssets.sfxVolume === 'number'
                ? Math.min(2, Math.max(0, inheritedAssets.sfxVolume))
                : 0.35;

        const response = await fetch('/api/render-video', {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            cardId: card.id,
            title: card.title,
            format: card.format,
            durationSec: effectiveDurationSec,
            fps: 30,
            html: sceneHtml,
            workspaceFolderPath: workspaceFolderPath || undefined,
            sfxVolume: sfxVol,
            audioTracks:
              audioTracksPayload.length > 0
                ? audioTracksPayload.map(({ durationSec: _d, ...rest }) => rest)
                : undefined,
            duckingRules:
              inheritedAssets.duckingRules.length > 0
                ? inheritedAssets.duckingRules.map((r) => ({
                    voiceId: r.voiceCardId,
                    musicId: r.musicCardId,
                    level: r.level,
                  }))
                : undefined,
            videoTrim: inheritedAssets.videoTrim
              ? {
                  startSec: inheritedAssets.videoTrim.startSec,
                  endSec: inheritedAssets.videoTrim.endSec,
                  speed: inheritedAssets.videoTrim.speed,
                  mute: inheritedAssets.videoTrim.mute,
                }
              : undefined,
          }),
        });

        if (!response.ok || !response.body) {
          throw new Error('Сервер не смог запустить рендер видео.');
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let sseBuffer = '';
        const doneData: {
          fileName?: string;
          mediaUrl?: string;
          workspaceRelPath?: string;
          diskPath?: string;
          durationSec?: number;
        } = {};

        const processBlock = (block: string) => {
          const lines = block.split(/\r?\n/);
          let eventName = 'message';
          const dataLines: string[] = [];
          for (const line of lines) {
            if (line.startsWith('event:')) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              dataLines.push(line.slice(5).trim());
            }
          }
          if (dataLines.length === 0) return;
          const parsed = JSON.parse(dataLines.join('\n')) as {
            percent?: number;
            stage?: string;
            fileName?: string;
            mediaUrl?: string;
            workspaceRelPath?: string;
            diskPath?: string;
            durationSec?: number;
            error?: string;
          };

          if (eventName === 'progress') {
            setCards((prev) =>
              prev.map((c) =>
                c.id === card.id
                  ? {
                      ...c,
                      progressPercent: parsed.percent ?? c.progressPercent,
                      progressStage: parsed.stage ?? c.progressStage,
                    }
                  : c
              )
            );
          } else if (eventName === 'done') {
            doneData.fileName = parsed.fileName;
            doneData.mediaUrl = parsed.mediaUrl;
            doneData.workspaceRelPath = parsed.workspaceRelPath;
            doneData.diskPath = parsed.diskPath;
            doneData.durationSec = parsed.durationSec;
          } else if (eventName === 'error') {
            throw new Error(parsed.error || 'Ошибка рендера видео.');
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          sseBuffer += decoder.decode(value, { stream: true });
          const blocks = sseBuffer.split(/\r?\n\r?\n/);
          sseBuffer = blocks.pop() ?? '';
          for (const block of blocks) {
            if (block.trim()) processBlock(block);
          }
        }
        if (sseBuffer.trim()) processBlock(sseBuffer);

        let finalRelPath = doneData?.workspaceRelPath;
        let finalDiskPath = doneData?.diskPath;
        if (!finalRelPath && dirHandleRef.current && doneData?.mediaUrl && doneData?.fileName) {
          const saved = await saveFileToWorkspace(doneData.fileName, '', {
            remoteUrl: doneData.mediaUrl,
            subDir: 'output',
          });
          finalRelPath = saved?.relPath;
          finalDiskPath = finalDiskPath || saved?.diskPath;
        }

        setCards((prev) =>
          prev.map((c) =>
            c.id === card.id
              ? {
                  ...c,
                  status: 'ready',
                  progressPercent: 100,
                  progressStage: undefined,
                  workspaceRelPath: finalRelPath ?? c.workspaceRelPath,
                  diskPath: finalDiskPath ?? c.diskPath,
                }
              : c
          )
        );

        if (finalRelPath) {
          showToast(
            audioTracksPayload.length > 0
              ? tRef.current.toasts.renderVideoAudioReady(audioTracksPayload.length, finalRelPath)
              : tRef.current.toasts.renderVideoReady(finalRelPath)
          );
        } else if (doneData?.fileName) {
          showToast(tRef.current.toasts.renderVideoFilename(doneData.fileName));
        }
      } catch (err) {
        const isAborted = err instanceof Error && err.name === 'AbortError';
        setCards((prev) =>
          prev.map((c) =>
            c.id === card.id
              ? {
                  ...c,
                  status: 'ready',
                  progressPercent: undefined,
                  progressStage: undefined,
                }
              : c
          )
        );
        if (!isAborted) {
          const message =
            err instanceof Error ? err.message : tRef.current.toasts.generationErrorFallback;
          showToast(message);
        }
      } finally {
        delete renderControllersRef.current[card.id];
      }
    },
    [cards, connections, saveFileToWorkspace, showToast, workspaceFolderPath]
  );

  const handleRenderVideo = useCallback(
    (card: CanvasCard) => {
      if (card.status === 'rendering') return;
      const linkedAudioCards = getInheritedAssets(card.id, cards, connections).audios.filter((a) =>
        Boolean(a.audioUrl || a.diskPath || a.workspaceRelPath)
      );
      const hasEmbeddedSfx = hasSceneEmbeddedWebAudio(card.code ?? card.fileContent);
      if (linkedAudioCards.length > 0 || hasEmbeddedSfx) {
        setMixerPendingCardId(card.id);
        return;
      }
      void executeRenderVideo(card);
    },
    [cards, connections, executeRenderVideo]
  );

  const executeRenderSequence = useCallback(
    async (seqCard: CanvasCard, overrideGlobalTracks?: SceneAudioTrackPlacement[]) => {
      if (seqCard.status === 'rendering') return;
      const seqInputs = getSequenceInputs(seqCard.id, cards, connections);
      if (seqInputs.scenes.length === 0) {
        showToast(tRef.current.nodeLibrary.extraNodes.sequenceNoScenes);
        return;
      }
      const controller = new AbortController();
      renderControllersRef.current[seqCard.id] = controller;

      setCards((prev) =>
        prev.map((c) =>
          c.id === seqCard.id
            ? {
                ...c,
                status: 'rendering',
                progressPercent: 1,
                progressStage: 'Preparing sequence...',
                errorMessage: undefined,
                ...(overrideGlobalTracks ? { audioTracks: overrideGlobalTracks } : {}),
              }
            : c
        )
      );

      try {
        const scenesPayload = seqInputs.scenes.map(({ card: sc }) => {
          const inh = getInheritedAssets(sc.id, cards, connections);
          const placeMap = new Map(inh.audioTrackPlacements.map((p) => [p.id, p]));
          const scTracks = inh.audios
            .filter((a) => Boolean(a.audioUrl || a.diskPath || a.workspaceRelPath))
            .map((a) => {
              const p = placeMap.get(a.id);
              return {
                id: a.id,
                diskPath: a.diskPath || undefined,
                workspaceRelPath: a.workspaceRelPath || undefined,
                audioUrl: a.audioUrl && a.audioUrl.startsWith('/') ? a.audioUrl : undefined,
                audioDataUrl:
                  a.audioUrl && /^data:audio\//i.test(a.audioUrl) ? a.audioUrl : undefined,
                startSec: p && Number.isFinite(p.startSec) && p.startSec >= 0 ? p.startSec : 0,
                volume:
                  p && typeof p.volume === 'number' && Number.isFinite(p.volume)
                    ? Math.min(2, Math.max(0, p.volume))
                    : 1,
              };
            });
          const html = (sc.code ?? sc.fileContent ?? '').trim();
          const dur =
            typeof sc.durationSec === 'number' && Number.isFinite(sc.durationSec) && sc.durationSec > 0
              ? sc.durationSec
              : estimateSceneDurationSec(html);
          return {
            cardId: sc.id,
            title: sc.title,
            html,
            durationSec: dur,
            sfxVolume: typeof sc.sfxVolume === 'number' ? sc.sfxVolume : inh.sfxVolume ?? 0.35,
            audioTracks: scTracks.length > 0 ? scTracks : undefined,
            duckingRules:
              inh.duckingRules.length > 0
                ? inh.duckingRules.map((r) => ({
                    voiceId: r.voiceCardId,
                    musicId: r.musicCardId,
                    level: r.level,
                  }))
                : undefined,
            videoTrim: inh.videoTrim
              ? {
                  startSec: inh.videoTrim.startSec,
                  endSec: inh.videoTrim.endSec,
                  speed: inh.videoTrim.speed,
                  mute: inh.videoTrim.mute,
                }
              : undefined,
          };
        });

        const globalPlaceMap = new Map(
          (overrideGlobalTracks ?? seqCard.audioTracks ?? []).map((p) => [p.id, p])
        );
        const globalAudioTracksPayload = seqInputs.globalAudios
          .filter((a) => Boolean(a.audioUrl || a.diskPath || a.workspaceRelPath))
          .map((a) => {
            const p = globalPlaceMap.get(a.id);
            return {
              id: a.id,
              diskPath: a.diskPath || undefined,
              workspaceRelPath: a.workspaceRelPath || undefined,
              audioUrl: a.audioUrl && a.audioUrl.startsWith('/') ? a.audioUrl : undefined,
              audioDataUrl:
                a.audioUrl && /^data:audio\//i.test(a.audioUrl) ? a.audioUrl : undefined,
              startSec: p && Number.isFinite(p.startSec) && p.startSec >= 0 ? p.startSec : 0,
              volume:
                p && typeof p.volume === 'number' && Number.isFinite(p.volume)
                  ? Math.min(2, Math.max(0, p.volume))
                  : 0.4,
            };
          });

        const response = await fetch('/api/render-sequence', {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            cardId: seqCard.id,
            title: seqCard.title,
            format: seqInputs.scenes[0]?.card.format || seqCard.format,
            transition: seqCard.sequenceConfig?.transition ?? 'cut',
            fps: 30,
            workspaceFolderPath: workspaceFolderPath || undefined,
            scenes: scenesPayload,
            globalAudioTracks:
              globalAudioTracksPayload.length > 0 ? globalAudioTracksPayload : undefined,
            globalDuckingRules:
              seqInputs.duckingRules.length > 0
                ? seqInputs.duckingRules.map((r) => ({
                    voiceId: r.voiceCardId,
                    musicId: r.musicCardId,
                    level: r.level,
                  }))
                : undefined,
          }),
        });

        if (!response.ok || !response.body) {
          throw new Error('Could not start sequence render.');
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let sseBuffer = '';
        const doneData: {
          fileName?: string;
          mediaUrl?: string;
          workspaceRelPath?: string;
          diskPath?: string;
          durationSec?: number;
        } = {};

        const processBlock = (block: string) => {
          const lines = block.split(/\r?\n/);
          let eventName = 'message';
          const dataLines: string[] = [];
          for (const line of lines) {
            if (line.startsWith('event:')) eventName = line.slice(6).trim();
            else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
          }
          if (dataLines.length === 0) return;
          const parsed = JSON.parse(dataLines.join('\n')) as {
            percent?: number;
            stage?: string;
            fileName?: string;
            mediaUrl?: string;
            workspaceRelPath?: string;
            diskPath?: string;
            durationSec?: number;
            error?: string;
          };
          if (eventName === 'progress') {
            setCards((prev) =>
              prev.map((c) =>
                c.id === seqCard.id
                  ? {
                      ...c,
                      progressPercent: parsed.percent ?? c.progressPercent,
                      progressStage: parsed.stage ?? c.progressStage,
                    }
                  : c
              )
            );
          } else if (eventName === 'done') {
            doneData.fileName = parsed.fileName;
            doneData.mediaUrl = parsed.mediaUrl;
            doneData.workspaceRelPath = parsed.workspaceRelPath;
            doneData.diskPath = parsed.diskPath;
            doneData.durationSec = parsed.durationSec;
          } else if (eventName === 'error') {
            throw new Error(parsed.error || 'Sequence render error.');
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          sseBuffer += decoder.decode(value, { stream: true });
          const blocks = sseBuffer.split(/\r?\n\r?\n/);
          sseBuffer = blocks.pop() ?? '';
          for (const block of blocks) {
            if (block.trim()) processBlock(block);
          }
        }
        if (sseBuffer.trim()) processBlock(sseBuffer);

        let finalRelPath = doneData.workspaceRelPath;
        let finalDiskPath = doneData.diskPath;
        if (!finalRelPath && dirHandleRef.current && doneData.mediaUrl && doneData.fileName) {
          const saved = await saveFileToWorkspace(doneData.fileName, '', {
            remoteUrl: doneData.mediaUrl,
            subDir: 'output',
          });
          finalRelPath = saved?.relPath;
          finalDiskPath = finalDiskPath || saved?.diskPath;
        }

        const renderCardId = doneData.mediaUrl ? `seq-out-${Date.now()}` : null;
        const spawnedFormat: SceneFormat = seqInputs.scenes[0]?.card.format || seqCard.format;
        const renderedVideoCard: CanvasCard | null =
          doneData.mediaUrl && renderCardId
            ? {
                id: renderCardId,
                cardType: 'video',
                videoSourceType: 'media-video',
                x: seqCard.x + 420,
                y: seqCard.y,
                title: doneData.fileName || `${seqCard.title}.mp4`,
                fileName: doneData.fileName,
                summary: `${seqInputs.scenes.length} ${activeLang === 'ru' ? 'сцен' : 'scenes'}`,
                version: 1,
                format: spawnedFormat,
                status: 'ready',
                mediaUrl: doneData.mediaUrl,
                durationSec: doneData.durationSec,
                workspaceRelPath: finalRelPath,
                diskPath: finalDiskPath,
                costRub: 0,
                usage: { prompt_tokens: 0, completion_tokens: 0, cached_tokens: 0 },
                modelId: 'sequence-render',
                modelLabel: 'Sequence MP4',
                createdAt: formatTime(),
                parentId: seqCard.id,
              }
            : null;

        setCards((prev) => {
          const updated = prev.map((c) =>
            c.id === seqCard.id
              ? {
                  ...c,
                  status: 'ready' as const,
                  progressPercent: 100,
                  progressStage: undefined,
                  workspaceRelPath: finalRelPath ?? c.workspaceRelPath,
                  diskPath: finalDiskPath ?? c.diskPath,
                  sequenceConfig: {
                    ...(c.sequenceConfig ?? DEFAULT_SEQUENCE_CONFIG),
                    outputUrl: doneData.mediaUrl,
                    outputFileName: doneData.fileName,
                    outputDurationSec: doneData.durationSec,
                  },
                }
              : c
          );
          return renderedVideoCard ? [...updated, renderedVideoCard] : updated;
        });
        if (renderCardId) {
          const execConnId = `conn-seq-out-${Date.now()}`;
          setConnections((prevConns) => [
            ...prevConns,
            {
              id: execConnId,
              fromCardId: seqCard.id,
              fromSide: 'right',
              fromPinId: 'exec-out',
              toCardId: renderCardId,
              toSide: 'left',
              color: 'white',
              pinType: 'exec',
              label: 'MP4',
            },
          ]);
        }
        if (finalRelPath) showToast(tRef.current.toasts.renderVideoReady(finalRelPath));
        else if (doneData.fileName) showToast(tRef.current.toasts.renderVideoFilename(doneData.fileName));
      } catch (err) {
        const isAborted = err instanceof Error && err.name === 'AbortError';
        setCards((prev) =>
          prev.map((c) =>
            c.id === seqCard.id
              ? { ...c, status: 'ready', progressPercent: undefined, progressStage: undefined }
              : c
          )
        );
        if (!isAborted) {
          showToast(err instanceof Error ? err.message : tRef.current.toasts.generationErrorFallback);
        }
      } finally {
        delete renderControllersRef.current[seqCard.id];
      }
    },
    [activeLang, cards, connections, saveFileToWorkspace, showToast, workspaceFolderPath]
  );

  const handleRenderSequence = useCallback(
    (seqCard: CanvasCard) => {
      if (seqCard.status === 'rendering') return;
      const seqInputs = getSequenceInputs(seqCard.id, cards, connections);
      if (seqInputs.scenes.length === 0) {
        showToast(tRef.current.nodeLibrary.extraNodes.sequenceNoScenes);
        return;
      }
      const usableGlobalAudios = seqInputs.globalAudios.filter((a) =>
        Boolean(a.audioUrl || a.diskPath || a.workspaceRelPath)
      );
      if (usableGlobalAudios.length > 0) {
        setMixerPendingCardId(seqCard.id);
        return;
      }
      void executeRenderSequence(seqCard);
    },
    [cards, connections, executeRenderSequence, showToast]
  );

  const handleCancelPromptGeneration = useCallback(
    (promptCardId: string) => {
      const controller = promptAbortControllersRef.current[promptCardId];
      if (controller) {
        controller.abort();
        delete promptAbortControllersRef.current[promptCardId];
      }
      setPromptProgressById((prev) => {
        if (!prev[promptCardId]) return prev;
        const next = { ...prev };
        delete next[promptCardId];
        return next;
      });
      showToast(activeLang === 'ru' ? 'Генерация остановлена.' : 'Generation stopped.');
    },
    [activeLang, showToast]
  );

  const handleRunPromptGeneration = useCallback(
    async (promptCard: CanvasCard) => {
      if (promptAbortControllersRef.current[promptCard.id]) return;
      const currT = tRef.current;
      const isGenerator = promptCard.cardType === 'generator';
      const genCfg = promptCard.generatorConfig ?? DEFAULT_GENERATOR_CONFIG;
      const promptCfg: PromptNodeConfig = isGenerator
        ? {
            promptText: genCfg.promptText ?? '',
            mode: genCfg.pipelineMode ?? 'sequential',
            autoRenderSequence: Boolean(genCfg.autoRenderSequence),
          }
        : (promptCard.promptConfig ?? DEFAULT_PROMPT_CONFIG);
      const links = getPromptNodeLinks(promptCard.id, cards, connections);
      const targetScenes = links.targetScenes.filter(
        (sc) => sc.cardType === 'video' && sc.videoSourceType !== 'media-video'
      );

      // Single generation directly from Generator node when no Empty Scene cards are wired to its right yellow pin
      if (isGenerator && targetScenes.length === 0) {
        const inlinePrompt = (genCfg.promptText ?? '').trim();
        if (!inlinePrompt) {
          showToast(
            activeLang === 'ru'
              ? 'Введите промпт внутри ноды Generator или подключите Empty Scene справа.'
              : 'Enter a prompt inside Generator or wire Empty Scene nodes to the right yellow pin.'
          );
          return;
        }
        await runGeneration(inlinePrompt, [], { targetCard: promptCard });
        return;
      }

      if (targetScenes.length === 0) {
        showToast(
          activeLang === 'ru'
            ? 'Подключите видео-сцены к правому жёлтому пину.'
            : 'Connect video scene nodes to the right yellow output pin.'
        );
        return;
      }

      const enabledModels = settings.models.filter((m) => m.enabled);
      const modelMeta =
        findModelBySelectionKey(enabledModels, selectedModelId) ?? enabledModels[0];
      const owningProvider =
        (settings.providers ?? []).find((p) => p.id === modelMeta?.providerId) ??
        settings.providers?.[0];
      const targetApiBaseUrl = (owningProvider?.apiBaseUrl ?? settings.apiBaseUrl).trim();
      const targetApiKey = (owningProvider?.apiKey ?? settings.apiKey).trim();

      const getHost = (urlStr: string): string => {
        try {
          return new URL(urlStr.trim()).hostname.toLowerCase();
        } catch {
          return '';
        }
      };
      const targetHost = getHost(targetApiBaseUrl);
      const isLocalProvider =
        targetHost === 'localhost' ||
        targetHost === '127.0.0.1' ||
        targetHost === '::1' ||
        targetHost === '[::1]';
      const serverHost = serverConfig?.apiBaseUrl ? getHost(serverConfig.apiBaseUrl) : '';
      const canUseServerKey = Boolean(
        serverConfig?.hasServerApiKey &&
          (!settings.providers?.length || (targetHost && targetHost === serverHost))
      );

      if (!targetApiKey && !canUseServerKey && !isLocalProvider) {
        showToast(
          owningProvider?.name
            ? currT.toasts.missingApiKeyForProvider(owningProvider.name)
            : currT.toasts.missingApiKeyGeneric
        );
        setSettingsOpen(true);
        return;
      }
      if (!modelMeta) {
        showToast(currT.toasts.enableModelFirst);
        setSettingsOpen(true);
        return;
      }

      const controller = new AbortController();
      promptAbortControllersRef.current[promptCard.id] = controller;
      const cardsSnapshot = cards;
      const connectionsSnapshot = connections;
      const audioLabelMap = buildAudioLabelMap(cardsSnapshot);
      const enabledRules = workspaceRules
        .filter((r) => r.enabled)
        .map((r) => ({ name: r.name, content: r.content }));
      const total = targetScenes.length;
      const basePromptText = promptCfg.promptText.trim();
      const mode = promptCfg.mode === 'parallel' ? 'parallel' : 'sequential';
      const startedAt = Date.now();
      const targetChatId = activeChatId;
      const progressMsgId = `prompt-log-${promptCard.id}-${startedAt}`;
      let completedCount = 0;
      let failedCount = 0;
      let accumulatedCostRub = 0;
      const sceneLines: string[] = [];
      const priorSceneSummaries: Array<{ title: string; summary: string }> = [];

      const formatElapsed = () => `${Math.max(0, (Date.now() - startedAt) / 1000).toFixed(1)}s`;
      const buildProgressText = (currentIdx: number, statusLine?: string) => {
        const header =
          activeLang === 'ru'
            ? `Prompt (${mode === 'parallel' ? 'параллельно' : 'по цепочке'}) · Сцена ${Math.min(currentIdx, total)}/${total} · ${modelMeta.label} · ${formatElapsed()} · ${accumulatedCostRub.toFixed(2)} ₽`
            : `Prompt (${mode === 'parallel' ? 'parallel' : 'sequential'}) · Scene ${Math.min(currentIdx, total)}/${total} · ${modelMeta.label} · ${formatElapsed()} · ${accumulatedCostRub.toFixed(2)} ₽`;
        const lines = [header, ...sceneLines];
        if (statusLine) lines.push(statusLine);
        return lines.join('\n');
      };

      const progressMessage: ChatMessage = {
        id: progressMsgId,
        role: 'assistant',
        text: buildProgressText(
          0,
          activeLang === 'ru' ? 'Подготовка генерации...' : 'Preparing generation...'
        ),
        timestamp: formatTime(),
        status: 'generating',
        modelLabel: modelMeta.label,
      };

      setChatSessions((prev) =>
        prev.map((s) =>
          s.id === targetChatId ? { ...s, messages: [...s.messages, progressMessage] } : s
        )
      );

      const updateChatProgress = (
        currentIdx: number,
        status: ChatMessage['status'],
        statusLine?: string,
        finalCost?: number
      ) => {
        setChatSessions((prev) =>
          prev.map((s) =>
            s.id === targetChatId
              ? {
                  ...s,
                  messages: s.messages.map((m) =>
                    m.id === progressMsgId
                      ? {
                          ...m,
                          status,
                          text: buildProgressText(currentIdx, statusLine),
                          ...(finalCost !== undefined ? { costRub: finalCost } : {}),
                        }
                      : m
                  ),
                }
              : s
          )
        );
      };

      // Also include any assets wired directly into the Prompt node itself
      const promptInherited = getInheritedAssets(promptCard.id, cardsSnapshot, connectionsSnapshot);

      const generateOneScene = async (i: number): Promise<CanvasCard | null> => {
        if (controller.signal.aborted) return null;
        const scene = targetScenes[i];
        const inherited = getInheritedAssets(scene.id, cardsSnapshot, connectionsSnapshot);
        const mergedAudioMap = new Map<string, CanvasCard>();
        for (const a of [...promptInherited.audios, ...inherited.audios]) mergedAudioMap.set(a.id, a);
        const mergedImageMap = new Map<string, CanvasCard>();
        for (const img of [...promptInherited.images, ...inherited.images]) mergedImageMap.set(img.id, img);
        const mergedFileMap = new Map<string, CanvasCard>();
        for (const f of [...promptInherited.files, ...inherited.files]) mergedFileMap.set(f.id, f);
        const mergedVideoRefMap = new Map<string, CanvasCard>();
        for (const r of [...promptInherited.videoRefs, ...inherited.videoRefs]) mergedVideoRefMap.set(r.id, r);

        const linkedAudioPayload = Array.from(mergedAudioMap.values()).map((a) => ({
          id: a.id,
          label: audioLabelMap.get(a.id),
          customName: a.customName,
          title: a.title,
          fileName: a.fileName,
          modelId: a.modelId,
          audioUrl: a.audioUrl,
          workspaceRelPath: a.workspaceRelPath,
          durationSec: a.durationSec,
          voiceLabel: a.voiceLabel,
          audioText: a.audioText,
        }));
        const imagePreps = { ...promptInherited.imagePreps, ...inherited.imagePreps };
        const linkedImagesPayload = Array.from(mergedImageMap.values()).map((img) => ({
          id: img.id,
          title: img.title,
          fileName: img.fileName,
          workspaceRelPath: img.workspaceRelPath,
          diskPath: img.diskPath,
          previewImageUrl: img.previewImageUrl,
          ...(imagePreps[img.id] ? { imagePrep: imagePreps[img.id] } : {}),
        }));
        const linkedFilesPayload = Array.from(mergedFileMap.values()).map((file) => ({
          id: file.id,
          title: file.title,
          fileName: file.fileName,
          fileExt: file.fileExt,
          workspaceRelPath: file.workspaceRelPath,
          fileContent: file.fileContent,
        }));
        const linkedVideoRefsPayload = Array.from(mergedVideoRefMap.values()).map((ref) => ({
          id: ref.id,
          title: ref.title,
          version: ref.version,
          format: ref.format,
          workspaceRelPath: ref.workspaceRelPath,
          mediaUrl:
            ref.mediaUrl ||
            (ref.workspaceRelPath && /^(?:media|videos)\//i.test(ref.workspaceRelPath)
              ? `/${ref.workspaceRelPath.replace(/^\/+/, '')}`
              : undefined),
          videoSourceType: ref.videoSourceType,
          fileName: ref.fileName,
          durationSec: ref.durationSec,
        }));

        const effectiveVideoTrim = inherited.videoTrim || promptInherited.videoTrim;
        const scriptChunks =
          inherited.scriptChunks.length > 0 ? inherited.scriptChunks : promptInherited.scriptChunks;
        const chunkText = scriptChunks
          .map((ch) => ch.text.trim())
          .filter(Boolean)
          .join('\n');

        const promptParts: string[] = [];
        if (basePromptText) {
          promptParts.push(
            activeLang === 'ru'
              ? `Общая режиссёрская задача:\n${basePromptText}`
              : `Overall director brief:\n${basePromptText}`
          );
        }
        if (mode === 'sequential' && priorSceneSummaries.length > 0) {
          const prevCtx = priorSceneSummaries
            .slice(-3)
            .map((p, idx) => `- ${idx + 1}. ${p.title}: ${p.summary}`)
            .join('\n');
          promptParts.push(
            activeLang === 'ru'
              ? `Контекст предыдущих сцен (сохраняй единый визуальный стиль и плавное продолжение):\n${prevCtx}`
              : `Previous scene context (maintain visual continuity):\n${prevCtx}`
          );
        }
        if (chunkText) {
          promptParts.push(
            activeLang === 'ru'
              ? `Создай выразительную анимированную сцену #${i + 1} по фрагменту сценария:\n${chunkText}`
              : `Create an expressive animated scene #${i + 1} for this script chunk:\n${chunkText}`
          );
        } else {
          promptParts.push(
            activeLang === 'ru'
              ? `Создай анимированную сцену #${i + 1}: ${scene.title || `Сцена ${i + 1}`}`
              : `Create animated scene #${i + 1}: ${scene.title || `Scene ${i + 1}`}`
          );
        }
        const scenePrompt = promptParts.join('\n\n');

        setCards((prev) =>
          prev.map((c) =>
            c.id === scene.id
              ? {
                  ...c,
                  status: 'rendering',
                  errorMessage: undefined,
                  progressPercent: 1,
                  progressStage: `${i + 1}/${total} · ${currT.cards.generatingStage}`,
                  modelId: modelMeta.id,
                  modelLabel: modelMeta.label,
                }
              : c
          )
        );

        try {
          const response = await fetch('/api/generate', {
            method: 'POST',
            signal: controller.signal,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              prompt: scenePrompt,
              modelId: modelMeta.id,
              modelKind: modelMeta.kind,
              format: scene.format,
              attachments: [],
              linkedAudio: linkedAudioPayload.length > 0 ? linkedAudioPayload : undefined,
              linkedImages: linkedImagesPayload.length > 0 ? linkedImagesPayload : undefined,
              linkedFiles: linkedFilesPayload.length > 0 ? linkedFilesPayload : undefined,
              linkedVideoRefs:
                linkedVideoRefsPayload.length > 0 ? linkedVideoRefsPayload : undefined,
              styleVariables: inherited.styleConfig || promptInherited.styleConfig || undefined,
              subtitlesStyle: inherited.subtitlesConfig || promptInherited.subtitlesConfig || undefined,
              videoTrim: effectiveVideoTrim
                ? {
                    startSec: effectiveVideoTrim.startSec,
                    endSec: effectiveVideoTrim.endSec,
                    speed: effectiveVideoTrim.speed,
                    mute: effectiveVideoTrim.mute,
                  }
                : undefined,
              scriptChunks:
                scriptChunks.length > 0
                  ? scriptChunks.map((ch) => ({
                      id: ch.id,
                      label: ch.label,
                      timecode: ch.timecode,
                      text: ch.text,
                      ...(typeof ch.targetDurationSec === 'number' &&
                      Number.isFinite(ch.targetDurationSec) &&
                      ch.targetDurationSec > 0
                        ? { targetDurationSec: ch.targetDurationSec }
                        : {}),
                    }))
                  : undefined,
              workspaceFolderPath: workspaceFolderPath || undefined,
              workspaceRules: enabledRules,
              history: [],
              apiKey: targetApiKey,
              apiBaseUrl: targetApiBaseUrl,
            }),
          });

          type ChainDonePayload = {
            result?: {
              cardType: 'video';
              videoSourceType: 'scene' | 'media-video';
              title: string;
              summary: string;
              runtime?: 'html-gsap' | 'react-motion';
              code?: string;
              mediaUrl?: string;
              durationSec?: number;
              audioTracks?: SceneAudioTrackPlacement[];
            };
            usage?: TokenUsage;
            error?: string;
          };

          let payload: ChainDonePayload | null = null;
          const respType = (response.headers.get('content-type') || '').toLowerCase();

          if (respType.includes('text/event-stream') && response.body) {
            const reader = response.body.getReader();
            const decoder = new TextDecoder('utf-8');
            let sseBuffer = '';

            const processBlock = (block: string) => {
              const lines = block.split(/\r?\n/);
              let eventName = 'message';
              const dataLines: string[] = [];
              for (const line of lines) {
                if (line.startsWith('event:')) eventName = line.slice(6).trim();
                else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
              }
              if (dataLines.length === 0) return;
              const parsed = JSON.parse(dataLines.join('\n')) as ChainDonePayload & {
                telemetry?: GenerationTelemetry;
                partialCode?: string;
              };
              if (eventName === 'progress') {
                if (
                  parsed.telemetry?.progressPercent !== undefined ||
                  parsed.telemetry?.stage ||
                  parsed.partialCode
                ) {
                  setCards((prev) =>
                    prev.map((c) =>
                      c.id === scene.id
                        ? {
                            ...c,
                            progressPercent: parsed.telemetry?.progressPercent ?? c.progressPercent,
                            progressStage: parsed.telemetry?.stage
                              ? `${i + 1}/${total} · ${parsed.telemetry.stage}`
                              : c.progressStage,
                            code:
                              parsed.partialCode && parsed.partialCode !== c.code
                                ? parsed.partialCode
                                : c.code,
                          }
                        : c
                    )
                  );
                }
              } else if (eventName === 'done') {
                payload = parsed;
              } else if (eventName === 'error') {
                throw new Error(parsed.error || currT.toasts.generationErrorFallback);
              }
            };

            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              sseBuffer += decoder.decode(value, { stream: true });
              const blocks = sseBuffer.split(/\r?\n\r?\n/);
              sseBuffer = blocks.pop() ?? '';
              for (const block of blocks) {
                if (block.trim()) processBlock(block);
              }
            }
            if (sseBuffer.trim()) processBlock(sseBuffer);
          } else {
            payload = (await response.json()) as ChainDonePayload;
          }

          if (!response.ok || !payload?.result) {
            throw new Error(payload?.error || currT.toasts.generationErrorFallback);
          }

          const res = payload.result;
          const usage: TokenUsage = payload.usage ?? {
            prompt_tokens: 0,
            completion_tokens: 0,
            cached_tokens: 0,
          };
          const costRub = calculateCostRub(usage, modelMeta.pricing);
          accumulatedCostRub += costRub;

          let savedMeta: { relPath: string; diskPath?: string } | undefined;
          if (res.videoSourceType === 'scene' && res.code) {
            const sceneFileName = `${sanitizeBaseName(res.title, `scene_${i + 1}`)}_v1.html`;
            savedMeta = await saveFileToWorkspace(sceneFileName, res.code, { subDir: 'output' });
          }

          const maxLinkedAudioDur = linkedAudioPayload.reduce((acc, a) => {
            const d = Number(a.durationSec);
            return Number.isFinite(d) && d > acc ? d : acc;
          }, 0);
          const splitterTargetDur = scriptChunks.reduce<number | null>((best, ch) => {
            const d = Number(ch.targetDurationSec);
            if (!Number.isFinite(d) || d <= 0) return best;
            const clamped = Math.min(120, Math.max(1, d));
            return best === null || clamped > best ? clamped : best;
          }, null);
          const serverDur =
            typeof res.durationSec === 'number' &&
            Number.isFinite(res.durationSec) &&
            res.durationSec > 0
              ? Math.min(120, Math.max(1, res.durationSec))
              : null;
          const resolvedDurationSec =
            (maxLinkedAudioDur > 0 ? Math.min(120, Math.ceil(maxLinkedAudioDur)) : null) ??
            splitterTargetDur ??
            serverDur ??
            (res.code ? estimateSceneDurationSec(res.code) : 6);

          const updatedScene: CanvasCard = {
            ...scene,
            cardType: 'video',
            videoSourceType: res.videoSourceType || 'scene',
            title: res.title || scene.title,
            summary: res.summary || scene.summary,
            runtime: res.runtime ?? scene.runtime,
            code: res.code ?? scene.code,
            mediaUrl: res.mediaUrl ?? scene.mediaUrl,
            durationSec: resolvedDurationSec,
            audioTracks:
              Array.isArray(res.audioTracks) && res.audioTracks.length > 0
                ? res.audioTracks
                : scene.audioTracks,
            workspaceRelPath: savedMeta?.relPath ?? scene.workspaceRelPath,
            diskPath: savedMeta?.diskPath ?? scene.diskPath,
            status: 'ready',
            progressPercent: 100,
            progressStage: undefined,
            errorMessage: undefined,
            costRub,
            usage,
          };

          setCards((prev) => prev.map((c) => (c.id === scene.id ? updatedScene : c)));
          completedCount += 1;
          priorSceneSummaries.push({
            title: updatedScene.title,
            summary: (updatedScene.summary || '').slice(0, 180),
          });
          sceneLines.push(`✓ ${i + 1}. ${updatedScene.title} (${costRub.toFixed(2)} ₽)`);
          setPromptProgressById((prev) => ({
            ...prev,
            [promptCard.id]: { current: completedCount + failedCount, total },
          }));
          updateChatProgress(completedCount + failedCount, 'generating');
          return updatedScene;
        } catch (sceneErr) {
          const aborted = sceneErr instanceof Error && sceneErr.name === 'AbortError';
          setCards((prev) =>
            prev.map((c) =>
              c.id === scene.id
                ? {
                    ...c,
                    status: aborted ? 'ready' : 'error',
                    progressPercent: undefined,
                    progressStage: undefined,
                    errorMessage: aborted
                      ? undefined
                      : sceneErr instanceof Error
                        ? sceneErr.message
                        : currT.toasts.generationErrorFallback,
                  }
                : c
            )
          );
          if (!aborted) {
            failedCount += 1;
            const errMsg =
              sceneErr instanceof Error ? sceneErr.message : currT.toasts.generationErrorFallback;
            sceneLines.push(`✗ ${i + 1}. ${scene.title} — ${errMsg.slice(0, 80)}`);
            updateChatProgress(completedCount + failedCount, 'generating');
          }
          return null;
        }
      };

      const generatedMap = new Map<string, CanvasCard>();
      try {
        setPromptProgressById((prev) => ({
          ...prev,
          [promptCard.id]: { current: 1, total },
        }));

        if (mode === 'sequential') {
          for (let i = 0; i < total; i++) {
            if (controller.signal.aborted) break;
            setPromptProgressById((prev) => ({
              ...prev,
              [promptCard.id]: { current: i + 1, total },
            }));
            updateChatProgress(
              i + 1,
              'generating',
              activeLang === 'ru'
                ? `Генерация сцены ${i + 1}/${total}: ${targetScenes[i].title}...`
                : `Generating scene ${i + 1}/${total}: ${targetScenes[i].title}...`
            );
            const resultCard = await generateOneScene(i);
            if (resultCard) generatedMap.set(resultCard.id, resultCard);
          }
        } else {
          // Parallel worker pool with concurrency 3
          let cursor = 0;
          const concurrency = Math.min(3, total);
          const worker = async () => {
            while (!controller.signal.aborted) {
              const idx = cursor++;
              if (idx >= total) break;
              const resultCard = await generateOneScene(idx);
              if (resultCard) generatedMap.set(resultCard.id, resultCard);
            }
          };
          await Promise.all(Array.from({ length: concurrency }, () => worker()));
        }

        const finalStatus: ChatMessage['status'] = controller.signal.aborted
          ? 'aborted'
          : failedCount > 0 && completedCount === 0
            ? 'error'
            : undefined;
        const finalSummary = controller.signal.aborted
          ? activeLang === 'ru'
            ? `Остановлено. Готово: ${completedCount}/${total}.`
            : `Stopped. Completed: ${completedCount}/${total}.`
          : activeLang === 'ru'
            ? `Готово: ${completedCount} из ${total} сцен. Итого: ${accumulatedCostRub.toFixed(2)} ₽.`
            : `Done: ${completedCount} of ${total} scenes. Total: ${accumulatedCostRub.toFixed(2)} ₽.`;
        updateChatProgress(completedCount + failedCount, finalStatus, finalSummary, accumulatedCostRub);

        if (accumulatedCostRub > 0) {
          setChatSessions((prev) =>
            prev.map((s) =>
              s.id === targetChatId
                ? {
                    ...s,
                    lastCostRub: accumulatedCostRub,
                    sessionCostRub: (s.sessionCostRub || 0) + accumulatedCostRub,
                  }
                : s
            )
          );
        }

        if (!controller.signal.aborted) {
          showToast(finalSummary);
          // Auto-render downstream Sequence if enabled and any scene completed
          if (promptCfg.autoRenderSequence && generatedMap.size > 0) {
            const targetIdSet = new Set(targetScenes.map((s) => s.id));
            const downstreamSeq = cardsSnapshot.find(
              (c) =>
                c.cardType === 'sequence' &&
                connectionsSnapshot.some(
                  (conn) =>
                    conn.toCardId === c.id && targetIdSet.has(conn.fromCardId)
                )
            );
            if (downstreamSeq) {
              setTimeout(() => {
                void executeRenderSequence(downstreamSeq);
              }, 250);
            }
          }
        }
      } finally {
        delete promptAbortControllersRef.current[promptCard.id];
        setPromptProgressById((prev) => {
          if (!prev[promptCard.id]) return prev;
          const next = { ...prev };
          delete next[promptCard.id];
          return next;
        });
      }
    },
    [
      activeChatId,
      activeLang,
      cards,
      connections,
      executeRenderSequence,
      saveFileToWorkspace,
      selectedModelId,
      serverConfig,
      settings,
      showToast,
      workspaceFolderPath,
      workspaceRules,
    ]
  );

  const handleSplitScriptWithAudio = useCallback(
    async (card: CanvasCard, chunks: ScriptSplitterConfig['chunks']) => {
      const linkedAudio = getSplitterInputAudio(card.id, cards, connections);
      if (!linkedAudio) return;
      setSplittingAudioCardIds((prev) => ({ ...prev, [card.id]: true }));
      try {
        const pendingUpload = pendingUploadsRef.current[linkedAudio.id];
        const resolvedUpload = pendingUpload ? await pendingUpload : undefined;
        const resolvedSource = {
          title: linkedAudio.title,
          fileName: resolvedUpload?.fileName || linkedAudio.fileName,
          diskPath: resolvedUpload?.diskPath || linkedAudio.diskPath,
          workspaceRelPath: resolvedUpload?.workspaceRelPath || linkedAudio.workspaceRelPath,
          mediaUrl: resolvedUpload?.mediaUrl || linkedAudio.mediaUrl,
          audioUrl:
            (linkedAudio.cardType === 'audio' ? resolvedUpload?.mediaUrl : undefined) ||
            linkedAudio.audioUrl,
          durationSec: linkedAudio.durationSec,
        };
        const resp = await fetch('/api/split-audio', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            source: resolvedSource,
            chunks: chunks.map((ch) => ({
              id: ch.id,
              index: ch.index,
              label: ch.label,
              startSec: ch.startSec,
              endSec: ch.endSec,
            })),
            targetDurationSec: card.splitterConfig?.targetDurationSec ?? 8,
          }),
        });
        const data = (await resp.json()) as {
          chunks?: Array<{
            id: string;
            index: number;
            label?: string;
            timecode?: string;
            text?: string;
            startSec: number;
            endSec: number;
            durationSec: number;
            audioUrl: string;
            audioFileName: string;
            workspaceRelPath: string;
            diskPath: string;
          }>;
          error?: string;
        };
        if (!resp.ok || !Array.isArray(data.chunks)) {
          throw new Error(
            data.error ||
              (activeLang === 'ru'
                ? 'Не удалось нарезать аудио по паузам.'
                : 'Failed to split audio at pauses.')
          );
        }
        const fmtTc = (s: number) => {
          const clamped = Math.max(0, Math.round(s));
          return `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(clamped % 60).padStart(2, '0')}`;
        };
        let mergedChunks: ScriptSplitterConfig['chunks'];
        if (chunks.length === 0) {
          // Autonomous audio-only split: build chunk entries straight from server output
          mergedChunks = data.chunks.map((hit, idx) => ({
            id: hit.id || `scene-${idx}-${Date.now()}`,
            index: typeof hit.index === 'number' ? hit.index : idx,
            label: hit.label || `Scene ${idx + 1}`,
            startSec: hit.startSec,
            endSec: hit.endSec,
            timecode: hit.timecode || `${fmtTc(hit.startSec)}–${fmtTc(hit.endSec)}`,
            text: hit.text ?? '',
            audioUrl: hit.audioUrl,
            audioFileName: hit.audioFileName,
            workspaceRelPath: hit.workspaceRelPath,
            diskPath: hit.diskPath,
            audioDurationSec: hit.durationSec,
          }));
        } else {
          const byId = new Map(data.chunks.map((r) => [r.id, r]));
          const byIndex = new Map(data.chunks.map((r) => [r.index, r]));
          mergedChunks = chunks.map((ch) => {
            const hit = byId.get(ch.id) ?? byIndex.get(ch.index);
            if (!hit) return ch;
            return {
              ...ch,
              startSec: hit.startSec,
              endSec: hit.endSec,
              timecode: hit.timecode || `${fmtTc(hit.startSec)}–${fmtTc(hit.endSec)}`,
              audioUrl: hit.audioUrl,
              audioFileName: hit.audioFileName,
              workspaceRelPath: hit.workspaceRelPath,
              diskPath: hit.diskPath,
              audioDurationSec: hit.durationSec,
            };
          });
        }
        setCards((prev) =>
          prev.map((c) =>
            c.id === card.id && c.cardType === 'splitter'
              ? {
                  ...c,
                  splitterConfig: {
                    ...(c.splitterConfig ?? DEFAULT_SPLITTER_CONFIG),
                    chunks: mergedChunks,
                  },
                }
              : c
          )
        );
        showToast(
          activeLang === 'ru'
            ? `Аудио нарезано на ${data.chunks.length} фрагм. по паузам.`
            : `Audio sliced into ${data.chunks.length} clips at pauses.`
        );
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : activeLang === 'ru'
              ? 'Ошибка нарезки аудио.'
              : 'Audio split error.'
        );
      } finally {
        setSplittingAudioCardIds((prev) => {
          if (!prev[card.id]) return prev;
          const next = { ...prev };
          delete next[card.id];
          return next;
        });
      }
    },
    [activeLang, cards, connections, showToast]
  );

  const handleTranscribeSplitter = useCallback(
    async (card: CanvasCard, autoSplitAfter = true) => {
      const linkedMedia = getSplitterInputAudio(card.id, cards, connections);
      if (!linkedMedia) return;
      setTranscribingCardIds((prev) => ({ ...prev, [card.id]: true }));
      try {
        const pendingUpload = pendingUploadsRef.current[linkedMedia.id];
        const resolvedUpload = pendingUpload ? await pendingUpload : undefined;
        const resolvedSource = {
          title: linkedMedia.title,
          fileName: resolvedUpload?.fileName || linkedMedia.fileName,
          diskPath: resolvedUpload?.diskPath || linkedMedia.diskPath,
          workspaceRelPath: resolvedUpload?.workspaceRelPath || linkedMedia.workspaceRelPath,
          mediaUrl: resolvedUpload?.mediaUrl || linkedMedia.mediaUrl,
          audioUrl:
            (linkedMedia.cardType === 'audio' ? resolvedUpload?.mediaUrl : undefined) ||
            linkedMedia.audioUrl,
          durationSec: linkedMedia.durationSec,
        };
        const hasDiskOrServerUrl = Boolean(
          resolvedSource.diskPath ||
            resolvedSource.workspaceRelPath ||
            (resolvedSource.mediaUrl &&
              !resolvedSource.mediaUrl.startsWith('data:') &&
              !resolvedSource.mediaUrl.startsWith('blob:')) ||
            (resolvedSource.audioUrl &&
              !resolvedSource.audioUrl.startsWith('data:') &&
              !resolvedSource.audioUrl.startsWith('blob:'))
        );
        if (!hasDiskOrServerUrl) {
          throw new Error(
            activeLang === 'ru'
              ? 'Файл ещё не сохранён на диск. Подождите окончания загрузки или перетащите файл снова.'
              : 'File is not saved to disk yet. Please wait for upload or drop the file again.'
          );
        }

        const owningProvider = (settings.providers ?? []).find((p) => p.apiKey?.trim());
        const resp = await fetch('/api/transcribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            source: resolvedSource,
            apiKey: (owningProvider?.apiKey || settings.apiKey || '').trim() || undefined,
            apiBaseUrl: (owningProvider?.apiBaseUrl || settings.apiBaseUrl || '').trim() || undefined,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          engine?: string;
          text?: string;
          segments?: Array<{ startSec: number; endSec: number; text: string }>;
          error?: string;
        };
        if (!resp.ok || !data.ok) {
          throw new Error(
            data.error ||
              (activeLang === 'ru'
                ? 'Не удалось распознать речь.'
                : 'Speech transcription failed.')
          );
        }

        const transcript = (data.text || '').trim();
        const segs = Array.isArray(data.segments) ? data.segments : [];
        const targetSec = card.splitterConfig?.targetDurationSec ?? 8;
        const fmtTc = (s: number) => {
          const clamped = Math.max(0, Math.round(s));
          return `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(clamped % 60).padStart(2, '0')}`;
        };

        // Group real Whisper segments into scene chunks aligned to targetDurationSec
        const builtChunks: ScriptSplitterConfig['chunks'] = [];
        if (segs.length > 0) {
          let groupStart = segs[0].startSec;
          let groupEnd = segs[0].endSec;
          let groupTexts: string[] = [segs[0].text];
          for (let i = 1; i < segs.length; i++) {
            const seg = segs[i];
            const projectedDur = seg.endSec - groupStart;
            if (projectedDur > targetSec && groupTexts.length > 0) {
              const idx = builtChunks.length;
              builtChunks.push({
                id: `scene-${idx}`,
                index: idx,
                label: `Scene ${idx + 1}`,
                startSec: Number(groupStart.toFixed(2)),
                endSec: Number(groupEnd.toFixed(2)),
                timecode: `${fmtTc(groupStart)}–${fmtTc(groupEnd)}`,
                text: groupTexts.join(' ').trim(),
                audioDurationSec: Number(Math.max(1, groupEnd - groupStart).toFixed(2)),
              });
              groupStart = seg.startSec;
              groupEnd = seg.endSec;
              groupTexts = [seg.text];
            } else {
              groupEnd = Math.max(groupEnd, seg.endSec);
              groupTexts.push(seg.text);
            }
          }
          if (groupTexts.length > 0) {
            const idx = builtChunks.length;
            builtChunks.push({
              id: `scene-${idx}`,
              index: idx,
              label: `Scene ${idx + 1}`,
              startSec: Number(groupStart.toFixed(2)),
              endSec: Number(groupEnd.toFixed(2)),
              timecode: `${fmtTc(groupStart)}–${fmtTc(groupEnd)}`,
              text: groupTexts.join(' ').trim(),
              audioDurationSec: Number(Math.max(1, groupEnd - groupStart).toFixed(2)),
            });
          }
        }

        const nextChunks =
          builtChunks.length > 0
            ? builtChunks
            : transcript
              ? splitScriptLocally(transcript, targetSec)
              : [];

        setCards((prev) =>
          prev.map((c) =>
            c.id === card.id && c.cardType === 'splitter'
              ? {
                  ...c,
                  splitterConfig: {
                    ...(c.splitterConfig ?? DEFAULT_SPLITTER_CONFIG),
                    rawText: transcript || (c.splitterConfig?.rawText ?? ''),
                    chunks: nextChunks,
                  },
                }
              : c
          )
        );

        showToast(
          activeLang === 'ru'
            ? `Речь распознана (${data.engine || 'Whisper'}) · ${nextChunks.length} сцен.`
            : `Speech transcribed (${data.engine || 'Whisper'}) · ${nextChunks.length} scenes.`
        );

        if (autoSplitAfter && nextChunks.length > 0) {
          void handleSplitScriptWithAudio(card, nextChunks);
        }
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : activeLang === 'ru'
              ? 'Ошибка распознавания речи.'
              : 'Speech transcription error.'
        );
      } finally {
        setTranscribingCardIds((prev) => {
          if (!prev[card.id]) return prev;
          const next = { ...prev };
          delete next[card.id];
          return next;
        });
      }
    },
    [activeLang, cards, connections, handleSplitScriptWithAudio, settings.apiBaseUrl, settings.apiKey, settings.providers, showToast]
  );

  const handleLoadExampleGraph = useCallback(
    (preset: ExampleGraphPreset = 'shorts') => {
      const isRu = activeLang === 'ru';
      const stamp = Date.now();
      const groupId = `ex-group-${stamp}`;

      const hasExisting = cards.length > 0;
      const startX = hasExisting
        ? Math.round(
            Math.max(
              ...cards.map((c) => c.x + getCardPreviewBox(c.format, c.cardType).width)
            ) + 360
          )
        : 120;
      const startY = hasExisting
        ? Math.round(Math.min(...cards.map((c) => c.y)))
        : 120;

      const sceneBox = getCardPreviewBox(selectedFormat, 'video');
      const sceneW = sceneBox.width;
      const sceneH = sceneBox.height + 42 + 72;

      const padX = 48;
      const gapX = 410;
      const col2StepX = Math.max(gapX, sceneW + 110);
      const col1X = startX + padX;
      const col2X = col1X + gapX;
      const col3X = col2X + col2StepX;
      const stickerRowY = startY + 54;
      const colY = startY + 195;

      const now = formatTime();
      const emptyUsage = { prompt_tokens: 0, completion_tokens: 0, cached_tokens: 0 };

      let exampleCards: CanvasCard[] = [];
      let exampleConnections: CanvasConnection[] = [];
      let exampleStickers: CanvasTextSticker[] = [];
      let exampleGroup: CanvasGroupFrame;
      let groupW = 900;
      let groupH = 680;
      let toastDoneText = '';

      if (preset === 'trim-audio') {
        const srcVideoId = `ex2-src-${stamp}`;
        const duckingId = `ex2-duck-${stamp}`;
        const trimId = `ex2-trim-${stamp}`;
        const xmlId = `ex2-xml-${stamp}`;

        const row1Y = colY;
        const row2Y = row1Y + Math.max(sceneH + 64, 340);
        const rightColX = col1X + Math.max(gapX, sceneW + 110);
        const legendY = row2Y + 335;

        groupW = rightColX + 340 + padX - startX;
        groupH = legendY + 90 - startY;

        exampleCards = [
          {
            id: srcVideoId,
            cardType: 'video',
            videoSourceType: 'scene',
            x: col1X,
            y: row1Y,
            title: isRu ? 'Исходное видео' : 'Source Video',
            summary: isRu
              ? 'Подключите или перетащите исходный ролик'
              : 'Drop or select source video scene',
            version: 1,
            format: selectedFormat,
            status: 'ready',
            costRub: 0,
            usage: emptyUsage,
            modelId: '',
            modelLabel: '',
            createdAt: now,
          },
          {
            id: duckingId,
            cardType: 'ducking',
            x: col1X,
            y: row2Y,
            title: 'Audio Ducking',
            summary: '',
            version: 1,
            format: selectedFormat,
            status: 'ready',
            costRub: 0,
            usage: emptyUsage,
            modelId: '',
            modelLabel: '',
            createdAt: now,
            duckingConfig: { ...DEFAULT_DUCKING_CONFIG },
          },
          {
            id: trimId,
            cardType: 'trim',
            x: rightColX,
            y: row1Y,
            title: isRu ? 'Video Trim / Speed' : 'Video Trim / Speed',
            summary: '',
            version: 1,
            format: selectedFormat,
            status: 'ready',
            costRub: 0,
            usage: emptyUsage,
            modelId: '',
            modelLabel: '',
            createdAt: now,
            trimConfig: { ...DEFAULT_TRIM_CONFIG, startSec: 1, endSec: 9, speed: 1.25 },
          },
          {
            id: xmlId,
            cardType: 'premiere-xml',
            x: rightColX,
            y: row2Y,
            title: 'Premiere XML Cut',
            summary: '',
            version: 1,
            format: selectedFormat,
            status: 'ready',
            costRub: 0,
            usage: emptyUsage,
            modelId: '',
            modelLabel: '',
            createdAt: now,
            premiereXmlConfig: { ...DEFAULT_PREMIERE_XML_CONFIG },
          },
        ];

        exampleConnections = [
          {
            id: `ex2-c-src-trim-${stamp}`,
            fromCardId: srcVideoId,
            fromSide: 'right',
            toCardId: trimId,
            toSide: 'left',
            color: 'white',
            pinType: 'exec',
            label: isRu ? 'Обрезка / Скорость' : 'Trim / Speed',
          },
          {
            id: `ex2-c-src-xml-${stamp}`,
            fromCardId: srcVideoId,
            fromSide: 'right',
            toCardId: xmlId,
            toSide: 'left',
            toPinId: 'xml-video-in',
            color: 'white',
            pinType: 'exec',
            label: isRu ? 'Видеоисточник' : 'Video Source',
          },
          {
            id: `ex2-c-duck-xml-${stamp}`,
            fromCardId: duckingId,
            fromSide: 'right',
            toCardId: xmlId,
            toSide: 'left',
            toPinId: 'xml-audio-in',
            color: 'orange',
            pinType: 'audio',
            label: isRu ? 'Аудио-микс' : 'Audio Mix',
          },
        ];

        exampleGroup = {
          id: groupId,
          x: startX,
          y: startY,
          width: groupW,
          height: groupH,
          title: isRu ? 'Пример 2: Нарезка и звук' : 'Example 2: Trim & Audio',
          color: 'emerald',
        };

        exampleStickers = isRu
          ? [
              {
                id: `ex2-n1-${stamp}`,
                x: col1X,
                y: stickerRowY,
                width: Math.max(320, sceneW),
                text: '1. Исходники (Видео и Дакинг)\nПеретащите видео в верхнюю ноду или сгенерируйте сцену. В Audio Ducking можно подключить голос и музыку для приглушения фона.',
                font: 'sans',
                size: 'sm',
                style: 'glass',
                color: 'amber',
              },
              {
                id: `ex2-n2-${stamp}`,
                x: rightColX,
                y: stickerRowY,
                width: 320,
                text: '2. Тримминг и Premiere XML\nVideo Trim задаёт фрагмент и скорость ролика, а Premiere XML Cut автоматически вырезает тишину в .xml таймлайн.',
                font: 'sans',
                size: 'sm',
                style: 'glass',
                color: 'emerald',
              },
              {
                id: `ex2-n3-${stamp}`,
                x: col1X,
                y: legendY,
                width: rightColX + 320 - col1X,
                text: 'Провода:  🩵 Пунктир — наследование видеопотока  ·  🟠 Оранжевый — аудиодорожки и дакинг',
                font: 'sans',
                size: 'sm',
                style: 'glass',
                color: 'slate',
              },
            ]
          : [
              {
                id: `ex2-n1-${stamp}`,
                x: col1X,
                y: stickerRowY,
                width: Math.max(320, sceneW),
                text: '1. Media & Audio Ducking\nDrop a video into Source Video or generate a scene. Wire Voice and Music into Audio Ducking to auto-attenuate background tracks.',
                font: 'sans',
                size: 'sm',
                style: 'glass',
                color: 'amber',
              },
              {
                id: `ex2-n2-${stamp}`,
                x: rightColX,
                y: stickerRowY,
                width: 320,
                text: '2. Trim & Premiere XML Cut\nVideo Trim / Speed defines start/end seconds and speed; Premiere XML Cut strips pauses into a ready FCP7 .xml timeline.',
                font: 'sans',
                size: 'sm',
                style: 'glass',
                color: 'emerald',
              },
              {
                id: `ex2-n3-${stamp}`,
                x: col1X,
                y: legendY,
                width: rightColX + 320 - col1X,
                text: 'Wires:  🩵 Dashed Cyan — Video context inheritance  ·  🟠 Orange — Audio & ducking routing',
                font: 'sans',
                size: 'sm',
                style: 'glass',
                color: 'slate',
              },
            ];

        toastDoneText = isRu
          ? 'Пример «Нарезка и звук» добавлен на холст.'
          : 'Trim & Audio example added to canvas.';
      } else if (preset === 'talking-head-broll') {
        // Schema A (6 nodes): Talking Head Source + Trim + Whisper Script Splitter + Generator Bus -> Empty Scene -> Sequence
        const srcVideoId = `exA-src-${stamp}`;
        const trimId = `exA-trim-${stamp}`;
        const splitterId = `exA-split-${stamp}`;
        const genId = `exA-gen-${stamp}`;
        const scene1Id = `exA-s1-${stamp}`;
        const seqId = `exA-seq-${stamp}`;

        const row1Y = colY;
        const row2Y = row1Y + Math.max(sceneH + 64, 340);
        const col4X = col3X + col2StepX;
        const legendY = Math.max(row2Y + 380, row1Y + sceneH + 340);

        groupW = col4X + 340 + padX - startX;
        groupH = legendY + 90 - startY;

        const talkChunks = isRu
          ? [
              {
                id: 'scene-0',
                index: 0,
                label: 'Сцена 1 (Спикер)',
                startSec: 0,
                endSec: 12,
                timecode: '00:00 – 00:12',
                text: 'Спикер объясняет идею в кадре: ключевые тезисы появляются сбоку от лица, внизу идут живые караоке-субтитры.',
              },
            ]
          : [
              {
                id: 'scene-0',
                index: 0,
                label: 'Scene 1 (Speaker)',
                startSec: 0,
                endSec: 12,
                timecode: '00:00 – 00:12',
                text: 'Speaker presents key points on camera: bullet graphics animate beside the face while live captions track below.',
              },
            ];

        exampleCards = [
          {
            id: srcVideoId,
            cardType: 'video',
            videoSourceType: 'media-video',
            x: col1X,
            y: row1Y,
            title: isRu ? 'Говорящая голова (Исходник)' : 'Talking Head Source',
            summary: isRu
              ? 'Перетащите сюда MP4 спикера с диска'
              : 'Drop or load speaker MP4 footage here',
            version: 1,
            format: selectedFormat,
            status: 'ready',
            costRub: 0,
            usage: emptyUsage,
            modelId: '',
            modelLabel: '',
            createdAt: now,
          },
          {
            id: trimId,
            cardType: 'trim',
            x: col2X,
            y: row1Y,
            title: 'Video Trim / Speed',
            summary: '',
            version: 1,
            format: selectedFormat,
            status: 'ready',
            costRub: 0,
            usage: emptyUsage,
            modelId: '',
            modelLabel: '',
            createdAt: now,
            trimConfig: { ...DEFAULT_TRIM_CONFIG, startSec: 0, endSec: 12, speed: 1, mute: false },
          },
          {
            id: splitterId,
            cardType: 'splitter',
            x: col1X,
            y: row2Y,
            title: isRu ? 'Script Splitter (Whisper)' : 'Script Splitter (Whisper)',
            summary: '',
            version: 1,
            format: selectedFormat,
            status: 'ready',
            costRub: 0,
            usage: emptyUsage,
            modelId: '',
            modelLabel: '',
            createdAt: now,
            splitterConfig: {
              ...DEFAULT_SPLITTER_CONFIG,
              rawText: talkChunks[0].text,
              targetDurationSec: 12,
              chunks: talkChunks,
            },
          },
          {
            id: genId,
            cardType: 'generator',
            x: col2X,
            y: row2Y,
            title: isRu ? 'Шина Generator (Стиль и B-roll)' : 'Generator Bus (Graphics & Subs)',
            summary: '',
            version: 1,
            format: selectedFormat,
            status: 'ready',
            costRub: 0,
            usage: emptyUsage,
            modelId: '',
            modelLabel: '',
            createdAt: now,
            generatorConfig: {
              ...DEFAULT_GENERATOR_CONFIG,
              mode: 'video',
              promptText: isRu
                ? 'Положи видео говорящей головы на полный экран, добавь аккуратную плашку заголовка сверху, живые субтитры снизу и B-roll карточки в свободных углах, не закрывая лицо спикера.'
                : 'Place the talking-head video full-screen, animate clean top callout graphics, live captions below, and inset B-roll cards without covering the speaker’s face.',
              pipelineMode: 'sequential',
            },
          },
          {
            id: scene1Id,
            cardType: 'video',
            videoSourceType: 'scene',
            x: col3X,
            y: row1Y,
            title: isRu ? 'Пустая сцена 1 (Говорящая голова)' : 'Empty Scene 1 (Talking Head)',
            summary: tRef.current.cards.awaitingGeneration,
            version: 1,
            format: selectedFormat,
            status: 'ready',
            costRub: 0,
            usage: emptyUsage,
            modelId: '',
            modelLabel: '',
            createdAt: now,
          },
          {
            id: seqId,
            cardType: 'sequence',
            x: col4X,
            y: row1Y + 40,
            title: isRu ? 'Sequence (Финал MP4)' : 'Sequence (Final MP4)',
            summary: '',
            version: 1,
            format: selectedFormat,
            status: 'ready',
            costRub: 0,
            usage: emptyUsage,
            modelId: '',
            modelLabel: '',
            createdAt: now,
            sequenceConfig: { ...DEFAULT_SEQUENCE_CONFIG },
          },
        ];

        exampleConnections = [
          {
            id: `exA-c-vtrim-${stamp}`,
            fromCardId: srcVideoId,
            fromSide: 'right',
            toCardId: trimId,
            toSide: 'left',
            toPinId: 'trim-video-in',
            color: 'white',
            pinType: 'exec',
            label: isRu ? 'Исходник' : 'Source',
          },
          {
            id: `exA-c-vsplit-${stamp}`,
            fromCardId: srcVideoId,
            fromSide: 'right',
            toCardId: splitterId,
            toSide: 'left',
            toPinId: 'video-in',
            color: 'white',
            pinType: 'exec',
            label: 'Whisper STT',
          },
          {
            id: `exA-c-trims1-${stamp}`,
            fromCardId: trimId,
            fromSide: 'right',
            toCardId: scene1Id,
            toSide: 'left',
            color: 'white',
            pinType: 'exec',
            label: isRu ? 'Отрезок 0–12с' : 'Clip 0–12s',
          },
          {
            id: `exA-c-splitgen-${stamp}`,
            fromCardId: splitterId,
            fromSide: 'right',
            fromPinId: 'scene-0',
            toCardId: genId,
            toSide: 'left',
            color: 'yellow',
            pinType: 'data',
            label: isRu ? 'Текст' : 'Script',
          },
          {
            id: `exA-c-gens1-${stamp}`,
            fromCardId: genId,
            fromSide: 'right',
            fromPinId: 'gen-data-out',
            toCardId: scene1Id,
            toSide: 'left',
            color: 'yellow',
            pinType: 'data',
            label: isRu ? 'Шина стиля и промпта' : 'Prompt Bus',
          },
          {
            id: `exA-c-s1seq-${stamp}`,
            fromCardId: scene1Id,
            fromSide: 'right',
            toCardId: seqId,
            toSide: 'left',
            toPinId: 'then-0',
            color: 'white',
            pinType: 'exec',
            label: 'Then 0',
          },
        ];

        exampleGroup = {
          id: groupId,
          x: startX,
          y: startY,
          width: groupW,
          height: groupH,
          title: isRu
            ? 'Схема А: Говорящая голова с графикой и B-roll'
            : 'Schema A: Talking Head + Graphics & B-roll',
          color: 'blue',
        };

        exampleStickers = isRu
          ? [
              {
                id: `exA-n1-${stamp}`,
                x: col1X,
                y: stickerRowY,
                width: 340,
                text: '1. Исходник спикера + Whisper\nЗагрузите MP4 в «Исходник», отрежьте нужные секунды в Video Trim и распознайте речь в Script Splitter.',
                font: 'sans',
                size: 'sm',
                style: 'glass',
                color: 'blue',
              },
              {
                id: `exA-n2-${stamp}`,
                x: col2X,
                y: stickerRowY,
                width: 340,
                text: '2. Шина Generator\nПодключайте Style / Subtitles / картинки B-roll прямо в Generator — сцена получит видео + титры автоматически.',
                font: 'sans',
                size: 'sm',
                style: 'glass',
                color: 'amber',
              },
              {
                id: `exA-n3-${stamp}`,
                x: col3X,
                y: stickerRowY,
                width: col4X + 320 - col3X,
                text: '3. Сборка MP4\nНажмите «⚡ Запустить все сцены» на Generator, затем «Render Sequence» (звук спикера подхватится из исходника).',
                font: 'sans',
                size: 'sm',
                style: 'glass',
                color: 'emerald',
              },
            ]
          : [
              {
                id: `exA-n1-${stamp}`,
                x: col1X,
                y: stickerRowY,
                width: 340,
                text: '1. Speaker Video + Whisper\nDrop speaker MP4 into Talking Head Source, pick START/END in Video Trim, and transcribe speech in Script Splitter.',
                font: 'sans',
                size: 'sm',
                style: 'glass',
                color: 'blue',
              },
              {
                id: `exA-n2-${stamp}`,
                x: col2X,
                y: stickerRowY,
                width: 340,
                text: '2. Generator Bus\nWire Style Variables, Subtitles Style, or B-roll images into Generator; Empty Scene merges video + captions cleanly.',
                font: 'sans',
                size: 'sm',
                style: 'glass',
                color: 'amber',
              },
              {
                id: `exA-n3-${stamp}`,
                x: col3X,
                y: stickerRowY,
                width: col4X + 320 - col3X,
                text: '3. Render MP4\nClick Run on Generator, then Render Sequence — trimmed speaker audio is automatically preserved.',
                font: 'sans',
                size: 'sm',
                style: 'glass',
                color: 'emerald',
              },
            ];

        toastDoneText = isRu
          ? 'Схема А («Говорящая голова с графикой») добавлена на холст.'
          : 'Schema A (Talking Head + B-roll) added to canvas.';
      } else if (preset === 'doc-music') {
        // Schema B (9 nodes): Voice + Music -> Ducking -> Sequence Audio, Style + Splitter -> Generator Bus -> 2 Empty Scenes -> Sequence
        const voiceId = `exB-voice-${stamp}`;
        const musicId = `exB-music-${stamp}`;
        const duckingId = `exB-duck-${stamp}`;
        const styleId = `exB-style-${stamp}`;
        const splitterId = `exB-split-${stamp}`;
        const genId = `exB-gen-${stamp}`;
        const scene1Id = `exB-s1-${stamp}`;
        const scene2Id = `exB-s2-${stamp}`;
        const seqId = `exB-seq-${stamp}`;

        const row1Y = colY;
        const row2Y = row1Y + 250;
        const row3Y = row2Y + 280;
        const row4Y = row3Y + 300;
        const scene2Y = row1Y + Math.max(sceneH + 64, 340);
        const col4X = col3X + col2StepX;
        const legendY = Math.max(row4Y + 380, scene2Y + sceneH + 60);

        groupW = col4X + 340 + padX - startX;
        groupH = legendY + 90 - startY;

        const docChunks = isRu
          ? [
              {
                id: 'scene-0',
                index: 0,
                label: 'Сцена 1 (Вступление)',
                startSec: 0,
                endSec: 8,
                timecode: '00:00 – 00:08',
                text: '1991 год навсегда изменил архитектуру вычислений: вступительные титры, крупная дата и атмосферная фактура.',
              },
              {
                id: 'scene-1',
                index: 1,
                label: 'Сцена 2 (Инфографика)',
                startSec: 8,
                endSec: 16,
                timecode: '00:08 – 00:16',
                text: 'Три главных прорыва десятилетия: сравнительный график роста скорости и карта технологических центров.',
              },
            ]
          : [
              {
                id: 'scene-0',
                index: 0,
                label: 'Scene 1 (Intro)',
                startSec: 0,
                endSec: 8,
                timecode: '00:00 – 00:08',
                text: 'A single architectural shift reshaped modern computing: dramatic editorial title, giant year marker, and tactile grain.',
              },
              {
                id: 'scene-1',
                index: 1,
                label: 'Scene 2 (Data Graph)',
                startSec: 8,
                endSec: 16,
                timecode: '00:08 – 00:16',
                text: 'Three breakthroughs in a decade: animated growth chart and clean timeline callouts.',
              },
            ];

        exampleCards = [
          {
            id: voiceId,
            cardType: 'audio',
            x: col1X,
            y: row1Y,
            title: isRu ? 'Голос диктора (TTS)' : 'Voiceover (TTS)',
            summary: isRu
              ? 'Озвучьте сценарий или загрузите речь'
              : 'Generate TTS voiceover or drop speech WAV/MP3',
            version: 1,
            format: selectedFormat,
            status: 'ready',
            costRub: 0,
            usage: emptyUsage,
            modelId: '',
            modelLabel: '',
            createdAt: now,
          },
          {
            id: musicId,
            cardType: 'audio',
            x: col1X,
            y: row2Y,
            title: isRu ? 'Фоновая музыка' : 'Background Music',
            summary: isRu ? 'Добавьте фоновый трек' : 'Drop ambient music track',
            version: 1,
            format: selectedFormat,
            status: 'ready',
            costRub: 0,
            usage: emptyUsage,
            modelId: '',
            modelLabel: '',
            createdAt: now,
          },
          {
            id: styleId,
            cardType: 'style',
            x: col1X,
            y: row3Y,
            title: isRu ? 'Стиль документалки' : 'Documentary Style',
            summary: '',
            version: 1,
            format: selectedFormat,
            status: 'ready',
            costRub: 0,
            usage: emptyUsage,
            modelId: '',
            modelLabel: '',
            createdAt: now,
            styleConfig: { ...DEFAULT_STYLE_CONFIG, backgroundColor: '#0D0E12', accentColor: '#F59E0B', textColor: '#F8FAFC', fontFamily: 'serif', tempo: 'calm' },
          },
          {
            id: splitterId,
            cardType: 'splitter',
            x: col1X,
            y: row4Y,
            title: isRu ? 'Сценарий (Документалка)' : 'Script Splitter',
            summary: '',
            version: 1,
            format: selectedFormat,
            status: 'ready',
            costRub: 0,
            usage: emptyUsage,
            modelId: '',
            modelLabel: '',
            createdAt: now,
            splitterConfig: {
              ...DEFAULT_SPLITTER_CONFIG,
              rawText: docChunks.map((ch) => ch.text).join('\n\n'),
              targetDurationSec: 8,
              chunks: docChunks,
            },
          },
          {
            id: duckingId,
            cardType: 'ducking',
            x: col2X,
            y: row1Y + 80,
            title: 'Audio Ducking',
            summary: '',
            version: 1,
            format: selectedFormat,
            status: 'ready',
            costRub: 0,
            usage: emptyUsage,
            modelId: '',
            modelLabel: '',
            createdAt: now,
            duckingConfig: { ...DEFAULT_DUCKING_CONFIG, duckingLevel: 0.2 },
          },
          {
            id: genId,
            cardType: 'generator',
            x: col2X,
            y: row3Y + 70,
            title: isRu ? 'Шина Generator (Все сцены)' : 'Generator Bus (All Scenes)',
            summary: '',
            version: 1,
            format: selectedFormat,
            status: 'ready',
            costRub: 0,
            usage: emptyUsage,
            modelId: '',
            modelLabel: '',
            createdAt: now,
            generatorConfig: {
              ...DEFAULT_GENERATOR_CONFIG,
              mode: 'video',
              promptText: isRu
                ? 'Премиальный документальный стиль: кинематографичная типографика, плавная инфографика, мягкая виньетка и единая цветовая палитра между сценами.'
                : 'High-end documentary motion style: editorial serif typography, smooth data callouts, subtle film vignette, and strict visual continuity.',
              pipelineMode: 'sequential',
            },
          },
          {
            id: scene1Id,
            cardType: 'video',
            videoSourceType: 'scene',
            x: col3X,
            y: row1Y + 80,
            title: isRu ? 'Пустая сцена 1 (Вступление)' : 'Empty Scene 1 (Intro)',
            summary: tRef.current.cards.awaitingGeneration,
            version: 1,
            format: selectedFormat,
            status: 'ready',
            costRub: 0,
            usage: emptyUsage,
            modelId: '',
            modelLabel: '',
            createdAt: now,
          },
          {
            id: scene2Id,
            cardType: 'video',
            videoSourceType: 'scene',
            x: col3X,
            y: scene2Y + 80,
            title: isRu ? 'Пустая сцена 2 (Инфографика)' : 'Empty Scene 2 (Data Graph)',
            summary: tRef.current.cards.awaitingGeneration,
            version: 1,
            format: selectedFormat,
            status: 'ready',
            costRub: 0,
            usage: emptyUsage,
            modelId: '',
            modelLabel: '',
            createdAt: now,
          },
          {
            id: seqId,
            cardType: 'sequence',
            x: col4X,
            y: Math.round((row1Y + scene2Y) / 2) + 80,
            title: isRu ? 'Sequence (Финал MP4)' : 'Sequence (Final MP4)',
            summary: '',
            version: 1,
            format: selectedFormat,
            status: 'ready',
            costRub: 0,
            usage: emptyUsage,
            modelId: '',
            modelLabel: '',
            createdAt: now,
            sequenceConfig: { ...DEFAULT_SEQUENCE_CONFIG },
          },
        ];

        exampleConnections = [
          {
            id: `exB-c-vd-${stamp}`,
            fromCardId: voiceId,
            fromSide: 'right',
            toCardId: duckingId,
            toSide: 'left',
            toPinId: 'voice-in',
            color: 'orange',
            pinType: 'audio',
            label: isRu ? 'Голос' : 'Voice',
          },
          {
            id: `exB-c-md-${stamp}`,
            fromCardId: musicId,
            fromSide: 'right',
            toCardId: duckingId,
            toSide: 'left',
            toPinId: 'music-in',
            color: 'orange',
            pinType: 'audio',
            label: isRu ? 'Музыка' : 'Music',
          },
          {
            id: `exB-c-vs-${stamp}`,
            fromCardId: voiceId,
            fromSide: 'right',
            toCardId: splitterId,
            toSide: 'left',
            toPinId: 'audio-in',
            color: 'orange',
            pinType: 'audio',
            label: isRu ? 'Тайминг речи' : 'Speech Sync',
          },
          {
            id: `exB-c-dseq-${stamp}`,
            fromCardId: duckingId,
            fromSide: 'right',
            fromPinId: 'mixed-out',
            toCardId: seqId,
            toSide: 'left',
            toPinId: 'audio-global',
            color: 'orange',
            pinType: 'audio',
            label: isRu ? 'Авто-дакинг' : 'Ducked Audio',
          },
          {
            id: `exB-c-stgen-${stamp}`,
            fromCardId: styleId,
            fromSide: 'right',
            fromPinId: 'style-out',
            toCardId: genId,
            toSide: 'left',
            color: 'yellow',
            pinType: 'data',
            label: isRu ? 'Стиль' : 'Style',
          },
          {
            id: `exB-c-spgen-${stamp}`,
            fromCardId: splitterId,
            fromSide: 'right',
            fromPinId: 'scene-0',
            toCardId: genId,
            toSide: 'left',
            color: 'yellow',
            pinType: 'data',
            label: isRu ? 'Сцены 1..N' : 'Script Bus',
          },
          {
            id: `exB-c-gens1-${stamp}`,
            fromCardId: genId,
            fromSide: 'right',
            fromPinId: 'gen-data-out',
            toCardId: scene1Id,
            toSide: 'left',
            color: 'yellow',
            pinType: 'data',
            label: isRu ? 'Шина → Сцена 1' : 'Bus → Scene 1',
          },
          {
            id: `exB-c-gens2-${stamp}`,
            fromCardId: genId,
            fromSide: 'right',
            fromPinId: 'gen-data-out',
            toCardId: scene2Id,
            toSide: 'left',
            color: 'yellow',
            pinType: 'data',
            label: isRu ? 'Шина → Сцена 2' : 'Bus → Scene 2',
          },
          {
            id: `exB-c-s1seq-${stamp}`,
            fromCardId: scene1Id,
            fromSide: 'right',
            toCardId: seqId,
            toSide: 'left',
            toPinId: 'then-0',
            color: 'white',
            pinType: 'exec',
            label: 'Then 0',
          },
          {
            id: `exB-c-s2seq-${stamp}`,
            fromCardId: scene2Id,
            fromSide: 'right',
            toCardId: seqId,
            toSide: 'left',
            toPinId: 'then-1',
            color: 'white',
            pinType: 'exec',
            label: 'Then 1',
          },
        ];

        exampleGroup = {
          id: groupId,
          x: startX,
          y: startY,
          width: groupW,
          height: groupH,
          title: isRu
            ? 'Схема Б: Многосценовый документальный ролик (9 нод)'
            : 'Schema B: Multi-Scene Documentary Pipeline (9 Nodes)',
          color: 'amber',
        };

        exampleStickers = isRu
          ? [
              {
                id: `exB-n1-${stamp}`,
                x: col1X,
                y: stickerRowY,
                width: 340,
                text: '1. Звук, стиль и сценарий\nОзвучка и музыка идут в Audio Ducking. Стиль и Script Splitter подаются в единую шину Generator.',
                font: 'sans',
                size: 'sm',
                style: 'glass',
                color: 'amber',
              },
              {
                id: `exB-n2-${stamp}`,
                x: col2X,
                y: stickerRowY,
                width: 340,
                text: '2. Умная шина Generator\nОдин жёлтый провод к каждой сцене автоматически раздаст общий стиль и её собственный фрагмент сценария (1, 2...).',
                font: 'sans',
                size: 'sm',
                style: 'glass',
                color: 'blue',
              },
              {
                id: `exB-n3-${stamp}`,
                x: col3X,
                y: stickerRowY,
                width: col4X + 320 - col3X,
                text: '3. Сведение и финал MP4\nAudio Ducking автоматически приглушает музыку на словах диктора при сборке через Sequence.',
                font: 'sans',
                size: 'sm',
                style: 'glass',
                color: 'emerald',
              },
            ]
          : [
              {
                id: `exB-n1-${stamp}`,
                x: col1X,
                y: stickerRowY,
                width: 340,
                text: '1. Audio, Style & Script\nVoice & Music flow into Audio Ducking. Style & Script Splitter feed directly into the Generator bus.',
                font: 'sans',
                size: 'sm',
                style: 'glass',
                color: 'amber',
              },
              {
                id: `exB-n2-${stamp}`,
                x: col2X,
                y: stickerRowY,
                width: 340,
                text: '2. Smart Generator Bus\nA single yellow wire from Generator to each scene distributes shared styling plus chunk #1 to Scene 1, chunk #2 to Scene 2.',
                font: 'sans',
                size: 'sm',
                style: 'glass',
                color: 'blue',
              },
              {
                id: `exB-n3-${stamp}`,
                x: col3X,
                y: stickerRowY,
                width: col4X + 320 - col3X,
                text: '3. Auto-Ducked MP4 Assembly\nClick Run on Generator, then Render Sequence — music automatically ducks under voiceover.',
                font: 'sans',
                size: 'sm',
                style: 'glass',
                color: 'emerald',
              },
            ];

        toastDoneText = isRu
          ? 'Схема Б («Документальный ролик + дакинг») добавлена на холст.'
          : 'Schema B (Multi-Scene Documentary + Ducking) added to canvas.';
      } else {
        // Preset 1: Quick Shorts pipeline
        const styleId = `ex1-style-${stamp}`;
        const subtitlesId = `ex1-subs-${stamp}`;
        const splitterId = `ex1-split-${stamp}`;
        const scene1Id = `ex1-s1-${stamp}`;
        const scene2Id = `ex1-s2-${stamp}`;
        const seqId = `ex1-seq-${stamp}`;

        const styleY = colY;
        const subsY = styleY + 295;
        const splitterY = subsY + 345;

        const scene1Y = colY;
        const scene2Y = scene1Y + Math.max(sceneH + 64, 340);
        const seqY = Math.round((scene1Y + scene2Y) / 2);

        const col1Bottom = splitterY + 370;
        const col2Bottom = scene2Y + sceneH + 30;
        const contentBottom = Math.max(col1Bottom, col2Bottom);
        const legendY = contentBottom + 44;

        groupW = col3X + 330 + padX - startX;
        groupH = legendY + 90 - startY;

        const sampleChunks = isRu
          ? [
              {
                id: 'scene-0',
                index: 0,
                label: 'Сцена 1',
                startSec: 0,
                endSec: 8,
                timecode: '00:00 – 00:08',
                text: 'Хук: крупный заголовок «Монтаж за минуты вместо часов» на тёмном фоне с неоновым акцентом.',
              },
              {
                id: 'scene-1',
                index: 1,
                label: 'Сцена 2',
                startSec: 8,
                endSec: 16,
                timecode: '00:08 – 00:16',
                text: 'Демонстрация пайплайна: карточки соединяются светящимися линиями и собираются в финальный ролик.',
              },
            ]
          : [
              {
                id: 'scene-0',
                index: 0,
                label: 'Scene 1',
                startSec: 0,
                endSec: 8,
                timecode: '00:00 – 00:08',
                text: 'Hook: bold kinetic title "Edit in minutes, not hours" on a dark canvas with a crisp neon accent.',
              },
              {
                id: 'scene-1',
                index: 1,
                label: 'Scene 2',
                startSec: 8,
                endSec: 16,
                timecode: '00:08 – 00:16',
                text: 'Pipeline reveal: connected Blueprint nodes flow into a single final montage sequence.',
              },
            ];

        exampleCards = [
          {
            id: styleId,
            cardType: 'style',
            x: col1X,
            y: styleY,
            title: isRu ? 'Стиль проекта' : 'Style Variables',
            summary: '',
            version: 1,
            format: selectedFormat,
            status: 'ready',
            costRub: 0,
            usage: emptyUsage,
            modelId: '',
            modelLabel: '',
            createdAt: now,
            styleConfig: { ...DEFAULT_STYLE_CONFIG },
          },
          {
            id: subtitlesId,
            cardType: 'subtitles',
            x: col1X,
            y: subsY,
            title: isRu ? 'Стиль субтитров' : 'Subtitles Style',
            summary: '',
            version: 1,
            format: selectedFormat,
            status: 'ready',
            costRub: 0,
            usage: emptyUsage,
            modelId: '',
            modelLabel: '',
            createdAt: now,
            subtitlesConfig: { ...DEFAULT_SUBTITLES_CONFIG },
          },
          {
            id: splitterId,
            cardType: 'splitter',
            x: col1X,
            y: splitterY,
            title: isRu ? 'Сценарий (Shorts)' : 'Script Splitter',
            summary: '',
            version: 1,
            format: selectedFormat,
            status: 'ready',
            costRub: 0,
            usage: emptyUsage,
            modelId: '',
            modelLabel: '',
            createdAt: now,
            splitterConfig: {
              ...DEFAULT_SPLITTER_CONFIG,
              rawText: sampleChunks.map((ch) => ch.text).join('\n\n'),
              targetDurationSec: 8,
              chunks: sampleChunks,
            },
          },
          {
            id: scene1Id,
            cardType: 'video',
            videoSourceType: 'scene',
            x: col2X,
            y: scene1Y,
            title: isRu ? 'Пустая сцена 1' : 'Empty Scene 1',
            summary: tRef.current.cards.awaitingGeneration,
            version: 1,
            format: selectedFormat,
            status: 'ready',
            costRub: 0,
            usage: emptyUsage,
            modelId: '',
            modelLabel: '',
            createdAt: now,
          },
          {
            id: scene2Id,
            cardType: 'video',
            videoSourceType: 'scene',
            x: col2X,
            y: scene2Y,
            title: isRu ? 'Пустая сцена 2' : 'Empty Scene 2',
            summary: tRef.current.cards.awaitingGeneration,
            version: 1,
            format: selectedFormat,
            status: 'ready',
            costRub: 0,
            usage: emptyUsage,
            modelId: '',
            modelLabel: '',
            createdAt: now,
          },
          {
            id: seqId,
            cardType: 'sequence',
            x: col3X,
            y: seqY,
            title: isRu ? 'Sequence (Сборка MP4)' : 'Sequence (Final MP4)',
            summary: '',
            version: 1,
            format: selectedFormat,
            status: 'ready',
            costRub: 0,
            usage: emptyUsage,
            modelId: '',
            modelLabel: '',
            createdAt: now,
            sequenceConfig: { ...DEFAULT_SEQUENCE_CONFIG },
          },
        ];

        exampleConnections = [
          {
            id: `ex1-c-style-${stamp}`,
            fromCardId: styleId,
            fromSide: 'right',
            fromPinId: 'style-out',
            toCardId: scene1Id,
            toSide: 'left',
            color: 'yellow',
            pinType: 'data',
            label: isRu ? 'Стиль' : 'Style',
          },
          {
            id: `ex1-c-subs-${stamp}`,
            fromCardId: subtitlesId,
            fromSide: 'right',
            fromPinId: 'subtitles-out',
            toCardId: scene1Id,
            toSide: 'left',
            color: 'yellow',
            pinType: 'data',
            label: isRu ? 'Субтитры' : 'Subtitles',
          },
          {
            id: `ex1-c-split0-${stamp}`,
            fromCardId: splitterId,
            fromSide: 'right',
            fromPinId: 'scene-0',
            toCardId: scene1Id,
            toSide: 'left',
            color: 'yellow',
            pinType: 'data',
            label: isRu ? 'Сцена 1' : 'Scene 1',
          },
          {
            id: `ex1-c-split1-${stamp}`,
            fromCardId: splitterId,
            fromSide: 'right',
            fromPinId: 'scene-1',
            toCardId: scene2Id,
            toSide: 'left',
            color: 'yellow',
            pinType: 'data',
            label: isRu ? 'Сцена 2' : 'Scene 2',
          },
          {
            id: `ex1-c-inherit-${stamp}`,
            fromCardId: scene1Id,
            fromSide: 'right',
            toCardId: scene2Id,
            toSide: 'left',
            color: 'white',
            pinType: 'exec',
            label: isRu ? 'Наследование' : 'Inherit',
          },
          {
            id: `ex1-c-seq0-${stamp}`,
            fromCardId: scene1Id,
            fromSide: 'right',
            toCardId: seqId,
            toSide: 'left',
            toPinId: 'then-0',
            color: 'white',
            pinType: 'exec',
            label: 'Then 0',
          },
          {
            id: `ex1-c-seq1-${stamp}`,
            fromCardId: scene2Id,
            fromSide: 'right',
            toCardId: seqId,
            toSide: 'left',
            toPinId: 'then-1',
            color: 'white',
            pinType: 'exec',
            label: 'Then 1',
          },
        ];

        exampleGroup = {
          id: groupId,
          x: startX,
          y: startY,
          width: groupW,
          height: groupH,
          title: isRu ? 'Пример 1: Быстрый Shorts' : 'Example 1: Quick Shorts',
          color: 'blue',
        };

        exampleStickers = isRu
          ? [
              {
                id: `ex1-n1-${stamp}`,
                x: col1X,
                y: stickerRowY,
                width: 316,
                text: '1. Токены и текст\nStyle Variables и Subtitles задают общий дизайн и субтитры. Script Splitter режет текст на сцены.',
                font: 'sans',
                size: 'sm',
                style: 'glass',
                color: 'amber',
              },
              {
                id: `ex1-n2-${stamp}`,
                x: col2X,
                y: stickerRowY,
                width: Math.max(320, sceneW),
                text: '2. Цепочка сцен\nСцена 1 передаёт стиль и субтитры в Сцену 2 по пунктирному голубому проводу наследования.',
                font: 'sans',
                size: 'sm',
                style: 'glass',
                color: 'blue',
              },
              {
                id: `ex1-n3-${stamp}`,
                x: col3X,
                y: stickerRowY,
                width: 320,
                text: '3. Сборка MP4\nБелые провода подают сцены в Sequence (Then 0, Then 1). Нажмите «⚡ Generate Chain», а затем «Render Sequence».',
                font: 'sans',
                size: 'sm',
                style: 'glass',
                color: 'emerald',
              },
              {
                id: `ex1-n4-${stamp}`,
                x: col1X,
                y: legendY,
                width: col3X + 320 - col1X,
                text: 'Провода:  ⚪ Сплошной белый — Sequence (Then 0..N)  ·  🩵 Пунктир — наследование  ·  🟡 Жёлтый — стиль, субтитры и куски текста',
                font: 'sans',
                size: 'sm',
                style: 'glass',
                color: 'slate',
              },
            ]
          : [
              {
                id: `ex1-n1-${stamp}`,
                x: col1X,
                y: stickerRowY,
                width: 316,
                text: '1. Tokens & Script\nStyle Variables and Subtitles lock global styling. Script Splitter breaks your script into timed chunks.',
                font: 'sans',
                size: 'sm',
                style: 'glass',
                color: 'amber',
              },
              {
                id: `ex1-n2-${stamp}`,
                x: col2X,
                y: stickerRowY,
                width: Math.max(320, sceneW),
                text: '2. Scene Inheritance\nEmpty Scene 1 inherits Style & Subtitles and passes context to Empty Scene 2 via the dashed cyan inheritance wire.',
                font: 'sans',
                size: 'sm',
                style: 'glass',
                color: 'blue',
              },
              {
                id: `ex1-n3-${stamp}`,
                x: col3X,
                y: stickerRowY,
                width: 320,
                text: '3. Final MP4 Assembly\nSolid white wires queue scenes into Sequence (Then 0, Then 1). Click "⚡ Generate Chain", then "Render Sequence".',
                font: 'sans',
                size: 'sm',
                style: 'glass',
                color: 'emerald',
              },
              {
                id: `ex1-n4-${stamp}`,
                x: col1X,
                y: legendY,
                width: col3X + 320 - col1X,
                text: 'Wires:  ⚪ Solid White — Sequence Flow  ·  🩵 Dashed Cyan — Context Inheritance  ·  🟡 Yellow — Style, subtitles & script data',
                font: 'sans',
                size: 'sm',
                style: 'glass',
                color: 'slate',
              },
            ];

        toastDoneText = isRu
          ? 'Пример «Быстрый Shorts» добавлен — нажмите «⚡ Generate Chain» на ноде Sequence.'
          : 'Quick Shorts example added — click "⚡ Generate Chain" on the Sequence node.';
      }

      const undoSnap = cloneCanvasSnapshot({
        cards,
        connections,
        textStickers,
        groupFrames,
      });
      const prevUndo = undoStacksRef.current[activeCanvasId] ?? [];
      undoStacksRef.current[activeCanvasId] = [
        ...prevUndo.slice(-(MAX_UNDO_STEPS - 1)),
        undoSnap,
      ];
      redoStacksRef.current[activeCanvasId] = [];
      setGroupFrames((prev) => [...prev, exampleGroup]);
      setTextStickers((prev) => [
        ...prev,
        ...exampleStickers.map((s) => ({ ...s, groupId })),
      ]);
      setCards((prev) => [
        ...prev,
        ...exampleCards.map((c) => ({ ...c, groupId })),
      ]);
      setConnections((prev) => [...prev, ...exampleConnections]);
      setQuickStartOpen(false);

      // Smoothly pan & zoom camera to frame the entire spawned example group.
      const rect = containerRef.current?.getBoundingClientRect();
      const viewW = rect?.width ?? windowWidth;
      const viewH = rect?.height ?? 800;
      const safeLeft = Math.min(chatOverlayWidthPx, Math.max(0, viewW - 240));
      const safeRight = Math.min(libraryOverlayWidthPx, Math.max(0, viewW - safeLeft - 200));
      const availW = Math.max(240, viewW - safeLeft - safeRight);

      const targetZoom = Math.min(
        0.95,
        Math.max(0.16, Math.min((availW - 64) / groupW, (viewH - 64) / groupH))
      );
      const targetX = safeLeft + (availW - groupW * targetZoom) / 2 - startX * targetZoom;
      const targetY = (viewH - groupH * targetZoom) / 2 - startY * targetZoom;

      if (cameraAnimRef.current !== null) {
        window.cancelAnimationFrame(cameraAnimRef.current);
        cameraAnimRef.current = null;
      }
      const fromX = camera.x;
      const fromY = camera.y;
      const fromZoom = camera.zoom;
      const startedAt = performance.now();
      const durationMs = 520;

      const animateCamera = (nowMs: number) => {
        const tNorm = Math.min(1, (nowMs - startedAt) / durationMs);
        const eased = 1 - Math.pow(1 - tNorm, 3);
        setCamera({
          x: fromX + (targetX - fromX) * eased,
          y: fromY + (targetY - fromY) * eased,
          zoom: fromZoom + (targetZoom - fromZoom) * eased,
        });
        if (tNorm < 1) {
          cameraAnimRef.current = window.requestAnimationFrame(animateCamera);
        } else {
          cameraAnimRef.current = null;
        }
      };
      cameraAnimRef.current = window.requestAnimationFrame(animateCamera);

      showToast(toastDoneText);
    },
    [
      activeCanvasId,
      activeLang,
      camera.x,
      camera.y,
      camera.zoom,
      cards,
      chatOverlayWidthPx,
      connections,
      groupFrames,
      libraryOverlayWidthPx,
      selectedFormat,
      showToast,
      textStickers,
      windowWidth,
    ]
  );

  const handleCancelRender = useCallback(
    (cardId: string) => {
      renderControllersRef.current[cardId]?.abort();
      delete renderControllersRef.current[cardId];
      fetch('/api/render-video/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cardId }),
      }).catch(() => {});
      setCards((prev) =>
        prev.map((c) =>
          c.id === cardId
            ? {
                ...c,
                status: 'ready',
                progressPercent: undefined,
                progressStage: undefined,
              }
            : c
        )
      );
      showToast(tRef.current.toasts.renderCancelled);
    },
    [showToast]
  );

  const pushUndoSnapshot = useCallback(
    (forCanvasId?: string) => {
      const targetId = forCanvasId ?? activeCanvasId;
      const snap = cloneCanvasSnapshot({
        cards,
        connections,
        textStickers,
        groupFrames,
      });
      const prev = undoStacksRef.current[targetId] ?? [];
      undoStacksRef.current[targetId] = [...prev.slice(-(MAX_UNDO_STEPS - 1)), snap];
      redoStacksRef.current[targetId] = [];
    },
    [activeCanvasId, cards, connections, groupFrames, textStickers]
  );

  const pushDragUndoSnapshot = useCallback(() => {
    const now = Date.now();
    if (now - lastDragUndoAtRef.current > 280) {
      pushUndoSnapshot();
    }
    lastDragUndoAtRef.current = now;
  }, [pushUndoSnapshot]);

  const handleUndo = useCallback(() => {
    const stack = undoStacksRef.current[activeCanvasId];
    if (!stack || stack.length === 0) return;
    const currentSnap = cloneCanvasSnapshot({
      cards,
      connections,
      textStickers,
      groupFrames,
    });
    const prevSnapshot = stack[stack.length - 1];
    undoStacksRef.current[activeCanvasId] = stack.slice(0, -1);
    const prevRedo = redoStacksRef.current[activeCanvasId] ?? [];
    redoStacksRef.current[activeCanvasId] = [...prevRedo.slice(-(MAX_UNDO_STEPS - 1)), currentSnap];
    lastDragUndoAtRef.current = 0;

    setCards(prevSnapshot.cards);
    setConnections(prevSnapshot.connections);
    setTextStickers(prevSnapshot.textStickers);
    setGroupFrames(prevSnapshot.groupFrames);

    const cardIds = new Set(prevSnapshot.cards.map((c) => c.id));
    if (selectedForEditId && !cardIds.has(selectedForEditId)) setSelectedForEditId(null);
    if (fullscreenCardId && !cardIds.has(fullscreenCardId)) setFullscreenCardId(null);
    showToast(activeLang === 'ru' ? 'Действие отменено' : 'Undone');
  }, [
    activeCanvasId,
    activeLang,
    cards,
    connections,
    fullscreenCardId,
    groupFrames,
    selectedForEditId,
    showToast,
    textStickers,
  ]);

  const handleRedo = useCallback(() => {
    const stack = redoStacksRef.current[activeCanvasId];
    if (!stack || stack.length === 0) return;
    const currentSnap = cloneCanvasSnapshot({
      cards,
      connections,
      textStickers,
      groupFrames,
    });
    const nextSnapshot = stack[stack.length - 1];
    redoStacksRef.current[activeCanvasId] = stack.slice(0, -1);
    const prevUndo = undoStacksRef.current[activeCanvasId] ?? [];
    undoStacksRef.current[activeCanvasId] = [...prevUndo.slice(-(MAX_UNDO_STEPS - 1)), currentSnap];
    lastDragUndoAtRef.current = 0;

    setCards(nextSnapshot.cards);
    setConnections(nextSnapshot.connections);
    setTextStickers(nextSnapshot.textStickers);
    setGroupFrames(nextSnapshot.groupFrames);

    const cardIds = new Set(nextSnapshot.cards.map((c) => c.id));
    if (selectedForEditId && !cardIds.has(selectedForEditId)) setSelectedForEditId(null);
    if (fullscreenCardId && !cardIds.has(fullscreenCardId)) setFullscreenCardId(null);
    showToast(activeLang === 'ru' ? 'Действие возвращено' : 'Redone');
  }, [
    activeCanvasId,
    activeLang,
    cards,
    connections,
    fullscreenCardId,
    groupFrames,
    selectedForEditId,
    showToast,
    textStickers,
  ]);

  const handleCopySelection = useCallback(
    (cardIds: string[], stickerIds: string[]) => {
      const cardSet = new Set(cardIds);
      const stickerSet = new Set(stickerIds);
      const copiedCards = cards.filter((c) => cardSet.has(c.id));
      const copiedStickers = textStickers.filter((s) => stickerSet.has(s.id));
      if (copiedCards.length === 0 && copiedStickers.length === 0) return;
      const copiedConns = connections.filter(
        (conn) => cardSet.has(conn.fromCardId) && cardSet.has(conn.toCardId)
      );
      clipboardRef.current = {
        cards: JSON.parse(JSON.stringify(copiedCards)) as CanvasCard[],
        stickers: JSON.parse(JSON.stringify(copiedStickers)) as CanvasTextSticker[],
        connections: JSON.parse(JSON.stringify(copiedConns)) as CanvasConnection[],
        pasteCount: 0,
      };
      const total = copiedCards.length + copiedStickers.length;
      showToast(
        activeLang === 'ru' ? `Скопировано: ${total}` : `Copied ${total} item(s)`
      );
    },
    [activeLang, cards, connections, showToast, textStickers]
  );

  const handlePasteClipboard = useCallback(() => {
    const clip = clipboardRef.current;
    if (!clip || (clip.cards.length === 0 && clip.stickers.length === 0)) return;
    clip.pasteCount += 1;
    const offset = 40 * clip.pasteCount;
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const cardIdMap = new Map<string, string>();

    const pastedCards: CanvasCard[] = clip.cards.map((c, idx) => {
      const nextId = `${c.cardType}-copy-${stamp}-${idx}`;
      cardIdMap.set(c.id, nextId);
      return {
        ...JSON.parse(JSON.stringify(c)),
        id: nextId,
        x: Math.round(c.x + offset),
        y: Math.round(c.y + offset),
        parentId: undefined,
        groupId: undefined,
        createdAt: formatTime(),
      } as CanvasCard;
    });

    const pastedStickers: CanvasTextSticker[] = clip.stickers.map((s, idx) => ({
      ...JSON.parse(JSON.stringify(s)),
      id: `txt-copy-${stamp}-${idx}`,
      x: Math.round(s.x + offset),
      y: Math.round(s.y + offset),
      groupId: undefined,
    }));

    const pastedConns: CanvasConnection[] = clip.connections
      .map((conn, idx) => {
        const nextFrom = cardIdMap.get(conn.fromCardId);
        const nextTo = cardIdMap.get(conn.toCardId);
        if (!nextFrom || !nextTo) return null;
        return {
          ...conn,
          id: `conn-copy-${stamp}-${idx}`,
          fromCardId: nextFrom,
          toCardId: nextTo,
        };
      })
      .filter((x): x is CanvasConnection => x !== null);

    pushUndoSnapshot();
    if (pastedCards.length > 0) setCards((prev) => [...prev, ...pastedCards]);
    if (pastedStickers.length > 0) setTextStickers((prev) => [...prev, ...pastedStickers]);
    if (pastedConns.length > 0) setConnections((prev) => [...prev, ...pastedConns]);

    const total = pastedCards.length + pastedStickers.length;
    showToast(activeLang === 'ru' ? `Вставлено: ${total}` : `Pasted ${total} item(s)`);
    return {
      cardIds: pastedCards.map((c) => c.id),
      stickerIds: pastedStickers.map((s) => s.id),
    };
  }, [activeLang, pushUndoSnapshot, showToast]);

  const flushActiveCanvasIntoTabs = useCallback(
    (tabs: CanvasTab[]): CanvasTab[] => {
      if (tabs.length === 0) return tabs;
      const targetId = tabs.some((tab) => tab.id === activeCanvasId) ? activeCanvasId : tabs[0].id;
      const live: CanvasTab = {
        id: targetId,
        name:
          tabs.find((tab) => tab.id === targetId)?.name ??
          (activeLang === 'ru' ? 'Холст 1' : 'Canvas 1'),
        camera,
        cards,
        connections,
        textStickers,
        groupFrames,
      };
      return tabs.map((tab) => (tab.id === targetId ? live : tab));
    },
    [activeCanvasId, activeLang, camera, cards, connections, groupFrames, textStickers]
  );

  const handleSwitchCanvas = useCallback(
    (targetId: string) => {
      if (targetId === activeCanvasId) return;
      const flushed = flushActiveCanvasIntoTabs(canvases);
      const target = flushed.find((tab) => tab.id === targetId);
      if (!target) return;

      if (cameraAnimRef.current !== null) {
        window.cancelAnimationFrame(cameraAnimRef.current);
        cameraAnimRef.current = null;
      }
      lastDragUndoAtRef.current = 0;
      setCanvases(flushed);
      setActiveCanvasId(target.id);
      setCamera(target.camera);
      setCards(target.cards);
      setConnections(target.connections);
      setTextStickers(target.textStickers);
      setGroupFrames(target.groupFrames);
      setSelectedForEditId(null);
      setFullscreenCardId(null);
      setAttachedAudioIds([]);
      setEditingCanvasTabId(null);
    },
    [activeCanvasId, canvases, flushActiveCanvasIntoTabs]
  );

  const handleCreateCanvas = useCallback(() => {
    const flushed = flushActiveCanvasIntoTabs(canvases);
    const nextIndex = flushed.length + 1;
    const prefix = activeLang === 'ru' ? 'Холст' : 'Canvas';
    let nextNum = nextIndex;
    const existingNames = new Set(flushed.map((tab) => tab.name.trim().toLowerCase()));
    while (existingNames.has(`${prefix} ${nextNum}`.toLowerCase())) {
      nextNum += 1;
    }
    const newTab: CanvasTab = {
      id: `canvas-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: `${prefix} ${nextNum}`,
      camera: { x: 40, y: 30, zoom: 0.85 },
      cards: [],
      connections: [],
      textStickers: [],
      groupFrames: [],
    };
    if (cameraAnimRef.current !== null) {
      window.cancelAnimationFrame(cameraAnimRef.current);
      cameraAnimRef.current = null;
    }
    lastDragUndoAtRef.current = 0;
    setCanvases([...flushed, newTab]);
    setActiveCanvasId(newTab.id);
    setCamera(newTab.camera);
    setCards([]);
    setConnections([]);
    setTextStickers([]);
    setGroupFrames([]);
    setSelectedForEditId(null);
    setFullscreenCardId(null);
    setAttachedAudioIds([]);
    setEditingCanvasTabId(null);
  }, [activeLang, canvases, flushActiveCanvasIntoTabs]);

  const handleStartRenameCanvas = useCallback((tab: CanvasTab) => {
    setEditingCanvasTabId(tab.id);
    setEditingCanvasName(tab.name);
  }, []);

  const handleCommitRenameCanvas = useCallback(() => {
    if (!editingCanvasTabId) return;
    const trimmed = editingCanvasName.trim();
    if (trimmed) {
      setCanvases((prev) =>
        prev.map((tab) => (tab.id === editingCanvasTabId ? { ...tab, name: trimmed } : tab))
      );
    }
    setEditingCanvasTabId(null);
    setEditingCanvasName('');
  }, [editingCanvasName, editingCanvasTabId]);

  const handleConfirmDeleteCanvas = useCallback(
    (tabId: string) => {
      if (canvases.length <= 1) {
        setCanvasPendingDeleteId(null);
        return;
      }
      const flushed = flushActiveCanvasIntoTabs(canvases);
      const idx = flushed.findIndex((tab) => tab.id === tabId);
      if (idx === -1) {
        setCanvasPendingDeleteId(null);
        return;
      }
      const remaining = flushed.filter((tab) => tab.id !== tabId);
      delete undoStacksRef.current[tabId];
      delete redoStacksRef.current[tabId];
      setCanvases(remaining);
      setCanvasPendingDeleteId(null);
      setEditingCanvasTabId(null);

      if (tabId === activeCanvasId) {
        const nextTab = remaining[Math.max(0, Math.min(idx, remaining.length - 1))];
        if (cameraAnimRef.current !== null) {
          window.cancelAnimationFrame(cameraAnimRef.current);
          cameraAnimRef.current = null;
        }
        lastDragUndoAtRef.current = 0;
        setActiveCanvasId(nextTab.id);
        setCamera(nextTab.camera);
        setCards(nextTab.cards);
        setConnections(nextTab.connections);
        setTextStickers(nextTab.textStickers);
        setGroupFrames(nextTab.groupFrames);
        setSelectedForEditId(null);
        setFullscreenCardId(null);
        setAttachedAudioIds([]);
      }
      showToast(activeLang === 'ru' ? 'Холст удалён' : 'Canvas deleted');
    },
    [activeCanvasId, activeLang, canvases, flushActiveCanvasIntoTabs, showToast]
  );

  useEffect(() => {
    if (!canvasPendingDeleteId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setCanvasPendingDeleteId(null);
      } else if (e.key === 'Enter') {
        const target = e.target as HTMLElement | null;
        if (target?.tagName === 'TEXTAREA' || target?.tagName === 'INPUT') return;
        e.preventDefault();
        handleConfirmDeleteCanvas(canvasPendingDeleteId);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [canvasPendingDeleteId, handleConfirmDeleteCanvas]);

  const handleMoveCard = useCallback(
    (cardId: string, x: number, y: number) => {
      pushDragUndoSnapshot();
      setCards((prev) =>
        prev.map((c) => {
          if (c.id !== cardId) return c;
          const box = getCardPreviewBox(c.format, c.cardType);
          const cx = x + box.width / 2;
          const cy = y + (box.height + 90) / 2;
          return {
            ...c,
            x,
            y,
            groupId: findEnclosingGroupId(cx, cy, groupFrames),
          };
        })
      );
    },
    [groupFrames, pushDragUndoSnapshot]
  );

  const handleMoveBatch = useCallback(
    (
      cardPositions: Record<string, { x: number; y: number }>,
      stickerPositions: Record<string, { x: number; y: number }>
    ) => {
      const cardKeys = Object.keys(cardPositions);
      const stickerKeys = Object.keys(stickerPositions);
      if (cardKeys.length === 0 && stickerKeys.length === 0) return;
      pushDragUndoSnapshot();
      if (cardKeys.length > 0) {
        setCards((prev) =>
          prev.map((c) => {
            const pos = cardPositions[c.id];
            if (!pos) return c;
            const box = getCardPreviewBox(c.format, c.cardType);
            const cx = pos.x + box.width / 2;
            const cy = pos.y + (box.height + 90) / 2;
            return {
              ...c,
              x: pos.x,
              y: pos.y,
              groupId: findEnclosingGroupId(cx, cy, groupFrames),
            };
          })
        );
      }
      if (stickerKeys.length > 0) {
        setTextStickers((prev) =>
          prev.map((s) => {
            const pos = stickerPositions[s.id];
            if (!pos) return s;
            return {
              ...s,
              x: pos.x,
              y: pos.y,
              groupId: findEnclosingGroupId(pos.x, pos.y, groupFrames),
            };
          })
        );
      }
    },
    [groupFrames, pushDragUndoSnapshot]
  );

  const deleteFilesFromDisk = useCallback(
    async (targetCards: CanvasCard[]): Promise<number> => {
      const filesToDelete = targetCards
        .filter((c) => Boolean(c.diskPath || c.workspaceRelPath))
        .map((c) => ({ diskPath: c.diskPath, relPath: c.workspaceRelPath }));
      if (filesToDelete.length === 0) return 0;

      try {
        const res = await fetch('/api/workspace/delete-files', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            files: filesToDelete,
            workspaceFolderPath: workspaceFolderPath || undefined,
          }),
        });
        if (!res.ok) return 0;
        const data = (await res.json()) as { deletedCount?: number };
        return typeof data.deletedCount === 'number' ? data.deletedCount : 0;
      } catch {
        return 0;
      }
    },
    [workspaceFolderPath]
  );

  const handleConfirmDeleteCard = useCallback(
    (cardId: string, deleteFromDisk = false) => {
      pushUndoSnapshot();
      const target = cards.find((c) => c.id === cardId);
      renderControllersRef.current[cardId]?.abort();
      delete renderControllersRef.current[cardId];
      setCards((prev) => prev.filter((c) => c.id !== cardId));
      setConnections((prev) =>
        prev.filter((conn) => conn.fromCardId !== cardId && conn.toCardId !== cardId)
      );
      setAttachedAudioIds((prev) => prev.filter((id) => id !== cardId));
      if (selectedForEditId === cardId) setSelectedForEditId(null);
      if (fullscreenCardId === cardId) setFullscreenCardId(null);
      setCardPendingDelete(null);

      if (deleteFromDisk && target) {
        void deleteFilesFromDisk([target]).then((count) => {
          if (count > 0) showToast(tRef.current.toasts.fileDeletedFromDisk);
        });
      }
    },
    [cards, deleteFilesFromDisk, fullscreenCardId, pushUndoSnapshot, selectedForEditId, showToast]
  );

  const handleConfirmBulkDelete = useCallback(
    (cardIds: string[], stickerIds: string[], deleteFromDisk: boolean) => {
      pushUndoSnapshot();
      const cardIdSet = new Set(cardIds);
      const stickerIdSet = new Set(stickerIds);
      const targetCards = cards.filter((c) => cardIdSet.has(c.id));

      for (const id of cardIds) {
        renderControllersRef.current[id]?.abort();
        delete renderControllersRef.current[id];
      }

      if (cardIdSet.size > 0) {
        setCards((prev) => prev.filter((c) => !cardIdSet.has(c.id)));
        setConnections((prev) =>
          prev.filter((conn) => !cardIdSet.has(conn.fromCardId) && !cardIdSet.has(conn.toCardId))
        );
        setAttachedAudioIds((prev) => prev.filter((id) => !cardIdSet.has(id)));
        if (selectedForEditId && cardIdSet.has(selectedForEditId)) setSelectedForEditId(null);
        if (fullscreenCardId && cardIdSet.has(fullscreenCardId)) setFullscreenCardId(null);
      }

      if (stickerIdSet.size > 0) {
        setTextStickers((prev) => prev.filter((s) => !stickerIdSet.has(s.id)));
      }

      setBulkPendingDelete(null);
      const total = cardIds.length + stickerIds.length;
      if (deleteFromDisk && targetCards.length > 0) {
        void deleteFilesFromDisk(targetCards).then((diskCount) => {
          showToast(tRef.current.toasts.bulkDeleted(total, diskCount));
        });
      } else {
        showToast(tRef.current.toasts.bulkDeleted(total, 0));
      }
    },
    [cards, deleteFilesFromDisk, fullscreenCardId, pushUndoSnapshot, selectedForEditId, showToast]
  );

  const handleToggleSelectForEdit = useCallback(
    (cardId: string) => {
      const target = cards.find((c) => c.id === cardId);
      if (
        !target ||
        target.cardType === 'audio' ||
        target.cardType === 'filter' ||
        target.cardType === 'sequence' ||
        target.cardType === 'style' ||
        target.cardType === 'splitter' ||
        target.cardType === 'ducking' ||
        target.cardType === 'subtitles' ||
        target.cardType === 'trim' ||
        target.cardType === 'image-prep'
      ) {
        return;
      }
      if (target.errorMessage || (target.status === 'error' && (target.code || target.mediaUrl))) {
        setCards((prev) =>
          prev.map((c) =>
            c.id === cardId
              ? {
                  ...c,
                  errorMessage: undefined,
                  status: c.status === 'error' && (c.code || c.mediaUrl) ? 'ready' : c.status,
                }
              : c
          )
        );
      }
      setAttachedAudioIds([]);
      setSelectedForEditId((prev) => {
        const nextId = prev === cardId ? null : cardId;
        if (
          nextId &&
          (target.cardType === 'video' ||
            (target.cardType === 'generator' &&
              target.generatorConfig?.mode !== 'image' &&
              target.generatorConfig?.mode !== 'markdown'))
        ) {
          setSelectedFormat(target.format);
        }
        return nextId;
      });
    },
    [cards]
  );

  const handleChangeCardFormat = useCallback(
    (cardId: string, nextFormat: SceneFormat) => {
      pushUndoSnapshot();
      setCards((prev) =>
        prev.map((c) => (c.id === cardId && c.format !== nextFormat ? { ...c, format: nextFormat } : c))
      );
      if (selectedForEditId === cardId) {
        setSelectedFormat(nextFormat);
      }
      showToast(tRef.current.toasts.formatChanged(nextFormat));
    },
    [pushUndoSnapshot, selectedForEditId, showToast]
  );

  const handleDeleteConnections = useCallback(
    (connIds: string[]) => {
      if (connIds.length === 0) return;
      pushUndoSnapshot();
      const idSet = new Set(connIds);
      setConnections((prev) => prev.filter((c) => !idSet.has(c.id)));
      showToast(
        connIds.length > 1
          ? tRef.current.toasts.wiresBroken(connIds.length)
          : tRef.current.toasts.wireDeleted
      );
    },
    [pushUndoSnapshot, showToast]
  );

  const handleConfirmBreakConnections = useCallback(
    (connIds: string[]) => {
      handleDeleteConnections(connIds);
      setBulkConnPendingDelete([]);
    },
    [handleDeleteConnections]
  );

  const handleAddConnection = useCallback(
    (conn: Omit<CanvasConnection, 'id'>) => {
      const cardMap = new Map(cards.map((c) => [c.id, c]));
      const pinType = resolveConnectionPinType({ ...conn, id: '' }, cardMap);
      const defaultColor = getPinDefaultColor(pinType);

      if (
        pinType === 'exec' &&
        wouldCreateExecCycle(conn.fromCardId, conn.toCardId, connections, cardMap)
      ) {
        return;
      }

      const duplicate = connections.some((existing) => {
        const existingType = resolveConnectionPinType(existing, cardMap);
        if (existingType !== pinType) return false;
        if (
          existing.fromCardId === conn.fromCardId &&
          existing.toCardId === conn.toCardId &&
          (existing.fromPinId ?? '') === (conn.fromPinId ?? '') &&
          (existing.toPinId ?? '') === (conn.toPinId ?? '')
        ) {
          return true;
        }
        if (
          pinType !== 'exec' &&
          existing.fromCardId === conn.toCardId &&
          existing.toCardId === conn.fromCardId &&
          (existing.fromPinId ?? '') === (conn.toPinId ?? '') &&
          (existing.toPinId ?? '') === (conn.fromPinId ?? '')
        ) {
          return true;
        }
        return false;
      });
      if (duplicate) return;

      pushUndoSnapshot();
      setConnections((prev) => [
        ...prev,
        {
          ...conn,
          id: `conn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          pinType,
          color: defaultColor,
        },
      ]);

      // Auto-fill Script Splitter rawText when connecting a voiceover card with transcript
      if (pinType === 'audio') {
        const fromCard = cardMap.get(conn.fromCardId);
        const toCard = cardMap.get(conn.toCardId);
        const audioCard =
          fromCard?.cardType === 'audio'
            ? fromCard
            : toCard?.cardType === 'audio'
              ? toCard
              : undefined;
        const splitterCard =
          toCard?.cardType === 'splitter'
            ? toCard
            : fromCard?.cardType === 'splitter'
              ? fromCard
              : undefined;
        const transcript = audioCard?.audioText?.trim();
        if (
          audioCard &&
          splitterCard &&
          transcript &&
          !(splitterCard.splitterConfig?.rawText || '').trim()
        ) {
          setCards((prev) =>
            prev.map((c) =>
              c.id === splitterCard.id && c.cardType === 'splitter'
                ? {
                    ...c,
                    splitterConfig: {
                      ...(c.splitterConfig ?? DEFAULT_SPLITTER_CONFIG),
                      rawText: transcript,
                    },
                  }
                : c
            )
          );
        }
      }

      // Live <img src> swap when wiring a purple image pin into an already-generated scene
      if (pinType === 'image') {
        const fromCard = cardMap.get(conn.fromCardId);
        const toCard = cardMap.get(conn.toCardId);
        const imageCard =
          fromCard && fromCard.cardType === 'file'
            ? fromCard
            : toCard && toCard.cardType === 'file'
              ? toCard
              : undefined;
        const sceneCard =
          toCard && toCard.cardType === 'video' && toCard.videoSourceType !== 'media-video' && toCard.code
            ? toCard
            : fromCard &&
                fromCard.cardType === 'video' &&
                fromCard.videoSourceType !== 'media-video' &&
                fromCard.code
              ? fromCard
              : undefined;

        if (imageCard && sceneCard && sceneCard.code) {
          const newImgUrl = imageCard.diskPath
            ? `/api/media?path=${encodeURIComponent(imageCard.diskPath)}`
            : imageCard.workspaceRelPath
              ? `/api/media?path=${encodeURIComponent(imageCard.workspaceRelPath)}`
              : imageCard.previewImageUrl || '';
          if (newImgUrl) {
            const stripStem = (raw: string) =>
              raw
                .split('?')[0]
                .replace(/^.*[\\/]/, '')
                .replace(/\.[^.]+$/, '')
                .replace(/(?:[_-]\d{10,}(?:_\d+)?|_\d{1,3})$/, '')
                .toLowerCase();

            const targetStem = stripStem(
              imageCard.fileName || imageCard.workspaceRelPath || imageCard.title || ''
            );

            // Preserve URLs/stems belonging to other already-wired images on this scene
            const otherConnectedUrls = new Set<string>();
            const otherConnectedStems = new Set<string>();
            for (const c of connections) {
              if (resolveConnectionPinType(c, cardMap) !== 'image') continue;
              const peerId =
                c.toCardId === sceneCard.id
                  ? c.fromCardId
                  : c.fromCardId === sceneCard.id
                    ? c.toCardId
                    : '';
              if (!peerId || peerId === imageCard.id) continue;
              const peer = cardMap.get(peerId);
              if (!peer) continue;
              if (peer.diskPath) otherConnectedUrls.add(`/api/media?path=${encodeURIComponent(peer.diskPath)}`);
              if (peer.previewImageUrl) otherConnectedUrls.add(peer.previewImageUrl);
              const peerStem = stripStem(peer.fileName || peer.title || '');
              if (peerStem) otherConnectedStems.add(peerStem);
            }

            let swapped = false;
            const nextCode = sceneCard.code.replace(
              /(<img\b[^>]*\bsrc\s*=\s*)(["'])([^"']+)\2([^>]*>)/gi,
              (full, prefix: string, quote: string, srcVal: string, suffix: string) => {
                if (otherConnectedUrls.has(srcVal)) return full;
                const srcStem = stripStem(
                  srcVal.includes('path=')
                    ? decodeURIComponent(srcVal.split('path=')[1] || '')
                    : srcVal
                );
                if (srcStem && otherConnectedStems.has(srcStem) && srcStem !== targetStem) {
                  return full;
                }
                const looksLocalMedia =
                  /\/api\/(?:media|images|files)|^data:image\//i.test(srcVal) ||
                  (Boolean(targetStem) && srcStem === targetStem);
                if (looksLocalMedia) {
                  swapped = true;
                  return `${prefix}${quote}${newImgUrl}${quote}${suffix}`;
                }
                return full;
              }
            );

            if (swapped && nextCode !== sceneCard.code) {
              setCards((prev) =>
                prev.map((c) => (c.id === sceneCard.id ? { ...c, code: nextCode } : c))
              );
            }
          }
        }
      }
    },
    [cards, connections, pushUndoSnapshot]
  );

  // Detective Board annotations: Text Stickers & Group Frames
  const handleAddTextSticker = useCallback(
    (worldX: number, worldY: number) => {
      pushUndoSnapshot();
      const sticker: CanvasTextSticker = {
        id: `txt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        x: Math.round(worldX),
        y: Math.round(worldY),
        groupId: findEnclosingGroupId(worldX, worldY, groupFrames),
        text: tRef.current.canvas.newHeadingDefault,
        font: 'sans',
        size: 'lg',
        style: 'plain',
        color: 'slate',
      };
      setTextStickers((prev) => [...prev, sticker]);
    },
    [groupFrames, pushUndoSnapshot]
  );

  const handleUpdateTextSticker = useCallback(
    (stickerId: string, patch: Partial<CanvasTextSticker>) => {
      setTextStickers((prev) =>
        prev.map((s) => (s.id === stickerId ? { ...s, ...patch } : s))
      );
    },
    []
  );

  const handleDeleteTextSticker = useCallback(
    (stickerId: string) => {
      pushUndoSnapshot();
      setTextStickers((prev) => prev.filter((s) => s.id !== stickerId));
    },
    [pushUndoSnapshot]
  );

  const handleAddGroupFrame = useCallback(
    (worldX: number, worldY: number) => {
      pushUndoSnapshot();
      const frame: CanvasGroupFrame = {
        id: `grp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        x: Math.round(worldX),
        y: Math.round(worldY),
        width: 520,
        height: 380,
        title: tRef.current.canvas.newGroupDefault,
        color: 'blue',
      };
      setGroupFrames((prev) => [...prev, frame]);
    },
    [pushUndoSnapshot]
  );

  const handleAddEmptyVideoNode = useCallback(
    (worldX: number, worldY: number) => {
      pushUndoSnapshot();
      const currT = tRef.current;
      const box = getCardPreviewBox(selectedFormat, 'video');
      const totalH = 42 + box.height + 72;
      const newCardId = `card-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const emptyCard: CanvasCard = {
        id: newCardId,
        cardType: 'video',
        videoSourceType: 'scene',
        x: Math.round(worldX - box.width / 2),
        y: Math.round(worldY - totalH / 2),
        groupId: findEnclosingGroupId(worldX, worldY, groupFrames),
        title: currT.cards.emptyScene,
        summary: currT.cards.awaitingGeneration,
        version: 1,
        format: selectedFormat,
        status: 'ready',
        costRub: 0,
        usage: { prompt_tokens: 0, completion_tokens: 0, cached_tokens: 0 },
        modelId: '',
        modelLabel: '',
        createdAt: formatTime(),
      };
      setCards((prev) => [...prev, emptyCard]);
      setAttachedAudioIds([]);
      setSelectedForEditId(newCardId);
      showToast(currT.toasts.emptySceneAdded);
    },
    [groupFrames, pushUndoSnapshot, selectedFormat, showToast]
  );

  const handleAddFilterNode = useCallback(
    (worldX: number, worldY: number) => {
      pushUndoSnapshot();
      const currT = tRef.current;
      const box = getCardPreviewBox(selectedFormat, 'filter');
      const totalH = 42 + box.height;
      const newCardId = `filter-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const filterCard: CanvasCard = {
        id: newCardId,
        cardType: 'filter',
        x: Math.round(worldX - box.width / 2),
        y: Math.round(worldY - totalH / 2),
        groupId: findEnclosingGroupId(worldX, worldY, groupFrames),
        title: currT.cards.filterTitle,
        summary: currT.cards.filterBadge,
        version: 1,
        format: selectedFormat,
        status: 'ready',
        costRub: 0,
        usage: { prompt_tokens: 0, completion_tokens: 0, cached_tokens: 0 },
        modelId: '',
        modelLabel: '',
        createdAt: formatTime(),
        filterConfig: {
          ...DEFAULT_INHERITANCE_FILTER_CONFIG,
          disabledAssetIds: [],
        },
      };
      setCards((prev) => [...prev, filterCard]);
      showToast(currT.toasts.filterAdded);
    },
    [groupFrames, pushUndoSnapshot, selectedFormat, showToast]
  );

  const handleUpdateFilterConfig = useCallback(
    (cardId: string, nextConfig: InheritanceFilterConfig) => {
      setCards((prev) =>
        prev.map((c) => (c.id === cardId && c.cardType === 'filter' ? { ...c, filterConfig: nextConfig } : c))
      );
    },
    []
  );

  const handleUpdateSequenceConfig = useCallback(
    (cardId: string, nextConfig: SequenceConfig) => {
      setCards((prev) =>
        prev.map((c) =>
          c.id === cardId && c.cardType === 'sequence' ? { ...c, sequenceConfig: nextConfig } : c
        )
      );
    },
    []
  );

  const handleUpdateStyleConfig = useCallback(
    (cardId: string, nextConfig: StyleVariablesConfig) => {
      setCards((prev) =>
        prev.map((c) =>
          c.id === cardId && c.cardType === 'style' ? { ...c, styleConfig: nextConfig } : c
        )
      );
    },
    []
  );

  const handleUpdateSplitterConfig = useCallback(
    (cardId: string, nextConfig: ScriptSplitterConfig) => {
      setCards((prev) =>
        prev.map((c) =>
          c.id === cardId && c.cardType === 'splitter' ? { ...c, splitterConfig: nextConfig } : c
        )
      );
    },
    []
  );

  const handleUpdateDuckingConfig = useCallback(
    (cardId: string, nextConfig: AudioDuckingConfig) => {
      setCards((prev) =>
        prev.map((c) =>
          c.id === cardId && c.cardType === 'ducking' ? { ...c, duckingConfig: nextConfig } : c
        )
      );
    },
    []
  );

  const handleUpdateGeneratorConfig = useCallback(
    (cardId: string, nextConfig: GeneratorConfig) => {
      setCards((prev) =>
        prev.map((c) =>
          c.id === cardId && c.cardType === 'generator' ? { ...c, generatorConfig: nextConfig } : c
        )
      );
    },
    []
  );

  const handleUpdatePromptConfig = useCallback(
    (cardId: string, nextConfig: PromptNodeConfig) => {
      setCards((prev) =>
        prev.map((c) =>
          c.id === cardId && c.cardType === 'prompt' ? { ...c, promptConfig: nextConfig } : c
        )
      );
    },
    []
  );

  const handleUpdateFileContent = useCallback(
    (cardId: string, nextContent: string) => {
      const target = cards.find((c) => c.id === cardId);
      const sizeBytes = new TextEncoder().encode(nextContent).length;
      setCards((prev) =>
        prev.map((c) =>
          c.id === cardId && c.cardType === 'file'
            ? { ...c, fileContent: nextContent, fileSizeBytes: sizeBytes }
            : c
        )
      );
      if (target && (target.diskPath || (workspaceFolderPath && target.fileName))) {
        void fetch('/api/workspace/save-file', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            diskPath: target.diskPath,
            folderPath: workspaceFolderPath || undefined,
            fileName: target.fileName,
            content: nextContent,
            subDir: target.diskPath ? undefined : 'output',
          }),
        })
          .then(async (resp) => {
            if (!resp.ok) return;
            const data = (await resp.json()) as { diskPath?: string; relPath?: string };
            if (data.diskPath && !target.diskPath) {
              setCards((prev) =>
                prev.map((c) =>
                  c.id === cardId
                    ? { ...c, diskPath: data.diskPath, workspaceRelPath: data.relPath ?? c.workspaceRelPath }
                    : c
                )
              );
            }
          })
          .catch(() => {
            // Silent background save error; content stays in studio state
          });
      }
    },
    [cards, workspaceFolderPath]
  );

  const handleUpdateSubtitlesConfig = useCallback(
    (cardId: string, nextConfig: SubtitlesStyleConfig) => {
      setCards((prev) =>
        prev.map((c) =>
          c.id === cardId && c.cardType === 'subtitles' ? { ...c, subtitlesConfig: nextConfig } : c
        )
      );
    },
    []
  );

  const handleUpdateTrimConfig = useCallback((cardId: string, nextConfig: VideoTrimConfig) => {
    setCards((prev) =>
      prev.map((c) =>
        c.id === cardId && c.cardType === 'trim' ? { ...c, trimConfig: nextConfig } : c
      )
    );
  }, []);

  const handleUpdateImagePrepConfig = useCallback(
    (cardId: string, nextConfig: ImagePrepConfig) => {
      setCards((prev) =>
        prev.map((c) =>
          c.id === cardId && c.cardType === 'image-prep' ? { ...c, imagePrepConfig: nextConfig } : c
        )
      );
    },
    []
  );

  const handleUpdatePremiereXmlConfig = useCallback(
    (cardId: string, nextConfig: PremiereXmlConfig) => {
      setCards((prev) =>
        prev.map((c) =>
          c.id === cardId && c.cardType === 'premiere-xml'
            ? { ...c, premiereXmlConfig: nextConfig }
            : c
        )
      );
    },
    []
  );

  const handleGeneratePremiereXml = useCallback(
    async (card: CanvasCard) => {
      const { mediaCard } = getPremiereXmlInputs(card.id, cards, connections);
      if (!mediaCard) {
        showToast(tRef.current.nodeLibrary.extraNodes.xmlNoSource);
        return;
      }
      const cfg = card.premiereXmlConfig ?? DEFAULT_PREMIERE_XML_CONFIG;
      setCards((prev) =>
        prev.map((c) =>
          c.id === card.id
            ? {
                ...c,
                status: 'rendering',
                errorMessage: undefined,
                premiereXmlConfig: { ...cfg, errorMessage: undefined },
              }
            : c
        )
      );
      try {
        const resp = await fetch('/api/premiere-xml', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            source: {
              title: mediaCard.title,
              fileName: mediaCard.fileName,
              diskPath: mediaCard.diskPath,
              workspaceRelPath: mediaCard.workspaceRelPath,
              mediaUrl: mediaCard.mediaUrl,
              audioUrl: mediaCard.audioUrl,
              durationSec: mediaCard.durationSec,
            },
            silenceThresholdDb: cfg.silenceThresholdDb,
            minPauseSec: cfg.minPauseSec,
            sequenceName: card.title || mediaCard.title,
          }),
        });
        const data = (await resp.json()) as {
          xmlUrl?: string;
          xmlFileName?: string;
          xmlContent?: string;
          clipsCount?: number;
          keptDurationSec?: number;
          sourceDurationSec?: number;
          sourceFps?: number;
          workspaceRelPath?: string;
          diskPath?: string;
          error?: string;
        };
        if (!resp.ok || !data.xmlUrl || !data.xmlFileName) {
          throw new Error(data.error || 'Не удалось создать Premiere XML.');
        }
        setCards((prev) =>
          prev.map((c) =>
            c.id === card.id
              ? {
                  ...c,
                  status: 'ready',
                  errorMessage: undefined,
                  premiereXmlConfig: {
                    ...(c.premiereXmlConfig ?? DEFAULT_PREMIERE_XML_CONFIG),
                    xmlUrl: data.xmlUrl,
                    xmlFileName: data.xmlFileName,
                    xmlContent: data.xmlContent,
                    clipsCount: data.clipsCount,
                    keptDurationSec: data.keptDurationSec,
                    sourceDurationSec: data.sourceDurationSec,
                    sourceFps: data.sourceFps,
                    workspaceRelPath: data.workspaceRelPath,
                    diskPath: data.diskPath,
                    errorMessage: undefined,
                  },
                }
              : c
          )
        );
        showToast(
          tRef.current.nodeLibrary.extraNodes.xmlGenerateSuccess(
            data.xmlFileName,
            data.clipsCount ?? 0
          )
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Ошибка создания XML.';
        setCards((prev) =>
          prev.map((c) =>
            c.id === card.id
              ? {
                  ...c,
                  status: 'error',
                  errorMessage: msg,
                  premiereXmlConfig: {
                    ...(c.premiereXmlConfig ?? DEFAULT_PREMIERE_XML_CONFIG),
                    errorMessage: msg,
                  },
                }
              : c
          )
        );
        showToast(msg);
      }
    },
    [cards, connections, showToast]
  );

  const handleToggleFavoritePreset = useCallback((preset: NodeLibraryPresetKind) => {
    setFavoriteNodePresets((prev) =>
      prev.includes(preset) ? prev.filter((x) => x !== preset) : [...prev, preset]
    );
  }, []);

  const handleAddUtilityNode = useCallback(
    (
      kind:
        | 'sequence'
        | 'style'
        | 'splitter'
        | 'ducking'
        | 'generator'
        | 'subtitles'
        | 'trim'
        | 'image-prep'
        | 'premiere-xml',
      worldX: number,
      worldY: number
    ) => {
      const currT = tRef.current;
      const box = getCardPreviewBox(selectedFormat, kind);
      const totalH = 42 + box.height;
      const newCardId = `${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const titleMap = {
        sequence: currT.nodeLibrary.presets.sequenceTitle,
        style: currT.nodeLibrary.presets.styleTitle,
        splitter: currT.nodeLibrary.presets.splitterTitle,
        ducking: currT.nodeLibrary.presets.duckingTitle,
        generator: currT.nodeLibrary.presets.generatorTitle,
        subtitles: currT.nodeLibrary.presets.subtitlesTitle,
        trim: currT.nodeLibrary.presets.trimTitle,
        'image-prep': currT.nodeLibrary.presets.imagePrepTitle,
        'premiere-xml': currT.nodeLibrary.presets.premiereXmlTitle,
      };
      pushUndoSnapshot();
      const newCard: CanvasCard = {
        id: newCardId,
        cardType: kind,
        x: Math.round(worldX - box.width / 2),
        y: Math.round(worldY - totalH / 2),
        groupId: findEnclosingGroupId(worldX, worldY, groupFrames),
        title: titleMap[kind],
        summary: '',
        version: 1,
        format: selectedFormat,
        status: 'ready',
        costRub: 0,
        usage: { prompt_tokens: 0, completion_tokens: 0, cached_tokens: 0 },
        modelId: '',
        modelLabel: '',
        createdAt: formatTime(),
        ...(kind === 'sequence' ? { sequenceConfig: { ...DEFAULT_SEQUENCE_CONFIG } } : {}),
        ...(kind === 'style' ? { styleConfig: { ...DEFAULT_STYLE_CONFIG } } : {}),
        ...(kind === 'splitter'
          ? { splitterConfig: { ...DEFAULT_SPLITTER_CONFIG, chunks: [] } }
          : {}),
        ...(kind === 'ducking' ? { duckingConfig: { ...DEFAULT_DUCKING_CONFIG } } : {}),
        ...(kind === 'generator' ? { generatorConfig: { ...DEFAULT_GENERATOR_CONFIG } } : {}),
        ...(kind === 'subtitles' ? { subtitlesConfig: { ...DEFAULT_SUBTITLES_CONFIG } } : {}),
        ...(kind === 'trim' ? { trimConfig: { ...DEFAULT_TRIM_CONFIG } } : {}),
        ...(kind === 'image-prep' ? { imagePrepConfig: { ...DEFAULT_IMAGE_PREP_CONFIG } } : {}),
        ...(kind === 'premiere-xml'
          ? { premiereXmlConfig: { ...DEFAULT_PREMIERE_XML_CONFIG } }
          : {}),
      };
      setCards((prev) => [...prev, newCard]);
    },
    [groupFrames, pushUndoSnapshot, selectedFormat]
  );

  const handleInsertNodePreset = useCallback(
    (preset: NodeLibraryPresetKind, customWorldX?: number, customWorldY?: number) => {
      let wx = customWorldX;
      let wy = customWorldY;
      if (wx === undefined || wy === undefined) {
        const rect = containerRef.current?.getBoundingClientRect();
        const viewW = rect?.width ?? windowWidth;
        const viewH = rect?.height ?? 800;
        const safeLeft = Math.min(chatOverlayWidthPx, Math.max(0, viewW - 240));
        const safeRight = Math.min(libraryOverlayWidthPx, Math.max(0, viewW - safeLeft - 200));
        const cx = safeLeft + Math.max(120, viewW - safeLeft - safeRight) / 2;
        wx = Math.round((cx - camera.x) / camera.zoom);
        wy = Math.round((viewH / 2 - camera.y) / camera.zoom);
      }

      if (preset === 'empty-video') {
        handleAddEmptyVideoNode(wx, wy);
      } else if (preset === 'filter') {
        handleAddFilterNode(wx, wy);
      } else if (preset === 'prompt') {
        handleAddUtilityNode('generator', wx, wy);
      } else {
        handleAddUtilityNode(preset, wx, wy);
      }
    },
    [
      camera.x,
      camera.y,
      camera.zoom,
      chatOverlayWidthPx,
      handleAddEmptyVideoNode,
      handleAddFilterNode,
      handleAddUtilityNode,
      libraryOverlayWidthPx,
      windowWidth,
    ]
  );

  const handleDropPresetAtClient = useCallback(
    (preset: NodeLibraryPresetKind, clientX: number, clientY: number) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const worldX = Math.round((clientX - rect.left - camera.x) / camera.zoom);
      const worldY = Math.round((clientY - rect.top - camera.y) / camera.zoom);
      handleInsertNodePreset(preset, worldX, worldY);
    },
    [camera.x, camera.y, camera.zoom, handleInsertNodePreset]
  );

  const handleUpdateGroupFrame = useCallback(
    (frameId: string, patch: Partial<CanvasGroupFrame>) => {
      setGroupFrames((prev) =>
        prev.map((f) => (f.id === frameId ? { ...f, ...patch } : f))
      );
    },
    []
  );

  const handleMoveGroupFrame = useCallback(
    (frameId: string, dx: number, dy: number) => {
      pushDragUndoSnapshot();
      // Move ONLY nodes explicitly owned by this group frame (never sweep unrelated cards).
      setGroupFrames((prev) =>
        prev.map((f) => (f.id === frameId ? { ...f, x: f.x + dx, y: f.y + dy } : f))
      );
      setCards((prev) =>
        prev.some((c) => c.groupId === frameId)
          ? prev.map((c) => (c.groupId === frameId ? { ...c, x: c.x + dx, y: c.y + dy } : c))
          : prev
      );
      setTextStickers((prev) =>
        prev.some((s) => s.groupId === frameId)
          ? prev.map((s) => (s.groupId === frameId ? { ...s, x: s.x + dx, y: s.y + dy } : s))
          : prev
      );
    },
    [pushDragUndoSnapshot]
  );

  const handleDeleteGroupFrame = useCallback(
    (frameId: string) => {
      pushUndoSnapshot();
      setGroupFrames((prev) => prev.filter((f) => f.id !== frameId));
      setCards((prev) =>
        prev.some((c) => c.groupId === frameId)
          ? prev.map((c) => (c.groupId === frameId ? { ...c, groupId: undefined } : c))
          : prev
      );
      setTextStickers((prev) =>
        prev.some((s) => s.groupId === frameId)
          ? prev.map((s) => (s.groupId === frameId ? { ...s, groupId: undefined } : s))
          : prev
      );
    },
    [pushUndoSnapshot]
  );

  const handleGroupSelectedCards = useCallback(
    (cardIds: string[], stickerIds: string[]) => {
      const cardIdSet = new Set(cardIds);
      const stickerIdSet = new Set(stickerIds);
      const pickedCards = cards.filter((c) => cardIdSet.has(c.id));
      const pickedStickers = textStickers.filter((s) => stickerIdSet.has(s.id));
      if (pickedCards.length + pickedStickers.length === 0) return;

      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;

      for (const c of pickedCards) {
        const box = getCardPreviewBox(c.format, c.cardType, c.splitterConfig?.chunks);
        const h = 42 + box.height + (c.cardType === 'video' ? 56 : 0);
        minX = Math.min(minX, c.x);
        minY = Math.min(minY, c.y);
        maxX = Math.max(maxX, c.x + box.width);
        maxY = Math.max(maxY, c.y + h);
      }
      for (const s of pickedStickers) {
        minX = Math.min(minX, s.x);
        minY = Math.min(minY, s.y);
        maxX = Math.max(maxX, s.x + 220);
        maxY = Math.max(maxY, s.y + 44);
      }
      if (!Number.isFinite(minX) || !Number.isFinite(minY)) return;

      const pad = 36;
      const frameId = `grp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const frame: CanvasGroupFrame = {
        id: frameId,
        x: Math.round(minX - pad),
        y: Math.round(minY - pad - 24),
        width: Math.max(280, Math.round(maxX - minX + pad * 2)),
        height: Math.max(200, Math.round(maxY - minY + pad * 2 + 24)),
        title: tRef.current.canvas.newGroupDefault,
        color: 'slate',
      };
      pushUndoSnapshot();
      setGroupFrames((prev) => [...prev, frame]);
      if (cardIdSet.size > 0) {
        setCards((prev) => prev.map((c) => (cardIdSet.has(c.id) ? { ...c, groupId: frameId } : c)));
      }
      if (stickerIdSet.size > 0) {
        setTextStickers((prev) =>
          prev.map((s) => (stickerIdSet.has(s.id) ? { ...s, groupId: frameId } : s))
        );
      }
    },
    [cards, pushUndoSnapshot, textStickers]
  );

  const handleFocusCard = useCallback(
    (cardId: string) => {
      const target = cards.find((c) => c.id === cardId);
      if (!target || !containerRef.current) return;
      const box = getCardPreviewBox(target.format, target.cardType);
      const canvasRect = containerRef.current.getBoundingClientRect();
      const safeLeft = Math.min(chatOverlayWidthPx, Math.max(0, canvasRect.width - 240));
      const safeRight = Math.min(libraryOverlayWidthPx, Math.max(0, canvasRect.width - safeLeft - 200));
      const visibleCenterX = safeLeft + Math.max(120, canvasRect.width - safeLeft - safeRight) / 2;
      const nextZoom = Math.min(1, Math.max(0.7, camera.zoom));
      setCamera({
        zoom: nextZoom,
        x: Math.round(visibleCenterX - (target.x + box.width / 2) * nextZoom),
        y: Math.round(canvasRect.height / 2 - (target.y + box.height / 2) * nextZoom),
      });
    },
    [camera.zoom, cards, chatOverlayWidthPx, libraryOverlayWidthPx]
  );

  const handleCardRuntimeError = useCallback((cardId: string, message: string) => {
    setCards((prev) =>
      prev.map((c) => (c.id === cardId ? { ...c, errorMessage: message } : c))
    );
  }, []);

  const handleDismissCardError = useCallback((cardId: string) => {
    setCards((prev) =>
      prev.map((c) =>
        c.id === cardId
          ? {
              ...c,
              errorMessage: undefined,
              status: c.status === 'error' && (c.code || c.mediaUrl) ? 'ready' : c.status,
            }
          : c
      )
    );
  }, []);

  const handleRenameCard = useCallback(
    async (cardId: string, rawName: string) => {
      const trimmed = rawName.trim();
      const target = cards.find((c) => c.id === cardId);
      if (!target) return;

      const prevCustom = target.customName?.trim() || '';
      const autoLabel =
        target.cardType === 'audio' ? buildAudioLabelMap(cards).get(cardId) || 'Аудио' : '';

      const isDiskBacked = Boolean(target.diskPath || target.workspaceRelPath);

      if (!isDiskBacked) {
        if (target.cardType !== 'audio') return;
        const nextName = trimmed || undefined;
        setCards((prev) =>
          prev.map((c) => (c.id === cardId ? { ...c, customName: nextName } : c))
        );
        setConnections((conns) =>
          conns.map((conn) => {
            if (conn.pinType !== 'audio') return conn;
            if (conn.fromCardId !== cardId && conn.toCardId !== cardId) return conn;
            const currentLabel = (conn.label || '').trim();
            if (
              !currentLabel ||
              currentLabel === 'Аудио' ||
              currentLabel === 'Звук' ||
              currentLabel === autoLabel ||
              (prevCustom && currentLabel === prevCustom)
            ) {
              return { ...conn, label: nextName || autoLabel };
            }
            return conn;
          })
        );
        return;
      }

      if (!trimmed) return;
      const currentStem = (target.fileName || target.title || '').replace(/\.[^.]+$/, '');
      if (trimmed === currentStem && (target.customName || '') === trimmed) {
        return;
      }

      try {
        const resp = await fetch('/api/rename-file', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            diskPath: target.diskPath,
            workspaceRelPath: target.workspaceRelPath,
            newName: trimmed,
            workspaceFolderPath: workspaceFolderPath || undefined,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          fileName?: string;
          fileExt?: string;
          diskPath?: string;
          prevDiskPath?: string;
          prevFileName?: string;
          workspaceRelPath?: string;
          url?: string;
          mediaUrl?: string;
          error?: string;
        };

        if (!resp.ok || !data.ok || !data.fileName || !data.diskPath) {
          throw new Error(data.error || `HTTP ${resp.status}`);
        }

        const nextFileName = data.fileName;
        const nextDiskPath = data.diskPath;
        const prevDiskPath = data.prevDiskPath || target.diskPath || '';
        const prevFileName = data.prevFileName || target.fileName || '';
        const nextUrl = data.url || `/api/media?path=${encodeURIComponent(nextDiskPath)}`;
        const nextMediaUrl = data.mediaUrl || `/api/media?path=${encodeURIComponent(nextDiskPath)}`;

        // Collect all old URLs/paths belonging to this file so connected scene HTML updates cleanly
        const oldStrings: Array<[string, string]> = [];
        if (prevDiskPath) {
          oldStrings.push([
            `/api/media?path=${encodeURIComponent(prevDiskPath)}`,
            `/api/media?path=${encodeURIComponent(nextDiskPath)}`,
          ]);
          oldStrings.push([prevDiskPath, nextDiskPath]);
        }
        if (target.previewImageUrl && !target.previewImageUrl.startsWith('data:')) {
          oldStrings.push([target.previewImageUrl, nextMediaUrl]);
        }
        if (target.mediaUrl && !target.mediaUrl.startsWith('data:')) {
          oldStrings.push([target.mediaUrl, nextMediaUrl]);
        }
        if (target.audioUrl && !target.audioUrl.startsWith('data:')) {
          oldStrings.push([target.audioUrl, nextUrl]);
        }
        if (prevFileName) {
          const oldEnc = encodeURIComponent(prevFileName);
          const newEnc = encodeURIComponent(nextFileName);
          for (const prefix of ['/api/images/', '/api/renders/', '/api/audio/', '/api/files/']) {
            oldStrings.push([`${prefix}${oldEnc}`, `${prefix}${newEnc}`]);
          }
        }

        const rewriteHtmlRefs = (code: string): string => {
          let updated = code;
          for (const [fromStr, toStr] of oldStrings) {
            if (fromStr && updated.includes(fromStr)) {
              updated = updated.split(fromStr).join(toStr);
            }
          }
          return updated;
        };

        setCards((prev) =>
          prev.map((c) => {
            if (c.id === cardId) {
              return {
                ...c,
                customName: trimmed,
                title: nextFileName,
                fileName: nextFileName,
                fileExt: data.fileExt || c.fileExt,
                diskPath: nextDiskPath,
                workspaceRelPath: data.workspaceRelPath ?? c.workspaceRelPath,
                audioUrl:
                  c.cardType === 'audio' && c.audioUrl && !c.audioUrl.startsWith('data:')
                    ? nextUrl
                    : c.audioUrl,
                mediaUrl:
                  c.cardType === 'video' && c.videoSourceType === 'media-video'
                    ? nextMediaUrl
                    : c.mediaUrl && !c.mediaUrl.startsWith('data:')
                      ? nextMediaUrl
                      : c.mediaUrl,
                previewImageUrl:
                  c.previewImageUrl && !c.previewImageUrl.startsWith('data:')
                    ? nextMediaUrl
                    : c.previewImageUrl,
              };
            }
            let nextCard = c;
            if (prevDiskPath && c.attachedAudioPath === prevDiskPath) {
              nextCard = { ...nextCard, attachedAudioPath: nextDiskPath };
            }
            if (c.code) {
              const rewritten = rewriteHtmlRefs(c.code);
              if (rewritten !== c.code) {
                nextCard = { ...nextCard, code: rewritten };
              }
            }
            return nextCard;
          })
        );

        setConnections((conns) =>
          conns.map((conn) => {
            if (conn.fromCardId !== cardId && conn.toCardId !== cardId) return conn;
            const currentLabel = (conn.label || '').trim();
            if (conn.pinType === 'audio') {
              if (
                !currentLabel ||
                currentLabel === 'Аудио' ||
                currentLabel === 'Звук' ||
                currentLabel === autoLabel ||
                (prevCustom && currentLabel === prevCustom) ||
                (prevFileName && currentLabel === prevFileName)
              ) {
                return { ...conn, label: trimmed };
              }
            } else if (
              currentLabel &&
              ((prevCustom && currentLabel === prevCustom) ||
                (prevFileName && currentLabel === prevFileName))
            ) {
              return { ...conn, label: nextFileName };
            }
            return conn;
          })
        );

        showToast(tRef.current.toasts.fileRenamed(nextFileName));
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Error';
        showToast(tRef.current.toasts.fileRenameError(msg));
      }
    },
    [cards, showToast, workspaceFolderPath]
  );

  const handleUpdateCardCode = useCallback((cardId: string, newCode: string) => {
    setCards((prev) =>
      prev.map((c) =>
        c.id === cardId ? { ...c, code: newCode, errorMessage: undefined, status: 'ready' } : c
      )
    );
  }, []);

  const activeChat = useMemo(
    () => chatSessions.find((s) => s.id === activeChatId) ?? chatSessions[0],
    [activeChatId, chatSessions]
  );

  const handleCreateNewChat = useCallback(() => {
    const newChat = createEmptyChatSession(tRef.current.chat.newChat);
    setChatSessions((prev) => [newChat, ...prev]);
    setActiveChatId(newChat.id);
    showToast(tRef.current.toasts.newChatCreated);
  }, [showToast]);

  const handleRenameChat = useCallback((chatId: string, newTitle: string) => {
    setChatSessions((prev) =>
      prev.map((s) => (s.id === chatId ? { ...s, title: newTitle, isCustomTitle: true } : s))
    );
  }, []);

  const handleConfirmDeleteChat = useCallback(
    (chatId: string) => {
      setChatSessions((prev) => {
        const remaining = prev.filter((s) => s.id !== chatId);
        if (remaining.length === 0) {
          const fresh = createEmptyChatSession(tRef.current.chat.newChat);
          setActiveChatId(fresh.id);
          return [fresh];
        }
        if (activeChatId === chatId) {
          setActiveChatId(remaining[0].id);
        }
        return remaining;
      });
      setChatPendingDelete(null);
      showToast(tRef.current.toasts.chatDeleted);
    },
    [activeChatId, showToast]
  );

  const selectedForEditCard = useMemo(
    () => (selectedForEditId ? cards.find((c) => c.id === selectedForEditId) ?? null : null),
    [cards, selectedForEditId]
  );

  const selectedCardAssetsSummary = useMemo(() => {
    if (!selectedForEditCard || selectedForEditCard.cardType !== 'video') return undefined;
    const resolved = getInheritedAssets(selectedForEditCard.id, cards, connections);
    const parts: string[] = [];
    if (resolved.images.length > 0) {
      parts.push(
        activeLang === 'ru'
          ? `${resolved.images.length} ${pluralRu(resolved.images.length, 'картинка', 'картинки', 'картинок')}`
          : `${resolved.images.length} ${resolved.images.length === 1 ? 'image' : 'images'}`
      );
    }
    if (resolved.files.length > 0) {
      parts.push(
        activeLang === 'ru'
          ? `${resolved.files.length} ${pluralRu(resolved.files.length, 'файл', 'файла', 'файлов')}`
          : `${resolved.files.length} ${resolved.files.length === 1 ? 'file' : 'files'}`
      );
    }
    if (resolved.audios.length > 0) {
      parts.push(`${resolved.audios.length} ${t.cards.audioCountSuffix}`);
    }
    if (parts.length === 0) return undefined;
    const inhSuffix = resolved.hasInherited
      ? activeLang === 'ru'
        ? ' (вкл. наследуемые)'
        : ' (incl. inherited)'
      : '';
    return `${parts.join(' · ')}${inhSuffix}`;
  }, [activeLang, cards, connections, selectedForEditCard, t.cards.audioCountSuffix]);

  const attachedAudioCards = useMemo(
    () =>
      attachedAudioIds
        .map((id) => cards.find((c) => c.id === id && c.cardType === 'audio'))
        .filter((c): c is CanvasCard => Boolean(c)),
    [attachedAudioIds, cards]
  );

  const fullscreenCard = useMemo(
    () => (fullscreenCardId ? cards.find((c) => c.id === fullscreenCardId) ?? null : null),
    [cards, fullscreenCardId]
  );

  /** ALL orange-pin audio tracks (direct + inherited) bound to the card open in the fullscreen player. */
  const fullscreenLinkedAudio = useMemo(
    () => resolveLinkedAudioCard(fullscreenCard, cards, connections).card,
    [cards, connections, fullscreenCard]
  );

  const fullscreenLinkedAudioTracks = useMemo(() => {
    if (!fullscreenCard || fullscreenCard.cardType !== 'video') return [];
    const inherited = getInheritedAssets(fullscreenCard.id, cards, connections);
    const allAudios = inherited.audios.filter((a) => Boolean(a.audioUrl));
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
    return allAudios.map((a) => {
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
  }, [cards, connections, fullscreenCard]);

  const mixerCard = useMemo(
    () => (mixerPendingCardId ? cards.find((c) => c.id === mixerPendingCardId) ?? null : null),
    [cards, mixerPendingCardId]
  );

  const mixerInheritedAssets = useMemo(
    () =>
      mixerCard && mixerCard.cardType === 'video'
        ? getInheritedAssets(mixerCard.id, cards, connections)
        : null,
    [cards, connections, mixerCard]
  );

  const mixerLinkedAudios = useMemo(() => {
    if (!mixerCard) return [];
    if (mixerCard.cardType === 'sequence') {
      return getSequenceInputs(mixerCard.id, cards, connections).globalAudios.filter((a) =>
        Boolean(a.audioUrl || a.diskPath || a.workspaceRelPath)
      );
    }
    return (mixerInheritedAssets?.audios ?? []).filter((a) =>
      Boolean(a.audioUrl || a.diskPath || a.workspaceRelPath)
    );
  }, [cards, connections, mixerCard, mixerInheritedAssets]);

  const mixerHasEmbeddedSfx = useMemo(
    () =>
      Boolean(
        mixerCard &&
          mixerCard.cardType === 'video' &&
          hasSceneEmbeddedWebAudio(mixerCard.code ?? mixerCard.fileContent)
      ),
    [mixerCard]
  );

  const activeRulesCount = workspaceRules.filter((r) => r.enabled).length;

  if (!isStateLoaded) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center bg-[#08080A] text-[#F4F4F5] select-none">
        <div className="flex flex-col items-center gap-4">
          <div className="h-5 w-5 animate-spin rounded-full border border-white/[0.15] border-t-white/75" />
          <div className="text-center">
            <div className="text-[12px] font-semibold tracking-[0.22em] text-zinc-200">
              CRODS STUDIO
            </div>
            <div className="mt-1 text-[11px] text-zinc-500">
              {t.common.loadingStudio}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <I18nProvider lang={activeLang}>
      <div
        ref={containerRef}
        className="relative h-screen w-screen overflow-hidden bg-[#08080A] text-[#F4F4F5]"
      >
        {/* Infinite Node Canvas (permanently 100% full-screen so coordinates never shift) */}
        <main className="absolute inset-0 z-0">
          <button
            type="button"
            onClick={handleExpandChat}
            aria-hidden={!isChatCollapsed}
            tabIndex={isChatCollapsed ? 0 : -1}
            title={t.canvas.expandChatTooltip}
            aria-label={t.canvas.expandChatTooltip}
            className={`crods-glass absolute top-3.5 left-3.5 z-30 inline-flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-[#121215]/75 text-zinc-300 shadow-2xl backdrop-blur-md transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-white/20 hover:bg-[#18181F]/90 hover:text-white ${
              isChatCollapsed
                ? 'opacity-100 scale-100 translate-x-0 pointer-events-auto delay-75'
                : 'opacity-0 scale-90 -translate-x-3 pointer-events-none'
            }`}
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>

          {/* Multi-Canvas Tabs Bar + Top-Right Controls */}
          <div
            style={{
              left: `${chatOverlayWidthPx + (isChatCollapsed ? 54 : 12)}px`,
              right: `${libraryOverlayWidthPx + 14}px`,
            }}
            className="pointer-events-none absolute top-3.5 z-30 flex items-center justify-between gap-2 transition-[left,right] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          >
            <div className="min-w-0 flex-1 flex items-center">
              <div
                onWheel={(e) => {
                  if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                    e.currentTarget.scrollLeft += e.deltaY;
                  }
                }}
                className="crods-glass pointer-events-auto inline-flex max-w-full items-center gap-1 overflow-x-auto no-scrollbar rounded-xl border border-white/10 bg-[#121215]/75 p-1 shadow-2xl backdrop-blur-md"
              >
                {canvases.map((tab) => {
                  const isActive = tab.id === activeCanvasId;
                  const isEditing = editingCanvasTabId === tab.id;
                  return (
                    <div
                      key={tab.id}
                      onClick={() => {
                        if (!isEditing) handleSwitchCanvas(tab.id);
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        handleStartRenameCanvas(tab);
                      }}
                      title={
                        activeLang === 'ru'
                          ? 'Двойной клик для переименования'
                          : 'Double-click to rename'
                      }
                      className={`group flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-medium transition-colors ${
                        isActive
                          ? 'bg-white/[0.12] text-white shadow-sm'
                          : 'text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200'
                      }`}
                    >
                      {isEditing ? (
                        <input
                          autoFocus
                          value={editingCanvasName}
                          onChange={(e) => setEditingCanvasName(e.target.value)}
                          onClick={(e) => e.stopPropagation()}
                          onBlur={handleCommitRenameCanvas}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleCommitRenameCanvas();
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              setEditingCanvasTabId(null);
                              setEditingCanvasName('');
                            }
                          }}
                          className="w-24 rounded bg-[#18181F] px-1 py-0.5 text-[11px] text-white outline-none ring-1 ring-white/25"
                        />
                      ) : (
                        <span className="max-w-[120px] truncate whitespace-nowrap">{tab.name}</span>
                      )}
                      {!isEditing && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleStartRenameCanvas(tab);
                          }}
                          title={activeLang === 'ru' ? 'Переименовать холст' : 'Rename canvas'}
                          aria-label={activeLang === 'ru' ? 'Переименовать холст' : 'Rename canvas'}
                          className="hidden h-4 w-4 items-center justify-center rounded text-zinc-400 transition-colors hover:bg-white/10 hover:text-white group-hover:inline-flex"
                        >
                          <Pencil className="h-2.5 w-2.5" />
                        </button>
                      )}
                      {!isEditing && canvases.length > 1 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setCanvasPendingDeleteId(tab.id);
                          }}
                          title={activeLang === 'ru' ? 'Закрыть холст' : 'Delete canvas'}
                          aria-label={activeLang === 'ru' ? 'Закрыть холст' : 'Delete canvas'}
                          className="inline-flex h-4 w-4 items-center justify-center rounded text-zinc-500 transition-colors hover:bg-rose-500/20 hover:text-rose-300"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  );
                })}
                <button
                  type="button"
                  onClick={handleCreateCanvas}
                  title={activeLang === 'ru' ? 'Новый холст' : 'New canvas'}
                  aria-label={activeLang === 'ru' ? 'Новый холст' : 'New canvas'}
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div
              className={`flex shrink-0 items-center gap-1.5 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                !isLibraryOpen
                  ? 'opacity-100 scale-100 translate-x-0 pointer-events-auto delay-75'
                  : 'opacity-0 scale-90 translate-x-3 pointer-events-none'
              }`}
            >
              <button
                type="button"
                onClick={() => setQuickStartOpen(true)}
                aria-hidden={isLibraryOpen}
                tabIndex={isLibraryOpen ? -1 : 0}
                title={activeLang === 'ru' ? 'Быстрый старт и диагностика' : 'Quick Start & Diagnostics'}
                aria-label={activeLang === 'ru' ? 'Быстрый старт и диагностика' : 'Quick Start & Diagnostics'}
                className="crods-glass inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#121215]/75 text-zinc-300 shadow-2xl backdrop-blur-md transition-colors hover:border-white/20 hover:bg-[#18181F]/90 hover:text-white"
              >
                <HelpCircle className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={handleOpenLibrary}
                aria-hidden={isLibraryOpen}
                tabIndex={isLibraryOpen ? -1 : 0}
                title={t.canvas.libraryOpenTooltip}
                aria-label={t.canvas.libraryOpenTooltip}
                className="crods-glass inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-[#121215]/75 px-2.5 text-xs font-medium text-zinc-200 shadow-2xl backdrop-blur-md transition-colors hover:border-white/20 hover:bg-[#18181F]/90 hover:text-white"
              >
                <Layers className="h-3.5 w-3.5 shrink-0 text-zinc-300" />
                <span className="whitespace-nowrap">{t.canvas.libraryButton}</span>
              </button>
            </div>
          </div>

        <InfiniteCanvas
          key={activeCanvasId || 'canvas-init'}
          cards={cards}
          connections={connections}
          textStickers={textStickers}
          groupFrames={groupFrames}
          camera={camera}
          leftSafeInsetPx={chatOverlayWidthPx}
          rightSafeInsetPx={libraryOverlayWidthPx}
          activeCanvasId={activeCanvasId}
          selectedForEditId={selectedForEditId}
          fullscreenCardId={fullscreenCardId}
          attachedAudioIds={attachedAudioIds}
          onCameraChange={setCamera}
          onInteractionChange={handleCanvasInteractionChange}
          onCopySelection={handleCopySelection}
          onPasteClipboard={handlePasteClipboard}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onMoveCard={handleMoveCard}
          onMoveBatch={handleMoveBatch}
          onOpenFullscreen={(cardId) => setFullscreenCardId(cardId)}
          onSelectForEdit={handleToggleSelectForEdit}
          onRequestDeleteCard={setCardPendingDelete}
          onRequestBulkDelete={(pickedCards, pickedStickers) =>
            setBulkPendingDelete({ cards: pickedCards, stickers: pickedStickers })
          }
          onRuntimeError={handleCardRuntimeError}
          onDismissError={handleDismissCardError}
          onRenameCard={(cardId, customName) => void handleRenameCard(cardId, customName)}
          onChangeFormat={handleChangeCardFormat}
          onUpdateFilterConfig={handleUpdateFilterConfig}
          onUpdatePromptConfig={handleUpdatePromptConfig}
          onRunPromptGeneration={(card) => void handleRunPromptGeneration(card)}
          onCancelPromptGeneration={handleCancelPromptGeneration}
          promptProgressById={promptProgressById}
          onUpdateFileContent={handleUpdateFileContent}
          onGroupSelectedCards={handleGroupSelectedCards}
          onUpdateSequenceConfig={handleUpdateSequenceConfig}
          onUpdateStyleConfig={handleUpdateStyleConfig}
          onUpdateSplitterConfig={handleUpdateSplitterConfig}
          onUpdateDuckingConfig={handleUpdateDuckingConfig}
          onUpdateGeneratorConfig={handleUpdateGeneratorConfig}
          onUpdateSubtitlesConfig={handleUpdateSubtitlesConfig}
          onUpdateTrimConfig={handleUpdateTrimConfig}
          onUpdateImagePrepConfig={handleUpdateImagePrepConfig}
          onUpdatePremiereXmlConfig={handleUpdatePremiereXmlConfig}
          onGeneratePremiereXml={(card) => void handleGeneratePremiereXml(card)}
          onRenderSequence={(card) => void handleRenderSequence(card)}
          splittingAudioCardIds={splittingAudioCardIds}
          transcribingCardIds={transcribingCardIds}
          onSplitScriptWithAudio={(card, chunks) => void handleSplitScriptWithAudio(card, chunks)}
          onTranscribeSplitter={(card, autoSplitAfter) => void handleTranscribeSplitter(card, autoSplitAfter)}
          onRenderVideo={(card) => void handleRenderVideo(card)}
          onCancelRender={handleCancelRender}
          onOpenFolderCard={(card) => void handleOpenFolder(card)}
          onAddConnection={handleAddConnection}
          onUpdateConnection={(id, patch) =>
            setConnections((prev) =>
              prev.map((c) => (c.id === id ? { ...c, ...patch } : c))
            )
          }
          onDeleteConnection={(id) => handleDeleteConnections([id])}
          onDeleteConnections={handleDeleteConnections}
          onRequestBulkBreakConnections={(connIds) => setBulkConnPendingDelete(connIds)}
          onAddTextSticker={handleAddTextSticker}
          onUpdateTextSticker={handleUpdateTextSticker}
          onDeleteTextSticker={handleDeleteTextSticker}
          onAddGroupFrame={handleAddGroupFrame}
          onDropNodePreset={(preset, wx, wy) => handleInsertNodePreset(preset, wx, wy)}
          onUpdateGroupFrame={handleUpdateGroupFrame}
          onMoveGroupFrame={handleMoveGroupFrame}
          onDeleteGroupFrame={handleDeleteGroupFrame}
          onDropFilesOnCanvas={(files, wx, wy) => void handleDropFilesOnCanvas(files, wx, wy)}
        />

        {toastMsg && (
          <div
            style={{
              left: `calc(${chatOverlayWidthPx}px + (100% - ${chatOverlayWidthPx + libraryOverlayWidthPx}px) / 2)`,
            }}
            className="crods-glass pointer-events-none absolute top-4 z-40 -translate-x-1/2 rounded-xl border border-white/10 bg-[#121215]/75 px-4 py-2 text-xs font-medium text-zinc-100 shadow-2xl backdrop-blur-md transition-[left] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          >
            {toastMsg}
          </div>
        )}
      </main>

      {/* Right Panel Overlay: Node Library Drawer (positioned above canvas without shifting canvas) */}
      <NodeLibraryDrawer
        isOpen={isLibraryOpen}
        widthPx={libraryPanelWidthPx}
        selectedFormat={selectedFormat}
        cameraZoom={camera.zoom}
        favoritePresets={favoriteNodePresets}
        onToggleFavoritePreset={handleToggleFavoritePreset}
        onClose={() => setIsLibraryOpen(false)}
        onInsertPreset={(preset) => handleInsertNodePreset(preset)}
        onDropPresetAtClient={handleDropPresetAtClient}
      />

      {/* Left Panel Overlay (positioned above canvas without affecting canvas layout) */}
      <div
        aria-hidden={isChatCollapsed}
        className={`absolute left-0 top-0 bottom-0 z-30 border-r border-white/[0.08] shadow-[16px_0_48px_rgba(0,0,0,0.65)] will-change-transform ${
          isChatCollapsed ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
        style={{
          width:
            windowWidth >= 1200
              ? `${splitPercent}%`
              : windowWidth < 640
                ? 'min(92vw, 360px)'
                : 'clamp(270px, 24vw, 360px)',
          transform: isChatCollapsed ? 'translate3d(-100%, 0, 0)' : 'translate3d(0, 0, 0)',
          transition: isResizingSplit
            ? undefined
            : 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1), opacity 240ms ease',
        }}
      >
        <div className="h-full w-full overflow-hidden">
          <ChatPanel
            models={settings.models}
            selectedModelId={selectedModelId}
            onModelChange={setSelectedModelId}
            selectedFormat={selectedFormat}
            onFormatChange={setSelectedFormat}
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenWorkspace={() => setWorkspaceOpen(true)}
            workspaceFolderName={workspaceFolderName}
            activeRulesCount={activeRulesCount}
            lastCostRub={activeChat?.lastCostRub ?? 0}
            sessionCostRub={activeChat?.sessionCostRub ?? 0}
            onResetSessionCost={() => {
              setChatSessions((prev) =>
                prev.map((s) =>
                  s.id === activeChatId ? { ...s, lastCostRub: 0, sessionCostRub: 0 } : s
                )
              );
            }}
            chatSessions={chatSessions}
            activeChatId={activeChat?.id ?? activeChatId}
            onSelectChat={setActiveChatId}
            onCreateNewChat={handleCreateNewChat}
            onRenameChat={handleRenameChat}
            onRequestDeleteChat={setChatPendingDelete}
            messages={activeChat?.messages ?? []}
            isGenerating={isGenerating}
            onSendPrompt={(prompt, atts) => void runGeneration(prompt, atts)}
            onStopGeneration={handleStopGeneration}
            selectedForEditCard={selectedForEditCard}
            selectedCardAssetsSummary={selectedCardAssetsSummary}
            onClearSelectedForEdit={() => setSelectedForEditId(null)}
            attachedAudioCards={attachedAudioCards}
            onDetachAudioCard={(id) => setAttachedAudioIds((prev) => prev.filter((x) => x !== id))}
            onFocusCard={handleFocusCard}
            onSaveReferenceFile={handleSaveReferenceFile}
            composerMode={composerMode}
            onComposerModeChange={setComposerMode}
            ttsVoiceSettings={ttsVoiceSettings}
            onTtsVoiceSettingsChange={setTtsVoiceSettings}
            ttsRatePer1kCharsRub={settings.tts?.ratePer1kCharsRub ?? DEFAULT_TTS_SETTINGS.ratePer1kCharsRub}
            onSendTts={(text, voiceCfg) => void runTtsGeneration(text, voiceCfg)}
            onCollapseChat={() => setIsChatCollapsed(true)}
          />
        </div>

        {/* Draggable Split Divider */}
        {!isChatCollapsed && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label={t.toasts.resizePanelsAria}
            onPointerDown={() => setIsResizingSplit(true)}
            className="group absolute top-0 bottom-0 -right-1.5 z-40 hidden min-[1200px]:flex w-3 cursor-col-resize items-center justify-center select-none"
          >
            <div
              className={`h-full w-px transition-colors duration-150 ${
                isResizingSplit ? 'bg-white/[0.34]' : 'bg-white/[0.07] group-hover:bg-white/[0.28]'
              }`}
            />
            <div
              className={`pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-7 w-[3px] rounded-full transition-colors duration-150 ${
                isResizingSplit ? 'bg-white/50' : 'bg-transparent group-hover:bg-white/35'
              }`}
            />
          </div>
        )}
      </div>

      {/* First-Run Welcome Modal (when no API key is set in Settings or .env) */}
      <WelcomeModal
        isOpen={
          isStateLoaded &&
          serverConfigChecked &&
          !welcomeDismissed &&
          !settingsOpen &&
          !serverConfig?.hasServerApiKey &&
          !settings.apiKey.trim() &&
          !(settings.providers ?? []).some((p) => Boolean(p.apiKey.trim()))
        }
        onOpenSettings={() => {
          setWelcomeDismissed(true);
          try {
            localStorage.setItem(WELCOME_DISMISSED_KEY, '1');
          } catch {}
          setSettingsOpen(true);
        }}
        onDismiss={() => {
          allowServerSaveRef.current = allowServerSaveRef.current || true;
          setWelcomeDismissed(true);
          try {
            localStorage.setItem(WELCOME_DISMISSED_KEY, '1');
          } catch {}
        }}
      />

      {/* Settings Modal */}
      <SettingsModal
        isOpen={settingsOpen}
        settings={settings}
        onClose={() => setSettingsOpen(false)}
        onSave={(nextSettings) => {
          allowServerSaveRef.current = allowServerSaveRef.current || true;
          setSettings(ensureProvidersInSettings(nextSettings));
        }}
      />

      {/* Workspace Folder & Rules Modal */}
      <WorkspaceModal
        isOpen={workspaceOpen}
        folderName={workspaceFolderName}
        folderPath={workspaceFolderPath}
        rules={workspaceRules}
        onClose={() => setWorkspaceOpen(false)}
        onDirectorySelected={({ folderName, folderPath, rules, dirHandle }) => {
          dirHandleRef.current = dirHandle ?? null;
          setWorkspaceFolderName(folderName);
          setWorkspaceFolderPath(folderPath);
          setWorkspaceRules(rules);
        }}
        onToggleRule={(ruleId) =>
          setWorkspaceRules((prev) =>
            prev.map((r) => (r.id === ruleId ? { ...r, enabled: !r.enabled } : r))
          )
        }
        onBulkSetRules={(ruleIds, enabled) => {
          const idSet = new Set(ruleIds);
          setWorkspaceRules((prev) =>
            prev.map((r) => (idSet.has(r.id) ? { ...r, enabled } : r))
          );
        }}
        onClearWorkspace={() => {
          dirHandleRef.current = null;
          setWorkspaceFolderName('');
          setWorkspaceFolderPath('');
          setWorkspaceRules([]);
        }}
      />

      {/* Delete Card / Bulk Selection / Bulk Wire Break Confirmation Modal */}
      <ConfirmDeleteModal
        card={cardPendingDelete}
        bulkCards={bulkPendingDelete?.cards}
        bulkStickers={bulkPendingDelete?.stickers}
        bulkConnIds={bulkConnPendingDelete}
        onCancel={() => {
          setCardPendingDelete(null);
          setBulkPendingDelete(null);
          setBulkConnPendingDelete([]);
        }}
        onConfirm={handleConfirmDeleteCard}
        onConfirmBulk={handleConfirmBulkDelete}
        onConfirmBreakConnections={handleConfirmBreakConnections}
      />

      {/* Delete Chat Session Confirmation Modal */}
      <ConfirmDeleteChatModal
        session={chatPendingDelete}
        onCancel={() => setChatPendingDelete(null)}
        onConfirm={handleConfirmDeleteChat}
      />

      {/* Pre-Render Audio Mixer Modal */}
      <PreRenderAudioMixerModal
        isOpen={Boolean(mixerCard)}
        card={mixerCard}
        linkedAudioCards={mixerLinkedAudios}
        inheritedAudioPlacements={mixerInheritedAssets?.audioTrackPlacements}
        inheritedSfxVolume={mixerInheritedAssets?.sfxVolume}
        hasConfiguredMixer={mixerInheritedAssets?.hasConfiguredMixer}
        hasEmbeddedSfx={mixerHasEmbeddedSfx}
        onCancel={() => setMixerPendingCardId(null)}
        onConfirmRender={({ card: targetCard, audioTracks, sfxVolume }) => {
          setMixerPendingCardId(null);
          if (targetCard.cardType === 'sequence') {
            void executeRenderSequence(targetCard, audioTracks);
          } else {
            void executeRenderVideo(targetCard, audioTracks, sfxVolume);
          }
        }}
      />

      {/* Fullscreen Player Modal */}
      <FullscreenSceneModal
        card={fullscreenCard}
        isSelectedForEdit={Boolean(fullscreenCard && fullscreenCard.id === selectedForEditId)}
        onClose={() => setFullscreenCardId(null)}
        onSelectForEdit={handleToggleSelectForEdit}
        onAutoFixCard={(card, errorMsg) => {
          void runGeneration(
            t.toasts.autoFixPrompt,
            [],
            { fixCard: card, errorMsg }
          );
        }}
        onUpdateCode={handleUpdateCardCode}
        onRenderVideo={(card) => handleRenderVideo(card)}
        onCancelRender={handleCancelRender}
        onOpenFolder={(card) => void handleOpenFolder(card)}
        onDismissError={handleDismissCardError}
        isFixing={isFixing}
        linkedAudioUrl={fullscreenLinkedAudio?.audioUrl}
        linkedAudioDurationSec={fullscreenLinkedAudio?.durationSec}
        linkedAudioTracks={fullscreenLinkedAudioTracks}
      />

      {/* Quick Start & System Diagnostics Modal */}
      <QuickStartModal
        isOpen={quickStartOpen}
        onClose={() => setQuickStartOpen(false)}
        onLoadExampleGraph={(preset) => handleLoadExampleGraph(preset)}
      />

      {/* Delete Canvas Tab Confirmation Modal */}
      <AnimatedModal
        isOpen={Boolean(canvasPendingDeleteId)}
        onClose={() => setCanvasPendingDeleteId(null)}
      >
        {canvasPendingDeleteId && (() => {
          const targetTab = canvases.find((tab) => tab.id === canvasPendingDeleteId);
          return (
            <div className="mx-auto w-full max-w-[92vw] sm:max-w-md max-h-[88vh] overflow-y-auto rounded-[14px] border border-white/[0.08] bg-[#0D0F14]/98 text-[#F4F4F5] shadow-[0_32px_80px_rgba(0,0,0,0.82)] backdrop-blur-xl">
              <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-3.5">
                <div className="flex items-center gap-2 text-[13px] font-medium text-zinc-100">
                  <Trash2 className="h-4 w-4 text-zinc-400" />
                  <span>{activeLang === 'ru' ? 'Удалить холст?' : 'Delete canvas?'}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setCanvasPendingDeleteId(null)}
                  aria-label={t.common.close}
                  className="rounded-md p-1 text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="px-5 py-4 space-y-2">
                <p className="text-[13px] font-medium text-zinc-100 truncate">
                  «{targetTab?.name ?? ''}»
                </p>
                <p className="text-xs leading-relaxed text-zinc-400">
                  {activeLang === 'ru'
                    ? 'Все ноды, провода и заметки на этом холсте будут удалены без возможности восстановления.'
                    : 'All nodes, wires, and notes on this canvas will be permanently removed.'}
                </p>
              </div>
              <div className="flex items-center justify-end gap-2 border-t border-white/[0.07] bg-[#0A0C10] px-5 py-3">
                <button
                  type="button"
                  onClick={() => setCanvasPendingDeleteId(null)}
                  className="rounded-lg border border-white/[0.09] bg-white/[0.03] px-3.5 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.08] hover:text-zinc-100"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="button"
                  onClick={() => handleConfirmDeleteCanvas(canvasPendingDeleteId)}
                  className="rounded-lg bg-rose-500/90 px-4 py-1.5 text-xs font-medium text-white transition-colors hover:bg-rose-500"
                >
                  {activeLang === 'ru' ? 'Удалить' : 'Delete'}
                </button>
              </div>
            </div>
          );
        })()}
      </AnimatedModal>
      </div>
    </I18nProvider>
  );
}
