import React, { useEffect, useRef, useState } from 'react';
import { GripVertical, Trash2 } from 'lucide-react';
import { GROUP_COLORS } from '../data/presets';
import { useI18n } from '../i18n';
import type {
  CanvasGroupFrame,
  CanvasTextSticker,
  GroupColor,
  StickerFont,
  StickerSize,
  StickerStyle,
} from '../types/studio';

const FONT_CLASS: Record<StickerFont, string> = {
  sans: 'font-sans',
  serif: 'font-serif',
  mono: 'font-mono',
};

const SIZE_CLASS: Record<StickerSize, string> = {
  sm: 'text-[13px] leading-snug',
  md: 'text-[17px] leading-snug font-medium',
  lg: 'text-[24px] leading-tight font-semibold tracking-tight',
  xl: 'text-[34px] leading-[1.1] font-bold tracking-tight',
};

const FONT_OPTIONS: Array<{ id: StickerFont; label: string }> = [
  { id: 'sans', label: 'Aa' },
  { id: 'serif', label: 'Serif' },
  { id: 'mono', label: 'Mono' },
];

const SIZE_OPTIONS: Array<{ id: StickerSize; label: string }> = [
  { id: 'sm', label: 'S' },
  { id: 'md', label: 'M' },
  { id: 'lg', label: 'L' },
  { id: 'xl', label: 'XL' },
];

interface GroupFrameNodeProps {
  frame: CanvasGroupFrame;
  zoom: number;
  onStartDrag?: (frameId: string, clientX: number, clientY: number) => boolean;
  onMoveDelta: (frameId: string, dx: number, dy: number) => void;
  onUpdate: (frameId: string, patch: Partial<CanvasGroupFrame>) => void;
  onDelete: (frameId: string) => void;
}

