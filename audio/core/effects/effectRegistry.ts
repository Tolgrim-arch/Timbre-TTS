/**
 * Authoritative Registry of all 15 Voice Designer Effect Modules,
 * Shared DSP Curve / Impulse-Response Generators, and Pluggable Formant Extension Slot.
 */

import type { VoiceDspParams } from '../../../constants';
import { clampNum, dbToLinear } from '../types';
import {
  EffectChainConfig,
  EffectModuleDefinition,
  EffectModuleInstance,
  EffectModuleParams,
  EffectModuleType,
  FormantShiftAlgorithmAdapter,
} from './effectTypes';

// ============================================================================
// PLUGGABLE FORMANT SHIFT EXTENSION REGISTRY (ZERO FAKE FALLBACK)
// ============================================================================

let registeredFormantAdapter: FormantShiftAlgorithmAdapter | null = null;

/**
 * Registers a genuine LPC/WORLD/cepstral formant-shifting processor adapter.
 * Until a real adapter is registered, `formant_shift` stays strictly
 * `availability: 'extension_only'` and non-interactive in the UI.
 */
export function registerFormantShiftAlgorithm(
  adapter: FormantShiftAlgorithmAdapter | null,
): void {
  registeredFormantAdapter = adapter;
}

export function getRegisteredFormantShiftAlgorithm(): FormantShiftAlgorithmAdapter | null {
  return registeredFormantAdapter;
}

// ============================================================================
// ALL 15 MODULAR EFFECT DEFINITIONS
// ============================================================================

export const EFFECT_MODULE_DEFINITIONS: Record<
  EffectModuleType,
  EffectModuleDefinition
