import {
  cloneEffectChainConfig,
  sanitizeEffectChainConfig,
} from '../audio/core/effects/effectRegistry';
import {
  BUILT_IN_PRESETS,
  DEFAULT_SEGMENTS,
  DEFAULT_SEGMENTS_EN,
  EmotionTone,
  ScriptSegment,
  VocalPreset,
  VoiceDspParams,
} from '../constants';
import type { DeferredVoiceBinding } from '../presets/presetTypes';

export type ScriptEditorViewMode = 'blocks' | 'continuous';

export type ScriptBlockAudioOrigin = 'imported' | 'generated' | null;

export type ScriptBlockGenerationState =
  | 'idle'
  | 'generating'
  | 'generated'
  | 'imported'
  | 'synthesis_error';

/**
 * Per-block voice & DSP synthesis parameters.
 * Directly compatible with `VoiceDspParams` (Inspector + Effects Rack + AudioCore)
 * while adding per-block DSP bypass support.
 */
export interface ScriptBlockSynthesisParams extends VoiceDspParams {
  bypass?: boolean;
}

export interface ScriptSrtTiming {
  index?: number;
  startMs: number;
  endMs: number;
}

/**
 * Rich, TTS-engine-independent dialogue & narration block model.
 * Persists independently of provider installation, connection, or failure states.
 */
export interface ScriptBlock {
  id: string;
  /** Optional speaker / scene / character tag */
  title: string;
  /** Visual script dialogue text (never destructively altered by pronunciation rules) */
  text: string;
  /** Stable voice ID (`${providerId}::${voiceId}`) or provider-local voice ID */
  voiceId: string | null;
  /** Optional explicit TTS provider ID associated with the selected voice */
  providerId: string | null;
  /** Associated DSP processing preset ID */
  presetId: string | null;
  /** Optional Voice (TTS) Identity preset ID */
  voicePresetId?: string | null;
  /** Deferred TTS engine/voice configuration preserved when target provider is uninstalled or disconnected */
  deferredVoiceBinding?: DeferredVoiceBinding | null;
  /** Expressive delivery tag */
  emotion: EmotionTone;
  /** Per-block voice/DSP synthesis parameters */
  synthesisParams: ScriptBlockSynthesisParams;
  /** Configurable silence before the block in milliseconds */
  pauseBeforeMs: number;
  /** Configurable silence after the block in milliseconds */
  pauseAfterMs: number;
  /** Associated immutable AudioAsset ID in AudioCore.buffers (null if no real audio) */
  audioAssetId: string | null;
  /** Explicit audio origin: 'imported' | 'generated' | null */
  audioOrigin: ScriptBlockAudioOrigin;
  /** Original file name when audio was imported locally */
  sourceFileName?: string | null;
  /** Independent block generation/audio state */
  generationState: ScriptBlockGenerationState;
  /** Honest diagnostic error message when `generationState === 'synthesis_error'` */
  generationError?: string | null;
  /** Deterministic estimated duration in seconds (text + speed + pauses) */
  estimatedDurationSec: number;
  /** Strictly real duration in seconds from AudioAsset/measured playback, or null when no real audio exists */
  realDurationSec: number | null;
  /** Snapshot signature of neural synthesis inputs (text, voice, provider, emotion, pronunciation rules) used when audio was last generated. DSP changes never alter this! */
  neuralSnapshotSignature?: string | null;
  /** Optional preserved SubRip (.srt) cue timing metadata */
  srtTiming?: ScriptSrtTiming;
}

export interface PronunciationRule {
  id: string;
  original: string;
  replacement: string;
  enabled: boolean;
  caseSensitive: boolean;
  wholeWord: boolean;
  isRegex: boolean;
  notes?: string;
}

export interface FindReplaceOptions {
  caseSensitive: boolean;
  wholeWord: boolean;
  useRegex: boolean;
  onlySelected: boolean;
}

export interface FindMatch {
  blockId: string;
  blockIndex: number;
  start: number;
  end: number;
  matchedText: string;
}

export type BatchGenerationScope = 'selected' | 'missing_audio' | 'all';

export interface BatchGenerationProgress {
  running: boolean;
  scope: BatchGenerationScope;
  currentIndex: number;
  total: number;
  currentBlockId: string | null;
  currentBlockTitle: string;
  generatedCount: number;
  errorCount: number;
  skippedCount: number;
}

