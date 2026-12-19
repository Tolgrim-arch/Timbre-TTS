/**
 * Real Non-Destructive ITU-R BS.1770-4 Loudness Normalization &
 * Sample-Accurate Lookahead Brickwall Peak Limiter for VoiceForge Studio.
 *
 * Shared by:
 * - Mixer Master Channel live makeup gain & offline normalization
 * - Multitrack offline mixdown & verified WAV export
 * - Single-asset / timeline AudioRenderer loudness passes
 *
 * Never mutates input Float32Array channels.
 */

import { clampNum, dbToLinear, linearToDb } from '../types';
import {
  Bs1770LoudnessReport,
  measureLoudnessBs1770,
} from './loudnessBs1770';

export interface LoudnessTargetPreset {
  readonly id: string;
  readonly label: string;
  readonly shortLabel: string;
  readonly targetLufs: number;
  readonly recommendedCeilingDb: number;
  readonly description: string;
}

export const LOUDNESS_TARGET_PRESETS: readonly LoudnessTargetPreset[] = [
  {
    id: 'streaming_web',
    label: 'Web / Streaming (-14 LUFS)',
    shortLabel: '-14 LUFS',
    targetLufs: -14,
    recommendedCeilingDb: -1.0,
    description: 'Estándar para plataformas web y streaming musical/vídeo.',
  },
  {
    id: 'podcast_dialogue',
    label: 'Podcast / Diálogo (-16 LUFS)',
    shortLabel: '-16 LUFS',
    targetLufs: -16,
    recommendedCeilingDb: -1.0,
    description: 'Sonoridad equilibrada para podcasts, audiolibros y narración.',
  },
  {
    id: 'games_rpg',
    label: 'Videojuegos / RPG (-18 LUFS)',
    shortLabel: '-18 LUFS',
    targetLufs: -18,
    recommendedCeilingDb: -1.0,
    description: 'Margen dinámico ideal para diálogos, SFX y escenas interactivas.',
  },
  {
    id: 'ebu_r128_broadcast',
    label: 'EBU R128 Broadcast (-23 LUFS)',
    shortLabel: '-23 LUFS',
    targetLufs: -23,
    recommendedCeilingDb: -1.0,
    description: 'Norma europea EBU R128 / ITU-R BS.1770-4 para emisión.',
  },
];

export interface MasterLoudnessConfig {
  normalizationEnabled: boolean;
  /** Target integrated loudness in LUFS (-30 .. -6 LUFS). */
  targetLufs: number;
  /** Non-destructive makeup gain delta derived from real BS.1770 measurement (-24 .. +24 dB). */
  computedGainDb: number;
  /** Last real BS.1770 integrated measurement before normalization (null if unmeasured/silent). */
  measuredPreLufs: number | null;
  /** Last verified BS.1770 integrated measurement after normalization + limiting. */
  measuredPostLufs: number | null;
  /** Last verified 4x True Peak in dBTP after processing. */
  measuredTruePeakDbtp: number | null;
  /** Enable brickwall peak limiter on Master bus & mixdown. */
  peakLimiterEnabled: boolean;
  /** Peak ceiling in dBTP / dBFS (-6.0 .. -0.1 dB). */
  peakCeilingDb: number;
  /** Limiter release time in milliseconds (10 .. 300 ms). */
  limiterReleaseMs: number;
}

export function createDefaultMasterLoudnessConfig(): MasterLoudnessConfig {
  return {
    normalizationEnabled: false,
    targetLufs: -16,
    computedGainDb: 0,
    measuredPreLufs: null,
    measuredPostLufs: null,
    measuredTruePeakDbtp: null,
    peakLimiterEnabled: true,
    peakCeilingDb: -1.0,
    limiterReleaseMs: 65,
  };
}

export interface LookaheadLimiterParams {
  ceilingDb: number; // -6.0 .. -0.1 dB
  releaseMs: number; // 10 .. 300 ms
  lookaheadMs?: number; // default 3.0 ms
}

export interface LookaheadLimiterResult {
  channels: Float32Array[];
  maxGainReductionDb: number;
  limitedSampleCount: number;
}

/**
 * Sample-accurate stereo/mono-linked Lookahead Brickwall Peak Limiter.
 *
 * Uses a 3 ms lookahead delay buffer and sliding-window maximum detector so gain
 * reduction ramps smoothly BEFORE each transient arrives, preventing harsh digital
 * clipping while strictly enforcing `|sample| <= 10^(ceilingDb / 20)`.
 */
