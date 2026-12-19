/**
 * Real Web Audio Biquad Frequency Response Math for VoiceForge Studio.
 *
 * Uses genuine `BiquadFilterNode.getFrequencyResponse()` when a shared `BaseAudioContext`
 * is available, and falls back seamlessly to the exact RBJ digital biquad transfer
 * function |H(e^(jw))| (identical to Web Audio's specification) before AudioContext creation.
 */

import { clampNum } from '../types';
import { EffectChainConfig } from './effectTypes';
import { getModuleByType } from './effectRegistry';

export interface ActiveBiquadStageSpec {
  type: BiquadFilterType;
  frequency: number;
  Q: number;
  gain: number;
}

/**
 * Extracts every enabled tone/filter biquad stage from `EffectChainConfig`
 * (HPF/LPF 12 or 24 dB/oct, 4-band Parametric EQ, Vocal Presence, Warmth body shelf)
 * matching `EffectsChain.ts` parameter-for-parameter.
 */
export function extractActiveBiquadStages(
  chain: EffectChainConfig,
  sampleRate = 48000,
): ActiveBiquadStageSpec[] {
  const nyquist = Math.max(4000, sampleRate * 0.46);
  const stages: ActiveBiquadStageSpec[] = [];

  // 1. HPF / LPF Filters
  const flt = getModuleByType(chain, 'filters');
  if (flt && flt.enabled) {
    if (Boolean(flt.params.hpfEnabled)) {
      const freq = clampNum(Number(flt.params.hpfFreqHz) || 80, 20, Math.min(500, nyquist));
      const q = clampNum(Number(flt.params.hpfQ) || 0.71, 0.5, 4.0);
      const slope = Number(flt.params.hpfSlope) === 24 ? 24 : 12;
      stages.push({ type: 'highpass', frequency: freq, Q: q, gain: 0 });
      if (slope === 24) {
        stages.push({ type: 'highpass', frequency: freq, Q: q, gain: 0 });
      }
    }
    if (Boolean(flt.params.lpfEnabled)) {
      const freq = clampNum(Number(flt.params.lpfFreqHz) || 16000, 2000, Math.min(20000, nyquist));
      const q = clampNum(Number(flt.params.lpfQ) || 0.71, 0.5, 4.0);
      const slope = Number(flt.params.lpfSlope) === 24 ? 24 : 12;
      stages.push({ type: 'lowpass', frequency: freq, Q: q, gain: 0 });
      if (slope === 24) {
        stages.push({ type: 'lowpass', frequency: freq, Q: q, gain: 0 });
      }
    }
  }

  // 2. 4-Band Parametric EQ
  const eq = getModuleByType(chain, 'parametric_eq');
  if (eq && eq.enabled) {
    for (let b = 1; b <= 4; b++) {
      if (!Boolean(eq.params[`b${b}Enabled`])) continue;
      const rawType = String(eq.params[`b${b}Type`] ?? 'peaking');
      const type: BiquadFilterType =
        rawType === 'lowshelf' || rawType === 'highshelf' || rawType === 'peaking'
          ? rawType
          : 'peaking';
      const freq = clampNum(Number(eq.params[`b${b}FreqHz`]) || 1000, 20, nyquist);
      const gain = clampNum(Number(eq.params[`b${b}GainDb`]) || 0, -18, 18);
      const q = clampNum(Number(eq.params[`b${b}Q`]) || 1.0, 0.3, 12.0);
      stages.push({ type, frequency: freq, Q: q, gain });
    }
  }

  // 3. Vocal Presence (calibrated peaking + air high-shelf)
  const pres = getModuleByType(chain, 'vocal_presence');
  if (pres && pres.enabled) {
    const amountNorm = clampNum(Number(pres.params.amount) || 0, 0, 100) / 100;
    const focusFreq = clampNum(Number(pres.params.focusFreqHz) || 3200, 2200, Math.min(5500, nyquist));
    const airDb = clampNum(Number(pres.params.airDb) || 0, 0, 9);
    const focusGainDb = amountNorm * 6.5;
    if (Math.abs(focusGainDb) > 0.02) {
      stages.push({ type: 'peaking', frequency: focusFreq, Q: 1.15, gain: focusGainDb });
    }
    const totalAirDb = airDb * (0.4 + 0.6 * amountNorm);
    if (Math.abs(totalAirDb) > 0.02) {
      stages.push({
        type: 'highshelf',
        frequency: Math.min(nyquist, 8500),
        Q: 0.71,
        gain: totalAirDb,
      });
    }
  }

  // 4. Warmth (analog vocal body low-shelf)
  const warm = getModuleByType(chain, 'warmth');
  if (warm && warm.enabled) {
    const amountNorm = clampNum(Number(warm.params.amount) || 0, 0, 100) / 100;
    const bodyFreq = clampNum(Number(warm.params.bodyFreqHz) || 195, 110, Math.min(320, nyquist));
    const bodyGainDb = amountNorm * 7.5;
    if (Math.abs(bodyGainDb) > 0.02) {
      stages.push({ type: 'lowshelf', frequency: bodyFreq, Q: 0.75, gain: bodyGainDb });
    }
  }

  return stages;
}

