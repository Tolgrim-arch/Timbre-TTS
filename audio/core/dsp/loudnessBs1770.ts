/**
 * Verifiable ITU-R BS.1770-4 / EBU R128 Loudness & 4x True Peak Engine
 * for VoiceForge Studio.
 *
 * Completely independent of any TTS provider or UI state.
 *
 * Implements:
 * 1. Sample-rate-adaptive K-weighting biquad pair (Stage 1 Acoustic Head High-Shelf
 *    + Stage 2 RLB 2nd-order High-Pass) with exact ITU-R BS.1770-4 Annex 1 reference
 *    coefficients at 48 kHz and exact bilinear-transform synthesis for any other
 *    sample rate (24000, 44100, 96000 Hz, etc.).
 * 2. Offline full-program analysis (`measureLoudnessBs1770`):
 *    - 400 ms overlapping gating blocks (100 ms hop / 75% overlap)
 *    - Absolute gate (-70.0 LKFS) + Relative gate (ungatedMean - 10.0 LU)
 *    - Integrated Loudness (LUFS), Max Momentary (400 ms), Max Short-Term (3.0 s)
 *    - Loudness Range (LRA, EBU Tech 3342 10th-95th percentile of -20 LU gated 3 s blocks)
 *    - Sample Peak (dBFS) and 4x Oversampled Polyphase Sinc True Peak (dBTP)
 * 3. Real-time streaming LUFS meter (`RealtimeBs1770Meter`) processing live PCM blocks
 *    through stateful K-weighting biquads with honest `-Infinity` (`null`) drop on silence.
 * 4. Deterministic reference compliance self-test (`verifyBs1770Compliance`).
 */

export interface BiquadCoeffs {
  readonly b0: number;
  readonly b1: number;
  readonly b2: number;
  readonly a1: number;
  readonly a2: number;
}

export interface KWeightingFilterPair {
  readonly sampleRate: number;
  readonly stage1Shelf: BiquadCoeffs;
  readonly stage2RlbHighPass: BiquadCoeffs;
}

export interface Bs1770LoudnessReport {
  readonly sampleRate: number;
  readonly channels: number;
  readonly durationSec: number;
  /** Integrated gated loudness in LUFS (null when silent / below -70 LKFS gate). */
  readonly integratedLufs: number | null;
  /** Maximum 400 ms momentary loudness in LUFS (null when silent). */
  readonly maxMomentaryLufs: number | null;
  /** Maximum 3.0 s short-term loudness in LUFS (null when silent). */
  readonly maxShortTermLufs: number | null;
  /** EBU Tech 3342 Loudness Range in LU (0 when insufficient gated blocks). */
  readonly lraLu: number;
  /** Maximum raw sample peak in dBFS (-Infinity when completely zero). */
  readonly samplePeakDbfs: number;
  /** Maximum 4x oversampled True Peak in dBTP (-Infinity when completely zero). */
  readonly truePeakDbtp: number;
  /** Number of 400 ms blocks surviving absolute (-70 LKFS) gate. */
  readonly absoluteGatedBlocks: number;
  /** Number of 400 ms blocks surviving relative (-10 LU) gate. */
  readonly relativeGatedBlocks: number;
  /** Relative gate threshold in LUFS (null if no blocks survived absolute gate). */
  readonly relativeThresholdLufs: number | null;
}

export interface RealtimeBs1770Snapshot {
  readonly momentaryLufs: number | null;
  readonly shortTermLufs: number | null;
  readonly integratedLufs: number | null;
  readonly samplePeakDbfs: number;
  readonly truePeakDbtp: number;
  readonly gatedBlockCount: number;
  readonly active: boolean;
}

export interface Bs1770ComplianceCase {
  readonly id: string;
  readonly label: string;
  readonly sampleRate: number;
  readonly channels: number;
  readonly expectedValue: number;
  readonly measuredValue: number;
  readonly delta: number;
  readonly tolerance: number;
  readonly unit: 'LUFS' | 'dBTP';
  readonly passed: boolean;
}

export interface Bs1770ComplianceReport {
  readonly passed: boolean;
  readonly referenceEquation: string;
  readonly cases: readonly Bs1770ComplianceCase[];
  readonly maxAbsErrorLu: number;
  readonly verifiedAt: number;
}

const BS1770_OFFSET_DB = -0.691;
const ABSOLUTE_GATE_LUFS = -70.0;
const RELATIVE_GATE_OFFSET_LU = 10.0;
const LRA_RELATIVE_GATE_OFFSET_LU = 20.0;
const MIN_ENERGY = 1e-12;

// Exact ITU-R BS.1770-4 Annex 1 Reference Coefficients at 48000 Hz
const BS1770_48K_STAGE1: BiquadCoeffs = {
  b0: 1.53512485958697,
  b1: -2.69169618940638,
  b2: 1.19839281085285,
  a1: -1.69065929318241,
  a2: 0.73248077421585,
};

const BS1770_48K_STAGE2: BiquadCoeffs = {
  b0: 1.0,
  b1: -2.0,
  b2: 1.0,
  a1: -1.99004745483398,
  a2: 0.99007225036621,
};

// S-domain prototype constants matching ITU-R BS.1770-4 Annex 1 (Mansbridge et al.)
const SHELF_GAIN_DB = 3.999843853973347;
const SHELF_F0_HZ = 1681.974450955533;
const SHELF_Q = 0.7071752369554196;

const RLB_F0_HZ = 38.13547087602444;
const RLB_Q = 0.5003270373238773;

