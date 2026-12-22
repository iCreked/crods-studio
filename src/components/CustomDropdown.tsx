import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface DropdownOption {
  value: string;
  label: string;
  meta?: string;
  /** Optional section header (e.g. provider name "Google Gemini", "RouterAI"). */
  group?: string;
  /** Optional right-aligned compact label (e.g. tariff "Бесплатно", "18 / 80 ₽"). */
  rightText?: string;
}

interface CustomDropdownProps {
  value: string;
  options: DropdownOption[];
  onChange: (value: string) => void;
  ariaLabel: string;
  placeholder?: string;
  className?: string;
  buttonClassName?: string;
  align?: 'left' | 'right';
  direction?: 'down' | 'up';
  menuMinWidth?: number;
  variant?: 'default' | 'ghost';
}

export const CustomDropdown: React.FC<CustomDropdownProps> = ({
  value,
  options,
  onChange,
  ariaLabel,
  placeholder = 'Выберите...',
  className = '',
  buttonClassName = 'h-[32px] px-2.5',
  align = 'left',
  direction = 'down',
  menuMinWidth,
  variant = 'default',
}) => {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const selected = options.find((o) => o.value === value);

  const groupedSections = useMemo(() => {
    const hasGroups = options.some((o) => Boolean(o.group));
    if (!hasGroups) {
      return [{ group: null as string | null, items: options }];
    }
    const order: string[] = [];
    const map = new Map<string, DropdownOption[]>();
    for (const opt of options) {
      const key = opt.group || 'Другие';
      if (!map.has(key)) {
        map.set(key, []);
        order.push(key);
      }
      map.get(key)!.push(opt);
    }
    return order.map((g) => ({ group: g, items: map.get(g)! }));
  }, [options]);

  useEffect(() => {
    if (open) {
      setMounted(true);
      const raf = requestAnimationFrame(() => setVisible(true));
      return () => cancelAnimationFrame(raf);
    } else {
      setVisible(false);
      const timer = setTimeout(() => setMounted(false), 160);
      return () => clearTimeout(timer);
    }
  }, [open]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, []);

  const isUp = direction === 'up';

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={`flex w-full items-center transition-colors duration-150 focus:outline-none ${
          variant === 'ghost'
            ? 'justify-start gap-1 rounded-lg border-0 bg-transparent text-xs font-normal text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 focus-visible:ring-1 focus-visible:ring-white/[0.18]'
            : 'justify-between gap-2 rounded-[11px] border border-white/[0.08] bg-[#0D0F14]/90 text-xs font-medium text-zinc-100 backdrop-blur-md hover:border-white/[0.18] hover:bg-[#14171F] focus:border-white/[0.24]'
        } ${buttonClassName}`}
      >
        <span
          className={`truncate ${
            variant === 'ghost'
              ? selected
                ? 'text-zinc-300'
                : 'text-zinc-500'
              : selected
                ? 'text-zinc-100'
                : 'text-zinc-500'
          }`}
        >
          {selected?.label ?? placeholder}
        </span>
        <ChevronDown
          className={`shrink-0 transition-transform duration-150 ${
            variant === 'ghost' ? 'h-3 w-3 text-zinc-500' : 'h-3.5 w-3.5 text-zinc-400'
          } ${open ? 'rotate-180 text-zinc-200' : ''}`}
        />
      </button>

      {mounted && (
        <div
          role="listbox"
          style={{
            minWidth: menuMinWidth ? `${menuMinWidth}px` : '100%',
            transitionTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)',
          }}
          className={`absolute z-50 max-h-72 overflow-y-auto rounded-[12px] border border-white/[0.08] bg-[#0D0F14]/96 p-1.5 shadow-[0_20px_50px_rgba(0,0,0,0.75)] backdrop-blur-xl transition-all duration-150 ${
            isUp ? 'bottom-full mb-1.5 origin-bottom' : 'top-full mt-1.5 origin-top'
          } ${align === 'right' ? 'right-0' : 'left-0'} ${
            visible
              ? 'opacity-100 scale-100 translate-y-0'
              : isUp
                ? 'pointer-events-none opacity-0 scale-[0.96] translate-y-1'
                : 'pointer-events-none opacity-0 scale-[0.96] -translate-y-1'
          }`}
        >
          {options.length === 0 ? (
            <div className="px-2.5 py-2 text-[11px] text-zinc-500">
              Список пуст. Загрузите модели в Настройках.
            </div>
          ) : (
            groupedSections.map((section, sIdx) => (
              <div key={section.group ?? '__default__'} className={sIdx > 0 ? 'mt-1.5 pt-1.5 border-t border-white/[0.06]' : ''}>
                {section.group && (
                  <div className="px-2.5 pt-1 pb-1 text-[10.5px] font-medium tracking-[0.01em] text-zinc-500 select-none">
                    {section.group}
                  </div>
                )}
                {section.items.map((opt) => {
                  const isActive = opt.value === value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      onClick={() => {
                        onChange(opt.value);
                        setOpen(false);
                      }}
                      className={`flex w-full items-center justify-between gap-2.5 rounded-[8px] px-2.5 py-1.5 text-left text-xs transition-colors ${
                        isActive
                          ? 'bg-white/[0.09] text-zinc-100'
                          : 'text-zinc-300 hover:bg-white/[0.05] hover:text-zinc-100'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{opt.label}</div>
                        {opt.meta && (
                          <div className="truncate font-mono text-[10px] text-zinc-500">
                            {opt.meta}
                          </div>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {opt.rightText && (
                          <span
                            className={`font-mono text-[10px] tabular-nums whitespace-nowrap ${
                              opt.rightText === 'Бесплатно' ? 'text-emerald-400/90' : 'text-zinc-500'
                            }`}
                          >
                            {opt.rightText}
                          </span>
                        )}
                        {isActive && <Check className="h-3.5 w-3.5 shrink-0 text-zinc-200" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
