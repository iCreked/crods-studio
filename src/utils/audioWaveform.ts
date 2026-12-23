export const WAVEFORM_BAR_COUNT = 64;

export function buildFallbackWaveform(seed: string, barCount = WAVEFORM_BAR_COUNT): number[] {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < barCount; i++) {
    hash = Math.imul(hash ^ (i + 17), 16777619);
    const n = ((hash >>> 0) % 1000) / 1000;
    const envelope = Math.sin(((i + 1) / (barCount + 1)) * Math.PI);
    const height = 0.16 + (0.28 + n * 0.56) * (0.45 + envelope * 0.55);
    bars.push(Number(Math.min(1, height).toFixed(2)));
  }
  return bars;
}

export function normalizeWaveformBars(
  waveform: number[] | undefined,
  seed: string,
  targetCount = WAVEFORM_BAR_COUNT
): number[] {
  if (!Array.isArray(waveform) || waveform.length === 0) {
    return buildFallbackWaveform(seed, targetCount);
  }
  if (waveform.length === targetCount) {
    return waveform;
  }
  const out: number[] = [];
  for (let i = 0; i < targetCount; i++) {
    const startIdx = Math.floor((i / targetCount) * waveform.length);
    const endIdx = Math.max(startIdx + 1, Math.floor(((i + 1) / targetCount) * waveform.length));
    let peak = 0.12;
    for (let j = startIdx; j < Math.min(waveform.length, endIdx); j++) {
      const v = Number(waveform[j]);
      if (Number.isFinite(v) && v > peak) peak = v;
    }
    out.push(Number(Math.max(0.12, Math.min(1, peak)).toFixed(2)));
  }
  return out;
}

export async function analyzeAudioBufferSource(
  source: ArrayBuffer,
  barCount = WAVEFORM_BAR_COUNT
): Promise<{ durationSec: number; waveform: number[] } | null> {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  let ctx: AudioContext | null = null;
  try {
    ctx = new AudioCtx();
    const copy = source.slice(0);
    const decoded = await ctx.decodeAudioData(copy);
    const rawData = decoded.getChannelData(0);
    const blockSize = Math.max(1, Math.floor(rawData.length / barCount));
    const peaks: number[] = [];
    let maxPeak = 0.001;

    for (let i = 0; i < barCount; i++) {
      const start = i * blockSize;
      const end = Math.min(rawData.length, start + blockSize);
      let sum = 0;
      for (let j = start; j < end; j++) {
        const v = Math.abs(rawData[j]);
        if (v > sum) sum = v;
      }
      if (sum > maxPeak) maxPeak = sum;
      peaks.push(sum);
    }

    const waveform = peaks.map((p) => Number(Math.max(0.12, Math.min(1, p / maxPeak)).toFixed(2)));
    const durationSec = Number.isFinite(decoded.duration) ? decoded.duration : 0;
    return { durationSec, waveform };
  } catch {
    return null;
  } finally {
    if (ctx) {
      void ctx.close().catch(() => {});
    }
  }
}