> = {
  time_stretch: {
    type: 'time_stretch',
    name: 'Time Stretching',
    shortName: 'Tiempo',
    category: 'time_pitch',
    availability: 'implemented',
    algorithmSummary:
      'Algoritmo PCM WSOLA (Waveform Similarity Overlap-Add) con ventana de Hann y búsqueda de correlación cruzada para modificar la velocidad sin alterar el tono vocal.',
    defaultEnabled: false,
    defaultOrder: 0,
    defaultParams: {
      speedFactor: 1.0, // 0.50 .. 2.00x
    },
  },
  pitch_shift: {
    type: 'pitch_shift',
    name: 'Pitch Shifting',
    shortName: 'Tono',
    category: 'time_pitch',
    availability: 'implemented',
    algorithmSummary:
      'Desplazamiento real de tono independiente de la duración mediante WSOLA + remuestreo cúbico de Hermite de 4 puntos (semitonos y centésimas).',
    defaultEnabled: false,
    defaultOrder: 1,
    defaultParams: {
      semitones: 0, // -12 .. +12 st
      cents: 0, // -50 .. +50 ct
    },
  },
  formant_shift: {
    type: 'formant_shift',
    name: 'Modificación de Formantes',
    shortName: 'Formantes',
    category: 'time_pitch',
    availability: 'extension_only',
    algorithmSummary:
      'Extensión arquitectónica reservada para un vocoder espectral real (LPC / WORLD / cepstral WASM) mediante registerFormantShiftAlgorithm(). No se simula con EQ estático.',
    defaultEnabled: false,
    defaultOrder: 2,
    defaultParams: {
      shiftSemitones: 0,
      preservePitch: true,
    },
  },
  gain: {
    type: 'gain',
    name: 'Ganancia',
    shortName: 'Ganancia',
    category: 'dynamics',
    availability: 'implemented',
    algorithmSummary:
      'Etapa de ganancia lineal en decibelios (GainNode) con inversión real de polaridad de fase (180°).',
    defaultEnabled: true,
    defaultOrder: 3,
    defaultParams: {
      gainDb: 0, // -24 .. +24 dB
      invertPhase: false,
    },
  },
  filters: {
    type: 'filters',
    name: 'Filtros Paso Alto y Paso Bajo',
    shortName: 'HPF / LPF',
    category: 'tone',
    availability: 'implemented',
    algorithmSummary:
      'Filtros Butterworth BiquadFilterNode en cascada (12 o 24 dB/oct) para eliminar subgraves/golpes de micrófono (HPF) y suavizar frecuencias ultraagudas (LPF).',
    defaultEnabled: true,
    defaultOrder: 4,
    defaultParams: {
      hpfEnabled: true,
      hpfFreqHz: 80, // 20 .. 500 Hz
      hpfSlope: 12, // 12 | 24 dB/oct
      hpfQ: 0.71, // 0.5 .. 4.0
      lpfEnabled: false,
      lpfFreqHz: 16000, // 2000 .. 20000 Hz
      lpfSlope: 12, // 12 | 24 dB/oct
      lpfQ: 0.71, // 0.5 .. 4.0
    },
  },
  noise_gate: {
    type: 'noise_gate',
    name: 'Puerta de Ruido',
    shortName: 'Puerta',
    category: 'dynamics',
    availability: 'implemented',
    algorithmSummary:
      'Puerta de ruido con seguidor de envolvente e histéresis en AudioWorklet (y paridad PCM exacta en AudioRenderer) con ataque, retención, liberación y rango de atenuación.',
    defaultEnabled: false,
    defaultOrder: 5,
    defaultParams: {
      thresholdDb: -45, // -80 .. -10 dB
      attackMs: 5, // 1 .. 50 ms
      holdMs: 60, // 10 .. 300 ms
      releaseMs: 140, // 20 .. 500 ms
      rangeDb: -36, // -80 .. 0 dB
    },
  },
  de_esser: {
    type: 'de_esser',
    name: 'De-esser',
    shortName: 'De-esser',
    category: 'dynamics',
    availability: 'implemented',
    algorithmSummary:
      'Reductor dinámico de sibilancia por banda dividida: extrae la banda sibilante con filtro pasa-banda RBJ en cadena lateral (AudioWorklet + PCM offline) y atenúa solo esa banda.',
    defaultEnabled: true,
    defaultOrder: 6,
    defaultParams: {
      freqHz: 6500, // 4000 .. 10000 Hz
      q: 2.8, // 1.0 .. 8.0
      thresholdDb: -24, // -45 .. -5 dB
      maxReductionDb: 7.5, // 0 .. 18 dB
    },
  },
  parametric_eq: {
    type: 'parametric_eq',
    name: 'Ecualizador Paramétrico',
    shortName: 'EQ 4 Bandas',
    category: 'tone',
    availability: 'implemented',
    algorithmSummary:
      'Cadena real de 4 filtros BiquadFilterNode paramétricos (Graves, Medios-Graves, Medios-Agudos, Agudos) con respuesta en frecuencia calculada vía getFrequencyResponse().',
    defaultEnabled: true,
    defaultOrder: 7,
    defaultParams: {
      b1Enabled: true,
      b1Type: 'lowshelf', // 'lowshelf' | 'peaking'
      b1FreqHz: 140,
      b1GainDb: 0,
      b1Q: 0.9,

      b2Enabled: true,
      b2Type: 'peaking',
      b2FreqHz: 420,
      b2GainDb: -1.0,
      b2Q: 1.2,

      b3Enabled: true,
      b3Type: 'peaking',
      b3FreqHz: 2600,
      b3GainDb: 1.5,
      b3Q: 1.1,

      b4Enabled: true,
      b4Type: 'highshelf', // 'highshelf' | 'peaking'
      b4FreqHz: 7500,
      b4GainDb: 1.0,
      b4Q: 0.85,
    },
  },
  compressor: {
    type: 'compressor',
    name: 'Compresor',
    shortName: 'Compresor',
    category: 'dynamics',
    availability: 'implemented',
    algorithmSummary:
      'Compresor dinámico real (DynamicsCompressorNode) con control de umbral, relación, rodilla suave, ataque, liberación, ganancia de compensación y telemetría de reducción en dB.',
    defaultEnabled: true,
    defaultOrder: 8,
    defaultParams: {
      thresholdDb: -18, // -60 .. 0 dB
      ratio: 3.5, // 1 .. 20
      kneeDb: 12, // 0 .. 40 dB
      attackMs: 10, // 1 .. 200 ms
      releaseMs: 140, // 30 .. 1000 ms
      makeupGainDb: 2.0, // 0 .. +24 dB
    },
  },
  vocal_presence: {
    type: 'vocal_presence',
    name: 'Presencia Vocal',
    shortName: 'Presencia',
    category: 'tone',
    availability: 'implemented',
    algorithmSummary:
      'Procesador calibrado de claridad vocal que combina un filtro peaking enfocado en inteligibilidad (2,2–5,5 kHz) con una estantería de aire de agudos.',
    defaultEnabled: true,
    defaultOrder: 9,
    defaultParams: {
      amount: 45, // 0 .. 100 %
      focusFreqHz: 3200, // 2200 .. 5500 Hz
      airDb: 1.5, // 0 .. 9 dB
    },
  },
  warmth: {
    type: 'warmth',
    name: 'Calidez',
    shortName: 'Calidez',
    category: 'color',
    availability: 'implemented',
    algorithmSummary:
      'Realce de cuerpo analógico mediante filtro low-shelf calibrado (110–320 Hz) combinado con saturación sutil de armónicos pares en WaveShaperNode.',
    defaultEnabled: true,
    defaultOrder: 10,
    defaultParams: {
      amount: 35, // 0 .. 100 %
      bodyFreqHz: 195, // 110 .. 320 Hz
      harmonicDrive: 22, // 0 .. 100 %
    },
  },
  soft_saturation: {
    type: 'soft_saturation',
    name: 'Saturación Suave',
    shortName: 'Saturación',
    category: 'color',
    availability: 'implemented',
    algorithmSummary:
      'WaveShaperNode con sobremuestreo 4x seleccionable (tanh, cúbica, válvula), filtro tonal pasa-bajos, mezcla paralela wet/dry y nivel de salida.',
    defaultEnabled: false,
    defaultOrder: 11,
    defaultParams: {
      mode: 'tanh', // 'tanh' | 'cubic' | 'tube'
      driveDb: 6, // 0 .. 24 dB
      toneHz: 9500, // 2000 .. 18000 Hz
      mix: 40, // 0 .. 100 %
      outputDb: -1.0, // -12 .. +6 dB
    },
  },
  delay: {
    type: 'delay',
    name: 'Delay',
    shortName: 'Delay',
    category: 'space',
    availability: 'implemented',
    algorithmSummary:
      'Línea de retardo real (DelayNode) con lazo de realimentación filtrado (corte de graves y agudos en bucle) y mezcla paralela wet/dry.',
    defaultEnabled: false,
    defaultOrder: 12,
    defaultParams: {
      timeMs: 240, // 10 .. 1000 ms
      feedback: 28, // 0 .. 85 %
      lowCutHz: 180, // 40 .. 800 Hz
      highCutHz: 4800, // 1200 .. 16000 Hz
      mix: 22, // 0 .. 100 %
    },
  },
  reverb: {
    type: 'reverb',
    name: 'Reverberación',
    shortName: 'Reverb',
    category: 'space',
    availability: 'implemented',
    algorithmSummary:
      'Convolución estéreo real (ConvolverNode) con síntesis algorítmica de respuesta al impulso en caché, pre-delay dedicado (DelayNode), decaimiento, amortiguación y tamaño de sala.',
    defaultEnabled: false,
    defaultOrder: 13,
    defaultParams: {
      preDelayMs: 18, // 0 .. 120 ms
      decaySec: 1.35, // 0.2 .. 6.0 s
      dampingHz: 5800, // 1000 .. 14000 Hz
      roomSize: 48, // 0 .. 100 %
      mix: 20, // 0 .. 100 %
    },
  },
  limiter: {
    type: 'limiter',
    name: 'Limitador',
    shortName: 'Limitador',
    category: 'dynamics',
    availability: 'implemented',
    algorithmSummary:
      'Limitador brickwall de seguridad con empuje de entrada, DynamicsCompressorNode rápido y guarda de techo real en AudioWorklet (y PCM offline) con telemetría de reducción.',
    defaultEnabled: true,
    defaultOrder: 14,
    defaultParams: {
      ceilingDb: -0.5, // -6.0 .. -0.1 dBFS
      inputDriveDb: 0, // 0 .. +12 dB
      releaseMs: 65, // 10 .. 300 ms
    },
  },
};

