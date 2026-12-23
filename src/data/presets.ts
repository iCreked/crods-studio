import type {
  ApiProviderConfig,
  CanvasCard,
  CanvasConnection,
  ConnectionColor,
  GroupColor,
  SceneFormat,
  StudioModel,
  StudioSettings,
  TokenUsage,
  TtsSettings,
  TtsVoiceSettings,
} from '../types/studio';

export const MAX_PROVIDERS = 5;

export const INITIAL_STARTER_CARDS: CanvasCard[] = [];
export const INITIAL_STARTER_CONNECTIONS: CanvasConnection[] = [];

export const DEFAULT_TTS_SETTINGS: TtsSettings = {
  apiKey: '',
  apiBaseUrl: 'https://routerai.ru/api/v1',
  ratePer1kCharsRub: 9.12,
};

export const DEFAULT_TTS_VOICE_SETTINGS: TtsVoiceSettings = {
  voiceId: 'EXAVITQu4vr4xnSDxMaL',
  customVoiceId: '',
  modelId: 'eleven_multilingual_v2',
  stability: 0.5,
  similarityBoost: 0.75,
  style: 0,
  speed: 1,
};

export const DEFAULT_SETTINGS: StudioSettings = {
  apiKey: '',
  apiBaseUrl: 'https://routerai.ru/api/v1',
  models: [],
  providers: [
    {
      id: 'prov-default',
      name: 'RouterAI',
      apiKey: '',
      apiBaseUrl: 'https://routerai.ru/api/v1',
      models: [],
      currency: { code: 'RUB', label: '₽' },
    },
  ],
  tts: DEFAULT_TTS_SETTINGS,
  currency: { code: 'RUB', label: '₽' },
  language: 'en',
};

export interface FormatOption {
  id: SceneFormat;
  label: string;
  width: number;
  height: number;
}

export const FORMAT_OPTIONS: FormatOption[] = [
  { id: '9:16', label: '9:16 Vertical', width: 1080, height: 1920 },
  { id: '16:9', label: '16:9 Landscape', width: 1920, height: 1080 },
  { id: '1:1', label: '1:1 Square', width: 1080, height: 1080 },
];

export function getFormatDimensions(format: SceneFormat): { width: number; height: number } {
  const matched = FORMAT_OPTIONS.find((item) => item.id === format);
  return matched ? { width: matched.width, height: matched.height } : { width: 1080, height: 1920 };
}

export interface GroupColorTheme {
  id: GroupColor;
  label: string;
  bg: string;
  border: string;
  badgeBg: string;
  text: string;
  swatch: string;
}

export const GROUP_COLORS: GroupColorTheme[] = [
  {
    id: 'blue',
    label: 'Blue',
    bg: 'rgba(59, 130, 246, 0.08)',
    border: 'rgba(96, 165, 250, 0.35)',
    badgeBg: 'rgba(59, 130, 246, 0.18)',
    text: '#93C5FD',
    swatch: '#3B82F6',
  },
  {
    id: 'emerald',
    label: 'Emerald',
    bg: 'rgba(16, 185, 129, 0.08)',
    border: 'rgba(52, 211, 153, 0.35)',
    badgeBg: 'rgba(16, 185, 129, 0.18)',
    text: '#6EE7B7',
    swatch: '#10B981',
  },
  {
    id: 'amber',
    label: 'Amber',
    bg: 'rgba(245, 158, 11, 0.08)',
    border: 'rgba(251, 191, 36, 0.35)',
    badgeBg: 'rgba(245, 158, 11, 0.18)',
    text: '#FCD34D',
    swatch: '#F59E0B',
  },
  {
    id: 'violet',
    label: 'Violet',
    bg: 'rgba(139, 92, 246, 0.08)',
    border: 'rgba(167, 139, 250, 0.35)',
    badgeBg: 'rgba(139, 92, 246, 0.18)',
    text: '#C4B5FD',
    swatch: '#8B5CF6',
  },
  {
    id: 'rose',
    label: 'Rose',
    bg: 'rgba(244, 63, 94, 0.08)',
    border: 'rgba(251, 113, 133, 0.35)',
    badgeBg: 'rgba(244, 63, 94, 0.18)',
    text: '#FDA4AF',
    swatch: '#F43F5E',
  },
  {
    id: 'slate',
    label: 'Slate',
    bg: 'rgba(148, 163, 184, 0.08)',
    border: 'rgba(148, 163, 184, 0.32)',
    badgeBg: 'rgba(148, 163, 184, 0.18)',
    text: '#CBD5E1',
    swatch: '#94A3B8',
  },
];

