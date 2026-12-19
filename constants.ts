import { DESIGN_TOKENS } from './styles/designTokens';

/**
 * Palette & visual identity for Timbre TTS
 * Centralized design tokens matching `styles/tokens.css` (matte charcoal + calm sage accent).
 */
export const THEME = {
  bgDeep: DESIGN_TOKENS.bgPrimary,
  bgChrome: DESIGN_TOKENS.bgSecondary,
  bgPanel: DESIGN_TOKENS.bgSecondary,
  bgSurface: DESIGN_TOKENS.bgElevated,
  bgElevated: DESIGN_TOKENS.bgElevated,
  borderSubtle: DESIGN_TOKENS.borderSubtle,
  borderStrong: DESIGN_TOKENS.borderStrong,
  accentPrimary: DESIGN_TOKENS.accent,
  accentLight: DESIGN_TOKENS.accentHover,
  accentActive: DESIGN_TOKENS.accentActive,
  accentTint: DESIGN_TOKENS.accentSoft,
  accentMuted: '#6A8371',
  accentTextOn: DESIGN_TOKENS.accentTextOn,
  importedSlate: DESIGN_TOKENS.imported,
  importedLight: DESIGN_TOKENS.importedLight,
  importedTint: DESIGN_TOKENS.importedSoft,
  importedBorder: DESIGN_TOKENS.importedBorder,
  warningAmber: DESIGN_TOKENS.warning,
  warningSoft: DESIGN_TOKENS.warningSoft,
  dangerRed: DESIGN_TOKENS.error,
  dangerSoft: DESIGN_TOKENS.errorSoft,
  textPrimary: DESIGN_TOKENS.textPrimary,
  textSecondary: DESIGN_TOKENS.textSecondary,
  textMuted: DESIGN_TOKENS.textTertiary,
  fontSans: DESIGN_TOKENS.fontSans,
  fontMono: DESIGN_TOKENS.fontMono,
  panelRadius: DESIGN_TOKENS.radiusMd,
  strokeWidth: 1,
} as const;

/**
 * Configuration for Timbre TTS.
 */
export const CONFIG = {
  title: {
    value: 'Timbre TTS',
    type: 'string',
    label: 'Título del estudio',
    group: 'STUDIO',
  },
  targetFPS: {
    value: 60,
    type: 'number',
    label: 'Target FPS',
    group: 'SYSTEM',
  },
  stepMs: {
    value: 1000 / 60,
    type: 'number',
    label: 'Step MS',
    group: 'SYSTEM',
  },
  maxSubSteps: {
    value: 5,
    type: 'number',
    label: 'Max Sub Steps',
    group: 'SYSTEM',
  },
  backgroundColor: {
    value: THEME.bgDeep,
    type: 'color',
    label: 'Background Color',
    group: 'THEME',
  },
  primaryColor: {
    value: THEME.accentPrimary,
    type: 'color',
    label: 'Primary Accent Color',
    group: 'THEME',
  },
  fontFamily: {
    value: THEME.fontSans,
    type: 'string',
    label: 'Font Family',
    group: 'THEME',
  },
  defaultSfxVolume: {
    value: 0.35,
    type: 'number',
    label: 'Volumen de tonos UI',
    group: 'AUDIO',
  },
  defaultSampleRate: {
    value: 24000,
    type: 'number',
    label: 'Frecuencia base (Hz)',
    group: 'AUDIO',
  },
  clippingThresholdDb: {
    value: 0,
    type: 'number',
    label: 'Umbral de recorte (dBFS)',
    group: 'AUDIO',
  },
  autoNormalizeTargetDb: {
    value: -1,
    type: 'number',
    label: 'Objetivo de normalización (dB)',
    group: 'AUDIO',
  },
  maxUndoSteps: {
    value: 100,
    type: 'number',
    label: 'Historial Deshacer',
    group: 'STUDIO',
  },

  // Retained brand mark dimensions derived strictly from read_assets_metadata (514x516)
  assetVoiceforgeEmblemAspectRatio: {
    value: 0.9961,
    type: 'number',
    label: 'Timbre TTS Emblem Aspect Ratio',
    group: 'ASSETS',
  },
  assetVoiceforgeEmblemWidth: {
    value: 514,
    type: 'number',
    label: 'Timbre TTS Emblem Width',
    group: 'ASSETS',
  },
  assetVoiceforgeEmblemHeight: {
    value: 516,
    type: 'number',
    label: 'Timbre TTS Emblem Height',
    group: 'ASSETS',
  },
};