export const EFFECT_MODULE_TYPES_ORDER: EffectModuleType[] = [
  'time_stretch',
  'pitch_shift',
  'formant_shift',
  'gain',
  'filters',
  'noise_gate',
  'de_esser',
  'parametric_eq',
  'compressor',
  'vocal_presence',
  'warmth',
  'soft_saturation',
  'delay',
  'reverb',
  'limiter',
];

export function createModuleInstance(
  type: EffectModuleType,
  overrides?: Partial<EffectModuleInstance>,
): EffectModuleInstance {
  const def = EFFECT_MODULE_DEFINITIONS[type];
  const hasRealFormant =
    type === 'formant_shift' && registeredFormantAdapter !== null;
  const availability = hasRealFormant ? 'implemented' : def.availability;

  return {
    id: overrides?.id ?? `fx_${type}`,
    type,
    name: def.name,
    category: def.category,
    enabled:
      availability === 'extension_only'
        ? false
        : typeof overrides?.enabled === 'boolean'
          ? overrides.enabled
          : def.defaultEnabled,
    order:
      typeof overrides?.order === 'number'
        ? overrides.order
        : def.defaultOrder,
    availability,
    algorithmSummary: hasRealFormant && registeredFormantAdapter
      ? `${registeredFormantAdapter.name}: ${registeredFormantAdapter.description}`
      : def.algorithmSummary,
    params: {
      ...def.defaultParams,
      ...(overrides?.params ?? {}),
    },
  };
}

