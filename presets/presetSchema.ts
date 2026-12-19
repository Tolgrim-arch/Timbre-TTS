import {
  EFFECT_MODULE_DEFINITIONS,
  EffectModuleParams,
  EffectModuleType,
  sanitizeEffectChainConfig,
} from '../audio/core/effects';
import type { EmotionTone } from '../constants';
import {
  DEFAULT_MASTERING_CONFIG,
  EffectPreset,
  MasteringConfig,
  MasteringPreset,
  PresetCategory,
  ProcessingPreset,
  StudioPreset,
  VoiceNeuralParams,
  VoicePreset,
} from './presetTypes';

export const PRESET_BUNDLE_FORMAT = 'voiceforge-studio-presets';
export const PRESET_SCHEMA_VERSION = '1.0.0';
export const PRESET_APP_VERSION = '6.5.0';

export interface PresetBundleEnvelope {
  format: typeof PRESET_BUNDLE_FORMAT;
  schemaVersion: typeof PRESET_SCHEMA_VERSION;
  exportedAt: string;
  appVersion: string;
  presets: StudioPreset[];
}

export interface PresetValidationReport {
  valid: boolean;
  errors: string[];
  warnings: string[];
  presets: StudioPreset[];
  skippedCount: number;
  sourceSchemaVersion?: string;
}

const VALID_CATEGORIES = new Set<PresetCategory>([
  'voice',
  'effect',
  'processing',
  'mastering',
]);

const VALID_EMOTIONS = new Set<EmotionTone>([
  'neutral',
  'heroico',
  'sereno',
  'urgente',
  'festivo',
  'susurro',
]);

function clampNumber(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().slice(0, 32);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
    if (out.length >= 16) break;
  }
  return out;
}

export function sanitizeMasteringConfig(raw: unknown): MasteringConfig {
  const obj =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const srRaw = Number(obj.sampleRate);
  const sampleRate: 24000 | 44100 | 48000 =
    srRaw === 24000 || srRaw === 44100 || srRaw === 48000
      ? srRaw
      : DEFAULT_MASTERING_CONFIG.sampleRate;
  const bitRaw = Number(obj.bitDepth);
  const bitDepth: 16 | 32 =
    bitRaw === 32 ? 32 : 16;
  const channels: 'mono' | 'stereo' =
    obj.channels === 'stereo' ? 'stereo' : 'mono';
  const rawHpf = clampNumber(
    obj.subSonicHighPassHz,
    0,
    120,
    DEFAULT_MASTERING_CONFIG.subSonicHighPassHz,
  );
  const subSonicHighPassHz = rawHpf > 0 && rawHpf < 20 ? 20 : Math.round(rawHpf);

  return {
    outputGainDb: Number(
      clampNumber(obj.outputGainDb, -12, 12, DEFAULT_MASTERING_CONFIG.outputGainDb).toFixed(1),
    ),
    enableNormalization:
      typeof obj.enableNormalization === 'boolean'
        ? obj.enableNormalization
        : DEFAULT_MASTERING_CONFIG.enableNormalization,
    targetPeakDbfs: Number(
      clampNumber(
        obj.targetPeakDbfs,
        -6,
        -0.1,
        DEFAULT_MASTERING_CONFIG.targetPeakDbfs,
      ).toFixed(1),
    ),
    targetLoudnessLufs: Number(
      clampNumber(
        obj.targetLoudnessLufs,
        -24,
        -8,
        DEFAULT_MASTERING_CONFIG.targetLoudnessLufs,
      ).toFixed(1),
    ),
    limiterEnabled:
      typeof obj.limiterEnabled === 'boolean'
        ? obj.limiterEnabled
        : DEFAULT_MASTERING_CONFIG.limiterEnabled,
    limiterCeilingDb: Number(
      clampNumber(
        obj.limiterCeilingDb,
        -6,
        -0.1,
        DEFAULT_MASTERING_CONFIG.limiterCeilingDb,
      ).toFixed(1),
    ),
    limiterDriveDb: Number(
      clampNumber(
        obj.limiterDriveDb,
        0,
        12,
        DEFAULT_MASTERING_CONFIG.limiterDriveDb,
      ).toFixed(1),
    ),
    limiterReleaseMs: Math.round(
      clampNumber(
        obj.limiterReleaseMs,
        10,
        300,
        DEFAULT_MASTERING_CONFIG.limiterReleaseMs,
      ),
    ),
    subSonicHighPassHz,
    sampleRate,
    bitDepth,
    channels,
  };
}