export function sanitizeSynthesisParams(
  raw: Partial<ScriptBlockSynthesisParams> | undefined,
  fallback?: VoiceDspParams,
): ScriptBlockSynthesisParams {
  const base = fallback ?? BUILT_IN_PRESETS[0].dsp;
  return {
    rate:
      typeof raw?.rate === 'number' && Number.isFinite(raw.rate)
        ? Math.max(0.55, Math.min(1.85, raw.rate))
        : base.rate,
    pitchSemitones:
      typeof raw?.pitchSemitones === 'number' &&
      Number.isFinite(raw.pitchSemitones)
        ? Math.max(-12, Math.min(12, raw.pitchSemitones))
        : base.pitchSemitones,
    formantRatio:
      typeof raw?.formantRatio === 'number' && Number.isFinite(raw.formantRatio)
        ? Math.max(0.65, Math.min(1.35, raw.formantRatio))
        : base.formantRatio,
    warmth:
      typeof raw?.warmth === 'number' && Number.isFinite(raw.warmth)
        ? Math.max(0, Math.min(100, raw.warmth))
        : base.warmth,
    presence:
      typeof raw?.presence === 'number' && Number.isFinite(raw.presence)
        ? Math.max(0, Math.min(100, raw.presence))
        : base.presence,
    compression:
      typeof raw?.compression === 'number' && Number.isFinite(raw.compression)
        ? Math.max(0, Math.min(100, raw.compression))
        : base.compression,
    gainDb:
      typeof raw?.gainDb === 'number' && Number.isFinite(raw.gainDb)
        ? Math.max(-12, Math.min(12, raw.gainDb))
        : base.gainDb,
    reverbMix:
      typeof raw?.reverbMix === 'number' && Number.isFinite(raw.reverbMix)
        ? Math.max(0, Math.min(0.85, raw.reverbMix))
        : base.reverbMix,
    fxEq: typeof raw?.fxEq === 'boolean' ? raw.fxEq : base.fxEq,
    fxCompressor:
      typeof raw?.fxCompressor === 'boolean'
        ? raw.fxCompressor
        : base.fxCompressor,
    fxDeEsser:
      typeof raw?.fxDeEsser === 'boolean' ? raw.fxDeEsser : base.fxDeEsser,
    fxReverb: typeof raw?.fxReverb === 'boolean' ? raw.fxReverb : base.fxReverb,
    fxRadio: typeof raw?.fxRadio === 'boolean' ? raw.fxRadio : base.fxRadio,
    fxRobotic:
      typeof raw?.fxRobotic === 'boolean' ? raw.fxRobotic : base.fxRobotic,
    bypass: typeof raw?.bypass === 'boolean' ? raw.bypass : false,
    effectChain: raw?.effectChain
      ? sanitizeEffectChainConfig(raw.effectChain)
      : base.effectChain
        ? cloneEffectChainConfig(base.effectChain)
        : undefined,
  };
}

export function parseVoiceReference(
  voiceId: string | null | undefined,
  providerId: string | null | undefined,
): { voiceId: string | null; providerId: string | null } {
  const cleanVoice = typeof voiceId === 'string' ? voiceId.trim() : '';
  const cleanProvider = typeof providerId === 'string' ? providerId.trim() : '';
  if (!cleanVoice) {
    return { voiceId: null, providerId: cleanProvider || null };
  }
  const sepIdx = cleanVoice.indexOf('::');
  if (sepIdx > 0) {
    const parsedProvider = cleanVoice.slice(0, sepIdx).trim();
    const parsedVoice = cleanVoice.slice(sepIdx + 2).trim();
    return {
      voiceId: parsedVoice || null,
      providerId: cleanProvider || parsedProvider || null,
    };
  }
  return {
    voiceId: cleanVoice,
    providerId: cleanProvider || null,
  };
}

export function generateBlockId(prefix = 'blk'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function clampPauseMs(value: unknown, fallback = 0): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(30000, Math.round(n)));
}

/**
 * Deterministic spoken-duration estimator (without pre/post pauses).
 */