// Reference passband normalization factor at 48 kHz so non-48 kHz rates match +0.691 dB at 1 kHz
const RLB_48K_K = Math.tan((Math.PI * RLB_F0_HZ) / 48000);
const RLB_48K_A0 = 1 + RLB_48K_K / RLB_Q + RLB_48K_K * RLB_48K_K;

/**
 * Computes exact ITU-R BS.1770-4 K-weighting biquad coefficients for ANY sample rate.
 * At 48000 Hz returns the exact Annex 1 Table 1 & Table 2 coefficients verbatim;
 * at other sample rates (24000, 44100, 96000 Hz, etc.) synthesizes exact
 * bilinear-transform biquads from the BS.1770 analog prototype.
 */
export function computeBs1770KWeightingCoeffs(
  sampleRate: number,
): KWeightingFilterPair {
  const fs = Math.max(8000, Number.isFinite(sampleRate) ? sampleRate : 48000);

  if (Math.abs(fs - 48000) < 0.5) {
    return {
      sampleRate: 48000,
      stage1Shelf: BS1770_48K_STAGE1,
      stage2RlbHighPass: BS1770_48K_STAGE2,
    };
  }

  // Stage 1: Acoustic head high-shelf pre-filter (+4 dB above ~1.68 kHz)
  const k1 = Math.tan((Math.PI * SHELF_F0_HZ) / fs);
  const k1Sq = k1 * k1;
  const vh = Math.pow(10, SHELF_GAIN_DB / 20);
  const vb = Math.pow(vh, 0.4996667741545416);
  const a0_1 = 1 + k1 / SHELF_Q + k1Sq;
  const stage1Shelf: BiquadCoeffs = {
    b0: (vh + (vb * k1) / SHELF_Q + k1Sq) / a0_1,
    b1: (2 * (k1Sq - vh)) / a0_1,
    b2: (vh - (vb * k1) / SHELF_Q + k1Sq) / a0_1,
    a1: (2 * (k1Sq - 1)) / a0_1,
    a2: (1 - k1 / SHELF_Q + k1Sq) / a0_1,
  };

  // Stage 2: RLB 2nd-order high-pass filter (~38.135 Hz)
  const k2 = Math.tan((Math.PI * RLB_F0_HZ) / fs);
  const k2Sq = k2 * k2;
  const a0_2 = 1 + k2 / RLB_Q + k2Sq;
  const normScale = RLB_48K_A0 / a0_2;
  const stage2RlbHighPass: BiquadCoeffs = {
    b0: normScale,
    b1: -2 * normScale,
    b2: normScale,
    a1: (2 * (k2Sq - 1)) / a0_2,
    a2: (1 - k2 / RLB_Q + k2Sq) / a0_2,
  };

  return {
    sampleRate: fs,
    stage1Shelf,
    stage2RlbHighPass,
  };
}

/**
 * ITU-R BS.1770-4 channel weighting factors G_i:
 * - Mono / L / R / C: 1.0
 * - Surround Ls / Rs (channels 3, 4 in 5.1 layout): 1.41 (~+1.5 dB)
 * - LFE (channel 3 in 6-ch 5.1 layout): 0.0
 */
export function getBs1770ChannelWeight(
  channelIndex: number,
  totalChannels: number,
): number {
  if (totalChannels <= 3) return 1.0;
  if (totalChannels === 6) {
    if (channelIndex === 3) return 0.0; // LFE excluded
    if (channelIndex === 4 || channelIndex === 5) return 1.41; // Ls, Rs
    return 1.0;
  }
  if (channelIndex >= 3) return 1.41;
  return 1.0;
}

export function energyToLufs(weightedMeanSquare: number): number | null {
  if (!Number.isFinite(weightedMeanSquare) || weightedMeanSquare <= MIN_ENERGY) {
    return null;
  }
  const lufs = BS1770_OFFSET_DB + 10 * Math.log10(weightedMeanSquare);
  return Number.isFinite(lufs) ? lufs : null;
}

export function linearPeakToDbfs(linearPeak: number): number {
  if (!Number.isFinite(linearPeak) || linearPeak <= 1e-10) {
    return -Infinity;
  }
  return 20 * Math.log10(linearPeak);
}

// ============================================================================
// 4x OVERSAMPLED POLYPHASE SINC FIR FILTER FOR TRUE PEAK (dBTP)
// ============================================================================

const TRUE_PEAK_TAPS = 12;
const TRUE_PEAK_HALF = TRUE_PEAK_TAPS / 2;

function buildPolyphase4xSincKernels(): readonly Float64Array[] {
  // Phases 1/4, 2/4, 3/4 (phase 0 is exact original sample)
  const phases = [0.25, 0.5, 0.75];
  return phases.map((frac) => {
    const kernel = new Float64Array(TRUE_PEAK_TAPS);
    let sum = 0;
    for (let k = 0; k < TRUE_PEAK_TAPS; k++) {
      const n = k - (TRUE_PEAK_HALF - 1) - frac; // centered between sample 5 and 6
      const sinc =
        Math.abs(n) < 1e-9 ? 1.0 : Math.sin(Math.PI * n) / (Math.PI * n);
      // Hann window over [-HALF, +HALF]
      const winPos = (k - frac) / (TRUE_PEAK_TAPS - 1);
      const hann =
        winPos >= 0 && winPos <= 1
          ? 0.5 - 0.5 * Math.cos(2 * Math.PI * winPos)
          : 0;
      const w = sinc * hann;
      kernel[k] = w;
      sum += w;
    }
    if (Math.abs(sum) > 1e-9) {
      for (let k = 0; k < TRUE_PEAK_TAPS; k++) kernel[k] /= sum;
    }
    return kernel;
  });
}

