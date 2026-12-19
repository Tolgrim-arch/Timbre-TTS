import type {
  EffectChainConfig,
  EffectModuleParams,
  EffectModuleType,
} from '../audio/core/effects/effectTypes';
import type { EmotionTone } from '../constants';

/**
 * Strictly differentiated 4-category Preset & Vocal Identity domain for VoiceForge Studio.
 *
 * - `voice`: Neural/TTS voice identity & synthesis parameters (requires regeneration, supports deferred binding).
 * - `effect`: Single individual DSP module configuration (live, non-destructive, isolated to 1 module).
 * - `processing`: Complete non-destructive DSP signal chain (universal on any PCM audio, zero TTS required).
 * - `mastering`: Final output, loudness, brickwall limiter & verified WAV export format settings.
 */
export type PresetCategory = 'voice' | 'effect' | 'processing' | 'mastering';

export const PRESET_CATEGORY_LABELS: Record<PresetCategory, string> = {
  voice: 'Voz (motor)',
  effect: 'Efecto suelto',
  processing: 'Efectos de voz',
  mastering: 'Salida y volumen',
};

export const PRESET_CATEGORY_SHORT_LABELS: Record<PresetCategory, string> = {
  voice: 'Voz',
  effect: 'Efecto',
  processing: 'Voz FX',
  mastering: 'Salida',
};

/**
 * Explicit conceptual distinction badges so an effect chain is NEVER confused with a voice motor.
 */
export const PRESET_CONCEPT_BADGES: Record<
  PresetCategory,
  {
    badge: string;
    subtitle: string;
    requiresTtsRegeneration: boolean;
    worksWithoutTtsEngine: boolean;
  }
> = {
  voice: {
    badge: 'Voz del motor · Requiere generar de nuevo',
    subtitle:
      'Define motor, voz base y estilo al leer el texto. No es un efecto de audio.',
    requiresTtsRegeneration: true,
    worksWithoutTtsEngine: false,
  },
  effect: {
    badge: 'Efecto individual · En tiempo real',
    subtitle:
      'Ajusta un único efecto sin cambiar el resto ni el motor de voz.',
    requiresTtsRegeneration: false,
    worksWithoutTtsEngine: true,
  },
  processing: {
    badge: 'Cadena de efectos · Funciona en cualquier audio',
    subtitle:
      'Efectos de voz no destructivos que se aplican al instante sin necesitar un motor de voz.',
    requiresTtsRegeneration: false,
    worksWithoutTtsEngine: true,
  },
  mastering: {
    badge: 'Salida y volumen · Exportación WAV',
    subtitle:
      'Controla el volumen máximo, la normalización y la calidad del archivo exportado.',
    requiresTtsRegeneration: false,
    worksWithoutTtsEngine: true,
  },
};

export interface VoiceNeuralParams {
  speed?: number; // 0.50 .. 2.00
  pitch?: number; // -12 .. +12 st
  style?: string;
  emotion?: EmotionTone;
  seed?: number;
  extra?: Record<string, unknown>;
}

export interface MasteringConfig {
  outputGainDb: number; // -12 .. +12 dB
  enableNormalization: boolean;
  targetPeakDbfs: number; // -6.0 .. -0.1 dBFS
  targetLoudnessLufs: number; // -24 .. -8 LUFS
  limiterEnabled: boolean;
  limiterCeilingDb: number; // -6.0 .. -0.1 dBFS
  limiterDriveDb: number; // 0 .. 12 dB
  limiterReleaseMs: number; // 10 .. 300 ms
  subSonicHighPassHz: number; // 0 (off) or 20 .. 120 Hz
  sampleRate: 24000 | 44100 | 48000;
  bitDepth: 16 | 32;
  channels: 'mono' | 'stereo';
}

export const DEFAULT_MASTERING_CONFIG: MasteringConfig = {
  outputGainDb: 0,
  enableNormalization: true,
  targetPeakDbfs: -1.0,
  targetLoudnessLufs: -16,
  limiterEnabled: true,
  limiterCeilingDb: -1.0,
  limiterDriveDb: 0,
  limiterReleaseMs: 65,
  subSonicHighPassHz: 40,
  sampleRate: 48000,
  bitDepth: 16,
  channels: 'mono',
};

export interface StudioPresetBase {
  id: string;
  name: string;
  description: string;
  category: PresetCategory;
  folder: string;
  tags: string[];
  favorite: boolean;
  isFactory: boolean;
  createdAt: number;
  updatedAt: number;
  schemaVersion: '1.0.0';
}

export interface VoicePreset extends StudioPresetBase {
  category: 'voice';
  targetProviderId: string;
  targetProviderName: string;
  targetVoiceId: string;
  targetVoiceName: string;
  targetModelId?: string | null;
  language?: string | null;
  neuralParams: VoiceNeuralParams;
  /** True while the target provider/voice is not installed or disconnected. */
  pendingEngineBinding: boolean;
  /** Timestamp of most recent automatic binding resolution against an available provider. */
  resolvedAt?: number | null;
}

export interface EffectPreset extends StudioPresetBase {
  category: 'effect';
  effectType: EffectModuleType;
  moduleParams: EffectModuleParams;
  enabled: boolean;
}

export interface ProcessingPreset extends StudioPresetBase {
  category: 'processing';
  chainConfig: EffectChainConfig;
}

export interface MasteringPreset extends StudioPresetBase {
  category: 'mastering';
  mastering: MasteringConfig;
}

export type StudioPreset =
  | VoicePreset
  | EffectPreset
  | ProcessingPreset
  | MasteringPreset;

/**
 * Deferred neural/TTS voice binding stored on a `ScriptBlock` whenever a `VoicePreset`
 * targets a provider that is currently `not_installed` or `disconnected`.
 * Automatically transitions to `pending: false` (restorable) the moment that provider connects.
 */
export interface DeferredVoiceBinding {
  presetId: string;
  presetName: string;
  targetProviderId: string;
  targetProviderName: string;
  targetVoiceId: string;
  targetVoiceName: string;
  targetModelId?: string | null;
  language?: string | null;
  neuralParams: VoiceNeuralParams;
  pending: boolean;
  assignedAt: number;
  resolvedAt?: number | null;
}

export type PresetSortMode =
  | 'favorites_first'
  | 'name_asc'
  | 'category'
  | 'recent';

export type PresetImportConflictStrategy = 'keep_both' | 'replace_existing';

export interface PresetBindingResolutionEvent {
  providerId: string;
  providerName: string;
  resolvedPresetIds: string[];
  resolvedPresetNames: string[];
  timestamp: number;
}

export interface PresetStoreSnapshot {
  presets: StudioPreset[];
  folders: string[];
  allTags: string[];
  countsByCategory: Record<PresetCategory | 'all', number>;
  pendingVoicePresetIds: string[];
  lastResolutionEvent: PresetBindingResolutionEvent | null;
}
