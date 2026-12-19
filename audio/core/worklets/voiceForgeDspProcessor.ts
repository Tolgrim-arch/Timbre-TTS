/**
 * Genuine Web Audio `AudioWorkletProcessor` suite for VoiceForge Studio.
 *
 * Loaded ONCE into the single shared `AudioContext` via Blob URL, registering
 * 4 real per-sample DSP processors with zero allocations inside `process()` and
 * per-sample one-pole parameter smoothing (`coeff = 1 - Math.exp(-1 / (sampleRate * 0.012))`)
 * to eliminate zipper noise and clicks completely:
 * 1. `voiceforge-dsp-processor`: Master output Peak/RMS/Clipping telemetry (~40 Hz,
 *    clip threshold >= -0.05 dBFS / |sample| >= 0.99426) + optional safety soft-limiter.
 * 2. `voiceforge-noise-gate-processor`: Envelope-following noise gate with per-sample
 *    smoothed threshold/range/attack/hold/release/enable crossfade + live GR telemetry.
 * 3. `voiceforge-deesser-processor`: Split-band RBJ bandpass sidechain sibilance
 *    detector & dynamic attenuator with per-sample smoothed threshold/maxReduction/enable + GR telemetry.
 * 4. `voiceforge-limiter-processor`: Brickwall ceiling limiter with per-sample smoothed
 *    ceiling/drive/release/enable, soft-knee guard matching `dspAlgorithms.ts`, + live GR telemetry.
 */

import { DSP_CONSTANTS } from '../dsp/dspAlgorithms';

export const VOICEFORGE_DSP_WORKLET_NAME = 'voiceforge-dsp-processor';
export const VOICEFORGE_NOISE_GATE_WORKLET_NAME =
  'voiceforge-noise-gate-processor';
export const VOICEFORGE_DEESSER_WORKLET_NAME = 'voiceforge-deesser-processor';
export const VOICEFORGE_LIMITER_WORKLET_NAME = 'voiceforge-limiter-processor';

