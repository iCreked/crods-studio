import type {
  ApiProviderConfig,
  CanvasCard,
  CanvasConnection,
  ConnectionColor,
  GroupColor,
  ModelPricing,
  SceneFormat,
  StudioModel,
  StudioSettings,
  TokenUsage,
  TtsSettings,
  TtsVoiceSettings,
} from '../types/studio';

export const MAX_PROVIDERS = 5;

export const DEFAULT_TTS_SETTINGS: TtsSettings = {
  apiKey: '',
  apiBaseUrl: 'https://routerai.ru/api/v1',
  ratePer1kCharsRub: 29,
};

export const DEFAULT_TTS_VOICE_SETTINGS: TtsVoiceSettings = {
  voiceId: 'JBFqnCBsd6RMkjVDRZzb',
  customVoiceId: '',
  modelId: 'eleven_multilingual_v2',
  stability: 0.5,
  similarityBoost: 0.75,
  style: 0.15,
  speed: 1.0,
};

export const TTS_MODEL_PRESETS: Array<{
  id: string;
  label: string;
  meta: string;
  ratePer1kCharsRub: number;
}> = [
  {
    id: 'eleven_multilingual_v2',
    label: 'ElevenLabs Multilingual v2',
    meta: 'High quality · 29 langs',
    ratePer1kCharsRub: 29,
  },
  {
    id: 'eleven_flash_v2_5',
    label: 'ElevenLabs Flash v2.5',
    meta: 'Ultra-low latency',
    ratePer1kCharsRub: 15,
  },
  {
    id: 'eleven_turbo_v2_5',
    label: 'ElevenLabs Turbo v2.5',
    meta: 'Balanced speed & quality',
    ratePer1kCharsRub: 15,
  },
  {
    id: 'tts-1',
    label: 'OpenAI TTS-1',
    meta: 'Fast OpenAI speech',
    ratePer1kCharsRub: 2.5,
  },
  {
    id: 'tts-1-hd',
    label: 'OpenAI TTS-1 HD',
    meta: 'HD OpenAI speech',
    ratePer1kCharsRub: 5.0,
  },
  {
    id: 'gpt-4o-mini-tts',
    label: 'GPT-4o Mini TTS',
    meta: 'Expressive OpenAI voice',
    ratePer1kCharsRub: 2.5,
  },
];

const ELEVEN_VOICES: Array<{ id: string; label: string; meta: string }> = [
  { id: 'JBFqnCBsd6RMkjVDRZzb', label: 'George', meta: 'Deep warm narrator' },
  { id: 'pNInz6obpgDQGcFmaJgB', label: 'Adam', meta: 'Bold documentary' },
  { id: 'EXAVITQu4vr4xnSDxMaL', label: 'Sarah', meta: 'Clear expressive female' },
  { id: '21m00Tcm4TlvDq8ikWAM', label: 'Rachel', meta: 'Calm editorial' },
  { id: 'ErXwobaYiN019PkySvjV', label: 'Antoni', meta: 'Dynamic crisp male' },
  { id: 'TxGEqnHWrfWFTfGW9XjX', label: 'Josh', meta: 'Energetic Shorts voice' },
  { id: 'AZnzlk1XvdvUeBnXmlld', label: 'Domi', meta: 'Confident upbeat female' },
  { id: 'MF3mGyEYCl7XYWbV9V6O', label: 'Elli', meta: 'Bright conversational' },
];

const OPENAI_VOICES: Array<{ id: string; label: string; meta: string }> = [
  { id: 'alloy', label: 'Alloy', meta: 'Balanced neutral' },
  { id: 'ash', label: 'Ash', meta: 'Grounded & crisp' },
  { id: 'coral', label: 'Coral', meta: 'Warm natural' },
  { id: 'echo', label: 'Echo', meta: 'Smooth baritone' },
  { id: 'fable', label: 'Fable', meta: 'Expressive storyteller' },
  { id: 'onyx', label: 'Onyx', meta: 'Deep resonant' },
  { id: 'nova', label: 'Nova', meta: 'Bright energetic' },
  { id: 'sage', label: 'Sage', meta: 'Calm & clear' },
  { id: 'shimmer', label: 'Shimmer', meta: 'Soft & clear' },
];