/**
 * Exact RBJ Audio EQ Cookbook digital biquad magnitude evaluation (matches Web Audio API spec).
 */
function evalBiquadMagnitudeRbj(
  stage: ActiveBiquadStageSpec,
  freqHz: number,
  sampleRate: number,
): number {
  const f0 = Math.max(10, Math.min(sampleRate * 0.48, stage.frequency));
  const w0 = (2 * Math.PI * f0) / sampleRate;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const Q = Math.max(0.1, stage.Q);
  const A = Math.pow(10, stage.gain / 40);

  let b0 = 1;
  let b1 = 0;
  let b2 = 0;
  let a0 = 1;
  let a1 = 0;
  let a2 = 0;

  if (stage.type === 'highpass') {
    const alpha = sinW0 / (2 * Q);
    b0 = (1 + cosW0) / 2;
    b1 = -(1 + cosW0);
    b2 = (1 + cosW0) / 2;
    a0 = 1 + alpha;
    a1 = -2 * cosW0;
    a2 = 1 - alpha;
  } else if (stage.type === 'lowpass') {
    const alpha = sinW0 / (2 * Q);
    b0 = (1 - cosW0) / 2;
    b1 = 1 - cosW0;
    b2 = (1 - cosW0) / 2;
    a0 = 1 + alpha;
    a1 = -2 * cosW0;
    a2 = 1 - alpha;
  } else if (stage.type === 'peaking') {
    const alpha = sinW0 / (2 * Q);
    b0 = 1 + alpha * A;
    b1 = -2 * cosW0;
    b2 = 1 - alpha * A;
    a0 = 1 + alpha / A;
    a1 = -2 * cosW0;
    a2 = 1 - alpha / A;
  } else if (stage.type === 'lowshelf') {
    const S = 1;
    const alpha = (sinW0 / 2) * Math.sqrt((A + 1 / A) * (1 / S - 1) + 2);
    const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
    b0 = A * (A + 1 - (A - 1) * cosW0 + twoSqrtAAlpha);
    b1 = 2 * A * (A - 1 - (A + 1) * cosW0);
    b2 = A * (A + 1 - (A - 1) * cosW0 - twoSqrtAAlpha);
    a0 = A + 1 + (A - 1) * cosW0 + twoSqrtAAlpha;
    a1 = -2 * (A - 1 + (A + 1) * cosW0);
    a2 = A + 1 + (A - 1) * cosW0 - twoSqrtAAlpha;
  } else if (stage.type === 'highshelf') {
    const S = 1;
    const alpha = (sinW0 / 2) * Math.sqrt((A + 1 / A) * (1 / S - 1) + 2);
    const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
    b0 = A * (A + 1 + (A - 1) * cosW0 + twoSqrtAAlpha);
    b1 = -2 * A * (A - 1 + (A + 1) * cosW0);
    b2 = A * (A + 1 + (A - 1) * cosW0 - twoSqrtAAlpha);
    a0 = A + 1 - (A - 1) * cosW0 + twoSqrtAAlpha;
    a1 = 2 * (A - 1 - (A + 1) * cosW0);
    a2 = A + 1 - (A - 1) * cosW0 - twoSqrtAAlpha;
  }

  const w = (2 * Math.PI * freqHz) / sampleRate;
  const cos1 = Math.cos(w);
  const sin1 = Math.sin(w);
  const cos2 = Math.cos(2 * w);
  const sin2 = Math.sin(2 * w);

  const numRe = (b0 + b1 * cos1 + b2 * cos2) / a0;
  const numIm = -(b1 * sin1 + b2 * sin2) / a0;
  const denRe = (a0 + a1 * cos1 + a2 * cos2) / a0;
  const denIm = -(a1 * sin1 + a2 * sin2) / a0;

  const numMagSq = numRe * numRe + numIm * numIm;
  const denMagSq = Math.max(1e-12, denRe * denRe + denIm * denIm);
  return Math.sqrt(numMagSq / denMagSq);
}