export function createDefaultEffectChainConfig(): EffectChainConfig {
  return {
    version: 1,
    modules: EFFECT_MODULE_TYPES_ORDER.map((type, idx) =>
      createModuleInstance(type, { order: idx }),
    ),
  };
}

export function cloneEffectChainConfig(
  cfg: EffectChainConfig,
): EffectChainConfig {
  return {
    version: 1,
    modules: cfg.modules
      .map((m) => ({
        ...m,
        params: { ...m.params },
      }))
      .sort((a, b) => a.order - b.order)
      .map((m, idx) => ({ ...m, order: idx })),
  };
}

export function getSortedModules(
  cfg: EffectChainConfig,
): EffectModuleInstance[] {
  return [...cfg.modules].sort((a, b) => a.order - b.order);
}

export function getModuleByType(
  cfg: EffectChainConfig,
  type: EffectModuleType,
): EffectModuleInstance | undefined {
  return cfg.modules.find((m) => m.type === type);
}

export function resetSingleModuleInChain(
  cfg: EffectChainConfig,
  moduleId: string,
): EffectChainConfig {
  return {
    version: 1,
    modules: cfg.modules.map((m) => {
      if (m.id !== moduleId) return { ...m, params: { ...m.params } };
      const def = EFFECT_MODULE_DEFINITIONS[m.type];
      return {
        ...m,
        params: { ...def.defaultParams },
      };
    }),
  };
}

export function reorderModulesInChain(
  cfg: EffectChainConfig,
  fromIndex: number,
  toIndex: number,
): EffectChainConfig {
  const sorted = getSortedModules(cfg);
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= sorted.length ||
    toIndex >= sorted.length
  ) {
    return cfg;
  }
  const next = sorted.map((m) => ({ ...m, params: { ...m.params } }));
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return {
    version: 1,
    modules: next.map((m, idx) => ({ ...m, order: idx })),
  };
}

export function sanitizeEffectChainConfig(raw: unknown): EffectChainConfig {
  const base = createDefaultEffectChainConfig();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as { modules?: unknown };
  if (!Array.isArray(obj.modules)) return base;

  const byType = new Map<EffectModuleType, EffectModuleInstance>();
  for (const item of obj.modules) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<EffectModuleInstance>;
    if (
      typeof rec.type !== 'string' ||
      !(rec.type in EFFECT_MODULE_DEFINITIONS)
    ) {
      continue;
    }
    const type = rec.type as EffectModuleType;
    const def = EFFECT_MODULE_DEFINITIONS[type];
    const cleanParams: EffectModuleParams = { ...def.defaultParams };
    if (rec.params && typeof rec.params === 'object') {
      for (const [k, defaultVal] of Object.entries(def.defaultParams)) {
        const candidate = (rec.params as Record<string, unknown>)[k];
        if (typeof defaultVal === 'number' && typeof candidate === 'number' && Number.isFinite(candidate)) {
          cleanParams[k] = candidate;
        } else if (typeof defaultVal === 'boolean' && typeof candidate === 'boolean') {
          cleanParams[k] = candidate;
        } else if (typeof defaultVal === 'string' && typeof candidate === 'string') {
          cleanParams[k] = candidate;
        }
      }
    }
    byType.set(
      type,
      createModuleInstance(type, {
        id: typeof rec.id === 'string' && rec.id.trim() ? rec.id : `fx_${type}`,
        enabled: typeof rec.enabled === 'boolean' ? rec.enabled : def.defaultEnabled,
        order: typeof rec.order === 'number' && Number.isFinite(rec.order) ? rec.order : def.defaultOrder,
        params: cleanParams,
      }),
    );
  }

  // Ensure all 15 registered modules exist (future-proof forward compatibility)
  const merged: EffectModuleInstance[] = [];
  let maxOrder = -1;
  for (const inst of byType.values()) {
    if (inst.order > maxOrder) maxOrder = inst.order;
    merged.push(inst);
  }
  for (const type of EFFECT_MODULE_TYPES_ORDER) {
    if (!byType.has(type)) {
      maxOrder += 1;
      merged.push(createModuleInstance(type, { order: maxOrder }));
    }
  }

  merged.sort((a, b) => a.order - b.order);
  return {
    version: 1,
    modules: merged.map((m, idx) => ({ ...m, order: idx })),
  };
}

