/**
 * Dedicated Ren'Py Dialogue Export Profile for VoiceForge Studio.
 *
 * Generates clean, syntactically valid `.rpy` dialogue scripts and companion
 * `renpy_voice_map.json` manifests anchored strictly to real PCM clip durations,
 * safe ASCII Python/Ren'Py character identifiers, and proper Ren'Py string escaping.
 */

import {
  DialogueTimingEntry,
  RenpyExportOptions,
  sanitizeAsciiSlug,
} from './exportTypes';

const PYTHON_RESERVED = new Set([
  'and',
  'as',
  'assert',
  'async',
  'await',
  'break',
  'class',
  'continue',
  'def',
  'del',
  'elif',
  'else',
  'except',
  'false',
  'finally',
  'for',
  'from',
  'global',
  'if',
  'import',
  'in',
  'is',
  'lambda',
  'none',
  'nonlocal',
  'not',
  'or',
  'pass',
  'raise',
  'return',
  'true',
  'try',
  'while',
  'with',
  'yield',
  'label',
  'scene',
  'show',
  'hide',
  'voice',
  'menu',
  'jump',
  'call',
  'define',
  'default',
  'pause',
]);

/**
 * Converts any Spanish/Unicode character or scene name into a valid ASCII
 * Ren'Py / Python identifier.
 */
export function sanitizeRenpyIdentifier(
  raw: string,
  fallback = 'personaje',
): string {
  let id = sanitizeAsciiSlug(raw, fallback);
  if (/^[0-9]/.test(id)) {
    id = `v_${id}`;
  }
  if (PYTHON_RESERVED.has(id)) {
    id = `chr_${id}`;
  }
  return id || fallback;
}

/**
 * Escapes dialogue text for Ren'Py double-quoted strings:
 * - Backslashes `\` -> ``
 * - Double quotes `"` -> `\"`
 * - Interpolation brackets `[` -> `[[`
 * - Text tag braces `{` -> `{{`
 * - Format percent `%` -> `%%`
 * - Newlines -> `\n`
 */
