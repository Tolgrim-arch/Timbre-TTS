import { DEFAULT_LOCAL_BACKEND_URL } from '../engine/contracts/localBackendContract';

const PREFERENCES_STORAGE_KEY = 'voiceforge_studio_preferences_v1';

export type ExecutionAccelerationPreference = 'auto' | 'wasm';

export interface StudioPreferences {
  localBackendUrl: string;
  localBackendTimeoutMs: number;
  localBackendPollIntervalMs: number;
  localBackendPreferAsync: boolean;
  /** Global execution preference for browser-side inference engines */
  executionAcceleration: ExecutionAccelerationPreference;
  /** Prefer running synthesis in a Web Worker whenever a provider supports it */
  preferWebWorker: boolean;
  /** Enforced zero auto-download policy (always false) */
  autoDownloadModels: false;
  /** Provider-agnostic persisted configuration snapshots keyed by provider ID */
  providerConfigs: Record<string, Record<string, unknown>>;
  /** Daily-user ergonomic UI & workflow preferences (tiny JSON only) */
  voiceLibraryViewMode: 'compact' | 'detailed';
  voiceLibrarySortBy: string;
  voiceLibrarySortDir: 'asc' | 'desc';
  scriptViewMode: 'blocks' | 'continuous';
  scriptFontSize: 'sm' | 'base';
  waveformSilenceThresholdDb: number;
  waveformMinSilenceMs: number;
  multitrackSnapEnabled: boolean;
  multitrackGridStepSec: number;
  multitrackDuckingEnabled: boolean;
  exportFormat: 'wav' | 'flac' | 'ogg_opus' | 'aac_m4a' | 'mp3';
  exportSampleRate: 16000 | 22050 | 24000 | 44100 | 48000;
  exportBitDepth: 16 | 24 | 32;
  exportChannels: 'mono' | 'stereo';
  exportRenpySceneLabel: string;
  /** Audio output & processing defaults */
  defaultLoudnessTargetLufs: number;
  defaultFadeMs: number;
  /** Performance & appearance preferences */
  waveformQuality: 'standard' | 'high';
  reduceAnimations: boolean;
}

export const DEFAULT_STUDIO_PREFERENCES: StudioPreferences = {
  localBackendUrl: DEFAULT_LOCAL_BACKEND_URL,
  localBackendTimeoutMs: 15000,
  localBackendPollIntervalMs: 400,
  localBackendPreferAsync: false,
  executionAcceleration: 'auto',
  preferWebWorker: true,
  autoDownloadModels: false,
  providerConfigs: {},
  voiceLibraryViewMode: 'compact',
  voiceLibrarySortBy: 'name',
  voiceLibrarySortDir: 'asc',
  scriptViewMode: 'blocks',
  scriptFontSize: 'sm',
  waveformSilenceThresholdDb: -40,
  waveformMinSilenceMs: 260,
  multitrackSnapEnabled: true,
  multitrackGridStepSec: 0.25,
  multitrackDuckingEnabled: false,
  exportFormat: 'wav',
  exportSampleRate: 48000,
  exportBitDepth: 16,
  exportChannels: 'mono',
  exportRenpySceneLabel: 'escena_01',
  defaultLoudnessTargetLufs: -16,
  defaultFadeMs: 15,
  waveformQuality: 'high',
  reduceAnimations: false,
};

function clampInt(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.round(Math.max(min, Math.min(max, num)));
}

function sanitizeUrl(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_LOCAL_BACKEND_URL;
  const trimmed = raw.trim().replace(/\/+$/, '');
  return trimmed || DEFAULT_LOCAL_BACKEND_URL;
}

function sanitizeProviderConfigs(
  raw: unknown,
): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [providerId, cfg] of Object.entries(
    raw as Record<string, unknown>,
  )) {
    if (!providerId.trim() || !cfg || typeof cfg !== 'object' || Array.isArray(cfg)) {
      continue;
    }
    const cleanBag: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(cfg as Record<string, unknown>)) {
      if (
        typeof v === 'string' ||
        typeof v === 'number' ||
        typeof v === 'boolean'
      ) {
        cleanBag[k] = v;
      }
    }
    out[providerId] = cleanBag;
  }
  return out;
}

