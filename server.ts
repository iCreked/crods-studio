import dotenv from 'dotenv';
import { spawn } from 'child_process';
import express from 'express';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { ProxyAgent, fetch as undiciFetch, type RequestInit as UndiciRequestInit } from 'undici';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const APP_ROOT = process.env.CRODS_APP_DIR
  ? path.resolve(process.env.CRODS_APP_DIR)
  : fs.existsSync(path.resolve(process.cwd(), 'dist', 'index.html')) ||
      fs.existsSync(path.resolve(process.cwd(), 'package.json'))
    ? path.resolve(process.cwd())
    : path.basename(__dirname) === 'dist-server'
      ? path.resolve(__dirname, '..')
      : __dirname;

// Load external .env (next to the launcher / app dir) before falling back to cwd/.env
const externalEnvPath = process.env.CRODS_ENV_FILE
  ? path.resolve(process.env.CRODS_ENV_FILE)
  : path.join(APP_ROOT, '.env');
if (externalEnvPath && fs.existsSync(externalEnvPath)) {
  dotenv.config({ path: externalEnvPath, override: false });
}
dotenv.config({ path: path.resolve(process.cwd(), '.env'), override: false });
dotenv.config({ override: false });

const DATA_DIR = process.env.CRODS_DATA_DIR
  ? path.resolve(process.env.CRODS_DATA_DIR)
  : path.resolve(APP_ROOT, 'data');
const RENDERS_DIR = path.join(DATA_DIR, 'renders');
const AUDIO_DIR = path.join(DATA_DIR, 'audio');
const AUDIO_SPLITS_DIR = path.join(AUDIO_DIR, 'splits');
const MEDIA_DIR = path.join(DATA_DIR, 'media');
const VIDEOS_DIR = path.join(DATA_DIR, 'videos');
const IMAGES_DIR = path.join(DATA_DIR, 'images');
const FILES_DIR = path.join(DATA_DIR, 'files');
const TEMP_WORK_DIR = path.join(DATA_DIR, 'temp_work');
const STATE_FILE = path.join(DATA_DIR, 'studio_state.json');
const LEGACY_PROJECT_FILE = path.join(DATA_DIR, 'studio-project.json');

function createAppTempDir(prefix: string): string {
  if (!fs.existsSync(TEMP_WORK_DIR)) {
    fs.mkdirSync(TEMP_WORK_DIR, { recursive: true });
  }
  return fs.mkdtempSync(path.join(TEMP_WORK_DIR, prefix));
}

let activeListenPort = Number(process.env.PORT) || 3000;
const registeredMediaPaths = new Set<string>();

function isLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '::1' ||
    h === '[::1]' ||
    h.endsWith('.local')
  );
}

let cachedProxyUrl = '';
let cachedProxyAgent: ProxyAgent | null = null;
let proxyInvalidWarned = false;

function resolveProxyUrl(): string | null {
  const raw = (
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    process.env.ALL_PROXY ||
    process.env.all_proxy ||
    ''
  ).trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      if (!proxyInvalidWarned) {
        proxyInvalidWarned = true;
        console.warn('[proxy] Игнорируется прокси с неподдерживаемым протоколом:', parsed.protocol);
      }
      return null;
    }
    return parsed.toString();
  } catch {
    if (!proxyInvalidWarned) {
      proxyInvalidWarned = true;
      console.warn('[proxy] Некорректный формат HTTPS_PROXY / HTTP_PROXY — прокси отключён.');
    }
    return null;
  }
}

function shouldBypassProxy(hostname: string): boolean {
  if (isLoopbackHost(hostname)) return true;
  const noProxy = (process.env.NO_PROXY || process.env.no_proxy || '').trim();
  if (!noProxy) return false;
  const host = hostname.toLowerCase();
  return noProxy
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .some((entry) => entry === '*' || host === entry || (entry.startsWith('.') && host.endsWith(entry)) || host.endsWith(`.${entry}`));
}

function getProxyAgent(targetUrl: string): ProxyAgent | undefined {
  const proxyUrl = resolveProxyUrl();
  if (!proxyUrl) return undefined;
  try {
    const target = new URL(targetUrl);
    if (shouldBypassProxy(target.hostname)) return undefined;
  } catch {
    return undefined;
  }
  if (cachedProxyUrl !== proxyUrl || !cachedProxyAgent) {
    cachedProxyUrl = proxyUrl;
    cachedProxyAgent = new ProxyAgent(proxyUrl);
  }
  return cachedProxyAgent;
}

/**
 * Outgoing fetch for external API providers that honours HTTPS_PROXY / HTTP_PROXY
 * while keeping loopback endpoints (Chrome CDP, Ollama, LM Studio) strictly direct.
 */
async function providerFetch(url: string, init?: RequestInit): Promise<Response> {
  const dispatcher = getProxyAgent(url);
  if (dispatcher) {
    return (await undiciFetch(url, {
      ...(init as UndiciRequestInit | undefined),
      dispatcher,
    })) as unknown as Response;
  }
  return fetch(url, init);
}

interface AttachmentInput {
  name: string;
  type: 'image' | 'video' | 'markdown';
  mimeType: string;
  content: string;
  /**
   * Local path (relative to the chosen workspace folder) for reference files
   * that live on disk. Videos are never sent as base64; the model receives the
   * path so it can reference the file from generated Remotion/ffmpeg code.
   */
  workspaceRelPath?: string;
  /** Duration of a video/audio reference in seconds, when known. */
  durationSec?: number;
  /** Size on disk in bytes, when known. */
  sizeBytes?: number;
}

interface HistoryTurn {
  role: 'user' | 'assistant';
  text: string;
}

type SceneFormat = '9:16' | '16:9' | '1:1';
type ModelKind = 'text' | 'image' | 'video';

interface LinkedAudioInput {
  id?: string;
  label?: string; // "Аудио #1", "Аудио #2"...
  customName?: string; // User-defined label such as "Приветствие в начале"
  title: string;
  fileName?: string;
  modelId?: string;
  audioUrl?: string;
  workspaceRelPath?: string;
  durationSec?: number;
  voiceLabel?: string;
  audioText?: string;
}

interface ImagePrepInput {
  bwContrast?: boolean;
  filmGrain?: boolean;
  vignette?: boolean;
  frameRadius?: boolean;
  // Legacy alias
  roundedFrame?: boolean;
}

interface SubtitlesStyleInput {
  mode?: 'karaoke' | 'classic' | 'headline' | 'none';
  position?: 'bottom' | 'center' | 'top';
  accentColor?: string;
  fontSize?: 'S' | 'M' | 'L';
  // Legacy aliases
  style?: 'karaoke' | 'classic' | 'headline' | 'none';
  size?: 'S' | 'M' | 'L';
}

interface VideoTrimInput {
  startSec?: number;
  endSec?: number | null;
  speed?: number;
  mute?: boolean;
}

interface PremiereSourceInput {
  title?: string;
  fileName?: string;
  diskPath?: string;
  workspaceRelPath?: string;
  mediaUrl?: string;
  audioUrl?: string;
  durationSec?: number;
}

interface ProbedMediaMetadata {
  fileName: string;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  hasVideo: boolean;
  hasAudio: boolean;
}

interface LinkedImageInput {
  id?: string;
  title: string;
  fileName?: string;
  workspaceRelPath?: string;
  diskPath?: string;
  previewImageUrl?: string;
  mediaUrl?: string;
  imagePrep?: ImagePrepInput;
}

interface LinkedFileInput {
  id?: string;
  title: string;
  fileName?: string;
  fileExt?: string;
  workspaceRelPath?: string;
  fileContent?: string;
}

interface LinkedVideoRefInput {
  id?: string;
  title: string;
  version?: number;
  format?: SceneFormat;
  workspaceRelPath?: string;
  mediaUrl?: string;
  videoSourceType?: 'scene' | 'media-video';
  fileName?: string;
  durationSec?: number;
}

interface SceneAudioTrackPlacement {
  id: string;
  startSec: number;
  volume?: number;
}

interface StyleVariablesInput {
  backgroundColor?: string;
  accentColor?: string;
  textColor?: string;
  fontFamily?: 'inter' | 'mono' | 'serif';
  tempo?: 'calm' | 'dynamic' | 'fast';
}

interface ScriptChunkInput {
  id?: string;
  label?: string;
  timecode?: string;
  text: string;
  targetDurationSec?: number;
}

interface AudioDuckingRuleInput {
  voiceId: string;
  musicId: string;
  level: number;
}

interface GenerateRequestBody {
  prompt: string;
  modelId: string;
  modelKind?: ModelKind;
  format: SceneFormat;
  currentCode?: string;
  currentFileContent?: string;
  runtimeError?: string;
  attachments?: AttachmentInput[];
  linkedAudio?: LinkedAudioInput[];
  linkedImages?: LinkedImageInput[];
  linkedFiles?: LinkedFileInput[];
  linkedVideoRefs?: LinkedVideoRefInput[];
  styleVariables?: StyleVariablesInput;
  subtitlesStyle?: SubtitlesStyleInput;
  videoTrim?: VideoTrimInput;
  premiereSource?: PremiereSourceInput;
  premiereMeta?: ProbedMediaMetadata;
  scriptChunks?: ScriptChunkInput[];
  outputMode?: 'video' | 'markdown' | 'txt' | 'premiere-xml';
  outputName?: string;
  useStudioArchitecture?: boolean;
  workspaceFolderPath?: string;
  workspaceRules?: Array<{ name: string; content: string }>;
  history?: HistoryTurn[];
  apiKey?: string;
  apiBaseUrl?: string;
  // Legacy field names accepted seamlessly
  routerAiKey?: string;
  routerAiEndpoint?: string;
}

interface TokenUsage {
  prompt_tokens: number;
  completion_tokens: number;
  cached_tokens: number;
}

interface GenerationTelemetry {
  promptTokens: number;
  completionTokens: number;
  tokensPerSec: number;
  elapsedSec: number;
  stage?: string;
  progressPercent?: number;
}

type GeneratedResult =
  | {
      cardType: 'video';
      videoSourceType: 'scene';
      title: string;
      summary: string;
      runtime: 'html-gsap' | 'react-motion';
      code: string;
      durationSec?: number;
      audioTracks?: SceneAudioTrackPlacement[];
    }
  | {
      cardType: 'video';
      videoSourceType: 'media-video';
      title: string;
      summary: string;
      mediaUrl: string;
    }
  | {
      cardType: 'file';
      title: string;
      summary: string;
      fileName: string;
      fileExt: string;
      fileContent?: string;
      previewImageUrl?: string;
      workspaceRelPath?: string;
      diskPath?: string;
      durationLabel?: string;
      cutsCount?: number;
    };

function resolveOpenAiBase(rawInput?: string): string {
  let raw = (rawInput || 'https://routerai.ru/api/v1').trim().replace(/\/+$/, '');
  if (!raw) raw = 'https://routerai.ru/api/v1';

  if (raw.endsWith('/chat/completions')) {
    raw = raw.slice(0, -'/chat/completions'.length);
  } else if (raw.endsWith('/responses')) {
    raw = raw.slice(0, -'/responses'.length);
  } else if (raw.endsWith('/models')) {
    raw = raw.slice(0, -'/models'.length);
  } else if (raw.endsWith('/images/generations')) {
    raw = raw.slice(0, -'/images/generations'.length);
  } else if (raw.endsWith('/audio/speech')) {
    raw = raw.slice(0, -'/audio/speech'.length);
  }

  try {
    const parsed = new URL(raw);
    if (parsed.pathname === '' || parsed.pathname === '/') {
      raw = `${raw}/v1`;
    }
  } catch {
    // Keep as-is if partial/custom URL
  }

  return raw;
}

/**
 * Validates an OpenAI-compatible LLM provider URL (RouterAI, Google Gemini,
 * Groq, OpenRouter, OpenAI, and local Ollama / LM Studio on loopback).
 * Always blocks non-HTTP schemes and cloud metadata hosts.
 */
function validateProviderHttpUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Некорректный URL эндпоинта провайдера.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Эндпоинт должен использовать http:// или https://.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === '169.254.169.254' ||
    host === 'metadata.google.internal' ||
    host === 'metadata.goog' ||
    /^169\.254\.\d{1,3}\.\d{1,3}$/.test(host)
  ) {
    throw new Error('Указанный служебный адрес эндпоинта не разрешён.');
  }
  return parsed;
}

function validateExternalHttpUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Некорректный URL эндпоинта.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Эндпоинт должен использовать http:// или https://.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]' ||
    host === '169.254.169.254' ||
    host === 'metadata.google.internal' ||
    host === 'metadata.goog' ||
    host.endsWith('.local') ||
    /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host) ||
    /^192\.168\.\d{1,3}\.\d{1,3}$/.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(host) ||
    /^169\.254\.\d{1,3}\.\d{1,3}$/.test(host)
  ) {
    throw new Error('Указанный внутренний адрес эндпоинта не разрешён.');
  }
  return parsed;
}

/**
 * Maps native ElevenLabs voice UUIDs onto OpenAI-compatible voice names.
 * Any other value (RouterAI / OpenAI-compatible voice ids such as "eve",
 * "Kore", "george") is passed through untouched so the provider can validate it.
 * Defaulting unknown ids to "onyx" would silently break non-OpenAI providers.
 */
/**
 * Picks a response format the target model actually supports.
 * RouterAI's Gemini TTS models reject `mp3` (they emit raw PCM, optionally
 * wrapped as WAV), and HeyGen voices answer in PCM only — asking for mp3 would
 * fail with a 400 before any audio is produced.
 */
function resolveTtsResponseFormat(modelId: string): 'mp3' | 'wav' | 'pcm' {
  const id = modelId.toLowerCase();
  if (/google\/.*tts/.test(id)) return 'wav';
  if (/heygen\//.test(id)) return 'pcm';
  return 'mp3';
}

/**
 * Maps the legacy ElevenLabs voice UUIDs that older builds of the studio
 * stored onto the voice names RouterAI's elevenlabs/* models actually accept.
 * Voices that are already valid names (RouterAI's eve/Kore/george/…, OpenAI's
 * alloy/nova/…) pass through untouched so the provider can validate them.
 * Defaulting unknown ids to a fixed OpenAI voice would silently break them.
 */
function resolveTtsOpenAiVoice(voiceId: string): string {
  const map: Record<string, string> = {
    JBFqnCBsd6RMkjVDRZzb: 'george',
    '21m00Tcm4TlvDq8ikWAM': 'sarah',
    pNInz6obpgDQGcFmaJgB: 'adam',
    EXAVITQu4vr4xnSDxMaL: 'bella',
    ErXwobaYiN019PkySvjV: 'brian',
    MF3mGyEYCl7XYWbV9V6O: 'jessica',
    N2lVS1w4EtoT3dr4eOWO: 'callum',
    XB0fDUnXU5powFXDhCwa: 'lily',
  };
  const trimmed = voiceId.trim();
  return map[trimmed] || trimmed;
}

function resolveServerTtsKey(): string {
  return (
    process.env.TTS_API_KEY ||
    process.env.PROXYAPI_KEY ||
    process.env.ROUTERAI_API_KEY ||
    process.env.ELEVENLABS_API_KEY ||
    ''
  ).trim();
}

/**
 * Server-side API key for chat / model listing.
 * Prefers the dedicated OpenAI-compatible key, then RouterAI, then Gemini.
 * This is what lets the studio work without typing a key in the browser.
 */
function resolveServerApiKey(): string {
  return (
    process.env.ROUTERAI_API_KEY ||
    process.env.OPENAI_API_KEY ||
    process.env.PROXYAPI_KEY ||
    process.env.GEMINI_API_KEY ||
    ''
  ).trim();
}

/** Server-side OpenAI-compatible base URL for chat / model listing. */
function resolveServerApiBaseUrl(): string {
  return (process.env.OPENAI_BASE_URL || process.env.ROUTERAI_BASE_URL || 'https://routerai.ru/api/v1')
    .trim()
    .replace(/\/+$/, '');
}

/**
 * Converts a provider price into "per 1M units" (rubles).
 *
 * RouterAI reports every per-token price as a fraction of a whole ruble for a
 * SINGLE token (e.g. 0.00021695908 → 216.96 ₽ per 1M), so multiplying by 1e6 is
 * always correct for token-billed models.
 *
 * Do NOT fall back to a magnitude heuristic such as "scale only when the value
 * is below 0.01": several real models exceed that threshold per token
 * (gpt-5.4-pro completion is 0.0234 ₽/token), and guessing would under-report
 * them by more than a million times. `unit` comes from the provider's
 * `pricing_units` field and decides the scaling unambiguously.
 */
function parseApiPrice(
  val?: string | number | null,
  unit?: string | null
): number | null {
  if (val === undefined || val === null || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return null;

  // Non-token units (per image, per 3D model, per second, per request) are
  // whole-currency amounts and must not be scaled by 1e6.
  if (unit && unit !== 'token') {
    return Math.round(n * 100) / 100;
  }

  // Token-billed: the provider quotes a single token → scale to 1M tokens.
  return Math.round(n * 1_000_000 * 100) / 100;
}

/** Currency label for the provider, used by the tariffs table. */
function resolveProviderCurrency(baseUrl: string): { code: string; label: string } {
  if (/routerai\.ru|proxyapi\.ru|\.ru(\/|$)/i.test(baseUrl)) {
    return { code: 'RUB', label: '₽' };
  }
  return { code: 'USD', label: '$' };
}

interface NormalizedModel {
  id: string;
  label: string;
  kind: ModelKind;
  pricing: {
    inputPer1M: number | null;
    cachedPer1M: number | null;
    outputPer1M: number | null;
    /** Rubles per produced item (image / 3D model), when billed per unit. */
    perUnit: number | null;
    /** Human label for the perUnit price ("изобр." / "3D"). */
    unitLabel: string | null;
  };
  /** Rubles per 1000 characters for speech models (null for chat models). */
  ttsRatePer1kChars: number | null;
}

/**
 * Classifies a model by what it *produces*, never by what it accepts.
 * RouterAI reports `architecture.modality` as "text+image+video->text", so a
 * naive substring test on "video" would label every video-*understanding*
 * chat model as a video generator. Only output modalities may decide.
 */
function classifyModelKind(m: {
  id: string;
  architecture?: { modality?: string; output_modalities?: string[] };
}): ModelKind {
  const outputs = (m.architecture?.output_modalities ?? []).map((s) => s.toLowerCase());
  const lowerId = m.id.toLowerCase();

  // Output modality is authoritative whenever the provider states it.
  if (outputs.length > 0) {
    if (outputs.includes('video')) return 'video';
    if (outputs.includes('image')) return 'image';
    // "speech"/"audio" are handled by the TTS path, not as media generators.
    return 'text';
  }

  // Fallback for providers that omit architecture entirely.
  const modality = (m.architecture?.modality ?? '').toLowerCase();
  const outputsPart = modality.includes('->') ? modality.split('->').pop() ?? '' : '';
  if (outputsPart.includes('video')) return 'video';
  if (outputsPart.includes('image')) return 'image';
  if (/veo|sora|kling|runway|luma/.test(lowerId)) return 'video';
  if (/flux|nano-banana|dall-e|imagen|midjourney|stable-diffusion/.test(lowerId)) return 'image';
  return 'text';
}

type ProviderModelEntry = {
  id: string;
  name?: string;
  architecture?: { modality?: string; output_modalities?: string[] };
  pricing?: {
    prompt?: string | number | null;
    completion?: string | number | null;
    input_cache_read?: string | number | null;
    image_output?: string | number | null;
    model_3d?: string | number | null;
    request?: string | number | null;
  };
  pricing_units?: Record<string, string> | null;
  price?: { prompt?: string | number | null; completion?: string | number | null };
};

function normalizeProviderModels(payload: {
  data?: ProviderModelEntry[];
  models?: Array<{
    name?: string;
    id?: string;
    displayName?: string;
  }>;
}): NormalizedModel[] {
  const rawList: ProviderModelEntry[] = Array.isArray(payload?.data)
    ? payload.data
    : Array.isArray(payload?.models)
      ? payload.models.map((gm) => ({
          id: String(gm?.id || gm?.name || '').replace(/^models\//, ''),
          name: gm?.displayName || gm?.id || gm?.name,
        }))
      : [];

  return rawList
    .filter((m) => Boolean(m?.id))
    .map((m) => {
      const price = m.pricing ?? m.price;
      const kind = classifyModelKind(m);
      const units = m.pricing_units ?? {};

      // Image/3D models are billed per produced item, not per token. Their
      // `image_output` / `model_3d` value is already a whole-currency amount
      // (e.g. 4.34 rubles per image), so it must not be scaled by 1e6.
      const perUnitRaw = m.pricing?.image_output ?? m.pricing?.model_3d;
      let perUnit: number | null = null;
      let unitLabel: string | null = null;
      if (perUnitRaw !== undefined && perUnitRaw !== null && perUnitRaw !== '') {
        const n = Number(perUnitRaw);
        if (Number.isFinite(n) && n >= 0) {
          perUnit = Math.round(n * 100) / 100;
          unitLabel =
            m.pricing?.model_3d !== undefined && m.pricing?.model_3d !== null ? '3D' : 'изобр.';
        }
      }

      return {
        id: m.id,
        label: m.name || m.id,
        kind,
        pricing: {
          inputPer1M: parseApiPrice(price?.prompt, units.prompt),
          cachedPer1M: parseApiPrice(
            (m.pricing as { input_cache_read?: string | number | null } | undefined)
              ?.input_cache_read,
            units.input_cache_read
          ),
          outputPer1M: parseApiPrice(price?.completion, units.completion),
          perUnit,
          unitLabel,
        },
        /** Raw per-1k-char TTS tariff for speech models, when detectable. */
        ttsRatePer1kChars: resolveModelTtsRate(m.id, price?.prompt, units.prompt),
      };
    });
}

/**
 * Detects a speech/TTS model's tariff in rubles per 1000 characters.
 * RouterAI bills TTS per character and reports it as one token, so the
 * per-token figure scaled by 1e6 is exactly rubles per 1000 characters.
 */
function resolveModelTtsRate(
  id: string,
  promptPrice?: string | number | null,
  promptUnit?: string | null
): number | null {
  const isSpeech = /speech|tts|elevenlabs\/|voice/i.test(id);
  if (!isSpeech) return null;
  if (promptUnit && promptUnit !== 'token') return null;
  if (promptPrice === undefined || promptPrice === null || promptPrice === '') return null;
  const n = Number(promptPrice);
  if (!Number.isFinite(n) || n <= 0) return null;
  const per1k = n * 1_000_000;
  if (per1k <= 0.01 || per1k > 100_000) return null;
  return Math.round(per1k * 10000) / 10000;
}

function resolveServerTtsBaseUrl(): string {
  return (process.env.TTS_API_BASE_URL || 'https://api.proxyapi.ru/elevenlabs/v1')
    .trim()
    .replace(/\/+$/, '');
}

/**
 * Real RouterAI TTS tariffs in rubles per 1000 characters.
 * These come from GET /api/v1/models: RouterAI bills speech per character and
 * reports it as a single token, so `pricing.prompt × 1e6` is exactly the
 * rubles-per-1000-character price.
 *   eleven-turbo-v2.5 / eleven-flash-v2.5 → 4.56 ₽
 *   eleven-multilingual-v2 (v3, v4)        → 9.12 ₽
 * Replaces the old placeholder of 18 ₽, which overcharged roughly 2–4×.
 */
const TTS_RATE_PER_1K_CHARS: Record<string, number> = {
  'elevenlabs/eleven-turbo-v2.5': 4.56,
  'elevenlabs/eleven-flash-v2.5': 4.56,
  'elevenlabs/eleven-turbo-v2': 4.56,
  'elevenlabs/eleven-flash-v2': 4.56,
  'elevenlabs/eleven-v4-turbo': 4.56,
  'elevenlabs/eleven-v3-conversational': 4.56,
  'elevenlabs/eleven-multilingual-v2': 9.12,
  'elevenlabs/eleven-v3': 9.12,
  'elevenlabs/eleven-v4': 9.12,
  // Legacy bare ids, kept so older saved settings still price correctly.
  eleven_turbo_v2_5: 4.56,
  eleven_flash_v2_5: 4.56,
  eleven_turbo_v2: 4.56,
  eleven_flash_v2: 4.56,
  eleven_multilingual_v2: 9.12,
};

const DEFAULT_TTS_RATE_PER_1K_CHARS = 9.12;

/** Resolves the rubles-per-1000-characters tariff for a TTS model. */
function resolveTtsRatePer1kChars(modelId: string): number {
  return TTS_RATE_PER_1K_CHARS[modelId.trim()] ?? DEFAULT_TTS_RATE_PER_1K_CHARS;
}

/**
 * Extracts the amount the provider actually charged, when it reports one.
 * RouterAI may return `cost` / `usage.cost` in the body or a cost header;
 * a real figure always beats our local tariff estimate.
 */
function extractReportedCostRub(
  headers: Headers,
  body: unknown
): number | null {
  // 1. Response headers (several spellings are in use across gateways).
  const headerNames = [
    'x-cost',
    'x-cost-rub',
    'x-price',
    'x-generation-cost',
    'x-routerai-cost',
    'x-total-cost',
  ];
  for (const name of headerNames) {
    const raw = headers.get(name);
    if (raw === null) continue;
    const n = Number(String(raw).replace(',', '.').replace(/[^\d.-]/g, ''));
    if (Number.isFinite(n) && n >= 0) return n;
  }

  // 2. JSON body: cost / usage.cost (nested or flat).
  if (body && typeof body === 'object') {
    const obj = body as Record<string, unknown>;
    const candidates: unknown[] = [obj.cost, obj.total_cost, obj.price];
    const usage = obj.usage;
    if (usage && typeof usage === 'object') {
      const u = usage as Record<string, unknown>;
      candidates.push(u.cost, u.total_cost, u.price);
    }
    for (const cand of candidates) {
      if (cand === undefined || cand === null || cand === '') continue;
      const n = Number(cand);
      if (Number.isFinite(n) && n >= 0) return n;
    }
  }
  return null;
}

const MEDIA_MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
};

function resolvePublicOrigin(req?: express.Request): string {
  if (req) {
    const host = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
    const protoRaw = (req.get('x-forwarded-proto') || req.protocol || 'http').split(',')[0].trim();
    const proto = protoRaw === 'https' ? 'https' : 'http';
    if (host) {
      return `${proto}://${host}`;
    }
  }
  return `http://localhost:${activeListenPort}`;
}

function readWorkspaceFolderFromSavedState(): string {
  try {
    if (!fs.existsSync(STATE_FILE)) return '';
    const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8')) as {
      workspaceFolderPath?: unknown;
    } | null;
    return typeof parsed?.workspaceFolderPath === 'string'
      ? parsed.workspaceFolderPath.trim()
      : '';
  } catch {
    return '';
  }
}

function stripTimestampSuffixFromStem(stem: string): string {
  return stem.replace(/(?:[_-]\d{10,}(?:_\d+)?|_\d{1,3})$/, '');
}

/**
 * Fallback media lookup when a project backup references a moved/renamed file
 * or a timestamped copy on another machine. Searches known studio media roots
 * (max depth 2) by exact basename or cleaned stem + extension.
 */
function findMediaByBasenameFallback(
  rawNameOrPath: string,
  extraWsRoot?: string
): string | null {
  try {
    const cleanedInput = rawNameOrPath.trim().split('?')[0];
    if (!cleanedInput) return null;
    const base = path.basename(cleanedInput);
    if (!base) return null;
    const ext = path.extname(base).toLowerCase();
    const stem = ext ? base.slice(0, base.length - ext.length) : base;
    const cleanStem = stripTimestampSuffixFromStem(stem).toLowerCase();
    const lowerBase = base.toLowerCase();

    const wsCandidate = (extraWsRoot || readWorkspaceFolderFromSavedState() || '').trim();
    const wsRoot =
      wsCandidate && fs.existsSync(path.resolve(wsCandidate)) && fs.statSync(path.resolve(wsCandidate)).isDirectory()
        ? path.resolve(wsCandidate)
        : '';

    const roots = [MEDIA_DIR, VIDEOS_DIR, IMAGES_DIR, FILES_DIR, AUDIO_DIR, RENDERS_DIR, DATA_DIR];
    if (wsRoot) {
      roots.unshift(wsRoot, path.join(wsRoot, 'output'), path.join(wsRoot, 'media'), path.join(wsRoot, 'images'));
    }

    let exactMatch: string | null = null;
    const bestFuzzyHolder: { match: { fullPath: string; mtimeMs: number } | null } = { match: null };
    const visitedDirs = new Set<string>();

    const scanDir = (dir: string, depth: number) => {
      if (exactMatch || depth > 2) return;
      const resolvedDir = path.resolve(dir);
      if (visitedDirs.has(resolvedDir)) return;
      visitedDirs.add(resolvedDir);
      if (!fs.existsSync(resolvedDir)) return;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(resolvedDir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (exactMatch) break;
        const full = path.join(resolvedDir, entry.name);
        if (entry.isDirectory()) {
          if (depth < 2 && entry.name !== 'node_modules' && !entry.name.startsWith('.')) {
            scanDir(full, depth + 1);
          }
          continue;
        }
        if (!entry.isFile()) continue;
        const entryLower = entry.name.toLowerCase();
        if (entryLower === lowerBase) {
          exactMatch = full;
          return;
        }
        if (ext && cleanStem.length >= 2) {
          const entryExt = path.extname(entry.name).toLowerCase();
          if (entryExt === ext) {
            const entryStem = entry.name.slice(0, entry.name.length - entryExt.length);
            const entryClean = stripTimestampSuffixFromStem(entryStem).toLowerCase();
            if (entryClean === cleanStem) {
              try {
                const st = fs.statSync(full);
                if (!bestFuzzyHolder.match || st.mtimeMs > bestFuzzyHolder.match.mtimeMs) {
                  bestFuzzyHolder.match = { fullPath: full, mtimeMs: st.mtimeMs };
                }
              } catch {
                // ignore
              }
            }
          }
        }
      }
    };

    for (const root of roots) {
      if (exactMatch) break;
      scanDir(root, 0);
    }

    return exactMatch || bestFuzzyHolder.match?.fullPath || null;
  } catch {
    return null;
  }
}

function resolveLinkedImagesForPrompt(
  body: GenerateRequestBody,
  origin: string
): LinkedImageInput[] {
  if (!Array.isArray(body.linkedImages) || body.linkedImages.length === 0) {
    return [];
  }

  const wsCandidate = (body.workspaceFolderPath || readWorkspaceFolderFromSavedState() || '').trim();
  const wsRoot =
    wsCandidate && fs.existsSync(path.resolve(wsCandidate)) && fs.statSync(path.resolve(wsCandidate)).isDirectory()
      ? path.resolve(wsCandidate)
      : '';

  if (!fs.existsSync(MEDIA_DIR)) {
    fs.mkdirSync(MEDIA_DIR, { recursive: true });
  }

  return body.linkedImages.map((img, index) => {
    let resolvedDiskPath = '';

    // 1. Direct diskPath passed from canvas card
    if (img.diskPath && img.diskPath.trim()) {
      const candidate = path.resolve(img.diskPath.trim());
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        resolvedDiskPath = candidate;
      }
    }

    // 2. Relative path inside active workspace folder
    if (!resolvedDiskPath && img.workspaceRelPath && img.workspaceRelPath.trim()) {
      const relClean = img.workspaceRelPath.trim().replace(/^[/\\]+/, '');
      if (wsRoot) {
        const candidate = path.resolve(wsRoot, relClean);
        if (
          candidate.startsWith(wsRoot + path.sep) &&
          fs.existsSync(candidate) &&
          fs.statSync(candidate).isFile()
        ) {
          resolvedDiskPath = candidate;
        }
      }
      if (!resolvedDiskPath) {
        const candidate = path.resolve(DATA_DIR, relClean);
        if (
          candidate.startsWith(DATA_DIR + path.sep) &&
          fs.existsSync(candidate) &&
          fs.statSync(candidate).isFile()
        ) {
          resolvedDiskPath = candidate;
        }
      }
    }

    // 3. Existing /api/media?path=... URL
    if (!resolvedDiskPath && img.previewImageUrl && /\/api\/media\?path=/i.test(img.previewImageUrl)) {
      try {
        const parsed = new URL(img.previewImageUrl, origin);
        const qp = parsed.searchParams.get('path');
        if (qp) {
          const candidate = path.resolve(qp);
          if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
            resolvedDiskPath = candidate;
          }
        }
      } catch {
        // ignore
      }
    }

    // 3b. Auto-recovery fallback by filename / cleaned stem across media directories
    if (!resolvedDiskPath) {
      const hint = img.diskPath || img.workspaceRelPath || img.fileName || img.previewImageUrl || '';
      const recovered = hint ? findMediaByBasenameFallback(hint, wsRoot) : null;
      if (recovered && fs.existsSync(recovered) && fs.statSync(recovered).isFile()) {
        resolvedDiskPath = recovered;
      }
    }

    // 4. Materialize base64 data:image/... into MEDIA_DIR so the scene has a crisp local HTTP URL
    if (!resolvedDiskPath && img.previewImageUrl) {
      const b64Match = /^data:image\/([a-z0-9.+-]+);base64,(.+)$/is.exec(img.previewImageUrl.trim());
      if (b64Match) {
        const subtype = b64Match[1].toLowerCase();
        const ext =
          subtype === 'jpeg'
            ? '.jpg'
            : subtype === 'svg+xml'
              ? '.svg'
              : subtype === 'png' || subtype === 'webp' || subtype === 'gif' || subtype === 'avif' || subtype === 'bmp'
                ? `.${subtype}`
                : '.png';
        const buf = Buffer.from(b64Match[2], 'base64');
        if (buf.length > 0 && buf.length <= 25 * 1024 * 1024) {
          const rawName = (img.fileName || img.title || `pin_${index + 1}`)
            .replace(/\.[^.]+$/, '')
            .replace(/[^a-z0-9_-]+/gi, '_')
            .replace(/^_+|_+$/g, '')
            .slice(0, 32) || `pin_${index + 1}`;
          const fileName = `${rawName}_${Date.now()}_${index + 1}${ext}`;
          const target = path.resolve(MEDIA_DIR, fileName);
          if (target.startsWith(MEDIA_DIR + path.sep)) {
            fs.writeFileSync(target, buf);
            resolvedDiskPath = target;
          }
        }
      }
    }

    if (resolvedDiskPath) {
      registeredMediaPaths.add(resolvedDiskPath);
      const mediaUrl = `${origin}/api/media?path=${encodeURIComponent(resolvedDiskPath)}`;
      return {
        ...img,
        diskPath: resolvedDiskPath,
        mediaUrl,
      };
    }

    return {
      ...img,
      mediaUrl:
        img.previewImageUrl && /^https?:\/\//i.test(img.previewImageUrl)
          ? img.previewImageUrl
          : undefined,
    };
  });
}

function clampDurationSecServer(val: number): number | null {
  if (!Number.isFinite(val) || val < 1 || val > 120) return null;
  return Math.round(val * 100) / 100;
}

function extractDurationSecFromPromptServer(prompt?: string): number | null {
  if (!prompt || typeof prompt !== 'string') return null;
  const sanitized = prompt
    .replace(/\b(?:9:16|16:9|1:1|4:5|4:3|21:9)\b/gi, ' ')
    .replace(/\b\d{3,4}\s*[x×х]\s*\d{3,4}\b/gi, ' ');

  const secPatterns: RegExp[] = [
    /(\d+(?:[.,]\d+)?)\s*[-–]?\s*(?:секунд(?:ный|ная|ное|ных|ную|ы|ам|ами)?|сек\.?|seconds?|secs?)(?![а-яёa-z0-9])/i,
    /(?:длительностью|длиной|хронометраж(?:ем)?|таймингом?|продолжительностью|duration(?:\s+of)?)\s*(?:в\s+|на\s+|около\s+|:|=)?\s*(\d+(?:[.,]\d+)?)\s*(?:с|сек\.?|s|sec)?\b/i,
    /\bна\s+(\d+(?:[.,]\d+)?)\s*(?:с|сек\.?|секунд[уы]?)\b/i,
    /(?:^|[\s(])(\d+(?:[.,]\d+)?)\s*(?:с|s)(?=[\s.,;!?)]|$)/i,
  ];

  for (const re of secPatterns) {
    const m = re.exec(sanitized);
    if (!m) continue;
    const valid = clampDurationSecServer(Number(String(m[1]).replace(',', '.')));
    if (valid !== null) return valid;
  }

  const tcMatch = /(?:^|[\s(])(\d{1,2}):([0-5]\d)(?=[\s.,;!?)]|$)/.exec(sanitized);
  if (tcMatch) {
    const total = Number(tcMatch[1]) * 60 + Number(tcMatch[2]);
    const valid = clampDurationSecServer(total);
    if (valid !== null) return valid;
  }

  return null;
}

function extractDurationFromHtmlCode(html: string): number | null {
  if (!html) return null;
  const patterns: RegExp[] = [
    /__sceneDuration\s*[:=]\s*([0-9]+(?:\.[0-9]+)?)/i,
    /\b(?:DUR|SCENE_DURATION|TOTAL_DURATION|VIDEO_DURATION|CLIP_DURATION)\s*=\s*([0-9]+(?:\.[0-9]+)?)\b/,
    /--scene-duration\s*:\s*([0-9]+(?:\.[0-9]+)?)\s*s?/i,
    /data-duration\s*=\s*["']([0-9]+(?:\.[0-9]+)?)/i,
  ];
  let best: number | null = null;
  for (const re of patterns) {
    const m = re.exec(html);
    if (!m) continue;
    const valid = clampDurationSecServer(Number(m[1]));
    if (valid !== null && (best === null || valid > best)) {
      best = valid;
    }
  }
  return best;
}

function extractTargetDurationFromScriptChunks(
  scriptChunks?: ScriptChunkInput[]
): number | null {
  if (!Array.isArray(scriptChunks) || scriptChunks.length === 0) return null;
  let best: number | null = null;
  for (const ch of scriptChunks) {
    const valid = clampDurationSecServer(Number(ch?.targetDurationSec));
    if (valid !== null && (best === null || valid > best)) {
      best = valid;
    }
  }
  return best;
}

function resolveSceneDurationSec(
  explicitFromModel: unknown,
  htmlCode: string,
  prompt?: string,
  linkedAudio?: LinkedAudioInput[],
  scriptChunks?: ScriptChunkInput[],
  isNewScene?: boolean
): number {
  const fromPrompt = extractDurationSecFromPromptServer(prompt);
  const fromSplitter = extractTargetDurationFromScriptChunks(scriptChunks);
  const hasLinkedAudio = Array.isArray(linkedAudio) && linkedAudio.length > 0;

  if (isNewScene && fromPrompt === null && fromSplitter !== null && !hasLinkedAudio) {
    return fromSplitter;
  }

  const modelNum = Number(explicitFromModel);
  const validModel = clampDurationSecServer(modelNum);
  if (validModel !== null) return validModel;

  const fromHtml = extractDurationFromHtmlCode(htmlCode);
  if (fromHtml !== null) return fromHtml;

  if (fromPrompt !== null) return fromPrompt;

  if (fromSplitter !== null) return fromSplitter;

  if (hasLinkedAudio) {
    const maxAudio = linkedAudio!.reduce((acc, a) => {
      const d = Number(a.durationSec);
      return Number.isFinite(d) && d > acc ? d : acc;
    }, 0);
    const validAudio = clampDurationSecServer(Math.ceil(maxAudio * 10) / 10);
    if (validAudio !== null) return validAudio;
  }

  return 15;
}

function ensureSceneDurationEmbedded(htmlCode: string, durationSec: number): string {
  if (!htmlCode || !Number.isFinite(durationSec) || durationSec <= 0) return htmlCode;
  if (/__sceneDuration\s*[:=]/.test(htmlCode)) return htmlCode;
  const tag = `<script>window.__sceneDuration=${durationSec};</script>`;
  if (/<head[^>]*>/i.test(htmlCode)) {
    return htmlCode.replace(/<head([^>]*)>/i, (_m, attrs: string) => `<head${attrs}>${tag}`);
  }
  if (/<html[^>]*>/i.test(htmlCode)) {
    return htmlCode.replace(/<html([^>]*)>/i, (_m, attrs: string) => `<html${attrs}><head>${tag}</head>`);
  }
  return `${tag}\n${htmlCode}`;
}

function normalizeExtractedHtmlCode(rawCode: string): string {
  let code = (rawCode || '').trim();
  if (!code) return '';

  const fenceMatch = /^```(?:html|htm)?\s*\r?\n([\s\S]*?)```\s*$/i.exec(code);
  if (fenceMatch) {
    code = fenceMatch[1].trim();
  }

  // Unescape double-escaped JSON strings (when model escaped \n and \" twice or we sliced raw JSON)
  if ((/\\n/.test(code) || /\\"/.test(code)) && !code.includes('\n')) {
    code = code
      .replace(/\\r\\n/g, '\n')
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, '\n')
      .replace(/\\t/g, '\t')
      .replace(/\\"/g, '"')
      .replace(/\\\//g, '/')
      .replace(/\\\\/g, '\\');
  } else if (/\\"/.test(code) && !/"/.test(code.replace(/\\"/g, ''))) {
    code = code.replace(/\\"/g, '"').replace(/\\\//g, '/');
  }

  if (/^&lt;(?:!doctype|html)/i.test(code)) {
    code = code
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&');
  }

  // If truncated before closing tags, safely close the HTML shell so Chromium renders cleanly
  if (/<!doctype|<html/i.test(code) && !/<\/html>/i.test(code)) {
    const openScripts = (code.match(/<script\b/gi) || []).length;
    const closeScripts = (code.match(/<\/script>/gi) || []).length;
    if (openScripts > closeScripts) {
      code += '\n</script>';
    }
    if (/<body\b/i.test(code) && !/<\/body>/i.test(code)) {
      code += '\n</body>';
    }
    code += '\n</html>';
  }

  return code.trim();
}

function repairLooseJson(input: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inString) {
      if (escaped) {
        escaped = false;
        out += ch;
      } else if (ch === '\\') {
        escaped = true;
        out += ch;
      } else if (ch === '"') {
        inString = false;
        out += ch;
      } else if (ch === '\n') {
        out += '\\n';
      } else if (ch === '\r') {
        out += '\\r';
      } else if (ch === '\t') {
        out += '\\t';
      } else {
        out += ch;
      }
    } else {
      if (ch === '"') {
        inString = true;
      }
      out += ch;
    }
  }
  // Remove trailing commas before } or ]
  return out.replace(/,\s*([}\]])/g, '$1');
}

function buildSystemInstruction(format: SceneFormat, body?: GenerateRequestBody): string {
  const formatDesc =
    format === '9:16'
      ? '1080x1920px vertical Instagram Reels canvas (9:16 portrait).'
      : format === '1:1'
        ? '1080x1080px square canvas (1:1).'
        : '1440x810px widescreen desktop canvas (16:9 landscape).';

  const sanitizeHex = (v: string | undefined, fb: string) =>
    typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.trim()) ? v.trim().toUpperCase() : fb;

  const mandatoryBlocks: string[] = [];

  if (body?.styleVariables) {
    const sv = body.styleVariables;
    const bg = sanitizeHex(sv.backgroundColor, '#EAEAE6');
    const accent = sanitizeHex(sv.accentColor, '#1D39C4');
    const text = sanitizeHex(sv.textColor, '#0B0B0D');
    const fontLabel =
      sv.fontFamily === 'mono'
        ? 'JetBrains Mono (monospace)'
        : sv.fontFamily === 'serif'
          ? 'Editorial Serif (Georgia, Playfair Display, serif)'
          : 'Inter / Grotesk (Inter, system-ui, sans-serif)';
    const tempoLabel =
      sv.tempo === 'calm'
        ? 'Calm (smooth eases, 0.7s-1.1s transitions)'
        : sv.tempo === 'fast'
          ? 'Fast Kinetic (snappy cuts, 0.18s-0.35s reveals)'
          : 'Dynamic (balanced editorial pacing, 0.35s-0.6s eases)';
    mandatoryBlocks.push(
      `MANDATORY STYLE VARIABLES (apply EVEN IF not mentioned in the user prompt):\n` +
        `- Background: ${bg} | Accent: ${accent} | Primary Text: ${text}\n` +
        `- Font Family: ${fontLabel}\n` +
        `- Animation Tempo: ${tempoLabel}\n` +
        `You MUST use these exact HEX colors, font family, and pacing throughout the HTML scene.`
    );
  }

  if (body?.subtitlesStyle) {
    const sub = body.subtitlesStyle;
    const mode = sub.mode || sub.style || 'karaoke';
    const pos = sub.position || 'bottom';
    const accent = sanitizeHex(sub.accentColor, '#3B82F6');
    const size = sub.fontSize || sub.size || 'M';
    if (mode === 'none') {
      mandatoryBlocks.push(
        `MANDATORY SUBTITLES RULE (Subtitles Style = No Subtitles): Do NOT generate any subtitles or running captions inside the HTML scene.`
      );
    } else {
      const modeLabel =
        mode === 'karaoke'
          ? 'Active Word Karaoke (highlight the currently spoken word with the accent color in sync with timeline/voiceover)'
          : mode === 'headline'
            ? 'Big Title (large bold editorial headline phrases)'
            : 'Phrases (classic crisp short-phrase captions)';
      const posLabel =
        pos === 'top'
          ? 'Top (10%-14% safe padding from top edge)'
          : pos === 'center'
            ? 'Center (vertically centered focal captions)'
            : 'Bottom (14%-18% safe padding from bottom edge above TikTok/Reels UI)';
      const sizeLabel =
        size === 'S'
          ? 'Small (S — compact crisp caption scale)'
          : size === 'L'
            ? 'Large (L — bold high-impact caption scale)'
            : 'Medium (M — balanced readable caption scale)';
      mandatoryBlocks.push(
        `MANDATORY SUBTITLES REQUIREMENT (apply EVEN IF the user did NOT mention subtitles in their prompt):\n` +
          `Because a Subtitles Style node is connected, you MUST generate on-screen subtitles inside the HTML scene matching:\n` +
          `- Style Mode: ${modeLabel}\n` +
          `- Position: ${posLabel}\n` +
          `- Accent HEX Color: ${accent}\n` +
          `- Font Size: ${sizeLabel}\n` +
          `Use the connected Script Splitter chunk or voiceover transcript if provided; otherwise synthesize concise Russian captions matching the scene topic and timeline.`
      );
    }
  }

  const sourceVideoRefs = (body?.linkedVideoRefs ?? []).filter(
    (v) =>
      Boolean(v.mediaUrl) ||
      v.videoSourceType === 'media-video' ||
      Boolean(v.workspaceRelPath && /^(?:media|videos)\//i.test(v.workspaceRelPath))
  );
  if (sourceVideoRefs.length > 0) {
    const primaryVideo = sourceVideoRefs[0];
    const resolvedVideoUrl =
      primaryVideo.mediaUrl ||
      (primaryVideo.workspaceRelPath
        ? `/${primaryVideo.workspaceRelPath.replace(/^\/+/, '')}`
        : '');
    const tr = body?.videoTrim;
    const trimStart =
      tr && Number.isFinite(Number(tr.startSec)) ? Math.max(0, Number(tr.startSec)) : 0;
    const trimEnd =
      tr && tr.endSec !== null && tr.endSec !== undefined && Number.isFinite(Number(tr.endSec)) && Number(tr.endSec) > trimStart
        ? Number(tr.endSec)
        : (typeof primaryVideo.durationSec === 'number' && primaryVideo.durationSec > trimStart ? primaryVideo.durationSec : null);
    const trimSpeed =
      tr && Number.isFinite(Number(tr.speed)) ? Math.max(0.5, Math.min(2, Number(tr.speed))) : 1;
    const segDur =
      trimEnd !== null ? Number(((trimEnd - trimStart) / trimSpeed).toFixed(2)) : null;

    if (resolvedVideoUrl) {
      mandatoryBlocks.push(
        `MANDATORY SOURCE VIDEO LAYER (TALKING HEAD / BASE FOOTAGE):\n` +
          `- Source Video URL: ${resolvedVideoUrl} (${primaryVideo.fileName || primaryVideo.title})\n` +
          `- Trim Range: startTime = ${trimStart}s${trimEnd !== null ? `, endTime = ${trimEnd}s` : ''}, playback speed = ${trimSpeed}x${segDur !== null ? ` (target scene durationSec = ${segDur})` : ''}\n` +
          `YOU MUST:\n` +
          `1. Embed <video id="bgVideo" src="${resolvedVideoUrl}" autoplay muted playsinline preload="auto" data-start-sec="${trimStart}" data-speed="${trimSpeed}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;transform-origin:center center;"> as the full-screen background base layer (z-index: 1).\n` +
          `2. Seek bgVideo to ${trimStart}s on metadata load (bgVideo.currentTime = ${trimStart}; bgVideo.playbackRate = ${trimSpeed};) AND implement window.__setTime = function(t) { ... } so GSAP timeline seeks to t AND bgVideo.currentTime = ${trimStart} + Math.max(0, t * ${trimSpeed})${trimEnd !== null ? ` (clamped to ${trimEnd})` : ''}.\n` +
          `3. Keep the talking-head speaker clearly visible: apply only subtle camera motion (e.g. gentle scale 1.0 -> 1.05), place live subtitles, titles, charts, or B-roll cards cleanly in lower-third / upper-third / corner side-panels (or brief full cutaways that smoothly return to the speaker) without blocking the speaker's face.\n` +
          `4. If B-roll images are provided in [КАРТИНКИ], animate them as floating glass cards / inset frames or clean brief B-roll reveals layered above the video.`
      );
    }
  }

  const mandatorySection =
    mandatoryBlocks.length > 0 ? `\n\n${mandatoryBlocks.join('\n\n')}` : '';

  return `You are an elite creative production AI inside CRODS STUDIO.
Decide whether the user's request produces:
A) A motion / web video scene ("cardType": "scene") — standalone HTML/CSS/GSAP/React document.
B) A project / timeline / cut / subtitle / config file ("cardType": "file") — such as Premiere Pro FCP7 XML (.xml), JSON (.json), Subtitles (.srt), or Markdown (.md). Choose "file" whenever the user asks for Premiere Pro XML, rough cut, timeline XML, SRT subtitles, JSON, or text document.

Target Canvas Format (when cardType === "scene"): ${formatDesc}${mandatorySection}

RETURN STRICTLY VALID JSON with one of these two shapes:
Shape A (Motion Scene):
{
  "cardType": "scene",
  "title": "Short Russian title (2-5 words)",
  "summary": "Concise Russian summary (1-2 sentences)",
  "runtime": "html-gsap" | "react-motion",
  "durationSec": 15,
  "code": "Complete standalone <!DOCTYPE html>...</html> document",
  "audioTracks": [
    { "id": "exact audio node id from context", "startSec": 0, "volume": 1.0 }
  ]
}
- Set "durationSec" accurately: match the exact duration requested by the user (e.g. if the user asks for 12 секунд / 12-секундный ролик -> "durationSec": 12), OR match the connected Script Splitter target duration, OR match the connected voiceover duration, OR 15 if unspecified. Inside the HTML <script>, ALWAYS declare window.__sceneDuration = <durationSec>; so the player and MP4 renderer stay 100% in sync.
- CRITICAL VISUAL RULE: At t=0s, the canvas MUST ALREADY show visible background, layout, or focal elements (NEVER render a solid black #000000 screen or hide the entire root container at opacity: 0 waiting for JS/CDN). Prefer gsap.fromTo(...) or visible initial CSS states, and include a fallback so content stays visible if CDN scripts lag.
- For GSAP scenes, include https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/gsap.min.js and set html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; }.
- Never invent or guess external stock image URLs (unsplash.com, picsum.photos).
- Automatically consider all connected assets listed in [ПОДКЛЮЧЁННЫЕ ПИНЫ] when generating or editing a scene.
- When [КАРТИНКИ (ФИОЛЕТОВЫЕ ПИНЫ)] provides local image URLs (like http://localhost:.../api/media?path=...), use those EXACT URLs verbatim in <img src="..."> tags and animate them cleanly! Never replace them with bare filenames.
- When audio tracks (voiceover, background music, or custom SFX) are listed in [ПОДКЛЮЧЁННЫЕ ПИНЫ] (e.g. "Аудио #1", "Музыка", "SFX"), return optional "audioTracks": [{ "id": "...", "startSec": <number>=0, "volume": <0..1.5> }] using the exact node id provided so the local ffmpeg renderer mixes them cleanly at the exact requested timestamps via adelay + amix (e.g. voiceover volume ~0.8, background music / SFX volume ~0.35 placed at visual beat timestamps).
- If the user links an audio voiceover track, synchronize scene animations and durationSec with the voiceover timing.

Shape B (Project / Cut File):
{
  "cardType": "file",
  "title": "Short Russian title (2-5 words)",
  "summary": "Concise Russian summary",
  "fileName": "project_cut.xml",
  "fileExt": "xml" | "json" | "srt" | "md",
  "fileContent": "Full valid file content",
  "durationLabel": "00:42",
  "cutsCount": 12
}`;
}

function sanitizeAssetStem(raw: string | undefined, fallback: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/\.[a-zA-Z0-9]{1,8}$/, '')
    .replace(/[^a-zA-Z0-9а-яА-ЯёЁ_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  // Keep filesystem filenames strictly ASCII-safe for static URLs and cross-OS paths
  const ascii = cleaned
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return ascii || fallback;
}

function saveFileConfined(
  dir: string,
  stem: string,
  ext: 'png' | 'jpg' | 'jpeg' | 'webp' | 'svg' | 'md' | 'txt' | 'xml',
  data: Buffer | string
): { fileName: string; fullPath: string } {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const safeStem = sanitizeAssetStem(stem, 'asset');
  const fileName = `${safeStem}_${Date.now()}.${ext}`;
  const resolvedDir = path.resolve(dir);
  const fullPath = path.resolve(resolvedDir, fileName);
  if (!fullPath.startsWith(resolvedDir + path.sep)) {
    throw new Error('Недопустимый путь сохранения файла.');
  }
  if (typeof data === 'string') {
    fs.writeFileSync(fullPath, data, 'utf-8');
  } else {
    fs.writeFileSync(fullPath, data);
  }
  return { fileName, fullPath };
}

function sanitizeGeneratedSvg(raw: string): string {
  let svg = (raw || '').trim();
  const match = /<svg[\s\S]*?<\/svg>/i.exec(svg);
  if (match) svg = match[0];
  if (!/<svg[\s\S]*>/i.test(svg)) return '';
  // Strip executable or external-loading constructs from LLM-generated SVG markup
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:xlink:)?href\s*=\s*["']\s*(?!#)[^"']*["']/gi, '')
    .replace(/javascript\s*:/gi, '');
  if (!/xmlns\s*=/i.test(svg)) {
    svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  return svg;
}

function buildMarkdownSystemInstruction(): string {
  return `You are a senior creative director, scriptwriter, and technical editor for CRODS STUDIO.
Write clean, well-structured Markdown (.md) content directly matching the user's request (brandbook, script, studio rulebook, storyboard outline, notes, or documentation).
Strict rules:
- Output PURE Markdown text ONLY.
- Do NOT wrap the document in JSON.
- Do NOT wrap the document in HTML tags.
- Do NOT wrap the whole answer in triple-backtick code fences unless showing a small snippet inside the doc.
- Respect all connected context files, style variables, audio scripts, and workspace rules provided in the user prompt.
- Write in the same language as the user's prompt.`;
}

function buildMarkdownResultFromText(
  rawText: string,
  prompt: string,
  outputName?: string
): GeneratedResult {
  const { content: withoutThink } = stripThinkTags(rawText);
  let md = withoutThink.trim();
  const outerFence = /^```(?:md|markdown)?\s*\r?\n([\s\S]*?)\r?\n```\s*$/i.exec(md);
  if (outerFence) {
    md = outerFence[1].trim();
  }
  const headingMatch = /^#\s+(.+)$/m.exec(md);
  const title =
    (outputName || '').trim().replace(/\.md$/i, '') ||
    headingMatch?.[1]?.trim().slice(0, 48) ||
    prompt.trim().slice(0, 40) ||
    'Document';
  const saved = saveFileConfined(FILES_DIR, outputName || title, 'md', md);
  return {
    cardType: 'file',
    title,
    summary: `Markdown-файл сохранён: data/files/${saved.fileName}`,
    fileName: saved.fileName,
    fileExt: 'md',
    fileContent: md,
    workspaceRelPath: `files/${saved.fileName}`,
    diskPath: saved.fullPath,
    durationLabel: '',
    cutsCount: 0,
  };
}

function buildTxtSystemInstruction(useStudioArchitecture?: boolean): string {
  const studioRule = useStudioArchitecture
    ? `
IMPORTANT — CRODS STUDIO Node Pipeline Architecture:
When writing prompts, scripts, or scene breakdowns, structure them specifically for CRODS STUDIO's node-based workflow:
- Keep every scene visually distinct, self-contained, and 4–10 seconds long (ideal for Script Splitter & Scene nodes).
- Clearly label each block with scene number and short descriptive title (e.g. "Сцена 1 — Хук (00:00–00:06)" / "Scene 1 — Hook (00:00–00:06)").
- Separate narration / voiceover lines from visual direction so the text splits cleanly into Script Splitter chunks.
- Specify pacing, key typography/accents, and transition cues compatible with Style Variables, Subtitles Style, and Sequence rendering.
- Assume audio assets and images can be wired separately via pins; avoid asking the user to manually assemble timelines in external editors.`
    : '';
  return `You are a senior creative director, scriptwriter, and prompt engineer for CRODS STUDIO.
Write clean, ready-to-use plain text (.txt) prompts, scripts, or scene briefs directly matching the user's request.
Strict rules:
- Output PURE plain text (.txt) ONLY.
- Do NOT wrap the document in JSON.
- Do NOT wrap the document in HTML tags.
- Do NOT wrap the whole answer in triple-backtick code fences.
- Avoid heavy Markdown syntax (prefer clean spacing, plain numbering, and crisp line breaks).
- Respect all connected context files, style variables, audio scripts, and workspace rules provided in the user prompt.
- Write in the same language as the user's prompt.${studioRule}`;
}

function buildTxtResultFromText(
  rawText: string,
  prompt: string,
  outputName?: string
): GeneratedResult {
  const { content: withoutThink } = stripThinkTags(rawText);
  let txt = withoutThink.trim();
  const outerFence = /^```(?:txt|text|plain|md|markdown)?\s*\r?\n([\s\S]*?)\r?\n```\s*$/i.exec(txt);
  if (outerFence) {
    txt = outerFence[1].trim();
  }
  const firstLine = txt
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find(Boolean);
  const title =
    (outputName || '').trim().replace(/\.(txt|md)$/i, '') ||
    firstLine?.replace(/^#+\s*/, '').slice(0, 48) ||
    prompt.trim().slice(0, 40) ||
    'Prompt';
  const saved = saveFileConfined(FILES_DIR, outputName || title, 'txt', txt);
  return {
    cardType: 'file',
    title,
    summary: `Текстовый файл сохранён: data/files/${saved.fileName}`,
    fileName: saved.fileName,
    fileExt: 'txt',
    fileContent: txt,
    workspaceRelPath: `files/${saved.fileName}`,
    diskPath: saved.fullPath,
    durationLabel: '',
    cutsCount: 0,
  };
}

function escapeXml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildPremiereXmlSystemInstruction(): string {
  return `You are a professional post-production assistant generating valid Final Cut Pro 7 XML (<xmeml version="4">) rough cuts for Adobe Premiere Pro.
Strict rules:
- Output PURE XML ONLY starting with <?xml version="1.0" encoding="UTF-8"?> and <xmeml version="4">.
- Do NOT wrap the XML in JSON or HTML.
- Do NOT wrap the XML in markdown code fences.
- Use the EXACT fps, width, height, duration, and fileName supplied in [МЕТАДАННЫЕ ИСХОДНИКА].
- Compute <start>, <end>, <in>, <out> in integer frames using exact timebase = Math.round(fps).
- Escape XML special characters inside <name> and <pathurl> properly.
- Keep video and audio tracks properly aligned with matching clipitem timings.`;
}

function buildPremiereFcp7Xml(opts: {
  sequenceName: string;
  fileName: string;
  filePathUrl?: string;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  hasVideo: boolean;
  hasAudio: boolean;
  segments: Array<{ startSec: number; endSec: number }>;
}): string {
  const safeFps = Number.isFinite(opts.fps) && opts.fps > 0 ? opts.fps : 30;
  const timebase = Math.max(1, Math.round(safeFps));
  const ntsc = Math.abs(safeFps - timebase) > 0.01 ? 'TRUE' : 'FALSE';
  const width = Math.max(16, Math.round(opts.width || 1920));
  const height = Math.max(16, Math.round(opts.height || 1080));
  const sourceFrames = Math.max(1, Math.round(Math.max(0.1, opts.durationSec) * safeFps));

  const validSegments = opts.segments
    .map((s) => ({
      inF: Math.max(0, Math.min(sourceFrames - 1, Math.round(s.startSec * safeFps))),
      outF: Math.max(1, Math.min(sourceFrames, Math.round(s.endSec * safeFps))),
    }))
    .filter((s) => s.outF > s.inF);

  const clips =
    validSegments.length > 0 ? validSegments : [{ inF: 0, outF: sourceFrames }];

  const totalOutFrames = clips.reduce((sum, s) => sum + (s.outF - s.inF), 0);
  const seqName = escapeXml(opts.sequenceName || 'Rough Cut');
  const fileName = escapeXml(opts.fileName || 'source.mp4');
  const pathUrl = escapeXml(opts.filePathUrl || `file://localhost/${opts.fileName || 'source.mp4'}`);

  let cursor = 0;
  const videoClipItems: string[] = [];
  const audioClipItems: string[] = [];

  clips.forEach((seg, idx) => {
    const dur = seg.outF - seg.inF;
    const start = cursor;
    const end = cursor + dur;
    cursor = end;
    const fileBlock =
      idx === 0
        ? `          <file id="file-1">
            <name>${fileName}</name>
            <pathurl>${pathUrl}</pathurl>
            <rate><timebase>${timebase}</timebase><ntsc>${ntsc}</ntsc></rate>
            <duration>${sourceFrames}</duration>
            <media>
              ${opts.hasVideo ? `<video><samplecharacteristics><width>${width}</width><height>${height}</height></samplecharacteristics></video>` : ''}
              ${opts.hasAudio ? `<audio><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics><channelcount>2</channelcount></audio>` : ''}
            </media>
          </file>`
        : `          <file id="file-1"/>`;

    if (opts.hasVideo) {
      videoClipItems.push(`        <clipitem id="clipitem-v-${idx + 1}">
          <name>${fileName}</name>
          <duration>${sourceFrames}</duration>
          <rate><timebase>${timebase}</timebase><ntsc>${ntsc}</ntsc></rate>
          <start>${start}</start>
          <end>${end}</end>
          <in>${seg.inF}</in>
          <out>${seg.outF}</out>
${fileBlock}
        </clipitem>`);
    }
    if (opts.hasAudio) {
      audioClipItems.push(`        <clipitem id="clipitem-a-${idx + 1}">
          <name>${fileName}</name>
          <duration>${sourceFrames}</duration>
          <rate><timebase>${timebase}</timebase><ntsc>${ntsc}</ntsc></rate>
          <start>${start}</start>
          <end>${end}</end>
          <in>${seg.inF}</in>
          <out>${seg.outF}</out>
          ${idx === 0 && !opts.hasVideo ? fileBlock : '<file id="file-1"/>'}
          <sourcetrack><mediatype>audio</mediatype><trackindex>1</trackindex></sourcetrack>
        </clipitem>`);
    }
  });

  const videoTrackXml = opts.hasVideo
    ? `      <video>
        <format>
          <samplecharacteristics>
            <rate><timebase>${timebase}</timebase><ntsc>${ntsc}</ntsc></rate>
            <width>${width}</width>
            <height>${height}</height>
            <pixelaspectratio>square</pixelaspectratio>
          </samplecharacteristics>
        </format>
        <track>
${videoClipItems.join('\n')}
        </track>
      </video>`
    : '      <video><track/></video>';

  const audioTrackXml = opts.hasAudio
    ? `      <audio>
        <track>
${audioClipItems.join('\n')}
        </track>
      </audio>`
    : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="4">
  <sequence id="sequence-1">
    <name>${seqName}</name>
    <duration>${totalOutFrames}</duration>
    <rate>
      <timebase>${timebase}</timebase>
      <ntsc>${ntsc}</ntsc>
    </rate>
    <media>
${videoTrackXml}
${audioTrackXml}
    </media>
  </sequence>
</xmeml>
`;
}

function buildPremiereXmlResultFromText(
  rawText: string,
  prompt: string,
  outputName?: string
): GeneratedResult {
  const { content: withoutThink } = stripThinkTags(rawText);
  let xml = withoutThink.trim();
  const outerFence = /^```(?:xml)?\s*\r?\n([\s\S]*?)\r?\n```\s*$/i.exec(xml);
  if (outerFence) {
    xml = outerFence[1].trim();
  }
  const xmlStart = xml.search(/<\?xml\b|<xmeml\b/i);
  if (xmlStart > 0) {
    xml = xml.slice(xmlStart).trim();
  }
  const xmlEndMatch = /<\/xmeml>/i.exec(xml);
  if (xmlEndMatch) {
    xml = xml.slice(0, xmlEndMatch.index + xmlEndMatch[0].length);
  }
  if (!/<xmeml\b/i.test(xml)) {
    throw new Error('Модель не вернула корректный Final Cut Pro XML (<xmeml>).');
  }
  const cutsCount = (xml.match(/<clipitem\b/gi) ?? []).length;
  const title =
    (outputName || '').trim().replace(/\.xml$/i, '') ||
    prompt.trim().slice(0, 40) ||
    'rough_cut';
  const saved = saveFileConfined(FILES_DIR, title, 'xml', xml);
  return {
    cardType: 'file',
    title,
    summary: `Premiere XML сохранён: data/files/${saved.fileName}`,
    fileName: saved.fileName,
    fileExt: 'xml',
    fileContent: xml,
    workspaceRelPath: `files/${saved.fileName}`,
    diskPath: saved.fullPath,
    durationLabel: '',
    cutsCount,
  };
}

function stripThinkTags(raw: string): { thinking: string; content: string } {
  const thinkParts: string[] = [];
  const cleaned = raw.replace(/<think>([\s\S]*?)<\/think>/gi, (_m, inner: string) => {
    if (inner.trim()) thinkParts.push(inner.trim());
    return '';
  });
  return {
    thinking: thinkParts.join('\n\n'),
    content: cleaned.trim(),
  };
}

function unescapeJsonFieldValue(val: string): string {
  return val
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\"/g, '"')
    .replace(/\\\//g, '/')
    .replace(/\\\\/g, '\\');
}

function normalizeAudioTracks(rawTracks: unknown): SceneAudioTrackPlacement[] | undefined {
  if (!Array.isArray(rawTracks)) return undefined;
  const normalized = rawTracks
    .map((t): SceneAudioTrackPlacement | null => {
      if (!t || typeof t !== 'object') return null;
      const obj = t as Record<string, unknown>;
      const id = String(obj.id || '').trim();
      if (!id) return null;
      const rawStart = Number(obj.startSec);
      const startSec = Number.isFinite(rawStart) ? Math.max(0, Math.min(3600, rawStart)) : 0;
      const rawVol = Number(obj.volume);
      const volume = Number.isFinite(rawVol) ? Math.max(0, Math.min(2, rawVol)) : 1;
      return { id, startSec, volume };
    })
    .filter((x): x is SceneAudioTrackPlacement => x !== null);
  return normalized.length > 0 ? normalized : undefined;
}

function extractRegexFallbackScene(
  text: string,
  opts?: {
    prompt?: string;
    linkedAudio?: LinkedAudioInput[];
    scriptChunks?: ScriptChunkInput[];
    isNewScene?: boolean;
  }
): GeneratedResult | null {
  // 1. Direct HTML document anywhere in the response (JSON with broken quotes, markdown block, or raw HTML)
  const doctypeMatch =
    /<!DOCTYPE\s+html[\s\S]*?<\/html>/i.exec(text) ||
    /<html(?:\s[^>]*)?>[\s\S]*?<\/html>/i.exec(text);

  let rawHtml = doctypeMatch ? doctypeMatch[0] : '';

  // 2. If HTML wasn't closed with </html>, extract from `"code": "` or `<!DOCTYPE html` to end/next key
  if (!rawHtml) {
    const codeKeyMatch = /"code"\s*:\s*"([\s\S]+)$/.exec(text);
    if (codeKeyMatch) {
      let candidate = codeKeyMatch[1];
      // Trim trailing JSON structure `" , "audioTracks": ... }` or `"\s*}`
      const endKeyMatch = /"\s*,\s*"(?:audioTracks|durationSec|title|summary|runtime)"\s*:/.exec(candidate);
      if (endKeyMatch) {
        candidate = candidate.slice(0, endKeyMatch.index);
      } else {
        candidate = candidate.replace(/"\s*,?\s*\}\s*$/s, '');
      }
      rawHtml = candidate;
    } else {
      const partialDocMatch = /<!DOCTYPE\s+html[\s\S]+$/i.exec(text) || /<html(?:\s[^>]*)?>[\s\S]+$/i.exec(text);
      if (partialDocMatch) {
        rawHtml = partialDocMatch[0].replace(/"\s*,?\s*\}\s*$/s, '');
      }
    }
  }

  const normalizedHtml = normalizeExtractedHtmlCode(rawHtml);
  if (!normalizedHtml || (!/<[a-z][\s\S]*>/i.test(normalizedHtml) && normalizedHtml.length < 20)) {
    return null;
  }

  const titleMatch = /"title"\s*:\s*"((?:\\.|[^"\n])*)"/.exec(text);
  const summaryMatch = /"summary"\s*:\s*"((?:\\.|[^"\n])*)"/.exec(text);
  const runtimeMatch = /"runtime"\s*:\s*"(react-motion|html-gsap)"/.exec(text);
  const durMatch = /"(?:durationSec|duration)"\s*:\s*([0-9]+(?:\.[0-9]+)?)/.exec(text);
  const audioMatch = /"audioTracks"\s*:\s*(\[[\s\S]*?\])/.exec(text);

  let audioTracks: SceneAudioTrackPlacement[] | undefined;
  if (audioMatch) {
    try {
      audioTracks = normalizeAudioTracks(JSON.parse(audioMatch[1]));
    } catch {
      // ignore malformed audioTracks fallback
    }
  }

  const durationSec = resolveSceneDurationSec(
    durMatch ? Number(durMatch[1]) : undefined,
    normalizedHtml,
    opts?.prompt,
    opts?.linkedAudio,
    opts?.scriptChunks,
    opts?.isNewScene
  );
  const finalHtml = ensureSceneDurationEmbedded(normalizedHtml, durationSec);

  return {
    cardType: 'video',
    videoSourceType: 'scene',
    title: titleMatch ? unescapeJsonFieldValue(titleMatch[1]).trim() || 'Новая видео-сцена' : 'Новая видео-сцена',
    summary: summaryMatch
      ? unescapeJsonFieldValue(summaryMatch[1]).trim() || 'Сцена готова к предпросмотру на холсте.'
      : 'Сцена готова к предпросмотру на холсте.',
    runtime: runtimeMatch?.[1] === 'react-motion' ? 'react-motion' : 'html-gsap',
    code: finalHtml,
    durationSec,
    ...(audioTracks ? { audioTracks } : {}),
  };
}

function extractGeneratedResult(
  raw: string,
  opts?: {
    prompt?: string;
    linkedAudio?: LinkedAudioInput[];
    scriptChunks?: ScriptChunkInput[];
    isNewScene?: boolean;
  }
): GeneratedResult {
  const { content: withoutThink } = stripThinkTags(raw);
  const cleaned = withoutThink
    .trim()
    .replace(/^```(?:json|html|htm)?\s*\r?\n?/i, '')
    .replace(/\r?\n?```\s*$/i, '')
    .trim();

  let parsed: Record<string, unknown> | null = null;
  const tryParseJson = (candidate: string): Record<string, unknown> | null => {
    try {
      const obj = JSON.parse(candidate);
      return obj && typeof obj === 'object' && !Array.isArray(obj)
        ? (obj as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  };

  parsed = tryParseJson(cleaned);
  if (!parsed) {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      const sliced = cleaned.slice(start, end + 1);
      parsed = tryParseJson(sliced) ?? tryParseJson(repairLooseJson(sliced));
    }
  }
  if (!parsed) {
    parsed = tryParseJson(repairLooseJson(cleaned));
  }

  if (parsed) {
    if (parsed.cardType === 'file' && typeof parsed.fileContent === 'string') {
      const ext = String(parsed.fileExt || 'xml').replace(/^\./, '').toLowerCase();
      return {
        cardType: 'file',
        title: String(parsed.title || 'Файл проекта'),
        summary: String(parsed.summary || 'Файл создан и сохранён в рабочую папку.'),
        fileName: String(parsed.fileName || `premiere_cut.${ext}`),
        fileExt: ext,
        fileContent: parsed.fileContent,
        durationLabel: String(parsed.durationLabel || '00:30'),
        cutsCount: Number(parsed.cutsCount) || 1,
      };
    }

    if (typeof parsed.code === 'string' && parsed.code.trim()) {
      const normalizedHtml = normalizeExtractedHtmlCode(parsed.code);
      if (normalizedHtml) {
        const audioTracks = normalizeAudioTracks(parsed.audioTracks);
        const durationSec = resolveSceneDurationSec(
          parsed.durationSec ?? parsed.duration,
          normalizedHtml,
          opts?.prompt,
          opts?.linkedAudio,
          opts?.scriptChunks,
          opts?.isNewScene
        );
        const finalHtml = ensureSceneDurationEmbedded(normalizedHtml, durationSec);

        return {
          cardType: 'video',
          videoSourceType: 'scene',
          title: String(parsed.title || 'Новая видео-сцена'),
          summary: String(parsed.summary || 'Сцена готова к предпросмотру на холсте.'),
          runtime: parsed.runtime === 'react-motion' ? 'react-motion' : 'html-gsap',
          code: finalHtml,
          durationSec,
          ...(audioTracks ? { audioTracks } : {}),
        };
      }
    }
  }

  // Fallback for broken JSON (unescaped quotes inside HTML, literal newlines, or raw HTML blocks)
  const fallbackScene = extractRegexFallbackScene(cleaned, opts) ?? extractRegexFallbackScene(withoutThink, opts);
  if (fallbackScene) {
    return fallbackScene;
  }

  throw new Error('Модель не вернула корректный HTML-код сцены или содержимое файла.');
}

function buildTextContext(body: GenerateRequestBody): string {
  const parts: string[] = [];

  if (body.workspaceRules && body.workspaceRules.length > 0) {
    parts.push(
      'АКТИВНЫЕ ПРАВИЛА РАБОЧЕЙ ПАПКИ:\n' +
        body.workspaceRules
          .map((r) => `=== ${r.name} ===\n${r.content.slice(0, 8000)}`)
          .join('\n\n')
    );
  }

  if (body.history && body.history.length > 0) {
    const recent = body.history.slice(-6);
    parts.push(
      'Контекст текущего чата:\n' +
        recent.map((h) => `${h.role === 'user' ? 'Пользователь' : 'Агент'}: ${h.text}`).join('\n')
    );
  }

  if (body.attachments && body.attachments.length > 0) {
    for (const att of body.attachments) {
      if (att.type === 'markdown') {
        parts.push(`Прикреплённый файл ${att.name}:\n---\n${att.content.slice(0, 12000)}\n---`);
      } else if (att.type === 'video') {
        const dur =
          typeof att.durationSec === 'number' && att.durationSec > 0
            ? `${att.durationSec.toFixed(2)} сек`
            : 'неизвестно';
        const rel = att.workspaceRelPath || att.name;
        parts.push(
          `ВИДЕО-РЕФЕРЕНС (локальный файл, НЕ передавай его как base64):\n` +
            `  имя файла: ${att.name}\n` +
            `  путь в рабочей папке: ${rel}\n` +
            `  длительность: ${dur}\n` +
            `  mime-тип: ${att.mimeType}\n` +
            `Используй этот путь в коде сцены (например, <video src="${rel}"> или ` +
            `staticFile('${rel}') / ffmpeg -i "${rel}") — файл будет прочитан локально при рендере.`
        );
      } else if (att.type === 'image' && !att.content) {
        const rel = att.workspaceRelPath || att.name;
        parts.push(`ИЗОБРАЖЕНИЕ-РЕФЕРЕНС (локальный файл): ${rel}`);
      }
    }
  }

  const pinTokens: string[] = [];

  if (body.linkedAudio && body.linkedAudio.length > 0) {
    body.linkedAudio.forEach((a, i) => {
      const label = a.label || `Аудио #${i + 1}`;
      const name = a.fileName || a.title;
      const dur =
        typeof a.durationSec === 'number' && a.durationSec > 0
          ? `${a.durationSec.toFixed(1)}s`
          : '';
      const custom = (a.customName || '').trim();
      const combined = `${custom} ${name} ${a.voiceLabel || ''}`.toLowerCase();
      const isMusicOrSfx =
        /\b(sfx|music|музык|фон|бит|beat|whoosh|вуш|boom|бум|ambient|эмбиент|трек)\b/i.test(
          combined
        ) || (a.modelId === 'local-audio' && !a.audioText);
      const kindHint = isMusicOrSfx ? 'музыка/SFX' : 'озвучка';
      const idPart = a.id ? `id="${a.id}"` : '';
      if (custom) {
        const meta = [kindHint, name, dur, idPart].filter(Boolean).join(', ');
        pinTokens.push(`Аудио "${custom}" (${meta})`);
      } else {
        const meta = [kindHint, dur, idPart].filter(Boolean).join(', ');
        pinTokens.push(`${label}: ${name}${meta ? ` (${meta})` : ''}`);
      }
    });
  }

  if (body.linkedImages && body.linkedImages.length > 0) {
    body.linkedImages.forEach((img, i) => {
      const name = img.fileName || img.title;
      pinTokens.push(`Картинка #${i + 1}: ${name}`);
    });
  }

  if (body.linkedFiles && body.linkedFiles.length > 0) {
    body.linkedFiles.forEach((f, i) => {
      const name = f.fileName || f.title;
      pinTokens.push(`Файл #${i + 1}: ${name}`);
    });
  }

  if (body.linkedVideoRefs && body.linkedVideoRefs.length > 0) {
    body.linkedVideoRefs.forEach((v, i) => {
      const urlHint =
        v.mediaUrl ||
        (v.workspaceRelPath && /^(?:media|videos)\//i.test(v.workspaceRelPath)
          ? `/${v.workspaceRelPath.replace(/^\/+/, '')}`
          : '');
      pinTokens.push(
        `Видео #${i + 1}: ${v.fileName || v.title}${v.videoSourceType === 'media-video' ? ' (исходник)' : ` v${v.version ?? 1}`}${urlHint ? ` [${urlHint}]` : ''}`
      );
    });
  }

  if (pinTokens.length > 0) {
    parts.push(
      `[ПОДКЛЮЧЁННЫЕ ПИНЫ]: ${pinTokens.join('; ')} — автоматически учитывай все подключённые по пинам ассеты при генерации и правке сцены (для аудио при необходимости возвращай audioTracks: [{id,startSec,volume}]).`
    );

    const playableVideos = (body.linkedVideoRefs ?? []).filter(
      (v) =>
        Boolean(v.mediaUrl) ||
        v.videoSourceType === 'media-video' ||
        Boolean(v.workspaceRelPath && /^(?:media|videos)\//i.test(v.workspaceRelPath))
    );
    if (playableVideos.length > 0) {
      const tr = body.videoTrim;
      const startSec =
        tr && Number.isFinite(Number(tr.startSec)) ? Math.max(0, Number(tr.startSec)) : 0;
      const endSec =
        tr && tr.endSec !== null && tr.endSec !== undefined && Number.isFinite(Number(tr.endSec)) && Number(tr.endSec) > startSec
          ? Number(tr.endSec)
          : null;
      const speed =
        tr && Number.isFinite(Number(tr.speed)) ? Math.max(0.5, Math.min(2, Number(tr.speed))) : 1;
      const videoLines = playableVideos.map((v, i) => {
        const srcUrl =
          v.mediaUrl ||
          (v.workspaceRelPath ? `/${v.workspaceRelPath.replace(/^\/+/, '')}` : '');
        const durLabel =
          typeof v.durationSec === 'number' && v.durationSec > 0
            ? `, длительность исходника ~${v.durationSec.toFixed(1)}s`
            : '';
        return `- Видеоисходник #${i + 1} (${v.fileName || v.title}${durLabel}): URL = ${srcUrl}`;
      });
      parts.push(
        `[ВИДЕОИСХОДНИК («ГОВОРЯЩАЯ ГОЛОВА» / B-ROLL — БЕЛЫЙ ПИН)]:\n` +
          videoLines.join('\n') +
          `\nПараметры воспроизведения отрезка: startTime = ${startSec}s${endSec !== null ? `, endTime = ${endSec}s (длительность отрезка ${((endSec - startSec) / speed).toFixed(2)}s)` : ''}, speed = ${speed}x.\n` +
          `ОБЯЗАТЕЛЬНЫЕ ПРАВИЛА ВЁРСТКИ СЦЕНЫ:\n` +
          `1) Помести видео полноэкранным фоновым слоем <video id="bgVideo" src="${playableVideos[0].mediaUrl || (playableVideos[0].workspaceRelPath ? `/${playableVideos[0].workspaceRelPath.replace(/^\/+/, '')}` : '')}" autoplay muted playsinline preload="auto" data-start-sec="${startSec}" data-speed="${speed}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;">.\n` +
          `2) Инициализируй bgVideo.currentTime = ${startSec}; и синхронизируй в window.__setTime(t): bgVideo.currentTime = ${startSec} + Math.max(0, t * ${speed}); (так покадровый MP4-рендер захватит точные кадры спикера).\n` +
          `3) Добавь живой субтитр-слой и аккуратную графику / плавающие B-roll карточки (если подключены картинки) по углам или в нижней/верхней безопасной зоне — НЕ перекрывай лицо спикера в центре кадра, допускается плавный кинематографичный зум камеры (scale 1.0 -> 1.05).`
      );
    }

    if (body.linkedImages && body.linkedImages.length > 0) {
      const imageLines = body.linkedImages.map((img, i) => {
        const label = `Картинка #${i + 1}`;
        const name = img.fileName || img.title;
        const srcUrl = img.mediaUrl || img.workspaceRelPath || name;
        const desc = img.title && img.title !== name ? ` — ${img.title}` : '';
        const prepDirectives: string[] = [];
        if (img.imagePrep) {
          if (img.imagePrep.bwContrast) {
            prepDirectives.push('filter: grayscale(1) contrast(1.22) brightness(0.98)');
          }
          if (img.imagePrep.filmGrain) {
            prepDirectives.push('subtle film grain overlay (opacity 0.08–0.12)');
          }
          if (img.imagePrep.vignette) {
            prepDirectives.push('radial vignette overlay (rgba(0,0,0,0.45) at edges)');
          }
          if (img.imagePrep.frameRadius || img.imagePrep.roundedFrame) {
            prepDirectives.push('border-radius: 18px; border: 1px solid rgba(255,255,255,0.16); overflow: hidden');
          }
        }
        const prepNote =
          prepDirectives.length > 0 ? ` [ОБЯЗАТЕЛЬНАЯ CSS-ОБРАБОТКА: ${prepDirectives.join('; ')}]` : '';
        return `- ${label} (${name}${desc}): вставь в HTML через <img src="${srcUrl}" alt="${name}" />${prepNote}`;
      });
      parts.push(
        `[КАРТИНКИ (ФИОЛЕТОВЫЕ ПИНЫ)]:\n` +
          imageLines.join('\n') +
          `\nВАЖНО: используй ТОЧНО эти URL в атрибуте src тега <img> (без изменения пути).`
      );
    }

    const hasActiveSubtitles = Boolean(
      body.subtitlesStyle && (body.subtitlesStyle.mode || body.subtitlesStyle.style) !== 'none'
    );
    const wantsTextDetails =
      hasActiveSubtitles ||
      /\b(текст|субтитр|транскрипт|сценари|содержим|фраз|слов|xml|srt|json|md|таймкод|озвучк|clipitem|разбер|читай|из файла)\b/i.test(
        body.prompt || ''
      );
    if (wantsTextDetails) {
      if (body.linkedFiles && body.linkedFiles.length > 0) {
        const snippets = body.linkedFiles
          .filter((f) => Boolean(f.fileContent))
          .map(
            (f) =>
              `Содержимое (${f.fileName || f.title}):\n${String(f.fileContent).slice(0, 6000)}`
          );
        if (snippets.length > 0) parts.push(snippets.join('\n\n'));
      }
      if (body.linkedAudio && body.linkedAudio.length > 0) {
        const transcripts = body.linkedAudio
          .filter((a) => Boolean(a.audioText))
          .map(
            (a, i) =>
              `Текст ${a.label || `Аудио #${i + 1}`}: «${String(a.audioText).slice(0, 1200)}»`
          );
        if (transcripts.length > 0) parts.push(transcripts.join('\n'));
      }
    }
  }

  if (body.styleVariables) {
    const sv = body.styleVariables;
    const sanitizeHex = (v: string | undefined, fb: string) =>
      typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.trim()) ? v.trim().toUpperCase() : fb;
    const bg = sanitizeHex(sv.backgroundColor, '#EAEAE6');
    const accent = sanitizeHex(sv.accentColor, '#1D39C4');
    const text = sanitizeHex(sv.textColor, '#0B0B0D');
    const fontLabel =
      sv.fontFamily === 'mono'
        ? 'JetBrains Mono (monospace)'
        : sv.fontFamily === 'serif'
          ? 'Editorial Serif (Georgia / Playfair Display / serif)'
          : 'Inter / Grotesk (Inter, system-ui, sans-serif)';
    const tempoLabel =
      sv.tempo === 'calm'
        ? 'Calm (smooth, unhurried eases, 0.7s–1.1s transitions)'
        : sv.tempo === 'fast'
          ? 'Fast Kinetic (snappy cuts, crisp 0.18s–0.35s reveals, energetic motion)'
          : 'Dynamic (balanced editorial pacing, 0.35s–0.6s eases)';
    parts.push(
      `[ПЕРЕМЕННЫЕ СТИЛЯ (ЖЁСТКИЕ ПРАВИЛА ВИЗУАЛА — ОБЯЗАТЕЛЬНО СОБЛЮДАЙ)]:\n` +
        `- Background color: ${bg}\n` +
        `- Accent color: ${accent}\n` +
        `- Primary text color: ${text}\n` +
        `- Font family: ${fontLabel}\n` +
        `- Animation tempo: ${tempoLabel}\n` +
        `СТРОГО используй именно эти цвета, шрифт и темп анимации во всей HTML-сцене.`
    );
  }

  if (body.subtitlesStyle) {
    const sub = body.subtitlesStyle;
    const sanitizeHex = (v: string | undefined, fb: string) =>
      typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.trim()) ? v.trim().toUpperCase() : fb;
    const mode = sub.mode || sub.style || 'karaoke';
    const pos = sub.position || 'bottom';
    const accent = sanitizeHex(sub.accentColor, '#3B82F6');
    const size = sub.fontSize || sub.size || 'M';
    if (mode === 'none') {
      parts.push(
        `[СТИЛЬ СУБТИТРОВ (ЖЁСТКОЕ ТРЕБОВАНИЕ)]: Режим = No Subtitles (none) — НЕ добавляй субтитры или бегущие титры в HTML-сцену.`
      );
    } else {
      const modeDesc =
        mode === 'karaoke'
          ? 'Active Word Karaoke (подсветка текущего слова акцентным цветом синхронно с речью/таймлайном)'
          : mode === 'headline'
            ? 'Big Title (крупный выразительный заголовок фразами)'
            : 'Phrases (классические субтитры короткими фразами)';
      const posDesc =
        pos === 'top'
          ? 'Top (сверху, отступ 10–14%)'
          : pos === 'center'
            ? 'Center (по центру кадра)'
            : 'Bottom (снизу над UI TikTok/Reels, safe-area отступ 14–18% от нижнего края)';
      const sizeDesc = size === 'S' ? 'Small (S)' : size === 'L' ? 'Large (L)' : 'Medium (M)';
      parts.push(
        `[СТИЛЬ СУБТИТРОВ (ЖЁСТКОЕ ТРЕБОВАНИЕ — ДАЖЕ ЕСЛИ В ЗАПРОСЕ НЕ УПОМЯНУТЫ СУБТИТРЫ)]:\n` +
          `- Режим: ${modeDesc}\n` +
          `- Позиция: ${posDesc}\n` +
          `- Акцентный цвет (HEX): ${accent}\n` +
          `- Размер шрифта: ${sizeDesc}\n` +
          `ОБЯЗАТЕЛЬНО сгенерируй субтитры в HTML-сцене строго по этим параметрам.`
      );
    }
  }

  if (body.videoTrim) {
    const tr = body.videoTrim;
    const startSec = Number.isFinite(Number(tr.startSec)) ? Math.max(0, Number(tr.startSec)) : 0;
    const endSec =
      tr.endSec !== null && tr.endSec !== undefined && Number.isFinite(Number(tr.endSec)) && Number(tr.endSec) > startSec
        ? Number(tr.endSec)
        : null;
    const speed = Number.isFinite(Number(tr.speed)) ? Math.max(0.5, Math.min(2, Number(tr.speed))) : 1;
    parts.push(
      `[ОБРЕЗКА И СКОРОСТЬ ИСХОДНИКА]: start=${startSec}s${endSec !== null ? `, end=${endSec}s` : ''}, speed=${speed}x, mute=${Boolean(tr.mute)}. Учти этот темп и диапазон при расчёте длительности и таймингов.`
    );
  }

  if (body.outputMode === 'premiere-xml' && body.premiereMeta) {
    const pm = body.premiereMeta;
    parts.push(
      `[МЕТАДАННЫЕ ИСХОДНИКА (ТОЛЬКО МЕТАДАННЫЕ, БЕЗ БАЙТОВ ВИДЕО)]:\n` +
        `- fileName: ${pm.fileName}\n` +
        `- width: ${pm.width}\n` +
        `- height: ${pm.height}\n` +
        `- fps: ${pm.fps}\n` +
        `- durationSec: ${pm.durationSec.toFixed(3)}\n` +
        `- hasVideo: ${pm.hasVideo}\n` +
        `- hasAudio: ${pm.hasAudio}\n` +
        `Строго используй эти fps, width, height, durationSec и fileName в <xmeml version="4">.`
    );
  }

  if (body.scriptChunks && body.scriptChunks.length > 0) {
    const chunkLines = body.scriptChunks
      .filter((ch) => typeof ch.text === 'string' && ch.text.trim().length > 0)
      .slice(0, 8)
      .map((ch, i) => {
        const label = ch.label || `Scene ${i + 1}`;
        const tc = ch.timecode ? ` [${ch.timecode}]` : '';
        return `- ${label}${tc}: «${ch.text.trim().slice(0, 2000)}»`;
      });
    if (chunkLines.length > 0) {
      parts.push(
        `[ФРАГМЕНТ СЦЕНАРИЯ (SCRIPT SPLITTER — ИСПОЛЬЗУЙ ТОЛЬКО ЭТОТ ТЕКСТ ДЛЯ ДАННОЙ СЦЕНЫ)]:\n` +
          chunkLines.join('\n')
      );
    }
  }

  const promptDurHint = extractDurationSecFromPromptServer(body.prompt);
  const splitterDurHint = extractTargetDurationFromScriptChunks(body.scriptChunks);
  const trimDurHint = (() => {
    const tr = body.videoTrim;
    if (!tr) return null;
    const s = Number.isFinite(Number(tr.startSec)) ? Math.max(0, Number(tr.startSec)) : 0;
    const e =
      tr.endSec !== null && tr.endSec !== undefined && Number.isFinite(Number(tr.endSec))
        ? Number(tr.endSec)
        : NaN;
    const sp = Number.isFinite(Number(tr.speed)) ? Math.max(0.5, Math.min(2, Number(tr.speed))) : 1;
    if (Number.isFinite(e) && e > s) {
      return Math.round(((e - s) / sp) * 10) / 10;
    }
    return null;
  })();

  if (promptDurHint !== null) {
    parts.push(
      `[ЦЕЛЕВАЯ ДЛИТЕЛЬНОСТЬ]: Пользователь запросил ${promptDurHint} сек — верни "durationSec": ${promptDurHint} и задай window.__sceneDuration = ${promptDurHint}; внутри HTML.`
    );
  } else if (trimDurHint !== null) {
    parts.push(
      `[ЦЕЛЕВАЯ ДЛИТЕЛЬНОСТЬ ИЗ VIDEO TRIM]: По диапазону обрезки и скорости рассчитана длительность ${trimDurHint} сек — СТРОГО верни "durationSec": ${trimDurHint}, задай window.__sceneDuration = ${trimDurHint}; и уложи всю графику в ${trimDurHint} сек.`
    );
  } else if (splitterDurHint !== null) {
    parts.push(
      `[ЦЕЛЕВАЯ ДЛИТЕЛЬНОСТЬ ИЗ SCRIPT SPLITTER]: Выбрана длительность фрагмента ${splitterDurHint} сек — СТРОГО верни "durationSec": ${splitterDurHint}, задай window.__sceneDuration = ${splitterDurHint}; и рассчитай тайминги анимаций под ${splitterDurHint} сек.`
    );
  } else if (body.linkedAudio && body.linkedAudio.length > 0) {
    const maxAudioDur = body.linkedAudio.reduce((acc, a) => {
      const d = Number(a.durationSec);
      return Number.isFinite(d) && d > acc ? d : acc;
    }, 0);
    if (maxAudioDur > 0) {
      const rounded = Math.ceil(maxAudioDur * 10) / 10;
      parts.push(
        `[ЦЕЛЕВАЯ ДЛИТЕЛЬНОСТЬ ПО АУДИО]: Подключена озвучка длительностью ${rounded} сек — синхронизируй анимацию, "durationSec": ${rounded} и window.__sceneDuration = ${rounded};`
      );
    }
  }

  if (body.runtimeError && body.currentCode) {
    parts.push(
      `ТРЕБУЕТСЯ ИСПРАВЛЕНИЕ ОШИБКИ В ТЕКУЩЕМ КОДЕ.\nОшибка:\n${body.runtimeError}\n\nТекущий код:\n${body.currentCode.slice(0, 24000)}`
    );
  } else if (body.currentCode) {
    parts.push(
      `Выбрана для правки видео-сцена (внеси запрошенные изменения):\n${body.currentCode.slice(0, 20000)}`
    );
  } else if (body.currentFileContent) {
    parts.push(
      `Выбран для правки файл проекта (внеси запрошенные изменения):\n${body.currentFileContent.slice(0, 20000)}`
    );
  }

  parts.push(`Запрос пользователя:\n${body.prompt}`);
  return parts.join('\n\n');
}

function detectLiveStage(contentSoFar: string, hasThinking: boolean): string {
  if (hasThinking && contentSoFar.length < 20) {
    return 'Размышления и проектирование...';
  }
  if (/"cardType"\s*:\s*"file"/.test(contentSoFar)) {
    if (/"fileContent"/.test(contentSoFar)) return 'Запись содержимого файла...';
    return 'Подготовка файла проекта...';
  }
  if (/"code"/.test(contentSoFar)) {
    return 'Генерация сцены...';
  }
  if (contentSoFar.length > 0) {
    return 'Сборка структуры ответа...';
  }
  return 'Генерация сцены...';
}

function extractPartialSceneCode(contentSoFar: string): string | undefined {
  const match = /"code"\s*:\s*"/.exec(contentSoFar);
  if (!match) return undefined;
  const start = match.index + match[0].length;
  let i = start;
  let escaped = false;
  while (i < contentSoFar.length) {
    const ch = contentSoFar[i];
    if (escaped) {
      escaped = false;
    } else if (ch === '\\') {
      escaped = true;
    } else if (ch === '"') {
      const rawJsonStr = contentSoFar.slice(start - 1, i + 1);
      try {
        const decoded = JSON.parse(rawJsonStr) as string;
        if (decoded && decoded.trim().length > 40) {
          return normalizeExtractedHtmlCode(decoded);
        }
      } catch {
        return undefined;
      }
      return undefined;
    }
    i++;
  }
  return undefined;
}

interface RenderProgressUpdate {
  percent: number;
  renderedFrames?: number;
  totalFrames?: number;
  stage: string;
}

function parseRenderProgressLine(
  line: string,
  totalFrames: number,
  durationSec: number,
  fps: number,
  prevFrames: number
): RenderProgressUpdate | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  // 1. Remotion CLI output: "Rendered 450/900", "Rendered 450 of 900 frames", "Encoding frame 450/900"
  const remotionFrames =
    /(?:Rendered|Encoding(?:\s+frame)?)\s+(\d+)\s*(?:\/|of)\s*(\d+)/i.exec(trimmed);
  if (remotionFrames) {
    const rendered = Number(remotionFrames[1]);
    const total = Math.max(1, Number(remotionFrames[2]));
    const isEncoding = /Encoding/i.test(trimmed);
    const pct = isEncoding
      ? Math.min(98, 90 + Math.round((rendered / total) * 8))
      : Math.min(90, Math.max(1, Math.round((rendered / total) * 90)));
    return {
      percent: pct,
      renderedFrames: rendered,
      totalFrames: total,
      stage: isEncoding
        ? `Сборка видео (${pct}%)...`
        : `Рендер кадров: ${rendered}/${total} (${pct}%)`,
    };
  }

  if (/Stitching\s+frames/i.test(trimmed)) {
    return { percent: 96, renderedFrames: totalFrames, totalFrames, stage: 'Сборка видео...' };
  }

  // 2. FFmpeg -progress pipe:1 key=value lines & stderr stats
  const ffProgressEnd = /^progress=end$/i.exec(trimmed);
  if (ffProgressEnd) {
    return { percent: 99, renderedFrames: totalFrames, totalFrames, stage: 'Сборка видео...' };
  }

  const ffOutTimeUs = /^out_time_(?:ms|us)=(\d+)$/i.exec(trimmed);
  if (ffOutTimeUs) {
    const sec = Number(ffOutTimeUs[1]) / 1_000_000;
    const frames = Math.min(totalFrames, Math.max(prevFrames, Math.round(sec * fps)));
    const pct = Math.min(98, Math.max(1, Math.round((sec / Math.max(0.1, durationSec)) * 100)));
    return {
      percent: pct,
      renderedFrames: frames,
      totalFrames,
      stage: pct >= 95 ? 'Сборка видео...' : `Рендер кадров: ${frames}/${totalFrames} (${pct}%)`,
    };
  }

  const ffFramePipe = /^frame=\s*(\d+)$/i.exec(trimmed);
  if (ffFramePipe) {
    const frames = Math.min(totalFrames, Number(ffFramePipe[1]));
    const pct = Math.min(98, Math.max(1, Math.round((frames / Math.max(1, totalFrames)) * 100)));
    return {
      percent: pct,
      renderedFrames: frames,
      totalFrames,
      stage: pct >= 95 ? 'Сборка видео...' : `Рендер кадров: ${frames}/${totalFrames} (${pct}%)`,
    };
  }

  const ffStderr = /frame=\s*(\d+).*?time=(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/i.exec(trimmed);
  if (ffStderr) {
    const frames = Math.min(totalFrames, Number(ffStderr[1]));
    const sec =
      Number(ffStderr[2]) * 3600 + Number(ffStderr[3]) * 60 + Number(ffStderr[4]);
    const pctByTime = Math.round((sec / Math.max(0.1, durationSec)) * 100);
    const pctByFrames = Math.round((frames / Math.max(1, totalFrames)) * 100);
    const pct = Math.min(98, Math.max(1, Math.max(pctByTime, pctByFrames)));
    return {
      percent: pct,
      renderedFrames: frames,
      totalFrames,
      stage: pct >= 95 ? 'Сборка видео...' : `Рендер кадров: ${frames}/${totalFrames} (${pct}%)`,
    };
  }

  const genericPct = /\b(\d{1,3})%\b/.exec(trimmed);
  if (genericPct) {
    const pct = Math.min(98, Math.max(1, Number(genericPct[1])));
    return {
      percent: pct,
      stage: `Рендер видео (${pct}%)...`,
    };
  }

  return null;
}

async function generateMediaWithProvider(
  body: GenerateRequestBody,
  apiKey: string,
  base: string,
  signal: AbortSignal,
  onProgress: (payload: { thinkingText: string; telemetry: GenerationTelemetry }) => void
): Promise<{ result: GeneratedResult; usage: TokenUsage; thinkingText: string; telemetry: GenerationTelemetry }> {
  const startTime = Date.now();
  const kind: 'image' | 'video' = body.modelKind === 'video' ? 'video' : 'image';
  const sizeStr =
    body.format === '9:16'
      ? '1024x1792'
      : body.format === '16:9'
        ? '1792x1024'
        : '1024x1024';

  const thinkingLog =
    kind === 'video'
      ? `Отправка видео-запроса модели ${body.modelId} (${body.format})...`
      : `Отправка запроса генерации изображения (${sizeStr}) модели ${body.modelId}...`;

  onProgress({
    thinkingText: thinkingLog,
    telemetry: {
      promptTokens: 0,
      completionTokens: 0,
      tokensPerSec: 0,
      elapsedSec: 0,
      stage: kind === 'video' ? 'Генерация видео...' : 'Генерация изображения...',
    },
  });

  const userContent: Array<Record<string, unknown>> = [
    { type: 'text', text: buildTextContext(body) },
  ];
  if (body.attachments?.length) {
    for (const att of body.attachments) {
      if (att.type === 'image') {
        userContent.push({ type: 'image_url', image_url: { url: att.content } });
      }
    }
  }

  const mediaHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
  };

  const chatRes = await providerFetch(`${base}/chat/completions`, {
    method: 'POST',
    signal,
    headers: mediaHeaders,
    body: JSON.stringify({
      model: body.modelId,
      messages: [
        {
          role: 'user',
          content: userContent.length === 1 ? body.prompt : userContent,
        },
      ],
      modalities: kind === 'video' ? ['video', 'text'] : ['image', 'text'],
      aspect_ratio: body.format,
    }),
  });

  if (chatRes.ok) {
    const data = (await chatRes.json()) as {
      choices?: Array<{
        message?: {
          content?: string;
          images?: Array<{ image_url?: { url?: string }; url?: string }>;
          video_url?: string;
        };
      }>;
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        prompt_tokens_details?: { cached_tokens?: number };
      };
    };

    const msg = data.choices?.[0]?.message;
    const imgUrl = msg?.images?.[0]?.image_url?.url ?? msg?.images?.[0]?.url;
    const vidUrl = msg?.video_url;
    const markdownUrlMatch = msg?.content?.match(/(https?:\/\/\S+|data:image\/\S+)/i)?.[0];
    const resolvedUrl = vidUrl || imgUrl || markdownUrlMatch;
    const usage: TokenUsage = {
      prompt_tokens: data.usage?.prompt_tokens ?? 0,
      completion_tokens: data.usage?.completion_tokens ?? 0,
      cached_tokens: data.usage?.prompt_tokens_details?.cached_tokens ?? 0,
    };
    const elapsedSec = Math.max(0.1, Number(((Date.now() - startTime) / 1000).toFixed(1)));
    const tokensPerSec =
      usage.completion_tokens > 0 ? Number((usage.completion_tokens / elapsedSec).toFixed(1)) : 0;
    const telemetry: GenerationTelemetry = {
      promptTokens: usage.prompt_tokens,
      completionTokens: usage.completion_tokens,
      tokensPerSec,
      elapsedSec,
    };

    if (resolvedUrl) {
      if (vidUrl || kind === 'video') {
        return {
          result: {
            cardType: 'video',
            videoSourceType: 'media-video',
            title: body.prompt.slice(0, 32) || 'Сгенерированное видео',
            summary: `Видео сгенерировано моделью ${body.modelId}.`,
            mediaUrl: resolvedUrl,
          },
          usage,
          thinkingText: `${thinkingLog}\nВидео получено за ${elapsedSec} сек.`,
          telemetry,
        };
      }
      const imgFileName = `image_${Date.now()}.png`;
      return {
        result: {
          cardType: 'file',
          title: imgFileName,
          summary: `Изображение создано моделью ${body.modelId}.`,
          fileName: imgFileName,
          fileExt: 'png',
          previewImageUrl: resolvedUrl,
        },
        usage,
        thinkingText: `${thinkingLog}\nИзображение готово за ${elapsedSec} сек.`,
        telemetry,
      };
    }
  }

  const imgRes = await providerFetch(`${base}/images/generations`, {
    method: 'POST',
    signal,
    headers: mediaHeaders,
    body: JSON.stringify({
      model: body.modelId,
      prompt: body.prompt,
      size: sizeStr,
      n: 1,
    }),
  });

  if (!imgRes.ok) {
    const errTxt = await imgRes.text();
    throw new Error(`API генерации медиа (${imgRes.status}): ${errTxt.slice(0, 220)}`);
  }

  const imgData = (await imgRes.json()) as {
    data?: Array<{ url?: string; b64_json?: string }>;
  };
  const first = imgData.data?.[0];
  const finalUrl =
    first?.url || (first?.b64_json ? `data:image/png;base64,${first.b64_json}` : '');
  if (!finalUrl) {
    throw new Error('Медиа-модель не вернула изображение.');
  }

  const elapsedSec = Math.max(0.1, Number(((Date.now() - startTime) / 1000).toFixed(1)));
  const imgFileName = `image_${Date.now()}.png`;
  return {
    result: {
      cardType: 'file',
      title: imgFileName,
      summary: `Изображение создано моделью ${body.modelId}.`,
      fileName: imgFileName,
      fileExt: 'png',
      previewImageUrl: finalUrl,
    },
    usage: { prompt_tokens: 0, completion_tokens: 0, cached_tokens: 0 },
    thinkingText: `${thinkingLog}\nИзображение готово за ${elapsedSec} сек.`,
    telemetry: {
      promptTokens: 0,
      completionTokens: 0,
      tokensPerSec: 0,
      elapsedSec,
    },
  };
}

function isResponsesApiPreferredUrl(baseUrl: string): boolean {
  return /xingchi/i.test(baseUrl);
}

function isChatCompletionsDisabledError(status: number, errorText: string): boolean {
  if (status !== 400) return false;
  if (/chat_completions_disabled/i.test(errorText)) return true;
  try {
    const parsed = JSON.parse(errorText) as {
      code?: unknown;
      error?: { code?: unknown; type?: unknown; message?: unknown };
    };
    const code = String(parsed?.code ?? parsed?.error?.code ?? '').toLowerCase();
    const msg = String(parsed?.error?.message ?? '').toLowerCase();
    return code === 'chat_completions_disabled' || msg.includes('chat_completions_disabled');
  } catch {
    return false;
  }
}

function extractResponsesApiPayload(data: unknown): {
  rawContent: string;
  reasoningText: string;
  usage: { inputTokens: number; outputTokens: number; cachedTokens: number };
  errorMessage?: string;
} {
  const emptyUsage = { inputTokens: 0, outputTokens: 0, cachedTokens: 0 };
  if (!data || typeof data !== 'object') {
    return { rawContent: '', reasoningText: '', usage: emptyUsage };
  }

  const outer = data as Record<string, unknown>;
  const root =
    outer.response && typeof outer.response === 'object' && !Array.isArray(outer.response)
      ? (outer.response as Record<string, unknown>)
      : outer;

  const errObj = root.error ?? outer.error;
  let errorMessage: string | undefined;
  if (errObj) {
    if (typeof errObj === 'string') {
      errorMessage = errObj;
    } else if (typeof errObj === 'object') {
      const msg = (errObj as Record<string, unknown>).message;
      if (typeof msg === 'string' && msg.trim()) {
        errorMessage = msg.trim();
      }
    }
  }

  const textParts: string[] = [];
  const reasoningParts: string[] = [];

  if (Array.isArray(root.output)) {
    for (const item of root.output) {
      if (!item || typeof item !== 'object') continue;
      const outItem = item as Record<string, unknown>;
      const itemType = String(outItem.type || '').toLowerCase();

      if (itemType === 'reasoning') {
        if (Array.isArray(outItem.summary)) {
          for (const s of outItem.summary) {
            if (s && typeof s === 'object' && typeof (s as Record<string, unknown>).text === 'string') {
              const t = ((s as Record<string, unknown>).text as string).trim();
              if (t) reasoningParts.push(t);
            }
          }
        }
        if (Array.isArray(outItem.content)) {
          for (const c of outItem.content) {
            if (c && typeof c === 'object' && typeof (c as Record<string, unknown>).text === 'string') {
              const t = ((c as Record<string, unknown>).text as string).trim();
              if (t) reasoningParts.push(t);
            }
          }
        }
        continue;
      }

      if (typeof outItem.text === 'string' && outItem.text) {
        textParts.push(outItem.text);
      }

      if (typeof outItem.content === 'string' && outItem.content) {
        textParts.push(outItem.content);
      } else if (Array.isArray(outItem.content)) {
        for (const part of outItem.content) {
          if (typeof part === 'string' && part) {
            textParts.push(part);
            continue;
          }
          if (!part || typeof part !== 'object') continue;
          const p = part as Record<string, unknown>;
          const pType = String(p.type || '').toLowerCase();
          if (pType === 'reasoning' || pType === 'thinking' || pType === 'summary_text') {
            if (typeof p.text === 'string' && p.text.trim()) {
              reasoningParts.push(p.text.trim());
            }
            continue;
          }
          if (typeof p.text === 'string' && p.text) {
            textParts.push(p.text);
          } else if (typeof p.output_text === 'string' && p.output_text) {
            textParts.push(p.output_text);
          }
        }
      }
    }
  }

  const directOutputText =
    typeof root.output_text === 'string' && root.output_text
      ? root.output_text
      : typeof outer.output_text === 'string' && outer.output_text
        ? outer.output_text
        : '';

  const rawContent = directOutputText || textParts.join('');

  const usageObj = (root.usage ?? outer.usage) as Record<string, unknown> | undefined;
  const inputDetails = (usageObj?.input_tokens_details ?? usageObj?.prompt_tokens_details) as
    | Record<string, unknown>
    | undefined;
  const inputTokens = Number(usageObj?.input_tokens ?? usageObj?.prompt_tokens ?? 0) || 0;
  const outputTokens = Number(usageObj?.output_tokens ?? usageObj?.completion_tokens ?? 0) || 0;
  const cachedTokens =
    Number(inputDetails?.cached_tokens ?? usageObj?.cached_tokens ?? 0) || 0;

  return {
    rawContent,
    reasoningText: reasoningParts.join('\n\n').trim(),
    usage: { inputTokens, outputTokens, cachedTokens },
    errorMessage,
  };
}

async function generateTextWithStream(
  body: GenerateRequestBody,
  apiKey: string,
  base: string,
  signal: AbortSignal,
  onProgress: (payload: {
    thinkingText: string;
    telemetry: GenerationTelemetry;
    partialCode?: string;
  }) => void
): Promise<{
  result: GeneratedResult;
  usage: TokenUsage;
  thinkingText: string;
  telemetry: GenerationTelemetry;
}> {
  const startTime = Date.now();
  const isMarkdownMode = body.outputMode === 'markdown';
  const isTxtMode = body.outputMode === 'txt';
  const isPremiereXmlMode = body.outputMode === 'premiere-xml';
  const isPlainFileOutput = isMarkdownMode || isTxtMode || isPremiereXmlMode;
  const systemInstruction = isPremiereXmlMode
    ? buildPremiereXmlSystemInstruction()
    : isTxtMode
      ? buildTxtSystemInstruction(body.useStudioArchitecture)
      : isMarkdownMode
        ? buildMarkdownSystemInstruction()
        : buildSystemInstruction(body.format, body);
  const textContext = buildTextContext(body);

  const imageAttachments = (body.attachments ?? []).filter(
    (att) => att.type === 'image' && Boolean(att.content) && /^data:image\//i.test(att.content)
  );

  const userContent: Array<Record<string, unknown>> = [{ type: 'text', text: textContext }];
  for (const att of imageAttachments) {
    // Only inline images that actually carry data; path-only references were
    // already described in the text context above. Videos are never inlined.
    userContent.push({
      type: 'image_url',
      image_url: { url: att.content },
    });
  }

  const messagesPayload = [
    { role: 'system', content: systemInstruction },
    {
      role: 'user',
      content: userContent.length === 1 ? textContext : userContent,
    },
  ];

  const chatCompletionsUrl = `${base}/chat/completions`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
  };

  onProgress({
    thinkingText: '',
    telemetry: {
      promptTokens: Math.round((systemInstruction.length + textContext.length) / 4),
      completionTokens: 0,
      tokensPerSec: 0,
      elapsedSec: 0,
      stage: 'Подключение к API-провайдеру...',
      progressPercent: 5,
    },
  });

  let thinkingBuffer = '';
  let contentBuffer = '';
  let tagBuffer = '';
  let insideThinkTag = false;
  let lastEmitAt = 0;

  let usagePrompt = Math.round((systemInstruction.length + textContext.length) / 4);
  let usageCompletion = 0;
  let usageCached = 0;

  const processContentChunk = (text: string) => {
    tagBuffer += text;
    while (tagBuffer.length > 0) {
      if (!insideThinkTag) {
        const openIdx = tagBuffer.indexOf('<think>');
        if (openIdx !== -1) {
          contentBuffer += tagBuffer.slice(0, openIdx);
          tagBuffer = tagBuffer.slice(openIdx + '<think>'.length);
          insideThinkTag = true;
        } else {
          // Keep partial '<think>' prefix safe
          const safeLen = Math.max(0, tagBuffer.length - 7);
          if (safeLen > 0) {
            contentBuffer += tagBuffer.slice(0, safeLen);
            tagBuffer = tagBuffer.slice(safeLen);
          }
          break;
        }
      } else {
        const closeIdx = tagBuffer.indexOf('</think>');
        if (closeIdx !== -1) {
          thinkingBuffer += tagBuffer.slice(0, closeIdx);
          tagBuffer = tagBuffer.slice(closeIdx + '</think>'.length);
          insideThinkTag = false;
        } else {
          const safeLen = Math.max(0, tagBuffer.length - 8);
          if (safeLen > 0) {
            thinkingBuffer += tagBuffer.slice(0, safeLen);
            tagBuffer = tagBuffer.slice(safeLen);
          }
          break;
        }
      }
    }
  };

  let emittedPartialCode = false;

  const emitSnapshot = (force = false) => {
    const now = Date.now();
    if (!force && now - lastEmitAt < 110) return;
    lastEmitAt = now;

    const elapsedRaw = Math.max(0.1, (now - startTime) / 1000);
    const estTokens =
      usageCompletion > 0
        ? usageCompletion
        : Math.max(1, Math.round((thinkingBuffer.length + contentBuffer.length) / 3.5));
    const tps = Number((estTokens / elapsedRaw).toFixed(1));
    let stage = detectLiveStage(contentBuffer, thinkingBuffer.length > 0);

    let progressPercent = 8;
    if (contentBuffer.length > 10) {
      progressPercent = Math.min(
        95,
        35 + Math.round(60 * (1 - Math.exp(-contentBuffer.length / 3000)))
      );
    } else if (thinkingBuffer.length > 0) {
      progressPercent = Math.min(
        34,
        8 + Math.round(26 * (1 - Math.exp(-thinkingBuffer.length / 900)))
      );
    }

    let partialCode: string | undefined;
    if (!emittedPartialCode && contentBuffer.includes('"code"')) {
      const extracted = extractPartialSceneCode(contentBuffer);
      if (extracted) {
        emittedPartialCode = true;
        partialCode = extracted;
        progressPercent = Math.max(progressPercent, 90);
        stage = 'Сцена готова · Финализация...';
      }
    }

    onProgress({
      thinkingText: thinkingBuffer.trim(),
      partialCode,
      telemetry: {
        promptTokens: usagePrompt,
        completionTokens: estTokens,
        tokensPerSec: tps,
        elapsedSec: Number(elapsedRaw.toFixed(1)),
        stage,
        progressPercent,
      },
    });
  };

  const finalizeStreamedResult = () => {
    // Flush remaining tagBuffer
    if (tagBuffer) {
      if (insideThinkTag) thinkingBuffer += tagBuffer;
      else contentBuffer += tagBuffer;
      tagBuffer = '';
    }

    if (!contentBuffer.trim()) {
      throw new Error('Модель завершила поток без результата.');
    }

    const elapsedSec = Math.max(0.1, Number(((Date.now() - startTime) / 1000).toFixed(1)));
    const finalCompletionTokens =
      usageCompletion > 0
        ? usageCompletion
        : Math.max(1, Math.round((thinkingBuffer.length + contentBuffer.length) / 3.5));

    const usage: TokenUsage = {
      prompt_tokens: usagePrompt,
      completion_tokens: finalCompletionTokens,
      cached_tokens: usageCached,
    };

    const telemetry: GenerationTelemetry = {
      promptTokens: usage.prompt_tokens,
      completionTokens: usage.completion_tokens,
      tokensPerSec: Number((usage.completion_tokens / elapsedSec).toFixed(1)),
      elapsedSec,
      stage: 'Готово',
      progressPercent: 100,
    };

    const result = isPremiereXmlMode
      ? buildPremiereXmlResultFromText(contentBuffer, body.prompt, body.outputName)
      : isTxtMode
        ? buildTxtResultFromText(contentBuffer, body.prompt, body.outputName)
        : isMarkdownMode
          ? buildMarkdownResultFromText(contentBuffer, body.prompt, body.outputName)
          : extractGeneratedResult(contentBuffer, {
            prompt: body.prompt,
            linkedAudio: body.linkedAudio,
            scriptChunks: body.scriptChunks,
            isNewScene: !body.currentCode,
          });
    return {
      result,
      usage,
      thinkingText: thinkingBuffer.trim(),
      telemetry,
    };
  };

  const runResponsesApiFlow = async () => {
    const responsesUrl = `${base}/responses`;
    const responsesUserContent: string | Array<Record<string, unknown>> =
      imageAttachments.length === 0
        ? textContext
        : [
            { type: 'input_text', text: textContext },
            ...imageAttachments.map((att) => ({
              type: 'input_image',
              image_url: att.content,
            })),
          ];
    const messagesWithoutSystem = [{ role: 'user', content: responsesUserContent }];

    const responsesHeaders: Record<string, string> = {
      ...headers,
      'User-Agent': 'codex_cli_rs/0.1.0',
      originator: 'codex_cli_rs',
      'OpenAI-Beta': 'responses=experimental',
    };

    const doResponsesFetch = (stream: boolean) =>
      providerFetch(responsesUrl, {
        method: 'POST',
        signal,
        headers: responsesHeaders,
        body: JSON.stringify({
          model: body.modelId,
          instructions: systemInstruction,
          input: messagesWithoutSystem,
          store: false,
          stream,
        }),
      });

    let respUpstream = await doResponsesFetch(true);
    if (
      !respUpstream.ok &&
      (respUpstream.status === 400 ||
        respUpstream.status === 405 ||
        respUpstream.status === 422 ||
        respUpstream.status === 501)
    ) {
      respUpstream = await doResponsesFetch(false);
    }

    if (!respUpstream.ok) {
      const errText = await respUpstream.text();
      throw new Error(`API Провайдера (${respUpstream.status}): ${errText.slice(0, 240)}`);
    }

    const respContentType = (respUpstream.headers.get('content-type') || '').toLowerCase();

    // Non-streaming JSON response from /v1/responses
    if (!respContentType.includes('text/event-stream') || !respUpstream.body) {
      const data = (await respUpstream.json()) as unknown;
      const extracted = extractResponsesApiPayload(data);
      if (extracted.errorMessage && !extracted.rawContent) {
        throw new Error(`API Провайдера: ${extracted.errorMessage.slice(0, 240)}`);
      }
      if (!extracted.rawContent) {
        throw new Error('Модель вернула пустой ответ.');
      }

      const stripped = stripThinkTags(extracted.rawContent);
      const thinkingText = [extracted.reasoningText, stripped.thinking]
        .filter(Boolean)
        .join('\n\n')
        .trim();

      const result = isPremiereXmlMode
        ? buildPremiereXmlResultFromText(stripped.content, body.prompt, body.outputName)
        : isTxtMode
          ? buildTxtResultFromText(stripped.content, body.prompt, body.outputName)
          : isMarkdownMode
            ? buildMarkdownResultFromText(stripped.content, body.prompt, body.outputName)
            : extractGeneratedResult(stripped.content, {
              prompt: body.prompt,
              linkedAudio: body.linkedAudio,
              scriptChunks: body.scriptChunks,
              isNewScene: !body.currentCode,
            });
      const usage: TokenUsage = {
        prompt_tokens: extracted.usage.inputTokens,
        completion_tokens:
          extracted.usage.outputTokens > 0
            ? extracted.usage.outputTokens
            : Math.round(extracted.rawContent.length / 3.5),
        cached_tokens: extracted.usage.cachedTokens,
      };
      const elapsedSec = Math.max(0.1, Number(((Date.now() - startTime) / 1000).toFixed(1)));
      const tokensPerSec =
        usage.completion_tokens > 0 ? Number((usage.completion_tokens / elapsedSec).toFixed(1)) : 0;

      return {
        result,
        usage,
        thinkingText,
        telemetry: {
          promptTokens: usage.prompt_tokens,
          completionTokens: usage.completion_tokens,
          tokensPerSec,
          elapsedSec,
          stage: 'Готово',
        },
      };
    }

    // Streaming SSE response from /v1/responses
    const reader = respUpstream.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let sseBuffer = '';
    let receivedDeltaText = false;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      sseBuffer += decoder.decode(value, { stream: true });

      const lines = sseBuffer.split(/\r?\n/);
      sseBuffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || !line.startsWith('data:')) continue;
        const dataStr = line.slice(5).trim();
        if (!dataStr || dataStr === '[DONE]') continue;

        let chunk: Record<string, unknown>;
        try {
          chunk = JSON.parse(dataStr) as Record<string, unknown>;
        } catch {
          continue;
        }

        const eventType = typeof chunk.type === 'string' ? chunk.type : '';

        if (eventType === 'response.failed' || eventType === 'error') {
          const payload = extractResponsesApiPayload(chunk);
          throw new Error(
            `API Провайдера: ${(payload.errorMessage || 'Ошибка потокового ответа Responses API').slice(0, 240)}`
          );
        }

        if (eventType === 'response.output_text.delta' && typeof chunk.delta === 'string' && chunk.delta) {
          receivedDeltaText = true;
          processContentChunk(chunk.delta);
          emitSnapshot(false);
          continue;
        }

        if (eventType === 'response.content_part.delta') {
          const deltaObj = chunk.delta as string | { text?: unknown } | undefined;
          const deltaText =
            typeof deltaObj === 'string'
              ? deltaObj
              : deltaObj && typeof deltaObj.text === 'string'
                ? deltaObj.text
                : '';
          if (deltaText) {
            receivedDeltaText = true;
            processContentChunk(deltaText);
            emitSnapshot(false);
          }
          continue;
        }

        if (
          (eventType === 'response.reasoning_summary_text.delta' ||
            eventType === 'response.reasoning_text.delta' ||
            eventType === 'response.reasoning.delta') &&
          typeof chunk.delta === 'string' &&
          chunk.delta
        ) {
          thinkingBuffer += chunk.delta;
          emitSnapshot(false);
          continue;
        }

        if (eventType === 'response.output_text.done' && typeof chunk.text === 'string' && chunk.text) {
          if (!receivedDeltaText && !contentBuffer && !tagBuffer) {
            processContentChunk(chunk.text);
            emitSnapshot(false);
          }
          continue;
        }

        if (eventType === 'response.completed' || eventType === 'response.done') {
          const payload = extractResponsesApiPayload(chunk);
          if (payload.usage.inputTokens > 0) usagePrompt = payload.usage.inputTokens;
          if (payload.usage.outputTokens > 0) usageCompletion = payload.usage.outputTokens;
          if (payload.usage.cachedTokens > 0) usageCached = payload.usage.cachedTokens;
          if (payload.reasoningText && !thinkingBuffer) {
            thinkingBuffer = payload.reasoningText;
          }
          if (!receivedDeltaText && !contentBuffer && !tagBuffer && payload.rawContent) {
            processContentChunk(payload.rawContent);
            emitSnapshot(false);
          }
          continue;
        }

        // Defensive fallback if proxy emits chat.completion-style delta over /responses
        const choices = chunk.choices as
          | Array<{ delta?: { content?: unknown; reasoning_content?: unknown; reasoning?: unknown } }>
          | undefined;
        const delta = choices?.[0]?.delta;
        if (delta) {
          const reason = delta.reasoning_content ?? delta.reasoning;
          if (typeof reason === 'string' && reason) {
            thinkingBuffer += reason;
          }
          if (typeof delta.content === 'string' && delta.content) {
            receivedDeltaText = true;
            processContentChunk(delta.content);
          }
          emitSnapshot(false);
        }
      }
    }

    return finalizeStreamedResult();
  };

  if (isResponsesApiPreferredUrl(base)) {
    return runResponsesApiFlow();
  }

  const doFetch = (opts: { stream: boolean; includeUsage: boolean; jsonFormat: boolean }) =>
    providerFetch(chatCompletionsUrl, {
      method: 'POST',
      signal,
      headers,
      body: JSON.stringify({
        model: body.modelId,
        messages: messagesPayload,
        temperature: 0.7,
        ...(opts.stream ? { stream: true } : {}),
        ...(opts.stream && opts.includeUsage ? { stream_options: { include_usage: true } } : {}),
        ...(opts.jsonFormat ? { response_format: { type: 'json_object' } } : {}),
      }),
    });

  const checkChatCompletionsDisabled = async (resCandidate: Response): Promise<boolean> => {
    if (resCandidate.status !== 400) return false;
    try {
      const errTextPeek = await resCandidate.clone().text();
      return isChatCompletionsDisabledError(resCandidate.status, errTextPeek);
    } catch {
      return false;
    }
  };

  let upstream = await doFetch({ stream: true, includeUsage: true, jsonFormat: !isPlainFileOutput });
  if (await checkChatCompletionsDisabled(upstream)) {
    return runResponsesApiFlow();
  }
  if (!upstream.ok && (upstream.status === 400 || upstream.status === 422)) {
    upstream = await doFetch({ stream: true, includeUsage: false, jsonFormat: !isPlainFileOutput });
    if (await checkChatCompletionsDisabled(upstream)) {
      return runResponsesApiFlow();
    }
  }
  if (!upstream.ok && (upstream.status === 400 || upstream.status === 422)) {
    upstream = await doFetch({ stream: true, includeUsage: false, jsonFormat: false });
    if (await checkChatCompletionsDisabled(upstream)) {
      return runResponsesApiFlow();
    }
  }
  if (!upstream.ok && (upstream.status === 400 || upstream.status === 405 || upstream.status === 422)) {
    upstream = await doFetch({ stream: false, includeUsage: false, jsonFormat: false });
    if (await checkChatCompletionsDisabled(upstream)) {
      return runResponsesApiFlow();
    }
  }

  if (!upstream.ok) {
    const errText = await upstream.text();
    if (isChatCompletionsDisabledError(upstream.status, errText)) {
      return runResponsesApiFlow();
    }
    throw new Error(`API Провайдера (${upstream.status}): ${errText.slice(0, 240)}`);
  }

  const contentType = (upstream.headers.get('content-type') || '').toLowerCase();

  // Fallback path: upstream returned non-streaming JSON
  if (!contentType.includes('text/event-stream') || !upstream.body) {
    const data = (await upstream.json()) as {
      choices?: Array<{
        message?: { content?: string; reasoning_content?: string; reasoning?: string };
      }>;
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        cached_tokens?: number;
        prompt_tokens_details?: { cached_tokens?: number };
      };
    };

    const msg = data.choices?.[0]?.message;
    const rawContent = msg?.content || '';
    if (!rawContent) {
      throw new Error('Модель вернула пустой ответ.');
    }

    const stripped = stripThinkTags(rawContent);
    const thinkingText = [msg?.reasoning_content, msg?.reasoning, stripped.thinking]
      .filter(Boolean)
      .join('\n\n')
      .trim();

    const result = isPremiereXmlMode
      ? buildPremiereXmlResultFromText(stripped.content, body.prompt, body.outputName)
      : isTxtMode
        ? buildTxtResultFromText(stripped.content, body.prompt, body.outputName)
        : isMarkdownMode
          ? buildMarkdownResultFromText(stripped.content, body.prompt, body.outputName)
          : extractGeneratedResult(stripped.content, {
            prompt: body.prompt,
            linkedAudio: body.linkedAudio,
            scriptChunks: body.scriptChunks,
            isNewScene: !body.currentCode,
          });
    const usage: TokenUsage = {
      prompt_tokens: data.usage?.prompt_tokens ?? 0,
      completion_tokens: data.usage?.completion_tokens ?? Math.round(rawContent.length / 3.5),
      cached_tokens:
        data.usage?.prompt_tokens_details?.cached_tokens ?? data.usage?.cached_tokens ?? 0,
    };
    const elapsedSec = Math.max(0.1, Number(((Date.now() - startTime) / 1000).toFixed(1)));
    const tokensPerSec =
      usage.completion_tokens > 0 ? Number((usage.completion_tokens / elapsedSec).toFixed(1)) : 0;

    return {
      result,
      usage,
      thinkingText,
      telemetry: {
        promptTokens: usage.prompt_tokens,
        completionTokens: usage.completion_tokens,
        tokensPerSec,
        elapsedSec,
        stage: 'Готово',
      },
    };
  }

  // Streaming SSE path
  const reader = upstream.body.getReader();
  const decoder = new TextDecoder('utf-8');

  let sseBuffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    sseBuffer += decoder.decode(value, { stream: true });

    const lines = sseBuffer.split(/\r?\n/);
    sseBuffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || !line.startsWith('data:')) continue;
      const dataStr = line.slice(5).trim();
      if (dataStr === '[DONE]') continue;

      try {
        const chunk = JSON.parse(dataStr) as {
          choices?: Array<{
            delta?: {
              content?: string;
              reasoning_content?: string;
              reasoning?: string;
            };
          }>;
          usage?: {
            prompt_tokens?: number;
            completion_tokens?: number;
            cached_tokens?: number;
            prompt_tokens_details?: { cached_tokens?: number };
          };
        };

        if (chunk.usage) {
          if (typeof chunk.usage.prompt_tokens === 'number') {
            usagePrompt = chunk.usage.prompt_tokens;
          }
          if (typeof chunk.usage.completion_tokens === 'number') {
            usageCompletion = chunk.usage.completion_tokens;
          }
          const cached =
            chunk.usage.prompt_tokens_details?.cached_tokens ?? chunk.usage.cached_tokens;
          if (typeof cached === 'number') {
            usageCached = cached;
          }
        }

        const delta = chunk.choices?.[0]?.delta;
        if (delta) {
          const reason = delta.reasoning_content ?? delta.reasoning;
          if (typeof reason === 'string' && reason) {
            thinkingBuffer += reason;
          }
          if (typeof delta.content === 'string' && delta.content) {
            processContentChunk(delta.content);
          }
          emitSnapshot(false);
        }
      } catch {
        // Ignore partial or malformed keep-alive chunk
      }
    }
  }

  return finalizeStreamedResult();
}

// ============================================================================
//  Headless HTML-scene renderer (Chrome DevTools Protocol -> ffmpeg)
//
//  Renders a generated HTML/GSAP/CSS scene frame-by-frame:
//    1. locate a Chromium browser (Chrome / Edge) — also Puppeteer caches
//    2. launch it headless with remote debugging on a free localhost port
//    3. set the device metrics to the scene's exact pixel size
//    4. for each frame, scrub the scene clock and capture a JPEG
//    5. stream the frames into ffmpeg (image2pipe) to produce an .mp4
//
//  CDP is spoken over Node's built-in WebSocket, so no extra dependency is
//  needed (no Puppeteer / Playwright install).
// ============================================================================

interface BrowserInfo {
  path: string;
  label: string;
}

/**
 * Finds every installed Chromium-based browser, best candidate first.
 *
 * Chrome is listed before Edge on purpose: when Chrome refuses to start — a
 * bare `spawn EPERM` is common on locked-down Windows setups — the renderer
 * walks this whole list and falls back to Edge on its own.
 */
function resolveBrowserCandidates(): BrowserInfo[] {
  const envOverride = (process.env.CHROME_PATH || process.env.BROWSER_PATH || '').trim();
  const candidates: Array<{ p: string; label: string }> = [];
  if (envOverride) candidates.push({ p: envOverride, label: 'CHROME_PATH' });

  const win = process.platform === 'win32';
  if (win) {
    const pf = process.env['ProgramFiles'] || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const local = process.env['LOCALAPPDATA'] || '';
    for (const [p, label] of [
      [path.join(pf, 'Google\\Chrome\\Application\\chrome.exe'), 'Google Chrome'],
      [path.join(pf86, 'Google\\Chrome\\Application\\chrome.exe'), 'Google Chrome'],
      [local ? path.join(local, 'Google\\Chrome\\Application\\chrome.exe') : '', 'Google Chrome'],
      [path.join(pf86, 'Microsoft\\Edge\\Application\\msedge.exe'), 'Microsoft Edge'],
      [path.join(pf, 'Microsoft\\Edge\\Application\\msedge.exe'), 'Microsoft Edge'],
      [local ? path.join(local, 'Microsoft\\Edge\\Application\\msedge.exe') : '', 'Microsoft Edge'],
    ] as Array<[string, string]>) {
      if (p) candidates.push({ p, label });
    }
  } else {
    for (const [p, label] of [
      ['/usr/bin/google-chrome', 'Google Chrome'],
      ['/usr/bin/chromium', 'Chromium'],
      ['/usr/bin/chromium-browser', 'Chromium'],
      ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'Google Chrome'],
      ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', 'Microsoft Edge'],
    ] as Array<[string, string]>) {
      if (fs.existsSync(p)) candidates.push({ p, label });
    }
  }

  // Puppeteer / Playwright cached downloads (shared mac/linux/windows layout).
  const home = os.homedir();
  const cacheRoots = [
    path.join(home, '.cache', 'puppeteer', 'chrome'),
    path.join(home, '.cache', 'ms-playwright'),
    path.join(home, 'AppData', 'Local', 'ms-playwright'),
  ];
  const exeNames = win ? ['chrome.exe', 'msedge.exe'] : ['chrome', 'chromium', 'headless_shell'];
  for (const root of cacheRoots) {
    try {
      if (!fs.existsSync(root)) continue;
      const stack = [root];
      let guard = 0;
      while (stack.length > 0 && guard++ < 500) {
        const dir = stack.pop()!;
        let entries: fs.Dirent[] = [];
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
        for (const e of entries) {
          const full = path.join(dir, e.name);
          if (e.isDirectory()) stack.push(full);
          else if (exeNames.includes(e.name.toLowerCase())) {
            candidates.push({ p: full, label: 'Puppeteer/Playwright download' });
          }
        }
      }
    } catch {
      // ignore unreadable cache dirs
    }
  }

  const nonWin = [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ];
  for (const p of nonWin) candidates.push({ p, label: path.basename(p) });

  const resolved: BrowserInfo[] = [];
  const seen = new Set<string>();
  for (const c of candidates) {
    try {
      if (!c.p || !fs.existsSync(c.p) || !fs.statSync(c.p).isFile()) continue;
      const key = c.p.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      resolved.push({ path: c.p, label: c.label });
    } catch {
      // keep looking
    }
  }
  return resolved;
}

/** Asks the OS for a free localhost TCP port. */
function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => (port ? resolve(port) : reject(new Error('no free port'))));
    });
  });
}

/** Fetches the DevTools endpoint JSON (uses the built-in fetch). */
async function httpGetJson(url: string, timeoutMs = 2000): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/** Kills a spawned process and all of its descendants (critical for Chromium on Windows). */
function killProcessTree(proc: ReturnType<typeof spawn> | null | undefined): void {
  if (!proc || proc.exitCode !== null) return;
  const pid = proc.pid;
  if (process.platform === 'win32' && typeof pid === 'number' && pid > 0) {
    try {
      const killer = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
      killer.on('error', () => {
        try { proc.kill(); } catch {}
      });
      return;
    } catch {
      // fall through
    }
  }
  try { proc.kill('SIGTERM'); } catch {}
}

/** Kills a process tree by pid (Windows) or the process itself. */
function killPidTree(pid: number | null | undefined): void {
  if (process.platform !== 'win32' || typeof pid !== 'number' || pid <= 0) return;
  try {
    const killer = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    });
    killer.on('error', () => {});
  } catch {
    // best effort
  }
}

/** Minimal CDP client over the built-in WebSocket with per-command timeouts. */
class CdpClient {
  private ws: WebSocket;
  private nextId = 1;
  private pending = new Map<
    number,
    { resolve: (v: any) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }
  >();
  private listeners = new Set<(method: string, params: any) => void>();

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', (ev: MessageEvent) => {
      let msg: any;
      try { msg = JSON.parse(String(ev.data)); } catch { return; }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject, timer } = this.pending.get(msg.id)!;
        clearTimeout(timer);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method) {
        for (const l of this.listeners) l(msg.method, msg.params);
      }
    });
    const failAll = (reason: string) => {
      for (const [, entry] of this.pending) {
        clearTimeout(entry.timer);
        entry.reject(new Error(reason));
      }
      this.pending.clear();
    };
    ws.addEventListener('close', () => failAll('CDP connection closed'));
    ws.addEventListener('error', () => failAll('CDP websocket error'));
  }

  static connect(wsUrl: string, timeoutMs = 10000): Promise<CdpClient> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      const timer = setTimeout(() => {
        try { ws.close(); } catch {}
        reject(new Error('CDP websocket timeout'));
      }, timeoutMs);
      ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolve(new CdpClient(ws));
      });
      ws.addEventListener('error', () => {
        clearTimeout(timer);
        reject(new Error('CDP websocket error'));
      });
    });
  }

  onEvent(fn: (method: string, params: any) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  send(
    method: string,
    params?: Record<string, unknown>,
    sessionId?: string,
    timeoutMs = 20000
  ): Promise<any> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP command timeout: ${method}`));
        }
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      const payload: Record<string, unknown> = { id, method, params: params || {} };
      if (sessionId) payload.sessionId = sessionId;
      try {
        this.ws.send(JSON.stringify(payload));
      } catch (e) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(e as Error);
      }
    });
  }

  close(): void {
    try { this.ws.close(); } catch {}
  }
}

/** Reads the port Chrome picked when launched with --remote-debugging-port=0. */
function readDevToolsActivePort(profileDir: string): { port: number; wsPath: string } | null {
  try {
    const file = path.join(profileDir, 'DevToolsActivePort');
    if (!fs.existsSync(file)) return null;
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    const port = Number((lines[0] || '').trim());
    if (!Number.isFinite(port) || port <= 0) return null;
    return { port, wsPath: (lines[1] || '').trim() };
  } catch {
    return null;
  }
}

/**
 * Arguments every headless render browser gets.
 *
 * `--no-sandbox` / `--disable-setuid-sandbox` are what stop Windows from
 * refusing the renderer's IPC (the mojo named-pipe "Access is denied" failure),
 * and an *unique* `--user-data-dir` keeps this background browser from
 * colliding with the Chrome/Edge window the studio is already open in — a
 * second launch against the same profile would just hand off to the running
 * instance and never expose a DevTools endpoint.
 */
function buildHeadlessArgs(opts: {
  debugPort: number | 0;
  profileDir: string;
}): string[] {
  return [
    '--headless=new',
    `--remote-debugging-port=${opts.debugPort}`,
    `--user-data-dir=${opts.profileDir}`,
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-gpu',
    '--disable-gpu-sandbox',
    '--disable-dev-shm-usage',
    '--no-first-run',
    '--no-default-browser-check',
    '--hide-scrollbars',
    '--mute-audio',
    '--disable-extensions',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--allow-file-access-from-files',
    '--autoplay-policy=no-user-gesture-required',
    '--force-device-scale-factor=1',
    '--window-size=1280,720',
    'about:blank',
  ];
}

/**
 * Strategies used to create the browser process, most reliable first.
 *
 * A bare `spawn(chrome.exe, …)` can occasionally fail with `EPERM` on restricted
 * Windows setups, so a `cmd.exe /d /s /c` fallback (with `shell: false` and
 * `windowsVerbatimArguments: true`) is tried after direct spawn, with
 * `windowsHide: true` so no console window flashes on screen.
 */
type LaunchStrategy = {
  label: string;
  build(
    exe: string,
    browserArgs: string[]
  ): { command: string; args: string[]; shell: boolean; windowsVerbatimArguments?: boolean };
};

/** Quotes one command-line token for cmd.exe (only when it needs it). */
function quoteForShell(token: string): string {
  return /[\s"^&|<>]/.test(token) ? `"${token.replace(/"/g, '""')}"` : token;
}

const LAUNCH_STRATEGIES: LaunchStrategy[] = [
  {
    label: 'прямой spawn',
    build: (exe, browserArgs) => ({ command: exe, args: browserArgs, shell: false }),
  },
  ...(process.platform === 'win32'
    ? [
        {
          label: 'cmd.exe /c',
          build: (exe: string, browserArgs: string[]) => ({
            command: 'cmd.exe',
            args: [
              '/d',
              '/s',
              '/c',
              `"${[quoteForShell(exe), ...browserArgs.map(quoteForShell)].join(' ')}"`,
            ],
            shell: false,
            windowsVerbatimArguments: true,
          }),
        } satisfies LaunchStrategy,
      ]
    : []),
];

/**
 * Builds the `spawn()` options for one launch.
 *
 * stderr is deliberately redirected into a real file instead of `'pipe'`:
 * creating a pipe requires a named-pipe handle, which restricted Windows
 * environments refuse with `EPERM` — and that failure happens synchronously
 * inside `spawn()`, so the browser never even starts. A file handle works
 * everywhere and keeps the crash output readable afterwards.
 */
function buildLaunchSpawnOptions(stderrPath: string): {
  options: import('child_process').SpawnOptions;
  close: () => void;
} {
  let fd: number | null = null;
  try {
    fd = fs.openSync(stderrPath, 'w');
  } catch {
    fd = null;
  }
  const options: import('child_process').SpawnOptions = {
    stdio: fd === null ? 'ignore' : ['ignore', 'ignore', fd],
    windowsHide: true,
    detached: false,
  };
  return {
    options,
    close: () => {
      if (fd !== null) {
        try { fs.closeSync(fd); } catch {}
      }
    },
  };
}

/**
 * Optional Chromium drivers. When `puppeteer`/`playwright` happens to be
 * installed we prefer asking it for its own bundled browser, because that copy
 * is known to work with the installed driver version. They are NOT required:
 * the CDP path below works with a system Chrome/Edge and zero extra packages.
 */
async function resolveDriverBrowserPath(): Promise<BrowserInfo | null> {
  for (const pkg of ['puppeteer', 'puppeteer-core', 'playwright', 'playwright-core']) {
    try {
      const mod: any = await import(/* @vite-ignore */ pkg);
      const exec: string | undefined =
        (typeof mod?.executablePath === 'function' ? mod.executablePath() : undefined) ||
        (typeof mod?.default?.executablePath === 'function' ? mod.default.executablePath() : undefined) ||
        (typeof mod?.chromium?.executablePath === 'function' ? mod.chromium.executablePath() : undefined) ||
        (typeof mod?.default?.chromium?.executablePath === 'function'
          ? mod.default.chromium.executablePath()
          : undefined);
      if (exec && fs.existsSync(exec)) {
        return { path: exec, label: `${pkg} (собственный Chromium)` };
      }
    } catch {
      // Package not installed — that is the normal case and costs nothing.
    }
  }
  return null;
}

/** One launch attempt; resolves with a live CDP client or with a real reason. */
async function tryLaunchHeadless(
  browser: BrowserInfo,
  profileDir: string,
  autoPort: boolean,
  strategy: LaunchStrategy
): Promise<{ ok: true; child: ReturnType<typeof spawn>; cdp: CdpClient; port: number } | { ok: false; error: string }> {
  // A fresh profile per attempt: reusing one after a failed start would make
  // the second attempt inherit the first one's broken state.
  const attemptProfile = fs.mkdtempSync(path.join(profileDir, 'p-'));
  const requestedPort = autoPort ? 0 : await findFreePort();
  const browserArgs = buildHeadlessArgs({ debugPort: requestedPort, profileDir: attemptProfile });
  const stderrPath = path.join(attemptProfile, 'browser-stderr.log');

  const readStderr = (): string => {
    try {
      return fs.readFileSync(stderrPath, 'utf8').slice(-4000);
    } catch {
      return '';
    }
  };

  let exited = false;
  let exitedAt = 0;
  let exitInfo = '';
  let spawnFailed = false;
  let child: ReturnType<typeof spawn> | null = null;
  const { command, args, shell, windowsVerbatimArguments } = strategy.build(browser.path, browserArgs);
  const spawnOptions = buildLaunchSpawnOptions(stderrPath);
  try {
    child = spawn(command, args, {
      ...spawnOptions.options,
      shell,
      ...(windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
    });
  } catch (e) {
    spawnOptions.close();
    return {
      ok: false,
      error: `[${strategy.label}] не удалось создать процесс: ${e instanceof Error ? e.message : String(e)}`,
    };
  }

  // The fd can be released as soon as the process owns the (inherited) handle.
  spawnOptions.close();

  child.on('error', (e: Error) => {
    exited = true;
    exitedAt = Date.now();
    spawnFailed = true;
    exitInfo = `spawn error: ${(e as NodeJS.ErrnoException).code || ''} ${e.message}`.trim();
  });
  child.on('exit', (code, signal) => {
    exited = true;
    exitedAt = Date.now();
    exitInfo = `процесс завершился (код ${code ?? '?'}${signal ? `, сигнал ${signal}` : ''})`;
  });

  // A wrapper (`cmd.exe` / the shell) can exit while the browser it started is
  // still alive, and a launcher can also report a non-zero code for a browser
  // that did come up. So an exit is not treated as fatal on its own: DevTools
  // is polled for a short grace period first.
  const EXIT_GRACE_MS = 3000;
  const isFatalStderr = (s: string): boolean =>
    /FATAL:|Check failed|not recognized as an internal or external command|is not recognized/i.test(s);

  const deadline = Date.now() + 30000;
  let port = requestedPort;
  while (Date.now() < deadline) {
    const stderr = readStderr();
    if (exited) {
      // A spawn error means no process ever existed; a crash signature means
      // the browser died on startup. Neither can recover by waiting.
      if (spawnFailed || isFatalStderr(stderr) || Date.now() - exitedAt > EXIT_GRACE_MS) {
        killProcessTree(child);
        const hint =
          /Access is denied|platform_channel|mojo/i.test(stderr)
            ? ' Похоже, системе запрещён IPC-канал браузера: помогите флагами --no-sandbox либо запустите студию от имени пользователя с обычными правами.'
            : '';
        return {
          ok: false,
          error: `[${strategy.label}] ${exitInfo}${hint}${stderr ? ` :: ${stderr.slice(-500)}` : ''}`,
        };
      }
    }

    await new Promise((r) => setTimeout(r, 250));

    // With --remote-debugging-port=0 Chrome publishes the real port in the
    // profile's DevToolsActivePort file.
    if (autoPort) {
      const active = readDevToolsActivePort(attemptProfile);
      if (active) port = active.port;
    }
    if (!port) continue;

    try {
      const ver = (await httpGetJson(`http://127.0.0.1:${port}/json/version`)) as {
        webSocketDebuggerUrl?: string;
      };
      if (ver?.webSocketDebuggerUrl) {
        const cdp = await CdpClient.connect(ver.webSocketDebuggerUrl);
        return { ok: true, child, cdp, port };
      }
    } catch (e) {
      // Keep polling until the deadline: the endpoint is often up before the
      // first successful fetch after a cold start.
      if (/ENOENT|EACCES/i.test(e instanceof Error ? e.message : '')) {
        killProcessTree(child);
        return { ok: false, error: `[${strategy.label}] ${e instanceof Error ? e.message : String(e)}` };
      }
    }
  }

  killProcessTree(child);
  return {
    ok: false,
    error: `[${strategy.label}] DevTools не ответил за 30 с${readStderr() ? ` :: ${readStderr().slice(-500)}` : ''}`,
  };
}

/**
 * Launches the browser and waits for its DevTools endpoint.
 *
 * Walks every installed Chromium (Chrome first, then Edge), and for each one
 * walks the launch strategies above, then the port modes. A `spawn EPERM` on
 * Chrome therefore no longer ends the render: the next combination is tried,
 * and Edge usually comes up without complaint.
 */
async function launchHeadlessBrowser(
  browsers: BrowserInfo[],
  profileDir: string
): Promise<{ child: ReturnType<typeof spawn>; cdp: CdpClient; port: number; browser: BrowserInfo }> {
  if (!fs.existsSync(profileDir)) fs.mkdirSync(profileDir, { recursive: true });

  const portModes: Array<{ label: string; autoPort: boolean }> = [
    { label: 'фиксированный отладочный порт', autoPort: false },
    { label: 'авто-порт (--remote-debugging-port=0)', autoPort: true },
  ];

  const failures: string[] = [];
  for (const browser of browsers) {
    for (const strategy of LAUNCH_STRATEGIES) {
      for (const mode of portModes) {
        const result = await tryLaunchHeadless(browser, profileDir, mode.autoPort, strategy);
        if (result.ok) {
          console.log(
            `[render] headless-браузер запущен (${browser.label} · запуск ${strategy.label} · ${mode.label} · порт ${result.port})`
          );
          return { child: result.child, cdp: result.cdp, port: result.port, browser };
        }
        failures.push(`${browser.label} · ${strategy.label} · ${mode.label}: ${result.error}`);
      }
    }
  }

  throw new Error(
    `Не удалось запустить headless-браузер. Перебраны все варианты: ${failures.join(' | ')}. ` +
      'Проверьте, что Chrome или Edge запускается вручную, и при необходимости задайте путь в переменной CHROME_PATH.'
  );
}

/**
 * Injected before any scene script runs.
 *
 * Scenes produced by the studio normally use GSAP or CSS/Web-Animations. To
 * capture a deterministic frame we must be able to freeze and scrub the clock:
 *   - `window.__setTime(sec)` is honoured when the scene defines it
 *   - otherwise GSAP's global timeline is paused and seeked
 *   - otherwise every Web Animation is paused and seeked
 * `window.__renderReady` lets the host wait until fonts/assets settled.
 */
const RENDER_BRIDGE_SCRIPT = `
(function () {
  window.__renderReady = false;
  window.__virtualRenderTimeSec = 0;

  // Capture any scene-generated Web Audio API SFX into an OfflineAudioContext so they
  // can be rendered synchronously alongside frames and muxed into the final MP4.
  var capturedOfflineCtx = null;
  var sfxNodeCount = 0;
  var NativeOfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  var NativeAudioCtx = window.AudioContext || window.webkitAudioContext;

  function ensureCapturedOfflineCtx() {
    if (capturedOfflineCtx) return capturedOfflineCtx;
    if (!NativeOfflineCtx) return null;
    var targetSec = Math.max(
      Number(window.__renderTargetDurationSec) || 15,
      Number(window.__sceneDuration) || 0,
      30
    );
    targetSec = Math.min(120, Math.max(1, targetSec));
    capturedOfflineCtx = new NativeOfflineCtx(2, Math.ceil(targetSec * 44100), 44100);
    return capturedOfflineCtx;
  }

  function createVirtualAudioContext() {
    var offline = ensureCapturedOfflineCtx();
    if (!offline) {
      return NativeAudioCtx ? new NativeAudioCtx() : null;
    }
    var origCreateOsc = offline.createOscillator ? offline.createOscillator.bind(offline) : null;
    var origCreateBuf = offline.createBufferSource ? offline.createBufferSource.bind(offline) : null;
    var wrapNodeStart = function (node) {
      if (node && typeof node.start === 'function') {
        var origStart = node.start.bind(node);
        node.start = function () {
          sfxNodeCount++;
          if (arguments.length === 0 || arguments[0] === undefined) {
            return origStart(window.__virtualRenderTimeSec || 0);
          }
          return origStart.apply(node, arguments);
        };
      }
      return node;
    };

    var wrapper = {
      sampleRate: offline.sampleRate,
      destination: offline.destination,
      listener: offline.listener,
      get currentTime() {
        return Number(window.__virtualRenderTimeSec) || 0;
      },
      get state() {
        return 'running';
      },
      resume: function () { return Promise.resolve(); },
      suspend: function () { return Promise.resolve(); },
      close: function () { return Promise.resolve(); },
      createGain: function () { return offline.createGain(); },
      createBiquadFilter: function () { return offline.createBiquadFilter(); },
      createDelay: function (maxDelay) { return offline.createDelay(maxDelay); },
      createDynamicsCompressor: function () { return offline.createDynamicsCompressor(); },
      createStereoPanner: function () {
        return offline.createStereoPanner ? offline.createStereoPanner() : offline.createGain();
      },
      createPanner: function () { return offline.createPanner(); },
      createWaveShaper: function () { return offline.createWaveShaper(); },
      createConvolver: function () { return offline.createConvolver(); },
      createAnalyser: function () { return offline.createAnalyser(); },
      createChannelSplitter: function (n) { return offline.createChannelSplitter(n); },
      createChannelMerger: function (n) { return offline.createChannelMerger(n); },
      createPeriodicWave: function (r, i, c) { return offline.createPeriodicWave(r, i, c); },
      createBuffer: function (ch, len, sr) { return offline.createBuffer(ch, len, sr); },
      decodeAudioData: function (ab, ok, err) { return offline.decodeAudioData(ab, ok, err); },
      createOscillator: function () {
        sfxNodeCount++;
        return origCreateOsc ? wrapNodeStart(origCreateOsc()) : null;
      },
      createBufferSource: function () {
        sfxNodeCount++;
        return origCreateBuf ? wrapNodeStart(origCreateBuf()) : null;
      },
      createMediaElementSource: function () {
        return offline.createGain();
      },
      createConstantSource: function () {
        sfxNodeCount++;
        return offline.createConstantSource ? wrapNodeStart(offline.createConstantSource()) : offline.createGain();
      },
      addEventListener: function () {},
      removeEventListener: function () {}
    };
    return wrapper;
  }

  if (NativeOfflineCtx) {
    var ShimmedAudioContext = function () {
      return createVirtualAudioContext();
    };
    if (NativeAudioCtx && NativeAudioCtx.prototype) {
      ShimmedAudioContext.prototype = NativeAudioCtx.prototype;
    }
    window.AudioContext = ShimmedAudioContext;
    if ('webkitAudioContext' in window || NativeAudioCtx) {
      window.webkitAudioContext = ShimmedAudioContext;
    }
  }

  window.__exportCapturedSfxWav = function (maxDurationSec) {
    if (!capturedOfflineCtx || sfxNodeCount === 0) {
      return Promise.resolve(null);
    }
    return capturedOfflineCtx
      .startRendering()
      .then(function (rendered) {
        var sr = rendered.sampleRate || 44100;
        var channels = Math.min(2, rendered.numberOfChannels || 1);
        var limitSec = Number(maxDurationSec) > 0 ? Math.min(120, Number(maxDurationSec)) : rendered.duration;
        var totalSamples = Math.min(rendered.length, Math.max(1, Math.ceil(limitSec * sr)));
        var ch0 = rendered.getChannelData(0);
        var ch1 = channels > 1 ? rendered.getChannelData(1) : ch0;

        var peak = 0;
        for (var i = 0; i < totalSamples; i++) {
          var a0 = Math.abs(ch0[i]);
          var a1 = Math.abs(ch1[i]);
          if (a0 > peak) peak = a0;
          if (a1 > peak) peak = a1;
        }
        if (peak < 1e-5) return null;

        var dataBytes = totalSamples * 4;
        var buffer = new ArrayBuffer(44 + dataBytes);
        var view = new DataView(buffer);
        function writeStr(off, s) {
          for (var j = 0; j < s.length; j++) view.setUint8(off + j, s.charCodeAt(j));
        }
        writeStr(0, 'RIFF');
        view.setUint32(4, 36 + dataBytes, true);
        writeStr(8, 'WAVE');
        writeStr(12, 'fmt ');
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true);
        view.setUint16(22, 2, true);
        view.setUint32(24, sr, true);
        view.setUint32(28, sr * 4, true);
        view.setUint16(32, 4, true);
        view.setUint16(34, 16, true);
        writeStr(36, 'data');
        view.setUint32(40, dataBytes, true);

        var offset = 44;
        for (var k = 0; k < totalSamples; k++) {
          var l = Math.max(-1, Math.min(1, ch0[k]));
          var r = Math.max(-1, Math.min(1, ch1[k]));
          view.setInt16(offset, l < 0 ? l * 0x8000 : l * 0x7fff, true);
          view.setInt16(offset + 2, r < 0 ? r * 0x8000 : r * 0x7fff, true);
          offset += 4;
        }

        var bytes = new Uint8Array(buffer);
        var chunks = [];
        for (var pos = 0; pos < bytes.length; pos += 0x8000) {
          chunks.push(String.fromCharCode.apply(null, bytes.subarray(pos, pos + 0x8000)));
        }
        return {
          base64: btoa(chunks.join('')),
          durationSec: totalSamples / sr
        };
      })
      .catch(function () {
        return null;
      });
  };

  // The scene may declare its own length (window.__sceneDuration = 70.9). Keep
  // that declaration as a floor instead of clobbering it, so a scene with
  // endless tweens is not mistaken for a 0-second clip.
  var declaredDuration = 0;
  try {
    Object.defineProperty(window, '__sceneDuration', {
      configurable: true,
      enumerable: true,
      get: function () { return declaredDuration; },
      set: function (v) {
        var n = Number(v);
        if (isFinite(n) && n > declaredDuration) declaredDuration = n;
      }
    });
  } catch (e) {
    window.__sceneDuration = 0;
  }

  function collectAnimations() {
    try { return document.getAnimations ? document.getAnimations() : []; } catch (e) { return []; }
  }

  function collectMedia() {
    try { return document.querySelectorAll('video, audio'); } catch (e) { return []; }
  }

  function pauseAllMedia() {
    var media = collectMedia();
    for (var i = 0; i < media.length; i++) {
      try { media[i].pause(); } catch (e) {}
    }
  }

  /** Freezes every <audio>/<video> at tSec (respecting data-start-sec / data-speed) so clocks stay deterministic. */
  function freezeMediaAt(tSec) {
    var media = collectMedia();
    for (var i = 0; i < media.length; i++) {
      try {
        var m = media[i];
        m.pause();
        var startAttr = m.getAttribute('data-start-sec') || m.getAttribute('data-trim-start');
        var speedAttr = m.getAttribute('data-speed') || m.getAttribute('data-trim-speed');
        var baseStart = startAttr !== null ? Number(startAttr) : Number(window.__videoTrimStartSec || 0);
        var mSpeed = speedAttr !== null ? Number(speedAttr) : Number(window.__videoTrimSpeed || 1);
        if (!isFinite(baseStart) || baseStart < 0) baseStart = 0;
        if (!isFinite(mSpeed) || mSpeed <= 0) mSpeed = 1;
        var targetTime = baseStart + Math.max(0, tSec) * mSpeed;
        var d = m.duration;
        m.currentTime = isFinite(d) && d > 0 ? Math.min(targetTime, Math.max(0, d - 0.02)) : targetTime;
      } catch (e) {}
    }
  }

  window.__awaitVideoSeek = function () {
    var vids = document.querySelectorAll('video');
    var waits = [];
    for (var i = 0; i < vids.length; i++) {
      (function (v) {
        if (v.seeking || v.readyState < 2) {
          waits.push(new Promise(function (res) {
            var done = false;
            var finish = function () {
              if (done) return;
              done = true;
              v.removeEventListener('seeked', finish);
              v.removeEventListener('canplay', finish);
              res(true);
            };
            v.addEventListener('seeked', finish, { once: true });
            v.addEventListener('canplay', finish, { once: true });
            setTimeout(finish, 1800);
          }));
        }
      })(vids[i]);
    }
    var p = waits.length > 0 ? Promise.all(waits) : Promise.resolve();
    return p.then(function () {
      return new Promise(function (resolve) {
        requestAnimationFrame(function () {
          requestAnimationFrame(function () { resolve(true); });
        });
      });
    });
  };

  window.__seekScene = function (tSec) {
    window.__virtualRenderTimeSec = Math.max(0, Number(tSec) || 0);
    // 0. Pause playing elements before seeking so clocks cannot drift.
    pauseAllMedia();

    // 1. Scene-provided hook wins (preserve whatever video.currentTime it sets).
    if (typeof window.__setTime === 'function') {
      try { window.__setTime(tSec); pauseAllMedia(); return 'hook'; } catch (e) {}
    }

    // 2. Scene-provided audio/timeline bridge (window.__sceneAudio.seek).
    var sceneAudio = window.__sceneAudio;
    if (sceneAudio && typeof sceneAudio.seek === 'function') {
      try { sceneAudio.seek(tSec); pauseAllMedia(); return 'sceneAudio'; } catch (e) {}
    }

    // 3. GSAP global timeline + any CSS/Web Animations running alongside it.
    var g = window.gsap;
    var usedGsap = false;
    if (g && g.globalTimeline) {
      try {
        g.globalTimeline.pause();
        g.globalTimeline.time(tSec, false);
        usedGsap = true;
      } catch (e) {}
    }

    // 4. Web Animations (CSS @keyframes / transitions included).
    var anims = collectAnimations();
    for (var i = 0; i < anims.length; i++) {
      try {
        anims[i].pause();
        anims[i].currentTime = tSec * 1000;
      } catch (e) {}
    }

    // Flush style/layout synchronously so Chromium captures the exact frame.
    try { if (document.body) void document.body.offsetHeight; } catch (e) {}
    freezeMediaAt(tSec);
    return (usedGsap ? 'gsap+' : '') + 'waapi:' + anims.length;
  };

  window.__measureSceneDuration = function () {
    var max = declaredDuration;
    var globals = [window.DUR, window.SCENE_DURATION, window.TOTAL_DURATION, window.VIDEO_DURATION];
    for (var gi = 0; gi < globals.length; gi++) {
      var gv = Number(globals[gi]);
      if (isFinite(gv) && gv > max && gv <= 120) max = gv;
    }

    try {
      var durEls = document.querySelectorAll('[data-duration]');
      for (var di = 0; di < durEls.length; di++) {
        var dv = Number(durEls[di].getAttribute('data-duration'));
        if (isFinite(dv) && dv > max && dv <= 120) max = dv;
      }
    } catch (e0) {}

    var g = window.gsap;
    if (g && g.globalTimeline) {
      try {
        var d = g.globalTimeline.totalDuration();
        if (isFinite(d) && d > max && d <= 120) {
          max = d;
        } else if (typeof g.globalTimeline.getChildren === 'function') {
          // Walk individual tweens/timelines so a single repeat:-1 ambient pulse
          // never turns totalDuration() into Infinity and hides the real scene length.
          var children = g.globalTimeline.getChildren(true, true, true);
          for (var ci = 0; ci < children.length; ci++) {
            var ch = children[ci];
            if (!ch) continue;
            var rep = typeof ch.repeat === 'function' ? ch.repeat() : 0;
            var start = typeof ch.startTime === 'function' ? Number(ch.startTime()) : 0;
            var td = typeof ch.totalDuration === 'function' ? Number(ch.totalDuration()) : 0;
            var single = typeof ch.duration === 'function' ? Number(ch.duration()) : 0;
            var end = rep === -1 || !isFinite(td) || td > 120
              ? (isFinite(start) ? Math.max(0, start) : 0) + (isFinite(single) && single <= 120 ? single : 0)
              : (isFinite(start) ? Math.max(0, start) : 0) + td;
            if (isFinite(end) && end > max && end <= 120) max = end;
          }
        }
      } catch (e) {}
    }

    var anims = collectAnimations();
    for (var i = 0; i < anims.length; i++) {
      try {
        var e = anims[i].effect;
        var timing = e && e.getComputedTiming ? e.getComputedTiming() : null;
        if (!timing) continue;
        var end = isFinite(timing.endTime) && timing.endTime > 0 ? timing.endTime / 1000 : 0;
        if (end > max && end <= 120) {
          max = end;
        } else if (!isFinite(timing.endTime)) {
          var iterDur = Number(timing.duration);
          if (isFinite(iterDur) && iterDur > 0 && iterDur / 1000 <= 120) {
            max = Math.max(max, iterDur / 1000);
          }
        }
      } catch (e2) {}
    }

    var media = collectMedia();
    for (var j = 0; j < media.length; j++) {
      try {
        // Raw talking-head <video> duration must not stretch a trimmed/declared scene duration
        if (media[j].tagName === 'VIDEO' && (declaredDuration > 0 || window.__hasExplicitVideoTrim)) {
          continue;
        }
        var md = media[j].duration;
        if (isFinite(md) && md > max && md <= 120) max = md;
      } catch (e3) {}
    }
    declaredDuration = max;
    return max;
  };

  function ready() {
    window.__renderReady = true;
  }
  if (document.readyState === 'complete') setTimeout(ready, 60);
  else window.addEventListener('load', function () { setTimeout(ready, 60); }, { once: true });
  // Safety net: never block the host longer than 8s on a stubborn page.
  setTimeout(ready, 8000);
})();
`;

interface ResolvedAudioTrackInput {
  id: string;
  path: string;
  startSec: number;
  volume: number;
  durationSec: number;
}

interface SceneRenderOptions {
  html: string;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  outputPath: string;
  /** Legacy single audio track path (used only when audioTracks is empty). */
  audioInputPath: string | null;
  audioDurationSec?: number;
  /** Multi-track audio placements mixed with ffmpeg adelay + amix. */
  audioTracks?: ResolvedAudioTrackInput[];
  /** Optional sidechain ducking rules pairing a voice track ID with a music track ID. */
  duckingRules?: AudioDuckingRuleInput[];
  /** Custom volume (0..2) for embedded Web Audio SFX captured from scene HTML. */
  sfxVolume?: number;
  /** Optional trim / speed / mute applied by ffmpeg on the final output. */
  videoTrim?: VideoTrimInput;
  signal: AbortSignal;
  onRegisterProcess?: (killFn: () => void) => void;
  onProgress: (p: { percent: number; renderedFrames: number; totalFrames: number; stage: string }) => void;
}

/** Resolves a local studio binary (<APP_ROOT>/bin) before falling back to PATH. */
function resolveBundledOrSystemBinary(name: 'ffmpeg' | 'ffprobe', envVar: string): string {
  const override = (process.env[envVar] || '').trim();
  if (override && fs.existsSync(override)) return override;
  const exeName = process.platform === 'win32' ? `${name}.exe` : name;
  const candidates = [
    path.join(APP_ROOT, 'bin', exeName),
    path.join(process.cwd(), 'bin', exeName),
    path.join(DATA_DIR, 'bin', exeName),
    ...(process.platform !== 'win32'
      ? [path.join(APP_ROOT, 'bin', name), path.join(process.cwd(), 'bin', name)]
      : []),
  ];
  for (const cand of candidates) {
    try {
      if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
        return cand;
      }
    } catch {
      // ignore
    }
  }
  return name;
}

/** Resolves the ffmpeg binary, honouring FFMPEG_PATH and <APP_ROOT>/bin. */
function resolveFfmpegExecutable(): string {
  return resolveBundledOrSystemBinary('ffmpeg', 'FFMPEG_PATH');
}

/** Resolves the ffprobe binary, honouring FFPROBE_PATH and <APP_ROOT>/bin. */
function resolveFfprobeExecutable(): string {
  return resolveBundledOrSystemBinary('ffprobe', 'FFPROBE_PATH');
}

/** Confines media lookups to allowed studio directories or explicitly registered paths. */
function resolveConfinedMediaPath(source: PremiereSourceInput): string | null {
  const wsRoot = readWorkspaceFolderFromSavedState();
  const allowedDirs = [AUDIO_DIR, RENDERS_DIR, MEDIA_DIR, VIDEOS_DIR, IMAGES_DIR, FILES_DIR, DATA_DIR];
  if (wsRoot) {
    const resolvedWs = path.resolve(wsRoot);
    if (fs.existsSync(resolvedWs)) allowedDirs.push(resolvedWs);
  }
  const isAllowed = (candidate: string): string | null => {
    try {
      const resolved = path.resolve(candidate);
      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) return null;
      if (registeredMediaPaths.has(resolved)) return resolved;
      const inDir = allowedDirs.some((d) => {
        const rd = path.resolve(d);
        return resolved.startsWith(rd + path.sep);
      });
      return inDir ? resolved : null;
    } catch {
      return null;
    }
  };

  if (source.diskPath) {
    const ok = isAllowed(source.diskPath);
    if (ok) return ok;
  }

  if (source.workspaceRelPath) {
    const rel = source.workspaceRelPath.replace(/^[/\\]+/, '');
    if (wsRoot) {
      const ok = isAllowed(path.join(wsRoot, rel));
      if (ok) return ok;
    }
    const okData = isAllowed(path.join(DATA_DIR, rel));
    if (okData) return okData;
  }

  const urlCandidates = [source.mediaUrl, source.audioUrl].filter(
    (u): u is string => typeof u === 'string' && u.length > 0 && !u.startsWith('data:') && !u.startsWith('blob:')
  );
  for (const rawUrl of urlCandidates) {
    let pathname = rawUrl;
    let searchParams: URLSearchParams | null = null;
    try {
      const parsed = new URL(rawUrl, 'http://127.0.0.1');
      pathname = parsed.pathname;
      searchParams = parsed.searchParams;
    } catch {
      // keep raw
    }
    if (pathname === '/api/media' && searchParams?.get('path')) {
      const qPath = searchParams.get('path') || '';
      const ok = isAllowed(qPath);
      if (ok) return ok;
    }
    const mounts: Array<[string, string]> = [
      ['/api/audio/', AUDIO_DIR],
      ['/audio/', AUDIO_DIR],
      ['/api/renders/', RENDERS_DIR],
      ['/renders/', RENDERS_DIR],
      ['/api/media/', MEDIA_DIR],
      ['/media/', MEDIA_DIR],
      ['/api/videos/', VIDEOS_DIR],
      ['/videos/', VIDEOS_DIR],
      ['/api/images/', IMAGES_DIR],
      ['/api/files/', FILES_DIR],
      ['/files/', FILES_DIR],
    ];
    for (const [prefix, dir] of mounts) {
      if (pathname.startsWith(prefix)) {
        const rawSlice = pathname.slice(prefix.length);
        let relName = rawSlice;
        try {
          relName = decodeURIComponent(rawSlice);
        } catch {
          // keep raw slice if malformed percent-encoding
        }
        const ok = isAllowed(path.join(dir, relName));
        if (ok) return ok;
      }
    }
  }

  // Fallback by basename/stem in studio media & workspace folders
  const nonInlineUrl =
    (source.mediaUrl && !source.mediaUrl.startsWith('data:') && !source.mediaUrl.startsWith('blob:')
      ? source.mediaUrl
      : '') ||
    (source.audioUrl && !source.audioUrl.startsWith('data:') && !source.audioUrl.startsWith('blob:')
      ? source.audioUrl
      : '');
  const fallbackHint =
    source.diskPath || source.workspaceRelPath || nonInlineUrl || source.fileName || source.title || '';
  if (fallbackHint) {
    const recovered = findMediaByBasenameFallback(fallbackHint, wsRoot);
    if (recovered) {
      const ok = isAllowed(recovered);
      if (ok) return ok;
    }
  }

  return null;
}

function parseFpsFraction(raw?: string): number {
  if (!raw) return 0;
  const parts = raw.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return num / den;
    }
  }
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Probes media metadata strictly locally via ffprobe (with ffmpeg -i fallback). Never reads video bytes into LLM. */
function probeMediaMetadata(filePath: string, fallbackName?: string): Promise<ProbedMediaMetadata> {
  const fileName = fallbackName || path.basename(filePath);
  const fallbackWithFfmpeg = () =>
    new Promise<ProbedMediaMetadata>((resolve) => {
      let out = '';
      let settled = false;
      let child: ReturnType<typeof spawn> | null = null;
      const finish = (meta: ProbedMediaMetadata) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(meta);
      };
      const timer = setTimeout(() => {
        killProcessTree(child);
        finish({ fileName, width: 1920, height: 1080, fps: 30, durationSec: 0, hasVideo: false, hasAudio: false });
      }, 10000);
      try {
        child = spawn(resolveFfmpegExecutable(), ['-hide_banner', '-i', filePath], {
          stdio: ['ignore', 'ignore', 'pipe'],
          windowsHide: true,
        });
      } catch {
        finish({ fileName, width: 1920, height: 1080, fps: 30, durationSec: 0, hasVideo: false, hasAudio: false });
        return;
      }
      child.stderr?.on('data', (c: Buffer) => {
        out = (out + c.toString('utf8')).slice(-16000);
      });
      const done = () => {
        const durMatch = /Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(out);
        const durationSec = durMatch
          ? Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3])
          : 0;
        const videoMatch = /Stream\s+#\d+:\d+.*Video:[^\n]+/.exec(out);
        const hasVideo = Boolean(videoMatch);
        const hasAudio = /Stream\s+#\d+:\d+.*Audio:/i.test(out);
        let width = 1920;
        let height = 1080;
        let fps = 30;
        if (videoMatch) {
          const dimMatch = /\b(\d{2,5})x(\d{2,5})\b/.exec(videoMatch[0]);
          if (dimMatch) {
            width = Number(dimMatch[1]);
            height = Number(dimMatch[2]);
          }
          const fpsMatch = /(\d+(?:\.\d+)?)\s*fps\b/i.exec(videoMatch[0]);
          if (fpsMatch) fps = Number(fpsMatch[1]);
        }
        finish({ fileName, width, height, fps, durationSec, hasVideo, hasAudio });
      };
      child.on('error', () =>
        finish({ fileName, width: 1920, height: 1080, fps: 30, durationSec: 0, hasVideo: false, hasAudio: false })
      );
      child.on('close', done);
    });

  return new Promise<ProbedMediaMetadata>((resolve) => {
    let out = '';
    let settled = false;
    let child: ReturnType<typeof spawn> | null = null;
    const finish = (meta: ProbedMediaMetadata | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (meta) resolve(meta);
      else void fallbackWithFfmpeg().then(resolve);
    };
    const timer = setTimeout(() => {
      killProcessTree(child);
      finish(null);
    }, 10000);
    try {
      child = spawn(
        resolveFfprobeExecutable(),
        ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
        { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }
      );
    } catch {
      finish(null);
      return;
    }
    child.stdout?.on('data', (c: Buffer) => {
      out = (out + c.toString('utf8')).slice(-64000);
    });
    child.on('error', () => finish(null));
    child.on('close', (code) => {
      if (code !== 0 || !out.trim()) {
        finish(null);
        return;
      }
      try {
        const json = JSON.parse(out) as {
          format?: { duration?: string };
          streams?: Array<{
            codec_type?: string;
            width?: number;
            height?: number;
            r_frame_rate?: string;
            avg_frame_rate?: string;
            duration?: string;
          }>;
        };
        const streams = json.streams ?? [];
        const vStream = streams.find((s) => s.codec_type === 'video');
        const aStream = streams.find((s) => s.codec_type === 'audio');
        const durRaw = Number(json.format?.duration || vStream?.duration || aStream?.duration || 0);
        const fpsRaw = parseFpsFraction(vStream?.avg_frame_rate) || parseFpsFraction(vStream?.r_frame_rate) || 30;
        finish({
          fileName,
          width: vStream?.width || 1920,
          height: vStream?.height || 1080,
          fps: Number(fpsRaw.toFixed(3)),
          durationSec: Number.isFinite(durRaw) && durRaw > 0 ? durRaw : 0,
          hasVideo: Boolean(vStream),
          hasAudio: Boolean(aStream),
        });
      } catch {
        finish(null);
      }
    });
  });
}

/** Runs ffmpeg silencedetect locally and returns non-silent speech/action segments. */
function detectSpeechSegments(
  filePath: string,
  durationSec: number,
  noiseDb: number,
  minPauseSec: number
): Promise<Array<{ startSec: number; endSec: number }>> {
  const safeDb = Number.isFinite(noiseDb) ? Math.max(-60, Math.min(-5, noiseDb)) : -30;
  const safePause = Number.isFinite(minPauseSec) ? Math.max(0.1, Math.min(5, minPauseSec)) : 0.5;
  return new Promise((resolve, reject) => {
    let stderrBuf = '';
    let child: ReturnType<typeof spawn> | null = null;
    let settled = false;
    const finish = (err: Error | null, segs?: Array<{ startSec: number; endSec: number }>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve(segs ?? []);
    };
    const timer = setTimeout(() => {
      killProcessTree(child);
      finish(new Error('Превышено время анализа тишины ffmpeg.'));
    }, 60000);
    try {
      child = spawn(
        resolveFfmpegExecutable(),
        [
          '-hide_banner',
          '-i',
          filePath,
          '-af',
          `silencedetect=noise=${safeDb}dB:d=${safePause}`,
          '-f',
          'null',
          '-',
        ],
        { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true }
      );
    } catch (e) {
      finish(e as Error);
      return;
    }
    child.stderr?.on('data', (c: Buffer) => {
      stderrBuf += c.toString('utf8');
      if (stderrBuf.length > 200000) stderrBuf = stderrBuf.slice(-200000);
    });
    child.on('error', (e) => finish(e));
    child.on('close', () => {
      const silences: Array<{ start: number; end: number }> = [];
      let currentStart: number | null = null;
      const lines = stderrBuf.split(/\r?\n/);
      for (const line of lines) {
        const sm = /silence_start:\s*([0-9]+(?:\.[0-9]+)?)/.exec(line);
        if (sm) {
          currentStart = Number(sm[1]);
          continue;
        }
        const em = /silence_end:\s*([0-9]+(?:\.[0-9]+)?)/.exec(line);
        if (em && currentStart !== null) {
          const endVal = Number(em[1]);
          if (endVal > currentStart) silences.push({ start: currentStart, end: endVal });
          currentStart = null;
        }
      }
      if (currentStart !== null && durationSec > currentStart) {
        silences.push({ start: currentStart, end: durationSec });
      }
      const pad = 0.04;
      const kept: Array<{ startSec: number; endSec: number }> = [];
      let cursor = 0;
      for (const sil of silences) {
        const segEnd = Math.min(durationSec, sil.start + pad);
        if (segEnd - cursor >= 0.12) {
          kept.push({ startSec: Math.max(0, cursor), endSec: segEnd });
        }
        cursor = Math.max(cursor, sil.end - pad);
      }
      if (durationSec - cursor >= 0.12) {
        kept.push({ startSec: Math.max(0, cursor), endSec: durationSec });
      }
      if (kept.length === 0 && durationSec > 0) {
        kept.push({ startSec: 0, endSec: durationSec });
      }
      finish(null, kept);
    });
  });
}

/**
 * Runs `ffmpeg -af silencedetect=noise=-35dB:d=0.35 -f null -` and returns the
 * exact midpoint `(silence_start + silence_end) / 2` of every real pause >= minPauseSec.
 */
function detectSilenceMidpoints(
  filePath: string,
  durationSec: number,
  noiseDb = -35,
  minPauseSec = 0.35
): Promise<number[]> {
  const safeDb = Number.isFinite(noiseDb) ? Math.max(-60, Math.min(-5, noiseDb)) : -35;
  const safePause = Number.isFinite(minPauseSec) ? Math.max(0.15, Math.min(5, minPauseSec)) : 0.35;
  return new Promise((resolve, reject) => {
    let stderrBuf = '';
    let child: ReturnType<typeof spawn> | null = null;
    let settled = false;
    const finish = (err: Error | null, mids?: number[]) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve(mids ?? []);
    };
    const timer = setTimeout(() => {
      killProcessTree(child);
      finish(new Error('Превышено время анализа тишины ffmpeg.'));
    }, 60000);
    try {
      child = spawn(
        resolveFfmpegExecutable(),
        [
          '-hide_banner',
          '-i',
          filePath,
          '-af',
          `silencedetect=noise=${safeDb}dB:d=${safePause}`,
          '-f',
          'null',
          '-',
        ],
        { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true }
      );
    } catch (e) {
      finish(e as Error);
      return;
    }
    child.stderr?.on('data', (c: Buffer) => {
      stderrBuf += c.toString('utf8');
      if (stderrBuf.length > 200000) stderrBuf = stderrBuf.slice(-200000);
    });
    child.on('error', (e) => finish(e));
    child.on('close', () => {
      const midpoints: number[] = [];
      let currentStart: number | null = null;
      const lines = stderrBuf.split(/\r?\n/);
      for (const line of lines) {
        const sm = /silence_start:\s*([0-9]+(?:\.[0-9]+)?)/.exec(line);
        if (sm) {
          currentStart = Number(sm[1]);
          continue;
        }
        const em = /silence_end:\s*([0-9]+(?:\.[0-9]+)?)/.exec(line);
        if (em && currentStart !== null) {
          const endVal = Number(em[1]);
          if (endVal - currentStart >= safePause) {
            const mid = (currentStart + endVal) / 2;
            if (mid > 0.2 && mid < durationSec - 0.2) {
              midpoints.push(mid);
            }
          }
          currentStart = null;
        }
      }
      if (currentStart !== null && durationSec - currentStart >= safePause) {
        const mid = (currentStart + durationSec) / 2;
        if (mid > 0.2 && mid < durationSec - 0.2) {
          midpoints.push(mid);
        }
      }
      finish(null, midpoints);
    });
  });
}

/**
 * Reads a media file's duration in seconds using ffmpeg's stderr header
 * (no ffprobe dependency — the studio only requires ffmpeg to be installed).
 * Returns 0 when the duration cannot be determined.
 */
async function resolveMediaDurationSec(filePath: string): Promise<number> {
  return new Promise((resolve) => {
    let out = '';
    let settled = false;
    let child: ReturnType<typeof spawn> | null = null;
    const finish = (sec: number) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(sec);
    };
    const timer = setTimeout(() => {
      killProcessTree(child);
      finish(0);
    }, 10000);
    try {
      child = spawn(resolveFfmpegExecutable(), ['-hide_banner', '-i', filePath], {
        stdio: ['ignore', 'ignore', 'pipe'],
        windowsHide: true,
      });
    } catch {
      finish(0);
      return;
    }
    const done = () => {
      const m = /Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(out);
      if (!m) {
        finish(0);
        return;
      }
      finish(Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]));
    };
    child.stderr?.on('data', (c: Buffer) => {
      out = (out + c.toString('utf8')).slice(-8000);
    });
    child.on('error', () => finish(0));
    child.on('close', done);
  });
}

/**
 * Renders an HTML scene to an .mp4 by screenshotting each frame in headless
 * Chromium and piping the JPEGs into ffmpeg.
 */
async function renderHtmlSceneToMp4(
  opts: SceneRenderOptions
): Promise<{ durationSec: number; frames: number; framesToRender: number; capturedSfx?: boolean }> {
  const {
    html,
    width,
    height,
    fps,
    durationSec,
    outputPath,
    audioInputPath,
    signal,
    onProgress,
  } = opts;

  // Honest frame count: the whole requested duration is captured at 1/fps
  // steps. There is deliberately NO frame cap here — capping frames is what
  // squeezed a 78-second scene into a 2-second clip before.
  const totalFrames = Math.max(1, Math.ceil(durationSec * fps));

  // Every installed Chromium, best first (Chrome, then Edge, then a
  // puppeteer/playwright download when one happens to be present). The launch
  // helper walks this list, so a Chrome `spawn EPERM` falls through to Edge.
  const browsers = resolveBrowserCandidates();
  const driverBrowser = await resolveDriverBrowserPath();
  if (driverBrowser) browsers.unshift(driverBrowser);
  if (browsers.length === 0) {
    throw new Error(
      'Не найден Chrome или Edge для покадрового рендера HTML-сцены. ' +
        'Установите Google Chrome либо задайте путь в переменной CHROME_PATH.'
    );
  }

  // ---- scene file + isolated browser profile in app temp dir ----
  const tempDir = createAppTempDir('crods-render-');
  const scenePath = path.join(tempDir, 'scene.html');
  const profileDir = path.join(tempDir, 'profile');
  fs.mkdirSync(profileDir, { recursive: true });

  // Inject the bridge as the very first script so it exists before scene code.
  const bridgeTrimStart =
    opts.videoTrim && Number.isFinite(Number(opts.videoTrim.startSec))
      ? Math.max(0, Number(opts.videoTrim.startSec))
      : 0;
  const bridgeTrimSpeed =
    opts.videoTrim && Number.isFinite(Number(opts.videoTrim.speed))
      ? Math.max(0.5, Math.min(2, Number(opts.videoTrim.speed)))
      : 1;
  const bridgeTag = `<script>window.__renderTargetDurationSec = ${Math.max(1, Math.min(120, durationSec))};window.__videoTrimStartSec = ${bridgeTrimStart};window.__videoTrimSpeed = ${bridgeTrimSpeed};window.__hasExplicitVideoTrim = ${Boolean(opts.videoTrim)};${RENDER_BRIDGE_SCRIPT}</script>`;
  // Ensure headless file:// render resolves any local /media/, /videos/, or /api/ URL against active local server
  const localOrigin = `http://127.0.0.1:${activeListenPort}`;
  let documentHtml = html.replace(
    /(["'(\s=])(?:https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?)?(\/(?:media|videos|api)\/[^\s"'<>)]+)/gi,
    (_m, prefix: string, relPath: string) => `${prefix}${localOrigin}${relPath}`
  );
  if (/<head[^>]*>/i.test(documentHtml)) {
    documentHtml = documentHtml.replace(/<head[^>]*>/i, (m) => `${m}\n${bridgeTag}`);
  } else if (/<html[^>]*>/i.test(documentHtml)) {
    documentHtml = documentHtml.replace(/<html[^>]*>/i, (m) => `${m}\n<head>${bridgeTag}</head>`);
  } else {
    documentHtml = `<head>${bridgeTag}</head>` + documentHtml;
  }
  // Scene code frequently ends with a bare `</body>`-less tail; Chromium
  // tolerates that, so nothing else is rewritten here.
  fs.writeFileSync(scenePath, documentHtml, 'utf8');

  const cleanup = () => {
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
  };

  let child: ReturnType<typeof spawn> | null = null;
  let cdp: CdpClient | null = null;
  let browserPid: number | null = null;
  let ffmpeg: ReturnType<typeof spawn> | null = null;
  let ffmpegErr = '';
  const cleanupAll = () => {
    // When the browser was started through a wrapper (cmd.exe / the shell), the
    // wrapper's pid is long gone and killing it would leave Chromium orphaned.
    // Browser.close over CDP shuts the real browser down in every mode; the
    // socket is closed only after the command has had a moment to flush.
    const cdpRef = cdp;
    if (cdpRef) {
      void cdpRef
        .send('Browser.close', {}, undefined, 1500)
        .catch(() => {})
        .finally(() => {
          try { cdpRef.close(); } catch {}
        });
    }
    killPidTree(browserPid);
    killProcessTree(child);
    killProcessTree(ffmpeg);
    cleanup();
    // Retry delayed temp dir cleanup on Windows if Chromium held a file lock briefly.
    if (fs.existsSync(tempDir)) {
      setTimeout(() => {
        try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
      }, 600);
    }
  };

  // Let the cancel endpoint kill running Chromium/FFmpeg immediately even mid-frame.
  opts.onRegisterProcess?.(cleanupAll);

  try {
    const launched = await launchHeadlessBrowser(browsers, profileDir);
    child = launched.child;
    cdp = launched.cdp;
    if (signal.aborted) throw new Error('aborted');

    // Ask the browser for its real process id so cleanup stays reliable even
    // when the launch strategy went through a wrapper process.
    try {
      const sysInfo = (await cdp.send('SystemInfo.getProcessInfo', {}, undefined, 5000)) as {
        processInfo?: Array<{ type?: string; id?: number }>;
      };
      const browserProc = sysInfo?.processInfo?.find((p) => p?.type === 'browser');
      if (typeof browserProc?.id === 'number' && browserProc.id > 0) browserPid = browserProc.id;
    } catch {
      // Older engines may not expose SystemInfo; Browser.close above plus the
      // taskkill of the child tree still cover the normal case.
    }

    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });

    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    // Fixed viewport = exactly the requested pixel size (1080x1920 for 9:16).
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width, height, deviceScaleFactor: 1, mobile: false },
      sessionId
    );

    // Wait for the page's load event before touching the scene.
    let loadFired = false;
    const offLoad = cdp.onEvent((method) => {
      if (method === 'Page.loadEventFired') loadFired = true;
    });
    await cdp.send('Page.navigate', { url: `file:///${scenePath.replace(/\\/g, '/')}` }, sessionId);
    for (let i = 0; i < 100 && !loadFired; i++) {
      if (signal.aborted) throw new Error('aborted');
      await new Promise((r) => setTimeout(r, 100));
    }
    offLoad();

    // Let the bridge flag readiness (fonts, first paint, CDN scripts).
    for (let i = 0; i < 90; i++) {
      if (signal.aborted) throw new Error('aborted');
      const probe = await cdp.send(
        'Runtime.evaluate',
        { expression: 'Boolean(window.__renderReady)', returnByValue: true },
        sessionId
      );
      if (probe?.result?.value === true) break;
      await new Promise((r) => setTimeout(r, 100));
    }

    // Prime every <audio>/<video> the scene embedded: a muted play/pause warms the decoder.
    try {
      await cdp.send(
        'Runtime.evaluate',
        {
          expression: `(function () {
            var done = [];
            var media = document.querySelectorAll('video, audio');
            for (var i = 0; i < media.length; i++) {
              try {
                var m = media[i];
                var wasMuted = m.muted;
                m.muted = true;
                var p = m.play();
                if (p && p.then) {
                  done.push(p.then(function () { try { m.pause(); m.currentTime = 0; m.muted = wasMuted; } catch (e) {} })
                                .catch(function () { try { m.muted = wasMuted; } catch (e) {} }));
                }
              } catch (e) {}
            }
            return done.length;
          })()`,
          awaitPromise: true,
          returnByValue: true,
        },
        sessionId
      );
    } catch {
      // Media priming is best-effort.
    }

    let sceneDuration = 0;
    for (let attempt = 0; attempt < 4; attempt++) {
      await new Promise((r) => setTimeout(r, 200));
      try {
        const measured = await cdp.send(
          'Runtime.evaluate',
          {
            expression: '(typeof window.__measureSceneDuration === "function" ? window.__measureSceneDuration() : 0)',
            returnByValue: true,
          },
          sessionId,
          10000
        );
        const value = Number(measured?.result?.value);
        if (Number.isFinite(value) && value > sceneDuration) sceneDuration = value;
      } catch {
        // Fall through with whatever duration we have so far.
      }
      if (sceneDuration >= 1) break;
    }

    const requested = Math.max(1, Math.min(120, durationSec));
    const measuredScene = Math.max(0, Math.min(sceneDuration, 120));
    const effectiveDuration = Math.max(requested, measuredScene);
    const framesToRender = Math.max(totalFrames, Math.ceil(effectiveDuration * fps));

    onProgress({
      percent: 2,
      renderedFrames: 0,
      totalFrames: framesToRender,
      stage: `Браузер готов (${launched.browser.label} · ${width}×${height}) · ${effectiveDuration.toFixed(1)}с (${framesToRender} кадров)`,
    });

    const framesFile = path.join(tempDir, 'frames.jpgstream');
    const framesFd = fs.openSync(framesFile, 'w');

    const progressEvery = Math.max(1, Math.floor(fps / 2));
    let lastCaptureError = '';

    const captureFrame = async (tSec: number): Promise<void> => {
      await cdp!.send(
        'Runtime.evaluate',
        {
          expression: `window.__seekScene(${tSec}); (typeof window.__awaitVideoSeek === 'function' ? window.__awaitVideoSeek() : new Promise(function (resolve) { requestAnimationFrame(function () { requestAnimationFrame(function () { resolve(true); }); }); }))`,
          awaitPromise: true,
          returnByValue: true,
        },
        sessionId,
        15000
      );
      const shot = await cdp!.send(
        'Page.captureScreenshot',
        { format: 'jpeg', quality: 88, captureBeyondViewport: false, fromSurface: true },
        sessionId,
        30000
      );
      fs.writeSync(framesFd, Buffer.from(shot.data as string, 'base64'));
    };

    let captured = 0;
    for (let frame = 0; frame < framesToRender; frame++) {
      if (signal.aborted) throw new Error('aborted');
      const tSec = frame / fps;
      try {
        await captureFrame(tSec);
      } catch (err) {
        if (signal.aborted) throw err;
        lastCaptureError = err instanceof Error ? err.message : String(err);
        try {
          await new Promise((r) => setTimeout(r, 120));
          await captureFrame(tSec);
        } catch {
          const fallback = await cdp.send(
            'Page.captureScreenshot',
            { format: 'jpeg', quality: 80, captureBeyondViewport: false },
            sessionId,
            30000
          );
          fs.writeSync(framesFd, Buffer.from(fallback.data as string, 'base64'));
        }
      }
      captured++;

      if (frame % progressEvery === 0 || frame === framesToRender - 1) {
        const pct = Math.min(92, Math.max(3, Math.round((captured / framesToRender) * 92)));
        onProgress({
          percent: pct,
          renderedFrames: captured,
          totalFrames: framesToRender,
          stage: `Рендер кадров: ${captured}/${framesToRender} (${pct}%)`,
        });
      }
    }
    fs.closeSync(framesFd);
    if (lastCaptureError) {
      console.warn(`[render] повторное использование кадров после ошибки захвата: ${lastCaptureError}`);
    }

    // Export any embedded Web Audio API SFX rendered offline in the page before tearing down Chromium.
    let capturedSfxTrack: ResolvedAudioTrackInput | null = null;
    try {
      const sfxRes = await cdp.send(
        'Runtime.evaluate',
        {
          expression: `typeof window.__exportCapturedSfxWav === "function" ? window.__exportCapturedSfxWav(${effectiveDuration}) : null`,
          awaitPromise: true,
          returnByValue: true,
        },
        sessionId,
        15000
      );
      const val = sfxRes?.result?.value as { base64?: string; durationSec?: number } | null | undefined;
      if (val && typeof val.base64 === 'string' && val.base64.length > 0) {
        const sfxPath = path.join(tempDir, 'sfx.wav');
        fs.writeFileSync(sfxPath, Buffer.from(val.base64, 'base64'));
        const sfxVol =
          typeof opts.sfxVolume === 'number' && Number.isFinite(opts.sfxVolume)
            ? Math.max(0, Math.min(2, opts.sfxVolume))
            : 0.35;
        capturedSfxTrack = {
          id: 'embedded-sfx',
          path: sfxPath,
          startSec: 0,
          volume: sfxVol,
          durationSec:
            typeof val.durationSec === 'number' && Number.isFinite(val.durationSec)
              ? Math.min(effectiveDuration, val.durationSec)
              : effectiveDuration,
        };
      }
    } catch {
      // Best-effort SFX capture; never block video encoding
    }

    // Browser work is finished; release entire process tree before the encode.
    try { cdp.close(); } catch {}
    killPidTree(browserPid);
    killProcessTree(child);
    cdp = null;
    child = null;
    browserPid = null;

    onProgress({
      percent: 93,
      renderedFrames: captured,
      totalFrames: framesToRender,
      stage: 'Кодирование видео (ffmpeg)...',
    });

    // ---- encode captured frames into mp4, mixing 0, 1, or N audio tracks ----
    const tracks: ResolvedAudioTrackInput[] =
      opts.audioTracks && opts.audioTracks.length > 0
        ? [...opts.audioTracks]
        : audioInputPath
          ? [
              {
                id: 'primary',
                path: audioInputPath,
                startSec: 0,
                volume: 1,
                durationSec: Math.max(0, opts.audioDurationSec ?? 0),
              },
            ]
          : [];
    if (capturedSfxTrack) {
      tracks.push(capturedSfxTrack);
    }

    const rawTrim = opts.videoTrim;
    const trimMute = Boolean(rawTrim?.mute);
    const trimSpeed =
      rawTrim && Number.isFinite(Number(rawTrim.speed))
        ? Math.max(0.5, Math.min(2, Number(rawTrim.speed)))
        : 1;
    const trimStartSec =
      rawTrim && Number.isFinite(Number(rawTrim.startSec))
        ? Math.max(0, Number(rawTrim.startSec))
        : 0;
    const trimEndSec =
      rawTrim &&
      rawTrim.endSec !== null &&
      rawTrim.endSec !== undefined &&
      Number.isFinite(Number(rawTrim.endSec)) &&
      Number(rawTrim.endSec) > trimStartSec
        ? Number(rawTrim.endSec)
        : null;

    // If the HTML scene itself embeds a talking-head / source <video>, extract its trimmed audio track when unmuted
    const sceneHasEmbeddedVideo = /<video\b/i.test(html);
    if (sceneHasEmbeddedVideo && !trimMute) {
      const videoTagMatch = /<video\b([^>]*)>/i.exec(html);
      const attrs = videoTagMatch?.[1] || '';
      const srcMatch = /\bsrc=["']([^"']+)["']/i.exec(attrs);
      const rawVideoSrc = srcMatch?.[1] || '';
      const resolvedSrcPath = rawVideoSrc ? resolveConfinedMediaPath({ mediaUrl: rawVideoSrc }) : null;
      if (resolvedSrcPath && tracks.every((t) => path.resolve(t.path) !== path.resolve(resolvedSrcPath))) {
        const attrStartM = /\bdata-start-sec=["']([^"']+)["']/i.exec(attrs);
        const attrSpeedM = /\bdata-speed=["']([^"']+)["']/i.exec(attrs);
        const vStart =
          attrStartM && Number.isFinite(Number(attrStartM[1]))
            ? Math.max(0, Number(attrStartM[1]))
            : trimStartSec;
        const vSpeed =
          attrSpeedM && Number.isFinite(Number(attrSpeedM[1]))
            ? Math.max(0.5, Math.min(2, Number(attrSpeedM[1])))
            : trimSpeed;
        const sourceAudioDur = effectiveDuration * vSpeed;
        const extractedWav = path.join(tempDir, 'embedded_video_audio.wav');
        const extractOk = await new Promise<boolean>((resolveExtract) => {
          try {
            const exArgs = [
              '-y',
              ...(vStart > 0.01 ? ['-ss', vStart.toFixed(3)] : []),
              '-t', sourceAudioDur.toFixed(3),
              '-i', resolvedSrcPath,
              '-vn',
              ...(Math.abs(vSpeed - 1) > 0.001 ? ['-af', `atempo=${vSpeed.toFixed(4)}`] : []),
              '-acodec', 'pcm_s16le',
              '-ar', '44100',
              '-ac', '2',
              extractedWav,
            ];
            const exProc = spawn(resolveFfmpegExecutable(), exArgs, {
              stdio: ['ignore', 'ignore', 'ignore'],
              windowsHide: true,
            });
            exProc.on('close', (code) => {
              resolveExtract(code === 0 && fs.existsSync(extractedWav) && fs.statSync(extractedWav).size > 256);
            });
            exProc.on('error', () => resolveExtract(false));
          } catch {
            resolveExtract(false);
          }
        });
        if (extractOk) {
          tracks.unshift({
            id: 'embedded-video-audio',
            path: extractedWav,
            startSec: 0,
            volume: 0.95,
            durationSec: effectiveDuration,
          });
        }
      }
    }

    const hasAudio = tracks.length > 0;
    const includeAudio = hasAudio && !trimMute;

    const videoDurationSec = framesToRender / fps;
    const maxAudioEndSec = tracks.reduce(
      (acc, t) => Math.max(acc, Math.max(0, t.startSec) + Math.max(0, t.durationSec)),
      0
    );
    const muxDurationSec = includeAudio
      ? Math.max(videoDurationSec, maxAudioEndSec)
      : videoDurationSec;

    // Hold the final frame when any audio track outlasts the animation.
    const stretchVideo = includeAudio && maxAudioEndSec > videoDurationSec + 0.05;
    const videoFilterParts: string[] = [];
    if (stretchVideo) {
      videoFilterParts.push(
        `tpad=stop_mode=clone:stop_duration=${(muxDurationSec - videoDurationSec).toFixed(3)}`
      );
    }
    // When HTML already embeds and seeks the source <video> at trimStart/trimSpeed, do NOT re-cut framesFile
    const applyPostTrimOnFrames = !sceneHasEmbeddedVideo;
    const postTrimSpeed = applyPostTrimOnFrames ? trimSpeed : 1;
    if (applyPostTrimOnFrames && Math.abs(postTrimSpeed - 1) > 0.001) {
      videoFilterParts.push(`setpts=PTS/${postTrimSpeed.toFixed(4)}`);
    }

    const effectiveStart = applyPostTrimOnFrames
      ? Math.min(trimStartSec, Math.max(0, muxDurationSec - 0.1))
      : 0;
    const effectiveEnd =
      applyPostTrimOnFrames && trimEndSec !== null
        ? Math.min(trimEndSec, muxDurationSec)
        : muxDurationSec;
    const trimmedSourceDur = Math.max(0.1, effectiveEnd - effectiveStart);
    const finalOutputDur = trimmedSourceDur / postTrimSpeed;

    const ffArgs: string[] = [
      '-y',
      '-framerate', String(fps),
      '-f', 'image2pipe',
      '-vcodec', 'mjpeg',
      '-i', framesFile,
    ];

    if (includeAudio) {
      for (const tr of tracks) {
        ffArgs.push('-i', tr.path);
      }
    }

    const validDuckingRules = includeAudio
      ? (opts.duckingRules ?? []).filter(
          (r) =>
            r &&
            typeof r.voiceId === 'string' &&
            typeof r.musicId === 'string' &&
            tracks.some((t) => t.id === r.voiceId) &&
            tracks.some((t) => t.id === r.musicId) &&
            r.voiceId !== r.musicId
        )
      : [];

    if (includeAudio && tracks.length === 1) {
      const tr = tracks[0];
      const delayMs = Math.max(0, Math.round(tr.startSec * 1000));
      const vol = Math.max(0, Math.min(2, Number.isFinite(tr.volume) ? tr.volume : 1));
      const afChain: string[] = [];
      if (delayMs > 0) afChain.push(`adelay=${delayMs}|${delayMs}`);
      if (Math.abs(vol - 1) > 0.001) afChain.push(`volume=${vol.toFixed(3)}`);
      afChain.push(`apad=whole_dur=${muxDurationSec.toFixed(3)}`);
      if (Math.abs(postTrimSpeed - 1) > 0.001) {
        afChain.push(`atempo=${postTrimSpeed.toFixed(4)}`);
      }
      if (videoFilterParts.length > 0) {
        ffArgs.push('-vf', videoFilterParts.join(','));
      }
      ffArgs.push('-af', afChain.join(','));
    } else if (includeAudio && tracks.length >= 2) {
      const fcParts: string[] = [];
      let vMap = '0:v';
      if (videoFilterParts.length > 0) {
        fcParts.push(`[0:v]${videoFilterParts.join(',')}[vout]`);
        vMap = '[vout]';
      }

      const idToIndex = new Map<string, number>();
      tracks.forEach((tr, idx) => idToIndex.set(tr.id, idx));

      // Determine how many sidechain splits each voice track needs
      const voiceRuleCounts = new Map<string, number>();
      const musicRuleMap = new Map<string, AudioDuckingRuleInput>();
      for (const rule of validDuckingRules) {
        if (!musicRuleMap.has(rule.musicId)) {
          musicRuleMap.set(rule.musicId, rule);
          voiceRuleCounts.set(rule.voiceId, (voiceRuleCounts.get(rule.voiceId) ?? 0) + 1);
        }
      }

      const voiceSidechainPools = new Map<string, string[]>();
      const baseLabels = new Map<string, string>();
      tracks.forEach((tr, idx) => {
        const delayMs = Math.max(0, Math.round(tr.startSec * 1000));
        const vol = Math.max(0, Math.min(2, Number.isFinite(tr.volume) ? tr.volume : 1));
        const inLabel = `[${idx + 1}:a]`;
        const chain: string[] = ['aformat=sample_rates=44100:channel_layouts=stereo'];
        if (delayMs > 0) chain.push(`adelay=${delayMs}|${delayMs}`);
        if (Math.abs(vol - 1) > 0.001) chain.push(`volume=${vol.toFixed(3)}`);
        chain.push(`apad=whole_dur=${muxDurationSec.toFixed(3)}`);

        const scCount = voiceRuleCounts.get(tr.id) ?? 0;
        if (scCount > 0) {
          const splitOuts = [`[a${idx}]`];
          const scPool: string[] = [];
          for (let s = 0; s < scCount; s++) {
            const scLbl = `[a${idx}_sc${s}]`;
            splitOuts.push(scLbl);
            scPool.push(scLbl);
          }
          fcParts.push(`${inLabel}${chain.join(',')},asplit=${splitOuts.length}${splitOuts.join('')}`);
          voiceSidechainPools.set(tr.id, scPool);
          baseLabels.set(tr.id, `[a${idx}]`);
        } else {
          fcParts.push(`${inLabel}${chain.join(',')}[a${idx}]`);
          baseLabels.set(tr.id, `[a${idx}]`);
        }
      });

      const mixLabels: string[] = [];
      tracks.forEach((tr, idx) => {
        const rawLabel = baseLabels.get(tr.id) ?? `[a${idx}]`;
        const duckRule = musicRuleMap.get(tr.id);
        if (duckRule) {
          const pool = voiceSidechainPools.get(duckRule.voiceId);
          const scInput = pool?.pop();
          if (scInput) {
            const lvl = Math.max(0.1, Math.min(0.5, Number.isFinite(duckRule.level) ? duckRule.level : 0.2));
            // Map ducking level (0.10..0.50) to FFmpeg sidechaincompress ratio (stronger ducking -> higher ratio)
            const ratio = Math.min(20, Math.max(2, Math.round(1 / Math.max(0.08, lvl))));
            const duckOut = `[a${idx}_duck]`;
            fcParts.push(
              `${rawLabel}${scInput}sidechaincompress=threshold=0.04:ratio=${ratio}:attack=40:release=320:level_sc=1.0:mix=${(1 - lvl * 0.5).toFixed(2)}${duckOut}`
            );
            mixLabels.push(duckOut);
            return;
          }
        }
        mixLabels.push(rawLabel);
      });

      const atempoPart = Math.abs(postTrimSpeed - 1) > 0.001 ? `,atempo=${postTrimSpeed.toFixed(4)}` : '';
      fcParts.push(
        `${mixLabels.join('')}amix=inputs=${tracks.length}:duration=longest:dropout_transition=0:normalize=0,apad=whole_dur=${muxDurationSec.toFixed(3)}${atempoPart}[aout]`
      );
      ffArgs.push('-filter_complex', fcParts.join(';'));
      ffArgs.push('-map', vMap, '-map', '[aout]');
    } else if (videoFilterParts.length > 0) {
      ffArgs.push('-vf', videoFilterParts.join(','));
    }

    if (effectiveStart > 0.01) {
      ffArgs.push('-ss', (effectiveStart / postTrimSpeed).toFixed(3));
    }

    ffArgs.push(
      '-c:v', 'libx264',
      '-preset', 'medium',
      '-crf', '20',
      '-pix_fmt', 'yuv420p',
      '-r', String(fps),
      ...(includeAudio ? ['-c:a', 'aac', '-b:a', '192k', '-ar', '44100', '-ac', '2'] : ['-an']),
      '-t', finalOutputDur.toFixed(3),
      '-movflags', '+faststart',
      outputPath
    );

    let lastEncodePct = 93;
    await new Promise<void>((resolve, reject) => {
      try {
        ffmpeg = spawn(resolveFfmpegExecutable(), ffArgs, {
          stdio: ['ignore', 'ignore', 'pipe'],
          windowsHide: true,
        });
      } catch (e) {
        return reject(e as Error);
      }
      ffmpeg.stderr?.on('data', (c: Buffer) => {
        const chunk = c.toString('utf8');
        ffmpegErr = (ffmpegErr + chunk).slice(-4000);
        const match = /time=(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(chunk);
        if (match && muxDurationSec > 0) {
          const encodedSec = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
          const ratio = Math.max(0, Math.min(1, encodedSec / muxDurationSec));
          const pct = Math.min(98, 93 + Math.round(ratio * 5));
          if (pct > lastEncodePct) {
            lastEncodePct = pct;
            onProgress({
              percent: pct,
              renderedFrames: captured,
              totalFrames: framesToRender,
              stage: `Кодирование видео (ffmpeg): ${Math.round(ratio * 100)}%`,
            });
          }
        }
      });
      const onAbort = () => { killProcessTree(ffmpeg); };
      signal.addEventListener('abort', onAbort, { once: true });
      ffmpeg.on('error', (e: Error) => {
        signal.removeEventListener('abort', onAbort);
        reject(e);
      });
      ffmpeg.on('close', (code) => {
        signal.removeEventListener('abort', onAbort);
        if (signal.aborted) return reject(new Error('aborted'));
        if (code !== 0) {
          return reject(
            new Error(`ffmpeg завершился с кодом ${code ?? '?'}: ${ffmpegErr.slice(-300) || 'без вывода'}`)
          );
        }
        resolve();
      });
    });

    if (!fs.existsSync(outputPath) || fs.statSync(outputPath).size < 512) {
      throw new Error('ffmpeg создал пустой файл — сцена, вероятно, не отрисовалась.');
    }

    // Report the real duration of the produced file so the UI shows 01:18
    // rather than a guess.
    const finalDurationSec = await resolveMediaDurationSec(outputPath);
    const reportedDurationSec = finalDurationSec > 0 ? finalDurationSec : muxDurationSec;

    onProgress({ percent: 99, renderedFrames: captured, totalFrames: framesToRender, stage: 'Финализация...' });
    return {
      durationSec: reportedDurationSec,
      frames: captured,
      framesToRender,
      capturedSfx: Boolean(capturedSfxTrack),
    };
  } finally {
    cleanupAll();
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '50mb' }));
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(RENDERS_DIR)) {
    fs.mkdirSync(RENDERS_DIR, { recursive: true });
  }
  if (!fs.existsSync(AUDIO_DIR)) {
    fs.mkdirSync(AUDIO_DIR, { recursive: true });
  }
  if (!fs.existsSync(MEDIA_DIR)) {
    fs.mkdirSync(MEDIA_DIR, { recursive: true });
  }
  if (!fs.existsSync(VIDEOS_DIR)) {
    fs.mkdirSync(VIDEOS_DIR, { recursive: true });
  }
  if (!fs.existsSync(IMAGES_DIR)) {
    fs.mkdirSync(IMAGES_DIR, { recursive: true });
  }
  if (!fs.existsSync(FILES_DIR)) {
    fs.mkdirSync(FILES_DIR, { recursive: true });
  }
  const startupProxy = resolveProxyUrl();
  if (startupProxy) {
    try {
      const p = new URL(startupProxy);
      console.log(`[proxy] Активен прокси для внешних API: ${p.protocol}//${p.host}`);
    } catch {
      // ignore
    }
  }
  app.use('/api/renders', express.static(RENDERS_DIR));
  app.use('/renders', express.static(RENDERS_DIR));
  app.use('/api/audio', express.static(AUDIO_DIR));
  app.use('/audio', express.static(AUDIO_DIR));
  app.use('/media', express.static(MEDIA_DIR));
  app.use('/api/media', express.static(MEDIA_DIR));
  app.use('/videos', express.static(VIDEOS_DIR));
  app.use('/api/videos', express.static(VIDEOS_DIR));
  app.use(
    '/api/images',
    (_req, res, next) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
      next();
    },
    express.static(IMAGES_DIR)
  );
  // Basename fallback if an imported project backup points to a renamed/moved image filename
  app.get('/api/images/*', (req, res) => {
    try {
      const reqSubPath = decodeURIComponent((req.params as Record<string, string>)[0] || '');
      const recovered = reqSubPath ? findMediaByBasenameFallback(reqSubPath) : null;
      if (!recovered || !fs.existsSync(recovered) || !fs.statSync(recovered).isFile()) {
        res.status(404).json({ error: 'Изображение не найдено.' });
        return;
      }
      const ext = path.extname(recovered).toLowerCase();
      const mimeType = MEDIA_MIME_BY_EXT[ext];
      if (!mimeType || !mimeType.startsWith('image/')) {
        res.status(404).json({ error: 'Изображение не найдено.' });
        return;
      }
      res.setHeader('Content-Type', mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.sendFile(recovered);
    } catch {
      res.status(404).json({ error: 'Изображение не найдено.' });
    }
  });
  app.use(
    '/api/files',
    (_req, res, next) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', 'inline');
      next();
    },
    express.static(FILES_DIR)
  );

  // Universal local media delivery endpoint for sandboxed iframes (purple-pin images, etc.)
  app.get('/api/media', (req, res) => {
    try {
      const rawPath = typeof req.query.path === 'string' ? req.query.path.trim() : '';
      if (!rawPath) {
        res.status(400).json({ error: 'Параметр path не указан.' });
        return;
      }

      const wsRoot = readWorkspaceFolderFromSavedState();
      const wsResolved =
        wsRoot && fs.existsSync(path.resolve(wsRoot)) && fs.statSync(path.resolve(wsRoot)).isDirectory()
          ? path.resolve(wsRoot)
          : '';

      let candidate = '';
      if (path.isAbsolute(rawPath)) {
        candidate = path.resolve(rawPath);
      } else if (wsResolved) {
        const wsCand = path.resolve(wsResolved, rawPath.replace(/^[/\\]+/, ''));
        if (wsCand.startsWith(wsResolved + path.sep) && fs.existsSync(wsCand)) {
          candidate = wsCand;
        }
      }
      if (!candidate) {
        const dataCand = path.resolve(DATA_DIR, rawPath.replace(/^[/\\]+/, ''));
        if (dataCand.startsWith(DATA_DIR + path.sep)) {
          candidate = dataCand;
        }
      }

      if (!candidate || !fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) {
        const recovered = findMediaByBasenameFallback(rawPath, wsResolved);
        if (recovered && fs.existsSync(recovered) && fs.statSync(recovered).isFile()) {
          candidate = path.resolve(recovered);
          registeredMediaPaths.add(candidate);
        }
      }

      if (!candidate || !fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) {
        res.status(404).json({ error: 'Медиафайл не найден.' });
        return;
      }

      const ext = path.extname(candidate).toLowerCase();
      const mimeType = MEDIA_MIME_BY_EXT[ext];
      if (!mimeType) {
        res.status(403).json({ error: 'Неподдерживаемый тип файла для /api/media.' });
        return;
      }

      const isInsideAllowedRoot =
        candidate.startsWith(DATA_DIR + path.sep) ||
        (wsResolved !== '' && candidate.startsWith(wsResolved + path.sep)) ||
        registeredMediaPaths.has(candidate);

      let isReferencedInState = false;
      if (!isInsideAllowedRoot) {
        try {
          if (fs.existsSync(STATE_FILE)) {
            const stateObj = JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8')) as {
              cards?: Array<{ diskPath?: string; attachedAudioPath?: string }>;
              canvases?: Array<{ cards?: Array<{ diskPath?: string; attachedAudioPath?: string }> }>;
            } | null;
            const checkCards = (list?: Array<{ diskPath?: string; attachedAudioPath?: string }>) =>
              Array.isArray(list) &&
              list.some(
                (c) =>
                  (c.diskPath && path.resolve(c.diskPath) === candidate) ||
                  (c.attachedAudioPath && path.resolve(c.attachedAudioPath) === candidate)
              );
            isReferencedInState =
              checkCards(stateObj?.cards) ||
              (Array.isArray(stateObj?.canvases) &&
                stateObj.canvases.some((tab) => checkCards(tab?.cards)));
          }
        } catch {
          // ignore
        }
      }

      if (!isInsideAllowedRoot && !isReferencedInState) {
        res.status(403).json({ error: 'Доступ к файлу запрещён.' });
        return;
      }

      res.setHeader('Content-Type', mimeType);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.sendFile(candidate);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка чтения медиафайла.';
      res.status(500).json({ error: msg });
    }
  });

  // Streaming upload endpoint for dropped canvas media files (saves directly into data/media, data/audio, data/images, data/files)
  app.post('/api/media/upload', (req, res) => {
    try {
      const rawName = typeof req.query.name === 'string' ? req.query.name.trim() : '';
      const rawKind = typeof req.query.kind === 'string' ? req.query.kind.trim().toLowerCase() : 'file';
      if (!rawName) {
        res.status(400).json({ error: 'Имя файла не указано.' });
        return;
      }
      // Preserve Cyrillic, Latin, spaces, dots, hyphens, underscores; strip forbidden OS/path characters
      const baseOnly = path.basename(rawName.replace(/\\/g, '/'));
      const sanitized = baseOnly
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
        .replace(/^\.+/, '')
        .trim();
      const ext = path.extname(sanitized).toLowerCase();
      const stem = (ext ? sanitized.slice(0, sanitized.length - ext.length) : sanitized).trim() || 'file';
      const finalFileName = `${stem}${ext}`;

      const targetDir =
        rawKind === 'video'
          ? MEDIA_DIR
          : rawKind === 'audio'
            ? AUDIO_DIR
            : rawKind === 'image'
              ? IMAGES_DIR
              : FILES_DIR;
      const urlPrefix =
        rawKind === 'video'
          ? '/media'
          : rawKind === 'audio'
            ? '/api/audio'
            : rawKind === 'image'
              ? '/api/images'
              : '/api/files';
      const relFolder =
        rawKind === 'video'
          ? 'media'
          : rawKind === 'audio'
            ? 'audio'
            : rawKind === 'image'
              ? 'images'
              : 'files';

      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
      }

      let destName = finalFileName;
      let destPath = path.join(targetDir, destName);
      // Avoid overwriting a different-sized file with the same name
      const incomingLen = Number(req.headers['content-length'] || 0);
      if (fs.existsSync(destPath) && incomingLen > 0) {
        try {
          if (fs.statSync(destPath).size !== incomingLen) {
            destName = `${stem}-${Date.now()}${ext}`;
            destPath = path.join(targetDir, destName);
          }
        } catch {
          destName = `${stem}-${Date.now()}${ext}`;
          destPath = path.join(targetDir, destName);
        }
      }

      const resolvedDest = path.resolve(destPath);
      if (!resolvedDest.startsWith(path.resolve(targetDir) + path.sep)) {
        res.status(400).json({ error: 'Недопустимый путь сохранения файла.' });
        return;
      }

      const outStream = fs.createWriteStream(resolvedDest);
      let responded = false;
      const fail = (err: unknown) => {
        if (responded) return;
        responded = true;
        try {
          outStream.destroy();
          if (fs.existsSync(resolvedDest)) fs.unlinkSync(resolvedDest);
        } catch {
          // ignore
        }
        const msg = err instanceof Error ? err.message : 'Ошибка сохранения файла на диск.';
        res.status(500).json({ error: msg });
      };

      req.on('error', fail);
      outStream.on('error', fail);
      outStream.on('finish', () => {
        if (responded) return;
        responded = true;
        registeredMediaPaths.add(resolvedDest);
        const publicUrl = `${urlPrefix}/${encodeURIComponent(destName)}`;
        res.json({
          ok: true,
          url: publicUrl,
          mediaUrl: publicUrl,
          diskPath: resolvedDest,
          workspaceRelPath: `${relFolder}/${destName}`,
          fileName: destName,
        });
      });

      req.pipe(outStream);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка загрузки файла.';
      res.status(500).json({ error: msg });
    }
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Safe status endpoint indicating whether a server-side TTS key exists (never reveals the key)
  app.get('/api/tts/status', (_req, res) => {
    const ttsBase = resolveServerTtsBaseUrl();
    res.json({
      hasServerKey: Boolean(resolveServerTtsKey()),
      defaultBaseUrl: ttsBase,
      currency: resolveProviderCurrency(ttsBase),
      // Real per-model tariffs so the UI never has to guess the price.
      ratesPer1kCharsRub: TTS_RATE_PER_1K_CHARS,
      defaultRatePer1kCharsRub: DEFAULT_TTS_RATE_PER_1K_CHARS,
    });
  });

  // Safe config endpoint: tells the client which credentials the server already
  // holds so the studio can run without manual key entry in the browser.
  // The key itself is never sent over the wire — only a presence flag.
  app.get('/api/config', (_req, res) => {
    const base = resolveServerApiBaseUrl();
    res.json({
      hasServerApiKey: Boolean(resolveServerApiKey()),
      apiBaseUrl: base,
      currency: resolveProviderCurrency(base),
      hasServerTtsKey: Boolean(resolveServerTtsKey()),
      ttsBaseUrl: resolveServerTtsBaseUrl(),
    });
  });

  const readStudioState = (): { project: Record<string, unknown> | null; exists: boolean } => {
    const candidates = [STATE_FILE, LEGACY_PROJECT_FILE];
    let anyFileExists = false;
    for (const filePath of candidates) {
      try {
        const resolved = path.resolve(filePath);
        if (!resolved.startsWith(DATA_DIR + path.sep)) continue;
        if (!fs.existsSync(resolved)) continue;
        anyFileExists = true;
        const raw = fs.readFileSync(resolved, 'utf-8');
        const parsed = JSON.parse(raw) as Record<string, unknown> | null;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const hasValidSchema = parsed.schemaVersion === 4;
          const hasKnownData =
            Array.isArray(parsed.canvases) ||
            Array.isArray(parsed.cards) ||
            Array.isArray(parsed.chatSessions) ||
            Array.isArray(parsed.messages) ||
            Boolean(parsed.settings && typeof parsed.settings === 'object');
          if (hasValidSchema || hasKnownData) {
            return { project: parsed, exists: true };
          }
        }
      } catch {
        // Ignore corrupted or unreadable state candidate and continue fallback
      }
    }
    return { project: null, exists: anyFileExists };
  };

  const writeStudioState = (payload: unknown): void => {
    const resolved = path.resolve(STATE_FILE);
    if (!resolved.startsWith(DATA_DIR + path.sep)) {
      throw new Error('Недопустимый путь сохранения состояния');
    }
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const uniqueSuffix = `${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}`;
    const tmpFile = `${resolved}.${uniqueSuffix}.tmp`;
    const serialized = JSON.stringify(payload, null, 2);
    try {
      const fd = fs.openSync(tmpFile, 'w');
      try {
        fs.writeFileSync(fd, serialized, 'utf-8');
        try {
          fs.fsyncSync(fd);
        } catch {
          // fsync may be unsupported on some virtual filesystems
        }
      } finally {
        fs.closeSync(fd);
      }
      try {
        fs.renameSync(tmpFile, resolved);
      } catch {
        // Brief Windows AV/indexer lock fallback: retry rename once
        fs.copyFileSync(tmpFile, resolved);
        try {
          fs.unlinkSync(tmpFile);
        } catch {}
      }
    } catch (err) {
      try {
        if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
      } catch {}
      throw err;
    }
  };

  const handleGetStudioState = (_req: express.Request, res: express.Response) => {
    const { project, exists } = readStudioState();
    res.setHeader('Cache-Control', 'no-store');
    res.json({ project, exists });
  };

  const handleSaveStudioState = (req: express.Request, res: express.Response) => {
    try {
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        res.status(400).json({ error: 'Некорректный формат состояния студии' });
        return;
      }
      writeStudioState(req.body);
      res.json({ ok: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка сохранения состояния';
      res.status(500).json({ error: msg });
    }
  };

  app.get('/api/project', handleGetStudioState);
  app.put('/api/project', handleSaveStudioState);
  app.post('/api/project', handleSaveStudioState);
  app.get('/api/state', handleGetStudioState);
  app.put('/api/state', handleSaveStudioState);
  app.post('/api/state', handleSaveStudioState);

  // Universal OpenAI-compatible GET {baseUrl}/models
  const handleFetchModels = async (req: express.Request, res: express.Response) => {
    try {
      const body = (req.body || {}) as {
        apiKey?: string;
        apiBaseUrl?: string;
        routerAiKey?: string;
        routerAiEndpoint?: string;
      };
      // Fall back to .env credentials so the UI works without manual key entry.
      const apiKey =
        (body.apiKey ?? body.routerAiKey ?? '').trim() || resolveServerApiKey();
      const base = resolveOpenAiBase(
        (body.apiBaseUrl ?? body.routerAiEndpoint ?? '').trim() || resolveServerApiBaseUrl()
      );

      const validatedBase = validateProviderHttpUrl(base);
      const cleanBase = validatedBase.toString().replace(/\/+$/, '');

      const headers: Record<string, string> = {
        Accept: 'application/json',
        ...(isResponsesApiPreferredUrl(cleanBase)
          ? {
              'User-Agent': 'codex_cli_rs/0.1.0',
              originator: 'codex_cli_rs',
              'OpenAI-Beta': 'responses=experimental',
            }
          : {}),
      };
      if (apiKey) {
        headers.Authorization = `Bearer ${apiKey}`;
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 30000);
      let upstream: Response;
      try {
        upstream = await providerFetch(`${cleanBase}/models`, {
          method: 'GET',
          headers,
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeout);
      }

      if (!upstream.ok) {
        const txt = await upstream.text();
        res.status(upstream.status).json({
          error: `Ошибка загрузки моделей (${upstream.status}): ${txt.slice(0, 200)}`,
        });
        return;
      }

      const payload = (await upstream.json()) as Parameters<typeof normalizeProviderModels>[0];
      res.json({
        models: normalizeProviderModels(payload),
        currency: resolveProviderCurrency(cleanBase),
        source: cleanBase,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Не удалось загрузить список моделей от провайдера';
      res.status(500).json({ error: msg });
    }
  };

  app.post('/api/provider/models', handleFetchModels);
  app.post('/api/routerai/models', handleFetchModels);
  // GET variant for quick health/diagnostic checks and direct links.
  app.get('/api/models', handleFetchModels);
  app.get('/api/provider/models', handleFetchModels);

  app.post('/api/workspace/scan', (req, res) => {
    try {
      const { folderPath } = (req.body || {}) as { folderPath?: string };
      if (!folderPath?.trim()) {
        res.status(400).json({ error: 'Укажите путь к рабочей папке.' });
        return;
      }
      const resolved = path.resolve(folderPath.trim());
      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
        res.status(404).json({ error: `Папка не найдена: ${resolved}` });
        return;
      }

      const rules: Array<{ id: string; name: string; path: string; content: string; enabled: boolean }> = [];
      const seenPaths = new Set<string>();
      const PRIORITY_ROOT_FILES = ['DESIGN.md', 'RULES.md', 'CLAUDE.md'];

      const addRootFile = (entryName: string) => {
        const lower = entryName.toLowerCase();
        if (seenPaths.has(lower)) return;
        const full = path.join(resolved, entryName);
        if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return;
        seenPaths.add(lower);
        rules.push({
          id: `rule-${entryName}`,
          name: entryName,
          path: entryName,
          content: fs.readFileSync(full, 'utf-8'),
          enabled: lower === 'design.md',
        });
      };

      for (const name of PRIORITY_ROOT_FILES) {
        addRootFile(name);
      }

      for (const entry of fs.readdirSync(resolved, { withFileTypes: true })) {
        if (entry.isFile() && /\.(md|txt)$/i.test(entry.name)) {
          addRootFile(entry.name);
        }
      }

      const skillsDir = path.join(resolved, 'skills');
      if (fs.existsSync(skillsDir) && fs.statSync(skillsDir).isDirectory()) {
        const walk = (dir: string, relPrefix: string) => {
          for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            const rel = `${relPrefix}/${entry.name}`;
            if (entry.isDirectory()) {
              walk(full, rel);
            } else if (entry.isFile() && /\.(md|txt)$/i.test(entry.name)) {
              const lower = rel.toLowerCase();
              if (seenPaths.has(lower)) continue;
              seenPaths.add(lower);
              rules.push({
                id: `rule-${rel}`,
                name: entry.name,
                path: rel,
                content: fs.readFileSync(full, 'utf-8'),
                enabled: false,
              });
            }
          }
        };
        walk(skillsDir, 'skills');
      }

      res.json({ folderName: path.basename(resolved), resolvedPath: resolved, rules });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка чтения папки';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/workspace/save-file', async (req, res) => {
    try {
      const { folderPath, fileName, content, isBase64, remoteUrl, subDir, diskPath } = (req.body || {}) as {
        folderPath?: string;
        fileName?: string;
        content?: string;
        isBase64?: boolean;
        remoteUrl?: string;
        subDir?: string;
        diskPath?: string;
      };

      // In-place update for existing text/markdown files on disk (used by inline canvas editor)
      if (diskPath?.trim() && typeof content === 'string' && !isBase64 && !remoteUrl) {
        const resolvedDisk = path.resolve(diskPath.trim());
        const resolvedDataRoot = path.resolve(DATA_DIR);
        const resolvedWsRoot = folderPath?.trim() ? path.resolve(folderPath.trim()) : '';
        const isAllowedTarget =
          registeredMediaPaths.has(resolvedDisk) ||
          resolvedDisk.startsWith(resolvedDataRoot + path.sep) ||
          (resolvedWsRoot !== '' && resolvedDisk.startsWith(resolvedWsRoot + path.sep));
        if (!isAllowedTarget) {
          res.status(403).json({ error: 'Путь файла вне разрешённых директорий.' });
          return;
        }
        const ext = path.extname(resolvedDisk).toLowerCase();
        if (!['.txt', '.md', '.json', '.csv', '.srt', '.xml'].includes(ext)) {
          res.status(400).json({ error: 'Прямое редактирование доступно только для текстовых файлов.' });
          return;
        }
        const parentDir = path.dirname(resolvedDisk);
        if (!fs.existsSync(parentDir)) {
          fs.mkdirSync(parentDir, { recursive: true });
        }
        fs.writeFileSync(resolvedDisk, content, 'utf-8');
        registeredMediaPaths.add(resolvedDisk);
        const safeBase = path.basename(resolvedDisk);
        const rel =
          resolvedWsRoot && resolvedDisk.startsWith(resolvedWsRoot + path.sep)
            ? path.relative(resolvedWsRoot, resolvedDisk).replace(/\\/g, '/')
            : path.relative(resolvedDataRoot, resolvedDisk).replace(/\\/g, '/');
        res.json({
          ok: true,
          savedPath: resolvedDisk,
          diskPath: resolvedDisk,
          fileName: safeBase,
          relPath: rel,
        });
        return;
      }

      if (!folderPath?.trim() || !fileName?.trim()) {
        res.status(400).json({ error: 'Некорректные параметры сохранения файла.' });
        return;
      }
      const resolvedBase = path.resolve(folderPath.trim());
      if (!fs.existsSync(resolvedBase) || !fs.statSync(resolvedBase).isDirectory()) {
        res.status(404).json({ error: 'Рабочая папка не найдена.' });
        return;
      }

      // Optional single-level subfolder (e.g. "output"). Validated strictly so
      // it can never escape the chosen workspace folder.
      const cleanSub =
        subDir && /^[a-zA-Z0-9_-]{1,32}$/.test(subDir.trim()) ? subDir.trim() : '';
      const resolvedDir = cleanSub ? path.resolve(resolvedBase, cleanSub) : resolvedBase;
      if (cleanSub && !resolvedDir.startsWith(resolvedBase + path.sep)) {
        res.status(400).json({ error: 'Недопустимая подпапка.' });
        return;
      }
      if (cleanSub && !fs.existsSync(resolvedDir)) {
        fs.mkdirSync(resolvedDir, { recursive: true });
      }

      const safeName = path.basename(fileName.trim());
      const outPath = path.resolve(resolvedDir, safeName);
      if (!outPath.startsWith(resolvedDir + path.sep)) {
        res.status(400).json({ error: 'Недопустимое имя файла.' });
        return;
      }

      if (remoteUrl && /^https?:\/\//i.test(remoteUrl)) {
        validateExternalHttpUrl(remoteUrl);
        const r = await providerFetch(remoteUrl);
        if (!r.ok) throw new Error(`Ошибка загрузки удалённого файла (${r.status})`);
        const buf = Buffer.from(await r.arrayBuffer());
        fs.writeFileSync(outPath, buf);
      } else if (isBase64 && typeof content === 'string') {
        const rawB64 = content.includes(',') ? content.split(',')[1] : content;
        fs.writeFileSync(outPath, Buffer.from(rawB64, 'base64'));
      } else if (typeof content === 'string') {
        fs.writeFileSync(outPath, content, 'utf-8');
      } else {
        res.status(400).json({ error: 'Отсутствует содержимое файла.' });
        return;
      }

      registeredMediaPaths.add(outPath);
      const relPath = cleanSub ? `${cleanSub}/${safeName}` : safeName;
      res.json({
        ok: true,
        savedPath: outPath,
        diskPath: outPath,
        fileName: safeName,
        relPath,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка записи файла';
      res.status(500).json({ error: msg });
    }
  });

  // Safely deletes user-selected workspace/render files from disk. Every path
  // is strictly checked against allowed roots (DATA_DIR or workspaceFolderPath).
  app.post('/api/workspace/delete-files', (req, res) => {
    try {
      const { files, workspaceFolderPath } = (req.body || {}) as {
        files?: Array<{ diskPath?: string; relPath?: string }>;
        workspaceFolderPath?: string;
      };
      if (!Array.isArray(files) || files.length === 0) {
        res.json({ ok: true, deletedCount: 0, errors: [] });
        return;
      }

      const allowedRoots: string[] = [path.resolve(DATA_DIR)];
      const wsRoot = workspaceFolderPath?.trim() ? path.resolve(workspaceFolderPath.trim()) : '';
      if (wsRoot && fs.existsSync(wsRoot) && fs.statSync(wsRoot).isDirectory()) {
        allowedRoots.push(wsRoot);
      }

      const isInsideAllowedRoot = (candidate: string): boolean =>
        allowedRoots.some((root) => candidate.startsWith(root + path.sep));

      let deletedCount = 0;
      const errors: string[] = [];

      for (const item of files) {
        let candidate = '';
        if (item?.diskPath && item.diskPath.trim()) {
          candidate = path.resolve(item.diskPath.trim());
        } else if (wsRoot && item?.relPath && item.relPath.trim()) {
          candidate = path.resolve(wsRoot, item.relPath.trim());
        }
        if (!candidate) continue;
        if (!isInsideAllowedRoot(candidate)) {
          errors.push(`Пропущен путь вне рабочей папки: ${path.basename(candidate)}`);
          continue;
        }
        try {
          if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
            fs.unlinkSync(candidate);
            deletedCount++;
          }
        } catch (err) {
          errors.push(
            `${path.basename(candidate)}: ${err instanceof Error ? err.message : 'ошибка удаления'}`
          );
        }
      }

      res.json({ ok: true, deletedCount, errors });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка удаления файлов';
      res.status(500).json({ error: msg });
    }
  });

  // Opens Windows Explorer (or the platform equivalent) with the given file
  // selected. Every path is validated against allowed roots first, so this can
  // never be used to reveal arbitrary locations on disk.
  app.post('/api/open-folder', (req, res) => {
    try {
      const { filePath, workspaceFolderPath, relPath } = (req.body || {}) as {
        filePath?: string;
        workspaceFolderPath?: string;
        relPath?: string;
      };

      const allowedRoots: string[] = [DATA_DIR];
      if (workspaceFolderPath?.trim()) {
        const wsResolved = path.resolve(workspaceFolderPath.trim());
        if (fs.existsSync(wsResolved) && fs.statSync(wsResolved).isDirectory()) {
          allowedRoots.push(wsResolved);
        }
      }

      const isInsideAllowed = (candidate: string): boolean => {
        const norm = path.resolve(candidate);
        return allowedRoots.some((root) => norm === root || norm.startsWith(root + path.sep));
      };

      let target = '';
      if (filePath?.trim()) {
        const candidate = path.resolve(filePath.trim());
        if (!isInsideAllowed(candidate)) {
          // An explicit path that is not permitted must be refused loudly.
          // Silently falling back would report success for a request that was
          // never honoured (and could mislead the user about what was opened).
          res.status(403).json({ error: 'Путь находится вне разрешённых папок.' });
          return;
        }
        if (fs.existsSync(candidate)) {
          target = candidate;
        }
      }
      if (!target && workspaceFolderPath?.trim() && relPath?.trim()) {
        const wsResolved = path.resolve(workspaceFolderPath.trim());
        const candidate = path.resolve(wsResolved, relPath.trim());
        if (
          (candidate === wsResolved || candidate.startsWith(wsResolved + path.sep)) &&
          fs.existsSync(candidate)
        ) {
          target = candidate;
        }
      }
      if (!target && workspaceFolderPath?.trim()) {
        const wsResolved = path.resolve(workspaceFolderPath.trim());
        if (fs.existsSync(wsResolved)) target = wsResolved;
      }
      if (!target && fs.existsSync(RENDERS_DIR)) {
        target = RENDERS_DIR;
      }

      if (!target) {
        res.status(404).json({ error: 'Файл или папка не найдены на диске.' });
        return;
      }

      const isFile = fs.statSync(target).isFile();
      const platform = process.platform;

      if (platform === 'win32') {
        const args = isFile ? [`/select,${target}`] : [target];
        const child = spawn('explorer.exe', args, { detached: true, stdio: 'ignore' });
        child.on('error', () => {});
        child.unref();
      } else if (platform === 'darwin') {
        const args = isFile ? ['-R', target] : [target];
        const child = spawn('open', args, { detached: true, stdio: 'ignore' });
        child.on('error', () => {});
        child.unref();
      } else {
        const dirToOpen = isFile ? path.dirname(target) : target;
        const child = spawn('xdg-open', [dirToOpen], { detached: true, stdio: 'ignore' });
        child.on('error', () => {});
        child.unref();
      }

      res.json({ ok: true, openedPath: target, platform, isFile });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Не удалось открыть папку.';
      res.status(500).json({ error: msg });
    }
  });

  // ElevenLabs & OpenAI-compatible Text-to-Speech synthesis endpoint
  app.post('/api/tts', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        text?: string;
        voiceId?: string;
        modelId?: string;
        stability?: number;
        similarityBoost?: number;
        style?: number;
        speed?: number;
        apiKey?: string;
        apiBaseUrl?: string;
        ratePer1kCharsRub?: number;
        workspaceFolderPath?: string;
        title?: string;
      };

      const text = (body.text ?? '').trim();
      if (!text) {
        res.status(400).json({ error: 'Введите текст для озвучивания.' });
        return;
      }
      if (text.length > 10000) {
        res.status(400).json({ error: 'Текст слишком длинный (максимум 10 000 символов за запрос).' });
        return;
      }

      const apiKey = (body.apiKey ?? '').trim() || resolveServerTtsKey();
      if (!apiKey) {
        res.status(400).json({
          error:
            'Не указан TTS API-ключ. Добавьте его в разделе «Настройки» → «Озвучка (TTS)» или в переменных сервера.',
        });
        return;
      }

      const rawBase = (body.apiBaseUrl ?? '').trim() || resolveServerTtsBaseUrl();
      const validatedBaseUrl = validateExternalHttpUrl(rawBase);
      const baseStr = validatedBaseUrl.toString().replace(/\/+$/, '');

      const modelId = (body.modelId ?? 'eleven_multilingual_v2').trim() || 'eleven_multilingual_v2';
      const voiceId = (body.voiceId ?? 'JBFqnCBsd6RMkjVDRZzb').trim() || 'JBFqnCBsd6RMkjVDRZzb';
      // Voice ids may be UUIDs, plain names (george, eve) or Azure-style
      // "en-US-Harper:MAI-Voice-2", so allow ':' and '.' as well.
      if (!/^[a-zA-Z0-9_:.-]{1,64}$/.test(voiceId)) {
        res.status(400).json({
          error: 'Некорректный Voice ID. Допустимы латиница, цифры, _ - : и .',
        });
        return;
      }

      const clamp = (val: unknown, min: number, max: number, fallback: number): number => {
        const n = Number(val);
        if (!Number.isFinite(n)) return fallback;
        return Math.min(max, Math.max(min, n));
      };

      const stability = clamp(body.stability, 0, 1, 0.5);
      const similarityBoost = clamp(body.similarityBoost, 0, 1, 0.75);
      const style = clamp(body.style, 0, 1, 0.0);
      const speed = clamp(body.speed, 0.7, 1.2, 1.0);
      // Prefer the caller's tariff when explicitly provided (>0); otherwise use
      // the real per-model RouterAI rate rather than a generic 18 ₽ default.
      const requestedRate = Number(body.ratePer1kCharsRub);
      const ratePer1kCharsRub =
        Number.isFinite(requestedRate) && requestedRate > 0
          ? Math.min(5000, requestedRate)
          : resolveTtsRatePer1kChars(modelId);

      const apiBaseRoot = baseStr
        .replace(/\/+$/, '')
        .replace(/\/(chat\/completions|audio\/speech|text-to-speech(?:\/[^/]+)?)$/i, '')
        .replace(/\/+$/, '');
      const elevenOriginBase = apiBaseRoot.replace(/\/v1$/i, '');

      const openAiModelMap: Record<string, string> = {
        eleven_multilingual_v2: 'elevenlabs/eleven-multilingual-v2',
        eleven_turbo_v2_5: 'elevenlabs/eleven-turbo-v2.5',
        eleven_flash_v2_5: 'elevenlabs/eleven-flash-v2.5',
        eleven_v3: 'elevenlabs/eleven-v3',
      };
      const elevenModelMap: Record<string, string> = {
        'elevenlabs/eleven-multilingual-v2': 'eleven_multilingual_v2',
        'elevenlabs/eleven-turbo-v2.5': 'eleven_turbo_v2_5',
        'elevenlabs/eleven-flash-v2.5': 'eleven_flash_v2_5',
        'elevenlabs/eleven-v3': 'eleven_v3',
      };
      const openAiModelId = modelId.includes('/')
        ? modelId
        : (openAiModelMap[modelId] ?? modelId);
      const elevenModelId =
        elevenModelMap[modelId] ??
        (modelId.startsWith('elevenlabs/')
          ? modelId.slice('elevenlabs/'.length).replace(/-/g, '_')
          : modelId);

      const speechUrl = `${apiBaseRoot}/audio/speech`;
      const chatUrl = `${apiBaseRoot}/chat/completions`;
      const elevenUrl = `${elevenOriginBase}/v1/text-to-speech/${encodeURIComponent(voiceId)}`;
      const openAiVoice = resolveTtsOpenAiVoice(voiceId);
      const requestedFormat = resolveTtsResponseFormat(openAiModelId);
      const MIN_AUDIO_BYTES = 1001;

      const normalizeExt = (raw: string): 'mp3' | 'wav' | 'ogg' | 'pcm' => {
        const lower = raw.toLowerCase();
        if (lower.includes('wav')) return 'wav';
        if (lower.includes('ogg')) return 'ogg';
        if (lower.includes('pcm')) return 'pcm';
        return 'mp3';
      };

      const snippet = (raw: string, limit = 220): string =>
        raw.replace(/\s+/g, ' ').trim().slice(0, limit);

      interface TtsAttemptLog {
        attempt: string;
        url: string;
        status: string;
        detail: string;
      }

      const attempts: TtsAttemptLog[] = [];
      let upstreamRes: Response | null = null;
      let audioBuffer: Buffer | null = null;
      let ext: 'mp3' | 'wav' | 'ogg' | 'pcm' = 'mp3';
      let reportedCostJson: unknown = null;
      let ttsMode: 'routerai' | 'elevenlabs' | 'openai' = 'openai';

      // Attempt A: OpenAI-compatible POST /audio/speech
      try {
        console.log(`[tts] Attempt A (audio/speech): ${speechUrl} | model=${openAiModelId} | voice=${openAiVoice}`);
        const resA = await providerFetch(speechUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model: openAiModelId,
            input: text,
            voice: openAiVoice,
            speed,
            response_format: requestedFormat,
          }),
        });

        if (!resA.ok) {
          const errTxt = snippet(await resA.text());
          console.warn(`[tts] Attempt A failed (${resA.status}): ${errTxt}`);
          attempts.push({ attempt: 'A:/audio/speech', url: speechUrl, status: String(resA.status), detail: errTxt });
        } else {
          const contentType = (resA.headers.get('content-type') || 'audio/mpeg').toLowerCase();
          if (contentType.includes('application/json') || contentType.includes('text/html')) {
            const errTxt = snippet(await resA.text());
            console.warn(`[tts] Attempt A returned non-audio (${contentType}): ${errTxt}`);
            attempts.push({ attempt: 'A:/audio/speech', url: speechUrl, status: `${resA.status} (${contentType})`, detail: errTxt });
          } else {
            const buf = Buffer.from(await resA.arrayBuffer());
            if (buf.length >= MIN_AUDIO_BYTES) {
              upstreamRes = resA;
              audioBuffer = buf;
              ext = normalizeExt(contentType);
              ttsMode = 'openai';
              console.log(`[tts] Attempt A succeeded: ${buf.length} bytes (${ext})`);
            } else {
              const detail = `слишком маленький ответ (${buf.length} байт)`;
              console.warn(`[tts] Attempt A rejected: ${detail}`);
              attempts.push({ attempt: 'A:/audio/speech', url: speechUrl, status: String(resA.status), detail });
            }
          }
        }
      } catch (err) {
        const msg = snippet(err instanceof Error ? err.message : String(err));
        console.warn(`[tts] Attempt A network error: ${msg}`);
        attempts.push({ attempt: 'A:/audio/speech', url: speechUrl, status: 'NETWORK_ERROR', detail: msg });
      }

      // Attempt B: RouterAI / OpenAI-compatible POST /chat/completions with audio modality
      if (!audioBuffer) {
        try {
          console.log(`[tts] Attempt B (chat/completions): ${chatUrl} | model=${openAiModelId} | voice=${openAiVoice}`);
          const resB = await providerFetch(chatUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
              model: openAiModelId,
              modalities: ['text', 'audio'],
              audio: {
                voice: openAiVoice,
                format: requestedFormat,
              },
              messages: [
                {
                  role: 'user',
                  content: text,
                },
              ],
            }),
          });

          if (!resB.ok) {
            const errTxt = snippet(await resB.text());
            console.warn(`[tts] Attempt B failed (${resB.status}): ${errTxt}`);
            attempts.push({ attempt: 'B:/chat/completions', url: chatUrl, status: String(resB.status), detail: errTxt });
          } else {
            const rawText = await resB.text();
            let json: {
              choices?: Array<{
                message?: {
                  audio?: { data?: string; format?: string; transcript?: string };
                };
              }>;
              error?: { message?: string } | string;
              usage?: unknown;
            } | null = null;
            try {
              json = JSON.parse(rawText);
            } catch {
              json = null;
            }

            if (!json) {
              const detail = `некорректный JSON: ${snippet(rawText)}`;
              console.warn(`[tts] Attempt B rejected: ${detail}`);
              attempts.push({ attempt: 'B:/chat/completions', url: chatUrl, status: String(resB.status), detail });
            } else {
              const rawAudioData = json?.choices?.[0]?.message?.audio?.data;
              if (typeof rawAudioData !== 'string' || !rawAudioData.trim()) {
                const upstreamErr =
                  typeof json?.error === 'string'
                    ? json.error
                    : json?.error?.message || 'отсутствует choices[0].message.audio.data';
                const detail = snippet(upstreamErr);
                console.warn(`[tts] Attempt B returned no audio: ${detail}`);
                attempts.push({ attempt: 'B:/chat/completions', url: chatUrl, status: String(resB.status), detail });
              } else {
                const cleanBase64 = rawAudioData
                  .trim()
                  .replace(/^data:audio\/[a-z0-9.+-]+;base64,/i, '');
                const buf = Buffer.from(cleanBase64, 'base64');
                if (buf.length >= MIN_AUDIO_BYTES) {
                  upstreamRes = resB;
                  audioBuffer = buf;
                  reportedCostJson = json;
                  ext = normalizeExt(json?.choices?.[0]?.message?.audio?.format || requestedFormat || 'mp3');
                  ttsMode = 'routerai';
                  console.log(`[tts] Attempt B succeeded: ${buf.length} bytes (${ext})`);
                } else {
                  const detail = `слишком маленький base64-аудио буфер (${buf.length} байт)`;
                  console.warn(`[tts] Attempt B rejected: ${detail}`);
                  attempts.push({ attempt: 'B:/chat/completions', url: chatUrl, status: String(resB.status), detail });
                }
              }
            }
          }
        } catch (err) {
          const msg = snippet(err instanceof Error ? err.message : String(err));
          console.warn(`[tts] Attempt B network error: ${msg}`);
          attempts.push({ attempt: 'B:/chat/completions', url: chatUrl, status: 'NETWORK_ERROR', detail: msg });
        }
      }

      // Attempt C: Direct ElevenLabs POST /v1/text-to-speech/{voiceId}
      if (!audioBuffer) {
        try {
          console.log(`[tts] Attempt C (elevenlabs): ${elevenUrl} | model=${elevenModelId} | voice=${voiceId}`);
          const headersC: Record<string, string> = {
            'Content-Type': 'application/json',
            Accept: 'audio/mpeg',
            'xi-api-key': apiKey,
          };
          if (!/api\.elevenlabs\.io/i.test(validatedBaseUrl.hostname)) {
            headersC.Authorization = `Bearer ${apiKey}`;
          }

          const resC = await providerFetch(elevenUrl, {
            method: 'POST',
            headers: headersC,
            body: JSON.stringify({
              text,
              model_id: elevenModelId,
              voice_settings: {
                stability,
                similarity_boost: similarityBoost,
                style,
                use_speaker_boost: true,
                speed,
              },
            }),
          });

          if (!resC.ok) {
            const errTxt = snippet(await resC.text());
            console.warn(`[tts] Attempt C failed (${resC.status}): ${errTxt}`);
            attempts.push({ attempt: 'C:/v1/text-to-speech', url: elevenUrl, status: String(resC.status), detail: errTxt });
          } else {
            const contentType = (resC.headers.get('content-type') || 'audio/mpeg').toLowerCase();
            if (contentType.includes('application/json') || contentType.includes('text/html')) {
              const errTxt = snippet(await resC.text());
              console.warn(`[tts] Attempt C returned non-audio (${contentType}): ${errTxt}`);
              attempts.push({ attempt: 'C:/v1/text-to-speech', url: elevenUrl, status: `${resC.status} (${contentType})`, detail: errTxt });
            } else {
              const buf = Buffer.from(await resC.arrayBuffer());
              if (buf.length >= MIN_AUDIO_BYTES) {
                upstreamRes = resC;
                audioBuffer = buf;
                ext = normalizeExt(contentType);
                ttsMode = 'elevenlabs';
                console.log(`[tts] Attempt C succeeded: ${buf.length} bytes (${ext})`);
              } else {
                const detail = `слишком маленький ответ (${buf.length} байт)`;
                console.warn(`[tts] Attempt C rejected: ${detail}`);
                attempts.push({ attempt: 'C:/v1/text-to-speech', url: elevenUrl, status: String(resC.status), detail });
              }
            }
          }
        } catch (err) {
          const msg = snippet(err instanceof Error ? err.message : String(err));
          console.warn(`[tts] Attempt C network error: ${msg}`);
          attempts.push({ attempt: 'C:/v1/text-to-speech', url: elevenUrl, status: 'NETWORK_ERROR', detail: msg });
        }
      }

      if (!audioBuffer || !upstreamRes) {
        const summary = attempts
          .map((a) => `${a.attempt} [${a.url}] -> ${a.status}${a.detail ? `: ${a.detail}` : ''}`)
          .join(' | ');
        console.error(`[tts] All 3 attempts failed: ${summary}`);
        res.status(502).json({
          error: `Не удалось синтезировать речь (проверены все 3 эндпоинта). ${summary}`,
          attempts,
        });
        return;
      }

      const safeStem =
        (body.title || text)
          .toLowerCase()
          .replace(/[^a-zа-яё0-9_-]+/gi, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 26) || 'voiceover';
      const fileName = `tts_${safeStem}_${Date.now()}.${ext}`;
      if (!fs.existsSync(AUDIO_DIR)) {
        fs.mkdirSync(AUDIO_DIR, { recursive: true });
      }
      const localPath = path.resolve(AUDIO_DIR, fileName);
      if (!localPath.startsWith(AUDIO_DIR + path.sep)) {
        res.status(400).json({ error: 'Некорректное имя аудиофайла.' });
        return;
      }
      fs.writeFileSync(localPath, audioBuffer);

      // Save a real copy inside the chosen workspace folder, under "output/".
      let workspaceRelPath: string | undefined;
      let savedDiskPath = localPath;
      if (body.workspaceFolderPath?.trim()) {
        const resolvedBase = path.resolve(body.workspaceFolderPath.trim());
        if (fs.existsSync(resolvedBase) && fs.statSync(resolvedBase).isDirectory()) {
          const outDir = path.resolve(resolvedBase, 'output');
          if (outDir.startsWith(resolvedBase + path.sep)) {
            if (!fs.existsSync(outDir)) {
              fs.mkdirSync(outDir, { recursive: true });
            }
            const destPath = path.resolve(outDir, fileName);
            if (destPath.startsWith(outDir + path.sep)) {
              try {
                fs.writeFileSync(destPath, audioBuffer);
                workspaceRelPath = `output/${fileName}`;
                savedDiskPath = destPath;
              } catch {
                // Non-fatal if browser directory handle will save instead
              }
            }
          }
        }
      }

      const headerChars = Number(upstreamRes.headers.get('x-character-count'));
      const charCount = Number.isFinite(headerChars) && headerChars > 0 ? headerChars : text.length;

      // Prefer the provider's own charge when it reports one; otherwise fall
      // back to the real RouterAI tariff for this model (not the old 18 ₽).
      const effectiveRate = Number.isFinite(ratePer1kCharsRub) && ratePer1kCharsRub > 0
        ? ratePer1kCharsRub
        : resolveTtsRatePer1kChars(modelId);
      const reportedCost = extractReportedCostRub(upstreamRes.headers, reportedCostJson);
      const costRub = reportedCost !== null
        ? Math.round(reportedCost * 10000) / 10000
        : Math.round((charCount / 1000) * effectiveRate * 10000) / 10000;
      const durationSecEstimate = Math.max(1, Math.round((text.length / (13 * speed)) * 10) / 10);

      res.json({
        ok: true,
        fileName,
        audioUrl: `/api/audio/${fileName}`,
        workspaceRelPath: workspaceRelPath ?? `output/${fileName}`,
        diskPath: savedDiskPath,
        charCount,
        costRub,
        costSource: reportedCost !== null ? 'api' : 'tariff',
        ratePer1kCharsRub: effectiveRate,
        sizeBytes: audioBuffer.length,
        durationSecEstimate,
        mode: ttsMode,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Не удалось выполнить синтез речи.';
      res.status(500).json({ error: msg });
    }
  });

  // Image generation endpoint for the universal Generator node (provider image API + sanitized SVG fallback)
  app.post('/api/generate-image', async (req, res) => {
    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) abortController.abort();
    });

    try {
      const body = req.body as Partial<GenerateRequestBody>;
      const prompt = String(body?.prompt || '').trim();
      if (!prompt) {
        res.status(400).json({ error: 'Промпт для генерации изображения не может быть пустым.' });
        return;
      }

      const format: SceneFormat =
        body.format === '9:16' || body.format === '1:1' || body.format === '16:9'
          ? body.format
          : '16:9';
      const outputName = typeof body.outputName === 'string' ? body.outputName.trim() : '';
      const stem = sanitizeAssetStem(outputName || prompt.slice(0, 32), 'image');
      const apiKey = (body.apiKey ?? body.routerAiKey ?? '').trim() || resolveServerApiKey();
      const base = resolveOpenAiBase(
        (body.apiBaseUrl ?? body.routerAiEndpoint ?? '').trim() || resolveServerApiBaseUrl()
      );
      const validatedBase = validateProviderHttpUrl(base);
      const cleanBase = validatedBase.toString().replace(/\/+$/, '');
      const isLocalProvider = isLoopbackHost(validatedBase.hostname);

      if (!apiKey && !isLocalProvider) {
        res.status(400).json({
          error:
            'Не указан API-ключ. Добавьте ROUTERAI_API_KEY в файл .env или введите ключ в настройках провайдера.',
        });
        return;
      }
      if (!body.modelId?.trim()) {
        res.status(400).json({ error: 'Не выбрана модель для генерации.' });
        return;
      }

      const dims = format === '9:16' ? { w: 1080, h: 1920 } : format === '1:1' ? { w: 1080, h: 1080 } : { w: 1920, h: 1080 };
      let savedInfo: { fileName: string; fullPath: string; ext: 'png' | 'jpg' | 'jpeg' | 'webp' | 'svg'; sizeBytes: number } | null = null;
      let usage: TokenUsage = { prompt_tokens: 0, completion_tokens: 0, cached_tokens: 0 };
      let summary = '';
      let usedFallbackSvg = false;

      // 1. Try real image generation provider first when an image model is selected
      if (body.modelKind === 'image') {
        try {
          const mediaRes = await generateMediaWithProvider(
            {
              prompt,
              modelId: body.modelId,
              modelKind: 'image',
              format,
              linkedImages: body.linkedImages,
              styleVariables: body.styleVariables,
            },
            apiKey,
            cleanBase,
            abortController.signal,
            () => {}
          );
          usage = mediaRes.usage;
          const imgUrl =
            mediaRes.result.cardType === 'file' ? mediaRes.result.previewImageUrl || '' : '';

          if (/^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,/i.test(imgUrl)) {
            const match = /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,([\s\S]+)$/i.exec(imgUrl);
            if (match) {
              const rawExt = match[1].toLowerCase();
              const ext: 'png' | 'jpg' | 'jpeg' | 'webp' | 'svg' =
                rawExt === 'svg+xml' ? 'svg' : rawExt === 'jpeg' ? 'jpg' : (rawExt as 'png' | 'jpg' | 'webp');
              const buf = Buffer.from(match[2], 'base64');
              const safeBuf =
                ext === 'svg' ? Buffer.from(sanitizeGeneratedSvg(buf.toString('utf-8')), 'utf-8') : buf;
              const saved = saveFileConfined(IMAGES_DIR, stem, ext, safeBuf);
              savedInfo = { ...saved, ext, sizeBytes: safeBuf.byteLength };
              summary = `Изображение сохранено в data/images/${saved.fileName}`;
            }
          } else if (/^https?:\/\//i.test(imgUrl)) {
            const validatedImgUrl = validateExternalHttpUrl(imgUrl);
            const imgResp = await providerFetch(validatedImgUrl.toString(), {
              signal: abortController.signal,
            });
            if (imgResp.ok) {
              const arrBuf = await imgResp.arrayBuffer();
              if (arrBuf.byteLength > 0 && arrBuf.byteLength <= 20 * 1024 * 1024) {
                const ctype = (imgResp.headers.get('content-type') || '').toLowerCase();
                const ext: 'png' | 'jpg' | 'webp' = ctype.includes('jpeg') || ctype.includes('jpg')
                  ? 'jpg'
                  : ctype.includes('webp')
                    ? 'webp'
                    : 'png';
                const buf = Buffer.from(arrBuf);
                const saved = saveFileConfined(IMAGES_DIR, stem, ext, buf);
                savedInfo = { ...saved, ext, sizeBytes: buf.byteLength };
                summary = `Изображение сохранено в data/images/${saved.fileName}`;
              }
            }
          }
        } catch (imgErr) {
          console.warn('[generate-image] image model fallback to SVG:', (imgErr as Error)?.message);
        }
      }

      // 2. Fallback: generate crisp, sanitized vector SVG via connected LLM
      if (!savedInfo) {
        usedFallbackSvg = true;
        const styleHint = body.styleVariables
          ? `Style palette: background ${body.styleVariables.backgroundColor || '#111116'}, accent ${body.styleVariables.accentColor || '#6366F1'}, text ${body.styleVariables.textColor || '#F4F4F5'}.`
          : '';
        const svgPrompt = `Create a clean, modern, high-craft vector SVG illustration (${dims.w}x${dims.h}, viewBox="0 0 ${dims.w} ${dims.h}") for: "${prompt}". ${styleHint} Return ONLY raw <svg>...</svg> markup with gradients, crisp geometric shapes, and balanced composition. No <script>, no <foreignObject>, no external URLs, no markdown fences.`;

        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        };
        let rawSvgText = '';
        if (isResponsesApiPreferredUrl(cleanBase)) {
          const r = await providerFetch(`${cleanBase}/responses`, {
            method: 'POST',
            signal: abortController.signal,
            headers: {
              ...headers,
              'User-Agent': 'codex_cli_rs/0.1.0',
              originator: 'codex_cli_rs',
              'OpenAI-Beta': 'responses=experimental',
            },
            body: JSON.stringify({
              model: body.modelId,
              instructions: 'Return only valid SVG markup starting with <svg and ending with </svg>.',
              input: [{ role: 'user', content: svgPrompt }],
              store: false,
              stream: false,
            }),
          });
          if (!r.ok) {
            throw new Error(`API Провайдера (${r.status}): ${(await r.text()).slice(0, 200)}`);
          }
          const extracted = extractResponsesApiPayload(await r.json());
          rawSvgText = extracted.rawContent;
          usage = {
            prompt_tokens: extracted.usage.inputTokens,
            completion_tokens: extracted.usage.outputTokens,
            cached_tokens: extracted.usage.cachedTokens,
          };
        } else {
          const r = await providerFetch(`${cleanBase}/chat/completions`, {
            method: 'POST',
            signal: abortController.signal,
            headers,
            body: JSON.stringify({
              model: body.modelId,
              messages: [
                { role: 'system', content: 'Return only valid SVG markup starting with <svg and ending with </svg>.' },
                { role: 'user', content: svgPrompt },
              ],
              temperature: 0.6,
            }),
          });
          if (!r.ok) {
            throw new Error(`API Провайдера (${r.status}): ${(await r.text()).slice(0, 200)}`);
          }
          const data = (await r.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
            usage?: { prompt_tokens?: number; completion_tokens?: number; cached_tokens?: number };
          };
          rawSvgText = data.choices?.[0]?.message?.content || '';
          usage = {
            prompt_tokens: data.usage?.prompt_tokens ?? 0,
            completion_tokens: data.usage?.completion_tokens ?? 0,
            cached_tokens: data.usage?.cached_tokens ?? 0,
          };
        }

        const sanitizedSvg = sanitizeGeneratedSvg(rawSvgText);
        if (!sanitizedSvg) {
          throw new Error('Модель не вернула корректную SVG-иллюстрацию.');
        }
        const buf = Buffer.from(sanitizedSvg, 'utf-8');
        const saved = saveFileConfined(IMAGES_DIR, stem, 'svg', buf);
        savedInfo = { ...saved, ext: 'svg', sizeBytes: buf.byteLength };
        summary = `Векторное изображение (SVG) сохранено в data/images/${saved.fileName}`;
      }

      const title = outputName.replace(/\.[a-zA-Z0-9]+$/, '') || prompt.slice(0, 36) || savedInfo.fileName;
      res.json({
        result: {
          cardType: 'file',
          title,
          summary,
          fileName: savedInfo.fileName,
          fileExt: savedInfo.ext,
          previewImageUrl: `/api/images/${encodeURIComponent(savedInfo.fileName)}`,
          workspaceRelPath: `images/${savedInfo.fileName}`,
          diskPath: savedInfo.fullPath,
          sizeBytes: savedInfo.sizeBytes,
        },
        usage,
        providerFallbackSvg: usedFallbackSvg,
      });
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        res.status(499).json({ error: 'Остановлено пользователем.' });
        return;
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Ошибка генерации изображения.',
      });
    }
  });

  // Streaming SSE generation endpoint (with automatic non-stream fallback)
  app.post('/api/generate', async (req, res) => {
    const abortController = new AbortController();

    // IMPORTANT: never listen on `req`'s "close" event here.
    // On modern Node (>=16) `req` emits "close" as soon as the request BODY has
    // been fully read — not when the client disconnects — so using it aborts
    // every generation a fraction of a second after it starts (which surfaced
    // in the UI as an instant "Остановлено пользователем" AbortError).
    // `res` "close" is the reliable signal: on a normal finish it fires after
    // res.end() (guarded by writableEnded, so no abort), and it fires early
    // only when the client really went away — including when the user presses
    // "Стоп", because the client aborts the fetch and drops the connection.
    res.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const sendEvent = (event: string, data: unknown) => {
      if (res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const body = req.body as GenerateRequestBody;
      if (!body || (!body.prompt?.trim() && !body.runtimeError)) {
        sendEvent('error', { error: 'Промпт не может быть пустым.' });
        res.end();
        return;
      }

      const apiKey = (body.apiKey ?? body.routerAiKey ?? '').trim() || resolveServerApiKey();
      const base = resolveOpenAiBase(
        (body.apiBaseUrl ?? body.routerAiEndpoint ?? '').trim() || resolveServerApiBaseUrl()
      );

      const validatedBase = validateProviderHttpUrl(base);
      const cleanBase = validatedBase.toString().replace(/\/+$/, '');
      const isLocalProvider = isLoopbackHost(validatedBase.hostname);

      if (!apiKey && !isLocalProvider) {
        sendEvent('error', {
          error:
            'Не указан API-ключ. Добавьте ROUTERAI_API_KEY в файл .env или введите ключ в настройках провайдера (иконка шестерёнки).',
        });
        res.end();
        return;
      }
      if (!body.modelId?.trim()) {
        sendEvent('error', {
          error: 'Сначала загрузите и выберите модель в настройках API-провайдера.',
        });
        res.end();
        return;
      }

      const onProgress = (payload: {
        thinkingText: string;
        telemetry: GenerationTelemetry;
        partialCode?: string;
      }) => {
        sendEvent('progress', payload);
      };

      const origin = resolvePublicOrigin(req);
      const resolvedLinkedImages = resolveLinkedImagesForPrompt(body, origin);
      let premiereMeta: ProbedMediaMetadata | undefined;
      if (body.outputMode === 'premiere-xml' && body.premiereSource) {
        const confinedPath = resolveConfinedMediaPath(body.premiereSource);
        if (!confinedPath) {
          sendEvent('error', { error: 'Исходный медиафайл не найден или недоступен.' });
          res.end();
          return;
        }
        premiereMeta = await probeMediaMetadata(
          confinedPath,
          body.premiereSource.fileName || body.premiereSource.title
        );
      }
      const enrichedBody: GenerateRequestBody = {
        ...body,
        ...(resolvedLinkedImages.length > 0 ? { linkedImages: resolvedLinkedImages } : {}),
        ...(premiereMeta ? { premiereMeta } : {}),
      };

      const finalPayload =
        enrichedBody.modelKind === 'image' || enrichedBody.modelKind === 'video'
          ? await generateMediaWithProvider(
              enrichedBody,
              apiKey,
              cleanBase,
              abortController.signal,
              onProgress
            )
          : await generateTextWithStream(
              enrichedBody,
              apiKey,
              cleanBase,
              abortController.signal,
              onProgress
            );

      if (!abortController.signal.aborted) {
        sendEvent('done', finalPayload);
      }
      res.end();
    } catch (error) {
      if (abortController.signal.aborted || (error instanceof Error && error.name === 'AbortError')) {
        if (!res.writableEnded) {
          sendEvent('error', { error: 'Генерация остановлена.' });
          res.end();
        }
        return;
      }
      const message = error instanceof Error ? error.message : 'Неизвестная ошибка генерации.';
      if (!res.writableEnded) {
        sendEvent('error', { error: message });
        res.end();
      }
    }
  });

  // ---------------------------------------------------------------------------
  //  Real frame-by-frame HTML scene render (SSE progress)
  //
  //  Replaces the old placeholder that produced 15s of black video: the scene's
  //  own HTML is screenshotted frame by frame in headless Chromium and encoded
  //  with ffmpeg, reporting true 0..100% progress.
  // ---------------------------------------------------------------------------
  // Active render registry so POST /api/render-video/cancel kills Chrome/FFmpeg immediately.
  const activeRenders = new Map<string, { abort: () => void; killNow: () => void }>();

  // ---------------------------------------------------------------------------
  //  Headless-browser self-test (diagnostics for "spawn EPERM")
  //
  //  Opens about:blank through the very same launcher the video renderer uses
  //  and reports which browser/strategy combination actually worked. This makes
  //  a browser-launch failure debuggable without starting a real render.
  // ---------------------------------------------------------------------------
  app.get('/api/render-video/browser-check', async (_req, res) => {
    const candidates = resolveBrowserCandidates();
    const driverBrowser = await resolveDriverBrowserPath();
    if (driverBrowser) candidates.unshift(driverBrowser);
    if (candidates.length === 0) {
      res.status(500).json({
        ok: false,
        error: 'Не найден Chrome или Edge. Установите браузер либо задайте путь в CHROME_PATH.',
      });
      return;
    }
    const profileDir = createAppTempDir('crods-browser-check-');
    let launched: Awaited<ReturnType<typeof launchHeadlessBrowser>> | null = null;
    try {
      launched = await launchHeadlessBrowser(candidates, profileDir);
      // The same first step the renderer performs: a blank target over CDP.
      const { targetId } = await launched.cdp.send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await launched.cdp.send('Target.attachToTarget', { targetId, flatten: true });
      await launched.cdp.send('Page.enable', {}, sessionId);
      const title = await launched.cdp.send(
        'Runtime.evaluate',
        { expression: 'document.URL', returnByValue: true },
        sessionId
      );
      res.json({
        ok: true,
        browser: launched.browser.label,
        browserPath: launched.browser.path,
        port: launched.port,
        candidates: candidates.map((c) => `${c.label} :: ${c.path}`),
        pageUrl: title?.result?.value ?? null,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
        candidates: candidates.map((c) => `${c.label} :: ${c.path}`),
      });
    } finally {
      // Browser.close is what actually stops a browser launched via a wrapper.
      if (launched) {
        try { await launched.cdp.send('Browser.close', {}, undefined, 1500); } catch {}
        try { launched.cdp.close(); } catch {}
      }
      killProcessTree(launched?.child);
      setTimeout(() => {
        try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch {}
      }, 600);
    }
  });

  app.post('/api/render-video/cancel', (req, res) => {
    const body = (req.body || {}) as { cardId?: string };
    const cardId = typeof body.cardId === 'string' ? body.cardId.trim() : '';
    let cancelled = 0;

    const killEntry = (key: string, entry: { abort: () => void; killNow: () => void }) => {
      try { entry.abort(); } catch {}
      try { entry.killNow(); } catch {}
      activeRenders.delete(key);
      cancelled++;
    };

    if (cardId) {
      const entry = activeRenders.get(cardId);
      if (entry) killEntry(cardId, entry);
    } else {
      for (const [key, entry] of Array.from(activeRenders.entries())) {
        killEntry(key, entry);
      }
    }

    res.json({ ok: true, cancelled });
  });

  app.post('/api/render-video', async (req, res) => {
    const body = (req.body || {}) as {
      cardId?: string;
      title?: string;
      format?: SceneFormat;
      durationSec?: number;
      fps?: number;
      html?: string;
      code?: string;
      workspaceFolderPath?: string;
      remotionCompositionId?: string;
      linkedAudioDiskPath?: string;
      linkedAudioWorkspaceRelPath?: string;
      linkedAudioUrl?: string;
      linkedAudioDataUrl?: string;
      sfxVolume?: number;
      audioTracks?: Array<{
        id?: string;
        diskPath?: string;
        workspaceRelPath?: string;
        audioUrl?: string;
        audioDataUrl?: string;
        startSec?: number;
        volume?: number;
      }>;
      duckingRules?: AudioDuckingRuleInput[];
      videoTrim?: VideoTrimInput;
    };

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const sendEvent = (event: string, data: unknown) => {
      if (res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const fail = (message: string) => {
      if (res.writableEnded) return;
      sendEvent('error', { error: message });
      res.end();
    };

    const renderKey = (body.cardId || `render-${Date.now()}`).trim();
    const abortController = new AbortController();
    let activeKillFn: (() => void) | null = null;
    const prevActive = activeRenders.get(renderKey);
    if (prevActive) {
      try { prevActive.abort(); } catch {}
      try { prevActive.killNow(); } catch {}
    }
    activeRenders.set(renderKey, {
      abort: () => abortController.abort(),
      killNow: () => activeKillFn?.(),
    });

    res.on('close', () => {
      if (!res.writableEnded) abortController.abort();
    });

    const RENDER_TIMEOUT_MS = 10 * 60 * 1000;
    const renderTimeout = setTimeout(() => {
      abortController.abort();
    }, RENDER_TIMEOUT_MS);
    try {
      req.setTimeout(RENDER_TIMEOUT_MS);
      res.setTimeout(RENDER_TIMEOUT_MS);
    } catch {}

    const tempAudioDirs: string[] = [];
    try {
      const html = (body.html ?? body.code ?? '').trim();
      if (!html) {
        fail(
          'Не передан код HTML-сцены для рендера. Откройте карточку сцены и запустите рендер заново.'
        );
        return;
      }

      const format: SceneFormat = body.format || '9:16';
      const dims =
        format === '9:16'
          ? { w: 1080, h: 1920 }
          : format === '1:1'
            ? { w: 1080, h: 1080 }
            : { w: 1920, h: 1080 };

      const requestedDuration = Number(body.durationSec);
      const sceneDurationSec = Math.min(
        120,
        Math.max(
          1,
          Number.isFinite(requestedDuration) && requestedDuration > 0 ? requestedDuration : 15
        )
      );
      const requestedFps = Number(body.fps);
      const fps = Math.min(60, Math.max(15, Number.isFinite(requestedFps) && requestedFps > 0 ? requestedFps : 30));

      const safeTitle =
        (body.title || 'scene')
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/gi, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 28) || 'scene';
      const fileName = `${safeTitle}_${Date.now()}.mp4`;

      const customDir =
        body.workspaceFolderPath && fs.existsSync(path.resolve(body.workspaceFolderPath))
          ? path.resolve(body.workspaceFolderPath)
          : null;
      const renderOutPath = path.join(RENDERS_DIR, fileName);

      let workspaceOutDir: string | null = null;
      if (customDir) {
        const candidateOut = path.resolve(customDir, 'output');
        if (candidateOut.startsWith(customDir + path.sep)) {
          try {
            if (!fs.existsSync(candidateOut)) fs.mkdirSync(candidateOut, { recursive: true });
            workspaceOutDir = candidateOut;
          } catch {
            workspaceOutDir = customDir;
          }
        }
      }
      const workspaceOutPath = workspaceOutDir ? path.resolve(workspaceOutDir, fileName) : null;

      // Safe helper to resolve one audio track from allowed locations or validated base64 audio data URL.
      const resolveAudioSourcePath = (src: {
        diskPath?: string;
        workspaceRelPath?: string;
        audioUrl?: string;
        audioDataUrl?: string;
      }): string | null => {
        if (src.audioUrl) {
          const rawUrl = src.audioUrl.trim();
          const urlMounts: Array<[string, string]> = [
            ['/api/audio/', AUDIO_DIR],
            ['/audio/', AUDIO_DIR],
            ['/api/media/', MEDIA_DIR],
            ['/media/', MEDIA_DIR],
          ];
          let urlPathname = rawUrl;
          try {
            urlPathname = new URL(rawUrl, 'http://127.0.0.1').pathname;
          } catch {
            // keep raw
          }
          for (const [prefix, dir] of urlMounts) {
            if (urlPathname.startsWith(prefix)) {
              let subPath = urlPathname.slice(prefix.length);
              try {
                subPath = decodeURIComponent(subPath);
              } catch {
                // keep raw
              }
              const candidate = path.resolve(dir, subPath.replace(/^[/\\]+/, ''));
              if (candidate.startsWith(path.resolve(dir) + path.sep) && fs.existsSync(candidate)) {
                return candidate;
              }
            }
          }
        }
        if (src.diskPath) {
          const candidate = path.resolve(src.diskPath);
          const allowed =
            candidate.startsWith(DATA_DIR + path.sep) ||
            (customDir !== null && candidate.startsWith(customDir + path.sep));
          if (allowed && fs.existsSync(candidate)) return candidate;
        }
        if (src.workspaceRelPath) {
          const rel = src.workspaceRelPath.replace(/^[/\\]+/, '');
          if (customDir) {
            const candidate = path.resolve(customDir, rel);
            if (candidate.startsWith(customDir + path.sep) && fs.existsSync(candidate)) {
              return candidate;
            }
          }
          const dataCand = path.resolve(DATA_DIR, rel);
          if (dataCand.startsWith(DATA_DIR + path.sep) && fs.existsSync(dataCand)) {
            return dataCand;
          }
        }
        if (typeof src.audioDataUrl === 'string') {
          const match = /^data:audio\/(mpeg|mp3|wav|x-wav|ogg|mp4|x-m4a|aac|webm);base64,(.+)$/is.exec(
            src.audioDataUrl.trim()
          );
          if (match) {
            const subtype = match[1].toLowerCase();
            const ext =
              subtype === 'mpeg' || subtype === 'mp3'
                ? 'mp3'
                : subtype === 'x-wav' || subtype === 'wav'
                  ? 'wav'
                  : subtype === 'x-m4a' || subtype === 'mp4'
                    ? 'm4a'
                    : subtype === 'ogg'
                      ? 'ogg'
                      : subtype === 'aac'
                        ? 'aac'
                        : 'webm';
            const buffer = Buffer.from(match[2], 'base64');
            if (buffer.length > 0 && buffer.length <= 30 * 1024 * 1024) {
              const dir = createAppTempDir('crods-audio-');
              tempAudioDirs.push(dir);
              const tmpPath = path.join(dir, `track.${ext}`);
              fs.writeFileSync(tmpPath, buffer);
              return tmpPath;
            }
          }
        }
        return null;
      };

      const resolvedTracks: ResolvedAudioTrackInput[] = [];
      if (Array.isArray(body.audioTracks) && body.audioTracks.length > 0) {
        for (let i = 0; i < body.audioTracks.length; i++) {
          const raw = body.audioTracks[i];
          const trackPath = resolveAudioSourcePath(raw);
          if (!trackPath) continue;
          const dur = await resolveMediaDurationSec(trackPath);
          const rawStart = Number(raw.startSec);
          const rawVol = Number(raw.volume);
          resolvedTracks.push({
            id: String(raw.id || `track-${i}`),
            path: trackPath,
            startSec: Number.isFinite(rawStart) ? Math.max(0, Math.min(120, rawStart)) : 0,
            volume: Number.isFinite(rawVol) ? Math.max(0, Math.min(2, rawVol)) : 1,
            durationSec: dur,
          });
        }
      } else {
        const singlePath = resolveAudioSourcePath({
          diskPath: body.linkedAudioDiskPath,
          workspaceRelPath: body.linkedAudioWorkspaceRelPath,
          audioUrl: body.linkedAudioUrl,
          audioDataUrl: body.linkedAudioDataUrl,
        });
        if (singlePath) {
          const dur = await resolveMediaDurationSec(singlePath);
          resolvedTracks.push({
            id: 'primary',
            path: singlePath,
            startSec: 0,
            volume: 1,
            durationSec: dur,
          });
        }
      }

      const maxAudioEndSec = resolvedTracks.reduce(
        (acc, t) => Math.max(acc, t.startSec + t.durationSec),
        0
      );
      const targetDurationSec = Math.max(
        1,
        Math.min(120, Math.max(sceneDurationSec, maxAudioEndSec))
      );

      sendEvent('progress', {
        percent: 1,
        renderedFrames: 0,
        totalFrames: Math.ceil(targetDurationSec * fps),
        stage: `Подготовка рендера ${dims.w}×${dims.h} · ${Math.ceil(targetDurationSec * fps)} кадров...`,
      });

      const sfxVolume =
        typeof body.sfxVolume === 'number' && Number.isFinite(body.sfxVolume)
          ? Math.max(0, Math.min(2, body.sfxVolume))
          : 0.35;

      const sanitizedDuckingRules: AudioDuckingRuleInput[] = Array.isArray(body.duckingRules)
        ? body.duckingRules
            .filter(
              (r): r is AudioDuckingRuleInput =>
                Boolean(r) &&
                typeof r.voiceId === 'string' &&
                typeof r.musicId === 'string' &&
                typeof r.level === 'number' &&
                Number.isFinite(r.level)
            )
            .slice(0, 12)
            .map((r) => ({
              voiceId: r.voiceId,
              musicId: r.musicId,
              level: Math.max(0.1, Math.min(0.5, r.level)),
            }))
        : [];

      const renderResult = await renderHtmlSceneToMp4({
        html,
        width: dims.w,
        height: dims.h,
        fps,
        durationSec: targetDurationSec,
        outputPath: renderOutPath,
        audioInputPath: resolvedTracks[0]?.path ?? null,
        audioDurationSec: resolvedTracks[0]?.durationSec ?? undefined,
        audioTracks: resolvedTracks,
        duckingRules: sanitizedDuckingRules,
        sfxVolume,
        videoTrim: body.videoTrim,
        signal: abortController.signal,
        onRegisterProcess: (killFn) => {
          activeKillFn = killFn;
        },
        onProgress: (p) => sendEvent('progress', p),
      });

      let workspaceRelPath: string | undefined;
      let savedDiskPath = renderOutPath;
      if (workspaceOutPath && customDir) {
        try {
          fs.copyFileSync(renderOutPath, workspaceOutPath);
          workspaceRelPath = `output/${fileName}`;
          savedDiskPath = workspaceOutPath;
        } catch {}
      }

      sendEvent('done', {
        percent: 100,
        renderedFrames: renderResult.frames,
        totalFrames: renderResult.framesToRender,
        stage: 'Готово',
        fileName,
        mediaUrl: `/api/renders/${fileName}`,
        workspaceRelPath,
        diskPath: savedDiskPath,
        durationSec: renderResult.durationSec,
        hasAudio: resolvedTracks.length > 0 || Boolean(renderResult.capturedSfx),
      });
      res.end();
    } catch (err) {
      if (abortController.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
        fail('Рендер остановлен.');
        return;
      }
      fail(err instanceof Error ? err.message : 'Неизвестная ошибка рендера.');
    } finally {
      clearTimeout(renderTimeout);
      if (activeRenders.get(renderKey)) {
        activeRenders.delete(renderKey);
      }
      for (const dir of tempAudioDirs) {
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
      }
    }
  });

  app.post('/api/premiere-xml', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        source?: PremiereSourceInput;
        silenceThresholdDb?: number;
        minPauseSec?: number;
        sequenceName?: string;
      };
      if (!body.source) {
        res.status(400).json({ error: 'Не подключён исходный медиафайл.' });
        return;
      }
      const filePath = resolveConfinedMediaPath(body.source);
      if (!filePath) {
        res.status(404).json({ error: 'Медиафайл не найден на диске или вне разрешённых папок.' });
        return;
      }
      const meta = await probeMediaMetadata(filePath, body.source.fileName || body.source.title);
      const effectiveDuration =
        meta.durationSec > 0
          ? meta.durationSec
          : Number(body.source.durationSec) > 0
            ? Number(body.source.durationSec)
            : 0;
      if (effectiveDuration <= 0) {
        res.status(422).json({ error: 'Не удалось определить длительность исходного файла.' });
        return;
      }
      const thresholdDb = Number.isFinite(Number(body.silenceThresholdDb))
        ? Number(body.silenceThresholdDb)
        : -30;
      const minPauseSec = Number.isFinite(Number(body.minPauseSec))
        ? Number(body.minPauseSec)
        : 0.5;
      const segments = await detectSpeechSegments(filePath, effectiveDuration, thresholdDb, minPauseSec);
      const keptDurationSec = segments.reduce((acc, s) => acc + Math.max(0, s.endSec - s.startSec), 0);
      const seqName = (body.sequenceName || body.source.title || 'rough_cut').trim().slice(0, 80);
      const filePathUrl = `file://localhost/${filePath.replace(/\\/g, '/')}`;
      const xmlContent = buildPremiereFcp7Xml({
        sequenceName: seqName,
        fileName: meta.fileName,
        filePathUrl,
        width: meta.width,
        height: meta.height,
        fps: meta.fps,
        durationSec: effectiveDuration,
        hasVideo: meta.hasVideo || !meta.hasAudio,
        hasAudio: meta.hasAudio,
        segments,
      });
      const saved = saveFileConfined(FILES_DIR, `rough_cut_${seqName}`, 'xml', xmlContent);
      res.json({
        xmlUrl: `/api/files/${encodeURIComponent(saved.fileName)}`,
        xmlFileName: saved.fileName,
        xmlContent,
        clipsCount: segments.length,
        keptDurationSec: Number(keptDurationSec.toFixed(2)),
        sourceDurationSec: Number(effectiveDuration.toFixed(2)),
        sourceFps: meta.fps,
        workspaceRelPath: `files/${saved.fileName}`,
        diskPath: saved.fullPath,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Ошибка локального создания Premiere XML.',
      });
    }
  });

  /** Checks availability and first version line of a CLI binary without using a shell. */
  const checkCliBinary = (bin: string, args: string[]): Promise<{ ok: boolean; version?: string }> =>
    new Promise((resolve) => {
      let out = '';
      let settled = false;
      let child: ReturnType<typeof spawn> | null = null;
      const finish = (ok: boolean, version?: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ ok, version });
      };
      const timer = setTimeout(() => {
        killProcessTree(child);
        finish(false);
      }, 5000);
      try {
        child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
      } catch {
        finish(false);
        return;
      }
      const onData = (c: Buffer) => {
        if (out.length < 400) out += c.toString('utf8');
      };
      child.stdout?.on('data', onData);
      child.stderr?.on('data', onData);
      child.on('error', () => finish(false));
      child.on('close', (code) => {
        const firstLine = out.split(/\r?\n/)[0]?.trim() || '';
        finish(code === 0, firstLine ? firstLine.slice(0, 96) : undefined);
      });
    });

  interface LocalWhisperInfo {
    engine: 'whisper.cpp' | 'whisper.cpp (CUDA)' | 'faster-whisper' | 'whisper CLI';
    binPath: string;
    modelPath?: string;
    modelName?: string;
    isCuda?: boolean;
  }

  const resolveLocalWhisper = async (): Promise<LocalWhisperInfo | null> => {
    const userProfile = process.env.USERPROFILE || os.homedir() || '';
    const desktopWhisper = userProfile ? path.join(userProfile, 'Desktop', '_tools', 'whisper') : '';
    const searchDirs = [
      ...(desktopWhisper ? [path.join(desktopWhisper, 'gpu'), desktopWhisper] : []),
      path.join(APP_ROOT, 'bin', 'whisper'),
      path.join(process.cwd(), 'bin', 'whisper'),
    ];
    const binCandidates =
      process.platform === 'win32'
        ? ['whisper-cli.exe', 'main.exe', 'whisper.exe', 'whisper.cmd']
        : ['whisper-cli', 'main', 'whisper'];

    const preferredModels = [
      'ggml-large-v3-turbo.bin',
      'ggml-large-v3.bin',
      'ggml-large-v2.bin',
      'ggml-large.bin',
      'ggml-medium.bin',
      'ggml-small.bin',
      'ggml-base.bin',
      'ggml-tiny.bin',
    ];

    const findBestModelInDirs = (dirs: string[]): { modelPath: string; modelName: string } | null => {
      const seen = new Set<string>();
      const collected: Array<{ fullPath: string; name: string }> = [];
      for (const d of dirs) {
        const rd = path.resolve(d);
        if (seen.has(rd)) continue;
        seen.add(rd);
        try {
          if (!fs.existsSync(rd) || !fs.statSync(rd).isDirectory()) continue;
          for (const f of fs.readdirSync(rd)) {
            if (/^ggml-.*\.bin$/i.test(f)) {
              collected.push({ fullPath: path.join(rd, f), name: f });
            }
          }
        } catch {
          // ignore
        }
      }
      for (const m of preferredModels) {
        const hit = collected.find((c) => c.name.toLowerCase() === m.toLowerCase());
        if (hit) return { modelPath: hit.fullPath, modelName: hit.name };
      }
      if (collected.length > 0) {
        return { modelPath: collected[0].fullPath, modelName: collected[0].name };
      }
      return null;
    };

    for (const dir of searchDirs) {
      try {
        if (!fs.existsSync(dir)) continue;
        const files = fs.readdirSync(dir);
        let foundBin = '';
        for (const name of binCandidates) {
          const hit = files.find((f) => f.toLowerCase() === name.toLowerCase());
          if (hit) {
            foundBin = path.join(dir, hit);
            break;
          }
        }
        if (!foundBin) continue;

        const parentDir = path.dirname(dir);
        const modelDirs = [
          dir,
          path.join(dir, 'models'),
          parentDir,
          path.join(parentDir, 'models'),
          ...(desktopWhisper ? [desktopWhisper, path.join(desktopWhisper, 'models')] : []),
        ];
        const foundModel = findBestModelInDirs(modelDirs);
        if (!foundModel) continue;

        const hasCudaDll = files.some((f) => /^(ggml-cuda|cublas\d*|cudart\d*).*\.dll$/i.test(f));
        const isGpuFolder = path.basename(dir).toLowerCase() === 'gpu';
        const isCuda = hasCudaDll || isGpuFolder;

        return {
          engine: isCuda ? 'whisper.cpp (CUDA)' : 'whisper.cpp',
          binPath: foundBin,
          modelPath: foundModel.modelPath,
          modelName: foundModel.modelName,
          isCuda,
        };
      } catch {
        // ignore unreadable dir
      }
    }

    const fasterCheck = await checkCliBinary('faster-whisper', ['--help']).catch(() => ({ ok: false }));
    if (fasterCheck.ok) {
      return { engine: 'faster-whisper', binPath: 'faster-whisper' };
    }
    const whisperCliCheck = await checkCliBinary('whisper', ['--help']).catch(() => ({ ok: false }));
    if (whisperCliCheck.ok) {
      return { engine: 'whisper CLI', binPath: 'whisper' };
    }
    return null;
  };

  app.get('/api/system-check', async (_req, res) => {
    try {
      const ffmpegBin = resolveFfmpegExecutable();
      const ffprobeBin = resolveFfprobeExecutable();
      const [ffmpegCheck, ffprobeCheck, driverBrowser, localWhisper] = await Promise.all([
        checkCliBinary(ffmpegBin, ['-version']),
        checkCliBinary(ffprobeBin, ['-version']),
        resolveDriverBrowserPath().catch(() => null),
        resolveLocalWhisper(),
      ]);
      const browserCandidates = resolveBrowserCandidates();
      const matchedCandidate = browserCandidates.find((b) => {
        try {
          return fs.existsSync(b.path);
        } catch {
          return false;
        }
      });
      const resolvedBrowser = driverBrowser || matchedCandidate || null;
      res.json({
        ffmpeg: ffmpegCheck.ok,
        ffmpegVersion: ffmpegCheck.version || '',
        ffmpegPath: ffmpegCheck.ok ? ffmpegBin : '',
        ffprobe: ffprobeCheck.ok,
        ffprobeVersion: ffprobeCheck.version || '',
        ffprobePath: ffprobeCheck.ok ? ffprobeBin : '',
        browser: Boolean(resolvedBrowser),
        browserLabel: resolvedBrowser?.label || '',
        whisper: Boolean(localWhisper),
        whisperEngine: localWhisper?.engine || '',
        whisperModel: localWhisper?.modelName || '',
        whisperPath: localWhisper?.binPath || '',
        installCmd: 'winget install Gyan.FFmpeg',
        routerAiUrl: 'https://routerai.ru/p/66FSDES3',
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Ошибка диагностики системы.',
      });
    }
  });

  let activeFfmpegInstallPromise: Promise<{
    ok: boolean;
    ffmpeg: boolean;
    ffmpegVersion: string;
    ffmpegPath: string;
    ffprobe: boolean;
    ffprobeVersion: string;
    ffprobePath: string;
  }> | null = null;

  app.post('/api/install-ffmpeg', async (_req, res) => {
    try {
      if (process.platform !== 'win32') {
        res.status(400).json({
          error:
            'Автоустановка рассчитана на Windows. На Linux/macOS установите ffmpeg через системный пакетный менеджер (apt/brew).',
        });
        return;
      }

      if (!activeFfmpegInstallPromise) {
        activeFfmpegInstallPromise = (async () => {
          const binDir = path.join(APP_ROOT, 'bin');
          fs.mkdirSync(binDir, { recursive: true });
          const tempRoot = createAppTempDir('crods-ffmpeg-');
          const zipPath = path.join(tempRoot, 'ffmpeg-release-essentials.zip');
          const extractDir = path.join(tempRoot, 'extracted');

          try {
            const downloadUrl = 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip';
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 180000);
            let resp: Response;
            try {
              resp = await providerFetch(downloadUrl, {
                method: 'GET',
                redirect: 'follow',
                signal: controller.signal,
              });
            } finally {
              clearTimeout(timeout);
            }

            if (!resp.ok || !resp.body) {
              throw new Error(`Не удалось скачать архив FFmpeg (HTTP ${resp.status}).`);
            }

            const nodeStream = Readable.fromWeb(resp.body as unknown as import('stream/web').ReadableStream);
            await pipeline(nodeStream, fs.createWriteStream(zipPath));

            fs.mkdirSync(extractDir, { recursive: true });
            await new Promise<void>((resolve, reject) => {
              const escapedZip = zipPath.replace(/'/g, "''");
              const escapedDest = extractDir.replace(/'/g, "''");
              const ps = spawn(
                'powershell.exe',
                [
                  '-NoProfile',
                  '-NonInteractive',
                  '-Command',
                  `Expand-Archive -LiteralPath '${escapedZip}' -DestinationPath '${escapedDest}' -Force`,
                ],
                { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }
              );
              let errOut = '';
              ps.stderr?.on('data', (chunk: Buffer) => {
                if (errOut.length < 1000) errOut += chunk.toString('utf8');
              });
              ps.on('error', (err) => reject(err));
              ps.on('close', (code) => {
                if (code === 0) resolve();
                else reject(new Error(errOut.trim() || `Ошибка распаковки архива (код ${code})`));
              });
            });

            const foundBinaries: { ffmpeg?: string; ffprobe?: string } = {};
            const walkExtract = (dir: string) => {
              for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
                const full = path.join(dir, entry.name);
                if (entry.isDirectory()) {
                  walkExtract(full);
                } else if (entry.isFile()) {
                  const low = entry.name.toLowerCase();
                  if (low === 'ffmpeg.exe' && !foundBinaries.ffmpeg) foundBinaries.ffmpeg = full;
                  if (low === 'ffprobe.exe' && !foundBinaries.ffprobe) foundBinaries.ffprobe = full;
                }
              }
            };
            walkExtract(extractDir);

            if (!foundBinaries.ffmpeg || !foundBinaries.ffprobe) {
              throw new Error('В скачанном архиве не найдены ffmpeg.exe и ffprobe.exe.');
            }

            const installBinary = (src: string, targetName: string) => {
              const dst = path.join(binDir, targetName);
              const tmpDst = `${dst}.new`;
              fs.copyFileSync(src, tmpDst);
              if (fs.existsSync(dst)) {
                try {
                  fs.unlinkSync(dst);
                } catch {
                  // ignore
                }
              }
              fs.renameSync(tmpDst, dst);
            };

            installBinary(foundBinaries.ffmpeg, 'ffmpeg.exe');
            installBinary(foundBinaries.ffprobe, 'ffprobe.exe');

            const ffmpegBin = resolveFfmpegExecutable();
            const ffprobeBin = resolveFfprobeExecutable();
            const [ffmpegCheck, ffprobeCheck] = await Promise.all([
              checkCliBinary(ffmpegBin, ['-version']),
              checkCliBinary(ffprobeBin, ['-version']),
            ]);

            if (!ffmpegCheck.ok || !ffprobeCheck.ok) {
              throw new Error('Бинарники установлены, но проверка --version завершилась ошибкой.');
            }

            return {
              ok: true,
              ffmpeg: ffmpegCheck.ok,
              ffmpegVersion: ffmpegCheck.version || '',
              ffmpegPath: ffmpegBin,
              ffprobe: ffprobeCheck.ok,
              ffprobeVersion: ffprobeCheck.version || '',
              ffprobePath: ffprobeBin,
            };
          } finally {
            try {
              fs.rmSync(tempRoot, { recursive: true, force: true });
            } catch {
              // ignore cleanup errors
            }
          }
        })().finally(() => {
          activeFfmpegInstallPromise = null;
        });
      }

      const result = await activeFfmpegInstallPromise;
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Ошибка установки FFmpeg.',
      });
    }
  });

  let activeWhisperInstallPromise: Promise<{
    ok: boolean;
    whisper: boolean;
    whisperEngine: string;
    whisperModel: string;
    whisperPath: string;
  }> | null = null;

  app.post('/api/install-whisper', async (_req, res) => {
    try {
      if (process.platform !== 'win32') {
        res.status(400).json({
          error:
            'Автоустановка Whisper рассчитана на Windows. На Linux/macOS установите whisper.cpp или faster-whisper вручную.',
        });
        return;
      }

      if (!activeWhisperInstallPromise) {
        activeWhisperInstallPromise = (async () => {
          const whisperDir = path.join(APP_ROOT, 'bin', 'whisper');
          fs.mkdirSync(whisperDir, { recursive: true });
          const tempRoot = createAppTempDir('crods-whisper-');
          const zipPath = path.join(tempRoot, 'whisper-bin-x64.zip');
          const extractDir = path.join(tempRoot, 'extracted');

          try {
            const downloadFile = async (urls: string[], destPath: string, timeoutMs: number) => {
              let lastErr: Error | null = null;
              for (const url of urls) {
                const controller = new AbortController();
                const timer = setTimeout(() => controller.abort(), timeoutMs);
                try {
                  const resp = await providerFetch(url, {
                    method: 'GET',
                    redirect: 'follow',
                    headers: {
                      'User-Agent': 'CRODS-STUDIO',
                    },
                    signal: controller.signal,
                  });
                  if (!resp.ok || !resp.body) {
                    throw new Error(`HTTP ${resp.status} (${url})`);
                  }
                  const nodeStream = Readable.fromWeb(
                    resp.body as unknown as import('stream/web').ReadableStream
                  );
                  await pipeline(nodeStream, fs.createWriteStream(destPath));
                  return;
                } catch (e) {
                  lastErr = e instanceof Error ? e : new Error(String(e));
                } finally {
                  clearTimeout(timer);
                }
              }
              throw lastErr || new Error('Не удалось скачать файл.');
            };

            // 1. Resolve latest Windows whisper.cpp x64 archive via GitHub Releases API
            const releaseZipUrls: string[] = [];
            try {
              const metaController = new AbortController();
              const metaTimer = setTimeout(() => metaController.abort(), 15000);
              try {
                const metaResp = await providerFetch(
                  'https://api.github.com/repos/ggml-org/whisper.cpp/releases/latest',
                  {
                    method: 'GET',
                    redirect: 'follow',
                    headers: {
                      'User-Agent': 'CRODS-STUDIO',
                      Accept: 'application/vnd.github+json',
                    },
                    signal: metaController.signal,
                  }
                );
                if (metaResp.ok) {
                  const releaseData = (await metaResp.json()) as {
                    assets?: Array<{ name?: string; browser_download_url?: string }>;
                  };
                  const assets = Array.isArray(releaseData.assets) ? releaseData.assets : [];
                  const exactMatch = assets.find(
                    (a) =>
                      typeof a?.name === 'string' &&
                      a.name.toLowerCase() === 'whisper-bin-x64.zip' &&
                      typeof a.browser_download_url === 'string'
                  );
                  const fallbackMatch =
                    exactMatch ??
                    assets.find(
                      (a) =>
                        typeof a?.name === 'string' &&
                        /^whisper-bin.*x64.*\.zip$/i.test(a.name) &&
                        typeof a.browser_download_url === 'string'
                    );
                  if (fallbackMatch?.browser_download_url) {
                    releaseZipUrls.push(fallbackMatch.browser_download_url);
                  }
                }
              } finally {
                clearTimeout(metaTimer);
              }
            } catch {
              // Fall through to direct latest download URL below
            }

            const directFallbackZip =
              'https://github.com/ggml-org/whisper.cpp/releases/latest/download/whisper-bin-x64.zip';
            if (!releaseZipUrls.includes(directFallbackZip)) {
              releaseZipUrls.push(directFallbackZip);
            }

            await downloadFile(releaseZipUrls, zipPath, 240000);

            fs.mkdirSync(extractDir, { recursive: true });
            await new Promise<void>((resolve, reject) => {
              const escapedZip = zipPath.replace(/'/g, "''");
              const escapedDest = extractDir.replace(/'/g, "''");
              const ps = spawn(
                'powershell.exe',
                [
                  '-NoProfile',
                  '-NonInteractive',
                  '-Command',
                  `Expand-Archive -LiteralPath '${escapedZip}' -DestinationPath '${escapedDest}' -Force`,
                ],
                { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }
              );
              let errOut = '';
              ps.stderr?.on('data', (chunk: Buffer) => {
                if (errOut.length < 1000) errOut += chunk.toString('utf8');
              });
              ps.on('error', (err) => reject(err));
              ps.on('close', (code) => {
                if (code === 0) resolve();
                else reject(new Error(errOut.trim() || `Ошибка распаковки архива (код ${code})`));
              });
            });

            // Copy whisper-cli.exe / main.exe and all runtime DLLs flat into bin/whisper/
            let foundMainExe = '';
            const walkWhisper = (dir: string) => {
              for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
                const full = path.join(dir, entry.name);
                if (entry.isDirectory()) {
                  walkWhisper(full);
                } else if (entry.isFile()) {
                  const low = entry.name.toLowerCase();
                  if (
                    low === 'whisper-cli.exe' ||
                    low === 'main.exe' ||
                    low.endsWith('.dll')
                  ) {
                    const dst = path.join(whisperDir, entry.name);
                    fs.copyFileSync(full, dst);
                    if (low === 'whisper-cli.exe' || (low === 'main.exe' && !foundMainExe)) {
                      foundMainExe = dst;
                    }
                  }
                }
              }
            };
            walkWhisper(extractDir);

            if (!foundMainExe) {
              throw new Error('В архиве whisper.cpp не найден whisper-cli.exe / main.exe.');
            }

            // 2. Download multilingual ggml-base.bin (~142 MB) if not already present
            const modelPath = path.join(whisperDir, 'ggml-base.bin');
            if (!fs.existsSync(modelPath) || fs.statSync(modelPath).size < 10 * 1024 * 1024) {
              const tmpModel = `${modelPath}.download`;
              await downloadFile(
                ['https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin'],
                tmpModel,
                300000
              );
              if (fs.existsSync(modelPath)) {
                try {
                  fs.unlinkSync(modelPath);
                } catch {
                  // ignore
                }
              }
              fs.renameSync(tmpModel, modelPath);
            }

            const detected = await resolveLocalWhisper();
            if (!detected) {
              throw new Error('Файлы Whisper скачаны, но проверка локального движка не прошла.');
            }
            return {
              ok: true,
              whisper: true,
              whisperEngine: detected.engine,
              whisperModel: detected.modelName || 'ggml-base.bin',
              whisperPath: detected.binPath,
            };
          } finally {
            try {
              fs.rmSync(tempRoot, { recursive: true, force: true });
            } catch {
              // ignore cleanup errors
            }
          }
        })().finally(() => {
          activeWhisperInstallPromise = null;
        });
      }

      const result = await activeWhisperInstallPromise;
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Ошибка установки Whisper.',
      });
    }
  });

  app.post('/api/transcribe', async (req, res) => {
    const sttTempBase = path.join(DATA_DIR, 'temp_stt');
    if (!fs.existsSync(sttTempBase)) {
      fs.mkdirSync(sttTempBase, { recursive: true });
    }
    const tempRoot = fs.mkdtempSync(path.join(sttTempBase, 'stt-'));
    try {
      const body = (req.body || {}) as {
        source?: PremiereSourceInput;
        apiKey?: string;
        apiBaseUrl?: string;
        language?: string;
      };
      if (!body.source) {
        res.status(400).json({ error: 'Не подключён аудио- или видеофайл.' });
        return;
      }
      const filePath = resolveConfinedMediaPath(body.source);
      if (!filePath) {
        res.status(404).json({ error: 'Файл не найден на диске или вне разрешённых папок.' });
        return;
      }

      const meta = await probeMediaMetadata(filePath, body.source.fileName || body.source.title);
      const durationSec = meta.durationSec > 0 ? meta.durationSec : Number(body.source.durationSec) || 0;
      const wavPath = path.join(tempRoot, 'audio.wav');
      const mp3Path = path.join(tempRoot, 'audio.mp3');

      const runFf = (args: string[]): Promise<void> =>
        new Promise((resolve, reject) => {
          const proc = spawn(resolveFfmpegExecutable(), args, {
            stdio: ['ignore', 'ignore', 'pipe'],
            windowsHide: true,
          });
          let errOut = '';
          proc.stderr?.on('data', (c: Buffer) => {
            if (errOut.length < 1000) errOut += c.toString('utf8');
          });
          proc.on('error', reject);
          proc.on('close', (code) => {
            if (code === 0) resolve();
            else reject(new Error(errOut.trim() || `FFmpeg exited with code ${code}`));
          });
        });

      const localWhisper = await resolveLocalWhisper();

      // Priority 1: Local Whisper (0 ₽, offline)
      if (localWhisper) {
        await runFf(['-y', '-i', filePath, '-vn', '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wavPath]);

        if (
          (localWhisper.engine === 'whisper.cpp' || localWhisper.engine === 'whisper.cpp (CUDA)') &&
          localWhisper.modelPath
        ) {
          const parseTimestampToSec = (raw: string): number => {
            const parts = raw.trim().replace(',', '.').split(':');
            if (parts.length === 3) {
              const hh = Number(parts[0]) || 0;
              const mm = Number(parts[1]) || 0;
              const ss = Number(parts[2]) || 0;
              return Number((hh * 3600 + mm * 60 + ss).toFixed(2));
            }
            if (parts.length === 2) {
              const mm = Number(parts[0]) || 0;
              const ss = Number(parts[1]) || 0;
              return Number((mm * 60 + ss).toFixed(2));
            }
            return 0;
          };

          const parseWhisperStdout = (rawOut: string) => {
            const lines = rawOut
              .replace(/^\uFEFF/, '')
              .replace(/\r\n/g, '\n')
              .split('\n');
            const segments: Array<{ startSec: number; endSec: number; text: string }> = [];
            const looseLines: string[] = [];
            const sysLogPrefix =
              /^(ggml_|whisper_|main:|system_info:|load_backend:|register_|output_|read_wav:|error:|warning:|usage:|cuda\b|cublas\b|cudart\b|metal\b|vulkan\b|opencl\b|avx\b|sse\b|f16c\b|fma\b|blas\b)/i;
            const tsLineRe =
              /^\[\s*((?:\d{1,2}:)?\d{2}:\d{2}[,.]\d{1,3})\s*-->\s*((?:\d{1,2}:)?\d{2}:\d{2}[,.]\d{1,3})\s*\]\s*(.*)$/;

            for (const rawLine of lines) {
              const line = rawLine.trim();
              if (!line) continue;
              const tsMatch = tsLineRe.exec(line);
              if (tsMatch) {
                const text = tsMatch[3].replace(/\s+/g, ' ').trim();
                if (text) {
                  segments.push({
                    startSec: parseTimestampToSec(tsMatch[1]),
                    endSec: parseTimestampToSec(tsMatch[2]),
                    text,
                  });
                }
                continue;
              }
              if (sysLogPrefix.test(line)) continue;
              looseLines.push(line);
            }
            return {
              segments,
              text:
                segments.length > 0
                  ? segments.map((s) => s.text).join(' ').replace(/\s+/g, ' ').trim()
                  : looseLines.join(' ').replace(/\s+/g, ' ').trim(),
            };
          };

          // Strictly run whisper-cli.exe without writing .srt/.txt/.json files to disk (-osrt / -of omitted)
          const args = [
            '-m',
            localWhisper.modelPath,
            '-f',
            wavPath,
            '-l',
            body.language?.trim() || 'auto',
          ];
          const isCmdScript = process.platform === 'win32' && /\.(cmd|bat)$/i.test(localWhisper.binPath);
          const { stdoutText, stderrText } = await new Promise<{
            stdoutText: string;
            stderrText: string;
          }>((resolve, reject) => {
            const quoteWin = (val: string) => `"${val.replace(/"/g, '\\"')}"`;
            const proc = isCmdScript
              ? spawn(quoteWin(localWhisper.binPath), args.map(quoteWin), {
                  cwd: path.dirname(localWhisper.binPath),
                  stdio: ['ignore', 'pipe', 'pipe'],
                  windowsHide: true,
                  shell: true,
                })
              : spawn(localWhisper.binPath, args, {
                  cwd: path.dirname(localWhisper.binPath),
                  stdio: ['ignore', 'pipe', 'pipe'],
                  windowsHide: true,
                });

            const stdoutChunks: Buffer[] = [];
            let stdoutBytes = 0;
            const maxStdoutBytes = 4 * 1024 * 1024;
            const stderrChunks: Buffer[] = [];
            let stderrBytes = 0;
            const maxStderrBytes = 64 * 1024;

            proc.stdout?.on('data', (c: Buffer) => {
              if (stdoutBytes < maxStdoutBytes) {
                stdoutChunks.push(c);
                stdoutBytes += c.length;
              }
            });
            proc.stderr?.on('data', (c: Buffer) => {
              stderrChunks.push(c);
              stderrBytes += c.length;
              while (stderrBytes > maxStderrBytes && stderrChunks.length > 1) {
                const dropped = stderrChunks.shift();
                if (dropped) stderrBytes -= dropped.length;
              }
            });
            proc.on('error', reject);
            proc.on('close', (code) => {
              const out = Buffer.concat(stdoutChunks).toString('utf8');
              const err = Buffer.concat(stderrChunks).toString('utf8');
              // whisper-cli.exe writes GPU/model init logs to stderr even on success.
              // Never treat stderr as an error when exit code is 0.
              if (code === 0) {
                resolve({ stdoutText: out, stderrText: err });
                return;
              }
              const tailErr = err.trim().slice(-1500);
              reject(new Error(tailErr || `whisper.cpp exited with code ${code}`));
            });
          });

          const parsedOut = parseWhisperStdout(stdoutText);
          let segments = parsedOut.segments;
          let fullText = parsedOut.text;

          if (!fullText && segments.length === 0 && stderrText.trim()) {
            const parsedFromErr = parseWhisperStdout(stderrText);
            if (parsedFromErr.segments.length > 0) {
              segments = parsedFromErr.segments;
              fullText = parsedFromErr.text;
            }
          }

          if (!fullText && segments.length === 0) {
            const hint = stderrText.trim().slice(-600);
            throw new Error(
              hint
                ? `whisper.cpp не вернул распознанный текст в stdout. Лог: ${hint}`
                : 'whisper.cpp завершился без распознанного текста в stdout.'
            );
          }

          res.json({
            ok: true,
            engine: localWhisper.engine,
            model: localWhisper.modelName || 'ggml-base.bin',
            text: fullText,
            segments,
            durationSec,
          });
          return;
        }

        // System CLI whisper / faster-whisper
        await new Promise<void>((resolve, reject) => {
          const cliArgs = [
            wavPath,
            '--output_format',
            'json',
            '--output_dir',
            tempRoot,
            ...(body.language?.trim() ? ['--language', body.language.trim()] : []),
          ];
          const proc = spawn(localWhisper.binPath, cliArgs, {
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
          });
          let errOut = '';
          proc.stderr?.on('data', (c: Buffer) => {
            if (errOut.length < 2000) errOut += c.toString('utf8');
          });
          proc.on('error', reject);
          proc.on('close', (code) => {
            if (code === 0) resolve();
            else reject(new Error(errOut.trim() || `${localWhisper.engine} exited with code ${code}`));
          });
        });

        const jsonOut = path.join(tempRoot, 'audio.json');
        if (!fs.existsSync(jsonOut)) {
          throw new Error(`${localWhisper.engine} не создал файл audio.json.`);
        }
        const parsed = JSON.parse(fs.readFileSync(jsonOut, 'utf8')) as {
          text?: string;
          segments?: Array<{ start?: number; end?: number; text?: string }>;
        };
        const segments = (parsed.segments ?? [])
          .map((seg) => ({
            startSec: Number((seg.start ?? 0).toFixed(2)),
            endSec: Number((seg.end ?? 0).toFixed(2)),
            text: String(seg.text ?? '').trim(),
          }))
          .filter((s) => s.text.length > 0);
        res.json({
          ok: true,
          engine: localWhisper.engine,
          text: String(parsed.text ?? '').trim() || segments.map((s) => s.text).join(' ').trim(),
          segments,
          durationSec,
        });
        return;
      }

      // Priority 2: Cloud fallback via RouterAI / OpenAI-compatible openai/whisper-1
      const apiKey = (body.apiKey || resolveServerTtsKey() || resolveServerApiKey()).trim();
      if (!apiKey) {
        res.status(400).json({
          error:
            'Локальный Whisper не установлен и не задан API-ключ. Установите Whisper в окне «Быстрый старт (?)» или добавьте ROUTERAI_API_KEY в .env.',
        });
        return;
      }

      await runFf(['-y', '-i', filePath, '-vn', '-ar', '16000', '-ac', '1', '-b:a', '48k', mp3Path]);
      const baseUrl = (body.apiBaseUrl?.trim() || resolveServerApiBaseUrl()).replace(/\/+$/, '');
      const isRouterAi = baseUrl.toLowerCase().includes('routerai.ru');
      const modelName = isRouterAi ? 'openai/whisper-1' : 'whisper-1';

      const form = new FormData();
      const audioBuf = fs.readFileSync(mp3Path);
      form.append('file', new Blob([audioBuf], { type: 'audio/mpeg' }), 'audio.mp3');
      form.append('model', modelName);
      form.append('response_format', 'verbose_json');
      if (body.language?.trim()) form.append('language', body.language.trim());

      const resp = await providerFetch(`${baseUrl}/audio/transcriptions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
        body: form,
      });

      const payload = (await resp.json().catch(() => ({}))) as {
        text?: string;
        duration?: number;
        segments?: Array<{ start?: number; end?: number; text?: string }>;
        error?: { message?: string } | string;
      };
      if (!resp.ok) {
        const msg =
          typeof payload.error === 'string'
            ? payload.error
            : payload.error?.message || `HTTP ${resp.status}`;
        throw new Error(`Ошибка облачного Whisper: ${msg}`);
      }

      const segments = (payload.segments ?? [])
        .map((seg) => ({
          startSec: Number((seg.start ?? 0).toFixed(2)),
          endSec: Number((seg.end ?? 0).toFixed(2)),
          text: String(seg.text ?? '').trim(),
        }))
        .filter((s) => s.text.length > 0);
      res.json({
        ok: true,
        engine: 'routerai-whisper',
        model: modelName,
        text: String(payload.text ?? '').trim() || segments.map((s) => s.text).join(' ').trim(),
        segments,
        durationSec: Number(payload.duration) > 0 ? Number(payload.duration) : durationSec,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Ошибка распознавания речи.',
      });
    } finally {
      try {
        fs.rmSync(tempRoot, { recursive: true, force: true });
      } catch {
        // ignore cleanup errors
      }
    }
  });

  app.post('/api/rename-file', (req, res) => {
    try {
      const { diskPath, workspaceRelPath, newName, workspaceFolderPath } = (req.body || {}) as {
        diskPath?: string;
        workspaceRelPath?: string;
        newName?: string;
        workspaceFolderPath?: string;
      };

      const rawNew = (newName || '').trim();
      if (!rawNew) {
        res.status(400).json({ error: 'Новое имя файла не может быть пустым.' });
        return;
      }

      const wsCandidate = (workspaceFolderPath || readWorkspaceFolderFromSavedState() || '').trim();
      const wsRoot =
        wsCandidate && fs.existsSync(path.resolve(wsCandidate)) && fs.statSync(path.resolve(wsCandidate)).isDirectory()
          ? path.resolve(wsCandidate)
          : '';

      const allowedRoots = [path.resolve(DATA_DIR)];
      if (wsRoot) allowedRoots.push(wsRoot);

      const isInsideAllowedRoot = (candidate: string): boolean => {
        const norm = path.resolve(candidate);
        return allowedRoots.some((root) => norm.startsWith(root + path.sep));
      };

      let sourcePath = '';
      if (diskPath?.trim()) {
        const cand = path.resolve(diskPath.trim());
        if (isInsideAllowedRoot(cand) && fs.existsSync(cand) && fs.statSync(cand).isFile()) {
          sourcePath = cand;
        }
      }
      if (!sourcePath && workspaceRelPath?.trim()) {
        const relClean = workspaceRelPath.trim().replace(/^[/\\]+/, '');
        if (wsRoot) {
          const cand = path.resolve(wsRoot, relClean);
          if (cand.startsWith(wsRoot + path.sep) && fs.existsSync(cand) && fs.statSync(cand).isFile()) {
            sourcePath = cand;
          }
        }
        if (!sourcePath) {
          const cand = path.resolve(DATA_DIR, relClean);
          if (cand.startsWith(DATA_DIR + path.sep) && fs.existsSync(cand) && fs.statSync(cand).isFile()) {
            sourcePath = cand;
          }
        }
      }

      if (!sourcePath) {
        res.status(404).json({ error: 'Исходный файл на диске не найден или находится вне рабочей папки.' });
        return;
      }

      const origExt = path.extname(sourcePath);
      const rawBase = path.basename(rawNew);
      const rawStem =
        origExt && rawBase.toLowerCase().endsWith(origExt.toLowerCase())
          ? rawBase.slice(0, rawBase.length - origExt.length)
          : rawBase;

      const safeStem = rawStem
        .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '_')
        .replace(/^[\s.]+|[\s.]+$/g, '')
        .slice(0, 140);

      if (!safeStem || safeStem === '.' || safeStem === '..') {
        res.status(400).json({ error: 'Недопустимое имя файла.' });
        return;
      }

      const targetName = `${safeStem}${origExt}`;
      const dir = path.dirname(sourcePath);
      const targetPath = path.resolve(dir, targetName);
      if (!isInsideAllowedRoot(targetPath)) {
        res.status(403).json({ error: 'Целевой путь вне разрешённых папок.' });
        return;
      }

      if (sourcePath !== targetPath) {
        const isCaseOnlyRename = sourcePath.toLowerCase() === targetPath.toLowerCase();
        if (fs.existsSync(targetPath) && !isCaseOnlyRename) {
          res.status(409).json({ error: `Файл «${targetName}» уже существует в этой папке.` });
          return;
        }
        if (isCaseOnlyRename) {
          const tempName = path.join(dir, `.rename_${Date.now()}_${targetName}`);
          fs.renameSync(sourcePath, tempName);
          fs.renameSync(tempName, targetPath);
        } else {
          fs.renameSync(sourcePath, targetPath);
        }
      }

      registeredMediaPaths.delete(sourcePath);
      registeredMediaPaths.add(targetPath);

      const toForwardRel = (rootDir: string, filePath: string): string | null => {
        const rd = path.resolve(rootDir);
        if (!filePath.startsWith(rd + path.sep)) return null;
        return path.relative(rd, filePath).split(path.sep).join('/');
      };

      const audioRel = toForwardRel(AUDIO_DIR, targetPath);
      const renderRel = toForwardRel(RENDERS_DIR, targetPath);
      const imageRel = toForwardRel(IMAGES_DIR, targetPath);
      const fileRel = toForwardRel(FILES_DIR, targetPath);
      const wsRel = wsRoot ? toForwardRel(wsRoot, targetPath) : null;

      const encodeRelUrl = (prefix: string, rel: string) =>
        `${prefix}/${rel.split('/').map(encodeURIComponent).join('/')}`;

      const resolvedUrl = audioRel
        ? encodeRelUrl('/api/audio', audioRel)
        : renderRel
          ? encodeRelUrl('/api/renders', renderRel)
          : imageRel
            ? encodeRelUrl('/api/images', imageRel)
            : fileRel
              ? encodeRelUrl('/api/files', fileRel)
              : `/api/media?path=${encodeURIComponent(targetPath)}`;

      const resolvedMediaUrl = renderRel
        ? encodeRelUrl('/api/renders', renderRel)
        : `/api/media?path=${encodeURIComponent(targetPath)}`;

      res.json({
        ok: true,
        fileName: targetName,
        fileExt: origExt.replace(/^\./, '').toLowerCase(),
        diskPath: targetPath,
        prevDiskPath: sourcePath,
        prevFileName: path.basename(sourcePath),
        workspaceRelPath: wsRel ?? (workspaceRelPath ? `${path.posix.dirname(workspaceRelPath.replace(/\\/g, '/')) === '.' ? '' : `${path.posix.dirname(workspaceRelPath.replace(/\\/g, '/'))}/`}${targetName}` : undefined),
        url: resolvedUrl,
        mediaUrl: resolvedMediaUrl,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Ошибка переименования файла на диске.',
      });
    }
  });

  app.post('/api/split-audio', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        source?: PremiereSourceInput;
        chunks?: Array<{
          id?: string;
          index?: number;
          label?: string;
          startSec?: number;
          endSec?: number;
        }>;
        targetDurationSec?: number;
      };
      if (!body.source) {
        res.status(400).json({ error: 'Не подключён аудиофайл.' });
        return;
      }
      const inputChunks = Array.isArray(body.chunks) ? body.chunks : [];
      const filePath = resolveConfinedMediaPath(body.source);
      if (!filePath) {
        res.status(404).json({ error: 'Аудиофайл не найден на диске или вне разрешённых папок.' });
        return;
      }
      const meta = await probeMediaMetadata(filePath, body.source.fileName || body.source.title);
      const totalDur =
        meta.durationSec > 0
          ? meta.durationSec
          : Number(body.source.durationSec) > 0
            ? Number(body.source.durationSec)
            : 0;
      if (totalDur <= 0) {
        res.status(422).json({ error: 'Не удалось определить длительность аудиофайла.' });
        return;
      }

      // Autonomous audio-only split when no text chunks were supplied.
      const requestedStep =
        Number.isFinite(Number(body.targetDurationSec)) && Number(body.targetDurationSec) >= 3
          ? Number(body.targetDurationSec)
          : 8;
      const chunks =
        inputChunks.length > 0
          ? inputChunks
          : (() => {
              const count = Math.max(1, Math.round(totalDur / requestedStep));
              const step = totalDur / count;
              return Array.from({ length: count }, (_, idx) => ({
                id: `scene-${idx}-${Date.now()}`,
                index: idx,
                label: `Scene ${idx + 1}`,
                startSec: Number((idx * step).toFixed(2)),
                endSec: Number(Math.min(totalDur, (idx + 1) * step).toFixed(2)),
              }));
            })();

      // Detect real inter-phrase silences (>= 0.35s at -35dB) and cut strictly at their midpoints.
      const pauseMidpoints = await detectSilenceMidpoints(filePath, totalDur, -35, 0.35);

      // Compute proportional target cut points aligned to the nearest pause within ±35% of step.
      const targetStep =
        Number.isFinite(Number(body.targetDurationSec)) && Number(body.targetDurationSec) >= 3
          ? Number(body.targetDurationSec)
          : totalDur / chunks.length;
      const chunkEstDurs = chunks.map((ch) => {
        const raw = Number(ch.endSec) - Number(ch.startSec);
        return Number.isFinite(raw) && raw > 0 ? raw : targetStep;
      });
      const sumEst = chunkEstDurs.reduce((a, b) => a + b, 0) || totalDur;

      const boundaries: number[] = [0];
      let acc = 0;
      for (let i = 0; i < chunks.length - 1; i++) {
        acc += (chunkEstDurs[i] / sumEst) * totalDur;
        const prevB = boundaries[boundaries.length - 1];
        const minB = prevB + 0.5;
        const maxB = totalDur - 0.4 * (chunks.length - 1 - i);
        const searchWindow = Math.max(1.5, Math.min(4.5, targetStep * 0.45));
        let best = Math.min(maxB, Math.max(minB, acc));
        let bestDist = Infinity;
        for (const mid of pauseMidpoints) {
          if (mid < minB || mid > maxB) continue;
          const dist = Math.abs(mid - acc);
          if (dist <= searchWindow && dist < bestDist) {
            bestDist = dist;
            best = mid;
          }
        }
        boundaries.push(Number(best.toFixed(3)));
      }
      boundaries.push(Number(totalDur.toFixed(3)));

      if (!fs.existsSync(AUDIO_SPLITS_DIR)) {
        fs.mkdirSync(AUDIO_SPLITS_DIR, { recursive: true });
      }
      const batchStamp = Date.now();
      const baseStem = sanitizeAssetStem(body.source.fileName || body.source.title, 'voice');
      const results: Array<{
        id: string;
        index: number;
        label: string;
        timecode: string;
        text: string;
        startSec: number;
        endSec: number;
        durationSec: number;
        audioUrl: string;
        audioFileName: string;
        workspaceRelPath: string;
        diskPath: string;
      }> = [];

      const sliceOne = (outPath: string, startSec: number, endSec: number): Promise<void> =>
        new Promise((resolve, reject) => {
          const dur = Math.max(0.15, endSec - startSec);
          let child: ReturnType<typeof spawn> | null = null;
          let errText = '';
          let settled = false;
          const finish = (err?: Error) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (err) reject(err);
            else resolve();
          };
          const timer = setTimeout(() => {
            killProcessTree(child);
            finish(new Error('Превышено время нарезки фрагмента аудио.'));
          }, 30000);
          try {
            child = spawn(
              resolveFfmpegExecutable(),
              [
                '-y',
                '-hide_banner',
                '-ss',
                startSec.toFixed(3),
                '-t',
                dur.toFixed(3),
                '-i',
                filePath,
                '-vn',
                '-c:a',
                'libmp3lame',
                '-q:a',
                '4',
                '-ar',
                '44100',
                '-ac',
                '2',
                outPath,
              ],
              { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true }
            );
          } catch (e) {
            finish(e as Error);
            return;
          }
          child.stderr?.on('data', (c: Buffer) => {
            errText = (errText + c.toString('utf8')).slice(-2000);
          });
          child.on('error', (e) => finish(e));
          child.on('close', (code) => {
            if (code === 0) finish();
            else finish(new Error(`ffmpeg split завершился с кодом ${code ?? '?'}: ${errText.slice(-180)}`));
          });
        });

      const resolvedSplitsDir = path.resolve(AUDIO_SPLITS_DIR);
      for (let i = 0; i < chunks.length; i++) {
        const ch = chunks[i];
        const startSec = boundaries[i];
        const endSec = boundaries[i + 1];
        const outName = `${baseStem}_${batchStamp}_s${i + 1}.mp3`;
        const outPath = path.resolve(resolvedSplitsDir, outName);
        if (!outPath.startsWith(resolvedSplitsDir + path.sep)) {
          throw new Error('Недопустимый путь сохранения аудиофрагмента.');
        }
        await sliceOne(outPath, startSec, endSec);
        registeredMediaPaths.add(outPath);
        const fmtTc = (s: number) => {
          const clamped = Math.max(0, Math.round(s));
          const mm = Math.floor(clamped / 60);
          const ss = clamped % 60;
          return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
        };
        results.push({
          id: ch.id || `scene-${i}`,
          index: typeof ch.index === 'number' ? ch.index : i,
          label: ch.label || `Scene ${i + 1}`,
          timecode: `${fmtTc(startSec)}–${fmtTc(endSec)}`,
          text: '',
          startSec: Number(startSec.toFixed(2)),
          endSec: Number(endSec.toFixed(2)),
          durationSec: Number(Math.max(0.15, endSec - startSec).toFixed(2)),
          audioUrl: `/api/audio/splits/${encodeURIComponent(outName)}`,
          audioFileName: outName,
          workspaceRelPath: `audio/splits/${outName}`,
          diskPath: outPath,
        });
      }

      res.json({ chunks: results, sourceDurationSec: Number(totalDur.toFixed(2)) });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Ошибка нарезки аудио по паузам.',
      });
    }
  });

  app.post('/api/render-sequence', async (req, res) => {
    const body = (req.body || {}) as {
      cardId?: string;
      title?: string;
      format?: SceneFormat;
      transition?: 'cut' | 'crossfade' | 'whip';
      fps?: number;
      workspaceFolderPath?: string;
      scenes?: Array<{
        cardId?: string;
        title?: string;
        html?: string;
        durationSec?: number;
        sfxVolume?: number;
        audioTracks?: Array<{
          id?: string;
          diskPath?: string;
          workspaceRelPath?: string;
          audioUrl?: string;
          audioDataUrl?: string;
          startSec?: number;
          volume?: number;
        }>;
        duckingRules?: AudioDuckingRuleInput[];
        videoTrim?: VideoTrimInput;
      }>;
      globalAudioTracks?: Array<{
        id?: string;
        diskPath?: string;
        workspaceRelPath?: string;
        audioUrl?: string;
        audioDataUrl?: string;
        startSec?: number;
        volume?: number;
      }>;
      globalDuckingRules?: AudioDuckingRuleInput[];
    };

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const sendEvent = (event: string, data: unknown) => {
      if (res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    const fail = (message: string) => {
      if (res.writableEnded) return;
      sendEvent('error', { error: message });
      res.end();
    };

    const renderKey = (body.cardId || `seq-${Date.now()}`).trim();
    const abortController = new AbortController();
    let activeKillFn: (() => void) | null = null;
    const prevActive = activeRenders.get(renderKey);
    if (prevActive) {
      try { prevActive.abort(); } catch {}
      try { prevActive.killNow(); } catch {}
    }
    activeRenders.set(renderKey, {
      abort: () => abortController.abort(),
      killNow: () => activeKillFn?.(),
    });

    res.on('close', () => {
      if (!res.writableEnded) abortController.abort();
    });

    const RENDER_TIMEOUT_MS = 20 * 60 * 1000;
    const renderTimeout = setTimeout(() => abortController.abort(), RENDER_TIMEOUT_MS);
    try {
      req.setTimeout(RENDER_TIMEOUT_MS);
      res.setTimeout(RENDER_TIMEOUT_MS);
    } catch {}

    const tempDirs: string[] = [];
    const seqWorkDir = createAppTempDir('crods-seq-');
    tempDirs.push(seqWorkDir);

    try {
      const rawScenes = Array.isArray(body.scenes) ? body.scenes.slice(0, 20) : [];
      if (rawScenes.length === 0) {
        fail('No scenes connected to the Sequence node.');
        return;
      }

      const format: SceneFormat =
        body.format === '16:9' || body.format === '1:1' ? body.format : '9:16';
      const dims =
        format === '9:16'
          ? { w: 1080, h: 1920 }
          : format === '1:1'
            ? { w: 1080, h: 1080 }
            : { w: 1920, h: 1080 };
      const transition: 'cut' | 'crossfade' | 'whip' =
        body.transition === 'crossfade' || body.transition === 'whip' ? body.transition : 'cut';
      const requestedFps = Number(body.fps);
      const fps = Math.min(60, Math.max(15, Number.isFinite(requestedFps) && requestedFps > 0 ? requestedFps : 30));

      const customDir =
        body.workspaceFolderPath && fs.existsSync(path.resolve(body.workspaceFolderPath))
          ? path.resolve(body.workspaceFolderPath)
          : null;

      const resolveAudioSource = (src: {
        diskPath?: string;
        workspaceRelPath?: string;
        audioUrl?: string;
        audioDataUrl?: string;
      }): string | null => {
        if (src.audioUrl) {
          const rawUrl = src.audioUrl.trim();
          const urlMounts: Array<[string, string]> = [
            ['/api/audio/', AUDIO_DIR],
            ['/audio/', AUDIO_DIR],
            ['/api/media/', MEDIA_DIR],
            ['/media/', MEDIA_DIR],
          ];
          let urlPathname = rawUrl;
          try {
            urlPathname = new URL(rawUrl, 'http://127.0.0.1').pathname;
          } catch {
            // keep raw
          }
          for (const [prefix, dir] of urlMounts) {
            if (urlPathname.startsWith(prefix)) {
              let subPath = urlPathname.slice(prefix.length);
              try {
                subPath = decodeURIComponent(subPath);
              } catch {
                // keep raw
              }
              const candidate = path.resolve(dir, subPath.replace(/^[/\\]+/, ''));
              if (candidate.startsWith(path.resolve(dir) + path.sep) && fs.existsSync(candidate)) {
                return candidate;
              }
            }
          }
        }
        if (src.diskPath) {
          const candidate = path.resolve(src.diskPath);
          const allowed =
            candidate.startsWith(DATA_DIR + path.sep) ||
            (customDir !== null && candidate.startsWith(customDir + path.sep));
          if (allowed && fs.existsSync(candidate)) return candidate;
        }
        if (src.workspaceRelPath) {
          const rel = src.workspaceRelPath.replace(/^[/\\]+/, '');
          if (customDir) {
            const candidate = path.resolve(customDir, rel);
            if (candidate.startsWith(customDir + path.sep) && fs.existsSync(candidate)) {
              return candidate;
            }
          }
          const dataCand = path.resolve(DATA_DIR, rel);
          if (dataCand.startsWith(DATA_DIR + path.sep) && fs.existsSync(dataCand)) {
            return dataCand;
          }
        }
        if (typeof src.audioDataUrl === 'string') {
          const match = /^data:audio\/(mpeg|mp3|wav|x-wav|ogg|mp4|x-m4a|aac|webm);base64,(.+)$/is.exec(
            src.audioDataUrl.trim()
          );
          if (match) {
            const subtype = match[1].toLowerCase();
            const ext =
              subtype === 'mpeg' || subtype === 'mp3'
                ? 'mp3'
                : subtype === 'x-wav' || subtype === 'wav'
                  ? 'wav'
                  : subtype === 'x-m4a' || subtype === 'mp4'
                    ? 'm4a'
                    : subtype === 'ogg'
                      ? 'ogg'
                      : subtype === 'aac'
                        ? 'aac'
                        : 'webm';
            const buffer = Buffer.from(match[2], 'base64');
            if (buffer.length > 0 && buffer.length <= 30 * 1024 * 1024) {
              const dir = createAppTempDir('crods-seq-aud-');
              tempDirs.push(dir);
              const tmpPath = path.join(dir, `track.${ext}`);
              fs.writeFileSync(tmpPath, buffer);
              return tmpPath;
            }
          }
        }
        return null;
      };

      const safeTitle =
        (body.title || 'sequence')
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/gi, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 28) || 'sequence';
      const fileName = `${safeTitle}_${Date.now()}.mp4`;
      const renderOutPath = path.join(RENDERS_DIR, fileName);

      let workspaceOutDir: string | null = null;
      if (customDir) {
        const candidateOut = path.resolve(customDir, 'output');
        if (candidateOut.startsWith(customDir + path.sep)) {
          try {
            if (!fs.existsSync(candidateOut)) fs.mkdirSync(candidateOut, { recursive: true });
            workspaceOutDir = candidateOut;
          } catch {
            workspaceOutDir = customDir;
          }
        }
      }
      const workspaceOutPath = workspaceOutDir ? path.resolve(workspaceOutDir, fileName) : null;

      const renderedClips: Array<{ path: string; durationSec: number; hasAudio: boolean }> = [];
      const sceneSharePct = 82 / rawScenes.length;

      for (let i = 0; i < rawScenes.length; i++) {
        if (abortController.signal.aborted) throw new Error('aborted');
        const scene = rawScenes[i];
        const html = (scene.html || '').trim();
        if (!html) {
          throw new Error(`Scene ${i + 1} has empty HTML content.`);
        }

        const sceneTracks: ResolvedAudioTrackInput[] = [];
        if (Array.isArray(scene.audioTracks)) {
          for (let tIdx = 0; tIdx < scene.audioTracks.length; tIdx++) {
            const rawTr = scene.audioTracks[tIdx];
            const trackPath = resolveAudioSource(rawTr);
            if (!trackPath) continue;
            const dur = await resolveMediaDurationSec(trackPath);
            sceneTracks.push({
              id: String(rawTr.id || `s${i}-t${tIdx}`),
              path: trackPath,
              startSec: Number.isFinite(Number(rawTr.startSec))
                ? Math.max(0, Math.min(120, Number(rawTr.startSec)))
                : 0,
              volume: Number.isFinite(Number(rawTr.volume))
                ? Math.max(0, Math.min(2, Number(rawTr.volume)))
                : 1,
              durationSec: dur,
            });
          }
        }
        const duckingRules: AudioDuckingRuleInput[] = Array.isArray(scene.duckingRules)
          ? scene.duckingRules
              .filter(
                (r): r is AudioDuckingRuleInput =>
                  Boolean(r) &&
                  typeof r.voiceId === 'string' &&
                  typeof r.musicId === 'string' &&
                  typeof r.level === 'number' &&
                  Number.isFinite(r.level)
              )
              .map((r) => ({
                voiceId: r.voiceId,
                musicId: r.musicId,
                level: Math.max(0.1, Math.min(0.5, r.level)),
              }))
          : [];

        const reqDur = Number(scene.durationSec);
        const baseDur = Number.isFinite(reqDur) && reqDur > 0 ? Math.min(120, Math.max(1, reqDur)) : 10;
        const maxTrackEnd = sceneTracks.reduce((acc, tr) => Math.max(acc, tr.startSec + tr.durationSec), 0);
        const effectiveDur = Math.max(1, Math.min(120, Math.max(baseDur, maxTrackEnd)));

        const clipPath = path.join(seqWorkDir, `clip_${i}.mp4`);
        const basePct = Math.round(i * sceneSharePct);

        sendEvent('progress', {
          percent: Math.max(1, basePct),
          stage: `Scene ${i + 1}/${rawScenes.length}: ${scene.title || 'Scene'}...`,
        });

        const clipRes = await renderHtmlSceneToMp4({
          html,
          width: dims.w,
          height: dims.h,
          fps,
          durationSec: effectiveDur,
          outputPath: clipPath,
          audioInputPath: sceneTracks[0]?.path ?? null,
          audioDurationSec: sceneTracks[0]?.durationSec ?? undefined,
          audioTracks: sceneTracks,
          duckingRules,
          videoTrim: scene.videoTrim,
          sfxVolume:
            typeof scene.sfxVolume === 'number' && Number.isFinite(scene.sfxVolume)
              ? Math.max(0, Math.min(2, scene.sfxVolume))
              : 0.35,
          signal: abortController.signal,
          onRegisterProcess: (killFn) => {
            activeKillFn = killFn;
          },
          onProgress: (p) => {
            const overall = Math.min(82, Math.round(basePct + (p.percent / 100) * sceneSharePct));
            sendEvent('progress', {
              percent: Math.max(1, overall),
              stage: `Scene ${i + 1}/${rawScenes.length}: ${p.stage}`,
            });
          },
        });

        renderedClips.push({
          path: clipPath,
          durationSec: clipRes.durationSec,
          hasAudio: sceneTracks.length > 0 || Boolean(clipRes.capturedSfx),
        });
      }

      // Run ffmpeg helper safely via argv array
      const runFfmpeg = (args: string[]): Promise<void> =>
        new Promise((resolve, reject) => {
          let errOut = '';
          const proc = spawn(resolveFfmpegExecutable(), args, {
            stdio: ['ignore', 'ignore', 'pipe'],
            windowsHide: true,
          });
          activeKillFn = () => killProcessTree(proc);
          proc.stderr?.on('data', (c: Buffer) => {
            errOut = (errOut + c.toString('utf8')).slice(-4000);
          });
          const onAbort = () => killProcessTree(proc);
          abortController.signal.addEventListener('abort', onAbort, { once: true });
          proc.on('error', (e: Error) => {
            abortController.signal.removeEventListener('abort', onAbort);
            reject(e);
          });
          proc.on('close', (code) => {
            abortController.signal.removeEventListener('abort', onAbort);
            if (abortController.signal.aborted) return reject(new Error('aborted'));
            if (code !== 0) {
              return reject(new Error(`ffmpeg exited with ${code ?? '?'}: ${errOut.slice(-300)}`));
            }
            resolve();
          });
        });

      sendEvent('progress', { percent: 85, stage: 'Concatenating scenes (ffmpeg)...' });

      // Ensure every clip has a matching stereo 44.1kHz audio stream so concat/acrossfade never fails
      const anyClipHasAudio = renderedClips.some((c) => c.hasAudio);
      const normClips: Array<{ path: string; durationSec: number }> = [];
      for (let i = 0; i < renderedClips.length; i++) {
        const c = renderedClips[i];
        if (!anyClipHasAudio || c.hasAudio) {
          normClips.push({ path: c.path, durationSec: c.durationSec });
          continue;
        }
        const paddedPath = path.join(seqWorkDir, `clip_norm_${i}.mp4`);
        await runFfmpeg([
          '-y',
          '-i', c.path,
          '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100',
          '-c:v', 'copy',
          '-c:a', 'aac', '-b:a', '192k', '-ar', '44100', '-ac', '2',
          '-shortest',
          paddedPath,
        ]);
        normClips.push({ path: paddedPath, durationSec: c.durationSec });
      }

      const concatOutPath = path.join(seqWorkDir, 'concat.mp4');
      if (normClips.length === 1) {
        fs.copyFileSync(normClips[0].path, concatOutPath);
      } else if (transition === 'cut') {
        const listPath = path.join(seqWorkDir, 'concat_list.txt');
        const listContent = normClips
          .map((c) => `file '${c.path.replace(/'/g, "'\\''")}'`)
          .join('\n');
        fs.writeFileSync(listPath, listContent, 'utf8');
        await runFfmpeg([
          '-y',
          '-f', 'concat',
          '-safe', '0',
          '-i', listPath,
          '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', String(fps),
          ...(anyClipHasAudio ? ['-c:a', 'aac', '-b:a', '192k', '-ar', '44100', '-ac', '2'] : ['-an']),
          '-movflags', '+faststart',
          concatOutPath,
        ]);
      } else {
        const transDur = transition === 'whip' ? 0.2 : 0.3;
        const xfadeType = transition === 'whip' ? 'fadewhite' : 'fade';
        const args: string[] = ['-y'];
        for (const c of normClips) args.push('-i', c.path);

        const fc: string[] = [];
        let lastV = '[0:v]';
        let lastA = '[0:a]';
        let offset = Math.max(0.1, normClips[0].durationSec - transDur);
        for (let i = 1; i < normClips.length; i++) {
          const outV = `[vx${i}]`;
          const effTrans = Math.min(transDur, Math.max(0.05, normClips[i].durationSec * 0.4));
          fc.push(
            `${lastV}[${i}:v]xfade=transition=${xfadeType}:duration=${effTrans.toFixed(3)}:offset=${offset.toFixed(3)}${outV}`
          );
          lastV = outV;
          if (anyClipHasAudio) {
            const outA = `[ax${i}]`;
            fc.push(`${lastA}[${i}:a]acrossfade=d=${effTrans.toFixed(3)}${outA}`);
            lastA = outA;
          }
          offset += Math.max(0.1, normClips[i].durationSec - effTrans);
        }
        args.push('-filter_complex', fc.join(';'));
        args.push('-map', lastV);
        if (anyClipHasAudio) {
          args.push('-map', lastA, '-c:a', 'aac', '-b:a', '192k', '-ar', '44100', '-ac', '2');
        }
        args.push(
          '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', String(fps),
          '-movflags', '+faststart',
          concatOutPath
        );
        await runFfmpeg(args);
      }

      // Optional global audio/music mix (with optional sidechain ducking)
      const globalTracks: ResolvedAudioTrackInput[] = [];
      if (Array.isArray(body.globalAudioTracks)) {
        for (let i = 0; i < body.globalAudioTracks.length; i++) {
          const rawTr = body.globalAudioTracks[i];
          const trackPath = resolveAudioSource(rawTr);
          if (!trackPath) continue;
          const dur = await resolveMediaDurationSec(trackPath);
          globalTracks.push({
            id: String(rawTr.id || `g-${i}`),
            path: trackPath,
            startSec: Number.isFinite(Number(rawTr.startSec))
              ? Math.max(0, Math.min(300, Number(rawTr.startSec)))
              : 0,
            volume: Number.isFinite(Number(rawTr.volume))
              ? Math.max(0, Math.min(2, Number(rawTr.volume)))
              : 0.5,
            durationSec: dur,
          });
        }
      }

      if (globalTracks.length > 0) {
        sendEvent('progress', { percent: 94, stage: 'Mixing global audio...' });
        const concatDur = await resolveMediaDurationSec(concatOutPath);
        const args: string[] = ['-y', '-i', concatOutPath];
        for (const tr of globalTracks) args.push('-i', tr.path);

        const fcParts: string[] = [];
        const allMixLabels: string[] = [];

        const gDuckRules: AudioDuckingRuleInput[] = Array.isArray(body.globalDuckingRules)
          ? body.globalDuckingRules
              .filter(
                (r): r is AudioDuckingRuleInput =>
                  Boolean(r) &&
                  typeof r.voiceId === 'string' &&
                  typeof r.musicId === 'string' &&
                  globalTracks.some((t) => t.id === r.voiceId) &&
                  globalTracks.some((t) => t.id === r.musicId)
              )
              .map((r) => ({
                voiceId: r.voiceId,
                musicId: r.musicId,
                level: Math.max(0.1, Math.min(0.5, Number(r.level) || 0.2)),
              }))
          : [];

        const voiceCounts = new Map<string, number>();
        const musicRules = new Map<string, AudioDuckingRuleInput>();
        for (const r of gDuckRules) {
          if (!musicRules.has(r.musicId)) {
            musicRules.set(r.musicId, r);
            voiceCounts.set(r.voiceId, (voiceCounts.get(r.voiceId) ?? 0) + 1);
          }
        }

        // Auto-duck global music tracks against scene audio ([0:a]) inside Sequence
        // when no explicit Audio Ducking rule is already wired for them.
        const autoDuckTracks = anyClipHasAudio
          ? globalTracks.filter((tr) => {
              if (musicRules.has(tr.id)) return false;
              if ((voiceCounts.get(tr.id) ?? 0) > 0) return false;
              return true;
            })
          : [];
        const baseScPools: string[] = [];
        if (anyClipHasAudio) {
          if (autoDuckTracks.length > 0) {
            const outs = ['[base_a]'];
            for (let s = 0; s < autoDuckTracks.length; s++) {
              const lbl = `[base_sc${s}]`;
              outs.push(lbl);
              baseScPools.push(lbl);
            }
            fcParts.push(
              `[0:a]aformat=sample_rates=44100:channel_layouts=stereo,apad=whole_dur=${concatDur.toFixed(3)},asplit=${outs.length}${outs.join('')}`
            );
          } else {
            fcParts.push(
              `[0:a]aformat=sample_rates=44100:channel_layouts=stereo,apad=whole_dur=${concatDur.toFixed(3)}[base_a]`
            );
          }
          allMixLabels.push('[base_a]');
        }
        const autoDuckIds = new Set(autoDuckTracks.map((t) => t.id));

        const scPools = new Map<string, string[]>();
        const gBase = new Map<string, string>();
        globalTracks.forEach((tr, idx) => {
          const delayMs = Math.max(0, Math.round(tr.startSec * 1000));
          const vol = Math.max(0, Math.min(2, tr.volume));
          const chain = ['aformat=sample_rates=44100:channel_layouts=stereo'];
          if (delayMs > 0) chain.push(`adelay=${delayMs}|${delayMs}`);
          if (Math.abs(vol - 1) > 0.001) chain.push(`volume=${vol.toFixed(3)}`);
          chain.push(`apad=whole_dur=${concatDur.toFixed(3)}`);

          const scCount = voiceCounts.get(tr.id) ?? 0;
          if (scCount > 0) {
            const outs = [`[g${idx}]`];
            const pool: string[] = [];
            for (let s = 0; s < scCount; s++) {
              outs.push(`[g${idx}_sc${s}]`);
              pool.push(`[g${idx}_sc${s}]`);
            }
            fcParts.push(`[${idx + 1}:a]${chain.join(',')},asplit=${outs.length}${outs.join('')}`);
            scPools.set(tr.id, pool);
          } else {
            fcParts.push(`[${idx + 1}:a]${chain.join(',')}[g${idx}]`);
          }
          gBase.set(tr.id, `[g${idx}]`);
        });

        globalTracks.forEach((tr, idx) => {
          const rawLbl = gBase.get(tr.id) ?? `[g${idx}]`;
          const rule = musicRules.get(tr.id);
          if (rule) {
            const scIn = scPools.get(rule.voiceId)?.pop();
            if (scIn) {
              const lvl = Math.max(0.1, Math.min(0.5, rule.level));
              const ratio = Math.min(20, Math.max(2, Math.round(1 / Math.max(0.08, lvl))));
              fcParts.push(
                `${rawLbl}${scIn}sidechaincompress=threshold=0.04:ratio=${ratio}:attack=40:release=320:level_sc=1.0:mix=${(1 - lvl * 0.5).toFixed(2)}[g${idx}_duck]`
              );
              allMixLabels.push(`[g${idx}_duck]`);
              return;
            }
          } else if (autoDuckIds.has(tr.id)) {
            const scIn = baseScPools.pop();
            if (scIn) {
              // Gentle auto-ducking of global background audio against [0:a] speech.
              fcParts.push(
                `${rawLbl}${scIn}sidechaincompress=threshold=0.035:ratio=4:attack=45:release=380:level_sc=1.0:mix=0.82[g${idx}_autoduck]`
              );
              allMixLabels.push(`[g${idx}_autoduck]`);
              return;
            }
          }
          allMixLabels.push(rawLbl);
        });

        if (allMixLabels.length === 1) {
          fcParts.push(`${allMixLabels[0]}apad=whole_dur=${concatDur.toFixed(3)}[aout]`);
        } else {
          fcParts.push(
            `${allMixLabels.join('')}amix=inputs=${allMixLabels.length}:duration=longest:dropout_transition=0:normalize=0,apad=whole_dur=${concatDur.toFixed(3)}[aout]`
          );
        }

        args.push(
          '-filter_complex', fcParts.join(';'),
          '-map', '0:v', '-map', '[aout]',
          '-c:v', 'copy',
          '-c:a', 'aac', '-b:a', '192k', '-ar', '44100', '-ac', '2',
          '-t', concatDur.toFixed(3),
          '-movflags', '+faststart',
          renderOutPath
        );
        await runFfmpeg(args);
      } else {
        fs.copyFileSync(concatOutPath, renderOutPath);
      }

      const finalDurationSec = await resolveMediaDurationSec(renderOutPath);
      let workspaceRelPath: string | undefined;
      let savedDiskPath = renderOutPath;
      if (workspaceOutPath && customDir) {
        try {
          fs.copyFileSync(renderOutPath, workspaceOutPath);
          workspaceRelPath = `output/${fileName}`;
          savedDiskPath = workspaceOutPath;
        } catch {}
      }

      sendEvent('done', {
        percent: 100,
        stage: 'Done',
        fileName,
        mediaUrl: `/api/renders/${fileName}`,
        workspaceRelPath,
        diskPath: savedDiskPath,
        durationSec: finalDurationSec,
        hasAudio: anyClipHasAudio || globalTracks.length > 0,
      });
      res.end();
    } catch (err) {
      if (abortController.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
        fail('Sequence render cancelled.');
        return;
      }
      fail(err instanceof Error ? err.message : 'Sequence render failed.');
    } finally {
      clearTimeout(renderTimeout);
      if (activeRenders.get(renderKey)) activeRenders.delete(renderKey);
      for (const dir of tempDirs) {
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
      }
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distCandidates = [
      process.env.CRODS_DIST_DIR ? path.resolve(process.env.CRODS_DIST_DIR) : '',
      path.resolve(process.cwd(), 'dist'),
      path.resolve(APP_ROOT, 'dist'),
      path.resolve(__dirname, 'dist'),
      path.resolve(__dirname, '..', 'dist'),
    ].filter(Boolean);
    const distPath =
      distCandidates.find((dir) => fs.existsSync(path.join(dir, 'index.html'))) ||
      distCandidates[0];

    const resolveIconFile = () => {
      const iconCandidates = [
        path.join(distPath, 'app_icon.ico'),
        path.join(APP_ROOT, 'app_icon.ico'),
        path.join(process.cwd(), 'app_icon.ico'),
        path.join(distPath, 'icon.ico'),
        path.join(APP_ROOT, 'icon.ico'),
        path.join(process.cwd(), 'icon.ico'),
      ];
      return iconCandidates.find((p) => fs.existsSync(p)) || null;
    };

    app.get(['/app_icon.ico', '/favicon.ico'], (_req, res, next) => {
      const iconFile = resolveIconFile();
      if (!iconFile) return next();
      res.type('image/x-icon');
      res.sendFile(iconFile);
    });

    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  activeListenPort = port;
  const host = (process.env.HOST || '0.0.0.0').trim() || '0.0.0.0';
  const server = app.listen(port, host, () => {
    const addr = server.address();
    if (addr && typeof addr === 'object' && typeof addr.port === 'number') {
      activeListenPort = addr.port;
    }
    console.log(`CRODS STUDIO listening on http://${host}:${activeListenPort}`);
  });
  server.on('error', (err) => {
    console.error('Server listen error:', err);
    const hook = (globalThis as { __crodsOnServerError?: (e: unknown) => void }).__crodsOnServerError;
    if (process.env.CRODS_EMBEDDED === '1' && typeof hook === 'function') {
      hook(err);
    } else {
      process.exit(1);
    }
  });
  // A long render streams SSE for minutes; do not let Node's default request
  // timeout (or a 2-minute socket timeout) kill it half way.
  server.timeout = 0;
  server.requestTimeout = 0;
  server.headersTimeout = 0;
  server.keepAliveTimeout = 10 * 60 * 1000;

  const gracefulShutdown = () => {
    for (const [key, entry] of Array.from(activeRenders.entries())) {
      try { entry.abort(); } catch {}
      try { entry.killNow(); } catch {}
      activeRenders.delete(key);
    }
    try {
      server.close(() => process.exit(0));
    } catch {
      process.exit(0);
    }
    setTimeout(() => process.exit(0), 1200).unref();
  };
  process.once('SIGTERM', gracefulShutdown);
  process.once('SIGINT', gracefulShutdown);
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  const hook = (globalThis as { __crodsOnServerError?: (e: unknown) => void }).__crodsOnServerError;
  if (process.env.CRODS_EMBEDDED === '1' && typeof hook === 'function') {
    hook(err);
  } else {
    process.exit(1);
  }
});