export interface ConnectionColorTheme {
  id: ConnectionColor;
  label: string;
  stroke: string;
}

export const CONNECTION_COLORS: ConnectionColorTheme[] = [
  { id: 'white', label: 'White', stroke: '#F8FAFC' },
  { id: 'orange', label: 'Orange (Audio)', stroke: '#F97316' },
  { id: 'purple', label: 'Purple (Image)', stroke: '#A855F7' },
  { id: 'yellow', label: 'Yellow (Data)', stroke: '#FACC15' },
  { id: 'blue', label: 'Blue', stroke: '#3B82F6' },
  { id: 'emerald', label: 'Emerald', stroke: '#10B981' },
  { id: 'amber', label: 'Amber', stroke: '#F59E0B' },
  { id: 'rose', label: 'Rose', stroke: '#F43F5E' },
];

export interface TtsModelPreset {
  id: string;
  label: string;
  meta: string;
  ratePer1kCharsRub: number;
}

export const TTS_MODEL_PRESETS: TtsModelPreset[] = [
  {
    id: 'eleven_multilingual_v2',
    label: 'Multilingual v2',
    meta: 'High quality · RU/EN',
    ratePer1kCharsRub: 9.12,
  },
  {
    id: 'eleven_turbo_v2_5',
    label: 'Turbo v2.5',
    meta: 'Fast · Low latency',
    ratePer1kCharsRub: 4.56,
  },
  {
    id: 'eleven_flash_v2_5',
    label: 'Flash v2.5',
    meta: 'Ultra-fast',
    ratePer1kCharsRub: 4.56,
  },
  {
    id: 'eleven_v3',
    label: 'Eleven v3',
    meta: 'Expressive',
    ratePer1kCharsRub: 9.12,
  },
];

export interface TtsVoicePreset {
  id: string;
  label: string;
  meta: string;
}

const DEFAULT_VOICE_PRESETS: TtsVoicePreset[] = [
  { id: 'EXAVITQu4vr4xnSDxMaL', label: 'Sarah', meta: 'Soft female · Narration' },
  { id: 'pNInz6obpgDQGcFmaJgB', label: 'Adam', meta: 'Deep male · Documentary' },
  { id: '21m00Tcm4TlvDq8ikWAM', label: 'Rachel', meta: 'Clear female · Studio' },
  { id: 'TX3LPaxmHKxFdv7VOQHJ', label: 'Liam', meta: 'Energetic male · Promo' },
  { id: 'Xb7hH8MSUJpSbSDYk0k2', label: 'Alice', meta: 'Crisp female · News' },
  { id: 'CwhRBWXzGAHq8TQ4Fs17', label: 'Roger', meta: 'Confident male · Ad' },
  { id: 'cgSgspJ2msm6clMCkdW9', label: 'Jessica', meta: 'Expressive · Social' },
  { id: 'cjVigY5qzO86Huf0OWal', label: 'Eric', meta: 'Smooth male · Conversational' },
];

export function voicesForModel(_modelId: string): TtsVoicePreset[] {
  return DEFAULT_VOICE_PRESETS;
}

export function resolveVoicePresetLabel(voiceId: string): string {
  const clean = voiceId.trim();
  if (!clean) return 'Sarah';
  const found = DEFAULT_VOICE_PRESETS.find((v) => v.id === clean);
  return found ? found.label : clean;
}

export function resolveTtsRatePer1kChars(modelId?: string): number {
  const clean = (modelId ?? '').trim();
  const matched = TTS_MODEL_PRESETS.find((m) => m.id === clean);
  return matched ? matched.ratePer1kCharsRub : 9.12;
}

export function calculateTtsCostRub(charCount: number, ratePer1kCharsRub: number): number {
  if (!Number.isFinite(charCount) || charCount <= 0) return 0;
  const rate = Number.isFinite(ratePer1kCharsRub) && ratePer1kCharsRub >= 0 ? ratePer1kCharsRub : 9.12;
  return (charCount / 1000) * rate;
}

export function resolveTtsCostRub(
  charCount: number,
  ratePer1kCharsRub: number,
  apiReportedCostRub: number | null
): number {
  if (typeof apiReportedCostRub === 'number' && Number.isFinite(apiReportedCostRub) && apiReportedCostRub >= 0) {
    return apiReportedCostRub;
  }
  return calculateTtsCostRub(charCount, ratePer1kCharsRub);
}