// Merge customized config values if present (injected by Playground)
const { playgroundConfig } = globalThis as {
  playgroundConfig?: Record<string, unknown>;
};
if (playgroundConfig) {
  for (const [key, value] of Object.entries(playgroundConfig)) {
    if (key in CONFIG) {
      Object.assign(CONFIG[key as keyof typeof CONFIG], { value });
    }
  }
}

export type ConfigKey = keyof typeof CONFIG;

export function getConfig<K extends ConfigKey>(
  key: K,
): (typeof CONFIG)[K]['value'] {
  return CONFIG[key].value;
}

export const PRESETS = {};

// Only active retained asset (all 2D booth & BGM assets removed)
export const ASSETS_MANIFEST: Record<string, string> = {
  voiceforge_emblem: 'assets/images/voiceforge_emblem.png',
};

// ============================================================================
// DOMAIN TYPES & STUDIO CATALOGS
// ============================================================================

import type { EffectChainConfig } from './audio/core/effects/effectTypes';

export type EmotionTone =
  | 'neutral'
  | 'heroico'
  | 'sereno'
  | 'urgente'
  | 'festivo'
  | 'susurro';

export interface VoiceDspParams {
  rate: number; // 0.50 .. 2.00 (Velocidad)
  pitchSemitones: number; // -12 .. +12 (Tono)
  formantRatio: number; // Legacy compat field (formant shifting is extension_only, never faked)
  warmth: number; // 0 .. 100 (Calidez %)
  presence: number; // 0 .. 100 (Presencia %)
  compression: number; // 0 .. 100 (Compresión %)
  gainDb: number; // -24 .. +24 dB
  reverbMix: number; // 0 .. 0.85
  fxEq: boolean; // Ecualizador
  fxCompressor: boolean; // Compresor
  fxDeEsser: boolean; // De-esser
  fxReverb: boolean; // Reverberación
  fxRadio: boolean; // Radio / Comunicador
  fxRobotic: boolean; // Modulación Robótica
  /** Complete modular reorderable Voice Designer effect chain */
  effectChain?: EffectChainConfig;
}

export interface VocalPreset {
  id: string;
  name: string;
  category: string;
  description: string;
  defaultVoiceId: string;
  preferredGender: 'female' | 'male';
  isBuiltIn: boolean;
  dsp: VoiceDspParams;
}

export interface ScriptSegment {
  id: string;
  title: string;
  voiceId: string;
  presetId: string;
  emotion: EmotionTone;
  pauseAfterMs: number;
  text: string;
  dspOverride?: VoiceDspParams;
}

export const EMOTION_OPTIONS: {
  id: EmotionTone;
  label: string;
  rateBias: number;
  pitchBias: number;
}[] = [
  { id: 'neutral', label: 'Neutral', rateBias: 1.0, pitchBias: 0 },
  { id: 'heroico', label: 'Heroico', rateBias: 0.94, pitchBias: -0.6 },
  { id: 'sereno', label: 'Sereno', rateBias: 0.91, pitchBias: 0.2 },
  { id: 'urgente', label: 'Urgente', rateBias: 1.12, pitchBias: 0.8 },
  { id: 'festivo', label: 'Festivo', rateBias: 1.05, pitchBias: 0.7 },
  { id: 'susurro', label: 'Susurro', rateBias: 0.88, pitchBias: -0.3 },
];

