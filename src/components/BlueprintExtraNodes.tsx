import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronDown,
  Film,
  Layers,
  Mic,
  Music,
  Palette,
  Pencil,
  Play,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { useNodeScrollGuard } from '../hooks/useNodeScrollGuard';
import type {
  AudioDuckingConfig,
  CanvasCard,
  GeneratorConfig,
  GeneratorOutputMode,
  ScriptChunkDurationSec,
  ScriptSplitterConfig,
  SequenceConfig,
  SequenceTransition,
  StyleFontFamily,
  StyleTempo,
  StyleVariablesConfig,
} from '../types/studio';
import {
  DEFAULT_DUCKING_CONFIG,
  DEFAULT_GENERATOR_CONFIG,
  DEFAULT_SEQUENCE_CONFIG,
  DEFAULT_SPLITTER_CONFIG,
  DEFAULT_STYLE_CONFIG,
  normalizeHexColor,
  splitScriptLocally,
} from '../utils/scriptSplitter';

const DURATION_OPTIONS: ScriptChunkDurationSec[] = [6, 8, 10, 12];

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
            className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-zinc-100 text-[11.5px] font-semibold text-zinc-950 transition-colors hover:bg-white disabled:cursor-not-allowed disabled:bg-white/[0.08] disabled:text-zinc-500"
          >
            <Film className="h-3.5 w-3.5" />
            <span>{t.nodeLibrary.extraNodes.sequenceRenderBtn}</span>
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
  onUpdateSplitterConfig?: (cardId: string, next: ScriptSplitterConfig) => void;
}