export function migrateTtsVoiceSettings(raw?: Partial<TtsVoiceSettings> | null): TtsVoiceSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_TTS_VOICE_SETTINGS };
  }
  const modelId =
    typeof raw.modelId === 'string' && raw.modelId.trim()
      ? raw.modelId.trim()
      : DEFAULT_TTS_VOICE_SETTINGS.modelId;
  const voiceId =
    typeof raw.voiceId === 'string' && raw.voiceId.trim()
      ? raw.voiceId.trim()
      : DEFAULT_TTS_VOICE_SETTINGS.voiceId;

  return {
    voiceId,
    customVoiceId: typeof raw.customVoiceId === 'string' ? raw.customVoiceId : '',
    modelId,
    stability:
      typeof raw.stability === 'number' && Number.isFinite(raw.stability)
        ? Math.min(1, Math.max(0, raw.stability))
        : DEFAULT_TTS_VOICE_SETTINGS.stability,
    similarityBoost:
      typeof raw.similarityBoost === 'number' && Number.isFinite(raw.similarityBoost)
        ? Math.min(1, Math.max(0, raw.similarityBoost))
        : DEFAULT_TTS_VOICE_SETTINGS.similarityBoost,
    style:
      typeof raw.style === 'number' && Number.isFinite(raw.style)
        ? Math.min(1, Math.max(0, raw.style))
        : DEFAULT_TTS_VOICE_SETTINGS.style,
    speed:
      typeof raw.speed === 'number' && Number.isFinite(raw.speed)
        ? Math.min(1.2, Math.max(0.7, raw.speed))
        : DEFAULT_TTS_VOICE_SETTINGS.speed,
  };
}

export function inferProviderLabelFromUrl(rawUrl: string): string {
  const lower = (rawUrl || '').trim().toLowerCase();
  if (!lower) return 'API';
  if (lower.includes('routerai')) return 'RouterAI';
  if (lower.includes('openai.com')) return 'OpenAI';
  if (lower.includes('generativelanguage.googleapis.com') || lower.includes('gemini')) return 'Google Gemini';
  if (lower.includes('openrouter.ai')) return 'OpenRouter';
  if (lower.includes('anthropic.com')) return 'Anthropic';
  if (lower.includes('localhost') || lower.includes('127.0.0.1') || lower.includes('11434')) return 'Local';
  try {
    const parsed = new URL(lower.startsWith('http') ? lower : `https://${lower}`);
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return 'API';
  }
}

export function getModelSelectionKey(model: Pick<StudioModel, 'id' | 'providerId'>): string {
  return model.providerId ? `${model.providerId}::${model.id}` : model.id;
}

export function findModelBySelectionKey(
  models: StudioModel[],
  selectionKey: string
): StudioModel | undefined {
  if (!selectionKey) return undefined;
  const exact = models.find((m) => getModelSelectionKey(m) === selectionKey);
  if (exact) return exact;
  return models.find((m) => m.id === selectionKey);
}

export function flattenProvidersModels(providers: ApiProviderConfig[]): StudioModel[] {
  const flattened: StudioModel[] = [];
  for (const prov of providers) {
    const provName = prov.name.trim() || inferProviderLabelFromUrl(prov.apiBaseUrl);
    const currLabel = prov.currency?.label;
    for (const model of prov.models ?? []) {
      flattened.push({
        ...model,
        provider: provName,
        providerId: prov.id,
        currencyLabel: model.currencyLabel ?? currLabel,
      });
    }
  }
  return flattened;
}