export const BUILT_IN_PRESETS: VocalPreset[] = [
  {
    id: 'preset_narracion_epica',
    name: 'Narración Épica',
    category: 'Narración',
    description: 'Cuerpo grave con presencia cinematográfica y sala amplia sutil.',
    defaultVoiceId: 'em_santa',
    preferredGender: 'male',
    isBuiltIn: true,
    dsp: {
      rate: 0.94,
      pitchSemitones: -1.5,
      formantRatio: 0.94,
      warmth: 58,
      presence: 60,
      compression: 44,
      gainDb: 0.5,
      reverbMix: 0.24,
      fxEq: true,
      fxCompressor: true,
      fxDeEsser: true,
      fxReverb: true,
      fxRadio: false,
      fxRobotic: false,
    },
  },
  {
    id: 'preset_documental',
    name: 'Documental',
    category: 'Broadcast',
    description: 'Dicción seca de estudio con control de sibilancia y compresión suave.',
    defaultVoiceId: 'em_alex',
    preferredGender: 'male',
    isBuiltIn: true,
    dsp: {
      rate: 1.0,
      pitchSemitones: 0,
      formantRatio: 1.0,
      warmth: 44,
      presence: 62,
      compression: 36,
      gainDb: 0,
      reverbMix: 0.08,
      fxEq: true,
      fxCompressor: true,
      fxDeEsser: true,
      fxReverb: false,
      fxRadio: false,
      fxRobotic: false,
    },
  },
  {
    id: 'preset_narrativa',
    name: 'Narrativa',
    category: 'Diálogo',
    description: 'Timbre equilibrado, calidez media y claridad natural para diálogos.',
    defaultVoiceId: 'ef_dora',
    preferredGender: 'female',
    isBuiltIn: true,
    dsp: {
      rate: 1.02,
      pitchSemitones: 0,
      formantRatio: 1.02,
      warmth: 38,
      presence: 60,
      compression: 28,
      gainDb: 0,
      reverbMix: 0.14,
      fxEq: true,
      fxCompressor: true,
      fxDeEsser: true,
      fxReverb: false,
      fxRadio: false,
      fxRobotic: false,
    },
  },
  {
    id: 'preset_caballero_aldric',
    name: 'Caballero Aldric',
    category: 'Arquetipo',
    description: 'Voz grave heroica con ligera reverberación de cámara de piedra.',
    defaultVoiceId: 'em_santa',
    preferredGender: 'male',
    isBuiltIn: true,
    dsp: {
      rate: 0.94,
      pitchSemitones: -2,
      formantRatio: 0.92,
      warmth: 60,
      presence: 54,
      compression: 42,
      gainDb: 0.5,
      reverbMix: 0.28,
      fxEq: true,
      fxCompressor: true,
      fxDeEsser: false,
      fxReverb: true,
      fxRadio: false,
      fxRobotic: false,
    },
  },
  {
    id: 'preset_sabia_lyra',
    name: 'Sabia Lyra',
    category: 'Arquetipo',
    description: 'Voz serena y cristalina con brillo armónico sutil.',
    defaultVoiceId: 'ef_dora',
    preferredGender: 'female',
    isBuiltIn: true,
    dsp: {
      rate: 0.96,
      pitchSemitones: 1,
      formantRatio: 1.08,
      warmth: 30,
      presence: 72,
      compression: 30,
      gainDb: 0,
      reverbMix: 0.22,
      fxEq: true,
      fxCompressor: true,
      fxDeEsser: true,
      fxReverb: true,
      fxRadio: false,
      fxRobotic: false,
    },
  },
  {
    id: 'preset_automata_k09',
    name: 'Autómata K-09',
    category: 'Arquetipo',
    description: 'Voz neuronal procesada con filtro pasa-banda y modulación metálica.',
    defaultVoiceId: 'em_alex',
    preferredGender: 'male',
    isBuiltIn: true,
    dsp: {
      rate: 1.04,
      pitchSemitones: -0.5,
      formantRatio: 1.06,
      warmth: 20,
      presence: 72,
      compression: 62,
      gainDb: -0.5,
      reverbMix: 0.14,
      fxEq: true,
      fxCompressor: true,
      fxDeEsser: false,
      fxReverb: false,
      fxRadio: true,
      fxRobotic: true,
    },
  },
  {
    id: 'preset_mercader_bram',
    name: 'Mercader Bram',
    category: 'Arquetipo',
    description: 'Cadencia ágil y timbre cálido de rango medio.',
    defaultVoiceId: 'em_alex',
    preferredGender: 'male',
    isBuiltIn: true,
    dsp: {
      rate: 1.1,
      pitchSemitones: 0.5,
      formantRatio: 0.98,
      warmth: 52,
      presence: 58,
      compression: 36,
      gainDb: 0,
      reverbMix: 0.1,
      fxEq: true,
      fxCompressor: true,
      fxDeEsser: true,
      fxReverb: false,
      fxRadio: false,
      fxRobotic: false,
    },
  },
  {
    id: 'preset_centinela_vex',
    name: 'Centinela Vex',
    category: 'Arquetipo',
    description: 'Voz tensa filtrada por comunicador táctico de campo.',
    defaultVoiceId: 'ef_dora',
    preferredGender: 'female',
    isBuiltIn: true,
    dsp: {
      rate: 1.08,
      pitchSemitones: 0.5,
      formantRatio: 1.05,
      warmth: 22,
      presence: 74,
      compression: 64,
      gainDb: -0.5,
      reverbMix: 0.06,
      fxEq: true,
      fxCompressor: true,
      fxDeEsser: true,
      fxReverb: false,
      fxRadio: true,
      fxRobotic: false,
    },
  },
];