/**
 * Converts legacy `VoiceDspParams` (used by built-in presets & quick Inspector)
 * into a full modular 15-stage `EffectChainConfig` without faking formant shifting.
 */
export function legacyDspToEffectChainConfig(
  dsp: VoiceDspParams,
): EffectChainConfig {
  if (dsp.effectChain && Array.isArray(dsp.effectChain.modules)) {
    return sanitizeEffectChainConfig(dsp.effectChain);
  }

  const base = createDefaultEffectChainConfig();
  const map = new Map<EffectModuleType, EffectModuleInstance>(
    base.modules.map((m) => [m.type, m]),
  );

  // Time Stretch
  const ts = map.get('time_stretch')!;
  const rate = clampNum(dsp.rate, 0.5, 2.0);
  ts.enabled = Math.abs(rate - 1.0) >= 0.01;
  ts.params.speedFactor = Number(rate.toFixed(2));

  // Pitch Shift
  const ps = map.get('pitch_shift')!;
  const pitchSt = clampNum(dsp.pitchSemitones, -12, 12);
  ps.enabled = Math.abs(pitchSt) >= 0.05;
  ps.params.semitones = Number(pitchSt.toFixed(1));
  ps.params.cents = 0;

  // Formant Shift: ALWAYS extension_only unless a real adapter is registered (never faked!)
  const fs = map.get('formant_shift')!;
  fs.enabled = false;

  // Gain
  const g = map.get('gain')!;
  g.enabled = true;
  g.params.gainDb = clampNum(dsp.gainDb, -24, 24);
  g.params.invertPhase = false;

  // Filters (HPF/LPF)
  const flt = map.get('filters')!;
  flt.enabled = Boolean(dsp.fxEq || dsp.fxRadio);
  flt.params.hpfEnabled = true;
  flt.params.hpfFreqHz = dsp.fxRadio ? 340 : 85;
  flt.params.hpfSlope = dsp.fxRadio ? 24 : 12;
  flt.params.lpfEnabled = Boolean(dsp.fxRadio);
  flt.params.lpfFreqHz = dsp.fxRadio ? 3400 : 16500;
  flt.params.lpfSlope = dsp.fxRadio ? 24 : 12;

  // De-esser
  const de = map.get('de_esser')!;
  de.enabled = Boolean(dsp.fxDeEsser);

  // Parametric EQ
  const eq = map.get('parametric_eq')!;
  eq.enabled = Boolean(dsp.fxEq || dsp.fxRadio);
  if (dsp.fxRadio) {
    eq.params.b3FreqHz = 1600;
    eq.params.b3GainDb = 5.0;
    eq.params.b3Q = 1.6;
  }

  // Compressor
  const comp = map.get('compressor')!;
  const compNorm = clampNum(dsp.compression, 0, 100) / 100;
  comp.enabled = Boolean(dsp.fxCompressor) && compNorm > 0.01;
  comp.params.thresholdDb = Number((-10 - compNorm * 24).toFixed(1));
  comp.params.ratio = Number((1.6 + compNorm * 6.4).toFixed(1));
  comp.params.makeupGainDb = Number((compNorm * 4.5).toFixed(1));

  // Vocal Presence
  const pres = map.get('vocal_presence')!;
  const presAmt = clampNum(dsp.presence, 0, 100);
  pres.enabled = presAmt > 2;
  pres.params.amount = Math.round(presAmt);
  pres.params.airDb = Number(((presAmt / 100) * 3.5).toFixed(1));

  // Warmth
  const warm = map.get('warmth')!;
  const warmAmt = clampNum(dsp.warmth, 0, 100);
  warm.enabled = warmAmt > 2;
  warm.params.amount = Math.round(warmAmt);
  warm.params.harmonicDrive = Math.round(warmAmt * 0.55);

  // Soft Saturation (if Radio or Robotic preset flags were active)
  const sat = map.get('soft_saturation')!;
  sat.enabled = Boolean(dsp.fxRadio || dsp.fxRobotic);
  if (sat.enabled) {
    sat.params.mode = dsp.fxRobotic ? 'cubic' : 'tube';
    sat.params.driveDb = dsp.fxRobotic ? 12 : 8;
    sat.params.mix = dsp.fxRobotic ? 65 : 48;
  }

  // Delay (metallic slapback when legacy fxRobotic is active)
  const dly = map.get('delay')!;
  dly.enabled = Boolean(dsp.fxRobotic);
  if (dly.enabled) {
    dly.params.timeMs = 18;
    dly.params.feedback = 54;
    dly.params.mix = 42;
  }

  // Reverb
  const rev = map.get('reverb')!;
  rev.enabled = Boolean(dsp.fxReverb);
  rev.params.mix = Math.round(clampNum(dsp.reverbMix, 0.05, 0.85) * 100);

  return base;
}

