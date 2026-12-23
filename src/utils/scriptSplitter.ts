import type {
  AudioDuckingConfig,
  GeneratorConfig,
  ImagePrepConfig,
  PremiereXmlConfig,
  ScriptChunk,
  ScriptChunkDurationSec,
  ScriptSplitterConfig,
  SequenceConfig,
  StyleVariablesConfig,
  SubtitlesStyleConfig,
  VideoTrimConfig,
} from '../types/studio';

export const WORDS_PER_SEC = 2.2;

export const DEFAULT_SEQUENCE_CONFIG: SequenceConfig = {
  transition: 'cut',
};

export const DEFAULT_STYLE_CONFIG: StyleVariablesConfig = {
  backgroundColor: '#EAEAE6',
  accentColor: '#1D39C4',
  textColor: '#0B0B0D',
  fontFamily: 'inter',
  tempo: 'dynamic',
};

export const DEFAULT_SPLITTER_CONFIG: ScriptSplitterConfig = {
  rawText: '',
  targetDurationSec: 8,
  chunks: [],
};

export const DEFAULT_DUCKING_CONFIG: AudioDuckingConfig = {
  duckingLevel: 0.2,
};

export const DEFAULT_GENERATOR_CONFIG: GeneratorConfig = {
  mode: 'video',
  outputName: '',
};

export const DEFAULT_SUBTITLES_CONFIG: SubtitlesStyleConfig = {
  mode: 'karaoke',
  position: 'bottom',
  accentColor: '#FACC15',
  fontSize: 'M',
};

export const DEFAULT_TRIM_CONFIG: VideoTrimConfig = {
  startSec: 0,
  endSec: 10,
  speed: 1,
  mute: false,
};

export const DEFAULT_IMAGE_PREP_CONFIG: ImagePrepConfig = {
  bwContrast: false,
  filmGrain: false,
  vignette: false,
  frameRadius: false,
};

export const DEFAULT_PREMIERE_XML_CONFIG: PremiereXmlConfig = {
  silenceThresholdDb: -30,
  minPauseSec: 0.5,
};

export function buildImagePrepCssSummary(cfg: ImagePrepConfig | undefined): {
  filter: string;
  directives: string[];
} {
  if (!cfg) return { filter: 'none', directives: [] };
  const filters: string[] = [];
  const directives: string[] = [];
  if (cfg.bwContrast) {
    filters.push('grayscale(1)', 'contrast(1.28)', 'brightness(1.03)');
    directives.push('Editorial B&W high-contrast (filter: grayscale(1) contrast(1.28) brightness(1.03))');
  }
  if (cfg.filmGrain) {
    directives.push('Subtle film grain texture overlay (SVG feTurbulence or radial noise at 0.08–0.12 opacity, mix-blend-mode: overlay)');
  }
  if (cfg.vignette) {
    directives.push('Cinematic vignette edge darkening (radial-gradient from transparent 55% to rgba(0,0,0,0.55) 100%)');
  }
  if (cfg.frameRadius) {
    directives.push('Rounded editorial frame (border-radius: 18px; border: 1px solid rgba(255,255,255,0.16); overflow: hidden)');
  }
  return {
    filter: filters.length > 0 ? filters.join(' ') : 'none',
    directives,
  };
}

function formatTimecode(totalSec: number): string {
  const clamped = Math.max(0, Math.round(totalSec));
  const mm = Math.floor(clamped / 60);
  const ss = clamped % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

function countWords(text: string): number {
  const tokens = text
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0);
  return tokens.length;
}

/**
 * Splits a single long sentence into smaller clause/word chunks respecting maxWords.
 */
function splitLongSentence(sentence: string, maxWords: number): string[] {
  const trimmed = sentence.trim();
  if (!trimmed) return [];
  if (countWords(trimmed) <= maxWords) return [trimmed];

  // Try splitting on punctuation clauses first (comma, semicolon, colon, em-dash).
  const clauses = trimmed
    .split(/(?<=[,;:\u2014\u2013-])\s+/)
    .map((c) => c.trim())
    .filter(Boolean);

  const pieces: string[] = [];
  let buf = '';
  for (const clause of clauses) {
    const clauseWords = countWords(clause);
    if (clauseWords > maxWords) {
      if (buf) {
        pieces.push(buf);
        buf = '';
      }
      const words = clause.split(/\s+/).filter(Boolean);
      for (let i = 0; i < words.length; i += maxWords) {
        pieces.push(words.slice(i, i + maxWords).join(' '));
      }
      continue;
    }
    if (!buf) {
      buf = clause;
    } else if (countWords(buf) + clauseWords <= maxWords) {
      buf = `${buf} ${clause}`;
    } else {
      pieces.push(buf);
      buf = clause;
    }
  }
  if (buf) pieces.push(buf);
  return pieces;
}

