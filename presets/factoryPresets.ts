import {
  EFFECT_MODULE_DEFINITIONS,
  EffectChainConfig,
  EffectModuleParams,
  EffectModuleType,
  createDefaultEffectChainConfig,
} from '../audio/core/effects';
import {
  EffectPreset,
  MasteringPreset,
  ProcessingPreset,
  StudioPreset,
  VoicePreset,
} from './presetTypes';

const FACTORY_TS = 1735689600000;

interface ModuleOverride {
  enabled: boolean;
  params?: Partial<EffectModuleParams>;
}

/**
 * Builds a clean, complete 15-module `EffectChainConfig` where ONLY explicitly
 * specified real DSP modules are enabled and `formant_shift` stays strictly
 * disabled (`extension_only`).
 */
function buildFactoryChain(
  overrides: Partial<Record<EffectModuleType, ModuleOverride>>,
): EffectChainConfig {
  const base = createDefaultEffectChainConfig();
  return {
    version: 1,
    modules: base.modules.map((mod) => {
      if (mod.type === 'formant_shift') {
        return { ...mod, enabled: false, params: { ...mod.params } };
      }
      const ov = overrides[mod.type];
      if (!ov) {
        return {
          ...mod,
          enabled: false,
          params: { ...EFFECT_MODULE_DEFINITIONS[mod.type].defaultParams },
        };
      }
      const merged: EffectModuleParams = {
        ...EFFECT_MODULE_DEFINITIONS[mod.type].defaultParams,
      };
      if (ov.params) {
        for (const [k, v] of Object.entries(ov.params)) {
          if (v !== undefined) merged[k] = v;
        }
      }
      return {
        ...mod,
        enabled: ov.enabled,
        params: merged,
      };
    }),
  };
}

// ============================================================================
// 1. ALL 10 REQUESTED BUILT-IN PROCESSING PRESETS (REAL AUDIBLE DSP ONLY)
// ============================================================================