export function voicesForModel(modelId?: string): Array<{ id: string; label: string; meta: string }> {
  const lower = (modelId || '').toLowerCase();
  if (lower.startsWith('tts-') || lower.includes('gpt-4o')) {
    return OPENAI_VOICES;
  }
  return ELEVEN_VOICES;
}

export function resolveVoicePresetLabel(voiceId?: string): string {
  const id = (voiceId || '').trim();
  if (!id) return 'George';
  const found =
    ELEVEN_VOICES.find((v) => v.id === id) ||
    OPENAI_VOICES.find((v) => v.id.toLowerCase() === id.toLowerCase());
  return found ? found.label : id.length > 14 ? `${id.slice(0, 12)}…` : id;
}

export function migrateTtsVoiceSettings(
  raw?: Partial<TtsVoiceSettings> | null
): TtsVoiceSettings {
  const merged: TtsVoiceSettings = {
    ...DEFAULT_TTS_VOICE_SETTINGS,
    ...(raw ?? {}),
  };
  const allowed = voicesForModel(merged.modelId);
  if (!merged.customVoiceId && !allowed.some((v) => v.id === merged.voiceId)) {
    merged.voiceId = allowed[0]?.id ?? DEFAULT_TTS_VOICE_SETTINGS.voiceId;
  }
  return merged;
}

export function resolveTtsRatePer1kChars(modelId?: string): number {
  const found = TTS_MODEL_PRESETS.find((m) => m.id === modelId);
  return found?.ratePer1kCharsRub ?? DEFAULT_TTS_SETTINGS.ratePer1kCharsRub;
}

export function calculateTtsCostRub(charCount: number, ratePer1kCharsRub: number): number {
  const chars = Math.max(0, Number(charCount) || 0);
  const rate = Math.max(0, Number(ratePer1kCharsRub) || 0);
  return (chars / 1000) * rate;
}

export function resolveTtsCostRub(
  charCount: number,
  ratePer1kCharsRub: number,
  apiCostRub: number | null
): number {
  if (typeof apiCostRub === 'number' && Number.isFinite(apiCostRub) && apiCostRub >= 0) {
    return apiCostRub;
  }
  return calculateTtsCostRub(charCount, ratePer1kCharsRub);
}

export const FORMAT_OPTIONS: Array<{
  id: SceneFormat;
  label: string;
  width: number;
  height: number;
}> = [
  { id: '9:16', label: '9:16 Shorts / Reels', width: 1080, height: 1920 },
  { id: '16:9', label: '16:9 YouTube', width: 1920, height: 1080 },
  { id: '1:1', label: '1:1 Square', width: 1080, height: 1080 },
];

export function getFormatDimensions(format?: SceneFormat | string): {
  width: number;
  height: number;
} {
  if (format === '16:9') return { width: 1920, height: 1080 };
  if (format === '1:1') return { width: 1080, height: 1080 };
  return { width: 1080, height: 1920 };
}

export const CONNECTION_COLORS: Array<{
  id: ConnectionColor;
  label: string;
  stroke: string;
}> = [
  { id: 'white', label: 'White', stroke: '#F8FAFC' },
  { id: 'orange', label: 'Orange', stroke: '#F97316' },
  { id: 'purple', label: 'Purple', stroke: '#A855F7' },
  { id: 'yellow', label: 'Yellow', stroke: '#FACC15' },
  { id: 'blue', label: 'Blue', stroke: '#38BDF8' },
  { id: 'emerald', label: 'Emerald', stroke: '#34D399' },
  { id: 'amber', label: 'Amber', stroke: '#FBBF24' },
  { id: 'rose', label: 'Rose', stroke: '#FB7185' },
];

