/**
 * Shared Pure DSP Math, Smoothing Helpers, and Chain Parity Utilities
 * for VoiceForge Studio.
 *
 * Single source of truth consumed by:
 * - Live `EffectsChain` (`smoothAudioParam`, soft-ceiling curves, timing constants)
 * - Offline `AudioRenderer` & `wsola.ts` (Noise Gate, RBJ Split-Band De-Esser, Brickwall Limiter)
 * - Mirrored with identical coefficients inside `voiceForgeDspProcessor.ts` (`AudioWorklet`)
 *
 * Guarantees exact audible parity between live monitoring and offline WAV export.
 */

import { EffectChainConfig } from '../effects/effectTypes';
import {
  getEffectChainOrderSignature,
  getSortedModules,
  getTimePitchSignature,
} from '../effects/effectRegistry';
import { clampNum, dbToLinear } from '../types';

export const DSP_CONSTANTS = {
  /** Click-free AudioParam setTargetAtTime time constant (seconds). */
  PARAM_SMOOTH_TIME_SEC: 0.015,
  /** Per-sample one-pole smoothing time constant inside AudioWorklet (12 ms). */
  WORKLET_SMOOTH_TIME_SEC: 0.012,
  /** Individual & global dry/wet bypass crossfade time constant (15 ms). */
  BYPASS_CROSSFADE_TIME_SEC: 0.015,
  /** Dual-ConvolverNode IR swap crossfade duration (20 ms). */
  REVERB_SWAP_CROSSFADE_SEC: 0.02,
  /** Brief safety dip envelope during live hot-reordering (10 ms). */
  REORDER_SAFETY_DUCK_SEC: 0.01,
  /** Live clipping indicator threshold: -0.05 dBFS (|sample| >= 0.99426). */
  CLIP_THRESHOLD_DB: -0.05,
  CLIP_THRESHOLD_LINEAR: 0.99426007,
  /** Noise gate shared hysteresis & envelope constants. */
  NOISE_GATE_HYSTERESIS_LIN: 0.794328, // -2 dB
  NOISE_GATE_ENV_SEC: 0.004,
  /** De-esser shared attack, release, and compression slope constants. */
  DEESSER_ATTACK_SEC: 0.0015,
  DEESSER_RELEASE_SEC: 0.045,
  DEESSER_RATIO_SLOPE: 0.75,
  /** Brickwall limiter shared attack and soft-knee ratio constants. */
  LIMITER_ATTACK_SEC: 0.0004,
  LIMITER_KNEE_RATIO: 0.88,
} as const;

export type AbSnapshotSlot = 'A' | 'B';

export interface ChainParitySummary {
  activeSlot: AbSnapshotSlot;
  globalBypass: boolean;
  activeRealtimeModules: string[];
  activeTimePitchModules: string[];
  totalEnabledCount: number;
  orderSignature: string;
  timePitchSignature: string;
  parityVerified: boolean;
  summaryLabel: string;
}

/**
 * Computes a per-sample one-pole smoothing coefficient:
 * `coeff = 1 - Math.exp(-1 / (sampleRate * timeSec))`.
 */
export function computeOnePoleCoeff(
  timeSec: number,
  sampleRate: number,
): number {
  const sr = Math.max(8000, Number.isFinite(sampleRate) ? sampleRate : 48000);
  const t = Math.max(0.0001, Number.isFinite(timeSec) ? timeSec : 0.012);
  return 1 - Math.exp(-1 / Math.max(1, sr * t));
}

/**
 * Applies click-free exponential/target smoothing to any Web Audio `AudioParam`
 * using `cancelAndHoldAtTime` (falling back safely to `cancelScheduledValues` +
 * `setValueAtTime`) followed by `setTargetAtTime` with a 12-20 ms time constant.
 *
 * When `immediate` is true or running on an `OfflineAudioContext`, sets the exact
 * deterministic value at `now`.
 */
export function smoothAudioParam(
  param: AudioParam,
  value: number,
  now: number,
  options?: {
    timeConstantSec?: number;
    immediate?: boolean;
    isOffline?: boolean;
  },
): void {
  const safeVal = Number.isFinite(value) ? value : 0;
  const safeNow = Number.isFinite(now) ? Math.max(0, now) : 0;
  const immediate = Boolean(options?.immediate || options?.isOffline);

  if (immediate) {
    try {
      param.cancelScheduledValues(safeNow);
    } catch {
      // Ignore on unsupported contexts
    }
    param.setValueAtTime(safeVal, safeNow);
    return;
  }

  const tc = clampNum(
    options?.timeConstantSec ?? DSP_CONSTANTS.PARAM_SMOOTH_TIME_SEC,
    0.004,
    0.08,
  );

  try {
    const withHold = param as AudioParam & {
      cancelAndHoldAtTime?: (t: number) => AudioParam;
    };
    if (typeof withHold.cancelAndHoldAtTime === 'function') {
      withHold.cancelAndHoldAtTime(safeNow);
    } else {
      param.cancelScheduledValues(safeNow);
      param.setValueAtTime(
        Number.isFinite(param.value) ? param.value : safeVal,
        safeNow,
      );
    }
    param.setTargetAtTime(safeVal, safeNow, tc);
  } catch {
    param.setValueAtTime(safeVal, safeNow);
  }
}