export const FACTORY_PROCESSING_PRESETS: ProcessingPreset[] = [
  // 1. Narradores
  {
    id: 'proc_narradores',
    name: 'Narrador Clásico',
    description:
      'Voz cálida con graves suaves, presencia clara, suavizador de eses, volumen equilibrado y protección contra saturación.',
    category: 'processing',
    folder: 'Narradores',
    tags: ['narradores', 'broadcast', 'calido', 'limpio'],
    favorite: true,
    isFactory: true,
    createdAt: FACTORY_TS,
    updatedAt: FACTORY_TS,
    schemaVersion: '1.0.0',
    chainConfig: buildFactoryChain({
      gain: { enabled: true, params: { gainDb: 0.5, invertPhase: false } },
      filters: {
        enabled: true,
        params: {
          hpfEnabled: true,
          hpfFreqHz: 80,
          hpfSlope: 12,
          hpfQ: 0.71,
          lpfEnabled: false,
          lpfFreqHz: 18000,
          lpfSlope: 12,
          lpfQ: 0.71,
        },
      },
      de_esser: {
        enabled: true,
        params: { freqHz: 6600, q: 2.8, thresholdDb: -24, maxReductionDb: 6.5 },
      },
      parametric_eq: {
        enabled: true,
        params: {
          b1Enabled: true,
          b1Type: 'lowshelf',
          b1FreqHz: 160,
          b1GainDb: 2.5,
          b1Q: 0.85,
          b2Enabled: true,
          b2Type: 'peaking',
          b2FreqHz: 340,
          b2GainDb: -1.2,
          b2Q: 1.3,
          b3Enabled: true,
          b3Type: 'peaking',
          b3FreqHz: 3200,
          b3GainDb: 2.0,
          b3Q: 1.1,
          b4Enabled: true,
          b4Type: 'highshelf',
          b4FreqHz: 9000,
          b4GainDb: 1.0,
          b4Q: 0.8,
        },
      },
      compressor: {
        enabled: true,
        params: {
          thresholdDb: -18,
          ratio: 3.0,
          kneeDb: 14,
          attackMs: 12,
          releaseMs: 150,
          makeupGainDb: 2.4,
        },
      },
      vocal_presence: {
        enabled: true,
        params: { amount: 34, focusFreqHz: 3200, airDb: 1.2 },
      },
      warmth: {
        enabled: true,
        params: { amount: 38, bodyFreqHz: 175, harmonicDrive: 24 },
      },
      limiter: {
        enabled: true,
        params: { ceilingDb: -1.0, inputDriveDb: 0, releaseMs: 70 },
      },
    }),
  },

  // 2. Personajes juveniles
  {
    id: 'proc_personajes_juveniles',
    name: 'Personaje Juvenil',
    description:
      'Voz ligeramente más aguda y ágil sin perder naturalidad, con mayor nitidez y volumen uniforme.',
    category: 'processing',
    folder: 'Personajes',
    tags: ['personajes juveniles', 'agil', 'brillante', 'wsola'],
    favorite: false,
    isFactory: true,
    createdAt: FACTORY_TS + 1,
    updatedAt: FACTORY_TS + 1,
    schemaVersion: '1.0.0',
    chainConfig: buildFactoryChain({
      time_stretch: { enabled: true, params: { speedFactor: 1.06 } },
      pitch_shift: { enabled: true, params: { semitones: 2.5, cents: 0 } },
      gain: { enabled: true, params: { gainDb: 0.5, invertPhase: false } },
      filters: {
        enabled: true,
        params: {
          hpfEnabled: true,
          hpfFreqHz: 110,
          hpfSlope: 12,
          hpfQ: 0.71,
          lpfEnabled: false,
          lpfFreqHz: 18000,
          lpfSlope: 12,
          lpfQ: 0.71,
        },
      },
      de_esser: {
        enabled: true,
        params: { freqHz: 7200, q: 3.0, thresholdDb: -23, maxReductionDb: 6.0 },
      },
      parametric_eq: {
        enabled: true,
        params: {
          b1Enabled: true,
          b1Type: 'lowshelf',
          b1FreqHz: 160,
          b1GainDb: -1.5,
          b1Q: 0.85,
          b2Enabled: false,
          b2Type: 'peaking',
          b2FreqHz: 420,
          b2GainDb: 0,
          b2Q: 1.2,
          b3Enabled: true,
          b3Type: 'peaking',
          b3FreqHz: 4000,
          b3GainDb: 2.5,
          b3Q: 1.2,
          b4Enabled: true,
          b4Type: 'highshelf',
          b4FreqHz: 9500,
          b4GainDb: 1.8,
          b4Q: 0.85,
        },
      },
      compressor: {
        enabled: true,
        params: {
          thresholdDb: -16,
          ratio: 2.4,
          kneeDb: 12,
          attackMs: 10,
          releaseMs: 120,
          makeupGainDb: 1.8,
        },
      },
      vocal_presence: {
        enabled: true,
        params: { amount: 46, focusFreqHz: 3900, airDb: 1.8 },
      },
      limiter: {
        enabled: true,
        params: { ceilingDb: -1.0, inputDriveDb: 0, releaseMs: 60 },
      },
    }),
  },

  // 3. Personajes ancianos
  {
    id: 'proc_personajes_ancianos',
    name: 'Personaje Anciano',
    description:
      'Tono más grave y ritmo pausado, con calidez extra y textura sutil de voz experimentada.',
    category: 'processing',
    folder: 'Personajes',
    tags: ['personajes ancianos', 'pausado', 'sabio', 'wsola'],
    favorite: false,
    isFactory: true,
    createdAt: FACTORY_TS + 2,
    updatedAt: FACTORY_TS + 2,
    schemaVersion: '1.0.0',
    chainConfig: buildFactoryChain({
      time_stretch: { enabled: true, params: { speedFactor: 0.9 } },
      pitch_shift: { enabled: true, params: { semitones: -1.5, cents: 0 } },
      gain: { enabled: true, params: { gainDb: 0.5, invertPhase: false } },
      filters: {
        enabled: true,
        params: {
          hpfEnabled: true,
          hpfFreqHz: 85,
          hpfSlope: 12,
          hpfQ: 0.71,
          lpfEnabled: true,
          lpfFreqHz: 8000,
          lpfSlope: 12,
          lpfQ: 0.71,
        },
      },
      parametric_eq: {
        enabled: true,
        params: {
          b1Enabled: true,
          b1Type: 'lowshelf',
          b1FreqHz: 150,
          b1GainDb: 1.8,
          b1Q: 0.85,
          b2Enabled: true,
          b2Type: 'peaking',
          b2FreqHz: 900,
          b2GainDb: 2.0,
          b2Q: 1.4,
          b3Enabled: true,
          b3Type: 'peaking',
          b3FreqHz: 3200,
          b3GainDb: -1.2,
          b3Q: 1.1,
          b4Enabled: true,
          b4Type: 'highshelf',
          b4FreqHz: 7500,
          b4GainDb: -2.0,
          b4Q: 0.85,
        },
      },
      compressor: {
        enabled: true,
        params: {
          thresholdDb: -19,
          ratio: 2.8,
          kneeDb: 14,
          attackMs: 14,
          releaseMs: 180,
          makeupGainDb: 2.0,
        },
      },
      warmth: {
        enabled: true,
        params: { amount: 44, bodyFreqHz: 190, harmonicDrive: 28 },
      },
      soft_saturation: {
        enabled: true,
        params: {
          mode: 'tube',
          driveDb: 4.5,
          toneHz: 6800,
          mix: 24,
          outputDb: -0.5,
        },
      },
      limiter: {
        enabled: true,
        params: { ceilingDb: -1.0, inputDriveDb: 0, releaseMs: 75 },
      },
    }),
  },

  // 4. Antagonistas
  {
    id: 'proc_antagonistas',
    name: 'Antagonista Sombrío',
    description:
      'Voz profunda y oscura con mayor fuerza, textura rasgada sutil y ambiente resonante.',
    category: 'processing',
    folder: 'Personajes',
    tags: ['antagonistas', 'oscuro', 'grave', 'atmosferico'],
    favorite: true,
    isFactory: true,
    createdAt: FACTORY_TS + 3,
    updatedAt: FACTORY_TS + 3,
    schemaVersion: '1.0.0',
    chainConfig: buildFactoryChain({
      pitch_shift: { enabled: true, params: { semitones: -3.5, cents: 0 } },
      gain: { enabled: true, params: { gainDb: 0, invertPhase: false } },
      filters: {
        enabled: true,
        params: {
          hpfEnabled: true,
          hpfFreqHz: 65,
          hpfSlope: 12,
          hpfQ: 0.71,
          lpfEnabled: true,
          lpfFreqHz: 12500,
          lpfSlope: 12,
          lpfQ: 0.71,
        },
      },
      parametric_eq: {
        enabled: true,
        params: {
          b1Enabled: true,
          b1Type: 'lowshelf',
          b1FreqHz: 140,
          b1GainDb: 3.5,
          b1Q: 0.9,
          b2Enabled: true,
          b2Type: 'peaking',
          b2FreqHz: 420,
          b2GainDb: -1.5,
          b2Q: 1.3,
          b3Enabled: true,
          b3Type: 'peaking',
          b3FreqHz: 3500,
          b3GainDb: 3.0,
          b3Q: 1.25,
          b4Enabled: true,
          b4Type: 'highshelf',
          b4FreqHz: 8500,
          b4GainDb: -1.0,
          b4Q: 0.85,
        },
      },
      compressor: {
        enabled: true,
        params: {
          thresholdDb: -21,
          ratio: 4.5,
          kneeDb: 10,
          attackMs: 8,
          releaseMs: 140,
          makeupGainDb: 3.2,
        },
      },
      vocal_presence: {
        enabled: true,
        params: { amount: 52, focusFreqHz: 3500, airDb: 1.0 },
      },
      warmth: {
        enabled: true,
        params: { amount: 46, bodyFreqHz: 145, harmonicDrive: 34 },
      },
      soft_saturation: {
        enabled: true,
        params: {
          mode: 'tanh',
          driveDb: 7.0,
          toneHz: 8200,
          mix: 35,
          outputDb: -1.0,
        },
      },
      reverb: {
        enabled: true,
        params: {
          preDelayMs: 24,
          decaySec: 1.8,
          dampingHz: 2800,
          roomSize: 66,
          mix: 22,
        },
      },
      limiter: {
        enabled: true,
        params: { ceilingDb: -0.9, inputDriveDb: 0.5, releaseMs: 65 },
      },
    }),
  },

  // 5. Criaturas
  {
    id: 'proc_criaturas',
    name: 'Criatura Abisal',
    description:
      'Tono muy grave y lento con textura áspera, eco corto metálico y ambiente de caverna.',
    category: 'processing',
    folder: 'Criaturas y Sci-Fi',
    tags: ['criaturas', 'monstruo', 'caverna', 'wsola'],
    favorite: true,
    isFactory: true,
    createdAt: FACTORY_TS + 4,
    updatedAt: FACTORY_TS + 4,
    schemaVersion: '1.0.0',
    chainConfig: buildFactoryChain({
      time_stretch: { enabled: true, params: { speedFactor: 0.88 } },
      pitch_shift: { enabled: true, params: { semitones: -6.5, cents: 0 } },
      gain: { enabled: true, params: { gainDb: 0, invertPhase: false } },
      filters: {
        enabled: true,
        params: {
          hpfEnabled: true,
          hpfFreqHz: 55,
          hpfSlope: 12,
          hpfQ: 0.71,
          lpfEnabled: true,
          lpfFreqHz: 6500,
          lpfSlope: 24,
          lpfQ: 0.9,
        },
      },
      parametric_eq: {
        enabled: true,
        params: {
          b1Enabled: true,
          b1Type: 'lowshelf',
          b1FreqHz: 115,
          b1GainDb: 4.5,
          b1Q: 1.0,
          b2Enabled: true,
          b2Type: 'peaking',
          b2FreqHz: 620,
          b2GainDb: 3.2,
          b2Q: 2.0,
          b3Enabled: true,
          b3Type: 'peaking',
          b3FreqHz: 2100,
          b3GainDb: 2.5,
          b3Q: 1.6,
          b4Enabled: true,
          b4Type: 'highshelf',
          b4FreqHz: 6000,
          b4GainDb: -3.5,
          b4Q: 0.85,
        },
      },
      compressor: {
        enabled: true,
        params: {
          thresholdDb: -22,
          ratio: 5.0,
          kneeDb: 8,
          attackMs: 6,
          releaseMs: 130,
          makeupGainDb: 3.5,
        },
      },
      soft_saturation: {
        enabled: true,
        params: {
          mode: 'tube',
          driveDb: 14.0,
          toneHz: 5400,
          mix: 65,
          outputDb: -2.0,
        },
      },
      delay: {
        enabled: true,
        params: {
          timeMs: 28,
          feedback: 48,
          lowCutHz: 160,
          highCutHz: 3800,
          mix: 36,
        },
      },
      reverb: {
        enabled: true,
        params: {
          preDelayMs: 30,
          decaySec: 2.6,
          dampingHz: 2400,
          roomSize: 82,
          mix: 34,
        },
      },
      limiter: {
        enabled: true,
        params: { ceilingDb: -0.8, inputDriveDb: 1.0, releaseMs: 60 },
      },
    }),
  },

  // 6. Robots
  {
    id: 'proc_robots',
    name: 'Autómata / Robot',
    description:
      'Voz filtrada como altavoz mecánico con eco metálico muy corto y volumen firme.',
    category: 'processing',
    folder: 'Criaturas y Sci-Fi',
    tags: ['robots', 'automata', 'metalico', 'sci-fi'],
    favorite: true,
    isFactory: true,
    createdAt: FACTORY_TS + 5,
    updatedAt: FACTORY_TS + 5,
    schemaVersion: '1.0.0',
    chainConfig: buildFactoryChain({
      gain: { enabled: true, params: { gainDb: -0.5, invertPhase: false } },
      filters: {
        enabled: true,
        params: {
          hpfEnabled: true,
          hpfFreqHz: 260,
          hpfSlope: 24,
          hpfQ: 1.1,
          lpfEnabled: true,
          lpfFreqHz: 4800,
          lpfSlope: 24,
          lpfQ: 1.1,
        },
      },
      parametric_eq: {
        enabled: true,
        params: {
          b1Enabled: true,
          b1Type: 'lowshelf',
          b1FreqHz: 220,
          b1GainDb: -4.0,
          b1Q: 0.9,
          b2Enabled: true,
          b2Type: 'peaking',
          b2FreqHz: 1450,
          b2GainDb: 3.5,
          b2Q: 1.8,
          b3Enabled: true,
          b3Type: 'peaking',
          b3FreqHz: 2900,
          b3GainDb: 2.5,
          b3Q: 1.5,
          b4Enabled: true,
          b4Type: 'highshelf',
          b4FreqHz: 5200,
          b4GainDb: -3.0,
          b4Q: 0.85,
        },
      },
      compressor: {
        enabled: true,
        params: {
          thresholdDb: -24,
          ratio: 6.0,
          kneeDb: 6,
          attackMs: 4,
          releaseMs: 95,
          makeupGainDb: 4.0,
        },
      },
      soft_saturation: {
        enabled: true,
        params: {
          mode: 'cubic',
          driveDb: 10.0,
          toneHz: 4800,
          mix: 45,
          outputDb: -1.5,
        },
      },
      delay: {
        enabled: true,
        params: {
          timeMs: 14,
          feedback: 62,
          lowCutHz: 240,
          highCutHz: 4600,
          mix: 58,
        },
      },
      reverb: { enabled: false },
      limiter: {
        enabled: true,
        params: { ceilingDb: -0.9, inputDriveDb: 0.5, releaseMs: 50 },
      },
    }),
  },

  // 7. Narración cinematográfica
  {
    id: 'proc_narracion_cinematografica',
    name: 'Narración Cinematográfica',
    description:
      'Cuerpo profundo, brillo sedoso, calidez marcada y sala amplia sutil ideal para tráilers y relatos épicos.',
    category: 'processing',
    folder: 'Narradores',
    tags: ['narracion cinematografica', 'epico', 'trailer', 'hall'],
    favorite: true,
    isFactory: true,
    createdAt: FACTORY_TS + 6,
    updatedAt: FACTORY_TS + 6,
    schemaVersion: '1.0.0',
    chainConfig: buildFactoryChain({
      gain: { enabled: true, params: { gainDb: 0.5, invertPhase: false } },
      filters: {
        enabled: true,
        params: {
          hpfEnabled: true,
          hpfFreqHz: 60,
          hpfSlope: 12,
          hpfQ: 0.71,
          lpfEnabled: false,
          lpfFreqHz: 19000,
          lpfSlope: 12,
          lpfQ: 0.71,
        },
      },
      de_esser: {
        enabled: true,
        params: { freqHz: 6800, q: 2.6, thresholdDb: -24, maxReductionDb: 6.5 },
      },
      parametric_eq: {
        enabled: true,
        params: {
          b1Enabled: true,
          b1Type: 'lowshelf',
          b1FreqHz: 110,
          b1GainDb: 3.0,
          b1Q: 0.85,
          b2Enabled: true,
          b2Type: 'peaking',
          b2FreqHz: 320,
          b2GainDb: -1.5,
          b2Q: 1.3,
          b3Enabled: true,
          b3Type: 'peaking',
          b3FreqHz: 2900,
          b3GainDb: 1.8,
          b3Q: 1.1,
          b4Enabled: true,
          b4Type: 'highshelf',
          b4FreqHz: 10000,
          b4GainDb: 2.5,
          b4Q: 0.8,
        },
      },
      compressor: {
        enabled: true,
        params: {
          thresholdDb: -19,
          ratio: 3.5,
          kneeDb: 12,
          attackMs: 11,
          releaseMs: 160,
          makeupGainDb: 2.8,
        },
      },
      vocal_presence: {
        enabled: true,
        params: { amount: 42, focusFreqHz: 3100, airDb: 2.2 },
      },
      warmth: {
        enabled: true,
        params: { amount: 56, bodyFreqHz: 155, harmonicDrive: 34 },
      },
      reverb: {
        enabled: true,
        params: {
          preDelayMs: 35,
          decaySec: 1.9,
          dampingHz: 5200,
          roomSize: 72,
          mix: 14,
        },
      },
      limiter: {
        enabled: true,
        params: { ceilingDb: -0.8, inputDriveDb: 0.8, releaseMs: 70 },
      },
    }),
  },

  // 8. Narración relajante
  {
    id: 'proc_narracion_relajante',
    name: 'Narración Relajante',
    description:
      'Ritmo calmado, agudos suavizados, control firme de eses y sensación cercana ideal para audiolibros.',
    category: 'processing',
    folder: 'Narradores',
    tags: ['narracion relajante', 'intimo', 'suave', 'audiolibro'],
    favorite: false,
    isFactory: true,
    createdAt: FACTORY_TS + 7,
    updatedAt: FACTORY_TS + 7,
    schemaVersion: '1.0.0',
    chainConfig: buildFactoryChain({
      time_stretch: { enabled: true, params: { speedFactor: 0.94 } },
      gain: { enabled: true, params: { gainDb: 0, invertPhase: false } },
      filters: {
        enabled: true,
        params: {
          hpfEnabled: true,
          hpfFreqHz: 75,
          hpfSlope: 12,
          hpfQ: 0.71,
          lpfEnabled: true,
          lpfFreqHz: 11000,
          lpfSlope: 12,
          lpfQ: 0.71,
        },
      },
      de_esser: {
        enabled: true,
        params: { freqHz: 6200, q: 2.4, thresholdDb: -27, maxReductionDb: 10.0 },
      },
      parametric_eq: {
        enabled: true,
        params: {
          b1Enabled: true,
          b1Type: 'lowshelf',
          b1FreqHz: 200,
          b1GainDb: 2.5,
          b1Q: 0.85,
          b2Enabled: false,
          b2Type: 'peaking',
          b2FreqHz: 420,
          b2GainDb: 0,
          b2Q: 1.2,
          b3Enabled: true,
          b3Type: 'peaking',
          b3FreqHz: 5000,
          b3GainDb: -2.0,
          b3Q: 1.1,
          b4Enabled: true,
          b4Type: 'highshelf',
          b4FreqHz: 9000,
          b4GainDb: -1.5,
          b4Q: 0.85,
        },
      },
      compressor: {
        enabled: true,
        params: {
          thresholdDb: -16,
          ratio: 2.0,
          kneeDb: 18,
          attackMs: 18,
          releaseMs: 220,
          makeupGainDb: 1.4,
        },
      },
      warmth: {
        enabled: true,
        params: { amount: 52, bodyFreqHz: 205, harmonicDrive: 22 },
      },
      limiter: {
        enabled: true,
        params: { ceilingDb: -1.2, inputDriveDb: 0, releaseMs: 90 },
      },
    }),
  },

  // 9. Diálogos limpios
  {
    id: 'proc_dialogos_limpios',
    name: 'Diálogos Limpios',
    description:
      'Silencia ruidos de fondo en pausas, reduce eses fuertes y deja la voz clara y natural sin eco.',
    category: 'processing',
    folder: 'Diálogos',
    tags: ['dialogos limpios', 'seco', 'transparente', 'videojuegos'],
    favorite: true,
    isFactory: true,
    createdAt: FACTORY_TS + 8,
    updatedAt: FACTORY_TS + 8,
    schemaVersion: '1.0.0',
    chainConfig: buildFactoryChain({
      gain: { enabled: true, params: { gainDb: 0, invertPhase: false } },
      filters: {
        enabled: true,
        params: {
          hpfEnabled: true,
          hpfFreqHz: 95,
          hpfSlope: 12,
          hpfQ: 0.71,
          lpfEnabled: false,
          lpfFreqHz: 18000,
          lpfSlope: 12,
          lpfQ: 0.71,
        },
      },
      noise_gate: {
        enabled: true,
        params: {
          thresholdDb: -48,
          attackMs: 4,
          holdMs: 65,
          releaseMs: 130,
          rangeDb: -34,
        },
      },
      de_esser: {
        enabled: true,
        params: { freqHz: 6500, q: 2.8, thresholdDb: -24, maxReductionDb: 7.0 },
      },
      parametric_eq: {
        enabled: true,
        params: {
          b1Enabled: true,
          b1Type: 'lowshelf',
          b1FreqHz: 120,
          b1GainDb: -0.5,
          b1Q: 0.85,
          b2Enabled: true,
          b2Type: 'peaking',
          b2FreqHz: 280,
          b2GainDb: -2.0,
          b2Q: 1.5,
          b3Enabled: true,
          b3Type: 'peaking',
          b3FreqHz: 3000,
          b3GainDb: 2.0,
          b3Q: 1.15,
          b4Enabled: true,
          b4Type: 'highshelf',
          b4FreqHz: 8500,
          b4GainDb: 0.8,
          b4Q: 0.85,
        },
      },
      compressor: {
        enabled: true,
        params: {
          thresholdDb: -17,
          ratio: 2.5,
          kneeDb: 14,
          attackMs: 10,
          releaseMs: 130,
          makeupGainDb: 1.8,
        },
      },
      delay: { enabled: false },
      reverb: { enabled: false },
      limiter: {
        enabled: true,
        params: { ceilingDb: -1.0, inputDriveDb: 0, releaseMs: 65 },
      },
    }),
  },

  // 10. Voces enérgicas
  {
    id: 'proc_voces_energicas',
    name: 'Voz Enérgica',
    description:
      'Ritmo más ágil, presencia brillante con pegada y volumen uniforme para escenas de acción.',
    category: 'processing',
    folder: 'Diálogos',
    tags: ['voces energicas', 'accion', 'dinamico', 'presencia'],
    favorite: false,
    isFactory: true,
    createdAt: FACTORY_TS + 9,
    updatedAt: FACTORY_TS + 9,
    schemaVersion: '1.0.0',
    chainConfig: buildFactoryChain({
      time_stretch: { enabled: true, params: { speedFactor: 1.07 } },
      gain: { enabled: true, params: { gainDb: 0.5, invertPhase: false } },
      filters: {
        enabled: true,
        params: {
          hpfEnabled: true,
          hpfFreqHz: 95,
          hpfSlope: 12,
          hpfQ: 0.71,
          lpfEnabled: false,
          lpfFreqHz: 18500,
          lpfSlope: 12,
          lpfQ: 0.71,
        },
      },
      de_esser: {
        enabled: true,
        params: { freqHz: 7000, q: 2.8, thresholdDb: -22, maxReductionDb: 7.0 },
      },
      parametric_eq: {
        enabled: true,
        params: {
          b1Enabled: true,
          b1Type: 'lowshelf',
          b1FreqHz: 140,
          b1GainDb: 1.2,
          b1Q: 0.85,
          b2Enabled: true,
          b2Type: 'peaking',
          b2FreqHz: 380,
          b2GainDb: -1.5,
          b2Q: 1.4,
          b3Enabled: true,
          b3Type: 'peaking',
          b3FreqHz: 3400,
          b3GainDb: 3.5,
          b3Q: 1.15,
          b4Enabled: true,
          b4Type: 'highshelf',
          b4FreqHz: 9500,
          b4GainDb: 2.2,
          b4Q: 0.85,
        },
      },
      compressor: {
        enabled: true,
        params: {
          thresholdDb: -20,
          ratio: 4.0,
          kneeDb: 8,
          attackMs: 6,
          releaseMs: 90,
          makeupGainDb: 3.5,
        },
      },
      vocal_presence: {
        enabled: true,
        params: { amount: 64, focusFreqHz: 3400, airDb: 2.6 },
      },
      soft_saturation: {
        enabled: true,
        params: {
          mode: 'tanh',
          driveDb: 5.0,
          toneHz: 11000,
          mix: 28,
          outputDb: -0.6,
        },
      },
      limiter: {
        enabled: true,
        params: { ceilingDb: -0.6, inputDriveDb: 1.0, releaseMs: 50 },
      },
    }),
  },
];