export const GROUP_COLORS: Array<{
  id: GroupColor;
  label: string;
  bg: string;
  border: string;
  badgeBg: string;
  text: string;
  swatch: string;
}> = [
  {
    id: 'blue',
    label: 'Blue',
    bg: 'rgba(59, 130, 246, 0.06)',
    border: 'rgba(96, 165, 250, 0.35)',
    badgeBg: 'rgba(30, 58, 138, 0.72)',
    text: '#BFDBFE',
    swatch: '#3B82F6',
  },
  {
    id: 'emerald',
    label: 'Emerald',
    bg: 'rgba(16, 185, 129, 0.06)',
    border: 'rgba(52, 211, 153, 0.35)',
    badgeBg: 'rgba(6, 78, 59, 0.72)',
    text: '#A7F3D0',
    swatch: '#10B981',
  },
  {
    id: 'amber',
    label: 'Amber',
    bg: 'rgba(245, 158, 11, 0.06)',
    border: 'rgba(251, 191, 36, 0.35)',
    badgeBg: 'rgba(120, 53, 15, 0.72)',
    text: '#FDE68A',
    swatch: '#F59E0B',
  },
  {
    id: 'violet',
    label: 'Violet',
    bg: 'rgba(139, 92, 246, 0.07)',
    border: 'rgba(167, 139, 250, 0.35)',
    badgeBg: 'rgba(76, 29, 149, 0.72)',
    text: '#DDD6FE',
    swatch: '#8B5CF6',
  },
  {
    id: 'rose',
    label: 'Rose',
    bg: 'rgba(244, 63, 94, 0.06)',
    border: 'rgba(251, 113, 133, 0.35)',
    badgeBg: 'rgba(136, 19, 55, 0.72)',
    text: '#FECDD3',
    swatch: '#F43F5E',
  },
  {
    id: 'slate',
    label: 'Slate',
    bg: 'rgba(148, 163, 184, 0.06)',
    border: 'rgba(148, 163, 184, 0.32)',
    badgeBg: 'rgba(30, 41, 59, 0.78)',
    text: '#E2E8F0',
    swatch: '#64748B',
  },
];

export function inferProviderLabelFromUrl(url: string): string {
  const lower = (url || '').toLowerCase();
  if (lower.includes('routerai')) return 'RouterAI';
  if (lower.includes('openrouter')) return 'OpenRouter';
  if (lower.includes('openai.com')) return 'OpenAI';
  if (lower.includes('generativelanguage.googleapis')) return 'Google Gemini';
  if (lower.includes('anthropic')) return 'Anthropic';
  if (lower.includes('localhost') || lower.includes('127.0.0.1')) return 'Local';
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, '').split('.')[0] || 'Custom API';
  } catch {
    return 'Provider';
  }
}

export function getModelSelectionKey(model: Pick<StudioModel, 'id' | 'providerId'>): string {
  return model.providerId ? `${model.providerId}::${model.id}` : model.id;
}

export function findModelBySelectionKey(
  models: StudioModel[],
  selectionKey?: string | null
): StudioModel | undefined {
  if (!selectionKey) return undefined;
  const exact = models.find((m) => getModelSelectionKey(m) === selectionKey);
  if (exact) return exact;
  const bareId = selectionKey.includes('::') ? selectionKey.split('::').slice(1).join('::') : selectionKey;
  return models.find((m) => m.id === bareId);
}

export function flattenProvidersModels(providers: ApiProviderConfig[]): StudioModel[] {
  const result: StudioModel[] = [];
  for (const p of providers) {
    const currencyLabel = p.currency?.label || '₽';
    for (const m of p.models ?? []) {
      result.push({
        ...m,
        provider: p.name || m.provider || inferProviderLabelFromUrl(p.apiBaseUrl),
        providerId: p.id,
        currencyLabel: m.currencyLabel || currencyLabel,
      });
    }
  }
  return result;
}

export const DEFAULT_SETTINGS: StudioSettings = {
  apiKey: '',
  apiBaseUrl: 'https://routerai.ru/api/v1',
  models: [],
  providers: [
    {
      id: 'provider-1',
      name: 'RouterAI',
      apiKey: '',
      apiBaseUrl: 'https://routerai.ru/api/v1',
      models: [],
      currency: { code: 'RUB', label: '₽' },
    },
  ],
  tts: { ...DEFAULT_TTS_SETTINGS },
  currency: { code: 'RUB', label: '₽' },
  language: 'en',
  uiEffectsEnabled: true,
};