const POLYPHASE_4X_KERNELS = buildPolyphase4xSincKernels();

/**
 * Measures both raw Sample Peak (linear) and 4x oversampled polyphase-sinc
 * True Peak (linear) across a channel buffer.
 */
export function measureChannelPeaksLinear(channel: Float32Array): {
  samplePeak: number;
  truePeak: number;
} {
  const len = channel.length;
  if (len === 0) return { samplePeak: 0, truePeak: 0 };

  let samplePeak = 0;
  let truePeak = 0;
  const k1 = POLYPHASE_4X_KERNELS[0];
  const k2 = POLYPHASE_4X_KERNELS[1];
  const k3 = POLYPHASE_4X_KERNELS[2];

  for (let i = 0; i < len; i++) {
    const abs0 = Math.abs(channel[i]);
    if (abs0 > samplePeak) samplePeak = abs0;
    if (abs0 > truePeak) truePeak = abs0;
  }

  // Only skip expensive 4x oversampling if completely silent
  if (samplePeak <= 1e-9) {
    return { samplePeak: 0, truePeak: 0 };
  }

  // Evaluate 3 inter-sample phases between i and i+1 using 12-tap polyphase FIR
  for (let i = 0; i < len - 1; i++) {
    const sA = Math.abs(channel[i]);
    const sB = Math.abs(channel[i + 1]);
    // Fast bound skip: inter-sample sinc overshoot cannot exceed ~1.5x local max
    if (Math.max(sA, sB) * 1.65 < truePeak) continue;

    let p1 = 0;
    let p2 = 0;
    let p3 = 0;
    const base = i - (TRUE_PEAK_HALF - 1);
    for (let tap = 0; tap < TRUE_PEAK_TAPS; tap++) {
      const idx = base + tap;
      const sample = idx >= 0 && idx < len ? channel[idx] : 0;
      p1 += sample * k1[tap];
      p2 += sample * k2[tap];
      p3 += sample * k3[tap];
    }
    const maxInter = Math.max(Math.abs(p1), Math.abs(p2), Math.abs(p3));
    if (maxInter > truePeak) truePeak = maxInter;
  }

  return { samplePeak, truePeak };
}

/**
 * Stateful 2-stage K-weighting biquad filter (Direct Form II Transposed for numerical stability).
 */
class KWeightingChannelFilter {
  private s1z1 = 0;
  private s1z2 = 0;
  private s2z1 = 0;
  private s2z2 = 0;

  private readonly s1: BiquadCoeffs;
  private readonly s2: BiquadCoeffs;

  constructor(pair: KWeightingFilterPair) {
    this.s1 = pair.stage1Shelf;
    this.s2 = pair.stage2RlbHighPass;
  }

  reset(): void {
    this.s1z1 = 0;
    this.s1z2 = 0;
    this.s2z1 = 0;
    this.s2z2 = 0;
  }

  processSample(x: number): number {
    const { b0: a_b0, b1: a_b1, b2: a_b2, a1: a_a1, a2: a_a2 } = this.s1;
    const y1 = a_b0 * x + this.s1z1;
    this.s1z1 = a_b1 * x - a_a1 * y1 + this.s1z2;
    this.s1z2 = a_b2 * x - a_a2 * y1;

    const { b0: b_b0, b1: b_b1, b2: b_b2, a1: b_a1, a2: b_a2 } = this.s2;
    const y2 = b_b0 * y1 + this.s2z1;
    this.s2z1 = b_b1 * y1 - b_a1 * y2 + this.s2z2;
    this.s2z2 = b_b2 * y1 - b_a2 * y2;

    return Number.isFinite(y2) ? y2 : 0;
  }
}

function extractChannels(
  input: AudioBuffer | Float32Array[] | Float32Array,
  explicitSampleRate?: number,
): { channels: Float32Array[]; sampleRate: number } {
  if (input instanceof Float32Array) {
    return {
      channels: [input],
      sampleRate: explicitSampleRate ?? 48000,
    };
  }
  if (Array.isArray(input)) {
    return {
      channels: input,
      sampleRate: explicitSampleRate ?? 48000,
    };
  }
  const channels: Float32Array[] = [];
  for (let ch = 0; ch < input.numberOfChannels; ch++) {
    channels.push(input.getChannelData(ch));
  }
  return {
    channels,
    sampleRate: explicitSampleRate ?? input.sampleRate,
  };
}