// ============================================================================
// 2. BUILT-IN FACTORY EFFECT PRESETS (SINGLE ISOLATED DSP MODULE)
// ============================================================================

export const FACTORY_EFFECT_PRESETS: EffectPreset[] = [
  {
    id: 'fxp_eq_limpieza_vocal',
    name: 'EQ Limpieza Vocal',
    description:
      'Reduce resonancias opacas en 280 Hz y realza inteligibilidad en 3 kHz con aire suave.',
    category: 'effect',
    folder: 'Ecualización',
    tags: ['eq', 'limpieza', 'dialogo'],
    favorite: true,
    isFactory: true,
    createdAt: FACTORY_TS + 100,
    updatedAt: FACTORY_TS + 100,
    schemaVersion: '1.0.0',
    effectType: 'parametric_eq',
    enabled: true,
    moduleParams: {
      b1Enabled: true,
      b1Type: 'lowshelf',
      b1FreqHz: 120,
      b1GainDb: -1.0,
      b1Q: 0.85,
      b2Enabled: true,
      b2Type: 'peaking',
      b2FreqHz: 280,
      b2GainDb: -2.4,
      b2Q: 1.5,
      b3Enabled: true,
      b3Type: 'peaking',
      b3FreqHz: 3000,
      b3GainDb: 2.2,
      b3Q: 1.15,
      b4Enabled: true,
      b4Type: 'highshelf',
      b4FreqHz: 8800,
      b4GainDb: 1.2,
      b4Q: 0.85,
    },
  },
  {
    id: 'fxp_compresion_broadcast',
    name: 'Compresión Broadcast',
    description:
      'Control dinámico uniforme 3,5:1 con rodilla suave y compensación de +3 dB para voz principal.',
    category: 'effect',
    folder: 'Dinámica',
    tags: ['compresor', 'broadcast', 'narracion'],
    favorite: true,
    isFactory: true,
    createdAt: FACTORY_TS + 101,
    updatedAt: FACTORY_TS + 101,
    schemaVersion: '1.0.0',
    effectType: 'compressor',
    enabled: true,
    moduleParams: {
      thresholdDb: -19,
      ratio: 3.5,
      kneeDb: 12,
      attackMs: 10,
      releaseMs: 140,
      makeupGainDb: 3.0,
    },
  },
  {
    id: 'fxp_de_esser_suave',
    name: 'Suavizador de eses',
    description:
      'Suaviza los sonidos de «s» o «ch» fuertes sin apagar el brillo natural de la voz.',
    category: 'effect',
    folder: 'Dinámica',
    tags: ['de-esser', 'sibilancia', 'suave'],
    favorite: false,
    isFactory: true,
    createdAt: FACTORY_TS + 102,
    updatedAt: FACTORY_TS + 102,
    schemaVersion: '1.0.0',
    effectType: 'de_esser',
    enabled: true,
    moduleParams: {
      freqHz: 6500,
      q: 2.8,
      thresholdDb: -25,
      maxReductionDb: 6.5,
    },
  },
  {
    id: 'fxp_reverb_sala_piedra',
    name: 'Reverb Sala de Piedra',
    description:
      'Convolución de cámara de piedra con pre-delay de 24 ms, decaimiento de 1,9 s y amortiguación cálida.',
    category: 'effect',
    folder: 'Espacio',
    tags: ['reverb', 'piedra', 'fantasia'],
    favorite: false,
    isFactory: true,
    createdAt: FACTORY_TS + 103,
    updatedAt: FACTORY_TS + 103,
    schemaVersion: '1.0.0',
    effectType: 'reverb',
    enabled: true,
    moduleParams: {
      preDelayMs: 24,
      decaySec: 1.9,
      dampingHz: 3900,
      roomSize: 64,
      mix: 24,
    },
  },
  {
    id: 'fxp_eco_comunicador',
    name: 'Eco Comunicador',
    description:
      'Retardo corto filtrado (75 ms) para radios tácticas, cascos cerrados y comunicaciones de campo.',
    category: 'effect',
    folder: 'Espacio',
    tags: ['delay', 'radio', 'comunicador'],
    favorite: false,
    isFactory: true,
    createdAt: FACTORY_TS + 104,
    updatedAt: FACTORY_TS + 104,
    schemaVersion: '1.0.0',
    effectType: 'delay',
    enabled: true,
    moduleParams: {
      timeMs: 75,
      feedback: 34,
      lowCutHz: 320,
      highCutHz: 3400,
      mix: 30,
    },
  },
  {
    id: 'fxp_saturacion_calida',
    name: 'Saturación Cálida',
    description:
      'Armónicos pares tipo válvula en mezcla paralela del 32% para añadir densidad sin distorsión agresiva.',
    category: 'effect',
    folder: 'Color',
    tags: ['saturacion', 'valvula', 'calidez'],
    favorite: false,
    isFactory: true,
    createdAt: FACTORY_TS + 105,
    updatedAt: FACTORY_TS + 105,
    schemaVersion: '1.0.0',
    effectType: 'soft_saturation',
    enabled: true,
    moduleParams: {
      mode: 'tube',
      driveDb: 6.5,
      toneHz: 8500,
      mix: 32,
      outputDb: -0.8,
    },
  },
  {
    id: 'fxp_puerta_silencio_estudio',
    name: 'Puerta Silencio Estudio',
    description:
      'Silencia ruido de fondo y respiraciones débiles por debajo de -46 dB con liberación suave.',
    category: 'effect',
    folder: 'Dinámica',
    tags: ['puerta', 'ruido', 'estudio'],
    favorite: false,
    isFactory: true,
    createdAt: FACTORY_TS + 106,
    updatedAt: FACTORY_TS + 106,
    schemaVersion: '1.0.0',
    effectType: 'noise_gate',
    enabled: true,
    moduleParams: {
      thresholdDb: -46,
      attackMs: 4,
      holdMs: 70,
      releaseMs: 140,
      rangeDb: -36,
    },
  },
  {
    id: 'fxp_pitch_grave_4st',
    name: 'Tono grave (-4 st)',
    description:
      'Hace la voz 4 semitonos más grave sin cambiar la velocidad.',
    category: 'effect',
    folder: 'Tiempo y Tono',
    tags: ['pitch', 'grave', 'wsola'],
    favorite: false,
    isFactory: true,
    createdAt: FACTORY_TS + 107,
    updatedAt: FACTORY_TS + 107,
    schemaVersion: '1.0.0',
    effectType: 'pitch_shift',
    enabled: true,
    moduleParams: {
      semitones: -4,
      cents: 0,
    },
  },
];

