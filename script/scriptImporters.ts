import { BUILT_IN_PRESETS, EmotionTone, VocalPreset } from '../constants';
import {
  ScriptBlock,
  ScriptSrtTiming,
  clampPauseMs,
  estimateBlockDurationSec,
  generateBlockId,
  sanitizeSynthesisParams,
} from './scriptTypes';
import {
  splitTextIntoLines,
  splitTextIntoParagraphs,
  splitTextIntoSentences,
} from './scriptTextUtils';

export type TxtImportSplitMode = 'paragraphs' | 'lines' | 'sentences';

export interface ImportedBlockDraft {
  title: string;
  text: string;
  pauseBeforeMs: number;
  pauseAfterMs: number;
  srtTiming?: ScriptSrtTiming;
}

export interface ScriptImportParseResult {
  format: 'txt' | 'srt';
  drafts: ImportedBlockDraft[];
  warnings: string[];
  totalSrtDurationSec?: number;
}

function stripBomAndNormalize(raw: string): string {
  return raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

function decodeBasicHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ');
}

function stripSubtitleMarkup(text: string): string {
  // Strip SubRip/ASS tags like <i>, <b>, <u>, <font color="...">, {\an8}
  const withoutTags = text
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/\{\\[a-z0-9]+[^}]*\}/gi, '');
  return decodeBasicHtmlEntities(withoutTags);
}

/**
 * Detects optional `Personaje: diálogo` or `[Personaje] diálogo` speaker prefixes
 * while ignoring URLs (`http://`) and timecodes (`12:30`).
 */
export function extractSpeakerPrefix(
  text: string,
): { speaker: string | null; dialogue: string } {
  const trimmed = text.trim();

  // Pattern 1: `[Personaje] texto` or `[Personaje]\ntexto`
  const bracketMatch = trimmed.match(/^\[([^\]\x0a]{1,48})\]\s*[:\-–—]?\s*([\s\S]+)$/);
  if (bracketMatch && bracketMatch[2].trim()) {
    return {
      speaker: bracketMatch[1].trim(),
      dialogue: bracketMatch[2].trim(),
    };
  }

  // Pattern 2: `Personaje: diálogo`
  const colonMatch = trimmed.match(/^([A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9 ._-]{1,38}):\s+([\s\S]+)$/);
  if (colonMatch) {
    const candidate = colonMatch[1].trim();
    const rest = colonMatch[2].trim();
    const lower = candidate.toLowerCase();
    const isUrlOrTime =
      lower === 'http' ||
      lower === 'https' ||
      /^\d{1,2}$/.test(candidate);
    if (!isUrlOrTime && rest.length > 0) {
      return { speaker: candidate, dialogue: rest };
    }
  }

  return { speaker: null, dialogue: trimmed };
}

/**
 * Parses a plain `.txt` script into block drafts.
 */
export function parseTxtScript(
  rawText: string,
  options: {
    splitMode?: TxtImportSplitMode;
    detectSpeakerPrefix?: boolean;
    defaultPauseAfterMs?: number;
  } = {},
): ScriptImportParseResult {
  const {
    splitMode = 'paragraphs',
    detectSpeakerPrefix = true,
    defaultPauseAfterMs = 300,
  } = options;

  const clean = stripBomAndNormalize(rawText).trim();
  if (!clean) {
    return {
      format: 'txt',
      drafts: [],
      warnings: ['El archivo TXT está vacío.'],
    };
  }

  const chunks =
    splitMode === 'lines'
      ? splitTextIntoLines(clean)
      : splitMode === 'sentences'
        ? splitTextIntoSentences(clean)
        : splitTextIntoParagraphs(clean);

  const drafts: ImportedBlockDraft[] = chunks.map((chunk, idx) => {
    if (detectSpeakerPrefix) {
      const { speaker, dialogue } = extractSpeakerPrefix(chunk);
      return {
        title: speaker || `Línea ${String(idx + 1).padStart(2, '0')}`,
        text: dialogue,
        pauseBeforeMs: 0,
        pauseAfterMs: clampPauseMs(defaultPauseAfterMs, 300),
      };
    }
    return {
      title: `Línea ${String(idx + 1).padStart(2, '0')}`,
      text: chunk,
      pauseBeforeMs: 0,
      pauseAfterMs: clampPauseMs(defaultPauseAfterMs, 300),
    };
  });

  return {
    format: 'txt',
    drafts,
    warnings: [],
  };
}

const SRT_TIME_RE =
  /^\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})/;

function parseTimePartsToMs(
  h: string,
  m: string,
  s: string,
  ms: string,
): number {
  const paddedMs = ms.padEnd(3, '0').slice(0, 3);
  return (
    Number(h) * 3600000 +
    Number(m) * 60000 +
    Number(s) * 1000 +
    Number(paddedMs)
  );
}