function computePercentile(sortedAsc: number[], p01: number): number {
  if (sortedAsc.length === 0) return 0;
  if (sortedAsc.length === 1) return sortedAsc[0];
  const idx = p01 * (sortedAsc.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.min(sortedAsc.length - 1, lo + 1);
  const frac = idx - lo;
  return sortedAsc[lo] + (sortedAsc[hi] - sortedAsc[lo]) * frac;
}

/**
 * Full-program offline ITU-R BS.1770-4 / EBU R128 loudness & True Peak analysis.
 * Never mutates the input buffers.
 */
export function measureLoudnessBs1770(
  input: AudioBuffer | Float32Array[] | Float32Array,
  sampleRateOverride?: number,
): Bs1770LoudnessReport {
  const { channels, sampleRate } = extractChannels(input, sampleRateOverride);
  const numCh = channels.length;
  const totalSamples = channels[0]?.length ?? 0;

  if (numCh === 0 || totalSamples === 0 || sampleRate <= 0) {
    return {
      sampleRate: sampleRate || 48000,
      channels: numCh,
      durationSec: 0,
      integratedLufs: null,
      maxMomentaryLufs: null,
      maxShortTermLufs: null,
      lraLu: 0,
      samplePeakDbfs: -Infinity,
      truePeakDbtp: -Infinity,
      absoluteGatedBlocks: 0,
      relativeGatedBlocks: 0,
      relativeThresholdLufs: null,
    };
  }

  // 1. Sample Peak & 4x True Peak across raw input channels
  let maxSamplePeak = 0;
  let maxTruePeak = 0;
  for (let ch = 0; ch < numCh; ch++) {
    const p = measureChannelPeaksLinear(channels[ch]);
    if (p.samplePeak > maxSamplePeak) maxSamplePeak = p.samplePeak;
    if (p.truePeak > maxTruePeak) maxTruePeak = p.truePeak;
  }

  // 2. K-weighting & 100 ms hop sub-block energy accumulation (75% overlap for 400 ms blocks)
  const coeffs = computeBs1770KWeightingCoeffs(sampleRate);
  const filters: KWeightingChannelFilter[] = [];
  const weights: number[] = [];
  for (let ch = 0; ch < numCh; ch++) {
    filters.push(new KWeightingChannelFilter(coeffs));
    weights.push(getBs1770ChannelWeight(ch, numCh));
  }

  const hopSamples = Math.max(1, Math.round(sampleRate * 0.1)); // 100 ms hop
  const hopCount = Math.floor(totalSamples / hopSamples);
  const hopWeightedSumSq = new Float64Array(Math.max(1, hopCount));

  if (hopCount === 0) {
    // Signal shorter than 100 ms: evaluate single full-buffer fallback block
    let totalWeightedSq = 0;
    for (let i = 0; i < totalSamples; i++) {
      for (let ch = 0; ch < numCh; ch++) {
        const w = weights[ch];
        if (w <= 0) continue;
        const y = filters[ch].processSample(channels[ch][i] ?? 0);
        totalWeightedSq += w * y * y;
      }
    }
    const meanSq = totalWeightedSq / totalSamples;
    const lufs = energyToLufs(meanSq);
    const valid = lufs !== null && lufs > ABSOLUTE_GATE_LUFS;
    return {
      sampleRate,
      channels: numCh,
      durationSec: totalSamples / sampleRate,
      integratedLufs: valid ? lufs : null,
      maxMomentaryLufs: lufs,
      maxShortTermLufs: lufs,
      lraLu: 0,
      samplePeakDbfs: linearPeakToDbfs(maxSamplePeak),
      truePeakDbtp: linearPeakToDbfs(maxTruePeak),
      absoluteGatedBlocks: valid ? 1 : 0,
      relativeGatedBlocks: valid ? 1 : 0,
      relativeThresholdLufs: valid && lufs !== null ? lufs - RELATIVE_GATE_OFFSET_LU : null,
    };
  }

  for (let h = 0; h < hopCount; h++) {
    const start = h * hopSamples;
    const end = start + hopSamples;
    let sumSq = 0;
    for (let i = start; i < end; i++) {
      for (let ch = 0; ch < numCh; ch++) {
        const w = weights[ch];
        if (w <= 0) continue;
        const y = filters[ch].processSample(channels[ch][i] ?? 0);
        sumSq += w * y * y;
      }
    }
    hopWeightedSumSq[h] = sumSq;
  }

  // 3. Build 400 ms gating blocks (4 consecutive 100 ms hops)
  const blockHops = 4;
  const blockSamples = blockHops * hopSamples;
  const blockEnergies: number[] = [];
  const blockLoudnesses: number[] = [];

  if (hopCount >= blockHops) {
    for (let h = 0; h <= hopCount - blockHops; h++) {
      const eSum =
        hopWeightedSumSq[h] +
        hopWeightedSumSq[h + 1] +
        hopWeightedSumSq[h + 2] +
        hopWeightedSumSq[h + 3];
      const meanSq = eSum / blockSamples;
      blockEnergies.push(meanSq);
      const l = energyToLufs(meanSq);
      blockLoudnesses.push(l ?? -Infinity);
    }
  } else {
    // Between 100 ms and 400 ms: single block over available hops
    let eSum = 0;
    for (let h = 0; h < hopCount; h++) eSum += hopWeightedSumSq[h];
    const meanSq = eSum / (hopCount * hopSamples);
    blockEnergies.push(meanSq);
    blockLoudnesses.push(energyToLufs(meanSq) ?? -Infinity);
  }

  // Momentary Max & Absolute Gate (-70.0 LKFS)
  let maxMomentaryLufs: number | null = null;
  let absSumEnergy = 0;
  let absCount = 0;

  for (let j = 0; j < blockEnergies.length; j++) {
    const l = blockLoudnesses[j];
    if (Number.isFinite(l)) {
      if (maxMomentaryLufs === null || l > maxMomentaryLufs) {
        maxMomentaryLufs = l;
      }
    }
    if (l > ABSOLUTE_GATE_LUFS) {
      absSumEnergy += blockEnergies[j];
      absCount += 1;
    }
  }

  let integratedLufs: number | null = null;
  let relativeGatedBlocks = 0;
  let relativeThresholdLufs: number | null = null;

  if (absCount > 0) {
    const absMeanEnergy = absSumEnergy / absCount;
    const ungatedLufs = energyToLufs(absMeanEnergy);
    if (ungatedLufs !== null) {
      relativeThresholdLufs = ungatedLufs - RELATIVE_GATE_OFFSET_LU;
      let relSumEnergy = 0;
      for (let j = 0; j < blockEnergies.length; j++) {
        const l = blockLoudnesses[j];
        if (l > ABSOLUTE_GATE_LUFS && l > relativeThresholdLufs) {
          relSumEnergy += blockEnergies[j];
          relativeGatedBlocks += 1;
        }
      }
      if (relativeGatedBlocks > 0) {
        integratedLufs = energyToLufs(relSumEnergy / relativeGatedBlocks);
      }
    }
  }

  // 4. Short-Term 3.0 s blocks (30 consecutive 100 ms hops) & EBU Tech 3342 LRA
  const stHops = 30;
  const stSamples = stHops * hopSamples;
  const stEnergies: number[] = [];
  const stLoudnesses: number[] = [];
  let maxShortTermLufs: number | null = null;

  if (hopCount >= stHops) {
    let running = 0;
    for (let h = 0; h < stHops; h++) running += hopWeightedSumSq[h];
    for (let h = 0; h <= hopCount - stHops; h++) {
      if (h > 0) {
        running += hopWeightedSumSq[h + stHops - 1] - hopWeightedSumSq[h - 1];
      }
      const meanSq = Math.max(0, running) / stSamples;
      const l = energyToLufs(meanSq);
      stEnergies.push(meanSq);
      stLoudnesses.push(l ?? -Infinity);
      if (l !== null && (maxShortTermLufs === null || l > maxShortTermLufs)) {
        maxShortTermLufs = l;
      }
    }
  } else {
    // Shorter than 3 s: short-term max falls back to available duration
    let eSum = 0;
    for (let h = 0; h < hopCount; h++) eSum += hopWeightedSumSq[h];
    const l = energyToLufs(eSum / (hopCount * hopSamples));
    maxShortTermLufs = l;
    if (l !== null) {
      stEnergies.push(eSum / (hopCount * hopSamples));
      stLoudnesses.push(l);
    }
  }

  let lraLu = 0;
  let stAbsSum = 0;
  let stAbsCount = 0;
  for (let i = 0; i < stEnergies.length; i++) {
    if (stLoudnesses[i] > ABSOLUTE_GATE_LUFS) {
      stAbsSum += stEnergies[i];
      stAbsCount += 1;
    }
  }
  if (stAbsCount >= 2) {
    const stMeanLufs = energyToLufs(stAbsSum / stAbsCount);
    if (stMeanLufs !== null) {
      const lraRelThresh = stMeanLufs - LRA_RELATIVE_GATE_OFFSET_LU;
      const gatedStLufs: number[] = [];
      for (let i = 0; i < stLoudnesses.length; i++) {
        const l = stLoudnesses[i];
        if (l > ABSOLUTE_GATE_LUFS && l > lraRelThresh) {
          gatedStLufs.push(l);
        }
      }
      if (gatedStLufs.length >= 2) {
        gatedStLufs.sort((a, b) => a - b);
        const p10 = computePercentile(gatedStLufs, 0.1);
        const p95 = computePercentile(gatedStLufs, 0.95);
        lraLu = Math.max(0, p95 - p10);
      }
    }
  }

  return {
    sampleRate,
    channels: numCh,
    durationSec: totalSamples / sampleRate,
    integratedLufs,
    maxMomentaryLufs,
    maxShortTermLufs,
    lraLu,
    samplePeakDbfs: linearPeakToDbfs(maxSamplePeak),
    truePeakDbtp: linearPeakToDbfs(maxTruePeak),
    absoluteGatedBlocks: absCount,
    relativeGatedBlocks,
    relativeThresholdLufs,
  };
}

// ============================================================================
// REAL-TIME STREAMING BS.1770-4 LOUDNESS METER (ZERO FAKE MOTION)
// ============================================================================

/**
 * Real-time streaming ITU-R BS.1770-4 meter fed exclusively with genuine PCM samples
 * pulled from the Master bus `AnalyserNode`s.
 *
 * - Momentary (400 ms) & Short-Term (3.0 s) drop honestly to `null` (`-∞`) on silence.
 * - Integrated (gated -70 LKFS / -10 LU) accumulates across playback until `reset()`.
 */
export class RealtimeBs1770Meter {
  private sampleRate: number;
  private channels: number;
  private filters: KWeightingChannelFilter[] = [];
  private weights: number[] = [];

  private hopSamples: number;
  private currentHopCount = 0;
  private currentHopWeightedSq = 0;

  // Ring buffer of last 30 × 100 ms hops (3.0 seconds)
  private readonly hopRing = new Float64Array(30);
  private hopRingWrite = 0;
  private hopRingFilled = 0;

  // Cumulative 400 ms gating blocks (bounded to last 18000 blocks = 30 min)
  private readonly gatedBlockEnergies: number[] = [];
  private readonly gatedBlockLoudnesses: number[] = [];
  private readonly maxStoredBlocks = 18000;

  // Running True Peak & Sample Peak hold
  private maxSamplePeakLin = 0;
  private maxTruePeakLin = 0;

  // Cached latest readouts
  private lastMomentaryLufs: number | null = null;
  private lastShortTermLufs: number | null = null;
  private lastIntegratedLufs: number | null = null;
  private lastActive = false;

  constructor(sampleRate = 48000, channels = 2) {
    this.sampleRate = Math.max(8000, sampleRate);
    this.channels = Math.max(1, Math.min(2, channels));
    this.hopSamples = Math.max(1, Math.round(this.sampleRate * 0.1));
    this.initFilters();
  }

  private initFilters(): void {
    const coeffs = computeBs1770KWeightingCoeffs(this.sampleRate);
    this.filters = [];
    this.weights = [];
    for (let ch = 0; ch < this.channels; ch++) {
      this.filters.push(new KWeightingChannelFilter(coeffs));
      this.weights.push(getBs1770ChannelWeight(ch, this.channels));
    }
  }

  configure(sampleRate: number, channels = 2): void {
    const safeSr = Math.max(8000, Math.round(sampleRate));
    const safeCh = Math.max(1, Math.min(2, channels));
    if (safeSr === this.sampleRate && safeCh === this.channels) return;
    this.sampleRate = safeSr;
    this.channels = safeCh;
    this.hopSamples = Math.max(1, Math.round(this.sampleRate * 0.1));
    this.initFilters();
    this.reset();
  }

  reset(): void {
    for (const f of this.filters) f.reset();
    this.currentHopCount = 0;
    this.currentHopWeightedSq = 0;
    this.hopRing.fill(0);
    this.hopRingWrite = 0;
    this.hopRingFilled = 0;
    this.gatedBlockEnergies.length = 0;
    this.gatedBlockLoudnesses.length = 0;
    this.maxSamplePeakLin = 0;
    this.maxTruePeakLin = 0;
    this.lastMomentaryLufs = null;
    this.lastShortTermLufs = null;
    this.lastIntegratedLufs = null;
    this.lastActive = false;
  }

  /**
   * Called when playback stops: drops Momentary & Short-Term honestly to `-∞` (`null`),
   * while preserving running Integrated & Peak Hold until explicit `reset()`.
   */
  markIdle(): void {
    this.lastMomentaryLufs = null;
    this.lastShortTermLufs = null;
    this.lastActive = false;
    this.currentHopCount = 0;
    this.currentHopWeightedSq = 0;
    this.hopRing.fill(0);
    this.hopRingWrite = 0;
    this.hopRingFilled = 0;
  }

  /**
   * Pushes newly arrived real PCM samples (startIndex..endIndex) into the stateful
   * K-weighting filters and updates Momentary, Short-Term, Integrated, and True Peak.
   */
  pushSamples(
    left: Float32Array,
    right?: Float32Array,
    startIndex = 0,
    count?: number,
  ): void {
    const avail = Math.max(0, left.length - startIndex);
    const n = count !== undefined ? Math.min(avail, Math.max(0, count)) : avail;
    if (n <= 0) return;

    const end = startIndex + n;
    const isStereo = this.channels >= 2 && right && right.length >= end;

    // 1. Update peak & 4x true peak on incoming slice
    const sliceL = startIndex === 0 && end === left.length ? left : left.subarray(startIndex, end);
    const pL = measureChannelPeaksLinear(sliceL);
    if (pL.samplePeak > this.maxSamplePeakLin) this.maxSamplePeakLin = pL.samplePeak;
    if (pL.truePeak > this.maxTruePeakLin) this.maxTruePeakLin = pL.truePeak;
    if (isStereo && right) {
      const sliceR =
        startIndex === 0 && end === right.length ? right : right.subarray(startIndex, end);
      const pR = measureChannelPeaksLinear(sliceR);
      if (pR.samplePeak > this.maxSamplePeakLin) this.maxSamplePeakLin = pR.samplePeak;
      if (pR.truePeak > this.maxTruePeakLin) this.maxTruePeakLin = pR.truePeak;
    }

    // 2. Run persistent K-weighting filters and complete 100 ms hops
    const f0 = this.filters[0];
    const f1 = this.filters[1];
    const w0 = this.weights[0] ?? 1.0;
    const w1 = this.weights[1] ?? 1.0;

    let hopCommitted = false;

    for (let i = startIndex; i < end; i++) {
      const yL = f0.processSample(left[i]);
      let sq = w0 * yL * yL;
      if (isStereo && f1 && right) {
        const yR = f1.processSample(right[i]);
        sq += w1 * yR * yR;
      }
      this.currentHopWeightedSq += sq;
      this.currentHopCount += 1;

      if (this.currentHopCount >= this.hopSamples) {
        const hopMeanSq = this.currentHopWeightedSq / this.currentHopCount;
        this.commitHop(hopMeanSq);
        this.currentHopWeightedSq = 0;
        this.currentHopCount = 0;
        hopCommitted = true;
      }
    }

    if (hopCommitted) {
      this.recomputeWindowLoudness();
    } else if (this.hopRingFilled === 0 && this.currentHopCount >= 128) {
      // Initial sub-100ms responsiveness while still strictly driven by real filtered PCM
      const liveMeanSq = this.currentHopWeightedSq / this.currentHopCount;
      const m = energyToLufs(liveMeanSq);
      this.lastMomentaryLufs = m !== null && m > ABSOLUTE_GATE_LUFS ? m : null;
      this.lastActive = this.lastMomentaryLufs !== null;
    }
  }

  private commitHop(hopMeanSq: number): void {
    this.hopRing[this.hopRingWrite] = hopMeanSq;
    this.hopRingWrite = (this.hopRingWrite + 1) % 30;
    if (this.hopRingFilled < 30) this.hopRingFilled += 1;

    // Once at least 4 hops (400 ms) exist, push a BS.1770 400 ms gating block
    if (this.hopRingFilled >= 4) {
      let sum4 = 0;
      for (let k = 1; k <= 4; k++) {
        const idx = (this.hopRingWrite - k + 30) % 30;
        sum4 += this.hopRing[idx];
      }
      const blockEnergy = sum4 / 4;
      const blockLufs = energyToLufs(blockEnergy);
      if (blockLufs !== null && blockLufs > ABSOLUTE_GATE_LUFS) {
        if (this.gatedBlockEnergies.length >= this.maxStoredBlocks) {
          this.gatedBlockEnergies.shift();
          this.gatedBlockLoudnesses.shift();
        }
        this.gatedBlockEnergies.push(blockEnergy);
        this.gatedBlockLoudnesses.push(blockLufs);
      }
    }
  }

  private recomputeWindowLoudness(): void {
    // Momentary (last 4 hops = 400 ms)
    const mCount = Math.min(4, this.hopRingFilled);
    if (mCount > 0) {
      let sumM = 0;
      for (let k = 1; k <= mCount; k++) {
        const idx = (this.hopRingWrite - k + 30) % 30;
        sumM += this.hopRing[idx];
      }
      const m = energyToLufs(sumM / mCount);
      this.lastMomentaryLufs = m !== null && m > ABSOLUTE_GATE_LUFS ? m : null;
    } else {
      this.lastMomentaryLufs = null;
    }

    // Short-Term (last 30 hops = 3.0 s)
    const sCount = Math.min(30, this.hopRingFilled);
    if (sCount >= 4) {
      let sumS = 0;
      for (let k = 1; k <= sCount; k++) {
        const idx = (this.hopRingWrite - k + 30) % 30;
        sumS += this.hopRing[idx];
      }
      const s = energyToLufs(sumS / sCount);
      this.lastShortTermLufs = s !== null && s > ABSOLUTE_GATE_LUFS ? s : null;
    } else {
      this.lastShortTermLufs = this.lastMomentaryLufs;
    }

    // Running Gated Integrated Loudness (-70 LKFS abs + -10 LU rel)
    const nBlocks = this.gatedBlockEnergies.length;
    if (nBlocks > 0) {
      let absSum = 0;
      for (let i = 0; i < nBlocks; i++) absSum += this.gatedBlockEnergies[i];
      const absMeanLufs = energyToLufs(absSum / nBlocks);
      if (absMeanLufs !== null) {
        const relThresh = absMeanLufs - RELATIVE_GATE_OFFSET_LU;
        let relSum = 0;
        let relCount = 0;
        for (let i = 0; i < nBlocks; i++) {
          if (this.gatedBlockLoudnesses[i] > relThresh) {
            relSum += this.gatedBlockEnergies[i];
            relCount += 1;
          }
        }
        this.lastIntegratedLufs =
          relCount > 0 ? energyToLufs(relSum / relCount) : null;
      }
    }

    this.lastActive =
      this.lastMomentaryLufs !== null || this.lastShortTermLufs !== null;
  }

  getSnapshot(): RealtimeBs1770Snapshot {
    return {
      momentaryLufs: this.lastMomentaryLufs,
      shortTermLufs: this.lastShortTermLufs,
      integratedLufs: this.lastIntegratedLufs,
      samplePeakDbfs: linearPeakToDbfs(this.maxSamplePeakLin),
      truePeakDbtp: linearPeakToDbfs(this.maxTruePeakLin),
      gatedBlockCount: this.gatedBlockEnergies.length,
      active: this.lastActive,
    };
  }
}

// ============================================================================
// DETERMINISTIC ITU-R BS.1770-4 / EBU TECH 3341 COMPLIANCE SELF-TEST
// ============================================================================

function generateSineWaveChannels(
  freqHz: number,
  amplitude: number,
  sampleRate: number,
  durationSec: number,
  channels: number,
  initialPhaseRad = 0,
): Float32Array[] {
  const len = Math.max(1, Math.round(sampleRate * durationSec));
  const out: Float32Array[] = [];
  const omega = (2 * Math.PI * freqHz) / sampleRate;
  const mono = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    mono[i] = amplitude * Math.sin(initialPhaseRad + omega * i);
  }
  for (let ch = 0; ch < channels; ch++) {
    out.push(ch === 0 ? mono : new Float32Array(mono));
  }
  return out;
}