function sanitizeNeuralParams(raw: unknown): VoiceNeuralParams {
  const obj =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out: VoiceNeuralParams = {};
  if (obj.speed !== undefined) {
    out.speed = Number(clampNumber(obj.speed, 0.5, 2.0, 1.0).toFixed(2));
  }
  if (obj.pitch !== undefined) {
    out.pitch = Number(clampNumber(obj.pitch, -12, 12, 0).toFixed(1));
  }
  if (typeof obj.style === 'string' && obj.style.trim()) {
    out.style = obj.style.trim().slice(0, 80);
  }
  if (
    typeof obj.emotion === 'string' &&
    VALID_EMOTIONS.has(obj.emotion as EmotionTone)
  ) {
    out.emotion = obj.emotion as EmotionTone;
  }
  if (typeof obj.seed === 'number' && Number.isFinite(obj.seed)) {
    out.seed = Math.max(0, Math.round(obj.seed));
  }
  if (obj.extra && typeof obj.extra === 'object' && !Array.isArray(obj.extra)) {
    out.extra = { ...(obj.extra as Record<string, unknown>) };
  }
  return out;
}

export function sanitizeStudioPreset(
  raw: unknown,
  warnings?: string[],
): { preset: StudioPreset | null; error?: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { preset: null, error: 'Entrada de preajuste no es un objeto JSON válido.' };
  }
  const obj = raw as Record<string, unknown>;
  const category = obj.category;
  if (
    typeof category !== 'string' ||
    !VALID_CATEGORIES.has(category as PresetCategory)
  ) {
    return {
      preset: null,
      error: `Categoría inválida «${String(category)}» (se esperaba voice | effect | processing | mastering).`,
    };
  }

  const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 80) : '';
  if (!name) {
    return { preset: null, error: 'Falta el campo obligatorio «name».' };
  }

  const now = Date.now();
  const id =
    typeof obj.id === 'string' && obj.id.trim()
      ? obj.id.trim().slice(0, 96)
      : `preset_${category}_${now}_${Math.random().toString(36).slice(2, 6)}`;
  const description =
    typeof obj.description === 'string' ? obj.description.trim().slice(0, 320) : '';
  const folder =
    typeof obj.folder === 'string' && obj.folder.trim()
      ? obj.folder.trim().slice(0, 48)
      : 'General';
  const tags = sanitizeTags(obj.tags);
  const favorite = Boolean(obj.favorite);
  const isFactory = Boolean(obj.isFactory);
  const createdAt =
    typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt)
      ? obj.createdAt
      : now;
  const updatedAt =
    typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt)
      ? obj.updatedAt
      : now;

  const base = {
    id,
    name,
    description,
    folder,
    tags,
    favorite,
    isFactory,
    createdAt,
    updatedAt,
    schemaVersion: PRESET_SCHEMA_VERSION,
  } as const;

  if (category === 'voice') {
    const targetProviderId =
      typeof obj.targetProviderId === 'string' && obj.targetProviderId.trim()
        ? obj.targetProviderId.trim().slice(0, 64)
        : '';
    const targetVoiceId =
      typeof obj.targetVoiceId === 'string' && obj.targetVoiceId.trim()
        ? obj.targetVoiceId.trim().slice(0, 96)
        : '';
    if (!targetProviderId || !targetVoiceId) {
      return {
        preset: null,
        error: `Preajuste de voz «${name}» requiere «targetProviderId» y «targetVoiceId».`,
      };
    }
    const voicePreset: VoicePreset = {
      ...base,
      category: 'voice',
      targetProviderId,
      targetProviderName:
        typeof obj.targetProviderName === 'string' && obj.targetProviderName.trim()
          ? obj.targetProviderName.trim().slice(0, 80)
          : targetProviderId,
      targetVoiceId,
      targetVoiceName:
        typeof obj.targetVoiceName === 'string' && obj.targetVoiceName.trim()
          ? obj.targetVoiceName.trim().slice(0, 96)
          : targetVoiceId,
      targetModelId:
        typeof obj.targetModelId === 'string' && obj.targetModelId.trim()
          ? obj.targetModelId.trim().slice(0, 128)
          : null,
      language:
        typeof obj.language === 'string' && obj.language.trim()
          ? obj.language.trim().slice(0, 24)
          : null,
      neuralParams: sanitizeNeuralParams(obj.neuralParams),
      pendingEngineBinding:
        typeof obj.pendingEngineBinding === 'boolean'
          ? obj.pendingEngineBinding
          : true,
      resolvedAt:
        typeof obj.resolvedAt === 'number' && Number.isFinite(obj.resolvedAt)
          ? obj.resolvedAt
          : null,
    };
    return { preset: voicePreset };
  }

  if (category === 'effect') {
    const effType = obj.effectType;
    if (
      typeof effType !== 'string' ||
      !(effType in EFFECT_MODULE_DEFINITIONS)
    ) {
      return {
        preset: null,
        error: `Preajuste de efecto «${name}» contiene un «effectType» desconocido («${String(effType)}»).`,
      };
    }
    const typedEff = effType as EffectModuleType;
    if (typedEff === 'formant_shift') {
      warnings?.push(
        `«${name}»: el módulo «Modificación de Formantes» es solo extensión arquitectónica y permanece deshabilitado.`,
      );
    }
    const def = EFFECT_MODULE_DEFINITIONS[typedEff];
    const cleanParams: EffectModuleParams = { ...def.defaultParams };
    if (obj.moduleParams && typeof obj.moduleParams === 'object') {
      const rawParams = obj.moduleParams as Record<string, unknown>;
      for (const [k, defVal] of Object.entries(def.defaultParams)) {
        const cand = rawParams[k];
        if (typeof defVal === 'number' && typeof cand === 'number' && Number.isFinite(cand)) {
          cleanParams[k] = cand;
        } else if (typeof defVal === 'boolean' && typeof cand === 'boolean') {
          cleanParams[k] = cand;
        } else if (typeof defVal === 'string' && typeof cand === 'string') {
          cleanParams[k] = cand;
        }
      }
    }
    const effectPreset: EffectPreset = {
      ...base,
      category: 'effect',
      effectType: typedEff,
      moduleParams: cleanParams,
      enabled:
        typedEff === 'formant_shift'
          ? false
          : typeof obj.enabled === 'boolean'
            ? obj.enabled
            : true,
    };
    return { preset: effectPreset };
  }

  if (category === 'processing') {
    if (!obj.chainConfig || typeof obj.chainConfig !== 'object') {
      return {
        preset: null,
        error: `Preajuste de procesamiento «${name}» no contiene una cadena «chainConfig» válida.`,
      };
    }
    const sanitizedChain = sanitizeEffectChainConfig(obj.chainConfig);
    // Guarantee formant_shift is never enabled when imported as extension_only
    for (const m of sanitizedChain.modules) {
      if (m.type === 'formant_shift' && m.availability === 'extension_only') {
        m.enabled = false;
      }
    }
    const processingPreset: ProcessingPreset = {
      ...base,
      category: 'processing',
      chainConfig: sanitizedChain,
    };
    return { preset: processingPreset };
  }

  // category === 'mastering'
  if (!obj.mastering || typeof obj.mastering !== 'object') {
    return {
      preset: null,
      error: `Preajuste de masterización «${name}» no contiene el objeto «mastering».`,
    };
  }
  const masteringPreset: MasteringPreset = {
    ...base,
    category: 'mastering',
    mastering: sanitizeMasteringConfig(obj.mastering),
  };
  return { preset: masteringPreset };
}

