import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUp,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  FileText,
  Film,
  FolderOpen,
  Loader2,
  Mic,
  PanelLeftClose,
  Paperclip,
  Pencil,
  Plus,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  Square,
  Upload,
  X,
} from 'lucide-react';
import {
  FORMAT_OPTIONS,
  TTS_MODEL_PRESETS,
  calculateTtsCostRub,
  formatCompactModelTariff,
  formatDurationSec,
  formatRub,
  getModelSelectionKey,
  voicesForModel,
} from '../data/presets';
import { useI18n } from '../i18n';
import { ChatSessionDropdown } from './ChatSessionDropdown';
import { CustomDropdown } from './CustomDropdown';
import type {
  AttachmentItem,
  CanvasCard,
  ChatMessage,
  ChatSession,
  ComposerMode,
  SceneFormat,
  StudioModel,
  TtsVoiceSettings,
} from '../types/studio';

const AGENT_STEP_IDS = ['analyze', 'design', 'build'] as const;

function resolveActiveStepIndex(msg: ChatMessage): number {
  if (msg.status === 'updated') return AGENT_STEP_IDS.length;
  const pct = msg.telemetry?.progressPercent ?? 0;
  const stage = (msg.telemetry?.stage || '').toLowerCase();

  if (
    pct >= 62 ||
    /код|сборк|проверк|рендер|финал|готов|сохранен/.test(stage) ||
    (msg.thinking?.length ?? 0) > 650
  ) {
    return 2;
  }
  if (
    pct >= 28 ||
    /композ|тайм|сцена|генерац|проектир|модел/.test(stage) ||
    (msg.thinking?.length ?? 0) > 120
  ) {
    return 1;
  }
  return 0;
}

interface AssistantMessageCardProps {
  msg: ChatMessage;
  onFocusCard: (cardId: string) => void;
}

/**
 * Reads a video/audio file's duration without uploading or base64-encoding it.
 * Returns undefined when the browser cannot decode the container.
 */
function readMediaDurationSec(file: File): Promise<number | undefined> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const el = document.createElement(file.type.startsWith('audio/') ? 'audio' : 'video');
    let settled = false;
    const finish = (value: number | undefined) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      el.removeAttribute('src');
      resolve(value);
    };
    const timer = window.setTimeout(() => finish(undefined), 8000);

    el.preload = 'metadata';
    el.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const d = el.duration;
      finish(Number.isFinite(d) && d > 0 ? Math.round(d * 100) / 100 : undefined);
    };
    el.onerror = () => {
      window.clearTimeout(timer);
      finish(undefined);
    };
    el.src = url;
  });
}