/**
 * Removes Markdown markup (# headings, tables |...|, fenced code blocks, bold/italic, links)
 * so Script Splitter produces clean spoken text chunks.
 */
export function stripMarkdownForSpeech(rawText: string): string {
  if (!rawText) return '';
  let text = rawText.replace(/\r\n/g, '\n');
  // Remove fenced code blocks (```json ... ```, ``` ... ```)
  text = text.replace(/```[\s\S]*?```/g, '\n');
  // Remove HTML comments
  text = text.replace(/<!--[\s\S]*?-->/g, ' ');
  const lines = text.split('\n');
  const cleanedLines: string[] = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      cleanedLines.push('');
      continue;
    }
    // Skip Markdown table rows (| col | col |) and separator rows (|---|---|)
    if (/^\|.*\|$/.test(line) || /^[\s|:-]+$/.test(line)) {
      continue;
    }
    // Skip horizontal rules
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
      continue;
    }
    // Skip pure Markdown heading lines (# Heading, ## Section)
    if (/^#{1,6}\s+/.test(line)) {
      continue;
    }
    // Remove leading blockquote or list markers
    const stripped = line
      .replace(/^>\s+/, '')
      .replace(/^[-*+]\s+/, '')
      .replace(/^\d+\.\s+/, '')
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/(\*\*|__)(.*?)\1/g, '$2')
      .replace(/(\*|_)(.*?)\1/g, '$2');
    if (stripped.trim()) cleanedLines.push(stripped.trim());
  }
  return cleanedLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/**
 * Local zero-API script splitter.
 * Breaks voiceover text by sentences/clauses into balanced scene chunks at ~2.2 words/sec.
 */
export function splitScriptLocally(
  rawText: string,
  targetDurationSec: ScriptChunkDurationSec
): ScriptChunk[] {
  const cleaned = stripMarkdownForSpeech(rawText);
  const normalized = cleaned.replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').trim();
  if (!normalized) return [];

  const targetWords = Math.max(6, Math.round(targetDurationSec * WORDS_PER_SEC));
  const maxWordsPerChunk = Math.max(targetWords + 3, Math.round(targetWords * 1.25));

  // Split by sentence terminators or blank lines.
  const paragraphs = normalized
    .split(/\n{2,}/)
    .map((p) => p.replace(/\n+/g, ' ').trim())
    .filter(Boolean);

  const units: string[] = [];
  for (const para of paragraphs) {
    const sentences = para
      .split(/(?<=[.!?…])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const s of sentences) {
      units.push(...splitLongSentence(s, maxWordsPerChunk));
    }
  }

  if (units.length === 0) return [];

  const totalWords = units.reduce((sum, u) => sum + countWords(u), 0);
  const desiredChunks = Math.max(1, Math.round(totalWords / targetWords));
  const balancedTarget = totalWords / desiredChunks;

  const grouped: string[] = [];
  let current = '';
  let currentWords = 0;

  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    const w = countWords(u);

    if (!current) {
      current = u;
      currentWords = w;
      continue;
    }

    const wouldBe = currentWords + w;
    const distKeep = Math.abs(wouldBe - balancedTarget);
    const distSplit = Math.abs(currentWords - balancedTarget);

    if (wouldBe <= maxWordsPerChunk && (distKeep <= distSplit || currentWords < Math.max(4, balancedTarget * 0.6))) {
      current = `${current} ${u}`;
      currentWords = wouldBe;
    } else {
      grouped.push(current);
      current = u;
      currentWords = w;
    }
  }
  if (current) grouped.push(current);

  let cursorSec = 0;
  return grouped.map((text, index) => {
    const words = countWords(text);
    const estimatedSec = Math.max(2, Math.round((words / WORDS_PER_SEC) * 10) / 10);
    const startSec = cursorSec;
    const endSec = Math.round((cursorSec + estimatedSec) * 10) / 10;
    cursorSec = endSec;
    return {
      id: `scene-${index}`,
      index,
      label: `Scene ${index + 1}`,
      startSec,
      endSec,
      timecode: `${formatTimecode(startSec)}–${formatTimecode(endSec)}`,
      text,
    };
  });
}

export function normalizeHexColor(input: string, fallback: string): string {
  const trimmed = (input || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const [, r, g, b] = trimmed.split('');
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}