export function formatSrtTimeMs(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const hours = Math.floor(safe / 3600000);
  const mins = Math.floor((safe % 3600000) / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const millis = safe % 1000;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
}

/**
 * Parses a standard SubRip `.srt` file:
 * - UTF-8 / BOM safe, CRLF/LF safe
 * - Handles optional cue index, multi-line cues, and strips `<i>`/`<b>`/`<font>` tags
 * - Computes inter-cue `pauseAfterMs` from gap to next cue and preserves exact `srtTiming`
 */
export function parseSrtScript(
  rawText: string,
  options: { detectSpeakerPrefix?: boolean } = {},
): ScriptImportParseResult {
  const { detectSpeakerPrefix = true } = options;
  const clean = stripBomAndNormalize(rawText).trim();
  const warnings: string[] = [];

  if (!clean) {
    return {
      format: 'srt',
      drafts: [],
      warnings: ['El archivo SRT está vacío.'],
    };
  }

  const rawBlocks = clean.split(/\n\s*\n+/);
  interface ParsedCue {
    index?: number;
    startMs: number;
    endMs: number;
    text: string;
  }

  const cues: ParsedCue[] = [];

  for (let bIdx = 0; bIdx < rawBlocks.length; bIdx++) {
    const lines = rawBlocks[bIdx]
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l, i) => !(i === 0 && l.trim() === ''));

    if (lines.length === 0) continue;

    let timeLineIdx = -1;
    let cueIndex: number | undefined;

    for (let i = 0; i < Math.min(2, lines.length); i++) {
      if (SRT_TIME_RE.test(lines[i])) {
        timeLineIdx = i;
        if (i === 1 && /^\d+$/.test(lines[0].trim())) {
          cueIndex = Number(lines[0].trim());
        }
        break;
      }
    }

    if (timeLineIdx === -1) {
      warnings.push(`Bloque SRT #${bIdx + 1} omitido: sin línea de tiempo válida.`);
      continue;
    }

    const match = lines[timeLineIdx].match(SRT_TIME_RE);
    if (!match) continue;

    const startMs = parseTimePartsToMs(match[1], match[2], match[3], match[4]);
    const endMs = Math.max(
      startMs,
      parseTimePartsToMs(match[5], match[6], match[7], match[8]),
    );

    const textLines = lines
      .slice(timeLineIdx + 1)
      .map((l) => stripSubtitleMarkup(l).trim())
      .filter(Boolean);

    const joined = textLines.join(' ').replace(/\s{2,}/g, ' ').trim();
    if (!joined) {
      warnings.push(`Subtítulo #${cueIndex ?? bIdx + 1} vacío omitido.`);
      continue;
    }

    cues.push({
      index: cueIndex ?? cues.length + 1,
      startMs,
      endMs,
      text: joined,
    });
  }

  if (cues.length === 0) {
    return {
      format: 'srt',
      drafts: [],
      warnings:
        warnings.length > 0
          ? warnings
          : ['No se detectaron entradas SubRip (.srt) válidas.'],
    };
  }

  const drafts: ImportedBlockDraft[] = cues.map((cue, idx) => {
    const nextCue = cues[idx + 1];
    const gapMs = nextCue ? Math.max(0, nextCue.startMs - cue.endMs) : 250;
    const pauseAfterMs = clampPauseMs(Math.min(gapMs, 8000), 250);
    const pauseBeforeMs =
      idx === 0 && cue.startMs > 0 && cue.startMs <= 5000
        ? clampPauseMs(cue.startMs, 0)
        : 0;

    let title = `SRT ${String(cue.index ?? idx + 1).padStart(2, '0')}`;
    let text = cue.text;
    if (detectSpeakerPrefix) {
      const { speaker, dialogue } = extractSpeakerPrefix(cue.text);
      if (speaker) {
        title = speaker;
        text = dialogue;
      }
    }

    return {
      title,
      text,
      pauseBeforeMs,
      pauseAfterMs,
      srtTiming: {
        index: cue.index,
        startMs: cue.startMs,
        endMs: cue.endMs,
      },
    };
  });

  const lastEndMs = cues[cues.length - 1]?.endMs ?? 0;

  return {
    format: 'srt',
    drafts,
    warnings,
    totalSrtDurationSec: lastEndMs / 1000,
  };
}

export function detectScriptFileFormat(
  fileName: string,
  content: string,
): 'srt' | 'txt' {
  if (/\.srt$/i.test(fileName.trim())) return 'srt';
  if (SRT_TIME_RE.test(content) || /\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->/.test(content)) {
    return 'srt';
  }
  return 'txt';
}

export function buildBlocksFromImportDrafts(
  drafts: ImportedBlockDraft[],
  defaults: {
    voiceId?: string | null;
    providerId?: string | null;
    presetId?: string | null;
    emotion?: EmotionTone;
  } = {},
  presets: VocalPreset[] = BUILT_IN_PRESETS,
): ScriptBlock[] {
  const preset =
    presets.find((p) => p.id === defaults.presetId) ??
    presets[0] ??
    BUILT_IN_PRESETS[0];

  return drafts.map((draft, idx) => {
    const synthesisParams = sanitizeSynthesisParams(preset.dsp, preset.dsp);
    return {
      id: generateBlockId(`imp${idx}`),
      title: draft.title || `Bloque ${String(idx + 1).padStart(2, '0')}`,
      text: draft.text,
      voiceId: defaults.voiceId ?? null,
      providerId: defaults.providerId ?? null,
      presetId: preset.id,
      emotion: defaults.emotion ?? 'neutral',
      synthesisParams,
      pauseBeforeMs: clampPauseMs(draft.pauseBeforeMs, 0),
      pauseAfterMs: clampPauseMs(draft.pauseAfterMs, 300),
      audioAssetId: null,
      audioOrigin: null,
      sourceFileName: null,
      generationState: 'idle',
      generationError: null,
      estimatedDurationSec: estimateBlockDurationSec(
        draft.text,
        synthesisParams.rate,
        draft.pauseBeforeMs,
        draft.pauseAfterMs,
      ),
      realDurationSec: null,
      srtTiming: draft.srtTiming ? { ...draft.srtTiming } : undefined,
    };
  });
}