/**
 * Keeps quick-summary `VoiceDspParams` properties synchronized with the authoritative `EffectChainConfig`.
 */
export function syncLegacyDspFromEffectChain(
  chain: EffectChainConfig,
  base: VoiceDspParams,
): VoiceDspParams {
  const ts = getModuleByType(chain, 'time_stretch');
  const ps = getModuleByType(chain, 'pitch_shift');
  const g = getModuleByType(chain, 'gain');
  const flt = getModuleByType(chain, 'filters');
  const eq = getModuleByType(chain, 'parametric_eq');
  const de = getModuleByType(chain, 'de_esser');
  const comp = getModuleByType(chain, 'compressor');
  const pres = getModuleByType(chain, 'vocal_presence');
  const warm = getModuleByType(chain, 'warmth');
  const rev = getModuleByType(chain, 'reverb');

  const rate =
    ts && ts.enabled
      ? clampNum(Number(ts.params.speedFactor) || 1, 0.5, 2.0)
      : 1.0;
  const pitchSemitones =
    ps && ps.enabled
      ? clampNum(
          (Number(ps.params.semitones) || 0) + (Number(ps.params.cents) || 0) / 100,
          -12,
          12,
        )
      : 0;

  return {
    ...base,
    rate,
    pitchSemitones,
    formantRatio: 1.0,
    warmth: warm && warm.enabled ? clampNum(Number(warm.params.amount) || 0, 0, 100) : 0,
    presence: pres && pres.enabled ? clampNum(Number(pres.params.amount) || 0, 0, 100) : 0,
    compression:
      comp && comp.enabled
        ? clampNum(Math.round(((-Number(comp.params.thresholdDb) - 6) / 36) * 100), 5, 100)
        : 0,
    gainDb: g && g.enabled ? clampNum(Number(g.params.gainDb) || 0, -24, 24) : 0,
    reverbMix:
      rev && rev.enabled
        ? clampNum((Number(rev.params.mix) || 0) / 100, 0, 0.85)
        : 0,
    fxEq: Boolean((eq && eq.enabled) || (flt && flt.enabled)),
    fxCompressor: Boolean(comp && comp.enabled),
    fxDeEsser: Boolean(de && de.enabled),
    fxReverb: Boolean(rev && rev.enabled),
    effectChain: cloneEffectChainConfig(chain),
  };
}

/**
 * Returns a deterministic structural signature of the real-time module order
 * (including enabled flags) for parity summaries and offline checks.
 */
export function getEffectChainOrderSignature(cfg: EffectChainConfig): string {
  return getSortedModules(cfg)
    .filter(
      (m) =>
        m.availability === 'implemented' &&
        m.type !== 'time_stretch' &&
        m.type !== 'pitch_shift' &&
        m.type !== 'formant_shift',
    )
    .map((m) => `${m.type}:${m.enabled ? 1 : 0}`)
    .join('|');
}

/**
 * Returns ONLY the module sequence order (excluding enabled/bypass flags)
 * so live `EffectsChain` NEVER tears down or disconnects AudioNodes when
 * toggling individual module bypass — only when the user genuinely reorders stages.
 */
export function getEffectChainRoutingOrderSignature(
  cfg: EffectChainConfig,
): string {
  return getSortedModules(cfg)
    .filter(
      (m) =>
        m.availability === 'implemented' &&
        m.type !== 'time_stretch' &&
        m.type !== 'pitch_shift' &&
        m.type !== 'formant_shift',
    )
    .map((m) => m.type)
    .join('|');
}