export const GroupFrameNode: React.FC<GroupFrameNodeProps> = ({
  frame,
  zoom,
  onStartDrag,
  onMoveDelta,
  onUpdate,
  onDelete,
}) => {
  const { t } = useI18n();
  const [isDragging, setIsDragging] = useState(false);
  const [isResizing, setIsResizing] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState(frame.title);
  const [isHovered, setIsHovered] = useState(false);

  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  const resizeStartRef = useRef<{
    startX: number;
    startY: number;
    origW: number;
    origH: number;
  } | null>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);

  const colorTheme = GROUP_COLORS.find((c) => c.id === frame.color) ?? GROUP_COLORS[0];

  useEffect(() => {
    setDraftTitle(frame.title);
  }, [frame.title]);

  useEffect(() => {
    if (isEditingTitle) {
      titleInputRef.current?.focus();
      titleInputRef.current?.select();
    }
  }, [isEditingTitle]);

  useEffect(() => {
    if (!isDragging) return;
    const onMove = (e: PointerEvent) => {
      if (!lastPointerRef.current) return;
      const dx = (e.clientX - lastPointerRef.current.x) / zoom;
      const dy = (e.clientY - lastPointerRef.current.y) / zoom;
      if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return;
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
      onMoveDelta(frame.id, dx, dy);
    };
    const onUp = () => {
      setIsDragging(false);
      lastPointerRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [frame.id, isDragging, onMoveDelta, zoom]);

  useEffect(() => {
    if (!isResizing) return;
    const onMove = (e: PointerEvent) => {
      if (!resizeStartRef.current) return;
      const dw = (e.clientX - resizeStartRef.current.startX) / zoom;
      const dh = (e.clientY - resizeStartRef.current.startY) / zoom;
      onUpdate(frame.id, {
        width: Math.max(220, Math.round(resizeStartRef.current.origW + dw)),
        height: Math.max(160, Math.round(resizeStartRef.current.origH + dh)),
      });
    };
    const onUp = () => {
      setIsResizing(false);
      resizeStartRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [frame.id, isResizing, onUpdate, zoom]);

  const commitTitle = () => {
    const next = draftTitle.trim() || t.canvas.groupDefaultFallback;
    onUpdate(frame.id, { title: next });
    setIsEditingTitle(false);
  };

  return (
    <div
      data-node-id={frame.id}
      data-group-frame-id={frame.id}
      onPointerEnter={() => setIsHovered(true)}
      onPointerLeave={() => setIsHovered(false)}
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        transform: `translate3d(${frame.x}px, ${frame.y}px, 0)`,
        width: `${frame.width}px`,
        height: `${frame.height}px`,
        backgroundColor: colorTheme.bg,
        borderColor: colorTheme.border,
      }}
      className="pointer-events-none rounded-2xl border transition-shadow duration-150 select-none"
    >
      {/* Top draggable header */}
      <div
        onPointerDown={(e) => {
          if (e.button !== 0 || isEditingTitle) return;
          if ((e.target as HTMLElement).closest('button, input')) return;
          e.stopPropagation();
          if (onStartDrag && onStartDrag(frame.id, e.clientX, e.clientY)) {
            return;
          }
          setIsDragging(true);
          lastPointerRef.current = { x: e.clientX, y: e.clientY };
        }}
        className="pointer-events-auto absolute -top-9 left-0 flex max-w-full items-center gap-2"
      >
        <div
          style={{
            backgroundColor: colorTheme.badgeBg,
            borderColor: colorTheme.border,
            color: colorTheme.text,
          }}
          className="inline-flex h-7 cursor-grab items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold backdrop-blur-md active:cursor-grabbing"
          onDoubleClick={(e) => {
            e.stopPropagation();
            setIsEditingTitle(true);
          }}
          title={t.canvas.groupHeaderTitle}
        >
          <GripVertical className="h-3 w-3 shrink-0 opacity-70" />
          {isEditingTitle ? (
            <input
              ref={titleInputRef}
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitTitle();
                if (e.key === 'Escape') {
                  setDraftTitle(frame.title);
                  setIsEditingTitle(false);
                }
              }}
              onPointerDown={(e) => e.stopPropagation()}
              className="w-36 bg-transparent text-xs font-semibold text-white focus:outline-none select-text"
            />
          ) : (
            <span className="truncate max-w-[260px]">{frame.title}</span>
          )}
        </div>

        {/* Hover color & delete toolbar */}
        {(isHovered || isDragging || isResizing) && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="flex items-center gap-1 rounded-lg border border-white/[0.12] bg-[#121218]/92 px-1.5 py-1 shadow-xl backdrop-blur-md"
          >
            {GROUP_COLORS.map((col) => {
              const colLabel = t.canvas.groupColors[col.id as GroupColor] ?? col.label;
              return (
                <button
                  key={col.id}
                  type="button"
                  title={colLabel}
                  aria-label={colLabel}
                  onClick={() => onUpdate(frame.id, { color: col.id as GroupColor })}
                  className={`h-3.5 w-3.5 rounded-full border transition-transform hover:scale-125 ${
                    frame.color === col.id ? 'border-white scale-110' : 'border-white/25'
                  }`}
                  style={{ backgroundColor: col.swatch }}
                />
              );
            })}
            <div className="mx-0.5 h-3.5 w-px bg-white/[0.1]" />
            <button
              type="button"
              onClick={() => onDelete(frame.id)}
              title={t.canvas.groupDeleteFrameTitle}
              aria-label={t.canvas.groupDeleteFrameTitle}
              className="rounded p-0.5 text-zinc-400 hover:bg-white/[0.08] hover:text-rose-300"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        )}
      </div>

      {/* Bottom-right resize handle */}
      <button
        type="button"
        aria-label={t.canvas.groupResizeTitle}
        title={t.canvas.groupResizeTitle}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          setIsResizing(true);
          resizeStartRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            origW: frame.width,
            origH: frame.height,
          };
        }}
        className="pointer-events-auto absolute bottom-1.5 right-1.5 flex h-5 w-5 cursor-nwse-resize items-end justify-end rounded p-0.5 text-zinc-400/70 hover:text-white"
      >
        <svg viewBox="0 0 12 12" className="h-3 w-3" fill="none">
          <path
            d="M11 3L3 11M11 7L7 11"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      </button>
    </div>
  );
};

interface TextStickerNodeProps {
  sticker: CanvasTextSticker;
  zoom: number;
  isMultiSelected?: boolean;
  onToggleMultiSelect?: (stickerId: string) => void;
  onStartGroupDrag?: (stickerId: string, clientX: number, clientY: number) => boolean;
  onUpdate: (stickerId: string, patch: Partial<CanvasTextSticker>) => void;
  onDelete: (stickerId: string) => void;
}