// ============================================================================
// 3. BUILT-IN FACTORY MASTERING PRESETS (OUTPUT CEILING & WAV EXPORT)
// ============================================================================

export const FACTORY_MASTERING_PRESETS: MasteringPreset[] = [
  {
    id: 'mst_dialogo_videojuego',
    name: 'Diálogo Videojuego (-1 dBFS / 48 kHz)',
    description:
      'Estándar de motores de videojuegos: mono 48 kHz / 16-bit PCM, techo -1,0 dBFS, corte subsónico a 40 Hz y sonoridad objetivo -16 LUFS.',
    category: 'mastering',
    folder: 'Videojuegos',
    tags: ['videojuegos', '48khz', 'mono', 'dialogo'],
    favorite: true,
    isFactory: true,
    createdAt: FACTORY_TS + 200,
    updatedAt: FACTORY_TS + 200,
    schemaVersion: '1.0.0',
    mastering: {
      outputGainDb: 0,
      enableNormalization: true,
      targetPeakDbfs: -1.0,
      targetLoudnessLufs: -16,
      limiterEnabled: true,
      limiterCeilingDb: -1.0,
      limiterDriveDb: 0.5,
      limiterReleaseMs: 65,
      subSonicHighPassHz: 40,
      sampleRate: 48000,
      bitDepth: 16,
      channels: 'mono',
    },
  },
  {
    id: 'mst_estandar_narracion',
    name: 'Estándar Narración (-16 LUFS / -1 dBFS)',
    description:
      'Perfil equilibrado para audiolibros, tutoriales y pódcasts: 44,1 kHz / 16-bit mono, -16 LUFS y techo -1,0 dBFS.',
    category: 'mastering',
    folder: 'Narración',
    tags: ['narracion', 'audiolibro', '44khz', '-16lufs'],
    favorite: true,
    isFactory: true,
    createdAt: FACTORY_TS + 201,
    updatedAt: FACTORY_TS + 201,
    schemaVersion: '1.0.0',
    mastering: {
      outputGainDb: 0,
      enableNormalization: true,
      targetPeakDbfs: -1.0,
      targetLoudnessLufs: -16,
      limiterEnabled: true,
      limiterCeilingDb: -1.0,
      limiterDriveDb: 0,
      limiterReleaseMs: 80,
      subSonicHighPassHz: 35,
      sampleRate: 44100,
      bitDepth: 16,
      channels: 'mono',
    },
  },
  {
    id: 'mst_cinematica_dinamica',
    name: 'Cinemática Dinámica (-14 LUFS)',
    description:
      'Salida estéreo de alta precisión (48 kHz / 32-bit Float) con mayor pegada (-14 LUFS, techo -0,8 dBFS) para escenas con reverb estéreo.',
    category: 'mastering',
    folder: 'Cinematográfico',
    tags: ['cinematica', 'estereo', '32bit', '-14lufs'],
    favorite: false,
    isFactory: true,
    createdAt: FACTORY_TS + 202,
    updatedAt: FACTORY_TS + 202,
    schemaVersion: '1.0.0',
    mastering: {
      outputGainDb: 0.5,
      enableNormalization: true,
      targetPeakDbfs: -0.8,
      targetLoudnessLufs: -14,
      limiterEnabled: true,
      limiterCeilingDb: -0.8,
      limiterDriveDb: 1.5,
      limiterReleaseMs: 60,
      subSonicHighPassHz: 30,
      sampleRate: 48000,
      bitDepth: 32,
      channels: 'stereo',
    },
  },
  {
    id: 'mst_recurso_compacto_rpg',
    name: 'Recurso Compacto RPG (24 kHz Mono)',
    description:
      'Optimizado para novelas visuales y RPG web con peso reducido: 24 kHz / 16-bit mono, HPF a 60 Hz y techo seguro a -1,2 dBFS.',
    category: 'mastering',
    folder: 'Videojuegos',
    tags: ['rpg', '24khz', 'ligero', 'web'],
    favorite: false,
    isFactory: true,
    createdAt: FACTORY_TS + 203,
    updatedAt: FACTORY_TS + 203,
    schemaVersion: '1.0.0',
    mastering: {
      outputGainDb: 0,
      enableNormalization: true,
      targetPeakDbfs: -1.2,
      targetLoudnessLufs: -16,
      limiterEnabled: true,
      limiterCeilingDb: -1.2,
      limiterDriveDb: 0.5,
      limiterReleaseMs: 65,
      subSonicHighPassHz: 60,
      sampleRate: 24000,
      bitDepth: 16,
      channels: 'mono',
    },
  },
];

