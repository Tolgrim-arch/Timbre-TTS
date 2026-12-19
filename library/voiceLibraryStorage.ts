import {
  PersistedVoiceSampleRecord,
  VoiceCollection,
  VoiceFolder,
  VoiceLibraryPersistedState,
  VoiceLibraryViewMode,
  VoiceUserOverlay,
} from './voiceLibraryTypes';

const LIBRARY_STORAGE_KEY = 'voiceforge_voice_library_v1';
const SAMPLE_DB_NAME = 'voiceforge_voice_library_samples_db';
const SAMPLE_DB_VERSION = 1;
const SAMPLE_STORE_NAME = 'voice_samples';

export function createEmptyPersistedLibraryState(): VoiceLibraryPersistedState {
  return {
    version: 1,
    favorites: [],
    recents: {},
    folders: [],
    collections: [],
    userOverlays: {},
    viewMode: 'compact',
  };
}

function sanitizeStringList(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of input) {
    if (typeof item === 'string') {
      const clean = item.trim();
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        out.push(clean);
      }
    }
  }
  return out;
}

function sanitizeFolders(input: unknown): VoiceFolder[] {
  if (!Array.isArray(input)) return [];
  const out: VoiceFolder[] = [];
  for (const item of input) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<VoiceFolder>;
    if (typeof rec.id !== 'string' || typeof rec.name !== 'string') continue;
    const name = rec.name.trim();
    if (!name) continue;
    out.push({
      id: rec.id,
      name,
      createdAt:
        typeof rec.createdAt === 'number' && Number.isFinite(rec.createdAt)
          ? rec.createdAt
          : Date.now(),
      voiceIds: sanitizeStringList(rec.voiceIds),
    });
  }
  return out;
}

function sanitizeCollections(input: unknown): VoiceCollection[] {
  if (!Array.isArray(input)) return [];
  const out: VoiceCollection[] = [];
  for (const item of input) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<VoiceCollection>;
    if (typeof rec.id !== 'string' || typeof rec.name !== 'string') continue;
    const name = rec.name.trim();
    if (!name) continue;
    out.push({
      id: rec.id,
      name,
      description:
        typeof rec.description === 'string' && rec.description.trim()
          ? rec.description.trim()
          : undefined,
      createdAt:
        typeof rec.createdAt === 'number' && Number.isFinite(rec.createdAt)
          ? rec.createdAt
          : Date.now(),
      voiceIds: sanitizeStringList(rec.voiceIds),
    });
  }
  return out;
}

function sanitizeRecents(input: unknown): Record<string, number> {
  if (!input || typeof input !== 'object') return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      out[k] = v;
    }
  }
  return out;
}

function sanitizeUserOverlays(
  input: unknown,
): Record<string, VoiceUserOverlay> {
  if (!input || typeof input !== 'object') return {};
  const out: Record<string, VoiceUserOverlay> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (!v || typeof v !== 'object') continue;
    const rec = v as Partial<VoiceUserOverlay>;
    out[k] = {
      customTags: sanitizeStringList(rec.customTags),
      notes:
        typeof rec.notes === 'string' && rec.notes.trim()
          ? rec.notes.trim()
          : undefined,
    };
  }
  return out;
}

export function loadVoiceLibraryState(): VoiceLibraryPersistedState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createEmptyPersistedLibraryState();
  }
  try {
    const raw = window.localStorage.getItem(LIBRARY_STORAGE_KEY);
    if (!raw) return createEmptyPersistedLibraryState();
    const parsed = JSON.parse(raw) as Partial<VoiceLibraryPersistedState>;
    const viewMode: VoiceLibraryViewMode =
      parsed.viewMode === 'detailed' ? 'detailed' : 'compact';
    return {
      version: 1,
      favorites: sanitizeStringList(parsed.favorites),
      recents: sanitizeRecents(parsed.recents),
      folders: sanitizeFolders(parsed.folders),
      collections: sanitizeCollections(parsed.collections),
      userOverlays: sanitizeUserOverlays(parsed.userOverlays),
      viewMode,
    };
  } catch {
    return createEmptyPersistedLibraryState();
  }
}

export function saveVoiceLibraryState(
  state: VoiceLibraryPersistedState,
): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    window.localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

// ============================================================================
// INDEXEDDB PERSISTENCE FOR REAL USER-ATTACHED VOICE SAMPLES (PCM)
// ============================================================================

let samplesDbPromise: Promise<IDBDatabase | null> | null = null;

function openSamplesDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (samplesDbPromise) return samplesDbPromise;
  samplesDbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(SAMPLE_DB_NAME, SAMPLE_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(SAMPLE_STORE_NAME)) {
          db.createObjectStore(SAMPLE_STORE_NAME, {
            keyPath: 'voiceResourceId',
          });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          samplesDbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        samplesDbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        samplesDbPromise = null;
        resolve(null);
      };
    } catch {
      samplesDbPromise = null;
      resolve(null);
    }
  });
  return samplesDbPromise;
}

export async function loadPersistedVoiceSamples(): Promise<
  PersistedVoiceSampleRecord[]
> {
  const db = await openSamplesDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(SAMPLE_STORE_NAME, 'readonly');
      const store = tx.objectStore(SAMPLE_STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const list = Array.isArray(req.result)
          ? (req.result as PersistedVoiceSampleRecord[])
          : [];
        resolve(list);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function savePersistedVoiceSample(
  record: PersistedVoiceSampleRecord,
): Promise<boolean> {
  const db = await openSamplesDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(SAMPLE_STORE_NAME, 'readwrite');
      const store = tx.objectStore(SAMPLE_STORE_NAME);
      store.put(record);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function deletePersistedVoiceSample(
  voiceResourceId: string,
): Promise<void> {
  const db = await openSamplesDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(SAMPLE_STORE_NAME, 'readwrite');
      const store = tx.objectStore(SAMPLE_STORE_NAME);
      store.delete(voiceResourceId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
