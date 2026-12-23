import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Layers,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n';

interface SystemCheckResult {
  ffmpeg: boolean;
  ffmpegVersion?: string;
  ffprobe: boolean;
  ffprobeVersion?: string;
  browser: boolean;
  browserLabel?: string;
  installCmd: string;
  routerAiUrl: string;
}

interface QuickStartModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLoadExampleGraph: () => void;
}

export const QuickStartModal: React.FC<QuickStartModalProps> = ({
  isOpen,
  onClose,
  onLoadExampleGraph,
}) => {
  const { lang } = useI18n();
  const isRu = lang === 'ru';
  const [status, setStatus] = useState<SystemCheckResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const runCheck = useCallback(async () => {
    setIsLoading(true);
    setErrorText(null);
    try {
      const resp = await fetch('/api/system-check', { cache: 'no-store' });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = (await resp.json()) as SystemCheckResult;
      setStatus(data);
    } catch (err) {
      setErrorText(
        err instanceof Error
          ? err.message
          : isRu
            ? 'Не удалось проверить систему.'
            : 'Failed to run system diagnostics.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [isRu]);

  useEffect(() => {
    if (isOpen) {
      void runCheck();
    }
  }, [isOpen, runCheck]);

  if (!isOpen) return null;

  const copyInstallCmd = async () => {
    const cmd = status?.installCmd || 'winget install Gyan.FFmpeg';
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const pinLegend = isRu
    ? [
        {
          name: 'Белый (Exec)',
          color: '#F8FAFC',
          desc: 'Поток сцен и наследование ассетов слева направо (включая Sequence и Inheritance Filter).',
        },
        {
          name: 'Оранжевый (Audio)',
          color: '#F97316',
          desc: 'Озвучка, музыка, SFX, выходы Audio Ducking и нарезанные аудиоклипы из Script Splitter.',
        },
        {
          name: 'Фиолетовый (Image)',
          color: '#A855F7',
          desc: 'Изображения, референсы и обработанные картинки из ноды Image Prep.',
        },
        {
          name: 'Жёлтый (Data)',
          color: '#FACC15',
          desc: 'Текстовые сценарии, фрагменты Script Splitter, Style Variables, Subtitles Style и Premiere XML.',
        },
      ]
    : [
        {
          name: 'White (Exec)',
          color: '#F8FAFC',
          desc: 'Scene execution order and upstream asset inheritance (including Sequence and Inheritance Filter).',
        },
        {
          name: 'Orange (Audio)',
          color: '#F97316',
          desc: 'Voiceovers, music, SFX, Audio Ducking outputs, and sliced clips from Script Splitter.',
        },
        {
          name: 'Purple (Image)',
          color: '#A855F7',
          desc: 'Source images, visual references, and processed outputs from Image Prep.',
        },
        {
          name: 'Yellow (Data)',
          color: '#FACC15',
          desc: 'Scripts, Script Splitter chunks, Style Variables, Subtitles Style, and Premiere XML.',
        },
      ];

  const StatusRow: React.FC<{ ok: boolean; label: string; detail?: string }> = ({
    ok,
    label,
    detail,
  }) => (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.08] bg-[#0C0C10] px-3 py-2">
      <div className="flex items-center gap-2 min-w-0">
        {ok ? (
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
        ) : (
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
        )}
        <span className="text-xs font-medium text-zinc-100">{label}</span>
      </div>
      <span className="truncate font-mono text-[10.5px] text-zinc-400">
        {ok ? detail || 'OK' : isRu ? 'Не найден' : 'Not found'}
      </span>
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/[0.12] bg-[#121216] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/[0.12] bg-white/[0.06] text-zinc-100">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">
                {isRu ? 'Быстрый старт · CRODS STUDIO v1.1.5' : 'Quick Start · CRODS STUDIO v1.1.5'}
              </h2>
              <p className="text-[11px] text-zinc-500">
                {isRu
                  ? 'Диагностика среды, цвета пинов и топология графа'
                  : 'Environment diagnostics, pin colors, and graph topology'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isRu ? 'Закрыть' : 'Close'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* System check */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                {isRu ? 'Статус системы' : 'System Check'}
              </h3>
              <button
                type="button"
                onClick={() => void runCheck()}
                disabled={isLoading}
                className="inline-flex items-center gap-1 rounded-md border border-white/[0.1] bg-white/[0.04] px-2 py-1 text-[10.5px] font-medium text-zinc-300 hover:bg-white/[0.08] disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${isLoading ? 'animate-spin' : ''}`} />
                <span>{isRu ? 'Проверить' : 'Recheck'}</span>
              </button>
            </div>

            {errorText ? (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {errorText}
              </div>
            ) : (
              <div className="space-y-1.5">
                <StatusRow
                  ok={Boolean(status?.ffmpeg)}
                  label="FFmpeg"
                  detail={status?.ffmpegVersion}
                />
                <StatusRow
                  ok={Boolean(status?.ffprobe)}
                  label="FFprobe"
                  detail={status?.ffprobeVersion}
                />
                <StatusRow
                  ok={Boolean(status?.browser)}
                  label="Chrome / Edge"
                  detail={status?.browserLabel}
                />
              </div>
            )}

            {status && !status.ffmpeg && (
              <div className="rounded-xl border border-amber-400/25 bg-amber-500/[0.06] p-3 text-xs text-amber-100 space-y-2">
                <p className="leading-relaxed">
                  {isRu
                    ? 'FFmpeg не найден в PATH. Для рендера MP4, нарезки аудио и Premiere XML установите его командой:'
                    : 'FFmpeg was not found in PATH. Install it for MP4 rendering, audio splitting, and Premiere XML:'}
                </p>
                <div className="flex items-center gap-2 rounded-lg border border-white/[0.1] bg-[#0A0A0D] px-2.5 py-1.5">
                  <code className="flex-1 font-mono text-[11px] text-amber-200">
                    {status.installCmd}
                  </code>
                  <button
                    type="button"
                    onClick={() => void copyInstallCmd()}
                    className="inline-flex items-center gap-1 rounded px-2 py-1 text-[10.5px] font-medium text-zinc-200 hover:bg-white/[0.08]"
                  >
                    {copiedCmd ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedCmd ? (isRu ? 'Скопировано' : 'Copied') : isRu ? 'Копировать' : 'Copy'}</span>
                  </button>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 rounded-xl border border-blue-500/25 bg-blue-500/[0.06] px-3 py-2.5">
              <div className="text-[11.5px] text-zinc-200">
                {isRu
                  ? 'API-ключ LLM и TTS можно подключить через RouterAI:'
                  : 'Connect your LLM & TTS API key via RouterAI:'}
              </div>
              <a
                href="https://routerai.ru/p/66FSDES3"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-blue-500/20 px-2.5 py-1 text-[11px] font-medium text-blue-200 hover:bg-blue-500/30"
              >
                <span>RouterAI</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </section>

          {/* 4 Pin Colors */}
          <section className="space-y-2">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              {isRu ? '4 цвета пинов' : '4 Pin Colors'}
            </h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {pinLegend.map((pin) => (
                <div
                  key={pin.name}
                  className="rounded-xl border border-white/[0.08] bg-[#0C0C10] p-2.5 space-y-1"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: pin.color }}
                    />
                    <span className="text-xs font-medium text-zinc-100">{pin.name}</span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-zinc-400">{pin.desc}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Topology */}
          <section className="space-y-2">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              {isRu ? 'Топология графа слева направо' : 'Left-to-Right Graph Topology'}
            </h3>
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/[0.08] bg-[#0C0C10] px-3 py-2.5 text-[11px] text-zinc-200">
              <span className="rounded-md bg-white/[0.06] px-2 py-1 font-mono">
                {isRu ? 'Стиль / Аудио / Сценарий' : 'Style / Audio / Script'}
              </span>
              <ArrowRight className="h-3.5 w-3.5 text-zinc-500" />
              <span className="rounded-md bg-amber-500/15 px-2 py-1 font-mono text-amber-200">
                Script Splitter
              </span>
              <ArrowRight className="h-3.5 w-3.5 text-zinc-500" />
              <span className="rounded-md bg-white/[0.06] px-2 py-1 font-mono">
                Empty Scenes
              </span>
              <ArrowRight className="h-3.5 w-3.5 text-zinc-500" />
              <span className="rounded-md bg-white/[0.08] px-2 py-1 font-mono">
                Sequence (⚡ Chain → MP4)
              </span>
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-white/[0.08] px-5 py-3.5">
          <button
            type="button"
            onClick={() => {
              onLoadExampleGraph();
              onClose();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-100 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition-colors hover:bg-white"
          >
            <Layers className="h-3.5 w-3.5" />
            <span>
              {isRu ? 'Загрузить учебную схему-пример' : 'Load Example Blueprint'}
            </span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.08] hover:text-white"
          >
            {isRu ? 'Закрыть' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
};