/**
 * Returns a deterministic cache signature for offline-prepared Time/Pitch PCM modules.
 */
export function getTimePitchSignature(
  cfg: EffectChainConfig,
  bypass: boolean,
): string {
  if (bypass) return 'bypass';
  const parts: string[] = [];
  for (const mod of getSortedModules(cfg)) {
    if (!mod.enabled || mod.availability !== 'implemented') continue;
    if (mod.type === 'time_stretch') {
      const spd = clampNum(Number(mod.params.speedFactor) || 1, 0.5, 2.0);
      if (Math.abs(spd - 1.0) >= 0.004) {
        parts.push(`ts:${spd.toFixed(3)}`);
      }
    } else if (mod.type === 'pitch_shift') {
      const st = clampNum(Number(mod.params.semitones) || 0, -12, 12);
      const ct = clampNum(Number(mod.params.cents) || 0, -50, 50);
      if (Math.abs(st) >= 0.02 || Math.abs(ct) >= 1) {
        parts.push(`ps:${st.toFixed(2)}:${ct.toFixed(0)}`);
      }
    } else if (mod.type === 'formant_shift' && registeredFormantAdapter) {
      const fst = Number(mod.params.shiftSemitones) || 0;
      if (Math.abs(fst) >= 0.02) {
        parts.push(`fs:${registeredFormantAdapter.id}:${fst.toFixed(2)}`);
      }
    }
  }
  return parts.length === 0 ? 'identity' : parts.join('|');
}

// ============================================================================
// SHARED REAL MATHEMATICAL WAVESHAPER & STEREO REVERB IR GENERATORS
// ============================================================================

export type SaturationMode = 'tanh' | 'cubic' | 'tube';

/**
 * Generates the exact mathematical transfer curve for `WaveShaperNode` AND
 * `SaturationCurveGraph.tsx` (100% shared source of truth).
 */
export function evaluateSaturationSample(
  x: number,
  mode: SaturationMode,
  driveDb: number,
): number {
  const driveGain = dbToLinear(clampNum(driveDb, 0, 24));
  const u = x * driveGain;

  if (mode === 'cubic') {
    // Soft cubic polynomial clipper: f(u) = (3/2)*u - (1/2)*u^3 for |u| <= 1
    const c = clampNum(u * 0.68, -1.5, 1.5);
    const norm = 1.0;
    const raw =
      Math.abs(c) >= 1.5 ? Math.sign(c) : (c - (c * c * c) / 6.75) * (1 / 1.0);
    return clampNum(raw / norm, -1, 1);
  }

  if (mode === 'tube') {
    // Asymmetric triode-inspired even+odd harmonic transfer curve (DC-compensated at x=0)
    const bias = 0.14 * Math.min(1, driveDb / 18);
    const k = Math.max(0.6, driveGain * 0.85);
    const zeroVal = Math.tanh(bias * k);
    const posMax = Math.tanh((1 + bias) * k) - zeroVal;
    const negMax = Math.abs(Math.tanh((-1 + bias) * k) - zeroVal);
    const norm = Math.max(0.1, Math.max(posMax, negMax));
    const shaped = (Math.tanh((x + bias) * k) - zeroVal) / norm;
    // Add subtle 2nd harmonic asymmetry
    return clampNum(shaped, -1, 1);
  }

  // Classic symmetric hyperbolic tangent soft clipper
  const k = Math.max(0.5, driveGain * 0.9);
  const norm = Math.tanh(k);
  return norm > 1e-4 ? Math.tanh(x * k) / norm : x;
}

export function buildWaveshaperCurve(
  mode: SaturationMode,
  driveDb: number,
  samples = 512,
): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  for (let i = 0; i < samples; i++) {
    const x = (i / (samples - 1)) * 2 - 1;
    curve[i] = evaluateSaturationSample(x, mode, driveDb);
  }
  return curve;
}

export function buildIdentityWaveshaperCurve(): Float32Array<ArrayBuffer> {
  const n = 64;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i++) {
    curve[i] = (i / (n - 1)) * 2 - 1;
  }
  return curve;
}

/**
 * Generates a subtle even-harmonic warmth waveshaper curve (triode-style 2nd harmonic).
 */