/**
 * Serializes any set of presets into the versioned VoiceForge Studio JSON envelope (`schemaVersion: '1.0.0'`).
 */
export function serializePresetBundle(presets: StudioPreset[]): string {
  const envelope: PresetBundleEnvelope = {
    format: PRESET_BUNDLE_FORMAT,
    schemaVersion: PRESET_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    appVersion: PRESET_APP_VERSION,
    presets: presets.map((p) => ({
      ...p,
      schemaVersion: PRESET_SCHEMA_VERSION,
    })),
  };
  return JSON.stringify(envelope, null, 2);
}

/**
 * Strictly validates a versioned JSON preset bundle, checking envelope format,
 * semantic schemaVersion compatibility, category schemas, required fields, and numeric bounds.
 */
export function validatePresetBundleJson(
  rawJson: string,
): PresetValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const validPresets: StudioPreset[] = [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    return {
      valid: false,
      errors: [
        `JSON malformado: ${err instanceof Error ? err.message : 'error de sintaxis'}.`,
      ],
      warnings: [],
      presets: [],
      skippedCount: 0,
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      valid: false,
      errors: [
        'El archivo raíz debe ser un objeto JSON con el sobre de VoiceForge Studio.',
      ],
      warnings: [],
      presets: [],
      skippedCount: 0,
    };
  }

  const envelope = parsed as Record<string, unknown>;
  if (envelope.format !== PRESET_BUNDLE_FORMAT) {
    return {
      valid: false,
      errors: [
        `Formato no reconocido («${String(envelope.format ?? 'ausente')}»). Se esperaba «${PRESET_BUNDLE_FORMAT}».`,
      ],
      warnings: [],
      presets: [],
      skippedCount: 0,
    };
  }

  const sourceVersion =
    typeof envelope.schemaVersion === 'string'
      ? envelope.schemaVersion.trim()
      : '';
  if (!sourceVersion) {
    return {
      valid: false,
      errors: ['Falta el campo obligatorio «schemaVersion».'],
      warnings: [],
      presets: [],
      skippedCount: 0,
    };
  }

  const versionParts = sourceVersion.split('.');
  const major = Number(versionParts[0]);
  if (!Number.isFinite(major) || versionParts.length < 2) {
    return {
      valid: false,
      errors: [
        `Versión de esquema inválida («${sourceVersion}»). Formato esperado: «1.0.0».`,
      ],
      warnings: [],
      presets: [],
      skippedCount: 0,
      sourceSchemaVersion: sourceVersion,
    };
  }

  if (major !== 1) {
    return {
      valid: false,
      errors: [
        `Versión de esquema incompatible («${sourceVersion}»). Esta versión de VoiceForge Studio admite el esquema 1.x (actual: ${PRESET_SCHEMA_VERSION}).`,
      ],
      warnings: [],
      presets: [],
      skippedCount: 0,
      sourceSchemaVersion: sourceVersion,
    };
  }

  if (sourceVersion !== PRESET_SCHEMA_VERSION) {
    warnings.push(
      `Paquete migrado automáticamente desde schemaVersion ${sourceVersion} a ${PRESET_SCHEMA_VERSION}.`,
    );
  }

  if (!Array.isArray(envelope.presets)) {
    return {
      valid: false,
      errors: ['El campo «presets» debe ser un arreglo JSON.'],
      warnings,
      presets: [],
      skippedCount: 0,
      sourceSchemaVersion: sourceVersion,
    };
  }

  let skippedCount = 0;
  for (let i = 0; i < envelope.presets.length; i++) {
    const item = envelope.presets[i];
    const res = sanitizeStudioPreset(item, warnings);
    if (res.preset) {
      // Imported presets become user-editable unless matching a factory ID handled by conflict strategy
      validPresets.push({
        ...res.preset,
        isFactory: false,
      });
    } else {
      skippedCount += 1;
      warnings.push(
        `Elemento #${i + 1} omitido: ${res.error ?? 'estructura inválida'}`,
      );
    }
  }

  if (validPresets.length === 0) {
    errors.push(
      'No se encontró ningún preajuste válido dentro del paquete JSON.',
    );
  }

  return {
    valid: errors.length === 0 && validPresets.length > 0,
    errors,
    warnings,
    presets: validPresets,
    skippedCount,
    sourceSchemaVersion: sourceVersion,
  };
}