export function estimateSpokenDurationSec(text: string, speed = 1.0): number {
  const clean = text.trim();
  if (!clean) return 0;
  const clampedRate = Math.max(0.5, Math.min(2.0, Number.isFinite(speed) ? speed : 1.0));
  let spokenChars = 0;
  let spaces = 0;
  let shortPauses = 0;
  let longPauses = 0;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === ' ' || ch === '\n' || ch === '\t') {
      spaces++;
    } else if (ch === ',' || ch === ';' || ch === ':') {
      shortPauses++;
    } else if (ch === '.' || ch === '!' || ch === '?' || ch === '…') {
      longPauses++;
    } else if (ch !== '¡' && ch !== '¿') {
      spokenChars++;
    }
  }

  const baseSec =
    spokenChars / 15.4 +
    spaces * 0.012 +
    shortPauses * 0.22 +
    longPauses * 0.36 +
    0.16;

  return Math.max(0.4, baseSec / clampedRate);
}

/**
 * Deterministic total estimated duration for a block including `pauseBeforeMs` and `pauseAfterMs`.
 */
export function estimateBlockDurationSec(
  text: string,
  speed = 1.0,
  pauseBeforeMs = 0,
  pauseAfterMs = 0,
): number {
  const spoken = estimateSpokenDurationSec(text, speed);
  const pauseSec =
    (Math.max(0, pauseBeforeMs) + Math.max(0, pauseAfterMs)) / 1000;
  return spoken + pauseSec;
}

const VALID_EMOTIONS = new Set<EmotionTone>([
  'neutral',
  'heroico',
  'sereno',
  'urgente',
  'festivo',
  'susurro',
]);

/**
 * Backward-compatible migration from legacy `ScriptSegment` OR partially stored `ScriptBlock`.
 */
export function migrateLegacySegmentToBlock(
  raw: Partial<ScriptBlock> & Partial<ScriptSegment>,
  presets: VocalPreset[] = BUILT_IN_PRESETS,
): ScriptBlock {
  const presetId =
    typeof raw.presetId === 'string' && raw.presetId.trim()
      ? raw.presetId
      : presets[0]?.id ?? BUILT_IN_PRESETS[0].id;
  const preset =
    presets.find((p) => p.id === presetId) ?? presets[0] ?? BUILT_IN_PRESETS[0];

  const dspSource = raw.synthesisParams ?? raw.dspOverride ?? preset.dsp;
  const synthesisParams = sanitizeSynthesisParams(dspSource, preset.dsp);

  const parsedVoice = parseVoiceReference(raw.voiceId, raw.providerId);
  const emotion: EmotionTone =
    raw.emotion && VALID_EMOTIONS.has(raw.emotion) ? raw.emotion : 'neutral';
  const text = typeof raw.text === 'string' ? raw.text : '';
  const pauseBeforeMs = clampPauseMs(raw.pauseBeforeMs, 0);
  const pauseAfterMs = clampPauseMs(raw.pauseAfterMs, 300);

  const srtTiming =
    raw.srtTiming &&
    typeof raw.srtTiming.startMs === 'number' &&
    typeof raw.srtTiming.endMs === 'number' &&
    Number.isFinite(raw.srtTiming.startMs) &&
    Number.isFinite(raw.srtTiming.endMs)
      ? {
          index:
            typeof raw.srtTiming.index === 'number'
              ? raw.srtTiming.index
              : undefined,
          startMs: Math.max(0, Math.round(raw.srtTiming.startMs)),
          endMs: Math.max(
            Math.round(raw.srtTiming.startMs),
            Math.round(raw.srtTiming.endMs),
          ),
        }
      : undefined;

  return {
    id:
      typeof raw.id === 'string' && raw.id.trim()
        ? raw.id
        : generateBlockId('seg'),
    title:
      typeof raw.title === 'string' && raw.title.trim()
        ? raw.title
        : 'Bloque sin título',
    text,
    voiceId: parsedVoice.voiceId,
    providerId: parsedVoice.providerId,
    presetId,
    voicePresetId:
      typeof raw.voicePresetId === 'string' && raw.voicePresetId.trim()
        ? raw.voicePresetId.trim()
        : null,
    deferredVoiceBinding:
      raw.deferredVoiceBinding && typeof raw.deferredVoiceBinding === 'object'
        ? {
            ...raw.deferredVoiceBinding,
            neuralParams: { ...(raw.deferredVoiceBinding.neuralParams ?? {}) },
          }
        : null,
    emotion,
    synthesisParams,
    pauseBeforeMs,
    pauseAfterMs,
    // Volatile runtime audio references start clean unless re-attached to an existing AudioAsset
    audioAssetId: null,
    audioOrigin: null,
    sourceFileName: null,
    generationState: 'idle',
    generationError: null,
    estimatedDurationSec: estimateBlockDurationSec(
      text,
      synthesisParams.rate,
      pauseBeforeMs,
      pauseAfterMs,
    ),
    realDurationSec: null,
    srtTiming,
  };
}