export function sanitizeStudioPreferences(
  raw: Partial<StudioPreferences> | null | undefined,
): StudioPreferences {
  const validFormats = ['wav', 'flac', 'ogg_opus', 'aac_m4a', 'mp3'] as const;
  const rawFormat = raw?.exportFormat;
  const exportFormat =
    rawFormat && (validFormats as readonly string[]).includes(rawFormat)
      ? rawFormat
      : DEFAULT_STUDIO_PREFERENCES.exportFormat;

  const validSrs = [16000, 22050, 24000, 44100, 48000] as const;
  const rawSr = Number(raw?.exportSampleRate);
  const exportSampleRate = (validSrs as readonly number[]).includes(rawSr)
    ? (rawSr as StudioPreferences['exportSampleRate'])
    : DEFAULT_STUDIO_PREFERENCES.exportSampleRate;

  const rawBd = Number(raw?.exportBitDepth);
  const exportBitDepth: 16 | 24 | 32 =
    rawBd === 24 ? 24 : rawBd === 32 ? 32 : 16;

  return {
    localBackendUrl: sanitizeUrl(raw?.localBackendUrl),
    localBackendTimeoutMs: clampInt(
      raw?.localBackendTimeoutMs,
      1500,
      180000,
      DEFAULT_STUDIO_PREFERENCES.localBackendTimeoutMs,
    ),
    localBackendPollIntervalMs: clampInt(
      raw?.localBackendPollIntervalMs,
      150,
      10000,
      DEFAULT_STUDIO_PREFERENCES.localBackendPollIntervalMs,
    ),
    localBackendPreferAsync: Boolean(
      raw?.localBackendPreferAsync ??
        DEFAULT_STUDIO_PREFERENCES.localBackendPreferAsync,
    ),
    executionAcceleration:
      raw?.executionAcceleration === 'wasm' ? 'wasm' : 'auto',
    preferWebWorker:
      typeof raw?.preferWebWorker === 'boolean'
        ? raw.preferWebWorker
        : DEFAULT_STUDIO_PREFERENCES.preferWebWorker,
    autoDownloadModels: false,
    providerConfigs: sanitizeProviderConfigs(raw?.providerConfigs),
    voiceLibraryViewMode:
      raw?.voiceLibraryViewMode === 'detailed' ? 'detailed' : 'compact',
    voiceLibrarySortBy:
      typeof raw?.voiceLibrarySortBy === 'string' && raw.voiceLibrarySortBy.trim()
        ? raw.voiceLibrarySortBy.trim()
        : DEFAULT_STUDIO_PREFERENCES.voiceLibrarySortBy,
    voiceLibrarySortDir: raw?.voiceLibrarySortDir === 'desc' ? 'desc' : 'asc',
    scriptViewMode:
      raw?.scriptViewMode === 'continuous' ? 'continuous' : 'blocks',
    scriptFontSize: raw?.scriptFontSize === 'base' ? 'base' : 'sm',
    waveformSilenceThresholdDb: clampInt(
      raw?.waveformSilenceThresholdDb,
      -65,
      -15,
      DEFAULT_STUDIO_PREFERENCES.waveformSilenceThresholdDb,
    ),
    waveformMinSilenceMs: clampInt(
      raw?.waveformMinSilenceMs,
      60,
      3000,
      DEFAULT_STUDIO_PREFERENCES.waveformMinSilenceMs,
    ),
    multitrackSnapEnabled:
      typeof raw?.multitrackSnapEnabled === 'boolean'
        ? raw.multitrackSnapEnabled
        : DEFAULT_STUDIO_PREFERENCES.multitrackSnapEnabled,
    multitrackGridStepSec:
      typeof raw?.multitrackGridStepSec === 'number' &&
      [0.1, 0.25, 0.5, 1].includes(raw.multitrackGridStepSec)
        ? raw.multitrackGridStepSec
        : DEFAULT_STUDIO_PREFERENCES.multitrackGridStepSec,
    multitrackDuckingEnabled: Boolean(
      raw?.multitrackDuckingEnabled ??
        DEFAULT_STUDIO_PREFERENCES.multitrackDuckingEnabled,
    ),
    exportFormat,
    exportSampleRate,
    exportBitDepth,
    exportChannels: raw?.exportChannels === 'stereo' ? 'stereo' : 'mono',
    exportRenpySceneLabel:
      typeof raw?.exportRenpySceneLabel === 'string' &&
      raw.exportRenpySceneLabel.trim()
        ? raw.exportRenpySceneLabel.trim()
        : DEFAULT_STUDIO_PREFERENCES.exportRenpySceneLabel,
    defaultLoudnessTargetLufs: clampInt(
      raw?.defaultLoudnessTargetLufs,
      -24,
      -8,
      DEFAULT_STUDIO_PREFERENCES.defaultLoudnessTargetLufs,
    ),
    defaultFadeMs: clampInt(
      raw?.defaultFadeMs,
      0,
      2000,
      DEFAULT_STUDIO_PREFERENCES.defaultFadeMs,
    ),
    waveformQuality:
      raw?.waveformQuality === 'standard' ? 'standard' : 'high',
    reduceAnimations: Boolean(
      raw?.reduceAnimations ?? DEFAULT_STUDIO_PREFERENCES.reduceAnimations,
    ),
  };
}

export function loadStudioPreferences(): StudioPreferences {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return {
      ...DEFAULT_STUDIO_PREFERENCES,
      providerConfigs: {},
    };
  }
  try {
    const raw = localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) {
      return {
        ...DEFAULT_STUDIO_PREFERENCES,
        providerConfigs: {},
      };
    }
    const parsed = JSON.parse(raw) as Partial<StudioPreferences>;
    return sanitizeStudioPreferences(parsed);
  } catch {
    return {
      ...DEFAULT_STUDIO_PREFERENCES,
      providerConfigs: {},
    };
  }
}

export function saveStudioPreferences(
  prefs: Partial<StudioPreferences>,
): StudioPreferences {
  const existing = loadStudioPreferences();
  const mergedProviderConfigs =
    prefs.providerConfigs !== undefined
      ? {
          ...existing.providerConfigs,
          ...prefs.providerConfigs,
        }
      : existing.providerConfigs;

  const clean = sanitizeStudioPreferences({
    ...existing,
    ...prefs,
    providerConfigs: mergedProviderConfigs,
    autoDownloadModels: false,
  });
  if (typeof window !== 'undefined' && typeof localStorage === 'undefined') {
    return clean;
  }
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // Ignore storage quota / private-browsing errors cleanly
    }
  }
  return clean;
}

export function saveProviderConfigPreference(
  providerId: string,
  config: Record<string, unknown>,
): StudioPreferences {
  const existing = loadStudioPreferences();
  return saveStudioPreferences({
    providerConfigs: {
      ...existing.providerConfigs,
      [providerId]: { ...config },
    },
  });
}

export function resetStudioPreferences(): StudioPreferences {
  return saveStudioPreferences({
    ...DEFAULT_STUDIO_PREFERENCES,
    providerConfigs: {},
  });
}
