import { BUILT_IN_PRESETS, VocalPreset } from '../constants';
import {
  FindMatch,
  FindReplaceOptions,
  ScriptBlock,
  cloneScriptBlock,
  estimateBlockDurationSec,
  generateBlockId,
  sanitizeSynthesisParams,
} from './scriptTypes';

export interface TextMetrics {
  words: number;
  chars: number;
  charsNoSpaces: number;
  lines: number;
}

export interface ScriptSummaryMetrics {
  blockCount: number;
  totalWords: number;
  totalChars: number;
  totalCharsNoSpaces: number;
  totalEstimatedDurationSec: number;
  totalRealAudioDurationSec: number;
  totalRealWithPausesSec: number;
  blocksWithRealAudio: number;
  importedCount: number;
  generatedCount: number;
  errorCount: number;
}

export function countTextMetrics(text: string): TextMetrics {
  const safe = text ?? '';
  const trimmed = safe.trim();
  const words = trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0;
  const chars = safe.length;
  const charsNoSpaces = safe.replace(/\s+/g, '').length;
  const lines = trimmed ? safe.split(/\r?\n/).length : 0;
  return { words, chars, charsNoSpaces, lines };
}

export function computeScriptSummaryMetrics(
  blocks: ScriptBlock[],
): ScriptSummaryMetrics {
  let totalWords = 0;
  let totalChars = 0;
  let totalCharsNoSpaces = 0;
  let totalEstimatedDurationSec = 0;
  let totalRealAudioDurationSec = 0;
  let totalRealWithPausesSec = 0;
  let blocksWithRealAudio = 0;
  let importedCount = 0;
  let generatedCount = 0;
  let errorCount = 0;

  for (const b of blocks) {
    const m = countTextMetrics(b.text);
    totalWords += m.words;
    totalChars += m.chars;
    totalCharsNoSpaces += m.charsNoSpaces;
    totalEstimatedDurationSec += b.estimatedDurationSec;

    if (typeof b.realDurationSec === 'number' && b.realDurationSec > 0) {
      blocksWithRealAudio += 1;
      totalRealAudioDurationSec += b.realDurationSec;
      totalRealWithPausesSec +=
        b.realDurationSec + (b.pauseBeforeMs + b.pauseAfterMs) / 1000;
    }

    if (b.generationState === 'imported' || b.audioOrigin === 'imported') {
      importedCount += 1;
    } else if (
      b.generationState === 'generated' ||
      b.audioOrigin === 'generated'
    ) {
      generatedCount += 1;
    } else if (b.generationState === 'synthesis_error') {
      errorCount += 1;
    }
  }

  return {
    blockCount: blocks.length,
    totalWords,
    totalChars,
    totalCharsNoSpaces,
    totalEstimatedDurationSec,
    totalRealAudioDurationSec,
    totalRealWithPausesSec,
    blocksWithRealAudio,
    importedCount,
    generatedCount,
    errorCount,
  };
}

// ============================================================================
// PARAGRAPH & SPANISH-AWARE SENTENCE SPLITTING
// ============================================================================

const SPANISH_ABBREVIATIONS = new Set([
  'sr',
  'sra',
  'srta',
  'dr',
  'dra',
  'prof',
  'ing',
  'lic',
  'arq',
  'etc',
  'ej',
  'pág',
  'pag',
  'págs',
  'pags',
  'núm',
  'num',
  'art',
  'cap',
  'vol',
  'tel',
  'av',
  'avda',
  'ud',
  'uds',
  'vd',
  'vds',
  'd',
  'dña',
  'sta',
  'sto',
  'aprox',
  'fig',
  'inc',
  'ltda',
  'vs',
  'ms',
  'mr',
  'mrs',
]);

export function splitTextIntoParagraphs(text: string): string[] {
  const normalized = text.replace(/\r\n?/g, '\n').trim();
  if (!normalized) return [];
  return normalized
    .split(/\n\s*\n+/)
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk.length > 0);
}