export function buildWarmthHarmonicCurve(
  harmonicDrivePct: number,
): Float32Array<ArrayBuffer> {
  const pct = clampNum(harmonicDrivePct, 0, 100) / 100;
  if (pct <= 0.01) return buildIdentityWaveshaperCurve();
  const n = 256;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  const drive = 1 + pct * 2.1;
  const asym = 0.08 * pct;
  const zeroOff = Math.tanh(asym * drive);
  const norm = Math.max(0.2, Math.tanh((1 + asym) * drive) - zeroOff);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const sat = (Math.tanh((x + asym) * drive) - zeroOff) / norm;
    curve[i] = clampNum(x * (1 - pct * 0.45) + sat * (pct * 0.45), -1, 1);
  }
  return curve;
}

// ============================================================================
// CACHED ALGORITHMIC STEREO IMPULSE RESPONSE GENERATOR FOR REVERB
// ============================================================================

const stereoIrCache = new Map<string, Float32Array[]>();
const MAX_IR_CACHE_ENTRIES = 24;

/**
 * Synthesizes a deterministic algorithmic stereo room impulse response into cached
 * Float32Array channels, parameterized by `decaySec`, `dampingHz`, and `roomSizePct`.
 */
export function getOrGenerateParametricStereoIr(
  sampleRate: number,
  decaySec: number,
  dampingHz: number,
  roomSizePct: number,
): Float32Array[] {
  const sr = Math.max(8000, Math.round(sampleRate));
  const decay = Number(clampNum(decaySec, 0.2, 6.0).toFixed(2));
  const damp = Math.round(clampNum(dampingHz, 1000, 14000) / 250) * 250;
  const room = Math.round(clampNum(roomSizePct, 0, 100) / 5) * 5;
  const key = `${sr}|${decay}|${damp}|${room}`;

  const cached = stereoIrCache.get(key);
  if (cached) return cached;

  const irLen = Math.max(1024, Math.min(sr * 6, Math.floor(sr * decay)));
  const left = new Float32Array(irLen);
  const right = new Float32Array(irLen);

  // One-pole lowpass damping coefficient inside the diffuse tail
  const rc = 1 / (2 * Math.PI * damp);
  const dt = 1 / sr;
  const lpAlpha = dt / (rc + dt);

  const roomScale = 0.45 + (room / 100) * 1.15;
  const earlyTapsSec = [0.008, 0.014, 0.022, 0.031, 0.044, 0.059].map(
    (t) => t * roomScale,
  );

  let seedL = 4219 + room * 17;
  let seedR = 9187 + room * 31;
  let lpL = 0;
  let lpR = 0;

  // RT60 exponential decay constant: -60 dB at t = decaySec
  const decayRate = 6.907755 / Math.max(0.15, decay);

  for (let i = 0; i < irLen; i++) {
    seedL = (seedL * 16807) % 2147483647;
    seedR = (seedR * 48271) % 2147483647;
    const whiteL = (seedL / 2147483647) * 2 - 1;
    const whiteR = (seedR / 2147483647) * 2 - 1;

    // Apply frequency damping
    lpL += lpAlpha * (whiteL - lpL);
    lpR += lpAlpha * (whiteR - lpR);

    const tSec = i / sr;
    // Slight fade-in over first 12 ms for smooth early-to-late blend
    const buildUp = Math.min(1, tSec / 0.012);
    const env = Math.exp(-decayRate * tSec) * buildUp * 0.36;

    // Cross-blend stereo width scaled by room size
    const width = 0.55 + (room / 100) * 0.45;
    left[i] = (lpL * width + lpR * (1 - width)) * env;
    right[i] = (lpR * width + lpL * (1 - width)) * env;
  }

  for (let tIdx = 0; tIdx < earlyTapsSec.length; tIdx++) {
    const pos = Math.floor(earlyTapsSec[tIdx] * sr);
    const amp = 0.24 / (tIdx + 1);
    if (pos < irLen) {
      left[pos] += amp;
      const offsetR = pos + Math.max(7, Math.floor(sr * 0.0007 * (tIdx + 1)));
      if (offsetR < irLen) {
        right[offsetR] += amp * 0.92;
      }
    }
  }

  const pair = [left, right];
  if (stereoIrCache.size >= MAX_IR_CACHE_ENTRIES) {
    const oldest = stereoIrCache.keys().next().value;
    if (typeof oldest === 'string') stereoIrCache.delete(oldest);
  }
  stereoIrCache.set(key, pair);
  return pair;
}