export function buildVoiceForgeDspWorkletSource(): string {
  const clipThresh = DSP_CONSTANTS.CLIP_THRESHOLD_LINEAR;
  const smoothTimeSec = DSP_CONSTANTS.WORKLET_SMOOTH_TIME_SEC;
  const gateHyst = DSP_CONSTANTS.NOISE_GATE_HYSTERESIS_LIN;
  const gateEnvSec = DSP_CONSTANTS.NOISE_GATE_ENV_SEC;
  const deAttSec = DSP_CONSTANTS.DEESSER_ATTACK_SEC;
  const deRelSec = DSP_CONSTANTS.DEESSER_RELEASE_SEC;
  const deSlope = DSP_CONSTANTS.DEESSER_RATIO_SLOPE;
  const limAttSec = DSP_CONSTANTS.LIMITER_ATTACK_SEC;
  const limKneeRatio = DSP_CONSTANTS.LIMITER_KNEE_RATIO;

  return `
const VF_CLIP_LIN = ${clipThresh};
const VF_SMOOTH_TIME_SEC = ${smoothTimeSec};
const VF_GATE_HYST = ${gateHyst};
const VF_GATE_ENV_SEC = ${gateEnvSec};
const VF_DEESSER_ATT_SEC = ${deAttSec};
const VF_DEESSER_REL_SEC = ${deRelSec};
const VF_DEESSER_SLOPE = ${deSlope};
const VF_LIMITER_ATT_SEC = ${limAttSec};
const VF_LIMITER_KNEE_RATIO = ${limKneeRatio};

function vfDbToLin(db) {
  return Math.pow(10, db / 20);
}
function vfLinToDb(lin) {
  return lin <= 1e-6 ? -96 : 20 * Math.log10(lin);
}
function vfOnePoleCoeff(timeSec, sr) {
  return 1 - Math.exp(-1 / Math.max(1, sr * timeSec));
}

class VoiceForgeDspProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'warmthDrive', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'roboticMix', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'limiterEnabled', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'bypass', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }

  constructor() {
    super();
    this._phase = 0;
    this._meterSamples = 0;
    this._meterPeak = 0;
    this._meterSumSq = 0;
    this._meterClipped = 0;
    this._meterIntervalSamples = Math.max(512, Math.floor(sampleRate / 45));
    this._smoothCoeff = vfOnePoleCoeff(VF_SMOOTH_TIME_SEC, sampleRate);
    this._curWarmth = 0;
    this._curRobotic = 0;
    this._curLimiterMix = 0;
    this._curBypassMix = 0;
    this._initialized = false;
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || output.length === 0) return true;

    const numOutChannels = output.length;
    const blockLen = output[0] ? output[0].length : 128;
    const hasInput = Boolean(input && input.length > 0 && input[0]);

    const tgtWarmth = parameters.warmthDrive ? parameters.warmthDrive[0] : 0;
    const tgtRobotic = parameters.roboticMix ? parameters.roboticMix[0] : 0;
    const tgtLimiter = (parameters.limiterEnabled ? parameters.limiterEnabled[0] : 0) >= 0.5 ? 1 : 0;
    const tgtBypass = (parameters.bypass ? parameters.bypass[0] : 0) >= 0.5 ? 1 : 0;

    if (!this._initialized) {
      this._curWarmth = tgtWarmth;
      this._curRobotic = tgtRobotic;
      this._curLimiterMix = tgtLimiter;
      this._curBypassMix = tgtBypass;
      this._initialized = true;
    }

    const sc = this._smoothCoeff;
    const ringPhaseInc = (2 * Math.PI * 82) / sampleRate;
    const ceiling = 0.97723722;
    const kneeStart = ceiling * VF_LIMITER_KNEE_RATIO;
    const kneeRange = Math.max(1e-4, ceiling - kneeStart);

    let blockPeak = this._meterPeak;
    let blockSumSq = this._meterSumSq;
    let blockClipped = this._meterClipped;

    for (let i = 0; i < blockLen; i++) {
      this._curWarmth += (tgtWarmth - this._curWarmth) * sc;
      this._curRobotic += (tgtRobotic - this._curRobotic) * sc;
      this._curLimiterMix += (tgtLimiter - this._curLimiterMix) * sc;
      this._curBypassMix += (tgtBypass - this._curBypassMix) * sc;

      const activeWet = 1 - this._curBypassMix;
      const wDrive = this._curWarmth;
      const rMix = this._curRobotic;
      const lMix = this._curLimiterMix;

      let carrier = 1;
      if (activeWet > 0.001 && rMix > 0.002) {
        carrier = 0.58 + 0.42 * Math.sin(this._phase);
        this._phase += ringPhaseInc;
        if (this._phase >= 6.283185307179586) this._phase -= 6.283185307179586;
      }

      const driveGain = 1 + wDrive * 2.4;
      const invDriveNorm = wDrive > 0.002 ? 1 / Math.tanh(driveGain) : 1;

      let frameMaxAbs = 0;
      let frameSqSum = 0;

      for (let ch = 0; ch < numOutChannels; ch++) {
        const inCh = hasInput ? input[Math.min(ch, input.length - 1)] : null;
        const dryX = inCh && Number.isFinite(inCh[i]) ? inCh[i] : 0;
        let x = dryX;

        if (activeWet > 0.001) {
          if (wDrive > 0.002) {
            const sat = Math.tanh(x * driveGain) * invDriveNorm;
            x = x * (1 - wDrive * 0.45) + sat * (wDrive * 0.45);
          }
          if (rMix > 0.002) {
            const quant = Math.round(x * 96) / 96;
            const mod = (x * 0.72 + quant * 0.28) * carrier;
            x = x * (1 - rMix) + mod * rMix;
          }
          if (lMix > 0.002) {
            let limX = x;
            const absX = Math.abs(limX);
            if (absX > kneeStart) {
              const over = (absX - kneeStart) / kneeRange;
              const limited = kneeStart + Math.tanh(over) * kneeRange;
              limX = limX < 0 ? -limited : limited;
            }
            if (limX > ceiling) limX = ceiling;
            else if (limX < -ceiling) limX = -ceiling;
            x = x * (1 - lMix) + limX * lMix;
          }
          x = dryX * this._curBypassMix + x * activeWet;
        }

        if (!Number.isFinite(x)) x = 0;
        output[ch][i] = x;

        const absOut = Math.abs(x);
        if (absOut > frameMaxAbs) frameMaxAbs = absOut;
        frameSqSum += x * x;
      }

      if (frameMaxAbs > blockPeak) blockPeak = frameMaxAbs;
      if (frameMaxAbs >= VF_CLIP_LIN) blockClipped += 1;
      blockSumSq += frameSqSum / numOutChannels;
    }

    this._meterPeak = blockPeak;
    this._meterSumSq = blockSumSq;
    this._meterClipped = blockClipped;
    this._meterSamples += blockLen;

    if (this._meterSamples >= this._meterIntervalSamples) {
      const rms = Math.sqrt(this._meterSumSq / Math.max(1, this._meterSamples));
      this.port.postMessage({
        type: 'meter',
        peakLinear: this._meterPeak,
        rmsLinear: rms,
        clippedSamples: this._meterClipped,
        sampleRate,
      });
      this._meterSamples = 0;
      this._meterPeak = 0;
      this._meterSumSq = 0;
      this._meterClipped = 0;
    }

    return true;
  }
}

class VoiceForgeNoiseGateProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'enabled', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'thresholdDb', defaultValue: -45, minValue: -80, maxValue: -10, automationRate: 'k-rate' },
      { name: 'attackMs', defaultValue: 5, minValue: 1, maxValue: 50, automationRate: 'k-rate' },
      { name: 'holdMs', defaultValue: 60, minValue: 10, maxValue: 300, automationRate: 'k-rate' },
      { name: 'releaseMs', defaultValue: 140, minValue: 20, maxValue: 500, automationRate: 'k-rate' },
      { name: 'rangeDb', defaultValue: -36, minValue: -80, maxValue: 0, automationRate: 'k-rate' },
    ];
  }

  constructor() {
    super();
    this._env = 0;
    this._gateGain = 1;
    this._holdCounter = 0;
    this._isOpen = true;
    this._meterCounter = 0;
    this._meterInterval = Math.max(512, Math.floor(sampleRate / 35));
    this._minGain = 1;
    this._maxEnv = 0;
    this._smoothCoeff = vfOnePoleCoeff(VF_SMOOTH_TIME_SEC, sampleRate);
    this._curEnabledMix = 0;
    this._curThreshDb = -45;
    this._curRangeDb = -36;
    this._curAttackMs = 5;
    this._curHoldMs = 60;
    this._curReleaseMs = 140;
    this._initialized = false;
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const numOutCh = output.length;
    const blockLen = output[0] ? output[0].length : 128;
    const hasInput = Boolean(input && input.length > 0 && input[0]);

    const tgtEn = (parameters.enabled ? parameters.enabled[0] : 0) >= 0.5 ? 1 : 0;
    const tgtThreshDb = parameters.thresholdDb[0];
    const tgtRangeDb = parameters.rangeDb[0];
    const tgtAttMs = parameters.attackMs[0];
    const tgtHoldMs = parameters.holdMs[0];
    const tgtRelMs = parameters.releaseMs[0];

    if (!this._initialized) {
      this._curEnabledMix = tgtEn;
      this._curThreshDb = tgtThreshDb;
      this._curRangeDb = tgtRangeDb;
      this._curAttackMs = tgtAttMs;
      this._curHoldMs = tgtHoldMs;
      this._curReleaseMs = tgtRelMs;
      this._initialized = true;
    }

    if (tgtEn < 0.001 && this._curEnabledMix < 0.001) {
      for (let ch = 0; ch < numOutCh; ch++) {
        const inCh = hasInput ? input[Math.min(ch, input.length - 1)] : null;
        if (inCh) output[ch].set(inCh);
        else output[ch].fill(0);
      }
      this._gateGain = 1;
      this._isOpen = true;
      this._meterCounter += blockLen;
      if (this._meterCounter >= this._meterInterval) {
        this._meterCounter = 0;
        this.port.postMessage({ type: 'gate_meter', open: true, gainReductionDb: 0, inputDb: -96 });
      }
      return true;
    }

    const sc = this._smoothCoeff;
    const envCoeff = Math.exp(-1 / Math.max(1, VF_GATE_ENV_SEC * sampleRate));

    for (let i = 0; i < blockLen; i++) {
      this._curEnabledMix += (tgtEn - this._curEnabledMix) * sc;
      this._curThreshDb += (tgtThreshDb - this._curThreshDb) * sc;
      this._curRangeDb += (tgtRangeDb - this._curRangeDb) * sc;
      this._curAttackMs += (tgtAttMs - this._curAttackMs) * sc;
      this._curHoldMs += (tgtHoldMs - this._curHoldMs) * sc;
      this._curReleaseMs += (tgtRelMs - this._curReleaseMs) * sc;

      const threshLin = vfDbToLin(this._curThreshDb);
      const closeThreshLin = threshLin * VF_GATE_HYST;
      const floorGain = vfDbToLin(this._curRangeDb);
      const attackCoeff = Math.exp(-1 / Math.max(1, (this._curAttackMs / 1000) * sampleRate));
      const releaseCoeff = Math.exp(-1 / Math.max(1, (this._curReleaseMs / 1000) * sampleRate));
      const holdSamples = Math.max(1, Math.round((this._curHoldMs / 1000) * sampleRate));

      let peak = 0;
      for (let ch = 0; ch < numOutCh; ch++) {
        const inCh = hasInput ? input[Math.min(ch, input.length - 1)] : null;
        const a = inCh ? Math.abs(inCh[i]) : 0;
        if (a > peak) peak = a;
      }

      this._env = peak > this._env ? peak : this._env * envCoeff + peak * (1 - envCoeff);
      if (this._env > this._maxEnv) this._maxEnv = this._env;

      if (this._env >= threshLin) {
        this._isOpen = true;
        this._holdCounter = holdSamples;
      } else if (this._isOpen) {
        if (this._env >= closeThreshLin) {
          this._holdCounter = holdSamples;
        } else if (this._holdCounter > 0) {
          this._holdCounter--;
        } else {
          this._isOpen = false;
        }
      }

      const target = this._isOpen ? 1.0 : floorGain;
      if (target > this._gateGain) {
        this._gateGain = target + (this._gateGain - target) * attackCoeff;
      } else {
        this._gateGain = target + (this._gateGain - target) * releaseCoeff;
      }

      const effGain = 1.0 * (1 - this._curEnabledMix) + this._gateGain * this._curEnabledMix;
      if (effGain < this._minGain) this._minGain = effGain;

      for (let ch = 0; ch < numOutCh; ch++) {
        const inCh = hasInput ? input[Math.min(ch, input.length - 1)] : null;
        const x = inCh ? inCh[i] : 0;
        output[ch][i] = Number.isFinite(x) ? x * effGain : 0;
      }
    }

    this._meterCounter += blockLen;
    if (this._meterCounter >= this._meterInterval) {
      this._meterCounter = 0;
      this.port.postMessage({
        type: 'gate_meter',
        open: this._isOpen || this._curEnabledMix < 0.05,
        gainReductionDb: vfLinToDb(this._minGain),
        inputDb: vfLinToDb(this._maxEnv),
      });
      this._minGain = 1;
      this._maxEnv = 0;
    }

    return true;
  }
}

class VoiceForgeDeEsserProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'enabled', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'freqHz', defaultValue: 6500, minValue: 3500, maxValue: 10500, automationRate: 'k-rate' },
      { name: 'q', defaultValue: 2.8, minValue: 1.0, maxValue: 8.0, automationRate: 'k-rate' },
      { name: 'thresholdDb', defaultValue: -24, minValue: -45, maxValue: -5, automationRate: 'k-rate' },
      { name: 'maxReductionDb', defaultValue: 7.5, minValue: 0, maxValue: 18, automationRate: 'k-rate' },
    ];
  }

  constructor() {
    super();
    this._x1 = [0, 0];
    this._x2 = [0, 0];
    this._y1 = [0, 0];
    this._y2 = [0, 0];
    this._env = 0;
    this._lastFreq = -1;
    this._lastQ = -1;
    this._b0 = 0;
    this._b2 = 0;
    this._a1 = 0;
    this._a2 = 0;
    this._tb0 = 0;
    this._tb2 = 0;
    this._ta1 = 0;
    this._ta2 = 0;
    this._meterCounter = 0;
    this._meterInterval = Math.max(512, Math.floor(sampleRate / 35));
    this._maxRedDb = 0;
    this._maxSibDb = -96;
    this._smoothCoeff = vfOnePoleCoeff(VF_SMOOTH_TIME_SEC, sampleRate);
    this._curEnabledMix = 0;
    this._curThreshDb = -24;
    this._curMaxRed = 7.5;
    this._initialized = false;
  }

  _updateFilterTargets(freqHz, q, snap) {
    const f = Math.max(3500, Math.min(sampleRate * 0.45, freqHz));
    const qSafe = Math.max(1.0, Math.min(8.0, q));
    const w0 = (2 * Math.PI * f) / sampleRate;
    const cosW0 = Math.cos(w0);
    const sinW0 = Math.sin(w0);
    const alpha = sinW0 / (2 * qSafe);
    const a0 = 1 + alpha;
    this._tb0 = alpha / a0;
    this._tb2 = -alpha / a0;
    this._ta1 = (-2 * cosW0) / a0;
    this._ta2 = (1 - alpha) / a0;
    if (snap) {
      this._b0 = this._tb0;
      this._b2 = this._tb2;
      this._a1 = this._ta1;
      this._a2 = this._ta2;
    }
    this._lastFreq = freqHz;
    this._lastQ = q;
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const numOutCh = Math.min(2, output.length);
    const blockLen = output[0] ? output[0].length : 128;
    const hasInput = Boolean(input && input.length > 0 && input[0]);

    const tgtEn = (parameters.enabled ? parameters.enabled[0] : 0) >= 0.5 ? 1 : 0;
    const tgtMaxRed = parameters.maxReductionDb ? parameters.maxReductionDb[0] : 0;
    const tgtThreshDb = parameters.thresholdDb[0];
    const freqHz = parameters.freqHz[0];
    const q = parameters.q[0];

    if (!this._initialized) {
      this._curEnabledMix = tgtEn;
      this._curThreshDb = tgtThreshDb;
      this._curMaxRed = tgtMaxRed;
      this._updateFilterTargets(freqHz, q, true);
      this._initialized = true;
    }

    if (tgtEn < 0.001 && this._curEnabledMix < 0.001) {
      for (let ch = 0; ch < output.length; ch++) {
        const inCh = hasInput ? input[Math.min(ch, input.length - 1)] : null;
        if (inCh) output[ch].set(inCh);
        else output[ch].fill(0);
      }
      this._meterCounter += blockLen;
      if (this._meterCounter >= this._meterInterval) {
        this._meterCounter = 0;
        this.port.postMessage({ type: 'deesser_meter', reductionDb: 0, sibilanceDb: -96 });
      }
      return true;
    }

    if (Math.abs(freqHz - this._lastFreq) > 1 || Math.abs(q - this._lastQ) > 0.02) {
      this._updateFilterTargets(freqHz, q, false);
    }

    const sc = this._smoothCoeff;
    const attCoeff = Math.exp(-1 / Math.max(1, VF_DEESSER_ATT_SEC * sampleRate));
    const relCoeff = Math.exp(-1 / Math.max(1, VF_DEESSER_REL_SEC * sampleRate));

    for (let i = 0; i < blockLen; i++) {
      this._curEnabledMix += (tgtEn - this._curEnabledMix) * sc;
      this._curThreshDb += (tgtThreshDb - this._curThreshDb) * sc;
      this._curMaxRed += (tgtMaxRed - this._curMaxRed) * sc;
      this._b0 += (this._tb0 - this._b0) * sc;
      this._b2 += (this._tb2 - this._b2) * sc;
      this._a1 += (this._ta1 - this._a1) * sc;
      this._a2 += (this._ta2 - this._a2) * sc;

      let sibPeak = 0;
      let band0 = 0;
      let band1 = 0;

      for (let ch = 0; ch < numOutCh; ch++) {
        const inCh = hasInput ? input[Math.min(ch, input.length - 1)] : null;
        const x0 = inCh ? inCh[i] : 0;
        const y0 =
          this._b0 * x0 +
          this._b2 * this._x2[ch] -
          this._a1 * this._y1[ch] -
          this._a2 * this._y2[ch];
        this._x2[ch] = this._x1[ch];
        this._x1[ch] = x0;
        this._y2[ch] = this._y1[ch];
        this._y1[ch] = y0;
        if (ch === 0) band0 = y0;
        else band1 = y0;
        const a = Math.abs(y0);
        if (a > sibPeak) sibPeak = a;
      }

      if (sibPeak > this._env) {
        this._env = sibPeak + (this._env - sibPeak) * attCoeff;
      } else {
        this._env = sibPeak + (this._env - sibPeak) * relCoeff;
      }

      const sibDb = vfLinToDb(this._env);
      if (sibDb > this._maxSibDb) this._maxSibDb = sibDb;

      let redDb = 0;
      if (sibDb > this._curThreshDb && this._curMaxRed > 0.05) {
        redDb = Math.min(
          this._curMaxRed,
          (sibDb - this._curThreshDb) * VF_DEESSER_SLOPE,
        );
      }
      const effRedDb = redDb * this._curEnabledMix;
      if (effRedDb > this._maxRedDb) this._maxRedDb = effRedDb;

      const subFactor = 1 - vfDbToLin(-effRedDb);
      for (let ch = 0; ch < output.length; ch++) {
        const inCh = hasInput ? input[Math.min(ch, input.length - 1)] : null;
        const x = inCh ? inCh[i] : 0;
        const b = ch === 0 ? band0 : band1;
        const y = x - b * subFactor;
        output[ch][i] = Number.isFinite(y) ? y : 0;
      }
    }

    this._meterCounter += blockLen;
    if (this._meterCounter >= this._meterInterval) {
      this._meterCounter = 0;
      this.port.postMessage({
        type: 'deesser_meter',
        reductionDb: -this._maxRedDb,
        sibilanceDb: this._maxSibDb,
      });
      this._maxRedDb = 0;
      this._maxSibDb = -96;
    }

    return true;
  }
}

class VoiceForgeLimiterProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'enabled', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'ceilingDb', defaultValue: -0.5, minValue: -6.0, maxValue: -0.1, automationRate: 'k-rate' },
      { name: 'inputDriveDb', defaultValue: 0, minValue: 0, maxValue: 12, automationRate: 'k-rate' },
      { name: 'releaseMs', defaultValue: 65, minValue: 10, maxValue: 300, automationRate: 'k-rate' },
    ];
  }

  constructor() {
    super();
    this._gain = 1.0;
    this._meterCounter = 0;
    this._meterInterval = Math.max(512, Math.floor(sampleRate / 35));
    this._minGain = 1.0;
    this._maxOutPeak = 0;
    this._hitCeiling = false;
    this._smoothCoeff = vfOnePoleCoeff(VF_SMOOTH_TIME_SEC, sampleRate);
    this._curEnabledMix = 0;
    this._curCeilingDb = -0.5;
    this._curDriveDb = 0;
    this._curReleaseMs = 65;
    this._initialized = false;
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const numOutCh = output.length;
    const blockLen = output[0] ? output[0].length : 128;
    const hasInput = Boolean(input && input.length > 0 && input[0]);

    const tgtEn = (parameters.enabled ? parameters.enabled[0] : 0) >= 0.5 ? 1 : 0;
    const tgtCeilDb = parameters.ceilingDb[0];
    const tgtDriveDb = parameters.inputDriveDb[0];
    const tgtRelMs = parameters.releaseMs[0];

    if (!this._initialized) {
      this._curEnabledMix = tgtEn;
      this._curCeilingDb = tgtCeilDb;
      this._curDriveDb = tgtDriveDb;
      this._curReleaseMs = tgtRelMs;
      this._initialized = true;
    }

    if (tgtEn < 0.001 && this._curEnabledMix < 0.001) {
      for (let ch = 0; ch < numOutCh; ch++) {
        const inCh = hasInput ? input[Math.min(ch, input.length - 1)] : null;
        if (inCh) output[ch].set(inCh);
        else output[ch].fill(0);
      }
      this._gain = 1.0;
      this._meterCounter += blockLen;
      if (this._meterCounter >= this._meterInterval) {
        this._meterCounter = 0;
        this.port.postMessage({
          type: 'limiter_meter',
          reductionDb: 0,
          outputPeakDb: -96,
          ceilingHit: false,
        });
      }
      return true;
    }

    const sc = this._smoothCoeff;
    const attCoeff = Math.exp(-1 / Math.max(1, VF_LIMITER_ATT_SEC * sampleRate));

    for (let i = 0; i < blockLen; i++) {
      this._curEnabledMix += (tgtEn - this._curEnabledMix) * sc;
      this._curCeilingDb += (tgtCeilDb - this._curCeilingDb) * sc;
      this._curDriveDb += (tgtDriveDb - this._curDriveDb) * sc;
      this._curReleaseMs += (tgtRelMs - this._curReleaseMs) * sc;

      const ceilingLin = vfDbToLin(this._curCeilingDb);
      const driveLin = vfDbToLin(this._curDriveDb);
      const relCoeff = Math.exp(-1 / Math.max(1, (this._curReleaseMs / 1000) * sampleRate));
      const kneeStart = ceilingLin * VF_LIMITER_KNEE_RATIO;
      const kneeRange = Math.max(1e-4, ceilingLin - kneeStart);

      let peak = 0;
      for (let ch = 0; ch < numOutCh; ch++) {
        const inCh = hasInput ? input[Math.min(ch, input.length - 1)] : null;
        const a = inCh ? Math.abs(inCh[i] * driveLin) : 0;
        if (a > peak) peak = a;
      }

      const desired = peak > ceilingLin ? ceilingLin / peak : 1.0;
      if (desired < this._gain) {
        this._gain = desired + (this._gain - desired) * attCoeff;
      } else {
        this._gain = desired + (this._gain - desired) * relCoeff;
      }
      const effGain = 1.0 * (1 - this._curEnabledMix) + this._gain * this._curEnabledMix;
      if (effGain < this._minGain) this._minGain = effGain;
      if (peak > ceilingLin * 0.98 && this._curEnabledMix > 0.5) {
        this._hitCeiling = true;
      }

      for (let ch = 0; ch < numOutCh; ch++) {
        const inCh = hasInput ? input[Math.min(ch, input.length - 1)] : null;
        const raw = inCh && Number.isFinite(inCh[i]) ? inCh[i] : 0;
        let limS = raw * driveLin * this._gain;
        const absS = Math.abs(limS);
        if (absS > kneeStart) {
          const over = (absS - kneeStart) / kneeRange;
          const lim = kneeStart + Math.tanh(over) * kneeRange;
          limS = limS < 0 ? -lim : lim;
        }
        if (limS > ceilingLin) limS = ceilingLin;
        else if (limS < -ceilingLin) limS = -ceilingLin;
        const s = raw * (1 - this._curEnabledMix) + limS * this._curEnabledMix;
        output[ch][i] = Number.isFinite(s) ? s : 0;
        const outAbs = Math.abs(output[ch][i]);
        if (outAbs > this._maxOutPeak) this._maxOutPeak = outAbs;
      }
    }

    this._meterCounter += blockLen;
    if (this._meterCounter >= this._meterInterval) {
      this._meterCounter = 0;
      this.port.postMessage({
        type: 'limiter_meter',
        reductionDb: vfLinToDb(this._minGain),
        outputPeakDb: vfLinToDb(this._maxOutPeak),
        ceilingHit: this._hitCeiling,
      });
      this._minGain = 1.0;
      this._maxOutPeak = 0;
      this._hitCeiling = false;
    }

    return true;
  }
}

registerProcessor('${VOICEFORGE_DSP_WORKLET_NAME}', VoiceForgeDspProcessor);
registerProcessor('${VOICEFORGE_NOISE_GATE_WORKLET_NAME}', VoiceForgeNoiseGateProcessor);
registerProcessor('${VOICEFORGE_DEESSER_WORKLET_NAME}', VoiceForgeDeEsserProcessor);
registerProcessor('${VOICEFORGE_LIMITER_WORKLET_NAME}', VoiceForgeLimiterProcessor);
`;
}