export function ensureProvidersInSettings(
  raw?: (Partial<StudioSettings> & { routerAiKey?: string; routerAiEndpoint?: string }) | null
): StudioSettings {
  const baseUrl =
    raw?.apiBaseUrl?.trim() ||
    raw?.routerAiEndpoint?.trim() ||
    DEFAULT_SETTINGS.apiBaseUrl;
  const apiKey = raw?.apiKey ?? raw?.routerAiKey ?? '';
  const currency = raw?.currency ?? { code: 'RUB', label: '₽' };
  const language = raw?.language === 'ru' ? 'ru' : 'en';

  let providers: ApiProviderConfig[] = Array.isArray(raw?.providers)
    ? raw!.providers.slice(0, MAX_PROVIDERS).map((p, idx) => ({
        id: p.id || `provider-${idx + 1}`,
        name: p.name || inferProviderLabelFromUrl(p.apiBaseUrl || baseUrl),
        apiKey: p.apiKey ?? '',
        apiBaseUrl: p.apiBaseUrl || DEFAULT_SETTINGS.apiBaseUrl,
        models: Array.isArray(p.models) ? p.models : [],
        currency: p.currency ?? currency,
      }))
    : [];

  if (providers.length === 0) {
    providers = [
      {
        id: 'provider-1',
        name: inferProviderLabelFromUrl(baseUrl),
        apiKey,
        apiBaseUrl: baseUrl,
        models: Array.isArray(raw?.models) ? raw!.models : [],
        currency,
      },
    ];
  }

  const flattened = flattenProvidersModels(providers);
  const first = providers[0];

  return {
    apiKey: first?.apiKey ?? apiKey,
    apiBaseUrl: first?.apiBaseUrl ?? baseUrl,
    models: flattened,
    providers,
    tts: {
      ...DEFAULT_TTS_SETTINGS,
      ...(raw?.tts ?? {}),
    },
    currency: first?.currency ?? currency,
    language,
    uiEffectsEnabled: raw?.uiEffectsEnabled !== false,
  };
}

export function calculateCostRub(usage: TokenUsage, pricing?: ModelPricing): number {
  if (!pricing) return 0;
  if (typeof pricing.perUnit === 'number' && pricing.perUnit > 0) {
    return pricing.perUnit;
  }
  const promptTokens = Math.max(0, Number(usage.prompt_tokens) || 0);
  const cachedTokens = Math.min(promptTokens, Math.max(0, Number(usage.cached_tokens) || 0));
  const nonCachedPrompt = Math.max(0, promptTokens - cachedTokens);
  const completionTokens = Math.max(0, Number(usage.completion_tokens) || 0);

  const inCost = (nonCachedPrompt / 1_000_000) * (pricing.inputPer1M ?? 0);
  const cachedCost =
    (cachedTokens / 1_000_000) * (pricing.cachedPer1M ?? pricing.inputPer1M ?? 0);
  const outCost = (completionTokens / 1_000_000) * (pricing.outputPer1M ?? 0);
  return inCost + cachedCost + outCost;
}

export function formatRub(amount: number): string {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return '0.00 ₽';
  if (n < 0.01) return `${n.toFixed(4)} ₽`;
  if (n < 10) return `${n.toFixed(2)} ₽`;
  return `${n.toFixed(1)} ₽`;
}

export function formatCompactModelTariff(model: StudioModel): string {
  const curr = model.currencyLabel || '₽';
  if (typeof model.pricing?.perUnit === 'number' && model.pricing.perUnit > 0) {
    return `${model.pricing.perUnit}${curr}/${model.pricing.unitLabel || 'шт'}`;
  }
  const inp = model.pricing?.inputPer1M;
  const out = model.pricing?.outputPer1M;
  if (typeof inp === 'number' && typeof out === 'number' && (inp > 0 || out > 0)) {
    return `${inp}/${out}${curr}`;
  }
  return '';
}

export function formatDurationSec(seconds?: number | null): string {
  const total = Math.max(0, Number(seconds) || 0);
  const mins = Math.floor(total / 60);
  const secs = Math.floor(total % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatBytes(bytes?: number | null): string {
  const n = Math.max(0, Number(bytes) || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export const INITIAL_STARTER_CARDS: CanvasCard[] = [];
export const INITIAL_STARTER_CONNECTIONS: CanvasConnection[] = [];