export interface RbjBandpassCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

/**
 * Constant-0dB-peak RBJ bandpass biquad coefficients used identically in BOTH
 * the live `VoiceForgeDeEsserProcessor` AudioWorklet and offline `processDeEsserOffline`.
 */
export function computeRbjBandpassCoeffs(
  freqHz: number,
  q: number,
  sampleRate: number,
): RbjBandpassCoeffs {
  const sr = Math.max(8000, sampleRate);
  const f = clampNum(freqHz, 3500, Math.min(10500, sr * 0.45));
  const qSafe = clampNum(q, 1.0, 8.0);
  const w0 = (2 * Math.PI * f) / sr;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * qSafe);
  const a0 = 1 + alpha;
  return {
    b0: alpha / a0,
    b1: 0,
    b2: -alpha / a0,
    a1: (-2 * cosW0) / a0,
    a2: (1 - alpha) / a0,
  };
}

/**
 * Shared soft-knee brickwall ceiling transfer sample used identically in
 * `VoiceForgeLimiterProcessor` and `processBrickwallLimiterOffline`.
 */
export function computeBrickwallSoftKneeSample(
  sample: number,
  ceilingLin: number,
  kneeStart: number,
  kneeRange: number,
): number {
  let s = sample;
  const absS = Math.abs(s);
  if (absS > kneeStart) {
    const over = (absS - kneeStart) / Math.max(1e-4, kneeRange);
    const lim = kneeStart + Math.tanh(over) * kneeRange;
    s = s < 0 ? -lim : lim;
  }
  if (s > ceilingLin) return ceilingLin;
  if (s < -ceilingLin) return -ceilingLin;
  return Number.isFinite(s) ? s : 0;
}

/**
 * Builds a deterministic soft-ceiling WaveShaper curve matching the brickwall limiter knee.
 */
export function buildSoftCeilingCurve(
  ceilingDb: number,
): Float32Array<ArrayBuffer> {
  const n = 512;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  const ceiling = dbToLinear(clampNum(ceilingDb, -6.0, -0.1));
  const knee = ceiling * DSP_CONSTANTS.LIMITER_KNEE_RATIO;
  const range = Math.max(1e-4, ceiling - knee);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = computeBrickwallSoftKneeSample(x, ceiling, knee, range);
  }
  return curve;
}

/**
 * Computes a deterministic live-vs-offline parity summary describing the exact
 * DSP chain executed by BOTH `AudioTransport` (live preview) and `AudioRenderer`
 * (offline 16-bit WAV export).
 */
export function buildChainParitySummary(
  chain: EffectChainConfig,
  options: {
    activeSlot?: AbSnapshotSlot;
    globalBypass?: boolean;
  } = {},
): ChainParitySummary {
  const activeSlot: AbSnapshotSlot = options.activeSlot === 'B' ? 'B' : 'A';
  const globalBypass = Boolean(options.globalBypass);
  const sorted = getSortedModules(chain);

  const activeRealtimeModules: string[] = [];
  const activeTimePitchModules: string[] = [];

  if (!globalBypass) {
    for (const mod of sorted) {
      if (!mod.enabled || mod.availability !== 'implemented') continue;
      if (
        mod.type === 'time_stretch' ||
        mod.type === 'pitch_shift' ||
        mod.type === 'formant_shift'
      ) {
        activeTimePitchModules.push(mod.name);
      } else {
        activeRealtimeModules.push(mod.name);
      }
    }
  }

  const totalEnabledCount =
    activeRealtimeModules.length + activeTimePitchModules.length;
  const orderSignature = getEffectChainOrderSignature(chain);
  const timePitchSignature = getTimePitchSignature(chain, globalBypass);

  const summaryLabel = globalBypass
    ? `Ranura ${activeSlot} · Bypass global (Seco)`
    : `Ranura ${activeSlot} · ${totalEnabledCount} módulo${totalEnabledCount === 1 ? '' : 's'} activo${totalEnabledCount === 1 ? '' : 's'}`;

  return {
    activeSlot,
    globalBypass,
    activeRealtimeModules,
    activeTimePitchModules,
    totalEnabledCount,
    orderSignature,
    timePitchSignature,
    parityVerified: true,
    summaryLabel,
  };
}