export function escapeRenpyDialogue(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\[/g, '[[')
    .replace(/\{/g, '{{')
    .replace(/%/g, '%%')
    .replace(/\n/g, '\\n')
    .trim();
}

function escapeRenpySimpleString(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').trim();
}

function normalizeVoiceFolder(folder: string): string {
  const clean = folder
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .replace(/^game\//i, '');
  return clean || 'audio/voice';
}

function formatCommentTime(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(3).padStart(6, '0')}`;
}

export interface RenpyPreviewLineInput {
  index: number;
  blockId: string;
  title: string;
  speakerName: string;
  text: string;
  audioFilename: string;
  realDurationSec: number | null;
  startSec: number;
  endSec: number;
  pauseAfterMs: number;
}

/**
 * Generates a syntactically valid Ren'Py `.rpy` dialogue script.
 */
export function buildRenpyScriptContent(
  lines: readonly RenpyPreviewLineInput[],
  options: RenpyExportOptions,
  projectName: string,
): string {
  const sceneLabel = sanitizeRenpyIdentifier(
    options.sceneLabel,
    'escena_introduccion',
  );
  const voiceFolder = normalizeVoiceFolder(options.voiceFolder);

  // Deduplicate character definitions preserving order
  const charMap = new Map<string, { charId: string; displayName: string }>();
  const resolvedLines = lines.map((line) => {
    const baseName = (line.speakerName || line.title || 'Narrador').trim();
    const charId = sanitizeRenpyIdentifier(baseName, 'narrador');
    if (!charMap.has(charId)) {
      charMap.set(charId, { charId, displayName: baseName });
    }
    return { ...line, charId };
  });

  const out: string[] = [];
  out.push(`# ============================================================`);
  out.push(`# Generado por VoiceForge Studio — Perfil Ren'Py`);
  out.push(`# Proyecto: ${projectName}`);
  out.push(`# Escena: ${sceneLabel} · Bloques con audio real: ${resolvedLines.length}`);
  out.push(`# ============================================================`);
  out.push('');

  if (options.includeDefineCharacter && charMap.size > 0) {
    out.push('# Declaraciones de personajes');
    for (const { charId, displayName } of charMap.values()) {
      out.push(
        `define ${charId} = Character("${escapeRenpySimpleString(displayName)}", voice_tag="${charId}")`,
      );
    }
    out.push('');
  }

  out.push(`label ${sceneLabel}:`);
  if (resolvedLines.length === 0) {
    out.push('    # No hay bloques con audio PCM real asignado todavía.');
    out.push('    return');
    return out.join('\n') + '\n';
  }

  for (const line of resolvedLines) {
    const idxLabel = String(line.index + 1).padStart(2, '0');
    const durComment =
      line.realDurationSec !== null
        ? `${formatCommentTime(line.startSec)} -> ${formatCommentTime(line.endSec)} (${line.realDurationSec.toFixed(3)} s PCM real)`
        : 'sin audio PCM';
    out.push(`    # [${idxLabel}] ${line.title} · ${durComment}`);
    out.push(`    voice "${voiceFolder}/${line.audioFilename}"`);
    out.push(`    ${line.charId} "${escapeRenpyDialogue(line.text)}"`);
    if (options.includePauses && line.pauseAfterMs > 0) {
      out.push(`    pause ${(line.pauseAfterMs / 1000).toFixed(2)}`);
    }
    out.push('');
  }

  out.push('    return');
  return out.join('\n') + '\n';
}

/**
 * Generates `renpy_voice_map.json` linking every script block to its Ren'Py
 * voice path, character variable, and real PCM duration.
 */
export function buildRenpyVoiceMapJson(
  entries: readonly DialogueTimingEntry[],
  options: RenpyExportOptions,
  projectName: string,
): string {
  const sceneLabel = sanitizeRenpyIdentifier(
    options.sceneLabel,
    'escena_introduccion',
  );
  const voiceFolder = normalizeVoiceFolder(options.voiceFolder);

  const payload = {
    format: 'voiceforge-renpy-voice-map',
    schemaVersion: '1.0.0',
    generator: 'VoiceForge Studio',
    exportedAt: new Date().toISOString(),
    projectName,
    sceneLabel,
    voiceFolder,
    entries: entries.map((e) => ({
      index: e.index + 1,
      blockId: e.blockId,
      title: e.title,
      characterId: e.renpyCharId,
      characterName: e.speakerName,
      voicePath: `${voiceFolder}/${e.audioFilename}`,
      archivePath: e.audioPath,
      audioOrigin: e.audioOrigin,
      startSec: Number(e.startSec.toFixed(3)),
      endSec: Number(e.endSec.toFixed(3)),
      realDurationSec: Number(e.realDurationSec.toFixed(3)),
      pauseBeforeMs: e.pauseBeforeMs,
      pauseAfterMs: e.pauseAfterMs,
      text: e.text,
    })),
  };

  return JSON.stringify(payload, null, 2) + '\n';
}

export function buildRenpyAudioArchivePath(
  filename: string,
  options: RenpyExportOptions,
): string {
  const voiceFolder = normalizeVoiceFolder(options.voiceFolder);
  return options.useGameFolderHierarchy
    ? `game/${voiceFolder}/${filename}`
    : `${voiceFolder}/${filename}`;
}

export function buildRenpyScriptArchivePath(
  options: RenpyExportOptions,
): { archivePath: string; filename: string } {
  const sceneLabel = sanitizeRenpyIdentifier(
    options.sceneLabel,
    'escena_introduccion',
  );
  const filename = `${sceneLabel}.rpy`;
  const archivePath = options.useGameFolderHierarchy
    ? `game/script_${filename}`
    : `renpy/${filename}`;
  return { archivePath, filename };
}
