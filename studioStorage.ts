import { sanitizeEffectChainConfig } from './audio/core/effects/effectRegistry';
import {
  BUILT_IN_PRESETS,
  ScriptSegment,
  VocalPreset,
  VoiceDspParams,
} from './constants';
import {
  PronunciationRule,
  ScriptBlock,
  ScriptEditorViewMode,
  migrateLegacySegmentToBlock,
  sanitizePronunciationRule,
} from './script';

const DB_NAME = 'VoiceForgeStudioDB';
const DB_VERSION = 5;
const STORE_PROJECT = 'projects';
const STORE_DEV_SAMPLES = 'dev_samples';
const LS_FALLBACK_KEY = 'voiceforge_studio_project_v4';
const LS_PREV_KEY = 'voiceforge_studio_project_v3';
const LS_LEGACY_KEY = 'voiceforge_studio_project_v2';

// Keep IndexedDB persistence lightweight (~16 MB cap for persisted dev PCM buffers)
const MAX_PERSISTED_SAMPLE_PCM_BYTES = 8 * 1024 * 1024;

export interface SavedStudioProject {
  version: number;
  savedAt: number;
  projectName: string;
  activeProviderId: string;
  providerInitOptions: Record<string, Record<string, string | number>>;
  segments: ScriptBlock[];
  presets: VocalPreset[];
  pronunciationRules?: PronunciationRule[];
  scriptEditorMode?: ScriptEditorViewMode;
}

export interface PersistedDevSampleRecord {
  id: string;
  name: string;
  fileName: string;
  mimeType: string;
  formatLabel: string;
  fileSizeBytes: number;
  sampleRate: number;
  durationSec: number;
  originalChannels: number;
  peakDb: number;
  rmsDb: number;
  importedAt: number;
  pcmBuffer: ArrayBuffer;
}

function sanitizeDsp(raw: Partial<VoiceDspParams> | undefined): VoiceDspParams {
  return {
    rate: typeof raw?.rate === 'number' ? raw.rate : 1.0,
    pitchSemitones:
      typeof raw?.pitchSemitones === 'number' ? raw.pitchSemitones : 0,
    formantRatio:
      typeof raw?.formantRatio === 'number' ? raw.formantRatio : 1.0,
    warmth: typeof raw?.warmth === 'number' ? raw.warmth : 40,
    presence: typeof raw?.presence === 'number' ? raw.presence : 60,
    compression: typeof raw?.compression === 'number' ? raw.compression : 35,
    gainDb: typeof raw?.gainDb === 'number' ? raw.gainDb : 0,
    reverbMix: typeof raw?.reverbMix === 'number' ? raw.reverbMix : 0.16,
    fxEq: Boolean(raw?.fxEq ?? true),
    fxCompressor: Boolean(raw?.fxCompressor ?? true),
    fxDeEsser: Boolean(raw?.fxDeEsser ?? true),
    fxReverb: Boolean(raw?.fxReverb ?? false),
    fxRadio: Boolean(raw?.fxRadio ?? false),
    fxRobotic: Boolean(raw?.fxRobotic ?? false),
    effectChain: raw?.effectChain
      ? sanitizeEffectChainConfig(raw.effectChain)
      : undefined,
  };
}

function sanitizeProviderOptions(
  raw: unknown,
): Record<string, Record<string, string | number>> {
  const out: Record<string, Record<string, string | number>> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [providerId, opts] of Object.entries(
    raw as Record<string, unknown>,
  )) {
    if (!opts || typeof opts !== 'object') continue;
    const cleanOpts: Record<string, string | number> = {};
    for (const [k, v] of Object.entries(opts as Record<string, unknown>)) {
      if (typeof v === 'string' || typeof v === 'number') {
        cleanOpts[k] = v;
      }
    }
    out[providerId] = cleanOpts;
  }
  return out;
}

