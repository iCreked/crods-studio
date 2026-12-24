import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Captions,
  Check,
  ChevronDown,
  Download,
  FileCode2,
  Film,
  Image as ImageIcon,
  Layers,
  Loader2,
  Mic,
  Music,
  Palette,
  Pencil,
  Play,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Square,
  VolumeX,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { useNodeScrollGuard } from '../hooks/useNodeScrollGuard';
import type {
  AudioDuckingConfig,
  CanvasCard,
  GeneratorConfig,
  GeneratorOutputMode,
  ImagePrepConfig,
  PremiereMinPauseSec,
  PremiereSilenceThresholdDb,
  PremiereXmlConfig,
  PromptGenerationMode,
  PromptNodeConfig,
  ScriptChunkDurationSec,
  ScriptSplitterConfig,
  SequenceConfig,
  SequenceTransition,
  StyleFontFamily,
  StyleTempo,
  StyleVariablesConfig,
  SubtitleFontSize,
  SubtitlePosition,
  SubtitleStyleMode,
  SubtitlesStyleConfig,
  VideoTrimConfig,
  VideoTrimSpeed,
} from '../types/studio';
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
  SPLITTER_CHUNK_GAP_PX,
  SPLITTER_DURATION_OPTIONS,
  buildImagePrepCssSummary,
  getSplitterChunkRowHeight,
  normalizeHexColor,
  splitScriptLocally,
} from '../utils/scriptSplitter';

interface CustomSelectOption<T extends string | number> {
  value: T;
  label: string;
  triggerLabel?: string;
}

interface CustomSelectProps<T extends string | number> {
  value: T;
  options: CustomSelectOption<T>[];
  onChange: (value: T) => void;
  accent?: 'blue' | 'amber';
  className?: string;
  menuMinWidth?: number;
  ariaLabel?: string;
}