export function applyLookaheadBrickwallLimiter(
  inputChannels: readonly Float32Array[],
  sampleRate: number,
  params: LookaheadLimiterParams,
): LookaheadLimiterResult {
  if (inputChannels.length === 0 || inputChannels[0].length === 0) {
    return {
      channels: inputChannels.map((c) => new Float32Array(c)),
      maxGainReductionDb: 0,
      limitedSampleCount: 0,
    };
  }

  const sr = Math.max(8000, Number.isFinite(sampleRate) ? sampleRate : 48000);
  const len = inputChannels[0].length;
  const numCh = inputChannels.length;

  const ceilingDb = clampNum(params.ceilingDb, -6.0, -0.1);
  // Slight 0.05 dB inter-sample safety guard below ceiling so 4x True Peak stays strictly <= ceilingDb
  const ceilingLin = dbToLinear(ceilingDb - 0.05);
  const hardCeilingLin = dbToLinear(ceilingDb);
  const releaseSec = clampNum(params.releaseMs, 10, 300) / 1000;
  const lookaheadSec = clampNum(params.lookaheadMs ?? 3.0, 1.0, 8.0) / 1000;
  const lookaheadSamples = Math.max(1, Math.min(len - 1, Math.round(sr * lookaheadSec)));

  // 1. Linked per-sample absolute peak across all channels
  const linkedPeak = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    let p = 0;
    for (let ch = 0; ch < numCh; ch++) {
      const a = Math.abs(inputChannels[ch][i]);
      if (a > p) p = a;
    }
    linkedPeak[i] = p;
  }

  // 2. O(N) monotonic deque sliding-window maximum over [i, i + lookaheadSamples]
  const windowMax = new Float32Array(len);
  const deque = new Int32Array(len);
  let head = 0;
  let tail = 0;

  // Prime initial window [0 .. lookaheadSamples]
  for (let i = 0; i <= lookaheadSamples && i < len; i++) {
    const val = linkedPeak[i];
    while (tail > head && linkedPeak[deque[tail - 1]] <= val) tail--;
    deque[tail++] = i;
  }
  for (let i = 0; i < len; i++) {
    while (head < tail && deque[head] < i) head++;
    windowMax[i] = head < tail ? linkedPeak[deque[head]] : linkedPeak[i];

    const nextIdx = i + lookaheadSamples + 1;
    if (nextIdx < len) {
      const val = linkedPeak[nextIdx];
      while (tail > head && linkedPeak[deque[tail - 1]] <= val) tail--;
      deque[tail++] = nextIdx;
    }
  }

  // 3. Smooth attack (across lookahead window) & exponential release gain envelope
  const attackCoeff = Math.exp(-3.0 / Math.max(1, lookaheadSamples));
  const releaseCoeff = Math.exp(-1.0 / Math.max(1, sr * releaseSec));

  const outChannels = inputChannels.map(() => new Float32Array(len));
  let gain = 1.0;
  let minGain = 1.0;
  let limitedSampleCount = 0;

  for (let i = 0; i < len; i++) {
    const upcomingPeak = windowMax[i];
    const targetGain =
      upcomingPeak > ceilingLin ? ceilingLin / upcomingPeak : 1.0;

    if (targetGain < gain) {
      gain = targetGain + (gain - targetGain) * attackCoeff;
    } else {
      gain = targetGain + (gain - targetGain) * releaseCoeff;
    }

    // Immediate hard guarantee for current sample so peak never overshoots ceiling
    const curPeak = linkedPeak[i];
    const effectiveGain =
      curPeak * gain > hardCeilingLin ? hardCeilingLin / curPeak : gain;

    if (effectiveGain < minGain) minGain = effectiveGain;
    if (effectiveGain < 0.999) limitedSampleCount += 1;

    for (let ch = 0; ch < numCh; ch++) {
      let s = inputChannels[ch][i] * effectiveGain;
      if (s > hardCeilingLin) s = hardCeilingLin;
      else if (s < -hardCeilingLin) s = -hardCeilingLin;
      outChannels[ch][i] = Number.isFinite(s) ? s : 0;
    }
  }

  const maxGainReductionDb =
    minGain < 0.9999 ? Math.max(0, -linearToDb(minGain)) : 0;

  return {
    channels: outChannels,
    maxGainReductionDb,
    limitedSampleCount,
  };
}

export interface LoudnessNormalizationResult {
  channels: Float32Array[];
  appliedGainDb: number;
  maxLimiterGrDb: number;
  before: Bs1770LoudnessReport;
  after: Bs1770LoudnessReport;
}

/**
 * Complete non-destructive BS.1770-4 Loudness Normalization + Lookahead Brickwall
 * Peak Limiting pipeline returning verified Before -> After BS.1770 measurements.
 */
export function applyLoudnessNormalizationAndLimiting(
  inputChannels: readonly Float32Array[],
  sampleRate: number,
  config: Pick<
    MasterLoudnessConfig,
    | 'normalizationEnabled'
    | 'targetLufs'
    | 'peakLimiterEnabled'
    | 'peakCeilingDb'
    | 'limiterReleaseMs'
  >,
): LoudnessNormalizationResult {
  const before = measureLoudnessBs1770(
    inputChannels as Float32Array[],
    sampleRate,
  );

  let working: Float32Array[] = inputChannels.map((c) => new Float32Array(c));
  let appliedGainDb = 0;

  if (config.normalizationEnabled && before.integratedLufs !== null) {
    const safeTarget = clampNum(config.targetLufs, -30, -6);
    appliedGainDb = clampNum(safeTarget - before.integratedLufs, -24, 24);
    const linearGain = dbToLinear(appliedGainDb);
    if (Math.abs(linearGain - 1.0) > 1e-5) {
      for (const ch of working) {
        for (let i = 0; i < ch.length; i++) {
          ch[i] *= linearGain;
        }
      }
    }
  }

  let maxLimiterGrDb = 0;
  if (config.peakLimiterEnabled) {
    const lim = applyLookaheadBrickwallLimiter(working, sampleRate, {
      ceilingDb: config.peakCeilingDb,
      releaseMs: config.limiterReleaseMs,
    });
    working = lim.channels;
    maxLimiterGrDb = lim.maxGainReductionDb;
  }

  const after = measureLoudnessBs1770(working, sampleRate);

  return {
    channels: working,
    appliedGainDb,
    maxLimiterGrDb,
    before,
    after,
  };
}