export function createDefaultScriptBlocks(
  presets: VocalPreset[] = BUILT_IN_PRESETS,
  locale: 'en' | 'es' = 'en',
): ScriptBlock[] {
  const source = locale === 'es' ? DEFAULT_SEGMENTS : DEFAULT_SEGMENTS_EN;
  return source.map((seg) =>
    migrateLegacySegmentToBlock(seg, presets),
  );
}

export function cloneScriptBlock(
  block: ScriptBlock,
  options: { resetAudio?: boolean; newId?: string; titleSuffix?: string } = {},
): ScriptBlock {
  const { resetAudio = false, newId, titleSuffix } = options;
  return {
    ...block,
    id: newId ?? block.id,
    title: titleSuffix ? `${block.title}${titleSuffix}` : block.title,
    synthesisParams: {
      ...block.synthesisParams,
      effectChain: block.synthesisParams.effectChain
        ? cloneEffectChainConfig(block.synthesisParams.effectChain)
        : undefined,
    },
    deferredVoiceBinding: block.deferredVoiceBinding
      ? {
          ...block.deferredVoiceBinding,
          neuralParams: { ...block.deferredVoiceBinding.neuralParams },
        }
      : null,
    srtTiming: block.srtTiming ? { ...block.srtTiming } : undefined,
    audioAssetId: resetAudio ? null : block.audioAssetId,
    audioOrigin: resetAudio ? null : block.audioOrigin,
    sourceFileName: resetAudio ? null : block.sourceFileName ?? null,
    generationState: resetAudio ? 'idle' : block.generationState,
    generationError: resetAudio ? null : block.generationError ?? null,
    realDurationSec: resetAudio ? null : block.realDurationSec,
  };
}

export function cloneScriptBlocks(blocks: ScriptBlock[]): ScriptBlock[] {
  return blocks.map((b) => cloneScriptBlock(b));
}

export function toLegacyScriptSegment(block: ScriptBlock): ScriptSegment {
  return {
    id: block.id,
    title: block.title,
    voiceId: block.voiceId ?? '',
    presetId: block.presetId ?? BUILT_IN_PRESETS[0].id,
    emotion: block.emotion,
    pauseAfterMs: block.pauseAfterMs,
    text: block.text,
    dspOverride: { ...block.synthesisParams },
  };
}

export function getEffectiveBlockDsp(
  block: ScriptBlock | null,
  presets: VocalPreset[],
): VoiceDspParams {
  if (!block) return BUILT_IN_PRESETS[0].dsp;
  if (block.synthesisParams) {
    return block.synthesisParams;
  }
  const preset =
    presets.find((p) => p.id === block.presetId) ??
    presets[0] ??
    BUILT_IN_PRESETS[0];
  return preset.dsp;
}

/**
 * Computes a deterministic signature of ONLY the neural TTS inputs for a block:
 * dialogue text, assigned voice/provider, emotion, and active pronunciation rules.
 * Real-time DSP & local WSOLA changes intentionally DO NOT affect this signature.
 */
export function computeBlockNeuralSignature(
  block: Pick<ScriptBlock, 'text' | 'voiceId' | 'providerId' | 'emotion'>,
  pronunciationRules: PronunciationRule[],
): string {
  const activeRules = pronunciationRules
    .filter((r) => r.enabled && r.original.trim().length > 0)
    .map(
      (r) =>
        `${r.original}=>${r.replacement}:${r.caseSensitive ? 1 : 0}${r.wholeWord ? 1 : 0}${r.isRegex ? 1 : 0}`,
    )
    .join(';');
  return `${block.providerId ?? ''}|${block.voiceId ?? ''}|${block.emotion}|${block.text.trim()}|${activeRules}`;
}

/**
 * Returns `true` ONLY when a generated block has modified neural inputs compared
 * to the snapshot used to generate its current audio. Real-time DSP tweaks never trigger this.
 */
export function isBlockNeuralParamsDirty(
  block: ScriptBlock | null | undefined,
  pronunciationRules: PronunciationRule[],
): boolean {
  if (!block) return false;
  if (block.audioOrigin !== 'generated') return false;
  if (!block.neuralSnapshotSignature) return false;
  return (
    computeBlockNeuralSignature(block, pronunciationRules) !==
    block.neuralSnapshotSignature
  );
}