// ============================================================================
// 4. BUILT-IN FACTORY VOICE PRESETS (NEURAL / TTS IDENTITY WITH DEFERRED BINDING)
// ============================================================================

export const FACTORY_VOICE_PRESETS: VoicePreset[] = [
  {
    id: 'vp_narrador_cronico_kokoro',
    name: 'Narrador Crónico (Kokoro)',
    description:
      'Identidad vocal neural para narración pausada en español (em_santa). Se vincula automáticamente al inicializar Kokoro ONNX.',
    category: 'voice',
    folder: 'Identidades Neuronales',
    tags: ['kokoro', 'narrador', 'espanol', 'diferido'],
    favorite: true,
    isFactory: true,
    createdAt: FACTORY_TS + 300,
    updatedAt: FACTORY_TS + 300,
    schemaVersion: '1.0.0',
    targetProviderId: 'kokoro',
    targetProviderName: 'Kokoro ONNX Local',
    targetVoiceId: 'em_santa',
    targetVoiceName: 'Narrador Profundo (em_santa)',
    targetModelId: 'onnx-community/Kokoro-82M-v1.0-ONNX',
    language: 'es',
    neuralParams: {
      speed: 0.94,
      pitch: 0,
      emotion: 'sereno',
      style: 'Narración documental',
    },
    pendingEngineBinding: true,
    resolvedAt: null,
  },
  {
    id: 'vp_sabia_lyra_kokoro',
    name: 'Sabia Lyra (Kokoro)',
    description:
      'Identidad vocal femenina en español (ef_dora) para personajes serenos o guías. Se restaura automáticamente cuando Kokoro esté disponible.',
    category: 'voice',
    folder: 'Identidades Neuronales',
    tags: ['kokoro', 'femenina', 'espanol', 'diferido'],
    favorite: false,
    isFactory: true,
    createdAt: FACTORY_TS + 301,
    updatedAt: FACTORY_TS + 301,
    schemaVersion: '1.0.0',
    targetProviderId: 'kokoro',
    targetProviderName: 'Kokoro ONNX Local',
    targetVoiceId: 'ef_dora',
    targetVoiceName: 'Estudio Femenino (ef_dora)',
    targetModelId: 'onnx-community/Kokoro-82M-v1.0-ONNX',
    language: 'es',
    neuralParams: {
      speed: 0.98,
      pitch: 0,
      emotion: 'sereno',
      style: 'Calma articulada',
    },
    pendingEngineBinding: true,
    resolvedAt: null,
  },
  {
    id: 'vp_caballero_aldric_local_backend',
    name: 'Caballero Aldric (Backend Local)',
    description:
      'Identidad preparada para servidor TTS externo (/api/v1 en http://127.0.0.1:7860). Conserva los parámetros hasta conectar el backend.',
    category: 'voice',
    folder: 'Servidor Local',
    tags: ['local-backend', 'api', 'heroico', 'diferido'],
    favorite: false,
    isFactory: true,
    createdAt: FACTORY_TS + 302,
    updatedAt: FACTORY_TS + 302,
    schemaVersion: '1.0.0',
    targetProviderId: 'local_backend',
    targetProviderName: 'Servidor TTS Local (HTTP /api/v1)',
    targetVoiceId: 'caballero_aldric',
    targetVoiceName: 'Caballero Aldric',
    targetModelId: 'default',
    language: 'es',
    neuralParams: {
      speed: 0.95,
      pitch: -1,
      emotion: 'heroico',
      style: 'Firme y resonante',
    },
    pendingEngineBinding: true,
    resolvedAt: null,
  },
  {
    id: 'vp_sistema_espanol',
    name: 'Voz del Sistema (Español)',
    description:
      'Identidad de preescucha rápida sin descargas usando el motor Web Speech del navegador en español.',
    category: 'voice',
    folder: 'Sistema',
    tags: ['sistema', 'web-speech', 'rapido'],
    favorite: false,
    isFactory: true,
    createdAt: FACTORY_TS + 303,
    updatedAt: FACTORY_TS + 303,
    schemaVersion: '1.0.0',
    targetProviderId: 'web_speech',
    targetProviderName: 'Voces del Sistema (Web Speech)',
    targetVoiceId: 'default_es',
    targetVoiceName: 'Voz del sistema (es)',
    targetModelId: null,
    language: 'es',
    neuralParams: {
      speed: 1.0,
      pitch: 0,
      emotion: 'neutral',
      style: 'Natural',
    },
    pendingEngineBinding: false,
    resolvedAt: FACTORY_TS + 303,
  },
];

export function createFactoryPresets(): StudioPreset[] {
  return [
    ...FACTORY_PROCESSING_PRESETS,
    ...FACTORY_EFFECT_PRESETS,
    ...FACTORY_MASTERING_PRESETS,
    ...FACTORY_VOICE_PRESETS,
  ].map((p) => structuredClonePreset(p));
}

export function structuredClonePreset<T extends StudioPreset>(preset: T): T {
  if (preset.category === 'processing') {
    return {
      ...preset,
      tags: [...preset.tags],
      chainConfig: {
        version: 1,
        modules: preset.chainConfig.modules.map((m) => ({
          ...m,
          params: { ...m.params },
        })),
      },
    };
  }
  if (preset.category === 'effect') {
    return {
      ...preset,
      tags: [...preset.tags],
      moduleParams: { ...preset.moduleParams },
    };
  }
  if (preset.category === 'mastering') {
    return {
      ...preset,
      tags: [...preset.tags],
      mastering: { ...preset.mastering },
    };
  }
  return {
    ...preset,
    tags: [...preset.tags],
    neuralParams: {
      ...preset.neuralParams,
      extra: preset.neuralParams.extra
        ? { ...preset.neuralParams.extra }
        : undefined,
    },
  };
}