export function ensureProvidersInSettings(
  rawSettings?: Partial<StudioSettings> | null
): StudioSettings {
  const safeRaw: Partial<StudioSettings> = rawSettings && typeof rawSettings === 'object' ? rawSettings : {};
  const baseProviders =
    Array.isArray(safeRaw.providers) && safeRaw.providers.length > 0
      ? safeRaw.providers.slice(0, MAX_PROVIDERS)
      : [
          {
            id: 'prov-default',
            name: inferProviderLabelFromUrl(safeRaw.apiBaseUrl || DEFAULT_SETTINGS.apiBaseUrl),
            apiKey: safeRaw.apiKey ?? '',
            apiBaseUrl: safeRaw.apiBaseUrl || DEFAULT_SETTINGS.apiBaseUrl,
            models: Array.isArray(safeRaw.models) ? safeRaw.models : [],
            currency: safeRaw.currency ?? { code: 'RUB', label: '₽' },
          },
        ];

  const normalizedProviders: ApiProviderConfig[] = baseProviders.map((p, idx) => {
    const cleanUrl = (p.apiBaseUrl ?? '').trim() || DEFAULT_SETTINGS.apiBaseUrl;
    const cleanName = (p.name ?? '').trim() || inferProviderLabelFromUrl(cleanUrl) || `Provider ${idx + 1}`;
    const curr = p.currency ?? safeRaw.currency ?? { code: 'RUB', label: '₽' };
    return {
      ...p,
      id: p.id || `prov-${idx + 1}`,
      name: cleanName,
      apiKey: p.apiKey ?? '',
      apiBaseUrl: cleanUrl,
      currency: curr,
      models: (Array.isArray(p.models) ? p.models : []).map((m) => ({
        ...m,
        provider: cleanName,
        providerId: p.id || `prov-${idx + 1}`,
        currencyLabel: m.currencyLabel ?? curr.label,
      })),
    };
  });

  const primary = normalizedProviders[0];
  return {
    ...DEFAULT_SETTINGS,
    ...safeRaw,
    apiKey: primary?.apiKey ?? safeRaw.apiKey ?? '',
    apiBaseUrl: primary?.apiBaseUrl ?? safeRaw.apiBaseUrl ?? DEFAULT_SETTINGS.apiBaseUrl,
    currency: primary?.currency ?? safeRaw.currency ?? DEFAULT_SETTINGS.currency,
    providers: normalizedProviders,
    models: flattenProvidersModels(normalizedProviders),
    tts: {
      ...DEFAULT_TTS_SETTINGS,
      ...(safeRaw.tts ?? {}),
    },
  };
}

export function calculateCostRub(
  usage: TokenUsage | null | undefined,
  pricing: StudioModel['pricing'] | null | undefined
): number {
  if (!pricing) return 0;
  if (typeof pricing.perUnit === 'number' && Number.isFinite(pricing.perUnit) && pricing.perUnit > 0) {
    return pricing.perUnit;
  }
  if (!usage) return 0;
  const promptTokens = Math.max(0, usage.prompt_tokens || 0);
  const cachedTokens = Math.max(0, usage.cached_tokens || 0);
  const completionTokens = Math.max(0, usage.completion_tokens || 0);
  const nonCachedPrompt = Math.max(0, promptTokens - cachedTokens);

  const inputPrice = typeof pricing.inputPer1M === 'number' && pricing.inputPer1M > 0 ? pricing.inputPer1M : 0;
  const cachedPrice =
    typeof pricing.cachedPer1M === 'number' && pricing.cachedPer1M >= 0
      ? pricing.cachedPer1M
      : inputPrice;
  const outputPrice = typeof pricing.outputPer1M === 'number' && pricing.outputPer1M > 0 ? pricing.outputPer1M : 0;

  return (
    (nonCachedPrompt / 1_000_000) * inputPrice +
    (cachedTokens / 1_000_000) * cachedPrice +
    (completionTokens / 1_000_000) * outputPrice
  );
}

export function formatRub(amount: number, currencyLabel = '₽'): string {
  const safe = Number.isFinite(amount) && amount > 0 ? amount : 0;
  if (safe === 0) return `0.00 ${currencyLabel}`;
  if (safe < 0.01) return `${safe.toFixed(4)} ${currencyLabel}`;
  return `${safe.toFixed(2)} ${currencyLabel}`;
}

export function formatCompactModelTariff(model: StudioModel): string {
  const curr = model.currencyLabel || '₽';
  if (typeof model.pricing.perUnit === 'number' && Number.isFinite(model.pricing.perUnit) && model.pricing.perUnit > 0) {
    return `${model.pricing.perUnit}${curr}/${model.pricing.unitLabel || 'unit'}`;
  }
  const inP = model.pricing.inputPer1M;
  const outP = model.pricing.outputPer1M;
  if (typeof inP === 'number' && typeof outP === 'number') {
    return `${inP}/${outP}${curr}`;
  }
  if (typeof outP === 'number') return `${outP}${curr}`;
  if (typeof inP === 'number') return `${inP}${curr}`;
  return '';
}

export function formatDurationSec(seconds?: number | null): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
    return '0:00';
  }
  const whole = Math.round(seconds);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatBytes(bytes?: number | null): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}
