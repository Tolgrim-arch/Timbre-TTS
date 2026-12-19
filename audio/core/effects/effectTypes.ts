/**
 * Modular, Reorderable, Extensible Effects Architecture for VoiceForge Studio.
 *
 * Every effect is an independent, non-destructive module executed in the exact
 * user-defined order during BOTH live monitoring (`AudioTransport`) and offline
 * rendering (`AudioRenderer`), while keeping the source `AudioAsset` PCM immutable.
 */

export type EffectModuleCategory =
  | 'dynamics'
  | 'tone'
  | 'color'
  | 'space'
  | 'time_pitch';

export type EffectModuleAvailability = 'implemented' | 'extension_only';

export type EffectModuleType =
  | 'gain'
  | 'filters'
  | 'noise_gate'
  | 'parametric_eq'
  | 'de_esser'
  | 'compressor'
  | 'vocal_presence'
  | 'warmth'
  | 'soft_saturation'
  | 'delay'
  | 'reverb'
  | 'limiter'
  | 'time_stretch'
  | 'pitch_shift'
  | 'formant_shift';

export type EffectParamValue = number | string | boolean;
export type EffectModuleParams = Record<string, EffectParamValue>;

export interface EffectModuleDefinition {
  type: EffectModuleType;
  name: string;
  shortName: string;
  category: EffectModuleCategory;
  availability: EffectModuleAvailability;
  algorithmSummary: string;
  defaultEnabled: boolean;
  defaultOrder: number;
  defaultParams: EffectModuleParams;
}

export interface EffectModuleInstance {
  id: string;
  type: EffectModuleType;
  name: string;
  category: EffectModuleCategory;
  enabled: boolean;
  order: number;
  availability: EffectModuleAvailability;
  algorithmSummary: string;
  params: EffectModuleParams;
}

export interface EffectChainConfig {
  version: 1;
  modules: EffectModuleInstance[];
}

export const EFFECT_CATEGORY_LABELS: Record<EffectModuleCategory, string> = {
  dynamics: 'Dinámica',
  tone: 'Tono y EQ',
  color: 'Color',
  space: 'Espacio',
  time_pitch: 'Tiempo y Tono',
};

/**
 * Clean pluggable extension interface for future true pitch-independent formant
 * shifting (e.g., LPC, cepstral liftering, or WORLD vocoder WASM backend).
 * VoiceForge Studio NEVER fakes formant shifting with static EQ.
 */
export interface FormantShiftAlgorithmAdapter {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  processPcm(
    channels: Float32Array[],
    sampleRate: number,
    params: {
      shiftSemitones: number;
      preservePitch: boolean;
    },
  ): Float32Array[];
}

/**
 * Real-time DSP module telemetry exposed from the live `EffectsChain`
 * (`DynamicsCompressorNode.reduction` + `AudioWorklet` gate/de-esser/limiter meters).
 */
export interface EffectsChainLiveTelemetry {
  inputPeakDb: number;
  inputRmsDb: number;
  outputPeakDb: number;
  outputRmsDb: number;
  compressorReductionDb: number; // <= 0 dB
  limiterReductionDb: number; // <= 0 dB
  limiterCeilingHit: boolean;
  noiseGateOpen: boolean;
  noiseGateReductionDb: number; // <= 0 dB
  deEsserReductionDb: number; // <= 0 dB
  deEsserSibilanceDb: number;
  timestampMs: number;
}

export const EMPTY_EFFECTS_TELEMETRY: EffectsChainLiveTelemetry = {
  inputPeakDb: -96,
  inputRmsDb: -96,
  outputPeakDb: -96,
  outputRmsDb: -96,
  compressorReductionDb: 0,
  limiterReductionDb: 0,
  limiterCeilingHit: false,
  noiseGateOpen: true,
  noiseGateReductionDb: 0,
  deEsserReductionDb: 0,
  deEsserSibilanceDb: -96,
  timestampMs: 0,
};