export function splitTextIntoLines(text: string): string[] {
  const normalized = text.replace(/\r\n?/g, '\n').trim();
  if (!normalized) return [];
  return normalized
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

/**
 * Spanish-aware sentence splitter:
 * - Respects `¡...!`, `¿...?`, `.`, `...`, `…`, `!`, `?`
 * - Preserves closing quotes/brackets (`"`, `»`, `”`, `)`, `]`) with the preceding sentence
 * - Protects common Spanish abbreviations (`Sr.`, `Sra.`, `Dr.`, `etc.`, `p.ej.`, `EE.UU.`) and decimals (`3.14`)
 */
export function splitTextIntoSentences(text: string): string[] {
  const normalized = text.replace(/\r\n?/g, '\n').trim();
  if (!normalized) return [];

  const paragraphs = normalized.split(/\n\s*\n+/);
  const results: string[] = [];

  for (const para of paragraphs) {
    const cleanPara = para.replace(/\n+/g, ' ').replace(/\s{2,}/g, ' ').trim();
    if (!cleanPara) continue;

    let start = 0;
    let i = 0;
    while (i < cleanPara.length) {
      const ch = cleanPara[i];
      const isTerminal =
        ch === '.' || ch === '!' || ch === '?' || ch === '…';

      if (!isTerminal) {
        i++;
        continue;
      }

      // Consume consecutive terminal punctuation (e.g. `...`, `?!`, `!!`)
      let endIdx = i;
      while (
        endIdx + 1 < cleanPara.length &&
        (cleanPara[endIdx + 1] === '.' ||
          cleanPara[endIdx + 1] === '!' ||
          cleanPara[endIdx + 1] === '?' ||
          cleanPara[endIdx + 1] === '…')
      ) {
        endIdx++;
      }

      const isSingleDot = ch === '.' && endIdx === i;

      // Protect decimals like `3.14` or version numbers `v1.2`
      if (isSingleDot) {
        const prevChar = i > 0 ? cleanPara[i - 1] : '';
        const nextChar = endIdx + 1 < cleanPara.length ? cleanPara[endIdx + 1] : '';
        if (/\d/.test(prevChar) && /\d/.test(nextChar)) {
          i = endIdx + 1;
          continue;
        }
        // Protect dotted initials like `p.ej.` or `EE.UU.` when followed immediately by a letter
        if (/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(nextChar)) {
          i = endIdx + 1;
          continue;
        }
        // Protect common Spanish abbreviations (`Sr.`, `Sra.`, `Dr.`, `etc.`)
        const beforeDot = cleanPara.slice(start, i);
        const wordMatch = beforeDot.match(/([A-Za-zÁÉÍÓÚÜÑáéíóúüñ]+)$/);
        if (wordMatch) {
          const token = wordMatch[1].toLowerCase();
          if (SPANISH_ABBREVIATIONS.has(token)) {
            i = endIdx + 1;
            continue;
          }
        }
      }

      // Include trailing closing quotes / parentheses
      while (
        endIdx + 1 < cleanPara.length &&
        /["'»”’)\]]/.test(cleanPara[endIdx + 1])
      ) {
        endIdx++;
      }

      // Split if end of paragraph or followed by whitespace
      const atEnd = endIdx + 1 >= cleanPara.length;
      const followedBySpace = !atEnd && /\s/.test(cleanPara[endIdx + 1]);

      if (atEnd || followedBySpace) {
        const sentence = cleanPara.slice(start, endIdx + 1).trim();
        if (sentence.length > 0) {
          results.push(sentence);
        }
        start = endIdx + 1;
        while (start < cleanPara.length && /\s/.test(cleanPara[start])) {
          start++;
        }
        i = start;
      } else {
        i = endIdx + 1;
      }
    }

    if (start < cleanPara.length) {
      const remainder = cleanPara.slice(start).trim();
      if (remainder.length > 0) {
        results.push(remainder);
      }
    }
  }

  return results;
}

export function splitBlocksByMode(
  blocks: ScriptBlock[],
  targetIds: Set<string>,
  mode: 'paragraphs' | 'sentences',
): {
  blocks: ScriptBlock[];
  createdIds: string[];
  splitSourceCount: number;
} {
  const nextBlocks: ScriptBlock[] = [];
  const createdIds: string[] = [];
  let splitSourceCount = 0;

  for (const block of blocks) {
    if (!targetIds.has(block.id)) {
      nextBlocks.push(block);
      continue;
    }

    const parts =
      mode === 'paragraphs'
        ? splitTextIntoParagraphs(block.text)
        : splitTextIntoSentences(block.text);

    if (parts.length <= 1) {
      nextBlocks.push(block);
      continue;
    }

    splitSourceCount++;
    parts.forEach((part, idx) => {
      const id = idx === 0 ? block.id : generateBlockId('seg');
      if (idx > 0) createdIds.push(id);
      const childTitle =
        idx === 0 ? block.title : `${block.title} (${idx + 1})`;
      const pauseBeforeMs = idx === 0 ? block.pauseBeforeMs : 0;
      const pauseAfterMs = block.pauseAfterMs;
      const cloned: ScriptBlock = {
        ...cloneScriptBlock(block, { resetAudio: true, newId: id }),
        title: childTitle,
        text: part,
        pauseBeforeMs,
        pauseAfterMs,
        srtTiming: idx === 0 ? block.srtTiming : undefined,
        estimatedDurationSec: estimateBlockDurationSec(
          part,
          block.synthesisParams.rate,
          pauseBeforeMs,
          pauseAfterMs,
        ),
      };
      nextBlocks.push(cloned);
    });
  }

  return { blocks: nextBlocks, createdIds, splitSourceCount };
}

// ============================================================================
// CONTINUOUS TEXT <-> INDEPENDENT BLOCKS SYNCHRONIZATION
// ============================================================================

export function blocksToContinuousText(
  blocks: ScriptBlock[],
  includeSpeakerHeaders = false,
): string {
  if (blocks.length === 0) return '';
  if (!includeSpeakerHeaders) {
    return blocks.map((b) => b.text.trim()).join('\n\n');
  }
  return blocks
    .map((b) => {
      const label = b.title.trim();
      const body = b.text.trim();
      return label ? `[${label}]\n${body}` : body;
    })
    .join('\n\n');
}

function normalizeMatchKey(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * Synchronizes continuous editor text back into `ScriptBlock[]`, preserving
 * existing block IDs, assigned voices, providers, presets, synthesisParams,
 * pauses, and attached audio metadata by exact-text match or positional index.
 */
export function syncContinuousTextToBlocks(
  continuousText: string,
  existingBlocks: ScriptBlock[],
  presets: VocalPreset[] = BUILT_IN_PRESETS,
  options: {
    splitMode?: 'paragraphs' | 'sentences';
    parseHeaders?: boolean;
  } = {},
): ScriptBlock[] {
  const { splitMode = 'paragraphs', parseHeaders = false } = options;

  const rawChunks =
    splitMode === 'sentences'
      ? splitTextIntoSentences(continuousText)
      : splitTextIntoParagraphs(continuousText);

  if (rawChunks.length === 0) {
    const first = existingBlocks[0];
    if (first) {
      return [
        {
          ...cloneScriptBlock(first),
          text: '',
          estimatedDurationSec: estimateBlockDurationSec(
            '',
            first.synthesisParams.rate,
            first.pauseBeforeMs,
            first.pauseAfterMs,
          ),
        },
      ];
    }
    const basePreset = presets[0] ?? BUILT_IN_PRESETS[0];
    const params = sanitizeSynthesisParams(basePreset.dsp, basePreset.dsp);
    return [
      {
        id: generateBlockId('seg'),
        title: 'Bloque 01',
        text: '',
        voiceId: null,
        providerId: null,
        presetId: basePreset.id,
        emotion: 'neutral',
        synthesisParams: params,
        pauseBeforeMs: 0,
        pauseAfterMs: 300,
        audioAssetId: null,
        audioOrigin: null,
        sourceFileName: null,
        generationState: 'idle',
        generationError: null,
        estimatedDurationSec: 0.3,
        realDurationSec: null,
      },
    ];
  }

  // Extract optional [Header] from chunks when parseHeaders is active
  const parsedItems = rawChunks.map((chunk) => {
    if (parseHeaders) {
      const headerMatch = chunk.match(/^\[([^\]\x0a]{1,64})\]\s*\x0a([\s\S]*)$/);
      if (headerMatch) {
        return {
          title: headerMatch[1].trim(),
          text: headerMatch[2].trim(),
        };
      }
    }
    return { title: null as string | null, text: chunk.trim() };
  });

  // Build lookup of existing blocks by normalized text for smart metadata preservation
  const usedExistingIds = new Set<string>();
  const byNormalizedText = new Map<string, ScriptBlock[]>();
  for (const b of existingBlocks) {
    const key = normalizeMatchKey(b.text);
    const list = byNormalizedText.get(key) ?? [];
    list.push(b);
    byNormalizedText.set(key, list);
  }

  const templateBlock = existingBlocks[existingBlocks.length - 1] ?? null;
  const fallbackPreset = presets[0] ?? BUILT_IN_PRESETS[0];

  // First pass: exact normalized text matches
  const matchedSources: Array<ScriptBlock | null> = parsedItems.map((item) => {
    const key = normalizeMatchKey(item.text);
    const candidates = byNormalizedText.get(key);
    if (!candidates) return null;
    const found = candidates.find((c) => !usedExistingIds.has(c.id));
    if (found) {
      usedExistingIds.add(found.id);
      return found;
    }
    return null;
  });

  // Second pass: positional fallback for edited paragraphs
  const remainingExisting = existingBlocks.filter(
    (b) => !usedExistingIds.has(b.id),
  );
  let remainingIdx = 0;

  return parsedItems.map((item, idx) => {
    let source = matchedSources[idx];
    if (!source && remainingIdx < remainingExisting.length) {
      source = remainingExisting[remainingIdx++];
      usedExistingIds.add(source.id);
    }

    if (source) {
      const textUnchanged =
        normalizeMatchKey(source.text) === normalizeMatchKey(item.text);
      const nextTitle = item.title || source.title;
      return {
        ...cloneScriptBlock(source, {
          resetAudio: false,
        }),
        title: nextTitle,
        text: item.text,
        estimatedDurationSec: estimateBlockDurationSec(
          item.text,
          source.synthesisParams.rate,
          source.pauseBeforeMs,
          source.pauseAfterMs,
        ),
        // Preserve attached imported audio even if text edited; keep generated audio too (non-destructive)
        realDurationSec: textUnchanged
          ? source.realDurationSec
          : source.realDurationSec,
      };
    }

    const baseParams = templateBlock
      ? { ...templateBlock.synthesisParams }
      : sanitizeSynthesisParams(fallbackPreset.dsp, fallbackPreset.dsp);
    const pauseAfterMs = templateBlock ? templateBlock.pauseAfterMs : 300;
    return {
      id: generateBlockId('seg'),
      title: item.title || `Bloque ${String(idx + 1).padStart(2, '0')}`,
      text: item.text,
      voiceId: templateBlock?.voiceId ?? null,
      providerId: templateBlock?.providerId ?? null,
      presetId: templateBlock?.presetId ?? fallbackPreset.id,
      emotion: templateBlock?.emotion ?? 'neutral',
      synthesisParams: baseParams,
      pauseBeforeMs: 0,
      pauseAfterMs,
      audioAssetId: null,
      audioOrigin: null,
      sourceFileName: null,
      generationState: 'idle',
      generationError: null,
      estimatedDurationSec: estimateBlockDurationSec(
        item.text,
        baseParams.rate,
        0,
        pauseAfterMs,
      ),
      realDurationSec: null,
    };
  });
}

// ============================================================================
// FIND & REPLACE ENGINE (UNICODE / SPANISH SAFE)
// ============================================================================

export function escapeRegex(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const WORD_CHAR_RE = /[A-Za-z0-9_ÁÉÍÓÚÜÑáéíóúüñÀÈÌÒÙàèìòùÇç]/;

export function isWholeWordBoundary(
  text: string,
  start: number,
  end: number,
): boolean {
  const prev = start > 0 ? text[start - 1] : '';
  const next = end < text.length ? text[end] : '';
  const leftOk = !prev || !WORD_CHAR_RE.test(prev);
  const rightOk = !next || !WORD_CHAR_RE.test(next);
  return leftOk && rightOk;
}

export function buildSearchRegex(
  query: string,
  options: Pick<FindReplaceOptions, 'caseSensitive' | 'useRegex'>,
): { regex: RegExp | null; error: string | null } {
  if (!query) return { regex: null, error: null };
  const flags = options.caseSensitive ? 'g' : 'gi';
  try {
    const pattern = options.useRegex ? query : escapeRegex(query);
    return { regex: new RegExp(pattern, flags), error: null };
  } catch (err) {
    return {
      regex: null,
      error:
        err instanceof Error
          ? `Expresión regular inválida: ${err.message}`
          : 'Expresión regular inválida.',
    };
  }
}

export function findMatchesInBlocks(
  blocks: ScriptBlock[],
  query: string,
  options: FindReplaceOptions,
  selectedIds?: Set<string>,
): { matches: FindMatch[]; error: string | null } {
  if (!query) return { matches: [], error: null };
  const { regex, error } = buildSearchRegex(query, options);
  if (error || !regex) return { matches: [], error };

  const matches: FindMatch[] = [];
  blocks.forEach((block, blockIndex) => {
    if (options.onlySelected && selectedIds && !selectedIds.has(block.id)) {
      return;
    }
    regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(block.text)) !== null) {
      const matchedText = m[0];
      const start = m.index;
      const end = start + matchedText.length;
      if (matchedText.length === 0) {
        regex.lastIndex++;
        continue;
      }
      if (!options.wholeWord || isWholeWordBoundary(block.text, start, end)) {
        matches.push({
          blockId: block.id,
          blockIndex,
          start,
          end,
          matchedText,
        });
      }
    }
  });

  return { matches, error: null };
}

export function replaceSingleMatchInBlocks(
  blocks: ScriptBlock[],
  match: FindMatch,
  replacement: string,
): ScriptBlock[] {
  return blocks.map((block) => {
    if (block.id !== match.blockId) return block;
    const nextText =
      block.text.slice(0, match.start) +
      replacement +
      block.text.slice(match.end);
    return {
      ...block,
      text: nextText,
      estimatedDurationSec: estimateBlockDurationSec(
        nextText,
        block.synthesisParams.rate,
        block.pauseBeforeMs,
        block.pauseAfterMs,
      ),
    };
  });
}

export function replaceAllMatchesInBlocks(
  blocks: ScriptBlock[],
  query: string,
  replacement: string,
  options: FindReplaceOptions,
  selectedIds?: Set<string>,
): {
  blocks: ScriptBlock[];
  replacementsCount: number;
  affectedBlockIds: string[];
  error: string | null;
} {
  const { matches, error } = findMatchesInBlocks(
    blocks,
    query,
    options,
    selectedIds,
  );
  if (error || matches.length === 0) {
    return { blocks, replacementsCount: 0, affectedBlockIds: [], error };
  }

  const byBlock = new Map<string, FindMatch[]>();
  for (const m of matches) {
    const arr = byBlock.get(m.blockId) ?? [];
    arr.push(m);
    byBlock.set(m.blockId, arr);
  }

  const affectedBlockIds: string[] = [];
  let replacementsCount = 0;

  const nextBlocks = blocks.map((block) => {
    const blockMatches = byBlock.get(block.id);
    if (!blockMatches || blockMatches.length === 0) return block;
    affectedBlockIds.push(block.id);
    // Replace from right to left so indices stay valid
    let text = block.text;
    for (let i = blockMatches.length - 1; i >= 0; i--) {
      const m = blockMatches[i];
      text = text.slice(0, m.start) + replacement + text.slice(m.end);
      replacementsCount++;
    }
    return {
      ...block,
      text,
      estimatedDurationSec: estimateBlockDurationSec(
        text,
        block.synthesisParams.rate,
        block.pauseBeforeMs,
        block.pauseAfterMs,
      ),
    };
  });

  return { blocks: nextBlocks, replacementsCount, affectedBlockIds, error: null };
}