/**
 * Verifies mathematical compliance of the BS.1770-4 loudness & 4x True Peak engine
 * against deterministic ITU-R BS.1770-4 / EBU Tech 3341 calibration references:
 *
 * Reference equation:
 *   LKFS = -0.691 + 10 * log10( sum_i G_i * z_i )
 *   - 1000 Hz stereo sine (-20.0 dBFS peak, A = 0.1, G_L = G_R = 1.0):
 *     z_L = z_R = (A^2 / 2) * 10^(+0.691/10) => LKFS = 10*log10(2 * 0.005) = -20.00 LUFS
 *   - 1000 Hz mono sine (-20.0 dBFS peak, A = 0.1, G_0 = 1.0):
 *     LKFS = 10*log10(0.005) = -23.0103 LUFS
 *   - Inter-sample True Peak test: fs/4 sine shifted by pi/4 (sample peak = -3.01 dBFS,
 *     exact continuous True Peak = 0.00 dBTP).
 */
export function verifyBs1770Compliance(): Bs1770ComplianceReport {
  const ampNeg20Dbfs = Math.pow(10, -20 / 20); // 0.100000

  // Test 1: 1000 Hz Stereo -20 dBFS @ 48 kHz -> Expected -20.00 LUFS
  const stereo48 = generateSineWaveChannels(1000, ampNeg20Dbfs, 48000, 3.2, 2);
  const rep48Stereo = measureLoudnessBs1770(stereo48, 48000);
  const m48Stereo = rep48Stereo.integratedLufs ?? -Infinity;
  const d48Stereo = m48Stereo - -20.0;

  // Test 2: 1000 Hz Stereo -20 dBFS @ 44.1 kHz -> Expected -20.00 LUFS (bilinear synthesis)
  const stereo441 = generateSineWaveChannels(1000, ampNeg20Dbfs, 44100, 3.2, 2);
  const rep441Stereo = measureLoudnessBs1770(stereo441, 44100);
  const m441Stereo = rep441Stereo.integratedLufs ?? -Infinity;
  const d441Stereo = m441Stereo - -20.0;

  // Test 3: 1000 Hz Mono -20 dBFS @ 48 kHz -> Expected -23.0103 LUFS
  const mono48 = generateSineWaveChannels(1000, ampNeg20Dbfs, 48000, 3.2, 1);
  const rep48Mono = measureLoudnessBs1770(mono48, 48000);
  const expectedMono = 10 * Math.log10((ampNeg20Dbfs * ampNeg20Dbfs) / 2); // -23.0103
  const m48Mono = rep48Mono.integratedLufs ?? -Infinity;
  const d48Mono = m48Mono - expectedMono;

  // Test 4: 1000 Hz Stereo -20 dBFS @ 24 kHz -> Expected -20.00 LUFS (studio base rate)
  const stereo24 = generateSineWaveChannels(1000, ampNeg20Dbfs, 24000, 3.2, 2);
  const rep24Stereo = measureLoudnessBs1770(stereo24, 24000);
  const m24Stereo = rep24Stereo.integratedLufs ?? -Infinity;
  const d24Stereo = m24Stereo - -20.0;

  // Test 5: 4x Inter-sample True Peak @ 48 kHz (12 kHz = fs/4, phase pi/4: sample peak -3.01 dBFS, True Peak 0.00 dBTP)
  const tpWave = generateSineWaveChannels(12000, 1.0, 48000, 0.05, 1, Math.PI / 4);
  const repTp = measureLoudnessBs1770(tpWave, 48000);
  const mTp = repTp.truePeakDbtp;
  const dTp = mTp - 0.0;

  const cases: Bs1770ComplianceCase[] = [
    {
      id: 'sine_1khz_stereo_48k',
      label: 'Seno 1000 Hz Estéreo (-20 dBFS · 48 kHz)',
      sampleRate: 48000,
      channels: 2,
      expectedValue: -20.0,
      measuredValue: m48Stereo,
      delta: d48Stereo,
      tolerance: 0.15,
      unit: 'LUFS',
      passed: Math.abs(d48Stereo) <= 0.15,
    },
    {
      id: 'sine_1khz_stereo_44k1',
      label: 'Seno 1000 Hz Estéreo (-20 dBFS · 44,1 kHz)',
      sampleRate: 44100,
      channels: 2,
      expectedValue: -20.0,
      measuredValue: m441Stereo,
      delta: d441Stereo,
      tolerance: 0.15,
      unit: 'LUFS',
      passed: Math.abs(d441Stereo) <= 0.15,
    },
    {
      id: 'sine_1khz_mono_48k',
      label: 'Seno 1000 Hz Mono (-20 dBFS · 48 kHz)',
      sampleRate: 48000,
      channels: 1,
      expectedValue: Number(expectedMono.toFixed(2)),
      measuredValue: m48Mono,
      delta: d48Mono,
      tolerance: 0.15,
      unit: 'LUFS',
      passed: Math.abs(d48Mono) <= 0.15,
    },
    {
      id: 'sine_1khz_stereo_24k',
      label: 'Seno 1000 Hz Estéreo (-20 dBFS · 24 kHz)',
      sampleRate: 24000,
      channels: 2,
      expectedValue: -20.0,
      measuredValue: m24Stereo,
      delta: d24Stereo,
      tolerance: 0.15,
      unit: 'LUFS',
      passed: Math.abs(d24Stereo) <= 0.15,
    },
    {
      id: 'true_peak_4x_intersample',
      label: 'True Peak 4x inter-muestra (12 kHz · fs/4 · +45°)',
      sampleRate: 48000,
      channels: 1,
      expectedValue: 0.0,
      measuredValue: mTp,
      delta: dTp,
      tolerance: 0.2,
      unit: 'dBTP',
      passed: Math.abs(dTp) <= 0.2,
    },
  ];

  const lufsErrors = cases
    .filter((c) => c.unit === 'LUFS')
    .map((c) => Math.abs(c.delta));
  const maxAbsErrorLu = lufsErrors.length > 0 ? Math.max(...lufsErrors) : 0;

  return {
    passed: cases.every((c) => c.passed),
    referenceEquation:
      'LKFS = -0,691 + 10·log10(Σ G_i · z_i) · Puerta abs. -70 LKFS · Puerta rel. -10 LU · Sobremuestreo 4x True Peak',
    cases,
    maxAbsErrorLu,
    verifiedAt: Date.now(),
  };
}