function CustomSelect<T extends string | number>({
  value,
  options,
  onChange,
  accent = 'blue',
  className = '',
  menuMinWidth,
  ariaLabel,
}: CustomSelectProps<T>) {
  const [isOpen, setIsOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; flipUp: boolean } | null>(
    null
  );
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const selected = options.find((o) => o.value === value) ?? options[0];

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const estimatedH = options.length * 30 + 10;
    const spaceBelow = window.innerHeight - rect.bottom;
    const flipUp = spaceBelow < estimatedH && rect.top > estimatedH;
    const width = Math.max(rect.width, menuMinWidth ?? 0);
    const maxLeft = Math.max(8, window.innerWidth - width - 8);
    setPos({
      top: flipUp ? rect.top - 4 : rect.bottom + 4,
      left: Math.min(Math.max(8, rect.left), maxLeft),
      width,
      flipUp,
    });
  }, [menuMinWidth, options.length]);

  useLayoutEffect(() => {
    if (!isOpen) return;
    updatePosition();
  }, [isOpen, updatePosition]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setIsOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setIsOpen(false);
      }
    };
    const handleViewportChange = () => {
      setIsOpen(false);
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
  }, [isOpen]);

  const activeBorder =
    accent === 'amber'
      ? 'border-amber-400/50 bg-[#18181D]'
      : 'border-white/25 bg-[#18181D]';
  const focusRing =
    accent === 'amber'
      ? 'focus:border-amber-400/60'
      : 'focus:border-blue-500/60';
  const activeItemTone =
    accent === 'amber'
      ? 'bg-amber-500/15 text-amber-200'
      : 'bg-white/[0.1] text-white';
  const activeCheckTone = accent === 'amber' ? 'text-amber-300' : 'text-blue-400';

  return (
    <div className={`relative ${className}`} onPointerDown={(e) => e.stopPropagation()}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={ariaLabel}
        onClick={(e) => {
          e.stopPropagation();
          setIsOpen((prev) => !prev);
        }}
        className={`flex h-7 w-full items-center justify-between gap-1.5 rounded-lg border px-2 text-left text-[11px] text-white transition-colors duration-150 focus:outline-none ${
          isOpen
            ? activeBorder
            : `border-white/10 bg-[#141417] hover:border-white/20 hover:bg-[#19191E] ${focusRing}`
        }`}
      >
        <span className="truncate">{selected?.triggerLabel ?? selected?.label}</span>
        <ChevronDown
          className={`h-3 w-3 shrink-0 text-zinc-400 transition-transform duration-150 ${
            isOpen ? 'rotate-180 text-zinc-200' : ''
          }`}
        />
      </button>

      {isOpen &&
        pos &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            onPointerDown={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.preventDefault()}
            style={{
              position: 'fixed',
              top: `${pos.top}px`,
              left: `${pos.left}px`,
              width: `${pos.width}px`,
              transform: pos.flipUp ? 'translateY(-100%)' : 'translateY(0)',
            }}
            className="custom-select-pop z-[9999] overflow-hidden rounded-lg border border-white/10 bg-[#141417]/98 py-1 shadow-[0_16px_40px_rgba(0,0,0,0.85)] backdrop-blur-xl"
          >
            {options.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <button
                  key={String(opt.value)}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={(e) => {
                    e.stopPropagation();
                    onChange(opt.value);
                    setIsOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-[11px] transition-colors ${
                    isSelected
                      ? activeItemTone
                      : 'text-zinc-200 hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  <span className="truncate">{opt.label}</span>
                  {isSelected && <Check className={`h-3 w-3 shrink-0 ${activeCheckTone}`} />}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </div>
  );
}

export interface PromptBodyProps {
  card: CanvasCard;
  isSelected: boolean;
  targetScenes: CanvasCard[];
  inputCount: number;
  progress?: { current: number; total: number } | null;
  onUpdatePromptConfig?: (cardId: string, next: PromptNodeConfig) => void;
  onRunPromptGeneration?: (card: CanvasCard) => void;
  onCancelPromptGeneration?: (cardId: string) => void;
}

export const PromptNodeBody: React.FC<PromptBodyProps> = ({
  card,
  isSelected,
  targetScenes,
  inputCount,
  progress,
  onUpdatePromptConfig,
  onRunPromptGeneration,
  onCancelPromptGeneration,
}) => {
  const { t } = useI18n();
  const cfg = card.promptConfig ?? DEFAULT_PROMPT_CONFIG;
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  useNodeScrollGuard(textareaRef, isSelected, `${cfg.promptText.length}`);
  const isRunning = Boolean(progress);

  const patch = (next: Partial<PromptNodeConfig>) =>
    onUpdatePromptConfig?.(card.id, { ...cfg, ...next });

  const canRun = targetScenes.length > 0 && !isRunning;

  return (
    <div className="space-y-2.5 p-3">
      <textarea
        ref={textareaRef}
        onPointerDown={(e) => e.stopPropagation()}
        value={cfg.promptText}
        onChange={(e) => patch({ promptText: e.target.value })}
        placeholder={t.nodeLibrary.extraNodes.promptPlaceholder}
        rows={4}
        className={`h-[88px] w-full resize-none rounded-lg border border-white/[0.1] bg-[#0C0C10] px-2.5 py-2 text-[11px] leading-relaxed text-zinc-200 placeholder:text-zinc-600 focus:border-amber-400/60 focus:outline-none select-text ${
          isSelected ? 'overflow-y-auto' : 'overflow-y-hidden'
        }`}
      />

      {/* Mode toggle: Sequential vs Parallel */}
      <div
        className="grid grid-cols-2 gap-1 rounded-lg border border-white/[0.08] bg-[#0C0C10] p-0.5"
        onPointerDown={(e) => e.stopPropagation()}
      >
        {(
          [
            { value: 'sequential', label: t.nodeLibrary.extraNodes.promptModeSequential },
            { value: 'parallel', label: t.nodeLibrary.extraNodes.promptModeParallel },
          ] as Array<{ value: PromptGenerationMode; label: string }>
        ).map((opt) => {
          const active = cfg.mode === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => patch({ mode: opt.value })}
              className={`h-6 rounded-md px-1.5 text-[10px] font-medium transition-colors truncate ${
                active
                  ? 'bg-amber-500/90 text-zinc-950 font-semibold'
                  : 'text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {/* Auto-Render Sequence Checkbox */}
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => patch({ autoRenderSequence: !cfg.autoRenderSequence })}
        className={`flex h-7 w-full items-center gap-2 rounded-lg border px-2 text-[10.5px] transition-colors ${
          cfg.autoRenderSequence
            ? 'border-amber-400/40 bg-amber-500/12 text-amber-100'
            : 'border-white/[0.08] bg-white/[0.02] text-zinc-300 hover:bg-white/[0.06]'
        }`}
      >
        <span
          className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border ${
            cfg.autoRenderSequence
              ? 'border-amber-400 bg-amber-500 text-zinc-950'
              : 'border-white/20 bg-[#0B0C10] text-transparent'
          }`}
        >
          <Check className="h-2.5 w-2.5" />
        </span>
        <span className="truncate">{t.nodeLibrary.extraNodes.promptAutoRender}</span>
      </button>

      {/* Targets & Inputs count */}
      <div className="flex items-center justify-between gap-2 font-mono text-[9.5px] text-zinc-500">
        <span className={targetScenes.length > 0 ? 'text-amber-300/90' : ''}>
          {targetScenes.length > 0
            ? t.nodeLibrary.extraNodes.promptTargetsLabel(targetScenes.length)
            : t.nodeLibrary.extraNodes.promptNoTargets}
        </span>
        {inputCount > 0 && (
          <span className="shrink-0 text-zinc-400">
            in: {inputCount}
          </span>
        )}
      </div>

      {/* Generate All / Stop Button */}
      {isRunning && progress ? (
        <div className="space-y-1.5" onPointerDown={(e) => e.stopPropagation()}>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
            <div
              className="h-full bg-amber-400 transition-all duration-200"
              style={{
                width: `${Math.max(
                  6,
                  Math.round((progress.current / Math.max(1, progress.total)) * 100)
                )}%`,
              }}
            />
          </div>
          <button
            type="button"
            onClick={() => onCancelPromptGeneration?.(card.id)}
            className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 text-[11px] font-medium text-rose-200 hover:bg-rose-500/25"
          >
            <X className="h-3.5 w-3.5" />
            <span>
              {t.nodeLibrary.extraNodes.promptStopProgress(progress.current, progress.total)}
            </span>
          </button>
        </div>
      ) : (
        <button
          type="button"
          disabled={!canRun}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => onRunPromptGeneration?.(card)}
          className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-amber-500/90 px-2.5 text-[11px] font-semibold text-zinc-950 transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:bg-white/[0.06] disabled:text-zinc-500"
        >
          <Zap className="h-3.5 w-3.5 shrink-0 fill-current" />
          <span className="truncate">
            {t.nodeLibrary.extraNodes.promptGenerateBtn(targetScenes.length)}
          </span>
        </button>
      )}
    </div>
  );
};

export interface SequenceBodyProps {
  card: CanvasCard;
  slotCount: number;
  connectedScenes: Array<{ slotIndex: number; pinId: string; card: CanvasCard }>;
  globalAudioCount: number;
  onUpdateSequenceConfig?: (cardId: string, next: SequenceConfig) => void;
  onRenderSequence?: (card: CanvasCard) => void;
  onCancelRender?: (cardId: string) => void;
}

export const SequenceNodeBody: React.FC<SequenceBodyProps> = ({
  card,
  slotCount,
  connectedScenes,
  globalAudioCount,
  onUpdateSequenceConfig,
  onRenderSequence,
  onCancelRender,
}) => {
  const { t } = useI18n();
  const cfg = card.sequenceConfig ?? DEFAULT_SEQUENCE_CONFIG;
  const isRendering = card.status === 'rendering';
  const pct = Math.max(0, Math.min(100, Math.round(card.progressPercent ?? 0)));
  const slotMap = new Map(connectedScenes.map((s) => [s.slotIndex, s.card]));

  return (
    <div className="flex flex-col justify-between gap-2.5 p-3">
      {/* Dynamic slot rows matching exact pin Y positions */}
      <div className="space-y-1">
        {Array.from({ length: slotCount }).map((_, idx) => {
          const linked = slotMap.get(idx);
          return (
            <div
              key={idx}
              className="flex h-[24px] items-center justify-between gap-2 rounded-md border border-white/[0.06] bg-white/[0.02] px-2 text-[10.5px]"
            >
              <span className="shrink-0 font-mono text-zinc-400">Then {idx}</span>
              <span
                className={`truncate ${
                  linked ? 'text-zinc-100 font-medium' : 'text-zinc-600 italic'
                }`}
              >
                {linked ? linked.title : '—'}
              </span>
            </div>
          );
        })}
        <div className="flex h-[24px] items-center justify-between gap-2 rounded-md border border-orange-500/20 bg-orange-500/[0.05] px-2 text-[10.5px]">
          <span className="flex items-center gap-1 font-mono text-orange-300/90">
            <Music className="h-3 w-3" />
            {t.nodeLibrary.extraNodes.sequenceGlobalAudio}
          </span>
          <span className="font-mono text-[10px] text-orange-200/80">
            {globalAudioCount > 0 ? `${globalAudioCount}` : '—'}
          </span>
        </div>
      </div>

      {/* Transition Selector */}
      <div className="block space-y-1" onPointerDown={(e) => e.stopPropagation()}>
        <span className="block font-mono text-[9.5px] uppercase tracking-wider text-zinc-500">
          {t.nodeLibrary.extraNodes.sequenceTransition}
        </span>
        <CustomSelect<SequenceTransition>
          value={cfg.transition}
          ariaLabel={t.nodeLibrary.extraNodes.sequenceTransition}
          options={[
            { value: 'cut', label: t.nodeLibrary.extraNodes.transitionCut },
            { value: 'crossfade', label: t.nodeLibrary.extraNodes.transitionCrossfade },
            { value: 'whip', label: t.nodeLibrary.extraNodes.transitionWhip },
          ]}
          onChange={(transition) =>
            onUpdateSequenceConfig?.(card.id, {
              ...cfg,
              transition,
            })
          }
        />
      </div>

      {/* Queue count + Render Sequence button */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[10px] font-mono text-zinc-500">
          <span>
            {connectedScenes.length > 0
              ? t.nodeLibrary.extraNodes.sequenceSlotsLabel(connectedScenes.length)
              : t.nodeLibrary.extraNodes.sequenceNoScenes}
          </span>
        </div>

        {isRendering ? (
          <div className="space-y-1.5" onPointerDown={(e) => e.stopPropagation()}>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
              <div
                className="h-full bg-zinc-100 transition-all duration-200"
                style={{ width: `${Math.max(4, pct)}%` }}
              />
            </div>
            <button
              type="button"
              onClick={() => onCancelRender?.(card.id)}
              className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 text-[11px] font-medium text-rose-200 hover:bg-rose-500/25"
            >
              <X className="h-3.5 w-3.5" />
              <span>{t.nodeLibrary.extraNodes.sequenceRendering(pct)}</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={connectedScenes.length === 0}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => onRenderSequence?.(card)}
            title={t.nodeLibrary.extraNodes.sequenceRenderBtn}
            className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-zinc-100 px-2.5 text-[11px] font-semibold text-zinc-950 transition-colors hover:bg-white disabled:cursor-not-allowed disabled:bg-white/[0.08] disabled:text-zinc-500"
          >
            <Film className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate whitespace-nowrap">{t.nodeLibrary.extraNodes.sequenceRenderBtn}</span>
          </button>
        )}
      </div>
    </div>
  );
};

export interface StyleVariablesBodyProps {
  card: CanvasCard;
  onUpdateStyleConfig?: (cardId: string, next: StyleVariablesConfig) => void;
}

const ColorField: React.FC<{
  label: string;
  value: string;
  onChange: (hex: string) => void;
}> = ({ label, value, onChange }) => {
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    setDraft(value);
  }, [value]);

  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-[10.5px] text-zinc-400">{label}</span>
      <div className="flex items-center gap-1.5">
        <input
          type="color"
          value={normalizeHexColor(value, '#EAEAE6')}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          className="h-5 w-6 cursor-pointer rounded border border-white/[0.15] bg-transparent p-0"
        />
        <input
          type="text"
          value={draft}
          onChange={(e) => {
            const val = e.target.value;
            setDraft(val);
            if (/^#[0-9a-fA-F]{6}$/.test(val.trim())) {
              onChange(val.trim().toUpperCase());
            }
          }}
          onBlur={() => {
            const fixed = normalizeHexColor(draft, value);
            setDraft(fixed);
            onChange(fixed);
          }}
          className="h-6 w-[74px] rounded-md border border-white/[0.1] bg-[#0C0C10] px-1.5 font-mono text-[10.5px] uppercase text-zinc-200 focus:border-amber-400/60 focus:outline-none select-text"
        />
      </div>
    </div>
  );
};

export const StyleVariablesNodeBody: React.FC<StyleVariablesBodyProps> = ({
  card,
  onUpdateStyleConfig,
}) => {
  const { t } = useI18n();
  const cfg = card.styleConfig ?? DEFAULT_STYLE_CONFIG;
  const patch = (next: Partial<StyleVariablesConfig>) =>
    onUpdateStyleConfig?.(card.id, { ...cfg, ...next });

  return (
    <div className="space-y-2.5 p-3" onPointerDown={(e) => e.stopPropagation()}>
      {/* Palette Preview Strip */}
      <div className="flex h-6 overflow-hidden rounded-md border border-white/[0.1]">
        <div
          className="flex-1 transition-colors"
          style={{ backgroundColor: cfg.backgroundColor }}
          title={cfg.backgroundColor}
        />
        <div
          className="flex-1 transition-colors"
          style={{ backgroundColor: cfg.accentColor }}
          title={cfg.accentColor}
        />
        <div
          className="flex-1 transition-colors"
          style={{ backgroundColor: cfg.textColor }}
          title={cfg.textColor}
        />
      </div>

      {/* 3 HEX Color Inputs */}
      <div className="space-y-1.5">
        <ColorField
          label={t.nodeLibrary.extraNodes.styleBg}
          value={cfg.backgroundColor}
          onChange={(backgroundColor) => patch({ backgroundColor })}
        />
        <ColorField
          label={t.nodeLibrary.extraNodes.styleAccent}
          value={cfg.accentColor}
          onChange={(accentColor) => patch({ accentColor })}
        />
        <ColorField
          label={t.nodeLibrary.extraNodes.styleText}
          value={cfg.textColor}
          onChange={(textColor) => patch({ textColor })}
        />
      </div>

      <div className="h-px bg-white/[0.06]" />

      {/* Font & Tempo */}
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <span className="block font-mono text-[9px] uppercase tracking-wider text-zinc-500">
            {t.nodeLibrary.extraNodes.styleFont}
          </span>
          <CustomSelect<StyleFontFamily>
            value={cfg.fontFamily}
            accent="amber"
            ariaLabel={t.nodeLibrary.extraNodes.styleFont}
            options={[
              { value: 'inter', label: t.nodeLibrary.extraNodes.styleFontInter },
              { value: 'mono', label: t.nodeLibrary.extraNodes.styleFontMono },
              { value: 'serif', label: t.nodeLibrary.extraNodes.styleFontSerif },
            ]}
            onChange={(fontFamily) => patch({ fontFamily })}
          />
        </div>
        <div className="space-y-1">
          <span className="block font-mono text-[9px] uppercase tracking-wider text-zinc-500">
            {t.nodeLibrary.extraNodes.styleTempo}
          </span>
          <CustomSelect<StyleTempo>
            value={cfg.tempo}
            accent="amber"
            ariaLabel={t.nodeLibrary.extraNodes.styleTempo}
            options={[
              { value: 'calm', label: t.nodeLibrary.extraNodes.styleTempoCalm },
              { value: 'dynamic', label: t.nodeLibrary.extraNodes.styleTempoDynamic },
              { value: 'fast', label: t.nodeLibrary.extraNodes.styleTempoFast },
            ]}
            onChange={(tempo) => patch({ tempo })}
          />
        </div>
      </div>
    </div>
  );
};

export interface ScriptSplitterBodyProps {
  card: CanvasCard;
  isSelected: boolean;
  linkedFileText?: string;
  linkedAudioCard?: CanvasCard;
  isSplittingAudio?: boolean;
  isTranscribing?: boolean;
  onUpdateSplitterConfig?: (cardId: string, next: ScriptSplitterConfig) => void;
  onSplitScriptWithAudio?: (card: CanvasCard, chunks: ScriptSplitterConfig['chunks']) => void;
  onTranscribeSplitter?: (card: CanvasCard, autoSplitAfter?: boolean) => void;
}

export const ScriptSplitterNodeBody: React.FC<ScriptSplitterBodyProps> = ({
  card,
  isSelected,
  linkedFileText,
  linkedAudioCard,
  isSplittingAudio = false,
  isTranscribing = false,
  onUpdateSplitterConfig,
  onSplitScriptWithAudio,
  onTranscribeSplitter,
}) => {
  const { t, lang } = useI18n();
  const cfg = card.splitterConfig ?? DEFAULT_SPLITTER_CONFIG;
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const [playingChunkId, setPlayingChunkId] = useState<string | null>(null);
  useNodeScrollGuard(textareaRef, isSelected, `${cfg.rawText.length}`);

  useEffect(() => {
    return () => {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current.src = '';
        previewAudioRef.current = null;
      }
    };
  }, []);

  const stopChunkPreview = useCallback(() => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.currentTime = 0;
    }
    setPlayingChunkId(null);
  }, []);

  const toggleChunkAudio = useCallback(
    (e: React.MouseEvent, chunkId: string, audioUrl?: string) => {
      e.stopPropagation();
      if (!audioUrl) return;
      if (playingChunkId === chunkId) {
        stopChunkPreview();
        return;
      }
      if (!previewAudioRef.current) {
        previewAudioRef.current = new Audio();
        previewAudioRef.current.onended = () => setPlayingChunkId(null);
        previewAudioRef.current.onerror = () => setPlayingChunkId(null);
      } else {
        previewAudioRef.current.pause();
      }
      previewAudioRef.current.src = audioUrl;
      setPlayingChunkId(chunkId);
      void previewAudioRef.current.play().catch(() => setPlayingChunkId(null));
    },
    [playingChunkId, stopChunkPreview]
  );

  const sourceText = (cfg.rawText || linkedFileText || '').trim();
  const isBusy = isSplittingAudio || isTranscribing;
  const canSplit = Boolean(sourceText || linkedAudioCard) && !isBusy;

  const handleSplit = () => {
    if (!canSplit) return;
    stopChunkPreview();
    // Auto-transcribe via local/cloud Whisper when media is linked and text is empty
    if (!sourceText && linkedAudioCard && onTranscribeSplitter) {
      onTranscribeSplitter(card, true);
      return;
    }
    if (!sourceText && linkedAudioCard && onSplitScriptWithAudio) {
      onSplitScriptWithAudio(card, []);
      return;
    }
    const chunks = splitScriptLocally(sourceText, cfg.targetDurationSec);
    onUpdateSplitterConfig?.(card.id, {
      ...cfg,
      rawText: sourceText,
      chunks,
    });
    if (linkedAudioCard && chunks.length > 0 && onSplitScriptWithAudio) {
      onSplitScriptWithAudio(card, chunks);
    }
  };

  return (
    <div className="p-3">
      <textarea
        ref={textareaRef}
        onPointerDown={(e) => e.stopPropagation()}
        value={cfg.rawText}
        onChange={(e) =>
          onUpdateSplitterConfig?.(card.id, {
            ...cfg,
            rawText: e.target.value,
          })
        }
        placeholder={
          linkedFileText
            ? linkedFileText.slice(0, 120)
            : t.nodeLibrary.extraNodes.splitterPlaceholder
        }
        rows={3}
        className={`h-[68px] w-full resize-none rounded-lg border border-white/[0.1] bg-[#0C0C10] px-2.5 py-2 text-[11px] leading-relaxed text-zinc-200 placeholder:text-zinc-600 focus:border-amber-400/60 focus:outline-none select-text ${
          isSelected ? 'overflow-y-auto' : 'overflow-y-hidden'
        }`}
      />

      <div className="mt-2 flex items-center gap-1.5" onPointerDown={(e) => e.stopPropagation()}>
        <CustomSelect<ScriptChunkDurationSec>
          value={cfg.targetDurationSec}
          accent="amber"
          className="w-[74px] shrink-0 font-mono"
          menuMinWidth={136}
          ariaLabel={t.nodeLibrary.extraNodes.splitterDurationLabel}
          options={SPLITTER_DURATION_OPTIONS.map((sec) => ({
            value: sec,
            triggerLabel: `${sec}s`,
            label: `${t.nodeLibrary.extraNodes.splitterDurationLabel}: ${sec}s`,
          }))}
          onChange={(targetDurationSec) =>
            onUpdateSplitterConfig?.(card.id, {
              ...cfg,
              targetDurationSec,
            })
          }
        />

        <button
          type="button"
          disabled={!canSplit}
          onClick={handleSplit}
          className="flex h-7 flex-1 items-center justify-center gap-1 rounded-md bg-amber-500/90 px-2.5 text-[11px] font-semibold text-zinc-950 transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:bg-white/[0.06] disabled:text-zinc-500"
        >
          {isBusy ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <Scissors className="h-3 w-3" />
          )}
          <span className="truncate">
            {isTranscribing
              ? lang === 'ru'
                ? 'Whisper...'
                : 'Whisper...'
              : isSplittingAudio
                ? 'Splitting...'
                : t.nodeLibrary.extraNodes.splitterSplitBtn}
          </span>
        </button>
      </div>

      {linkedAudioCard && onTranscribeSplitter && (
        <button
          type="button"
          disabled={isBusy}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => {
            stopChunkPreview();
            onTranscribeSplitter(card, true);
          }}
          className="mt-1.5 flex h-6 w-full items-center justify-center gap-1.5 rounded-md border border-white/[0.1] bg-white/[0.04] px-2 text-[10px] font-medium text-zinc-200 transition-colors hover:border-amber-400/40 hover:bg-amber-500/10 hover:text-amber-200 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isTranscribing ? (
            <Loader2 className="h-2.5 w-2.5 animate-spin" />
          ) : (
            <span>🎙️</span>
          )}
          <span className="truncate">
            {isTranscribing
              ? lang === 'ru'
                ? 'Распознавание речи...'
                : 'Transcribing...'
              : lang === 'ru'
                ? 'Распознать речь'
                : 'Transcribe Speech'}
          </span>
        </button>
      )}

      <div className="mt-2 flex h-[16px] items-center justify-between font-mono text-[9.5px] text-zinc-500">
        <span>
          {cfg.chunks.length > 0
            ? t.nodeLibrary.extraNodes.splitterChunkCount(cfg.chunks.length)
            : t.nodeLibrary.extraNodes.splitterNoChunks}
        </span>
        <span className={linkedAudioCard ? 'text-orange-300 truncate max-w-[140px]' : ''}>
          {linkedAudioCard
            ? `${linkedAudioCard.cardType === 'video' ? '🎬' : '♪'} ${linkedAudioCard.title.slice(0, 14)}`
            : t.nodeLibrary.extraNodes.splitterWordsPerSec}
        </span>
      </div>

      {cfg.chunks.length > 0 && (
        <div
          className="mt-2 flex flex-col"
          style={{ gap: `${SPLITTER_CHUNK_GAP_PX}px` }}
        >
          {cfg.chunks.map((chunk) => {
            const rowH = getSplitterChunkRowHeight(chunk);
            const isChunkPlaying = playingChunkId === chunk.id;
            return (
              <div
                key={chunk.id}
                style={{ height: `${rowH}px` }}
                className="flex flex-col justify-between overflow-hidden rounded-md border border-amber-500/20 bg-amber-500/[0.05] px-2 py-1"
              >
                <div className="flex h-[18px] shrink-0 items-center justify-between gap-1.5">
                  <span className="truncate font-mono text-[9.5px] font-medium text-amber-300/95">
                    {chunk.label} · {chunk.timecode}
                  </span>
                  {chunk.audioUrl && (
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => toggleChunkAudio(e, chunk.id, chunk.audioUrl)}
                      aria-label={isChunkPlaying ? t.cards.pause : t.cards.play}
                      title={isChunkPlaying ? t.cards.pause : t.cards.play}
                      className={`inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded transition-colors ${
                        isChunkPlaying
                          ? 'bg-orange-500 text-zinc-950'
                          : 'bg-orange-500/20 text-orange-200 hover:bg-orange-500/35'
                      }`}
                    >
                      {isChunkPlaying ? (
                        <Square className="h-2 w-2 fill-current" />
                      ) : (
                        <Play className="h-2 w-2 translate-x-[0.5px] fill-current" />
                      )}
                    </button>
                  )}
                </div>
                {chunk.text ? (
                  <p className="flex-1 overflow-hidden whitespace-pre-wrap break-words text-[10px] leading-[15px] text-zinc-200">
                    {chunk.text}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export interface AudioDuckingBodyProps {
  card: CanvasCard;
  voiceCard?: CanvasCard;
  musicCard?: CanvasCard;
  onUpdateDuckingConfig?: (cardId: string, next: AudioDuckingConfig) => void;
}

export const AudioDuckingNodeBody: React.FC<AudioDuckingBodyProps> = ({
  card,
  voiceCard,
  musicCard,
  onUpdateDuckingConfig,
}) => {
  const { t } = useI18n();
  const cfg = card.duckingConfig ?? DEFAULT_DUCKING_CONFIG;
  const level = Math.max(0.1, Math.min(0.5, cfg.duckingLevel));
  const [isPlaying, setIsPlaying] = useState(false);
  const [previewErr, setPreviewErr] = useState<string | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const musicGainRef = useRef<GainNode | null>(null);
  const levelRef = useRef(level);
  levelRef.current = level;

  const stopPreview = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    musicGainRef.current = null;
    if (ctxRef.current) {
      try {
        void ctxRef.current.close();
      } catch {}
      ctxRef.current = null;
    }
    setIsPlaying(false);
  }, []);

  useEffect(() => () => stopPreview(), [stopPreview]);

  const handleTogglePreview = async () => {
    if (isPlaying) {
      stopPreview();
      return;
    }
    if (!voiceCard?.audioUrl || !musicCard?.audioUrl) {
      setPreviewErr(t.nodeLibrary.extraNodes.duckingPreviewMissing);
      return;
    }
    setPreviewErr(null);

    try {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AC();
      if (ctx.state === 'suspended') await ctx.resume();
      ctxRef.current = ctx;

      const [voiceResp, musicResp] = await Promise.all([
        fetch(voiceCard.audioUrl),
        fetch(musicCard.audioUrl),
      ]);
      const [voiceBuf, musicBuf] = await Promise.all([
        ctx.decodeAudioData(await voiceResp.arrayBuffer()),
        ctx.decodeAudioData(await musicResp.arrayBuffer()),
      ]);
      if (ctxRef.current !== ctx) return;

      const voiceSrc = ctx.createBufferSource();
      voiceSrc.buffer = voiceBuf;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      const voiceGain = ctx.createGain();
      voiceGain.gain.value = 0.95;
      voiceSrc.connect(analyser);
      analyser.connect(voiceGain);
      voiceGain.connect(ctx.destination);

      const musicSrc = ctx.createBufferSource();
      musicSrc.buffer = musicBuf;
      const musicGain = ctx.createGain();
      musicGain.gain.value = 0.6;
      musicSrc.connect(musicGain);
      musicGain.connect(ctx.destination);
      musicGainRef.current = musicGain;

      const timeData = new Float32Array(analyser.fftSize);
      const tick = () => {
        if (ctxRef.current !== ctx || !musicGainRef.current) return;
        analyser.getFloatTimeDomainData(timeData);
        let sum = 0;
        for (let i = 0; i < timeData.length; i++) sum += timeData[i] * timeData[i];
        const rms = Math.sqrt(sum / timeData.length);
        const isVoiceActive = rms > 0.025;
        const targetGain = isVoiceActive ? 0.6 * levelRef.current : 0.6;
        const cur = musicGainRef.current.gain.value;
        const alpha = isVoiceActive ? 0.28 : 0.06;
        musicGainRef.current.gain.value = cur + (targetGain - cur) * alpha;
        rafRef.current = window.requestAnimationFrame(tick);
      };

      const PREVIEW_SEC = 8;
      voiceSrc.start(0, 0, Math.min(voiceBuf.duration, PREVIEW_SEC));
      musicSrc.start(0, 0, Math.min(musicBuf.duration, PREVIEW_SEC));
      setIsPlaying(true);
      rafRef.current = window.requestAnimationFrame(tick);
      timerRef.current = window.setTimeout(() => stopPreview(), PREVIEW_SEC * 1000);
    } catch {
      stopPreview();
      setPreviewErr(t.mixer.previewError);
    }
  };

  const pct = Math.round(level * 100);
  const fillPct = Math.round(((level - 0.1) / 0.4) * 100);

  return (
    <div className="space-y-2.5 p-3">
      {/* Pin slot labels */}
      <div className="space-y-1">
        <div className="flex h-[24px] items-center justify-between gap-2 overflow-hidden rounded-md border border-orange-500/25 bg-orange-500/[0.06] px-2">
          <span className="flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] text-orange-300">
            <Mic className="h-3 w-3 shrink-0" />
            {t.nodeLibrary.extraNodes.duckingVoice}
          </span>
          <span
            title={voiceCard ? voiceCard.customName || voiceCard.title : undefined}
            className="flex-1 min-w-0 truncate text-right font-mono text-[10px] text-zinc-200"
          >
            {voiceCard ? voiceCard.customName || voiceCard.title : t.nodeLibrary.extraNodes.duckingNotConnected}
          </span>
        </div>
        <div className="flex h-[24px] items-center justify-between gap-2 overflow-hidden rounded-md border border-orange-500/20 bg-white/[0.02] px-2">
          <span className="flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] text-orange-200/80">
            <Music className="h-3 w-3 shrink-0" />
            {t.nodeLibrary.extraNodes.duckingMusic}
          </span>
          <span
            title={musicCard ? musicCard.customName || musicCard.title : undefined}
            className="flex-1 min-w-0 truncate text-right font-mono text-[10px] text-zinc-200"
          >
            {musicCard ? musicCard.customName || musicCard.title : t.nodeLibrary.extraNodes.duckingNotConnected}
          </span>
        </div>
      </div>

      {/* Ducking Level Slider (10% - 50%) */}
      <div className="space-y-1" onPointerDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between text-[10.5px]">
          <span className="text-zinc-400">{t.nodeLibrary.extraNodes.duckingLevel}</span>
          <span className="font-mono text-[11px] font-medium tabular-nums text-orange-300">
            {pct}%
          </span>
        </div>
        <input
          type="range"
          min={0.1}
          max={0.5}
          step={0.01}
          value={level}
          onChange={(e) =>
            onUpdateDuckingConfig?.(card.id, {
              duckingLevel: Math.max(0.1, Math.min(0.5, Number(e.target.value))),
            })
          }
          className="timeline-scrubber w-full"
          style={{
            background: `linear-gradient(to right, #f97316 ${fillPct}%, rgba(255,255,255,0.14) ${fillPct}%)`,
          }}
        />
      </div>

      {previewErr && (
        <p className="rounded-md border border-rose-500/25 bg-rose-500/10 px-2 py-1 text-[10px] text-rose-300">
          {previewErr}
        </p>
      )}

      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => void handleTogglePreview()}
        className={`flex h-7 w-full items-center justify-center gap-1.5 rounded-md border text-[11px] font-medium transition-colors ${
          isPlaying
            ? 'border-orange-500/50 bg-orange-500/20 text-orange-100'
            : 'border-white/[0.1] bg-white/[0.04] text-zinc-200 hover:bg-white/[0.08]'
        }`}
      >
        {isPlaying ? (
          <>
            <Square className="h-3 w-3 fill-current" />
            <span>{t.nodeLibrary.extraNodes.duckingPreviewStop}</span>
          </>
        ) : (
          <>
            <Play className="h-3 w-3 fill-current" />
            <span>{t.nodeLibrary.extraNodes.duckingPreviewPlay}</span>
          </>
        )}
      </button>
    </div>
  );
};