const AssistantMessageCard: React.FC<AssistantMessageCardProps> = ({ msg, onFocusCard }) => {
  const { t } = useI18n();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [rawThinkingOpen, setRawThinkingOpen] = useState(false);
  const [tickSec, setTickSec] = useState(0);
  const startedAtRef = useRef<number>(Date.now());

  const agentSteps = useMemo(
    () => [
      {
        id: 'analyze',
        activeLabel: t.chat.steps.analyzeActive,
        doneLabel: t.chat.steps.analyzeDone,
      },
      {
        id: 'design',
        activeLabel: t.chat.steps.designActive,
        doneLabel: t.chat.steps.designDone,
      },
      {
        id: 'build',
        activeLabel: t.chat.steps.buildActive,
        doneLabel: t.chat.steps.buildDone,
      },
    ],
    [t]
  );

  useEffect(() => {
    if (msg.status !== 'generating') return;
    startedAtRef.current = Date.now();
    const id = window.setInterval(() => {
      setTickSec(Math.floor((Date.now() - startedAtRef.current) / 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, [msg.status]);

  // Smoothly advance the visual step while streaming if upstream sends few stage events.
  const baseStep = resolveActiveStepIndex(msg);
  const activeStep =
    msg.status === 'generating'
      ? Math.max(baseStep, tickSec >= 10 ? 2 : tickSec >= 3 ? 1 : 0)
      : baseStep;

  const hasRawThinking = Boolean(msg.thinking?.trim());
  const elapsedSecStr =
    typeof msg.telemetry?.elapsedSec === 'number' && msg.telemetry.elapsedSec > 0
      ? msg.telemetry.elapsedSec.toFixed(1)
      : null;
  const costLabel =
    typeof msg.costRub === 'number' && msg.status === 'updated' && msg.costRub > 0
      ? formatRub(msg.costRub)
      : null;

  const summaryParts = [
    elapsedSecStr ? t.chat.doneIn(elapsedSecStr) : t.chat.done,
    ...(costLabel ? [costLabel] : []),
  ];

  return (
    <div className="flex flex-col items-start gap-2 pr-2">
      {/* Structured Agent Status Tracker */}
      {msg.status === 'generating' && (
        <div className="w-full space-y-1.5 py-0.5">
          {agentSteps.map((step, idx) => {
            if (idx > activeStep) return null;
            const isActive = idx === activeStep;
            return (
              <div
                key={step.id}
                className="chat-step-enter flex items-center gap-2 text-[12px] leading-snug"
              >
                {isActive ? (
                  <Loader2 className="h-3 w-3 shrink-0 animate-spin text-zinc-400" />
                ) : (
                  <Check className="h-3 w-3 shrink-0 text-zinc-600" />
                )}
                <span className={isActive ? 'chat-shimmer-text font-medium' : 'text-zinc-500'}>
                  {isActive ? step.activeLabel : step.doneLabel}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {msg.status === 'updated' && (
        <div className="w-full">
          <button
            type="button"
            onClick={() => setDetailsOpen((prev) => !prev)}
            className="group inline-flex items-center gap-1.5 text-[11px] text-zinc-500 transition-colors hover:text-zinc-300"
          >
            <ChevronRight
              className={`h-3 w-3 shrink-0 text-zinc-600 transition-transform duration-150 group-hover:text-zinc-400 ${
                detailsOpen ? 'rotate-90' : ''
              }`}
            />
            <span className="tabular-nums">{summaryParts.join(' · ')}</span>
          </button>

          {detailsOpen && (
            <div className="chat-step-enter mt-2 mb-1 space-y-1.5 pl-4">
              {agentSteps.map((step) => (
                <div
                  key={step.id}
                  className="flex items-center gap-2 text-[11px] text-zinc-500"
                >
                  <Check className="h-3 w-3 shrink-0 text-zinc-600" />
                  <span>{step.doneLabel}</span>
                </div>
              ))}

              {hasRawThinking && (
                <div className="pt-1.5">
                  <button
                    type="button"
                    onClick={() => setRawThinkingOpen((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-[10.5px] text-zinc-600 transition-colors hover:text-zinc-300"
                  >
                    <ChevronRight
                      className={`h-2.5 w-2.5 transition-transform duration-150 ${
                        rawThinkingOpen ? 'rotate-90' : ''
                      }`}
                    />
                    <span>{t.chat.rawThinking}</span>
                  </button>
                  {rawThinkingOpen && (
                    <div className="mt-1.5 max-h-40 overflow-y-auto rounded-lg bg-white/[0.03] px-2.5 py-2 font-mono text-[10px] leading-relaxed text-zinc-500 whitespace-pre-wrap select-text">
                      {msg.thinking?.trim()}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {msg.status === 'aborted' && (
        <div className="inline-flex items-center gap-1.5 text-[11.5px] text-amber-400/90">
          <Square className="h-2.5 w-2.5 shrink-0 fill-current" />
          <span>{t.chat.stopped}</span>
        </div>
      )}

      {msg.status === 'error' && (
        <div className="inline-flex items-center gap-1.5 text-[11.5px] text-rose-400">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{t.chat.errorLabel}</span>
        </div>
      )}

      {/* Clean Claude-style Assistant Body directly on panel background */}
      {msg.status === 'generating' ? null : msg.status === 'aborted' ? (
        <p className="text-[13px] leading-[1.6] text-zinc-400 select-text">{t.chat.requestStopped}</p>
      ) : msg.status === 'error' ? (
        <p className="text-[13px] leading-[1.6] text-rose-300/90 select-text">
          {msg.errorDetail || msg.text}
        </p>
      ) : (
        <p className="text-[13px] leading-[1.65] text-zinc-200 whitespace-pre-wrap select-text">{msg.text}</p>
      )}

      {/* Minimal inline link to canvas card */}
      {msg.status === 'updated' && msg.cardId && (
        <button
          type="button"
          onClick={() => onFocusCard(msg.cardId!)}
          className="group inline-flex items-center gap-1 text-[11.5px] text-zinc-500 transition-colors hover:text-zinc-100"
        >
          <span>{t.chat.toCard}</span>
          <ArrowUpRight className="h-3 w-3 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
        </button>
      )}
    </div>
  );
};

interface ChatPanelProps {
  models: StudioModel[];
  selectedModelId: string;
  onModelChange: (modelId: string) => void;
  selectedFormat: SceneFormat;
  onFormatChange: (format: SceneFormat) => void;
  onOpenSettings: () => void;
  onOpenWorkspace: () => void;
  workspaceFolderName: string;
  activeRulesCount: number;
  lastCostRub: number;
  sessionCostRub: number;
  onResetSessionCost: () => void;
  chatSessions: ChatSession[];
  activeChatId: string;
  onSelectChat: (chatId: string) => void;
  onCreateNewChat: () => void;
  onRenameChat: (chatId: string, newTitle: string) => void;
  onRequestDeleteChat: (session: ChatSession) => void;
  messages: ChatMessage[];
  isGenerating: boolean;
  onSendPrompt: (prompt: string, attachments: AttachmentItem[]) => void;
  onStopGeneration: () => void;
  selectedForEditCard: CanvasCard | null;
  selectedCardAssetsSummary?: string;
  onClearSelectedForEdit: () => void;
  attachedAudioCards?: CanvasCard[];
  onDetachAudioCard?: (cardId: string) => void;
  onFocusCard: (cardId: string) => void;
  onSaveReferenceFile: (file: File) => Promise<{ relPath: string; diskPath?: string } | undefined>;
  composerMode: ComposerMode;
  onComposerModeChange: (mode: ComposerMode) => void;
  ttsVoiceSettings: TtsVoiceSettings;
  onTtsVoiceSettingsChange: (next: TtsVoiceSettings) => void;
  ttsRatePer1kCharsRub: number;
  onSendTts: (text: string, voiceSettings: TtsVoiceSettings) => void;
  onCollapseChat?: () => void;
}

export const ChatPanel: React.FC<ChatPanelProps> = ({
  models,
  selectedModelId,
  onModelChange,
  selectedFormat,
  onFormatChange,
  onOpenSettings,
  onOpenWorkspace,
  workspaceFolderName,
  activeRulesCount,
  lastCostRub,
  sessionCostRub,
  onResetSessionCost,
  chatSessions,
  activeChatId,
  onSelectChat,
  onCreateNewChat,
  onRenameChat,
  onRequestDeleteChat,
  messages,
  isGenerating,
  onSendPrompt,
  onStopGeneration,
  selectedForEditCard,
  selectedCardAssetsSummary,
  onClearSelectedForEdit,
  attachedAudioCards = [],
  onDetachAudioCard,
  onFocusCard,
  onSaveReferenceFile,
  composerMode,
  onComposerModeChange,
  ttsVoiceSettings,
  onTtsVoiceSettingsChange,
  ttsRatePer1kCharsRub,
  onSendTts,
  onCollapseChat,
}) => {
  const { t } = useI18n();
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [voicePanelOpen, setVoicePanelOpen] = useState(false);
  const [voiceOverflowVisible, setVoiceOverflowVisible] = useState(false);

  const isVoicePanelExpanded = composerMode === 'tts' && voicePanelOpen;

  useEffect(() => {
    if (!isVoicePanelExpanded) {
      setVoiceOverflowVisible(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setVoiceOverflowVisible(true);
    }, 310);
    return () => window.clearTimeout(timer);
  }, [isVoicePanelExpanded]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const enabledModels = useMemo(() => models.filter((m) => m.enabled), [models]);

  const modelDropdownOptions = useMemo(
    () =>
      enabledModels.map((m) => ({
        value: getModelSelectionKey(m),
        label: m.label,
        group: m.provider || 'API',
        meta:
          m.kind === 'image'
            ? t.chat.imgGenMeta
            : m.kind === 'video'
              ? t.chat.vidGenMeta
              : undefined,
        rightText: formatCompactModelTariff(m) || (m.kind === 'image' ? 'IMG' : m.kind === 'video' ? 'VID' : undefined),
      })),
    [enabledModels, t.chat.imgGenMeta, t.chat.vidGenMeta]
  );

  const formatDropdownOptions = useMemo(
    () =>
      FORMAT_OPTIONS.map((f) => ({
        value: f.id,
        label: f.label,
        meta: `${f.width}×${f.height}`,
      })),
    []
  );

  const ttsVoiceOptions = useMemo(
    () =>
      voicesForModel(ttsVoiceSettings.modelId).map((v) => ({
        value: v.id,
        label: v.label,
        meta: v.meta,
      })),
    [ttsVoiceSettings.modelId]
  );

  const ttsModelOptions = useMemo(
    () =>
      TTS_MODEL_PRESETS.map((m) => ({
        value: m.id,
        label: m.label,
        meta: m.meta,
      })),
    []
  );

  const estimatedTtsCost = calculateTtsCostRub(input.trim().length, ttsRatePer1kCharsRub);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeChatId]);

  const ingestReferenceFiles = async (files: File[]) => {
    if (files.length === 0) return;

    const loaded: AttachmentItem[] = [];
    for (const file of files) {
      const lower = file.name.toLowerCase();
      const isMarkdown =
        lower.endsWith('.md') ||
        lower.endsWith('.txt') ||
        file.type === 'text/markdown' ||
        file.type === 'text/plain';
      const isVideo =
        file.type.startsWith('video/') ||
        lower.endsWith('.mp4') ||
        lower.endsWith('.mov') ||
        lower.endsWith('.webm');
      const isImage =
        file.type.startsWith('image/') ||
        lower.endsWith('.png') ||
        lower.endsWith('.jpg') ||
        lower.endsWith('.jpeg') ||
        lower.endsWith('.webp');

      if (!isMarkdown && !isImage && !isVideo) continue;

      const saved = await onSaveReferenceFile(file);

      let content = '';
      if (isMarkdown) {
        content = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result ?? ''));
          reader.onerror = () => reject(new Error(t.toasts.readFileError));
          reader.readAsText(file, 'utf-8');
        });
      } else if (isImage) {
        content = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result ?? ''));
          reader.onerror = () => reject(new Error(t.toasts.readFileError));
          reader.readAsDataURL(file);
        });
      }

      let durationSec: number | undefined;
      if (isVideo) {
        durationSec = await readMediaDurationSec(file);
      }

      loaded.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name: file.name,
        type: isImage ? 'image' : isVideo ? 'video' : 'markdown',
        mimeType:
          file.type ||
          (isMarkdown ? 'text/markdown' : isVideo ? 'video/mp4' : 'image/png'),
        content,
        sizeBytes: file.size,
        workspaceRelPath: saved?.relPath || file.name,
        diskPath: saved?.diskPath,
        durationSec,
      });
    }

    if (loaded.length > 0) {
      setAttachments((prev) => [...prev, ...loaded].slice(0, 6));
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    await ingestReferenceFiles(files);
    e.target.value = '';
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setIsDragOver(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    setIsDragOver(false);
    const files = Array.from(e.dataTransfer.files ?? []);
    await ingestReferenceFiles(files);
  };

  const removeAttachment = (id: string) => {
    setAttachments((prev) => prev.filter((item) => item.id !== id));
  };

  const submitCurrent = () => {
    const trimmed = input.trim();
    if (isGenerating) return;
    if (composerMode === 'tts') {
      if (!trimmed) return;
      onSendTts(trimmed, ttsVoiceSettings);
      setInput('');
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
      }
      return;
    }
    if (!trimmed && attachments.length === 0) return;
    const textToSend = trimmed || t.chat.defaultRefPrompt;
    onSendPrompt(textToSend, attachments);
    setInput('');
    setAttachments([]);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (composerMode === 'tts') {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        submitCurrent();
      }
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitCurrent();
    }
  };

  const updateVoiceField = <K extends keyof TtsVoiceSettings>(
    field: K,
    value: TtsVoiceSettings[K]
  ) => {
    onTtsVoiceSettingsChange({ ...ttsVoiceSettings, [field]: value });
  };

  const handleTtsModelChange = (nextModelId: string) => {
    const allowed = voicesForModel(nextModelId);
    const stillValid = allowed.some((v) => v.id === ttsVoiceSettings.voiceId);
    onTtsVoiceSettingsChange({
      ...ttsVoiceSettings,
      modelId: nextModelId,
      voiceId: stillValid ? ttsVoiceSettings.voiceId : (allowed[0]?.id ?? ''),
    });
  };

  const handleTextareaInput = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    const el = e.target;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  };

  const canSend =
    composerMode === 'tts'
      ? Boolean(input.trim())
      : Boolean(input.trim()) || attachments.length > 0;

  return (
    <aside
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={(e) => void handleDrop(e)}
      style={{ isolation: 'isolate', transform: 'translateZ(0)' }}
      className="chat-font crods-glass relative flex h-full w-full flex-col bg-[#0f0f12]/92 text-[#F4F4F5] backdrop-blur-md select-none"
    >
      {/* Airy Ultra-Minimal Header (borderless controls, hairline bottom divider) */}
      <header className="shrink-0 border-b border-white/[0.06] px-3 min-[1200px]:px-4 pt-3 pb-2 space-y-1.5">
        <div className="flex items-center justify-between gap-1 min-[1200px]:gap-2">
          <h1 className="min-w-0 truncate text-[11.5px] font-semibold tracking-[0.06em] text-zinc-200">
            CRODS STUDIO
          </h1>

          <div className="flex items-center gap-0.5 shrink-0">
            <CustomDropdown
              variant="ghost"
              ariaLabel={t.chat.formatAria}
              value={selectedFormat}
              options={formatDropdownOptions}
              onChange={(v) => onFormatChange(v as SceneFormat)}
              className="shrink-0"
              buttonClassName="h-7 px-2 text-[11px] font-mono tabular-nums"
              align="right"
              menuMinWidth={132}
            />

            <button
              type="button"
              onClick={onOpenWorkspace}
              title={
                activeRulesCount > 0
                  ? t.chat.workspaceActiveRules(activeRulesCount)
                  : workspaceFolderName
                    ? t.chat.workspaceFolderTooltip(workspaceFolderName)
                    : t.chat.workspaceTitle
              }
              aria-label={t.chat.workspaceTitle}
              className={`inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] transition-colors whitespace-nowrap ${
                workspaceFolderName || activeRulesCount > 0
                  ? 'text-zinc-200 hover:bg-white/[0.06]'
                  : 'text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200'
              }`}
            >
              <FolderOpen className="h-3.5 w-3.5 shrink-0" />
              {activeRulesCount > 0 && (
                <span className="font-mono text-[10px] tabular-nums text-zinc-400">
                  {activeRulesCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              title={t.chat.settingsTooltip}
              aria-label={t.chat.settingsTooltip}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
            >
              <Settings className="h-3.5 w-3.5" />
            </button>

            {onCollapseChat && (
              <button
                type="button"
                onClick={onCollapseChat}
                title={t.chat.collapseChatTooltip}
                aria-label={t.chat.collapseChatTooltip}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
              >
                <PanelLeftClose className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex h-7 min-w-0 max-w-[260px] items-center rounded-lg border border-white/[0.08] bg-white/[0.03] px-0.5">
            <ChatSessionDropdown
              variant="ghost"
              sessions={chatSessions}
              activeChatId={activeChatId}
              onSelectChat={onSelectChat}
              onRenameChat={onRenameChat}
              onRequestDeleteChat={onRequestDeleteChat}
              className="min-w-0 flex-1"
            />

            <span aria-hidden="true" className="mx-0.5 h-3.5 w-px shrink-0 bg-white/[0.08]" />

            <button
              type="button"
              onClick={onCreateNewChat}
              title={t.chat.newChatTooltip}
              aria-label={t.chat.newChat}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-zinc-400 transition-colors hover:bg-white/[0.07] hover:text-zinc-100"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          <div
            className="flex shrink-0 items-center gap-1.5 font-mono text-[10.5px] tabular-nums text-zinc-500 whitespace-nowrap"
            title={t.chat.costTooltip(formatRub(lastCostRub), formatRub(sessionCostRub))}
          >
            <span>{formatRub(sessionCostRub)}</span>
            {sessionCostRub > 0 && (
              <button
                type="button"
                onClick={onResetSessionCost}
                title={t.chat.resetCostTooltip}
                aria-label={t.chat.resetCostTooltip}
                className="rounded p-0.5 text-zinc-600 transition-colors hover:bg-white/[0.06] hover:text-zinc-300"
              >
                <RotateCcw className="h-2.5 w-2.5" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Airy Message Feed */}
      <div className="flex-1 overflow-y-auto px-3.5 min-[1200px]:px-5 py-5 space-y-6 select-text">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col justify-center pb-10">
            <h2 className="text-[15px] font-medium tracking-[-0.015em] text-zinc-200">
              {t.chat.emptyTitle}
            </h2>
            <p className="mt-1.5 max-w-[34ch] text-[13px] leading-[1.6] text-zinc-500">
              {t.chat.emptySubtitle}
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="group flex flex-col items-end gap-1">
                  <div className="max-w-[88%] rounded-2xl rounded-br-md bg-white/[0.065] px-3.5 py-2.5 text-[13px] leading-[1.55] text-zinc-100 select-text">
                    <p className="whitespace-pre-wrap select-text">{msg.text}</p>
                    {msg.attachments && msg.attachments.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5 border-t border-white/[0.06] pt-2">
                        {msg.attachments.map((att, idx) => (
                          <div
                            key={`${msg.id}-att-${idx}`}
                            className="flex items-center gap-1.5 rounded-md bg-black/25 px-2 py-0.5 text-[11px] text-zinc-300"
                          >
                            {att.type === 'image' && att.previewUrl ? (
                              <img
                                src={att.previewUrl}
                                alt={att.name}
                                referrerPolicy="no-referrer"
                                className="h-3.5 w-3.5 rounded-sm object-cover"
                              />
                            ) : att.type === 'video' ? (
                              <Film className="h-3 w-3 text-purple-400" />
                            ) : (
                              <FileText className="h-3 w-3 text-zinc-400" />
                            )}
                            <span className="max-w-[130px] truncate font-mono">{att.name}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <span className="pr-1 font-mono text-[10px] tabular-nums text-zinc-600 opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                    {msg.timestamp}
                  </span>
                </div>
              );
            }

            return (
              <AssistantMessageCard
                key={msg.id}
                msg={msg}
                onFocusCard={onFocusCard}
              />
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Ultra-Clean Minimalist Composer */}
      <div className="shrink-0 px-3.5 pt-1 pb-3.5">
        {/* Collapsible Voice Settings Drawer (smooth bottom-to-top reveal) */}
        <div
          aria-hidden={!isVoicePanelExpanded}
          className={`grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${
            isVoicePanelExpanded
              ? 'grid-rows-[1fr] opacity-100'
              : 'grid-rows-[0fr] opacity-0 pointer-events-none'
          }`}
        >
          <div className={voiceOverflowVisible ? 'overflow-visible' : 'overflow-hidden'}>
            <div
              className={`mb-2 rounded-2xl border border-white/[0.07] bg-[#131317] p-3 space-y-3 transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${
                isVoicePanelExpanded ? 'translate-y-0 scale-100' : 'translate-y-3 scale-[0.98]'
              }`}
            >
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="block text-[10.5px] text-zinc-500">{t.chat.voiceLabel}</label>
                  <CustomDropdown
                    ariaLabel={t.chat.voiceLabel}
                    value={ttsVoiceSettings.voiceId}
                    options={ttsVoiceOptions}
                    placeholder={t.chat.voiceLabel}
                    onChange={(v) => updateVoiceField('voiceId', v)}
                    direction="up"
                    className="w-full"
                    buttonClassName="h-[28px] px-2 text-[11px] rounded-[8px]"
                    menuMinWidth={190}
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[10.5px] text-zinc-500">{t.chat.voiceModelLabel}</label>
                  <CustomDropdown
                    ariaLabel={t.chat.voiceModelLabel}
                    value={ttsVoiceSettings.modelId}
                    options={ttsModelOptions}
                    placeholder={t.chat.modelPlaceholder}
                    onChange={handleTtsModelChange}
                    direction="up"
                    align="right"
                    className="w-full"
                    buttonClassName="h-[28px] px-2 text-[11px] rounded-[8px]"
                    menuMinWidth={215}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-[10.5px] text-zinc-500">
                  {t.chat.customVoiceIdLabel}
                </label>
                <input
                  type="text"
                  value={ttsVoiceSettings.customVoiceId}
                  onChange={(e) => updateVoiceField('customVoiceId', e.target.value)}
                  placeholder={t.chat.customVoiceIdPlaceholder}
                  className="w-full rounded-lg border border-white/[0.08] bg-[#0D0D11] px-2.5 py-1.5 font-mono text-[11px] text-zinc-200 placeholder:text-zinc-600 focus:border-white/[0.2] focus:outline-none select-text"
                />
              </div>

              <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 pt-0.5">
                <label className="space-y-1">
                  <div className="flex items-center justify-between text-[10.5px]">
                    <span className="text-zinc-500">{t.chat.stability}</span>
                    <span className="font-mono tabular-nums text-zinc-300">
                      {ttsVoiceSettings.stability.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={ttsVoiceSettings.stability}
                    onChange={(e) => updateVoiceField('stability', Number(e.target.value))}
                    className="h-1 w-full cursor-pointer appearance-none rounded-full bg-white/[0.12] accent-zinc-200"
                  />
                </label>

                <label className="space-y-1">
                  <div className="flex items-center justify-between text-[10.5px]">
                    <span className="text-zinc-500">{t.chat.similarity}</span>
                    <span className="font-mono tabular-nums text-zinc-300">
                      {ttsVoiceSettings.similarityBoost.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={ttsVoiceSettings.similarityBoost}
                    onChange={(e) => updateVoiceField('similarityBoost', Number(e.target.value))}
                    className="h-1 w-full cursor-pointer appearance-none rounded-full bg-white/[0.12] accent-zinc-200"
                  />
                </label>

                <label className="space-y-1">
                  <div className="flex items-center justify-between text-[10.5px]">
                    <span className="text-zinc-500">{t.chat.styleEmotion}</span>
                    <span className="font-mono tabular-nums text-zinc-300">
                      {ttsVoiceSettings.style.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={ttsVoiceSettings.style}
                    onChange={(e) => updateVoiceField('style', Number(e.target.value))}
                    className="h-1 w-full cursor-pointer appearance-none rounded-full bg-white/[0.12] accent-zinc-200"
                  />
                </label>

                <label className="space-y-1">
                  <div className="flex items-center justify-between text-[10.5px]">
                    <span className="text-zinc-500">{t.chat.speed}</span>
                    <span className="font-mono tabular-nums text-zinc-300">
                      {ttsVoiceSettings.speed.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.7}
                    max={1.2}
                    step={0.01}
                    value={ttsVoiceSettings.speed}
                    onChange={(e) => updateVoiceField('speed', Number(e.target.value))}
                    className="h-1 w-full cursor-pointer appearance-none rounded-full bg-white/[0.12] accent-zinc-200"
                  />
                </label>
              </div>
            </div>
          </div>
        </div>

        {/* Context Chips (only when active) */}
        {((composerMode === 'media' && selectedForEditCard && selectedForEditCard.cardType !== 'audio') ||
          (composerMode === 'media' && attachedAudioCards.length > 0) ||
          (composerMode === 'media' && attachments.length > 0)) && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {composerMode === 'media' &&
              selectedForEditCard &&
              selectedForEditCard.cardType !== 'audio' && (
                <div
                  title={
                    selectedCardAssetsSummary
                      ? `${selectedForEditCard.title} · v${selectedForEditCard.version} · ${selectedCardAssetsSummary}`
                      : `${selectedForEditCard.title} · v${selectedForEditCard.version}`
                  }
                  className="flex max-w-full min-w-0 items-center gap-1.5 rounded-lg bg-white/[0.06] px-2 py-1 text-[11px] text-zinc-200"
                >
                  <Pencil className="h-3 w-3 shrink-0 text-zinc-400" />
                  <span className="truncate">
                    {selectedForEditCard.cardType === 'video' &&
                    !selectedForEditCard.code &&
                    !selectedForEditCard.mediaUrl
                      ? `${selectedForEditCard.title} · ${selectedForEditCard.format} (${t.chat.fillingBadge})`
                      : `${selectedForEditCard.title} · v${selectedForEditCard.version}`}
                  </span>
                  {selectedCardAssetsSummary && (
                    <span className="truncate font-mono text-[10px] text-zinc-400">
                      · {selectedCardAssetsSummary}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={onClearSelectedForEdit}
                    title={t.chat.clearSelection}
                    aria-label={t.chat.clearSelection}
                    className="shrink-0 rounded p-0.5 text-zinc-500 transition-colors hover:text-zinc-100"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}

            {composerMode === 'media' &&
              attachedAudioCards.map((audioCard) => (
                <div
                  key={audioCard.id}
                  className="flex max-w-full items-center gap-1.5 rounded-lg bg-white/[0.06] px-2 py-1 text-[11px] text-zinc-300"
                  title={audioCard.workspaceRelPath || audioCard.fileName || audioCard.title}
                >
                  <Mic className="h-3 w-3 shrink-0 text-orange-400" />
                  <span className="max-w-[150px] truncate">{audioCard.title}</span>
                  {audioCard.durationSec ? (
                    <span className="shrink-0 font-mono text-[10px] tabular-nums text-zinc-500">
                      {formatDurationSec(audioCard.durationSec)}
                    </span>
                  ) : null}
                  {onDetachAudioCard && (
                    <button
                      type="button"
                      onClick={() => onDetachAudioCard(audioCard.id)}
                      title={t.chat.detachAudio}
                      aria-label={t.chat.detachAudio}
                      className="rounded p-0.5 text-zinc-500 transition-colors hover:text-zinc-100"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              ))}

            {composerMode === 'media' &&
              attachments.map((att) => (
                <div
                  key={att.id}
                  className="flex items-center gap-1.5 rounded-lg bg-white/[0.06] pl-1.5 pr-1 py-1 text-[11px] text-zinc-200"
                >
                  {att.type === 'image' ? (
                    <img
                      src={att.content}
                      alt={att.name}
                      referrerPolicy="no-referrer"
                      className="h-4 w-4 rounded object-cover"
                    />
                  ) : att.type === 'video' ? (
                    <Film className="h-3.5 w-3.5 text-purple-400 ml-0.5" />
                  ) : (
                    <FileText className="h-3.5 w-3.5 text-zinc-400 ml-0.5" />
                  )}
                  <span className="max-w-[120px] truncate font-mono">{att.name}</span>
                  {att.type === 'video' && (
                    <span className="shrink-0 font-mono text-[10px] tabular-nums text-zinc-500">
                      {att.durationSec ? formatDurationSec(att.durationSec) : t.chat.videoPathFallback}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => removeAttachment(att.id)}
                    aria-label={t.chat.removeAttachment(att.name)}
                    className="rounded p-0.5 text-zinc-500 transition-colors hover:text-zinc-100"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
          </div>
        )}

        {/* Composer Container */}
        <div
          className={`relative rounded-[18px] border bg-[#141418] transition-colors duration-150 ${
            isDragOver
              ? 'border-zinc-400/60 ring-1 ring-white/[0.14]'
              : 'border-white/[0.08] focus-within:border-white/[0.16]'
          }`}
        >
          <textarea
            ref={textareaRef}
            rows={composerMode === 'tts' ? 3 : 2}
            value={input}
            onChange={handleTextareaInput}
            onKeyDown={handleKeyDown}
            placeholder={
              composerMode === 'tts' ? t.chat.ttsPlaceholder : t.chat.promptPlaceholder
            }
            className="w-full resize-none bg-transparent px-3.5 pt-3 pb-1 text-[13px] leading-[1.55] text-zinc-100 placeholder:text-zinc-500 focus:outline-none select-text"
          />

          {/* Compact Bottom Bar: [Paperclip + Ghost Model]  ...  [Mode Icons + Send] */}
          <div className="flex items-center justify-between gap-2 px-2 pb-2 pt-0.5">
            <div className="flex min-w-0 flex-1 items-center gap-0.5">
              {composerMode === 'tts' ? (
                <>
                  <button
                    type="button"
                    onClick={() => setVoicePanelOpen((prev) => !prev)}
                    aria-expanded={voicePanelOpen}
                    title={t.chat.voiceSettingsTooltip}
                    aria-label={t.chat.voiceSettingsTooltip}
                    className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors ${
                      voicePanelOpen
                        ? 'bg-white/[0.1] text-zinc-100'
                        : 'text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200'
                    }`}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                  </button>
                  <div className="flex min-w-0 items-center gap-1.5 pl-1 font-mono text-[10.5px] tabular-nums text-zinc-500">
                    <span>{input.trim().length} {t.chat.charsSuffix}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-zinc-400">~{formatRub(estimatedTtsCost)}</span>
                  </div>
                </>
              ) : (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,video/*,.mp4,.mov,.webm,.png,.jpg,.jpeg,.webp,.md,.txt"
                    multiple
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isGenerating}
                    title={t.chat.attachFileTooltip}
                    aria-label={t.chat.attachFileAria}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-100 disabled:opacity-40"
                  >
                    <Paperclip className="h-3.5 w-3.5" />
                  </button>

                  <CustomDropdown
                    variant="ghost"
                    ariaLabel={t.chat.selectModelAria}
                    value={selectedModelId}
                    options={modelDropdownOptions}
                    placeholder={t.chat.modelPlaceholder}
                    onChange={onModelChange}
                    direction="up"
                    className="min-w-0 max-w-[200px]"
                    buttonClassName="h-7 px-1.5 text-[11.5px]"
                    menuMinWidth={300}
                  />
                </>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-0.5">
              {/* Inline Mode Switcher Icons */}
              <button
                type="button"
                onClick={() => onComposerModeChange('media')}
                title={t.chat.modeMediaTooltip}
                aria-label={t.chat.modeMediaTooltip}
                aria-pressed={composerMode === 'media'}
                className={`inline-flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
                  composerMode === 'media'
                    ? 'bg-white/[0.1] text-zinc-100'
                    : 'text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200'
                }`}
              >
                <Film className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                onClick={() => onComposerModeChange('tts')}
                title={t.chat.modeTtsTooltip}
                aria-label={t.chat.modeTtsTooltip}
                aria-pressed={composerMode === 'tts'}
                className={`inline-flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
                  composerMode === 'tts'
                    ? 'bg-white/[0.1] text-zinc-100'
                    : 'text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200'
                }`}
              >
                <Mic className="h-3.5 w-3.5" />
              </button>

              {/* Minimalist Send / Stop Button */}
              {isGenerating ? (
                <button
                  type="button"
                  onClick={onStopGeneration}
                  title={t.chat.stopGenTooltip}
                  aria-label={t.chat.stopGenTooltip}
                  className="ml-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-zinc-200 text-zinc-950 transition-colors hover:bg-white"
                >
                  <Square className="h-2.5 w-2.5 fill-current" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={submitCurrent}
                  disabled={!canSend}
                  title={composerMode === 'tts' ? t.chat.sendTtsTooltip : t.chat.sendTooltip}
                  aria-label={composerMode === 'tts' ? t.chat.sendTtsTooltip : t.chat.sendTooltip}
                  className="ml-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-zinc-950 transition-all duration-150 hover:bg-white disabled:bg-white/[0.08] disabled:text-zinc-500"
                >
                  <ArrowUp className="h-3.5 w-3.5 stroke-[2.25]" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Chat Drag-and-Drop Overlay */}
      {isDragOver && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-black/50 backdrop-blur-[2px]">
          <div className="flex items-center gap-2 rounded-2xl border border-white/[0.14] bg-[#141418]/95 px-4 py-2.5 text-[12.5px] font-medium text-zinc-100 shadow-2xl">
            <Upload className="h-4 w-4 text-zinc-300" />
            <span>{t.chat.dropToAttach}</span>
          </div>
        </div>
      )}
    </aside>
  );
};