export const DEFAULT_SEGMENTS_EN: ScriptSegment[] = [
  {
    id: 'seg_01',
    title: 'Introduction',
    voiceId: '',
    presetId: 'preset_narracion_epica',
    emotion: 'sereno',
    pauseAfterMs: 320,
    text: 'When the mist settled over the basalt walls, only one voice remained awake inside the archive tower.',
  },
  {
    id: 'seg_02',
    title: 'Development',
    voiceId: '',
    presetId: 'preset_caballero_aldric',
    emotion: 'heroico',
    pauseAfterMs: 280,
    text: 'Hold formation by the north bridge. No shadow will cross this threshold while our signal burns.',
  },
  {
    id: 'seg_03',
    title: 'Closing',
    voiceId: '',
    presetId: 'preset_sabia_lyra',
    emotion: 'sereno',
    pauseAfterMs: 360,
    text: 'The ancient seals respond with clarity. Every line has been recorded and is ready for the final mix.',
  },
];

export const DEFAULT_SEGMENTS: ScriptSegment[] = [
  {
    id: 'seg_01',
    title: 'Introducción',
    voiceId: '',
    presetId: 'preset_narracion_epica',
    emotion: 'sereno',
    pauseAfterMs: 320,
    text: 'Cuando la niebla descendió sobre los muros de basalto, solo una voz permanecía despierta en la torre del archivo.',
  },
  {
    id: 'seg_02',
    title: 'Desarrollo',
    voiceId: '',
    presetId: 'preset_caballero_aldric',
    emotion: 'heroico',
    pauseAfterMs: 280,
    text: 'Mantened la formación junto al puente norte. Ninguna sombra cruzará este umbral mientras arda nuestra señal.',
  },
  {
    id: 'seg_03',
    title: 'Cierre',
    voiceId: '',
    presetId: 'preset_sabia_lyra',
    emotion: 'sereno',
    pauseAfterMs: 360,
    text: 'Los sellos antiguos responden con claridad. Cada línea ha quedado registrada y lista para su mezcla final.',
  },
];