function migrateSavedProject(raw: unknown): SavedStudioProject | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.segments) || obj.segments.length === 0) return null;

  let activeProviderId =
    typeof obj.activeProviderId === 'string' && obj.activeProviderId.trim()
      ? obj.activeProviderId
      : 'web_speech';

  if (!obj.activeProviderId && typeof obj.engineMode === 'string') {
    activeProviderId = 'web_speech';
  }

  const providerInitOptions = sanitizeProviderOptions(obj.providerInitOptions);

  if (
    !providerInitOptions.kokoro &&
    (typeof obj.backendPreference === 'string' ||
      typeof obj.dtypePreference === 'string')
  ) {
    providerInitOptions.kokoro = {
      device:
        typeof obj.backendPreference === 'string'
          ? obj.backendPreference
          : 'auto',
      dtype:
        typeof obj.dtypePreference === 'string' ? obj.dtypePreference : 'auto',
    };
  }

  const presets: VocalPreset[] = Array.isArray(obj.presets)
    ? (obj.presets as VocalPreset[]).map((p) => ({
        ...p,
        defaultVoiceId:
          typeof p.defaultVoiceId === 'string' ? p.defaultVoiceId : '',
        preferredGender:
          p.preferredGender === 'female' || p.preferredGender === 'male'
            ? p.preferredGender
            : 'male',
        dsp: sanitizeDsp(p.dsp),
      }))
    : [];

  const presetCatalog = presets.length > 0 ? presets : BUILT_IN_PRESETS;
  const segments: ScriptBlock[] = (
    obj.segments as Array<Partial<ScriptBlock> & Partial<ScriptSegment>>
  ).map((seg) => migrateLegacySegmentToBlock(seg, presetCatalog));

  const pronunciationRules: PronunciationRule[] | undefined = Array.isArray(
    obj.pronunciationRules,
  )
    ? (obj.pronunciationRules as Partial<PronunciationRule>[])
        .map((r) => (r && typeof r === 'object' ? sanitizePronunciationRule(r) : null))
        .filter((r): r is PronunciationRule => r !== null)
    : undefined;

  const scriptEditorMode: ScriptEditorViewMode | undefined =
    obj.scriptEditorMode === 'continuous' || obj.scriptEditorMode === 'blocks'
      ? obj.scriptEditorMode
      : undefined;

  return {
    version: 6,
    savedAt: typeof obj.savedAt === 'number' ? obj.savedAt : Date.now(),
    projectName:
      typeof obj.projectName === 'string' && obj.projectName.trim()
        ? obj.projectName
        : 'Proyecto VoiceForge',
    activeProviderId,
    providerInitOptions,
    segments,
    presets,
    pronunciationRules,
    scriptEditorMode,
  };
}

function openStudioDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_PROJECT)) {
          db.createObjectStore(STORE_PROJECT, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_DEV_SAMPLES)) {
          db.createObjectStore(STORE_DEV_SAMPLES, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function clearLegacyLocalStorageProjects(): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return;
  }
  try {
    localStorage.removeItem(LS_FALLBACK_KEY);
    localStorage.removeItem(LS_PREV_KEY);
    localStorage.removeItem(LS_LEGACY_KEY);
  } catch {
    // Ignore storage access errors
  }
}

export async function saveProjectLocal(
  project: SavedStudioProject,
): Promise<{ ok: boolean; storage: 'IndexedDB' | 'localStorage' }> {
  // Strictly NEVER write project documents or audio payloads into localStorage
  clearLegacyLocalStorageProjects();

  const db = await openStudioDb();
  if (!db) {
    return { ok: false, storage: 'IndexedDB' };
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_PROJECT, 'readwrite');
      tx.objectStore(STORE_PROJECT).put({
        id: 'active_project_v4',
        ...project,
      });
      tx.oncomplete = () => {
        db.close();
        resolve({ ok: true, storage: 'IndexedDB' });
      };
      tx.onerror = () => {
        db.close();
        resolve({ ok: false, storage: 'IndexedDB' });
      };
    } catch {
      db.close();
      resolve({ ok: false, storage: 'IndexedDB' });
    }
  });
}