/**
 * Computes the exact composite frequency response in dB for all active tone/filter
 * modules in `chain` at the requested logarithmic frequencies.
 * Uses genuine `BiquadFilterNode.getFrequencyResponse()` when `ctx` is provided.
 */
export function computeCompositeEqResponseDb(
  chain: EffectChainConfig,
  frequencies: Float32Array<ArrayBuffer>,
  ctx?: BaseAudioContext | null,
): Float32Array {
  const n = frequencies.length;
  const outDb = new Float32Array(n);
  const sampleRate = ctx && ctx.sampleRate > 0 ? ctx.sampleRate : 48000;
  const stages = extractActiveBiquadStages(chain, sampleRate);
  if (stages.length === 0) return outDb;

  const totalMag = new Float32Array(n);
  totalMag.fill(1.0);

  if (ctx) {
    const filter = ctx.createBiquadFilter();
    const magBuf = new Float32Array(new ArrayBuffer(n * 4));
    const phaseBuf = new Float32Array(new ArrayBuffer(n * 4));

    for (const st of stages) {
      filter.type = st.type;
      filter.frequency.value = st.frequency;
      filter.Q.value = st.Q;
      filter.gain.value = st.gain;
      filter.getFrequencyResponse(frequencies, magBuf, phaseBuf);
      for (let i = 0; i < n; i++) {
        const m = magBuf[i];
        totalMag[i] *= Number.isFinite(m) ? m : 1;
      }
    }
  } else {
    for (const st of stages) {
      for (let i = 0; i < n; i++) {
        totalMag[i] *= evalBiquadMagnitudeRbj(st, frequencies[i], sampleRate);
      }
    }
  }

  for (let i = 0; i < n; i++) {
    const m = Math.max(1e-5, totalMag[i]);
    outDb[i] = clampNum(20 * Math.log10(m), -36, 36);
  }
  return outDb;
}

/**
 * Computes the individual frequency response in dB for a single EQ band or filter stage.
 */
export function computeSingleBiquadResponseDb(
  stage: ActiveBiquadStageSpec,
  frequencies: Float32Array<ArrayBuffer>,
  ctx?: BaseAudioContext | null,
): Float32Array {
  const n = frequencies.length;
  const outDb = new Float32Array(n);
  const sampleRate = ctx && ctx.sampleRate > 0 ? ctx.sampleRate : 48000;

  if (ctx) {
    const filter = ctx.createBiquadFilter();
    const magBuf = new Float32Array(new ArrayBuffer(n * 4));
    const phaseBuf = new Float32Array(new ArrayBuffer(n * 4));
    filter.type = stage.type;
    filter.frequency.value = stage.frequency;
    filter.Q.value = stage.Q;
    filter.gain.value = stage.gain;
    filter.getFrequencyResponse(frequencies, magBuf, phaseBuf);
    for (let i = 0; i < n; i++) {
      const m = Math.max(1e-5, Number.isFinite(magBuf[i]) ? magBuf[i] : 1);
      outDb[i] = clampNum(20 * Math.log10(m), -36, 36);
    }
    return outDb;
  }

  for (let i = 0; i < n; i++) {
    const m = Math.max(1e-5, evalBiquadMagnitudeRbj(stage, frequencies[i], sampleRate));
    outDb[i] = clampNum(20 * Math.log10(m), -36, 36);
  }
  return outDb;
}