export const TextStickerNode: React.FC<TextStickerNodeProps> = ({
  sticker,
  zoom,
  isMultiSelected = false,
  onToggleMultiSelect,
  onStartGroupDrag,
  onUpdate,
  onDelete,
}) => {
  const { t } = useI18n();
  const [isDragging, setIsDragging] = useState(false);
  const [isResizing, setIsResizing] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isPinned, setIsPinned] = useState(false);
  const [draftText, setDraftText] = useState(sticker.text);

  const rootRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const dragOriginRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const resizeOriginRef = useRef<{
    startX: number;
    origW: number;
  } | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const colorTheme = GROUP_COLORS.find((c) => c.id === sticker.color) ?? GROUP_COLORS[0];

  useEffect(() => {
    setDraftText(sticker.text);
  }, [sticker.text]);

  useEffect(() => {
    if (isEditing) {
      textareaRef.current?.focus();
      textareaRef.current?.select();
    }
  }, [isEditing]);

  // Dismiss pinned toolbar when clicking outside this sticker.
  useEffect(() => {
    if (!isPinned) return;
    const handleOutside = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setIsPinned(false);
      }
    };
    window.addEventListener('pointerdown', handleOutside);
    return () => window.removeEventListener('pointerdown', handleOutside);
  }, [isPinned]);

  useEffect(() => {
    if (!isDragging) return;
    const onMove = (e: PointerEvent) => {
      if (!dragOriginRef.current) return;
      const dx = (e.clientX - dragOriginRef.current.startX) / zoom;
      const dy = (e.clientY - dragOriginRef.current.startY) / zoom;
      onUpdate(sticker.id, {
        x: Math.round(dragOriginRef.current.origX + dx),
        y: Math.round(dragOriginRef.current.origY + dy),
      });
    };
    const onUp = () => {
      setIsDragging(false);
      dragOriginRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [isDragging, onUpdate, sticker.id, zoom]);

  useEffect(() => {
    if (!isResizing) return;
    const onMove = (e: PointerEvent) => {
      if (!resizeOriginRef.current) return;
      const dw = (e.clientX - resizeOriginRef.current.startX) / zoom;
      const nextWidth = Math.min(900, Math.max(80, Math.round(resizeOriginRef.current.origW + dw)));
      onUpdate(sticker.id, { width: nextWidth });
    };
    const onUp = () => {
      setIsResizing(false);
      resizeOriginRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [isResizing, onUpdate, sticker.id, zoom]);

  const commitText = () => {
    onUpdate(sticker.id, { text: draftText.trim() || t.canvas.stickerHeadingFallback });
    setIsEditing(false);
  };

  const styleOptions: Array<{ id: StickerStyle; label: string }> = [
    { id: 'plain', label: t.canvas.stickerStyles.plain },
    { id: 'glass', label: t.canvas.stickerStyles.glass },
    { id: 'badge', label: t.canvas.stickerStyles.badge },
  ];

  const showControls = isHovered || isPinned || isEditing || isDragging || isResizing;

  const plaqueStyle: React.CSSProperties = {
    width: sticker.width ? `${sticker.width}px` : 'max-content',
    maxWidth: '900px',
    whiteSpace: 'pre-wrap',
    ...(sticker.style === 'glass'
      ? {
          backgroundColor: 'rgba(18, 18, 24, 0.82)',
          borderColor: colorTheme.border,
          color: colorTheme.text,
        }
      : sticker.style === 'badge'
        ? {
            backgroundColor: colorTheme.badgeBg,
            borderColor: colorTheme.border,
            color: '#FFFFFF',
          }
        : {
            color: colorTheme.text,
          }),
  };

  return (
    <div
      ref={rootRef}
      data-node-id={sticker.id}
      data-sticker-id={sticker.id}
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        transform: `translate3d(${sticker.x}px, ${sticker.y}px, 0)`,
      }}
      onPointerEnter={() => setIsHovered(true)}
      onPointerLeave={() => setIsHovered(false)}
      className="group/sticker pointer-events-auto z-20 select-none"
    >
      {/* Floating micro-toolbar with invisible pb-2 bridge so cursor never drops hover */}
      {showControls && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute bottom-full left-0 z-30 pb-2"
        >
          <div className="flex items-center gap-1 rounded-lg border border-white/[0.14] bg-[#121218]/95 px-1.5 py-1 shadow-2xl backdrop-blur-xl whitespace-nowrap">
            {/* Font selector */}
            <div className="flex items-center gap-0.5">
              {FONT_OPTIONS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onUpdate(sticker.id, { font: f.id })}
                  className={`rounded px-1.5 py-0.5 text-[10px] transition-colors ${
                    sticker.font === f.id
                      ? 'bg-white/[0.14] text-white'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="h-3.5 w-px bg-white/[0.1]" />

            {/* Size selector */}
            <div className="flex items-center gap-0.5">
              {SIZE_OPTIONS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onUpdate(sticker.id, { size: s.id })}
                  className={`rounded px-1.5 py-0.5 text-[10px] font-mono transition-colors ${
                    sticker.size === s.id
                      ? 'bg-white/[0.14] text-white'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            <div className="h-3.5 w-px bg-white/[0.1]" />

            {/* Style selector */}
            <div className="flex items-center gap-0.5">
              {styleOptions.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => onUpdate(sticker.id, { style: st.id })}
                  className={`rounded px-1.5 py-0.5 text-[10px] transition-colors ${
                    sticker.style === st.id
                      ? 'bg-blue-600/80 text-white'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>

            <div className="h-3.5 w-px bg-white/[0.1]" />

            {/* Color swatches */}
            <div className="flex items-center gap-1">
              {GROUP_COLORS.map((col) => {
                const colLabel = t.canvas.groupColors[col.id as GroupColor] ?? col.label;
                return (
                  <button
                    key={col.id}
                    type="button"
                    aria-label={colLabel}
                    title={colLabel}
                    onClick={() => onUpdate(sticker.id, { color: col.id as GroupColor })}
                    className={`h-3.5 w-3.5 rounded-full border transition-transform hover:scale-125 ${
                      sticker.color === col.id ? 'border-white scale-110' : 'border-white/25'
                    }`}
                    style={{ backgroundColor: col.swatch }}
                  />
                );
              })}
            </div>

            <div className="h-3.5 w-px bg-white/[0.1]" />

            <button
              type="button"
              onClick={() => onDelete(sticker.id)}
              aria-label={t.canvas.stickerDeleteAria}
              className="rounded p-0.5 text-zinc-400 hover:bg-white/[0.08] hover:text-rose-300"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        </div>
      )}

      {/* Text body + right-edge resize handle */}
      <div
        ref={bodyRef}
        onPointerDown={(e) => {
          if (e.button !== 0 || isEditing) return;
          e.stopPropagation();
          if (e.ctrlKey || e.metaKey) {
            onToggleMultiSelect?.(sticker.id);
            return;
          }
          setIsPinned(true);
          if (onStartGroupDrag && onStartGroupDrag(sticker.id, e.clientX, e.clientY)) {
            return;
          }
          setIsDragging(true);
          dragOriginRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            origX: sticker.x,
            origY: sticker.y,
          };
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          setIsPinned(true);
          setIsEditing(true);
        }}
        style={plaqueStyle}
        className={`relative break-words transition-shadow ${
          FONT_CLASS[sticker.font]
        } ${SIZE_CLASS[sticker.size]} ${
          sticker.style === 'glass'
            ? 'rounded-xl border px-3.5 py-2 backdrop-blur-md shadow-xl'
            : sticker.style === 'badge'
              ? 'rounded-full border px-3.5 py-1 shadow-lg'
              : 'rounded-md px-1.5 py-0.5'
        } ${
          isEditing
            ? 'ring-1 ring-blue-500/75'
            : isMultiSelected
              ? 'cursor-grab active:cursor-grabbing ring-1 ring-blue-400/85 bg-blue-500/[0.06]'
              : showControls
                ? 'cursor-grab active:cursor-grabbing ring-1 ring-white/[0.22]'
                : 'cursor-grab active:cursor-grabbing'
        }`}
      >
        {isEditing ? (
          <div className="relative min-w-[60px]">
            {/* Invisible mirror keeps natural free width & height perfectly synced while typing */}
            <span
              aria-hidden="true"
              className="invisible block whitespace-pre-wrap break-words"
            >
              {draftText || ' '}
              {'\u200b'}
            </span>
            <textarea
              ref={textareaRef}
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              onBlur={commitText}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Escape') {
                  setDraftText(sticker.text);
                  setIsEditing(false);
                }
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  commitText();
                }
              }}
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute inset-0 h-full w-full resize-none overflow-hidden bg-transparent p-0 text-inherit focus:outline-none select-text"
            />
          </div>
        ) : (
          sticker.text
        )}

        {/* Right-edge resize handle */}
        {showControls && (
          <button
            type="button"
            aria-label={t.canvas.stickerResizeAria}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.stopPropagation();
              setIsPinned(true);
              const measuredW =
                sticker.width ?? (bodyRef.current?.getBoundingClientRect().width ?? 220) / zoom;
              resizeOriginRef.current = {
                startX: e.clientX,
                origW: Math.max(80, Math.round(measuredW)),
              };
              setIsResizing(true);
            }}
            className="absolute -right-2.5 top-1/2 flex h-7 w-3 -translate-y-1/2 cursor-ew-resize items-center justify-center rounded-full border border-white/[0.18] bg-[#14141C]/95 shadow-md transition-colors hover:border-blue-400/70 hover:bg-blue-600/40"
          >
            <span className="h-3.5 w-0.5 rounded-full bg-zinc-300/85" />
          </button>
        )}
      </div>
    </div>
  );
};