export async function loadProjectLocal(): Promise<SavedStudioProject | null> {
  const db = await openStudioDb();
  if (db) {
    const fromIdb = await new Promise<SavedStudioProject | null>((resolve) => {
      try {
        const tx = db.transaction(STORE_PROJECT, 'readonly');
        const store = tx.objectStore(STORE_PROJECT);
        const req = store.get('active_project_v4');
        req.onsuccess = () => {
          const migrated = migrateSavedProject(req.result);
          if (migrated) {
            db.close();
            resolve(migrated);
            return;
          }
          const prevReq = store.get('active_project_v3');
          prevReq.onsuccess = () => {
            db.close();
            resolve(migrateSavedProject(prevReq.result));
          };
          prevReq.onerror = () => {
            db.close();
            resolve(null);
          };
        };
        req.onerror = () => {
          db.close();
          resolve(null);
        };
      } catch {
        db.close();
        resolve(null);
      }
    });
    if (fromIdb) return fromIdb;
  }

  try {
    const raw =
      localStorage.getItem(LS_FALLBACK_KEY) ??
      localStorage.getItem(LS_PREV_KEY) ??
      localStorage.getItem(LS_LEGACY_KEY);
    if (!raw) return null;
    return migrateSavedProject(JSON.parse(raw));
  } catch {
    return null;
  }
}

// ============================================================================
// LIGHTWEIGHT INDEXEDDB PERSISTENCE FOR IMPORTED DEV AUDIO SAMPLES
// ============================================================================

export async function saveDevSampleLocal(
  record: PersistedDevSampleRecord,
): Promise<boolean> {
  if (record.pcmBuffer.byteLength > MAX_PERSISTED_SAMPLE_PCM_BYTES) {
    return false;
  }
  const db = await openStudioDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      if (!db.objectStoreNames.contains(STORE_DEV_SAMPLES)) {
        db.close();
        resolve(false);
        return;
      }
      const tx = db.transaction(STORE_DEV_SAMPLES, 'readwrite');
      tx.objectStore(STORE_DEV_SAMPLES).put(record);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function loadDevSamplesLocal(): Promise<
  PersistedDevSampleRecord[]
> {
  const db = await openStudioDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      if (!db.objectStoreNames.contains(STORE_DEV_SAMPLES)) {
        db.close();
        resolve([]);
        return;
      }
      const tx = db.transaction(STORE_DEV_SAMPLES, 'readonly');
      const req = tx.objectStore(STORE_DEV_SAMPLES).getAll();
      req.onsuccess = () => {
        db.close();
        const rows = Array.isArray(req.result) ? req.result : [];
        const valid = rows.filter(
          (r): r is PersistedDevSampleRecord =>
            Boolean(r) &&
            typeof r.id === 'string' &&
            typeof r.name === 'string' &&
            typeof r.fileName === 'string' &&
            typeof r.sampleRate === 'number' &&
            r.pcmBuffer instanceof ArrayBuffer &&
            r.pcmBuffer.byteLength >= 4,
        );
        resolve(valid.sort((a, b) => a.importedAt - b.importedAt));
      };
      req.onerror = () => {
        db.close();
        resolve([]);
      };
    } catch {
      db.close();
      resolve([]);
    }
  });
}

export async function deleteDevSampleLocal(id: string): Promise<void> {
  const db = await openStudioDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      if (!db.objectStoreNames.contains(STORE_DEV_SAMPLES)) {
        db.close();
        resolve();
        return;
      }
      const tx = db.transaction(STORE_DEV_SAMPLES, 'readwrite');
      tx.objectStore(STORE_DEV_SAMPLES).delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function clearDevSamplesLocal(): Promise<void> {
  const db = await openStudioDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      if (!db.objectStoreNames.contains(STORE_DEV_SAMPLES)) {
        db.close();
        resolve();
        return;
      }
      const tx = db.transaction(STORE_DEV_SAMPLES, 'readwrite');
      tx.objectStore(STORE_DEV_SAMPLES).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}
