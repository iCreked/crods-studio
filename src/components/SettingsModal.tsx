import React, { useMemo, useState } from 'react';
import {
  CheckSquare,
  CloudDownload,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  Search,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_TTS_SETTINGS,
  MAX_PROVIDERS,
  ensureProvidersInSettings,
  flattenProvidersModels,
  inferProviderLabelFromUrl,
} from '../data/presets';
import { AnimatedModal } from './AnimatedModal';
import { ROUTERAI_REFERRAL_URL } from './WelcomeModal';
import { getTranslations } from '../i18n';
import type {
  ApiProviderConfig,
  ModelKind,
  StudioLanguage,
  StudioModel,
  StudioSettings,
  TtsSettings,
} from '../types/studio';

interface SettingsModalProps {
  isOpen: boolean;
  settings: StudioSettings;
  onClose: () => void;
  onSave: (next: StudioSettings) => void;
}

const PROVIDER_QUICK_PRESETS: Array<{ name: string; url: string }> = [
  { name: 'RouterAI', url: 'https://routerai.ru/api/v1' },
  { name: 'OpenAI', url: 'https://api.openai.com/v1' },
  { name: 'Google Gemini', url: 'https://generativelanguage.googleapis.com/v1beta/openai' },
  { name: 'OpenRouter', url: 'https://openrouter.ai/api/v1' },
  { name: 'Ollama', url: 'http://localhost:11434/v1' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  settings,
  onClose,
  onSave,
}) => {
  const [providers, setProviders] = useState<ApiProviderConfig[]>(
    () => ensureProvidersInSettings(settings).providers ?? []
  );
  const [activeProviderId, setActiveProviderId] = useState<string>('');
  const [ttsDraft, setTtsDraft] = useState<TtsSettings>(
    () => ({ ...DEFAULT_TTS_SETTINGS, ...(settings.tts ?? {}) })
  );
  const [languageDraft, setLanguageDraft] = useState<StudioLanguage>(
    () => (settings.language === 'ru' ? 'ru' : 'en')
  );
  const [uiEffectsDraft, setUiEffectsDraft] = useState<boolean>(
    () => settings.uiEffectsEnabled !== false
  );
  const t = useMemo(() => getTranslations(languageDraft), [languageDraft]);
  const [showKey, setShowKey] = useState(false);
  const [showTtsKey, setShowTtsKey] = useState(false);
  const [ttsServerStatus, setTtsServerStatus] = useState<{
    hasServerKey: boolean;
    defaultBaseUrl: string;
  } | null>(null);
  const [serverCfg, setServerCfg] = useState<{
    hasServerApiKey: boolean;
    apiBaseUrl: string;
    currency: { code: string; label: string };
    hasServerTtsKey: boolean;
    ttsBaseUrl: string;
  } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(50);
  const [isLoadingModels, setIsLoadingModels] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [fetchSuccess, setFetchSuccess] = useState<string | null>(null);

  React.useEffect(() => {
    if (isOpen) {
      const normalized = ensureProvidersInSettings(settings);
      const list = normalized.providers ?? [];
      setProviders(list);
      setActiveProviderId(list[0]?.id ?? '');
      setTtsDraft({
        ...DEFAULT_TTS_SETTINGS,
        ...(settings.tts ?? {}),
      });
      setLanguageDraft(settings.language === 'ru' ? 'ru' : 'en');
      setUiEffectsDraft(settings.uiEffectsEnabled !== false);
      setSearchQuery('');
      setVisibleLimit(50);
      setShowKey(false);
      setFetchError(null);
      setFetchSuccess(null);

      fetch('/api/tts/status')
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { hasServerKey?: boolean; defaultBaseUrl?: string } | null) => {
          if (data && typeof data.hasServerKey === 'boolean') {
            setTtsServerStatus({
              hasServerKey: data.hasServerKey,
              defaultBaseUrl: data.defaultBaseUrl || DEFAULT_TTS_SETTINGS.apiBaseUrl,
            });
          }
        })
        .catch(() => {});
      fetch('/api/config')
        .then((r) => (r.ok ? r.json() : null))
        .then((data: typeof serverCfg) => {
          if (data) setServerCfg(data);
        })
        .catch(() => {});
    }
  }, [isOpen, settings]);

  const activeProvider = useMemo(
    () => providers.find((p) => p.id === activeProviderId) ?? providers[0] ?? null,
    [activeProviderId, providers]
  );

  const updateTtsField = <K extends keyof TtsSettings>(field: K, value: TtsSettings[K]) => {
    setTtsDraft((prev) => ({ ...prev, [field]: value }));
  };

  const updateProvider = (
    providerId: string,
    updater: (prev: ApiProviderConfig) => ApiProviderConfig
  ) => {
    setProviders((prev) => prev.map((p) => (p.id === providerId ? updater(p) : p)));
  };

  const handleSelectProvider = (providerId: string) => {
    setActiveProviderId(providerId);
    setSearchQuery('');
    setVisibleLimit(50);
    setShowKey(false);
    setFetchError(null);
    setFetchSuccess(null);
  };

  const handleAddProvider = () => {
    if (providers.length >= MAX_PROVIDERS) return;
    const id = `prov-${Date.now()}`;
    const nextProvider: ApiProviderConfig = {
      id,
      name: '',
      apiKey: '',
      apiBaseUrl: '',
      models: [],
    };
    setProviders((prev) => [...prev, nextProvider]);
    setActiveProviderId(id);
    setSearchQuery('');
    setVisibleLimit(50);
    setShowKey(false);
    setFetchError(null);
    setFetchSuccess(null);
  };

  const handleDeleteProvider = (providerId: string) => {
    if (providers.length <= 1) return;
    const remaining = providers.filter((p) => p.id !== providerId);
    setProviders(remaining);
    if (activeProviderId === providerId) {
      setActiveProviderId(remaining[0]?.id ?? '');
      setSearchQuery('');
      setVisibleLimit(50);
      setFetchError(null);
      setFetchSuccess(null);
    }
  };

  const filteredModels = useMemo(() => {
    const models = activeProvider?.models ?? [];
    const q = searchQuery.trim().toLowerCase();
    const matched = q
      ? models.filter(
          (m) =>
            m.label.toLowerCase().includes(q) ||
            m.id.toLowerCase().includes(q) ||
            m.kind.includes(q)
        )
      : models;

    const selected: StudioModel[] = [];
    const rest: StudioModel[] = [];
    for (const model of matched) {
      if (model.enabled) selected.push(model);
      else rest.push(model);
    }
    return selected.length > 0 ? [...selected, ...rest] : rest;
  }, [activeProvider?.models, searchQuery]);

  const visibleModels = useMemo(
    () => filteredModels.slice(0, visibleLimit),
    [filteredModels, visibleLimit]
  );

  const selectedCount = useMemo(
    () => (activeProvider?.models ?? []).reduce((acc, m) => (m.enabled ? acc + 1 : acc), 0),
    [activeProvider?.models]
  );

  const updateModelPricing = (
    modelId: string,
    field: 'inputPer1M' | 'cachedPer1M' | 'outputPer1M',
    rawValue: string
  ) => {
    if (!activeProvider) return;
    const trimmed = rawValue.trim();
    const parsed: number | null = trimmed === '' ? null : Math.max(0, Number(trimmed));
    const safeVal = parsed !== null && !Number.isFinite(parsed) ? null : parsed;

    updateProvider(activeProvider.id, (p) => ({
      ...p,
      models: p.models.map((m) =>
        m.id === modelId ? { ...m, pricing: { ...m.pricing, [field]: safeVal } } : m
      ),
    }));
  };

  const toggleModelEnabled = (modelId: string) => {
    if (!activeProvider) return;
    updateProvider(activeProvider.id, (p) => ({
      ...p,
      models: p.models.map((m) => (m.id === modelId ? { ...m, enabled: !m.enabled } : m)),
    }));
  };

  const handleFetchModels = async () => {
    if (!activeProvider) return;
    const targetId = activeProvider.id;
    const targetUrl = activeProvider.apiBaseUrl.trim();
    const targetKey = activeProvider.apiKey.trim();
    const targetName =
      activeProvider.name.trim() || inferProviderLabelFromUrl(targetUrl);

    setIsLoadingModels(true);
    setFetchError(null);
    setFetchSuccess(null);
    try {
      const res = await fetch('/api/provider/models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiKey: targetKey,
          apiBaseUrl: targetUrl,
        }),
      });
      const data = (await res.json()) as {
        models?: Array<{
          id: string;
          label: string;
          kind: ModelKind;
          pricing?: {
            inputPer1M: number | null;
            cachedPer1M: number | null;
            outputPer1M: number | null;
            perUnit?: number | null;
            unitLabel?: string | null;
          };
        }>;
        currency?: { code: string; label: string };
        error?: string;
      };
      if (!res.ok || !data.models) {
        throw new Error(data.error || t.settings.fetchErrorFallback);
      }

      const fetchedCurrency = data.currency ?? serverCfg?.currency;

      updateProvider(targetId, (prev) => {
        const existingMap = new Map(prev.models.map((m) => [m.id, m]));
        const merged: StudioModel[] = data.models!.map((remote) => {
          const existing = existingMap.get(remote.id);
          return {
            id: remote.id,
            label: remote.label,
            provider: targetName,
            providerId: targetId,
            currencyLabel: fetchedCurrency?.label ?? existing?.currencyLabel,
            kind: remote.kind,
            enabled: existing ? existing.enabled : false,
            pricing: {
              inputPer1M:
                remote.pricing?.inputPer1M !== undefined && remote.pricing.inputPer1M !== null
                  ? remote.pricing.inputPer1M
                  : (existing?.pricing.inputPer1M ?? null),
              cachedPer1M:
                remote.pricing?.cachedPer1M !== undefined && remote.pricing.cachedPer1M !== null
                  ? remote.pricing.cachedPer1M
                  : (existing?.pricing.cachedPer1M ?? null),
              outputPer1M:
                remote.pricing?.outputPer1M !== undefined && remote.pricing.outputPer1M !== null
                  ? remote.pricing.outputPer1M
                  : (existing?.pricing.outputPer1M ?? null),
              perUnit:
                remote.pricing?.perUnit !== undefined && remote.pricing.perUnit !== null
                  ? remote.pricing.perUnit
                  : (existing?.pricing.perUnit ?? null),
              unitLabel: remote.pricing?.unitLabel ?? existing?.pricing.unitLabel ?? null,
            },
          };
        });
        return {
          ...prev,
          name: targetName,
          models: merged,
          currency: fetchedCurrency ?? prev.currency,
        };
      });

      setVisibleLimit(50);
      setFetchSuccess(t.settings.fetchSuccess(targetName, data.models.length));
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : t.settings.fetchErrorFallback);
    } finally {
      setIsLoadingModels(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedProviders: ApiProviderConfig[] = providers.map((p, idx) => {
      const cleanUrl = p.apiBaseUrl.trim() || 'https://routerai.ru/api/v1';
      const cleanName =
        p.name.trim() || inferProviderLabelFromUrl(cleanUrl) || `${t.settings.providerDefault} ${idx + 1}`;
      const currLabel = p.currency?.label;
      return {
        ...p,
        name: cleanName,
        apiBaseUrl: cleanUrl,
        apiKey: p.apiKey.trim(),
        models: p.models.map((m) => ({
          ...m,
          provider: cleanName,
          providerId: p.id,
          currencyLabel: m.currencyLabel ?? currLabel,
        })),
      };
    });

    const primary = cleanedProviders[0];
    onSave({
      apiKey: primary?.apiKey ?? '',
      apiBaseUrl: primary?.apiBaseUrl ?? 'https://routerai.ru/api/v1',
      currency: primary?.currency ?? settings.currency,
      providers: cleanedProviders,
      models: flattenProvidersModels(cleanedProviders),
      tts: ttsDraft,
      language: languageDraft,
      uiEffectsEnabled: uiEffectsDraft,
    });
    onClose();
  };

  const kindLabel = (kind: ModelKind) =>
    kind === 'image' ? 'IMG' : kind === 'video' ? 'VID' : 'TXT';

  const isActiveMatchingServer =
    Boolean(serverCfg?.hasServerApiKey) &&
    Boolean(activeProvider) &&
    !activeProvider!.apiKey.trim() &&
    Boolean(activeProvider!.apiBaseUrl.trim()) &&
    (() => {
      try {
        return (
          new URL(activeProvider!.apiBaseUrl.trim()).hostname.toLowerCase() ===
          new URL(serverCfg!.apiBaseUrl.trim()).hostname.toLowerCase()
        );
      } catch {
        return false;
      }
    })();

  const currencySymbol =
    activeProvider?.currency?.label ??
    (activeProvider?.apiBaseUrl.includes('routerai.ru') ? '₽' : '$');

  return (
    <AnimatedModal isOpen={isOpen} onClose={onClose}>
      <form
        onSubmit={handleSave}
        className="mx-auto flex max-h-[88vh] w-full max-w-[92vw] md:max-w-[740px] flex-col overflow-y-auto rounded-[14px] border border-white/[0.08] bg-[#0D0F14]/98 text-[#F4F4F5] shadow-[0_32px_80px_rgba(0,0,0,0.82)] backdrop-blur-xl"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-white/[0.07] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <h2 className="text-[13px] font-medium tracking-[-0.01em] text-zinc-100">
              {t.settings.title}
            </h2>
            <span className="font-mono text-[10.5px] tabular-nums text-zinc-500">
              {providers.length} / {MAX_PROVIDERS}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
            aria-label={t.settings.closeAria}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {/* Interface Language Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-white/[0.015] px-3.5 py-2.5">
            <div className="min-w-0">
              <div className="text-xs font-medium text-zinc-200">{t.settings.languageLabel}</div>
              <div className="text-[11px] text-zinc-500">{t.settings.languageHint}</div>
            </div>
            <div
              role="group"
              aria-label={t.settings.languageLabel}
              className="inline-flex shrink-0 items-center rounded-lg border border-white/[0.08] bg-[#0B0C10] p-0.5"
            >
              {(['en', 'ru'] as const).map((code) => {
                const active = languageDraft === code;
                const label = code === 'en' ? t.settings.langEnglish : t.settings.langRussian;
                return (
                  <button
                    key={code}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setLanguageDraft(code)}
                    className={`h-7 rounded-md px-3 text-[11.5px] font-medium transition-colors ${
                      active
                        ? 'bg-zinc-100 text-zinc-950'
                        : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Visual Effects & Glass (Performance Mode) Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-white/[0.015] px-3.5 py-2.5">
            <div className="min-w-0">
              <div className="text-xs font-medium text-zinc-200">{t.settings.uiEffectsLabel}</div>
              <div className="text-[11px] text-zinc-500">{t.settings.uiEffectsHint}</div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={uiEffectsDraft}
              aria-label={t.settings.uiEffectsLabel}
              onClick={() => setUiEffectsDraft((prev) => !prev)}
              className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-white/[0.08] bg-[#0B0C10] px-2.5 py-1.5 text-[11.5px] font-medium transition-colors hover:border-white/[0.16]"
            >
              <span className={uiEffectsDraft ? 'text-sky-300' : 'text-zinc-400'}>
                {uiEffectsDraft ? t.settings.uiEffectsOn : t.settings.uiEffectsOff}
              </span>
              <span
                className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                  uiEffectsDraft ? 'bg-sky-500/80' : 'bg-zinc-700'
                }`}
              >
                <span
                  className={`inline-block h-3 w-3 rounded-full bg-white transition-transform ${
                    uiEffectsDraft ? 'translate-x-3.5' : 'translate-x-0.5'
                  }`}
                />
              </span>
            </button>
          </div>

          {/* Provider Tabs Bar */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {providers.map((prov) => {
                const isActive = prov.id === activeProvider?.id;
                const enabledCount = prov.models.reduce((acc, m) => (m.enabled ? acc + 1 : acc), 0);
                return (
                  <button
                    key={prov.id}
                    type="button"
                    onClick={() => handleSelectProvider(prov.id)}
                    className={`inline-flex h-7 max-w-[190px] items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-medium transition-colors ${
                      isActive
                        ? 'border-white/[0.2] bg-white/[0.1] text-zinc-100'
                        : 'border-white/[0.07] bg-white/[0.02] text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200'
                    }`}
                  >
                    <span className="truncate">{prov.name || t.settings.providerDefault}</span>
                    {enabledCount > 0 && (
                      <span className="shrink-0 font-mono text-[10px] tabular-nums text-zinc-500">
                        {enabledCount}
                      </span>
                    )}
                  </button>
                );
              })}

              {providers.length < MAX_PROVIDERS && (
                <button
                  type="button"
                  onClick={handleAddProvider}
                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-dashed border-white/[0.14] bg-transparent px-2.5 text-[11.5px] text-zinc-400 transition-colors hover:border-white/[0.26] hover:bg-white/[0.04] hover:text-zinc-100"
                >
                  <Plus className="h-3 w-3" />
                  <span>{t.settings.addProvider}</span>
                </button>
              )}
            </div>

            {activeProvider && (
              <div className="space-y-3 rounded-xl border border-white/[0.07] bg-white/[0.015] p-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-4 space-y-1.5">
                    <label className="block text-[11px] text-zinc-400">{t.settings.nameLabel}</label>
                    <input
                      type="text"
                      value={activeProvider.name}
                      onChange={(e) =>
                        updateProvider(activeProvider.id, (p) => ({ ...p, name: e.target.value }))
                      }
                      placeholder={t.settings.namePlaceholder}
                      className="w-full rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 transition-colors focus:border-white/[0.24] focus:bg-white/[0.045] focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-4 space-y-1.5">
                    <label className="block text-[11px] text-zinc-400 truncate">
                      {t.settings.apiKeyLabel}
                      {isActiveMatchingServer && (
                        <span className="ml-1.5 font-mono text-[10px] text-emerald-400/90">
                          (.env)
                        </span>
                      )}
                    </label>
                    <div className="relative">
                      <input
                        type={showKey ? 'text' : 'password'}
                        value={activeProvider.apiKey}
                        onChange={(e) =>
                          updateProvider(activeProvider.id, (p) => ({ ...p, apiKey: e.target.value }))
                        }
                        placeholder={t.settings.apiKeyPlaceholder}
                        className="w-full rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-2 pr-8 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 transition-colors focus:border-white/[0.24] focus:bg-white/[0.045] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowKey((prev) => !prev)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 transition-colors hover:text-zinc-200"
                        aria-label={showKey ? t.settings.hideKey : t.settings.showKey}
                      >
                        {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div className="sm:col-span-4 space-y-1.5">
                    <label className="block text-[11px] text-zinc-400">
                      {t.settings.baseUrlLabel}
                    </label>
                    <input
                      type="url"
                      value={activeProvider.apiBaseUrl}
                      onChange={(e) =>
                        updateProvider(activeProvider.id, (p) => ({
                          ...p,
                          apiBaseUrl: e.target.value,
                        }))
                      }
                      placeholder={t.settings.baseUrlPlaceholder}
                      className="w-full rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 transition-colors focus:border-white/[0.24] focus:bg-white/[0.045] focus:outline-none"
                    />
                  </div>
                </div>

                <p className="text-[11px] leading-[1.45] text-zinc-500">
                  {t.settings.routerAiHintPrefix}
                  <a
                    href={ROUTERAI_REFERRAL_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-zinc-300 underline decoration-white/25 underline-offset-2 transition-colors hover:text-white hover:decoration-white/60"
                  >
                    {t.settings.routerAiHintLink}
                  </a>
                  {t.settings.routerAiHintSuffix}
                </p>

                {/* Quick presets + Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <div className="flex flex-wrap items-center gap-1">
                    {PROVIDER_QUICK_PRESETS.map((preset) => (
                      <button
                        key={preset.url}
                        type="button"
                        onClick={() =>
                          updateProvider(activeProvider.id, (p) => ({
                            ...p,
                            name: preset.name,
                            apiBaseUrl: preset.url,
                          }))
                        }
                        className="rounded-md border border-white/[0.07] bg-white/[0.02] px-2 py-0.5 text-[10.5px] text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-200"
                      >
                        {preset.name}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {providers.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleDeleteProvider(activeProvider.id)}
                        title={t.settings.deleteProvider}
                        aria-label={t.settings.deleteProvider}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.02] text-zinc-500 transition-colors hover:border-rose-500/35 hover:bg-rose-500/12 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isLoadingModels}
                      onClick={handleFetchModels}
                      className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.05] px-3 text-xs font-medium text-zinc-100 transition-colors hover:bg-white/[0.1] disabled:opacity-50"
                    >
                      {isLoadingModels ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-300" />
                      ) : (
                        <CloudDownload className="h-3.5 w-3.5 text-zinc-300" />
                      )}
                      <span>{t.settings.fetchModels}</span>
                    </button>
                  </div>
                </div>

                {fetchError && (
                  <div className="rounded-lg border border-rose-500/25 bg-rose-500/[0.08] px-3 py-2 text-xs text-rose-200/95">
                    {fetchError}
                  </div>
                )}
                {fetchSuccess && (
                  <div className="rounded-lg border border-white/[0.09] bg-white/[0.04] px-3 py-2 text-xs text-zinc-300">
                    {fetchSuccess}
                  </div>
                )}

                {/* Models table for ACTIVE provider (paginated by 50, enabled pinned first) */}
                <div className="space-y-2 pt-2 border-t border-white/[0.06]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-medium text-zinc-200">
                      <span>
                        {t.settings.modelsHeader(
                          activeProvider.name || t.settings.providerDefault,
                          currencySymbol
                        )}
                      </span>
                      {activeProvider.models.length > 0 && (
                        <span className="font-mono text-[11px] font-normal tabular-nums text-zinc-500">
                          {selectedCount} / {activeProvider.models.length}
                        </span>
                      )}
                    </div>

                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-zinc-500" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => {
                          setSearchQuery(e.target.value);
                          setVisibleLimit(50);
                        }}
                        placeholder={t.settings.searchModelsPlaceholder}
                        className="w-44 rounded-lg border border-white/[0.08] bg-white/[0.03] py-1 pl-7 pr-2 text-[11px] text-zinc-200 placeholder:text-zinc-600 transition-colors focus:border-white/[0.24] focus:outline-none"
                      />
                    </div>
                  </div>

                  {activeProvider.models.length === 0 ? (
                    <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-5 text-center text-xs text-zinc-500">
                      {t.settings.emptyModelsBefore}{' '}
                      <span className="text-zinc-300">
                        {activeProvider.name || t.settings.providerDefault}
                      </span>
                      {t.settings.emptyModelsAfter}
                    </div>
                  ) : filteredModels.length === 0 ? (
                    <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-5 text-center text-xs text-zinc-500">
                      {t.settings.noModelsFound(searchQuery.trim())}
                    </div>
                  ) : (
                    <div className="max-h-60 overflow-y-auto rounded-xl border border-white/[0.07] bg-[#0D0F14]">
                      <table className="w-full text-left text-xs">
                        <thead className="sticky top-0 z-10 border-b border-white/[0.07] bg-[#101218] text-[11px] text-zinc-500">
                          <tr>
                            <th className="px-3 py-2 font-medium">{t.settings.colModel}</th>
                            <th className="px-2 py-2 font-medium text-center">{t.settings.colType}</th>
                            <th className="px-2 py-2 font-medium text-right">Input {currencySymbol}</th>
                            <th className="px-2 py-2 font-medium text-right">Cached {currencySymbol}</th>
                            <th className="px-3 py-2 font-medium text-right">Output {currencySymbol}</th>
                            <th className="px-3 py-2 font-medium text-right">{t.settings.colPerUnit}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.05] bg-[#0D0F14]">
                          {visibleModels.map((model) => (
                            <tr
                              key={model.id}
                              className={`transition-colors ${
                                model.enabled
                                  ? 'bg-white/[0.035]'
                                  : 'opacity-70 hover:opacity-100 hover:bg-white/[0.02]'
                              }`}
                            >
                              <td className="px-3 py-1.5">
                                <button
                                  type="button"
                                  onClick={() => toggleModelEnabled(model.id)}
                                  className="flex items-center gap-2 text-left max-w-[240px]"
                                >
                                  {model.enabled ? (
                                    <CheckSquare className="h-3.5 w-3.5 shrink-0 text-zinc-100" />
                                  ) : (
                                    <Square className="h-3.5 w-3.5 shrink-0 text-zinc-600" />
                                  )}
                                  <span className="truncate font-medium text-zinc-200">
                                    {model.label}
                                  </span>
                                </button>
                              </td>
                              <td className="px-2 py-1.5 text-center font-mono text-[10px] text-zinc-500">
                                {kindLabel(model.kind)}
                              </td>
                              <td className="px-1.5 py-1.5 text-right">
                                <input
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  placeholder="—"
                                  value={model.pricing.inputPer1M ?? ''}
                                  onChange={(e) =>
                                    updateModelPricing(model.id, 'inputPer1M', e.target.value)
                                  }
                                  className="w-16 rounded-md border border-white/[0.07] bg-white/[0.03] px-1.5 py-1 text-right font-mono text-[11px] tabular-nums text-zinc-100 placeholder:text-zinc-600 focus:border-white/[0.24] focus:outline-none"
                                />
                              </td>
                              <td className="px-1.5 py-1.5 text-right">
                                <input
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  placeholder="—"
                                  value={model.pricing.cachedPer1M ?? ''}
                                  onChange={(e) =>
                                    updateModelPricing(model.id, 'cachedPer1M', e.target.value)
                                  }
                                  className="w-16 rounded-md border border-white/[0.07] bg-white/[0.03] px-1.5 py-1 text-right font-mono text-[11px] tabular-nums text-zinc-100 placeholder:text-zinc-600 focus:border-white/[0.24] focus:outline-none"
                                />
                              </td>
                              <td className="px-3 py-1.5 text-right">
                                <input
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  placeholder="—"
                                  value={model.pricing.outputPer1M ?? ''}
                                  onChange={(e) =>
                                    updateModelPricing(model.id, 'outputPer1M', e.target.value)
                                  }
                                  className="w-16 rounded-md border border-white/[0.07] bg-white/[0.03] px-1.5 py-1 text-right font-mono text-[11px] tabular-nums text-zinc-100 placeholder:text-zinc-600 focus:border-white/[0.24] focus:outline-none"
                                />
                              </td>
                              <td className="px-3 py-1.5 text-right">
                                {model.pricing.perUnit !== null &&
                                model.pricing.perUnit !== undefined ? (
                                  <span
                                    className="font-mono text-[11px] tabular-nums text-zinc-300"
                                    title={t.settings.unitPriceTitle(
                                      model.pricing.unitLabel ?? t.settings.perUnitFallback
                                    )}
                                  >
                                    {model.pricing.perUnit} {currencySymbol}
                                    <span className="ml-1 text-[9px] text-zinc-500">
                                      /{model.pricing.unitLabel ?? t.settings.perUnitFallback}
                                    </span>
                                  </span>
                                ) : (
                                  <span className="font-mono text-[11px] text-zinc-600">—</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>

                      {filteredModels.length > visibleModels.length && (
                        <div className="border-t border-white/[0.07] bg-[#0A0C10] p-2 text-center">
                          <button
                            type="button"
                            onClick={() => setVisibleLimit((prev) => prev + 50)}
                            className="w-full rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 font-mono text-[11px] tabular-nums text-zinc-300 transition-colors hover:bg-white/[0.07] hover:text-zinc-100"
                          >
                            {t.settings.loadMore(visibleModels.length, filteredModels.length)}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="border-t border-white/[0.07]" />

          {/* TTS Provider Settings (ElevenLabs / OpenAI-compatible) */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-medium text-zinc-200">
                {t.settings.ttsSectionTitle}
              </div>
              {ttsServerStatus?.hasServerKey && !ttsDraft.apiKey.trim() && (
                <span className="text-[11px] font-mono text-zinc-400">
                  {t.settings.ttsServerKeyActive}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="block text-[11px] text-zinc-400">
                  {t.settings.ttsApiKeyLabel}
                </label>
                <div className="relative">
                  <input
                    type={showTtsKey ? 'text' : 'password'}
                    value={ttsDraft.apiKey}
                    onChange={(e) => updateTtsField('apiKey', e.target.value)}
                    placeholder={
                      ttsServerStatus?.hasServerKey
                        ? t.settings.ttsApiKeyPlaceholderServer
                        : t.settings.ttsApiKeyPlaceholderLocal
                    }
                    className="w-full rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-2 pr-9 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 transition-colors focus:border-white/[0.24] focus:bg-white/[0.045] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowTtsKey((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 transition-colors hover:text-zinc-200"
                    aria-label={showTtsKey ? t.settings.ttsHideKey : t.settings.ttsShowKey}
                  >
                    {showTtsKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[11px] text-zinc-400">
                  {t.settings.ttsEndpointLabel}
                </label>
                <input
                  type="url"
                  value={ttsDraft.apiBaseUrl}
                  onChange={(e) => updateTtsField('apiBaseUrl', e.target.value)}
                  placeholder="https://routerai.ru/api/v1"
                  className="w-full rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 transition-colors focus:border-white/[0.24] focus:bg-white/[0.045] focus:outline-none"
                />
              </div>
            </div>

            <p className="text-[11px] leading-[1.45] text-zinc-500">
              {t.settings.routerAiHintPrefix}
              <a
                href={ROUTERAI_REFERRAL_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-zinc-300 underline decoration-white/25 underline-offset-2 transition-colors hover:text-white hover:decoration-white/60"
              >
                {t.settings.routerAiHintLink}
              </a>
              {t.settings.routerAiHintSuffix}
            </p>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[11px] text-zinc-500">
                {t.settings.ttsEndpointsHintPrefix}
                <span className="font-mono text-zinc-400">/text-to-speech</span>
                {t.settings.ttsEndpointsHintMid}
                <span className="font-mono text-zinc-400">/audio/speech</span>).
              </p>

              <label className="flex items-center gap-2 text-[11px] text-zinc-400 shrink-0">
                <span>{t.settings.ttsRateLabel}</span>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={ttsDraft.ratePer1kCharsRub}
                  onChange={(e) => {
                    const num = Number(e.target.value);
                    updateTtsField('ratePer1kCharsRub', Number.isFinite(num) && num >= 0 ? num : 0);
                  }}
                  className="w-20 rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-1 text-right font-mono text-xs tabular-nums text-zinc-100 transition-colors focus:border-white/[0.24] focus:outline-none"
                />
              </label>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-white/[0.07] bg-[#0A0C10] px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-white/[0.09] bg-white/[0.03] px-3.5 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.08] hover:text-zinc-100"
          >
            {t.common.cancel}
          </button>
          <button
            type="submit"
            className="rounded-lg bg-zinc-100 px-4 py-1.5 text-xs font-medium text-zinc-950 transition-colors hover:bg-white"
          >
            {t.common.save}
          </button>
        </div>
      </form>
    </AnimatedModal>
  );
};