export interface GeneratorBodyProps {
  card: CanvasCard;
  isSelectedForEdit: boolean;
  isNodeSelected?: boolean;
  contextCounts?: {
    audios: number;
    images: number;
    files: number;
    hasStyle: boolean;
    chunks: number;
  };
  targetScenes?: CanvasCard[];
  progress?: { current: number; total: number } | null;
  onUpdateGeneratorConfig?: (cardId: string, next: GeneratorConfig) => void;
  onSelectForEdit?: (cardId: string) => void;
  onRunGenerator?: (card: CanvasCard) => void;
  onCancelGenerator?: (cardId: string) => void;
}

export const GeneratorNodeBody: React.FC<GeneratorBodyProps> = ({
  card,
  isSelectedForEdit,
  isNodeSelected = false,
  contextCounts,
  targetScenes = [],
  progress,
  onUpdateGeneratorConfig,
  onSelectForEdit,
  onRunGenerator,
  onCancelGenerator,
}) => {
  const { t, lang } = useI18n();
  const cfg = card.generatorConfig ?? DEFAULT_GENERATOR_CONFIG;
  const promptText = cfg.promptText ?? '';
  const pipelineMode: PromptGenerationMode = cfg.pipelineMode === 'parallel' ? 'parallel' : 'sequential';
  const autoRenderSequence = Boolean(cfg.autoRenderSequence);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  useNodeScrollGuard(textareaRef, isNodeSelected || isSelectedForEdit, `${promptText.length}`);
  const isRunning = Boolean(progress) || card.status === 'rendering';
  const hasTargets = targetScenes.length > 0;

  const patch = (next: Partial<GeneratorConfig>) =>
    onUpdateGeneratorConfig?.(card.id, { ...cfg, ...next });

  const totalCtx =
    (contextCounts?.audios ?? 0) +
    (contextCounts?.images ?? 0) +
    (contextCounts?.files ?? 0) +
    (contextCounts?.chunks ?? 0) +
    (contextCounts?.hasStyle ? 1 : 0);

  const modeDotColor =
    cfg.mode === 'image'
      ? 'bg-purple-400'
      : cfg.mode === 'markdown' || cfg.mode === 'txt'
        ? 'bg-yellow-400'
        : 'bg-zinc-100';
  const useStudioArch = cfg.useStudioArchitecture !== false;

  const canRun = hasTargets ? !isRunning : Boolean(promptText.trim()) && !isRunning;

  return (
    <div className="space-y-2 p-3">
      {/* Output mode selector */}
      <div className="space-y-1" onPointerDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <span className="font-mono text-[9.5px] uppercase tracking-wider text-zinc-500">
            {t.nodeLibrary.extraNodes.generatorModeLabel}
          </span>
          <span className={`h-2 w-2 rounded-full ${modeDotColor}`} />
        </div>
        <CustomSelect<GeneratorOutputMode>
          value={cfg.mode}
          accent={cfg.mode === 'markdown' || cfg.mode === 'txt' ? 'amber' : 'blue'}
          ariaLabel={t.nodeLibrary.extraNodes.generatorModeLabel}
          options={[
            { value: 'video', label: t.nodeLibrary.extraNodes.generatorModeVideo },
            { value: 'image', label: t.nodeLibrary.extraNodes.generatorModeImage },
            { value: 'txt', label: t.nodeLibrary.extraNodes.generatorModeTxt },
            { value: 'markdown', label: t.nodeLibrary.extraNodes.generatorModeMarkdown },
          ]}
          onChange={(mode) => patch({ mode })}
        />
      </div>

      {cfg.mode === 'txt' && (
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => patch({ useStudioArchitecture: !useStudioArch })}
          title={t.nodeLibrary.extraNodes.generatorStudioArchHint}
          className={`flex min-h-[28px] w-full items-center justify-between gap-2 rounded-lg border px-2 py-1 text-left text-[10px] transition-colors ${
            useStudioArch
              ? 'border-amber-400/40 bg-amber-500/12 text-amber-100'
              : 'border-white/[0.08] bg-white/[0.02] text-zinc-400 hover:bg-white/[0.06]'
          }`}
        >
          <span className="min-w-0 truncate font-medium">
            {t.nodeLibrary.extraNodes.generatorStudioArchLabel}
          </span>
          <span
            className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full border transition-colors ${
              useStudioArch
                ? 'border-amber-400/60 bg-amber-500/85'
                : 'border-white/[0.12] bg-white/[0.08]'
            }`}
          >
            <span
              style={{
                transform: useStudioArch ? 'translateX(13px)' : 'translateX(2px)',
              }}
              className="inline-block h-2.5 w-2.5 rounded-full bg-white shadow transition-transform duration-150"
            />
          </span>
        </button>
      )}

      {/* Output filename */}
      <div onPointerDown={(e) => e.stopPropagation()}>
        <input
          type="text"
          value={cfg.outputName}
          onChange={(e) => patch({ outputName: e.target.value })}
          placeholder={t.nodeLibrary.extraNodes.generatorNamePlaceholder}
          className="h-7 w-full rounded-lg border border-white/10 bg-[#141417] px-2.5 text-[11px] text-white placeholder:text-zinc-500 focus:border-blue-500/60 focus:outline-none select-text"
        />
      </div>

      {/* Embedded Prompt Textarea */}
      <textarea
        ref={textareaRef}
        onPointerDown={(e) => e.stopPropagation()}
        value={promptText}
        onChange={(e) => patch({ promptText: e.target.value })}
        placeholder={t.nodeLibrary.extraNodes.promptPlaceholder}
        rows={3}
        className={`h-[68px] w-full resize-none rounded-lg border border-white/[0.1] bg-[#0C0C10] px-2.5 py-1.5 text-[11px] leading-relaxed text-zinc-200 placeholder:text-zinc-600 focus:border-amber-400/60 focus:outline-none select-text ${
          isNodeSelected || isSelectedForEdit ? 'overflow-y-auto' : 'overflow-y-hidden'
        }`}
      />

      {/* Context badges */}
      <div className="flex min-h-[22px] flex-wrap items-center justify-between gap-1 rounded-md border border-white/[0.06] bg-white/[0.02] px-2 py-0.5 text-[9.5px] font-mono">
        <div className="flex flex-wrap items-center gap-1">
          {totalCtx === 0 ? (
            <span className="text-zinc-500">{t.nodeLibrary.extraNodes.generatorNoContext}</span>
          ) : (
            <>
              {(contextCounts?.audios ?? 0) > 0 && (
                <span className="rounded bg-orange-500/15 px-1.5 py-0.5 text-orange-300">
                  ♪ {contextCounts!.audios}
                </span>
              )}
              {(contextCounts?.images ?? 0) > 0 && (
                <span className="rounded bg-purple-500/15 px-1.5 py-0.5 text-purple-300">
                  IMG {contextCounts!.images}
                </span>
              )}
              {(contextCounts?.files ?? 0) > 0 && (
                <span className="rounded bg-yellow-500/15 px-1.5 py-0.5 text-yellow-300">
                  MD {contextCounts!.files}
                </span>
              )}
              {contextCounts?.hasStyle && (
                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300">
                  STYLE
                </span>
              )}
              {(contextCounts?.chunks ?? 0) > 0 && (
                <span className="rounded bg-yellow-500/20 px-1.5 py-0.5 text-yellow-200">
                  SC {contextCounts!.chunks}
                </span>
              )}
            </>
          )}
        </div>
        {hasTargets && (
          <span className="shrink-0 text-amber-300/90">
            → {targetScenes.length}
          </span>
        )}
      </div>

      {/* Auto-expanded batch pipeline panel when connected to at least 1 Empty Scene */}
      {hasTargets && (
        <div
          className="space-y-1.5 rounded-lg border border-amber-400/20 bg-amber-500/[0.04] p-2"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="grid grid-cols-2 gap-1 rounded-md border border-white/[0.08] bg-[#0C0C10] p-0.5">
            {(
              [
                { value: 'sequential', label: t.nodeLibrary.extraNodes.promptModeSequential },
                { value: 'parallel', label: t.nodeLibrary.extraNodes.promptModeParallel },
              ] as Array<{ value: PromptGenerationMode; label: string }>
            ).map((opt) => {
              const active = pipelineMode === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => patch({ pipelineMode: opt.value })}
                  className={`h-6 rounded px-1.5 text-[9.5px] font-medium transition-colors truncate ${
                    active
                      ? 'bg-amber-500/90 text-zinc-950 font-semibold'
                      : 'text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => patch({ autoRenderSequence: !autoRenderSequence })}
            className={`flex h-6 w-full items-center gap-2 rounded-md border px-2 text-[10px] transition-colors ${
              autoRenderSequence
                ? 'border-amber-400/40 bg-amber-500/12 text-amber-100'
                : 'border-white/[0.08] bg-white/[0.02] text-zinc-300 hover:bg-white/[0.06]'
            }`}
          >
            <span
              className={`flex h-3 w-3 shrink-0 items-center justify-center rounded border ${
                autoRenderSequence
                  ? 'border-amber-400 bg-amber-500 text-zinc-950'
                  : 'border-white/20 bg-[#0B0C10] text-transparent'
              }`}
            >
              <Check className="h-2 w-2" />
            </span>
            <span className="truncate">{t.nodeLibrary.extraNodes.promptAutoRender}</span>
          </button>
        </div>
      )}

      {/* Action row: Select (write in left chat) + Generate / Generate All */}
      {isRunning && progress ? (
        <div className="space-y-1.5" onPointerDown={(e) => e.stopPropagation()}>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
            <div
              className="h-full bg-amber-400 transition-all duration-200"
              style={{
                width: `${Math.max(
                  6,
                  Math.round((progress.current / Math.max(1, progress.total)) * 100)
                )}%`,
              }}
            />
          </div>
          <button
            type="button"
            onClick={() => onCancelGenerator?.(card.id)}
            className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 text-[11px] font-medium text-rose-200 hover:bg-rose-500/25"
          >
            <X className="h-3.5 w-3.5" />
            <span>
              {t.nodeLibrary.extraNodes.promptStopProgress(progress.current, progress.total)}
            </span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-[auto_1fr] gap-1.5" onPointerDown={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => onSelectForEdit?.(card.id)}
            className={`flex h-8 items-center justify-center gap-1 rounded-lg px-2.5 text-[11px] font-medium transition-colors ${
              isSelectedForEdit
                ? 'bg-blue-500 text-white'
                : 'border border-white/10 bg-white/[0.06] text-zinc-100 hover:bg-white/[0.12]'
            }`}
          >
            {isSelectedForEdit ? (
              <Check className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <Pencil className="h-3 w-3 shrink-0" />
            )}
            <span className="truncate">
              {isSelectedForEdit ? t.common.selected : t.common.select}
            </span>
          </button>

          <button
            type="button"
            disabled={!canRun}
            onClick={() => onRunGenerator?.(card)}
            className="flex h-8 items-center justify-center gap-1.5 rounded-lg bg-amber-500/90 px-2.5 text-[11px] font-semibold text-zinc-950 transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:bg-white/[0.06] disabled:text-zinc-500"
          >
            <Zap className="h-3.5 w-3.5 shrink-0 fill-current" />
            <span className="truncate">
              {hasTargets
                ? t.nodeLibrary.extraNodes.promptGenerateBtn(targetScenes.length)
                : lang === 'ru'
                  ? 'Сгенерировать'
                  : 'Generate'}
            </span>
          </button>
        </div>
      )}
    </div>
  );
};