export const ScriptSplitterNodeBody: React.FC<ScriptSplitterBodyProps> = ({
  card,
  isSelected,
  linkedFileText,
  onUpdateSplitterConfig,
}) => {
  const { t } = useI18n();
  const cfg = card.splitterConfig ?? DEFAULT_SPLITTER_CONFIG;
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const chunksRef = useRef<HTMLDivElement>(null);
  useNodeScrollGuard(textareaRef, isSelected, `${cfg.rawText.length}`);
  useNodeScrollGuard(chunksRef, isSelected, `${cfg.chunks.length}`);

  const handleSplit = () => {
    const sourceText = (cfg.rawText || linkedFileText || '').trim();
    const chunks = splitScriptLocally(sourceText, cfg.targetDurationSec);
    onUpdateSplitterConfig?.(card.id, {
      ...cfg,
      rawText: sourceText,
      chunks,
    });
  };

  return (
    <div className="space-y-2 p-3">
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

      <div className="flex items-center gap-1.5" onPointerDown={(e) => e.stopPropagation()}>
        <CustomSelect<ScriptChunkDurationSec>
          value={cfg.targetDurationSec}
          accent="amber"
          className="w-[74px] shrink-0 font-mono"
          menuMinWidth={136}
          ariaLabel={t.nodeLibrary.extraNodes.splitterDurationLabel}
          options={DURATION_OPTIONS.map((sec) => ({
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
          onClick={handleSplit}
          className="flex h-7 flex-1 items-center justify-center gap-1 rounded-md bg-amber-500/90 px-2.5 text-[11px] font-semibold text-zinc-950 transition-colors hover:bg-amber-400"
        >
          <Scissors className="h-3 w-3" />
          <span>{t.nodeLibrary.extraNodes.splitterSplitBtn}</span>
        </button>
      </div>

      <div className="flex h-[14px] items-center justify-between font-mono text-[9.5px] text-zinc-500">
        <span>
          {cfg.chunks.length > 0
            ? t.nodeLibrary.extraNodes.splitterChunkCount(cfg.chunks.length)
            : t.nodeLibrary.extraNodes.splitterNoChunks}
        </span>
        <span>{t.nodeLibrary.extraNodes.splitterWordsPerSec}</span>
      </div>

      {cfg.chunks.length > 0 && (
        <div
          ref={chunksRef}
          className={`space-y-1 ${
            isSelected ? 'overflow-y-auto' : 'overflow-hidden'
          }`}
        >
          {cfg.chunks.map((chunk) => (
            <div
              key={chunk.id}
              className="flex h-[32px] items-center justify-between gap-2 rounded-md border border-amber-500/20 bg-amber-500/[0.05] px-2"
              title={chunk.text}
            >
              <span className="truncate text-[10px] text-zinc-200">{chunk.text}</span>
              <span className="shrink-0 font-mono text-[9px] text-amber-300/90">
                {chunk.label} · {chunk.timecode}
              </span>
            </div>
          ))}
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
        <div className="flex h-[24px] items-center justify-between gap-2 rounded-md border border-orange-500/25 bg-orange-500/[0.06] px-2 text-[10.5px]">
          <span className="flex items-center gap-1 text-orange-300">
            <Mic className="h-3 w-3" />
            {t.nodeLibrary.extraNodes.duckingVoice}
          </span>
          <span className="truncate font-mono text-[10px] text-zinc-200">
            {voiceCard ? voiceCard.customName || voiceCard.title : t.nodeLibrary.extraNodes.duckingNotConnected}
          </span>
        </div>
        <div className="flex h-[24px] items-center justify-between gap-2 rounded-md border border-orange-500/20 bg-white/[0.02] px-2 text-[10.5px]">
          <span className="flex items-center gap-1 text-orange-200/80">
            <Music className="h-3 w-3" />
            {t.nodeLibrary.extraNodes.duckingMusic}
          </span>
          <span className="truncate font-mono text-[10px] text-zinc-200">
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
  contextCounts?: {
    audios: number;
    images: number;
    files: number;
    hasStyle: boolean;
    chunks: number;
  };
  onUpdateGeneratorConfig?: (cardId: string, next: GeneratorConfig) => void;
  onSelectForEdit?: (cardId: string) => void;
}

export const GeneratorNodeBody: React.FC<GeneratorBodyProps> = ({
  card,
  isSelectedForEdit,
  contextCounts,
  onUpdateGeneratorConfig,
  onSelectForEdit,
}) => {
  const { t } = useI18n();
  const cfg = card.generatorConfig ?? DEFAULT_GENERATOR_CONFIG;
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
      : cfg.mode === 'markdown'
        ? 'bg-yellow-400'
        : 'bg-zinc-100';

  return (
    <div className="space-y-2.5 p-3">
      <div className="space-y-1" onPointerDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <span className="font-mono text-[9.5px] uppercase tracking-wider text-zinc-500">
            {t.nodeLibrary.extraNodes.generatorModeLabel}
          </span>
          <span className={`h-2 w-2 rounded-full ${modeDotColor}`} />
        </div>
        <CustomSelect<GeneratorOutputMode>
          value={cfg.mode}
          accent={cfg.mode === 'markdown' ? 'amber' : 'blue'}
          ariaLabel={t.nodeLibrary.extraNodes.generatorModeLabel}
          options={[
            { value: 'video', label: t.nodeLibrary.extraNodes.generatorModeVideo },
            { value: 'image', label: t.nodeLibrary.extraNodes.generatorModeImage },
            { value: 'markdown', label: t.nodeLibrary.extraNodes.generatorModeMarkdown },
          ]}
          onChange={(mode) => patch({ mode })}
        />
      </div>

      <div className="space-y-1" onPointerDown={(e) => e.stopPropagation()}>
        <input
          type="text"
          value={cfg.outputName}
          onChange={(e) => patch({ outputName: e.target.value })}
          placeholder={t.nodeLibrary.extraNodes.generatorNamePlaceholder}
          className="h-7 w-full rounded-lg border border-white/10 bg-[#141417] px-2.5 text-[11px] text-white placeholder:text-zinc-500 focus:border-blue-500/60 focus:outline-none select-text"
        />
      </div>

      <div className="flex min-h-[24px] flex-wrap items-center gap-1 rounded-md border border-white/[0.06] bg-white/[0.02] px-2 py-1 text-[9.5px] font-mono">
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

      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => onSelectForEdit?.(card.id)}
        className={`flex h-8 w-full items-center justify-center gap-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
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
  sequence: Layers,
  style: Palette,
  splitter: Scissors,
  ducking: SlidersHorizontal,
  generator: Sparkles,
};
