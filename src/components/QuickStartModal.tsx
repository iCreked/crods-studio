import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Layers,
  Loader2,
  RefreshCw,
  Scissors,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { AnimatedModal } from './AnimatedModal';
import { useI18n } from '../i18n';

interface SystemCheckResult {
  ffmpeg: boolean;
  ffmpegVersion?: string;
  ffmpegPath?: string;
  ffprobe: boolean;
  ffprobeVersion?: string;
  ffprobePath?: string;
  browser: boolean;
  browserLabel?: string;
  whisper?: boolean;
  whisperEngine?: string;
  whisperModel?: string;
  whisperPath?: string;
  installCmd: string;
  routerAiUrl: string;
}

export type ExampleGraphPreset = 'shorts' | 'trim-audio';

interface QuickStartModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLoadExampleGraph: (preset: ExampleGraphPreset) => void;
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
  const [isInstallingFfmpeg, setIsInstallingFfmpeg] = useState(false);
  const [installError, setInstallError] = useState<string | null>(null);
  const [installSuccess, setInstallSuccess] = useState(false);
  const [isInstallingWhisper, setIsInstallingWhisper] = useState(false);
  const [whisperError, setWhisperError] = useState<string | null>(null);
  const [whisperSuccess, setWhisperSuccess] = useState(false);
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
      setInstallError(null);
      setInstallSuccess(false);
      setWhisperError(null);
      setWhisperSuccess(false);
      void runCheck();
    }
  }, [isOpen, runCheck]);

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

  const handleInstallFfmpeg = async () => {
    if (isInstallingFfmpeg) return;
    setIsInstallingFfmpeg(true);
    setInstallError(null);
    setInstallSuccess(false);
    try {
      const resp = await fetch('/api/install-ffmpeg', { method: 'POST' });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        ffmpeg?: boolean;
        ffmpegVersion?: string;
        ffmpegPath?: string;
        ffprobe?: boolean;
        ffprobeVersion?: string;
        ffprobePath?: string;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        throw new Error(
          data.error ||
            (isRu
              ? 'Не удалось установить FFmpeg автоматически.'
              : 'Failed to install FFmpeg automatically.')
        );
      }
      setStatus((prev) =>
        prev
          ? {
              ...prev,
              ffmpeg: Boolean(data.ffmpeg),
              ffmpegVersion: data.ffmpegVersion || prev.ffmpegVersion,
              ffmpegPath: data.ffmpegPath || prev.ffmpegPath,
              ffprobe: Boolean(data.ffprobe),
              ffprobeVersion: data.ffprobeVersion || prev.ffprobeVersion,
              ffprobePath: data.ffprobePath || prev.ffprobePath,
            }
          : null
      );
      setInstallSuccess(true);
      await runCheck();
    } catch (err) {
      setInstallError(
        err instanceof Error
          ? err.message
          : isRu
            ? 'Ошибка при установке FFmpeg.'
            : 'FFmpeg installation failed.'
      );
    } finally {
      setIsInstallingFfmpeg(false);
    }
  };

  const handleInstallWhisper = async () => {
    if (isInstallingWhisper) return;
    setIsInstallingWhisper(true);
    setWhisperError(null);
    setWhisperSuccess(false);
    try {
      const resp = await fetch('/api/install-whisper', { method: 'POST' });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        whisper?: boolean;
        whisperEngine?: string;
        whisperModel?: string;
        whisperPath?: string;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        throw new Error(
          data.error ||
            (isRu
              ? 'Не удалось установить локальный Whisper автоматически.'
              : 'Failed to install local Whisper automatically.')
        );
      }
      setStatus((prev) =>
        prev
          ? {
              ...prev,
              whisper: true,
              whisperEngine: data.whisperEngine || 'whisper.cpp',
              whisperModel: data.whisperModel || 'ggml-base.bin',
              whisperPath: data.whisperPath || prev.whisperPath,
            }
          : null
      );
      setWhisperSuccess(true);
      await runCheck();
    } catch (err) {
      setWhisperError(
        err instanceof Error
          ? err.message
          : isRu
            ? 'Ошибка при установке Whisper.'
            : 'Whisper installation failed.'
      );
    } finally {
      setIsInstallingWhisper(false);
    }
  };

  const pinLegend = isRu
    ? [
        {
          name: 'Сплошной белый (Sequence)',
          color: '#F8FAFC',
          dashed: false,
          desc: 'Прямой поток сборки в Sequence (Scene / Generator → Sequence Then 0..N и Sequence → Видео).',
        },
        {
          name: 'Пунктирный голубой (Наследование)',
          color: '#38BDF8',
          dashed: true,
          desc: 'Передача ассетов и контекста между нодами (Scene → Filter → Scene или Scene 1 → Scene 2).',
        },
        {
          name: 'Оранжевый (Audio)',
          color: '#F97316',
          dashed: false,
          desc: 'Озвучка, музыка, SFX, выходы Audio Ducking и нарезанные аудиоклипы из Script Splitter.',
        },
        {
          name: 'Фиолетовый (Image)',
          color: '#A855F7',
          dashed: false,
          desc: 'Изображения, референсы и обработанные картинки из ноды Image Prep.',
        },
        {
          name: 'Жёлтый (Data)',
          color: '#FACC15',
          dashed: false,
          desc: 'Текстовые сценарии, фрагменты Script Splitter, Style Variables, Subtitles Style и Premiere XML.',
        },
      ]
    : [
        {
          name: 'Solid White (Sequence Flow)',
          color: '#F8FAFC',
          dashed: false,
          desc: 'Final assembly chain into Sequence (Scene / Generator → Sequence Then 0..N & Sequence → Output Video).',
        },
        {
          name: 'Dashed Cyan (Inheritance)',
          color: '#38BDF8',
          dashed: true,
          desc: 'Upstream context & asset inheritance between scenes (Scene → Filter → Scene or Scene 1 → Scene 2).',
        },
        {
          name: 'Orange (Audio)',
          color: '#F97316',
          dashed: false,
          desc: 'Voiceovers, music, SFX, Audio Ducking outputs, and sliced clips from Script Splitter.',
        },
        {
          name: 'Purple (Image)',
          color: '#A855F7',
          dashed: false,
          desc: 'Source images, visual references, and processed outputs from Image Prep.',
        },
        {
          name: 'Yellow (Data)',
          color: '#FACC15',
          dashed: false,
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

  const missingFfmpeg = Boolean(status && (!status.ffmpeg || !status.ffprobe));

  return (
    <AnimatedModal isOpen={isOpen} onClose={onClose}>
      <div className="mx-auto flex max-h-[88vh] w-full max-w-[92vw] sm:max-w-2xl flex-col overflow-y-auto rounded-2xl border border-white/10 bg-[#121215]/88 shadow-2xl backdrop-blur-md">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/[0.12] bg-white/[0.06] text-zinc-100">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">
                {isRu ? 'Быстрый старт · CRODS STUDIO v1.2.4' : 'Quick Start · CRODS STUDIO v1.2.4'}
              </h2>
              <p className="text-[11px] text-zinc-500">
                {isRu
                  ? 'Диагностика среды, цвета пинов/проводов и учебные примеры'
                  : 'Environment diagnostics, pin & wire legend, and starter examples'}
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
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* System check */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                {isRu ? 'Статус системы' : 'System Check'}
              </h3>
              <button
                type="button"
                onClick={() => void runCheck()}
                disabled={isLoading || isInstallingFfmpeg}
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
                {/* 4th row: Whisper (Local STT) */}
                <div className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.08] bg-[#0C0C10] px-3 py-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {status?.whisper ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                    ) : (
                      <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-zinc-600 text-[9px] font-bold text-zinc-400">
                        ·
                      </span>
                    )}
                    <span className="text-xs font-medium text-zinc-100">Whisper (Local STT)</span>
                  </div>
                  <span className="truncate font-mono text-[10.5px] text-zinc-400">
                    {status?.whisper
                      ? `${status.whisperEngine || 'whisper.cpp'}${status.whisperModel ? ` · ${status.whisperModel}` : ''}`
                      : isRu
                        ? 'Не установлен (облачный RouterAI Whisper)'
                        : 'Not installed (using cloud RouterAI Whisper)'}
                  </span>
                </div>
              </div>
            )}

            {whisperSuccess && status?.whisper && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                <span>
                  {isRu
                    ? 'Локальный Whisper (whisper.cpp + ggml-base.bin) установлен в bin/whisper/.'
                    : 'Local Whisper (whisper.cpp + ggml-base.bin) installed into bin/whisper/.'}
                </span>
              </div>
            )}

            {status && !status.whisper && (
              <div className="rounded-xl border border-white/[0.1] bg-white/[0.03] p-3 text-xs text-zinc-200 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-zinc-400">
                    {isRu
                      ? 'Не установлен (используется облачный RouterAI Whisper). Установите для бесплатного оффлайн-распознавания:'
                      : 'Not installed (using cloud RouterAI Whisper). Install for free offline transcription:'}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleInstallWhisper()}
                    disabled={isInstallingWhisper}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-500/15 px-3 py-1.5 text-[11px] font-semibold text-sky-200 transition-colors hover:bg-sky-500/25 disabled:cursor-wait disabled:opacity-75"
                  >
                    {isInstallingWhisper ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Zap className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {isInstallingWhisper
                        ? isRu
                          ? 'Загрузка Whisper (~140 МБ)...'
                          : 'Downloading Whisper (~140 MB)...'
                        : isRu
                          ? '⚡ Установить Whisper локально (1 клик)'
                          : '⚡ Install Local Whisper (1-Click)'}
                    </span>
                  </button>
                </div>
                {whisperError && (
                  <div className="rounded-lg border border-rose-500/35 bg-rose-500/15 px-2.5 py-1.5 text-[11px] text-rose-200">
                    {whisperError}
                  </div>
                )}
              </div>
            )}

            {installSuccess && status?.ffmpeg && status?.ffprobe && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                <span>
                  {isRu
                    ? 'FFmpeg и FFprobe успешно скачаны и установлены в папку bin/.'
                    : 'FFmpeg and FFprobe installed into studio bin/ folder.'}
                </span>
              </div>
            )}

            {missingFfmpeg && (
              <div className="rounded-xl border border-amber-400/25 bg-amber-500/[0.06] p-3 text-xs text-amber-100 space-y-2.5">
                <p className="leading-relaxed">
                  {isRu
                    ? 'FFmpeg или FFprobe не найден в bin/ и системном PATH. Для рендера MP4, Audio Ducking и Premiere XML установите их в 1 клик:'
                    : 'FFmpeg or FFprobe was not found in studio bin/ or PATH. Install both for MP4 rendering, Audio Ducking, and Premiere XML:'}
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleInstallFfmpeg()}
                    disabled={isInstallingFfmpeg}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-1.5 text-[11.5px] font-semibold text-zinc-950 transition-colors hover:bg-amber-300 disabled:cursor-wait disabled:opacity-75"
                  >
                    {isInstallingFfmpeg ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Zap className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {isInstallingFfmpeg
                        ? isRu
                          ? 'Скачивание и установка FFmpeg (~95 МБ)...'
                          : 'Downloading & installing FFmpeg (~95 MB)...'
                        : isRu
                          ? '⚡ Установить FFmpeg + FFprobe (1 клик)'
                          : '⚡ Install FFmpeg + FFprobe (1-Click)'}
                    </span>
                  </button>

                  <a
                    href="https://github.com/BtbN/FFmpeg-Builds/releases"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-white/[0.12] bg-white/[0.05] px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 transition-colors hover:bg-white/[0.1] hover:text-white"
                  >
                    <Download className="h-3 w-3" />
                    <span>{isRu ? 'Скачать вручную (GitHub)' : 'Download manually (GitHub)'}</span>
                    <ExternalLink className="h-2.5 w-2.5 opacity-70" />
                  </a>
                </div>

                {installError && (
                  <div className="rounded-lg border border-rose-500/35 bg-rose-500/15 px-2.5 py-1.5 text-[11px] text-rose-200">
                    {installError}
                  </div>
                )}

                <div className="flex items-center gap-2 rounded-lg border border-white/[0.1] bg-[#0A0A0D] px-2.5 py-1.5">
                  <code className="flex-1 font-mono text-[11px] text-amber-200">
                    {status?.installCmd || 'winget install Gyan.FFmpeg'}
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

          {/* Pin & Wire Colors */}
          <section className="space-y-2">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              {isRu ? 'Цвета пинов и проводов' : 'Pin & Wire Legend'}
            </h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {pinLegend.map((pin) => (
                <div
                  key={pin.name}
                  className="rounded-xl border border-white/[0.08] bg-[#0C0C10] p-2.5 space-y-1"
                >
                  <div className="flex items-center gap-2">
                    {pin.dashed ? (
                      <span
                        className="h-0 w-4 border-t-2 border-dashed"
                        style={{ borderColor: pin.color }}
                      />
                    ) : (
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: pin.color }}
                      />
                    )}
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
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onLoadExampleGraph('shorts');
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-100 px-3 py-2 text-xs font-semibold text-zinc-950 transition-colors hover:bg-white"
            >
              <Layers className="h-3.5 w-3.5" />
              <span>
                {isRu ? '⚡ Пример 1: Быстрый Shorts (5 нод)' : '⚡ Example 1: Quick Shorts (5 Nodes)'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                onLoadExampleGraph('trim-audio');
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.14] bg-white/[0.06] px-3 py-2 text-xs font-semibold text-zinc-100 transition-colors hover:bg-white/[0.12]"
            >
              <Scissors className="h-3.5 w-3.5 text-sky-400" />
              <span>
                {isRu ? '✂️ Пример 2: Нарезка и звук (4 ноды)' : '✂️ Example 2: Trim & Audio (4 Nodes)'}
              </span>
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.08] hover:text-white"
          >
            {isRu ? 'Закрыть' : 'Close'}
          </button>
        </div>
      </div>
    </AnimatedModal>
  );
};