export interface SubtitlesStyleBodyProps {
  card: CanvasCard;
  onUpdateSubtitlesConfig?: (cardId: string, next: SubtitlesStyleConfig) => void;
}

export const SubtitlesStyleNodeBody: React.FC<SubtitlesStyleBodyProps> = ({
  card,
  onUpdateSubtitlesConfig,
}) => {
  const { t } = useI18n();
  const cfg = card.subtitlesConfig ?? DEFAULT_SUBTITLES_CONFIG;
  const patch = (next: Partial<SubtitlesStyleConfig>) =>
    onUpdateSubtitlesConfig?.(card.id, { ...cfg, ...next });

  return (
    <div className="space-y-2.5 p-3" onPointerDown={(e) => e.stopPropagation()}>
      {/* Style Selector */}
      <div className="space-y-1">
        <span className="block font-mono text-[9.5px] uppercase tracking-wider text-zinc-500">
          {t.nodeLibrary.extraNodes.subtitlesStyleLabel}
        </span>
        <CustomSelect<SubtitleStyleMode>
          value={cfg.mode}
          accent="amber"
          ariaLabel={t.nodeLibrary.extraNodes.subtitlesStyleLabel}
          options={[
            { value: 'karaoke', label: t.nodeLibrary.extraNodes.subtitlesModeKaraoke },
            { value: 'classic', label: t.nodeLibrary.extraNodes.subtitlesModeClassic },
            { value: 'headline', label: t.nodeLibrary.extraNodes.subtitlesModeHeadline },
            { value: 'none', label: t.nodeLibrary.extraNodes.subtitlesModeNone },
          ]}
          onChange={(mode) => patch({ mode })}
        />
      </div>

      {/* Vertical Position */}
      <div className="space-y-1">
        <span className="block font-mono text-[9.5px] uppercase tracking-wider text-zinc-500">
          {t.nodeLibrary.extraNodes.subtitlesPosLabel}
        </span>
        <CustomSelect<SubtitlePosition>
          value={cfg.position}
          accent="amber"
          ariaLabel={t.nodeLibrary.extraNodes.subtitlesPosLabel}
          options={[
            { value: 'bottom', label: t.nodeLibrary.extraNodes.subtitlesPosBottom },
            { value: 'center', label: t.nodeLibrary.extraNodes.subtitlesPosCenter },
            { value: 'top', label: t.nodeLibrary.extraNodes.subtitlesPosTop },
          ]}
          onChange={(position) => patch({ position })}
        />
      </div>

      {/* Accent Color Picker */}
      <ColorField
        label={t.nodeLibrary.extraNodes.subtitlesAccentLabel}
        value={cfg.accentColor}
        onChange={(accentColor) => patch({ accentColor })}
      />

      {/* Font Size S / M / L */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10.5px] text-zinc-400">
          {t.nodeLibrary.extraNodes.subtitlesSizeLabel}
        </span>
        <div className="grid grid-cols-3 gap-1 rounded-lg border border-white/[0.08] bg-[#0C0C10] p-0.5">
          {(['S', 'M', 'L'] as SubtitleFontSize[]).map((sz) => {
            const active = cfg.fontSize === sz;
            return (
              <button
                key={sz}
                type="button"
                onClick={() => patch({ fontSize: sz })}
                className={`h-6 w-8 rounded-md font-mono text-[10.5px] font-semibold transition-colors ${
                  active
                    ? 'bg-amber-500/90 text-zinc-950'
                    : 'text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200'
                }`}
              >
                {sz}
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Micro-Preview */}
      <div className="flex h-10 items-center justify-center rounded-lg border border-white/[0.06] bg-[#09090D] px-2 text-center">
        {cfg.mode === 'none' ? (
          <span className="font-mono text-[10px] text-zinc-600">—</span>
        ) : (
          <span
            className={`font-semibold tracking-tight text-zinc-100 ${
              cfg.fontSize === 'S'
                ? 'text-[10px]'
                : cfg.fontSize === 'L'
                  ? 'text-[13.5px]'
                  : 'text-[11.5px]'
            }`}
          >
            {cfg.mode === 'karaoke' ? (
              <>
                <span className="text-zinc-400">CRODS </span>
                <span style={{ color: normalizeHexColor(cfg.accentColor, '#FACC15') }}>LIVE</span>
                <span className="text-zinc-400"> CUT</span>
              </>
            ) : cfg.mode === 'headline' ? (
              <span style={{ color: normalizeHexColor(cfg.accentColor, '#FACC15') }}>
                KEY HEADLINE
              </span>
            ) : (
              'Classic subtitle phrase'
            )}
          </span>
        )}
      </div>
    </div>
  );
};

export interface VideoTrimBodyProps {
  card: CanvasCard;
  sourceCard?: CanvasCard;
  onUpdateTrimConfig?: (cardId: string, next: VideoTrimConfig) => void;
}

const TRIM_SPEED_OPTIONS: VideoTrimSpeed[] = [0.75, 1, 1.25, 1.5];

export const VideoTrimNodeBody: React.FC<VideoTrimBodyProps> = ({
  card,
  sourceCard,
  onUpdateTrimConfig,
}) => {
  const { t } = useI18n();
  const cfg = card.trimConfig ?? DEFAULT_TRIM_CONFIG;
  const patch = (next: Partial<VideoTrimConfig>) =>
    onUpdateTrimConfig?.(card.id, { ...cfg, ...next });

  const [startDraft, setStartDraft] = useState<string>(() => String(cfg.startSec));
  const [endDraft, setEndDraft] = useState<string>(() => String(cfg.endSec));

  useEffect(() => {
    setStartDraft(String(cfg.startSec));
  }, [cfg.startSec]);

  useEffect(() => {
    setEndDraft(String(cfg.endSec));
  }, [cfg.endSec]);

  const commitStart = () => {
    const parsed = parseFloat(startDraft.replace(',', '.').trim());
    const nextStart = Number.isFinite(parsed) ? Math.max(0, Math.round(parsed * 100) / 100) : cfg.startSec;
    const nextEnd = Math.max(Math.round((nextStart + 0.2) * 100) / 100, cfg.endSec);
    setStartDraft(String(nextStart));
    setEndDraft(String(nextEnd));
    if (nextStart !== cfg.startSec || nextEnd !== cfg.endSec) {
      patch({ startSec: nextStart, endSec: nextEnd });
    }
  };

  const commitEnd = () => {
    const parsed = parseFloat(endDraft.replace(',', '.').trim());
    const minEnd = Math.round((cfg.startSec + 0.2) * 100) / 100;
    const nextEnd = Number.isFinite(parsed) ? Math.max(minEnd, Math.round(parsed * 100) / 100) : cfg.endSec;
    setEndDraft(String(nextEnd));
    if (nextEnd !== cfg.endSec) {
      patch({ endSec: nextEnd });
    }
  };

  const dur = Math.max(0, (cfg.endSec - cfg.startSec) / (cfg.speed || 1));

  return (
    <div className="space-y-2.5 p-3" onPointerDown={(e) => e.stopPropagation()}>
      <div className="flex h-[24px] items-center justify-between gap-2 rounded-md border border-white/[0.06] bg-white/[0.02] px-2 text-[10px]">
        <span
          className={`truncate font-mono ${sourceCard ? 'text-zinc-200' : 'text-zinc-500 italic'}`}
        >
          {sourceCard
            ? t.nodeLibrary.extraNodes.trimSourceConnected(sourceCard.title || sourceCard.fileName || 'Media')
            : t.nodeLibrary.extraNodes.trimSourceMissing}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block font-mono text-[9px] uppercase tracking-wider text-zinc-500">
            {t.nodeLibrary.extraNodes.trimStartLabel}
          </span>
          <input
            type="text"
            inputMode="decimal"
            value={startDraft}
            onChange={(e) => {
              const raw = e.target.value;
              if (/^[0-9]*[.,]?[0-9]*$/.test(raw)) {
                setStartDraft(raw);
              }
            }}
            onBlur={commitStart}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitStart();
                (e.currentTarget as HTMLInputElement).blur();
              } else if (e.key === 'Escape') {
                setStartDraft(String(cfg.startSec));
                (e.currentTarget as HTMLInputElement).blur();
              }
            }}
            className="h-7 w-full rounded-lg border border-white/10 bg-[#141417] px-2 font-mono text-[11px] text-white focus:border-blue-500/60 focus:outline-none select-text"
          />
        </label>
        <label className="space-y-1">
          <span className="block font-mono text-[9px] uppercase tracking-wider text-zinc-500">
            {t.nodeLibrary.extraNodes.trimEndLabel}
          </span>
          <input
            type="text"
            inputMode="decimal"
            value={endDraft}
            onChange={(e) => {
              const raw = e.target.value;
              if (/^[0-9]*[.,]?[0-9]*$/.test(raw)) {
                setEndDraft(raw);
              }
            }}
            onBlur={commitEnd}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitEnd();
                (e.currentTarget as HTMLInputElement).blur();
              } else if (e.key === 'Escape') {
                setEndDraft(String(cfg.endSec));
                (e.currentTarget as HTMLInputElement).blur();
              }
            }}
            className="h-7 w-full rounded-lg border border-white/10 bg-[#141417] px-2 font-mono text-[11px] text-white focus:border-blue-500/60 focus:outline-none select-text"
          />
        </label>
      </div>

      <div className="flex items-center justify-between gap-2">
        <div className="flex-1 space-y-1">
          <span className="block font-mono text-[9px] uppercase tracking-wider text-zinc-500">
            {t.nodeLibrary.extraNodes.trimSpeedLabel}
          </span>
          <CustomSelect<VideoTrimSpeed>
            value={cfg.speed}
            ariaLabel={t.nodeLibrary.extraNodes.trimSpeedLabel}
            options={TRIM_SPEED_OPTIONS.map((sp) => ({
              value: sp,
              label: `${sp.toFixed(sp === 1 || sp === 1.5 ? 2 : 2).replace(/\.00$/, '.0')}x`,
            }))}
            onChange={(speed) => patch({ speed })}
          />
        </div>
        <div className="shrink-0 pt-4 font-mono text-[10.5px] text-zinc-400 tabular-nums">
          ≈ {dur.toFixed(1)}s
        </div>
      </div>

      <button
        type="button"
        onClick={() => patch({ mute: !cfg.mute })}
        className={`flex h-7 w-full items-center gap-2 rounded-lg border px-2 text-[10.5px] transition-colors ${
          cfg.mute
            ? 'border-blue-500/40 bg-blue-500/15 text-blue-200'
            : 'border-white/[0.08] bg-white/[0.02] text-zinc-300 hover:bg-white/[0.06]'
        }`}
      >
        <span
          className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border ${
            cfg.mute
              ? 'border-blue-400 bg-blue-500 text-white'
              : 'border-white/20 bg-[#0B0C10] text-transparent'
          }`}
        >
          <Check className="h-2.5 w-2.5" />
        </span>
        <VolumeX className="h-3 w-3 shrink-0 opacity-75" />
        <span className="truncate">{t.nodeLibrary.extraNodes.trimMuteLabel}</span>
      </button>
    </div>
  );
};

export interface ImagePrepBodyProps {
  card: CanvasCard;
  imageCard?: CanvasCard;
  onUpdateImagePrepConfig?: (cardId: string, next: ImagePrepConfig) => void;
}

export const ImagePrepNodeBody: React.FC<ImagePrepBodyProps> = ({
  card,
  imageCard,
  onUpdateImagePrepConfig,
}) => {
  const { t } = useI18n();
  const cfg = card.imagePrepConfig ?? DEFAULT_IMAGE_PREP_CONFIG;
  const patch = (next: Partial<ImagePrepConfig>) =>
    onUpdateImagePrepConfig?.(card.id, { ...cfg, ...next });

  const { filter } = buildImagePrepCssSummary(cfg);
  const previewSrc = imageCard?.previewImageUrl || imageCard?.mediaUrl;

  const toggles: Array<{ key: keyof ImagePrepConfig; label: string }> = [
    { key: 'bwContrast', label: t.nodeLibrary.extraNodes.imagePrepBw },
    { key: 'filmGrain', label: t.nodeLibrary.extraNodes.imagePrepGrain },
    { key: 'vignette', label: t.nodeLibrary.extraNodes.imagePrepVignette },
    { key: 'frameRadius', label: t.nodeLibrary.extraNodes.imagePrepFrame },
  ];

  return (
    <div className="space-y-2 p-3" onPointerDown={(e) => e.stopPropagation()}>
      {/* Live Mini Preview */}
      <div
        className={`relative flex h-[74px] w-full items-center justify-center overflow-hidden bg-[#08080C] transition-all ${
          cfg.frameRadius
            ? 'rounded-[12px] border border-white/20'
            : 'rounded-md border border-white/[0.06]'
        }`}
      >
        {previewSrc ? (
          <img
            src={previewSrc}
            alt={imageCard?.title || 'Preview'}
            className="h-full w-full object-cover transition-all duration-150"
            style={{ filter }}
          />
        ) : (
          <div className="flex items-center gap-1.5 text-[10px] text-zinc-500">
            <ImageIcon className="h-3.5 w-3.5 text-purple-400/70" />
            <span>{t.nodeLibrary.extraNodes.imagePrepNoImage}</span>
          </div>
        )}
        {cfg.filmGrain && (
          <div
            className="pointer-events-none absolute inset-0 opacity-20 mix-blend-overlay"
            style={{
              backgroundImage:
                'radial-gradient(rgba(255,255,255,0.65) 0.5px, transparent 0.5px)',
              backgroundSize: '3px 3px',
            }}
          />
        )}
        {cfg.vignette && (
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(circle, transparent 48%, rgba(0,0,0,0.68) 100%)',
            }}
          />
        )}
      </div>

      {/* 4 Toggles */}
      <div className="space-y-1">
        {toggles.map((item) => {
          const active = Boolean(cfg[item.key]);
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => patch({ [item.key]: !active })}
              className={`flex h-6 w-full items-center justify-between gap-2 rounded-md border px-2 text-[10.5px] transition-colors ${
                active
                  ? 'border-purple-500/40 bg-purple-500/15 text-purple-100'
                  : 'border-white/[0.06] bg-white/[0.02] text-zinc-300 hover:bg-white/[0.06]'
              }`}
            >
              <span className="truncate">{item.label}</span>
              <span
                className={`h-2 w-2 shrink-0 rounded-full transition-colors ${
                  active ? 'bg-purple-400' : 'bg-white/15'
                }`}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
};

export interface PremiereXmlBodyProps {
  card: CanvasCard;
  isSelectedForEdit: boolean;
  mediaCard?: CanvasCard;
  scriptCard?: CanvasCard;
  onUpdatePremiereXmlConfig?: (cardId: string, next: PremiereXmlConfig) => void;
  onGeneratePremiereXml?: (card: CanvasCard) => void;
  onSelectForEdit?: (cardId: string) => void;
}

const THRESHOLD_OPTIONS: PremiereSilenceThresholdDb[] = [-35, -30, -25];
const MIN_PAUSE_OPTIONS: PremiereMinPauseSec[] = [0.3, 0.5, 0.8];

export const PremiereXmlNodeBody: React.FC<PremiereXmlBodyProps> = ({
  card,
  isSelectedForEdit,
  mediaCard,
  scriptCard,
  onUpdatePremiereXmlConfig,
  onGeneratePremiereXml,
  onSelectForEdit,
}) => {
  const { t } = useI18n();
  const cfg = card.premiereXmlConfig ?? DEFAULT_PREMIERE_XML_CONFIG;
  const isBusy = card.status === 'rendering';
  const patch = (next: Partial<PremiereXmlConfig>) =>
    onUpdatePremiereXmlConfig?.(card.id, { ...cfg, ...next });

  const handleDownloadXml = () => {
    if (cfg.xmlUrl) {
      const a = document.createElement('a');
      a.href = cfg.xmlUrl;
      a.download = cfg.xmlFileName || 'rough_cut.xml';
      document.body.appendChild(a);
      a.click();
      a.remove();
      return;
    }
    if (cfg.xmlContent) {
      const blob = new Blob([cfg.xmlContent], { type: 'application/xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = cfg.xmlFileName || 'rough_cut.xml';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  };

  return (
    <div className="space-y-2 p-3" onPointerDown={(e) => e.stopPropagation()}>
      {/* Connected inputs summary */}
      <div className="space-y-1">
        <div className="flex h-[22px] items-center rounded-md border border-white/[0.06] bg-white/[0.02] px-2 font-mono text-[9.5px]">
          <span className={`truncate ${mediaCard ? 'text-zinc-200' : 'text-zinc-500 italic'}`}>
            {mediaCard
              ? t.nodeLibrary.extraNodes.xmlSourceLabel(
                  mediaCard.customName || mediaCard.fileName || mediaCard.title
                )
              : t.nodeLibrary.extraNodes.xmlNoSource}
          </span>
        </div>
        {scriptCard && (
          <div className="flex h-[20px] items-center rounded-md border border-amber-500/20 bg-amber-500/[0.05] px-2 font-mono text-[9.5px] text-amber-200/90">
            <span className="truncate">
              {t.nodeLibrary.extraNodes.xmlScriptLabel(scriptCard.fileName || scriptCard.title)}
            </span>
          </div>
        )}
      </div>

      {/* Threshold & Min Pause */}
      <div className="grid grid-cols-2 gap-1.5">
        <div className="space-y-1">
          <span className="block font-mono text-[9px] uppercase tracking-wider text-zinc-500">
            {t.nodeLibrary.extraNodes.xmlThresholdLabel}
          </span>
          <CustomSelect<PremiereSilenceThresholdDb>
            value={cfg.silenceThresholdDb}
            accent="amber"
            ariaLabel={t.nodeLibrary.extraNodes.xmlThresholdLabel}
            options={THRESHOLD_OPTIONS.map((db) => ({ value: db, label: `${db} dB` }))}
            onChange={(silenceThresholdDb) => patch({ silenceThresholdDb })}
          />
        </div>
        <div className="space-y-1">
          <span className="block font-mono text-[9px] uppercase tracking-wider text-zinc-500">
            {t.nodeLibrary.extraNodes.xmlMinPauseLabel}
          </span>
          <CustomSelect<PremiereMinPauseSec>
            value={cfg.minPauseSec}
            accent="amber"
            ariaLabel={t.nodeLibrary.extraNodes.xmlMinPauseLabel}
            options={MIN_PAUSE_OPTIONS.map((sec) => ({ value: sec, label: `${sec}s` }))}
            onChange={(minPauseSec) => patch({ minPauseSec })}
          />
        </div>
      </div>

      {/* Error */}
      {cfg.errorMessage && (
        <p className="rounded-md border border-rose-500/25 bg-rose-500/10 px-2 py-1 text-[10px] text-rose-300">
          {cfg.errorMessage}
        </p>
      )}

      {/* Action Row: Create XML (0 ₽) */}
      <button
        type="button"
        disabled={!mediaCard || isBusy}
        onClick={() => onGeneratePremiereXml?.(card)}
        className="flex h-7 w-full items-center justify-center gap-1.5 rounded-lg bg-amber-500/90 px-2.5 text-[11px] font-semibold text-zinc-950 transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:bg-white/[0.08] disabled:text-zinc-500"
      >
        {isBusy ? (
          <>
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>{t.nodeLibrary.extraNodes.xmlGenerating}</span>
          </>
        ) : (
          <>
            <FileCode2 className="h-3.5 w-3.5" />
            <span>{t.nodeLibrary.extraNodes.xmlGenerateBtn}</span>
          </>
        )}
      </button>

      {/* Output XML badge + direct download */}
      {(cfg.xmlUrl || cfg.xmlContent) && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/25 bg-amber-500/[0.06] px-2 py-1.5">
          <div className="min-w-0">
            <div className="truncate font-mono text-[10px] font-medium text-amber-200">
              {cfg.xmlFileName || 'rough_cut.xml'}
            </div>
            {(cfg.clipsCount ?? 0) > 0 && (
              <div className="font-mono text-[9px] text-amber-300/75">
                {t.nodeLibrary.extraNodes.xmlReadyMeta(
                  cfg.clipsCount ?? 0,
                  (cfg.keptDurationSec ?? 0).toFixed(1)
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={handleDownloadXml}
            className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-amber-400/35 bg-amber-500/20 px-2 text-[10px] font-medium text-amber-100 hover:bg-amber-500/30"
          >
            <Download className="h-3 w-3" />
            <span>{t.nodeLibrary.extraNodes.xmlDownloadBtn}</span>
          </button>
        </div>
      )}

      {/* Select for Chat (timecode XML mode) */}
      <button
        type="button"
        onClick={() => onSelectForEdit?.(card.id)}
        className={`flex h-7 w-full items-center justify-center gap-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
          isSelectedForEdit
            ? 'bg-blue-500 text-white shadow-[0_0_16px_rgba(59,130,246,0.35)]'
            : 'bg-white/[0.08] text-zinc-100 hover:bg-white/[0.15]'
        }`}
      >
        {isSelectedForEdit ? (
          <Check className="h-3.5 w-3.5" />
        ) : (
          <Pencil className="h-3 w-3" />
        )}
        <span className="truncate">
          {isSelectedForEdit ? t.common.selected : t.common.select}
        </span>
      </button>
    </div>
  );
};

// Lightweight static Blueprint card icons exported for header reuse
export const EXTRA_NODE_ICONS = {
  prompt: Wand2,
  sequence: Layers,
  style: Palette,
  splitter: Scissors,
  ducking: SlidersHorizontal,
  generator: Sparkles,
  subtitles: Captions,
  trim: Film,
  'image-prep': ImageIcon,
  'premiere-xml': FileCode2,
};
