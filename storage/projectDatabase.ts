/**
 * Resilient IndexedDB Binary Storage Engine (`voiceforge-studio-db`) for VoiceForge Studio.
 *
 * Object Stores:
 * - `projects`: Structured `VoiceForgeProjectDocument` metadata (keyPath: `id`, ZERO Base64 audio!).
 * - `audioBlobs`: Genuine binary `Blob` PCM/WAV audio records (keyPath: `assetId`).
 * - `autosaves`: Session recovery snapshots (keyPath: `projectId`).
 * - `meta`: Session index & recent project tracking (keyPath: `key`).
 *
 * Strictly guarantees ZERO large files or Base64 audio in `localStorage`.
 */

import type { AudioAsset, AudioCore } from '../audio/core';
import { encodeWavFile } from '../audio/core/export/encoders/wavEncoder';
import {
  clearLegacyLocalStorageProjects,
  loadProjectLocal,
} from '../studioStorage';
import { migrateProjectDocument } from './projectMigrations';
import {
  AutosaveSnapshotRecord,
  ProjectAudioAssetRef,
  ProjectSummaryItem,
  VoiceForgeProjectDocument,
  buildProjectSummary,
  collectReferencedAssetIds,
  containsBase64AudioPayload,
} from './projectSchema';

export const PROJECT_DB_NAME = 'voiceforge-studio-db';
export const PROJECT_DB_VERSION = 1;

const STORE_PROJECTS = 'projects';
const STORE_AUDIO_BLOBS = 'audioBlobs';
const STORE_AUTOSAVES = 'autosaves';
const STORE_META = 'meta';

export interface StoredAudioBlobRecord {
  assetId: string;
  name: string;
  origin: 'imported' | 'generated';
  sampleRate: number;
  numberOfChannels: number;
  length: number;
  durationSec: number;
  byteLength: number;
  mimeType: string;
  blob: Blob;
  sourceFileName?: string;
  formatLabel?: string;
  originalChannels?: number;
  fileSizeBytes?: number;
  providerId?: string;
  providerName?: string;
  modelId?: string;
  voiceId?: string;
  voiceName?: string;
  backendLabel?: string;
  isNeuralTts?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface SessionMetaRecord {
  key: 'session';
  lastActiveProjectId: string | null;
  updatedAt: number;
}

export interface StorageDiagnosticsReport {
  indexedDbAvailable: boolean;
  databaseName: string;
  opfsAvailable: boolean;
  estimateSupported: boolean;
  quotaBytes: number | null;
  usageBytes: number | null;
  usagePercent: number | null;
  projectsCount: number;
  projectsBytes: number;
  audioBlobsCount: number;
  audioBlobsBytes: number;
  orphanAudioBlobsCount: number;
  orphanAudioBlobsBytes: number;
  autosavesCount: number;
  autosavesBytes: number;
  localStorageTotalBytes: number;
  localStorageAudioBytes: number;
  localStorageKeysCount: number;
  checkedAt: number;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openProjectDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(PROJECT_DB_NAME, PROJECT_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
          db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_AUDIO_BLOBS)) {
          db.createObjectStore(STORE_AUDIO_BLOBS, { keyPath: 'assetId' });
        }
        if (!db.objectStoreNames.contains(STORE_AUTOSAVES)) {
          db.createObjectStore(STORE_AUTOSAVES, { keyPath: 'projectId' });
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

function estimateJsonBytes(val: unknown): number {
  try {
    return new Blob([JSON.stringify(val)]).size;
  } catch {
    return 0;
  }
}

// ============================================================================
// PROJECTS CRUD
// ============================================================================

export async function saveProjectToDb(
  doc: VoiceForgeProjectDocument,
): Promise<{ ok: boolean; error?: string }> {
  const serializedCheck = JSON.stringify(doc);
  if (containsBase64AudioPayload(serializedCheck)) {
    return {
      ok: false,
      error:
        'Se detectó audio Base64 embebido en los metadatos del proyecto; el guardado fue bloqueado por seguridad de almacenamiento.',
    };
  }

  const db = await openProjectDb();
  if (!db) {
    return {
      ok: false,
      error: 'IndexedDB no está disponible en este navegador.',
    };
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_PROJECTS, 'readwrite');
      tx.objectStore(STORE_PROJECTS).put(doc);
      tx.oncomplete = () => resolve({ ok: true });
      tx.onerror = () =>
        resolve({
          ok: false,
          error:
            tx.error?.message ||
            'No se pudo guardar el proyecto en IndexedDB.',
        });
    } catch (err) {
      resolve({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });
}

export async function getProjectFromDb(
  projectId: string,
): Promise<VoiceForgeProjectDocument | null> {
  const db = await openProjectDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_PROJECTS, 'readonly');
      const req = tx.objectStore(STORE_PROJECTS).get(projectId);
      req.onsuccess = () => {
        if (!req.result) {
          resolve(null);
          return;
        }
        try {
          const migrated = migrateProjectDocument(req.result);
          resolve(migrated.document);
        } catch {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function listProjectsFromDb(): Promise<ProjectSummaryItem[]> {
  const db = await openProjectDb();
  if (!db) return [];

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_PROJECTS, 'readonly');
      const req = tx.objectStore(STORE_PROJECTS).getAll();
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? req.result : [];
        const summaries: ProjectSummaryItem[] = [];
        for (const row of rows) {
          try {
            const migrated = migrateProjectDocument(row);
            summaries.push(buildProjectSummary(migrated.document));
          } catch {
            // Skip malformed entry gracefully
          }
        }
        summaries.sort(
          (a, b) =>
            (b.lastOpenedAt || b.updatedAt) - (a.lastOpenedAt || a.updatedAt),
        );
        resolve(summaries);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function listRawProjectDocumentsFromDb(): Promise<
  VoiceForgeProjectDocument[]
> {
  const db = await openProjectDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_PROJECTS, 'readonly');
      const req = tx.objectStore(STORE_PROJECTS).getAll();
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? req.result : [];
        const docs: VoiceForgeProjectDocument[] = [];
        for (const row of rows) {
          try {
            docs.push(migrateProjectDocument(row).document);
          } catch {
            // Skip malformed
          }
        }
        resolve(docs);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function deleteProjectFromDb(
  projectId: string,
  extraProtectedAssetIds?: Iterable<string>,
): Promise<{
  deleted: boolean;
  orphansDeleted: number;
  freedBytes: number;
}> {
  const db = await openProjectDb();
  if (!db) {
    return { deleted: false, orphansDeleted: 0, freedBytes: 0 };
  }

  const deleted = await new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction([STORE_PROJECTS, STORE_AUTOSAVES], 'readwrite');
      tx.objectStore(STORE_PROJECTS).delete(projectId);
      tx.objectStore(STORE_AUTOSAVES).delete(projectId);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });

  const gc = await collectOrphanAudioBlobs(extraProtectedAssetIds);
  return {
    deleted,
    orphansDeleted: gc.deletedCount,
    freedBytes: gc.freedBytes,
  };
}

// ============================================================================
// BINARY AUDIO BLOB STORAGE (`audioBlobs` store — 32-bit IEEE Float WAV Blob)
// ============================================================================

export async function saveAudioBlobToDb(
  record: StoredAudioBlobRecord,
): Promise<boolean> {
  const db = await openProjectDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_AUDIO_BLOBS, 'readwrite');
      tx.objectStore(STORE_AUDIO_BLOBS).put(record);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

/**
 * Encodes an immutable `AudioAsset` into a lossless binary 32-bit IEEE Float WAV `Blob`
 * and stores it directly inside IndexedDB `audioBlobs` (never Base64, never `localStorage`).
 */
export async function saveAudioAssetToDb(
  asset: AudioAsset,
  extraRef?: Partial<ProjectAudioAssetRef>,
): Promise<ProjectAudioAssetRef | null> {
  if (asset.isDisposed() || asset.length === 0) return null;

  const channels = asset.getAllOriginalChannelsCopy();
  const encoded = encodeWavFile(channels, asset.sampleRate, {
    bitDepth: 32,
    dither: false,
  });

  const now = Date.now();
  const meta = asset.getOriginalMetadata();
  const origin: 'imported' | 'generated' =
    extraRef?.origin ??
    (asset.origin === 'generated' ? 'generated' : 'imported');

  const record: StoredAudioBlobRecord = {
    assetId: asset.id,
    name: extraRef?.name || asset.name || asset.id,
    origin,
    sampleRate: asset.sampleRate,
    numberOfChannels: asset.numberOfChannels,
    length: asset.length,
    durationSec: asset.durationSec,
    byteLength: encoded.blob.size,
    mimeType: 'audio/wav',
    blob: encoded.blob,
    sourceFileName: extraRef?.sourceFileName ?? meta.sourceFileName,
    formatLabel: extraRef?.formatLabel ?? meta.formatLabel ?? 'WAV32',
    originalChannels: extraRef?.originalChannels ?? meta.originalChannels ?? asset.numberOfChannels,
    fileSizeBytes: extraRef?.fileSizeBytes ?? meta.fileSizeBytes ?? encoded.blob.size,
    providerId: extraRef?.providerId,
    providerName: extraRef?.providerName ?? meta.providerLabel,
    modelId: extraRef?.modelId,
    voiceId: extraRef?.voiceId,
    voiceName: extraRef?.voiceName ?? meta.voiceLabel,
    backendLabel: extraRef?.backendLabel,
    isNeuralTts: extraRef?.isNeuralTts,
    createdAt: extraRef?.createdAt ?? asset.createdAt ?? now,
    updatedAt: now,
  };

  const ok = await saveAudioBlobToDb(record);
  if (!ok) return null;

  const { blob: _omitBlob, ...ref } = record;
  void _omitBlob;
  return ref;
}

export async function getAudioBlobFromDb(
  assetId: string,
): Promise<StoredAudioBlobRecord | null> {
  const db = await openProjectDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_AUDIO_BLOBS, 'readonly');
      const req = tx.objectStore(STORE_AUDIO_BLOBS).get(assetId);
      req.onsuccess = () => {
        const res = req.result as StoredAudioBlobRecord | undefined;
        if (!res || !(res.blob instanceof Blob)) {
          resolve(null);
          return;
        }
        resolve(res);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function hasAudioBlobInDb(assetId: string): Promise<boolean> {
  const db = await openProjectDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_AUDIO_BLOBS, 'readonly');
      const req = tx.objectStore(STORE_AUDIO_BLOBS).getKey(assetId);
      req.onsuccess = () => resolve(req.result !== undefined);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

/**
 * Hydrates a stored binary audio blob from IndexedDB straight into `AudioCore.buffers`
 * using the single shared `AudioContext`, WITHOUT requiring any TTS provider to be installed.
 */
export async function hydrateAudioAssetFromDb(
  assetId: string,
  audioCore: AudioCore,
  fallbackRef?: ProjectAudioAssetRef,
): Promise<AudioAsset | null> {
  const existing = audioCore.buffers.getAsset(assetId);
  if (existing && !existing.isDisposed() && existing.length > 0) {
    return existing;
  }

  const record = await getAudioBlobFromDb(assetId);
  if (!record || !record.blob || record.blob.size === 0) {
    return null;
  }

  const arrayBuffer = await record.blob.arrayBuffer();
  const decoded = await audioCore.buffers.decodeArrayBuffer(arrayBuffer, {
    id: record.assetId,
    name: record.name || fallbackRef?.name || record.assetId,
    origin: record.origin === 'generated' ? 'generated' : 'imported',
    register: true,
    metadata: {
      sourceFileName: record.sourceFileName ?? fallbackRef?.sourceFileName,
      formatLabel: record.formatLabel ?? fallbackRef?.formatLabel ?? 'WAV',
      mimeType: record.mimeType || 'audio/wav',
      fileSizeBytes: record.fileSizeBytes ?? record.byteLength,
      originalChannels: record.originalChannels ?? record.numberOfChannels,
      providerLabel: record.providerName ?? fallbackRef?.providerName,
      voiceLabel: record.voiceName ?? fallbackRef?.voiceName,
    },
  });

  return decoded.asset ?? null;
}

// ============================================================================
// AUTOSAVES & SESSION META
// ============================================================================

export async function saveAutosaveSnapshot(
  record: AutosaveSnapshotRecord,
): Promise<boolean> {
  const db = await openProjectDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_AUTOSAVES, 'readwrite');
      tx.objectStore(STORE_AUTOSAVES).put(record);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function getAutosaveSnapshot(
  projectId: string,
): Promise<AutosaveSnapshotRecord | null> {
  const db = await openProjectDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_AUTOSAVES, 'readonly');
      const req = tx.objectStore(STORE_AUTOSAVES).get(projectId);
      req.onsuccess = () => {
        const res = req.result as AutosaveSnapshotRecord | undefined;
        if (!res || !res.document) {
          resolve(null);
          return;
        }
        try {
          const migrated = migrateProjectDocument(res.document);
          resolve({
            ...res,
            document: migrated.document,
          });
        } catch {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function listAutosaveSnapshots(): Promise<
  AutosaveSnapshotRecord[]
> {
  const db = await openProjectDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_AUTOSAVES, 'readonly');
      const req = tx.objectStore(STORE_AUTOSAVES).getAll();
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? req.result : [];
        const valid: AutosaveSnapshotRecord[] = [];
        for (const row of rows) {
          if (!row || !row.document) continue;
          try {
            const migrated = migrateProjectDocument(row.document);
            valid.push({
              ...row,
              document: migrated.document,
            });
          } catch {
            // Skip invalid autosave
          }
        }
        valid.sort((a, b) => b.savedAt - a.savedAt);
        resolve(valid);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function deleteAutosaveSnapshot(
  projectId: string,
): Promise<void> {
  const db = await openProjectDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_AUTOSAVES, 'readwrite');
      tx.objectStore(STORE_AUTOSAVES).delete(projectId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearOldAutosaves(options?: {
  keepProjectId?: string;
  onlyOlderThanMs?: number;
}): Promise<{ deletedCount: number; freedBytes: number }> {
  const db = await openProjectDb();
  if (!db) return { deletedCount: 0, freedBytes: 0 };

  const all = await listAutosaveSnapshots();
  const now = Date.now();
  const toDelete = all.filter((snap) => {
    if (options?.keepProjectId && snap.projectId === options.keepProjectId) {
      return false;
    }
    if (
      typeof options?.onlyOlderThanMs === 'number' &&
      now - snap.savedAt < options.onlyOlderThanMs
    ) {
      return false;
    }
    return true;
  });

  if (toDelete.length === 0) {
    return { deletedCount: 0, freedBytes: 0 };
  }

  let freedBytes = 0;
  for (const snap of toDelete) {
    freedBytes += estimateJsonBytes(snap);
  }

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_AUTOSAVES, 'readwrite');
      const store = tx.objectStore(STORE_AUTOSAVES);
      for (const snap of toDelete) {
        store.delete(snap.projectId);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });

  return { deletedCount: toDelete.length, freedBytes };
}

export async function getLastActiveProjectId(): Promise<string | null> {
  const db = await openProjectDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).get('session');
      req.onsuccess = () => {
        const rec = req.result as SessionMetaRecord | undefined;
        resolve(rec?.lastActiveProjectId ?? null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function setLastActiveProjectId(
  projectId: string | null,
): Promise<void> {
  const db = await openProjectDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_META, 'readwrite');
      const rec: SessionMetaRecord = {
        key: 'session',
        lastActiveProjectId: projectId,
        updatedAt: Date.now(),
      };
      tx.objectStore(STORE_META).put(rec);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

// ============================================================================
// ORPHAN AUDIO GARBAGE COLLECTION & STORAGE DIAGNOSTICS
// ============================================================================

async function collectAllReferencedAssetIdsAcrossDb(
  extraProtected?: Iterable<string>,
): Promise<Set<string>> {
  const referenced = new Set<string>(extraProtected ?? []);
  const [projects, autosaves] = await Promise.all([
    listRawProjectDocumentsFromDb(),
    listAutosaveSnapshots(),
  ]);
  for (const doc of projects) {
    for (const id of collectReferencedAssetIds(doc)) {
      referenced.add(id);
    }
  }
  for (const snap of autosaves) {
    for (const id of collectReferencedAssetIds(snap.document)) {
      referenced.add(id);
    }
  }
  return referenced;
}

/**
 * Deletes every binary record in IndexedDB `audioBlobs` that is no longer referenced
 * by any saved project, active autosave snapshot, or live in-memory session asset.
 */
export async function collectOrphanAudioBlobs(
  extraProtectedAssetIds?: Iterable<string>,
): Promise<{ deletedCount: number; freedBytes: number }> {
  const db = await openProjectDb();
  if (!db) return { deletedCount: 0, freedBytes: 0 };

  const referenced = await collectAllReferencedAssetIdsAcrossDb(
    extraProtectedAssetIds,
  );

  const allBlobs = await new Promise<StoredAudioBlobRecord[]>((resolve) => {
    try {
      const tx = db.transaction(STORE_AUDIO_BLOBS, 'readonly');
      const req = tx.objectStore(STORE_AUDIO_BLOBS).getAll();
      req.onsuccess = () =>
        resolve(
          Array.isArray(req.result)
            ? (req.result as StoredAudioBlobRecord[])
            : [],
        );
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });

  const orphans = allBlobs.filter((rec) => !referenced.has(rec.assetId));
  if (orphans.length === 0) {
    return { deletedCount: 0, freedBytes: 0 };
  }

  let freedBytes = 0;
  for (const rec of orphans) {
    freedBytes += rec.blob?.size ?? rec.byteLength ?? 0;
  }

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_AUDIO_BLOBS, 'readwrite');
      const store = tx.objectStore(STORE_AUDIO_BLOBS);
      for (const rec of orphans) {
        store.delete(rec.assetId);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });

  return { deletedCount: orphans.length, freedBytes };
}

function auditLocalStorageFootprint(): {
  totalBytes: number;
  audioBytes: number;
  keysCount: number;
} {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return { totalBytes: 0, audioBytes: 0, keysCount: 0 };
  }
  let totalBytes = 0;
  let audioBytes = 0;
  let keysCount = 0;
  try {
    keysCount = localStorage.length;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      const val = localStorage.getItem(k) ?? '';
      const bytes = (k.length + val.length) * 2;
      totalBytes += bytes;
      if (containsBase64AudioPayload(val)) {
        audioBytes += bytes;
      }
    }
  } catch {
    // Ignore restricted localStorage
  }
  return { totalBytes, audioBytes, keysCount };
}

/**
 * Computes real storage diagnostics across IndexedDB stores, browser Storage API quota,
 * OPFS capability detection, orphan audio count, and `localStorage` Base64 verification.
 */
export async function getStorageDiagnostics(
  liveProtectedAssetIds?: Iterable<string>,
): Promise<StorageDiagnosticsReport> {
  const opfsAvailable =
    typeof navigator !== 'undefined' &&
    typeof navigator.storage?.getDirectory === 'function';

  let estimateSupported = false;
  let quotaBytes: number | null = null;
  let usageBytes: number | null = null;
  let usagePercent: number | null = null;

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.storage?.estimate === 'function'
  ) {
    try {
      const est = await navigator.storage.estimate();
      estimateSupported = true;
      quotaBytes = typeof est.quota === 'number' ? est.quota : null;
      usageBytes = typeof est.usage === 'number' ? est.usage : null;
      if (quotaBytes && quotaBytes > 0 && usageBytes !== null) {
        usagePercent = Math.min(100, (usageBytes / quotaBytes) * 100);
      }
    } catch {
      estimateSupported = false;
    }
  }

  const lsAudit = auditLocalStorageFootprint();
  const db = await openProjectDb();
  if (!db) {
    return {
      indexedDbAvailable: false,
      databaseName: PROJECT_DB_NAME,
      opfsAvailable,
      estimateSupported,
      quotaBytes,
      usageBytes,
      usagePercent,
      projectsCount: 0,
      projectsBytes: 0,
      audioBlobsCount: 0,
      audioBlobsBytes: 0,
      orphanAudioBlobsCount: 0,
      orphanAudioBlobsBytes: 0,
      autosavesCount: 0,
      autosavesBytes: 0,
      localStorageTotalBytes: lsAudit.totalBytes,
      localStorageAudioBytes: lsAudit.audioBytes,
      localStorageKeysCount: lsAudit.keysCount,
      checkedAt: Date.now(),
    };
  }

  const [projects, autosaves, audioBlobs] = await Promise.all([
    listRawProjectDocumentsFromDb(),
    listAutosaveSnapshots(),
    new Promise<StoredAudioBlobRecord[]>((resolve) => {
      try {
        const tx = db.transaction(STORE_AUDIO_BLOBS, 'readonly');
        const req = tx.objectStore(STORE_AUDIO_BLOBS).getAll();
        req.onsuccess = () =>
          resolve(
            Array.isArray(req.result)
              ? (req.result as StoredAudioBlobRecord[])
              : [],
          );
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    }),
  ]);

  const referenced = new Set<string>(liveProtectedAssetIds ?? []);
  let projectsBytes = 0;
  for (const doc of projects) {
    projectsBytes += estimateJsonBytes(doc);
    for (const id of collectReferencedAssetIds(doc)) referenced.add(id);
  }

  let autosavesBytes = 0;
  for (const snap of autosaves) {
    autosavesBytes += estimateJsonBytes(snap);
    for (const id of collectReferencedAssetIds(snap.document)) referenced.add(id);
  }

  let audioBlobsBytes = 0;
  let orphanAudioBlobsCount = 0;
  let orphanAudioBlobsBytes = 0;
  for (const rec of audioBlobs) {
    const sz = rec.blob?.size ?? rec.byteLength ?? 0;
    audioBlobsBytes += sz;
    if (!referenced.has(rec.assetId)) {
      orphanAudioBlobsCount += 1;
      orphanAudioBlobsBytes += sz;
    }
  }

  return {
    indexedDbAvailable: true,
    databaseName: PROJECT_DB_NAME,
    opfsAvailable,
    estimateSupported,
    quotaBytes,
    usageBytes,
    usagePercent,
    projectsCount: projects.length,
    projectsBytes,
    audioBlobsCount: audioBlobs.length,
    audioBlobsBytes,
    orphanAudioBlobsCount,
    orphanAudioBlobsBytes,
    autosavesCount: autosaves.length,
    autosavesBytes,
    localStorageTotalBytes: lsAudit.totalBytes,
    localStorageAudioBytes: lsAudit.audioBytes,
    localStorageKeysCount: lsAudit.keysCount,
    checkedAt: Date.now(),
  };
}

/**
 * One-time silent upgrade: if `voiceforge-studio-db` has no projects yet, checks
 * legacy `studioStorage.ts`, migrates to `v2`, stores in IndexedDB, and removes
 * legacy project blobs from `localStorage`.
 */
export async function migrateLegacyProjectIfNeeded(): Promise<VoiceForgeProjectDocument | null> {
  const existing = await listProjectsFromDb();
  if (existing.length > 0) {
    clearLegacyLocalStorageProjects();
    return null;
  }

  const legacy = await loadProjectLocal();
  if (!legacy) {
    clearLegacyLocalStorageProjects();
    return null;
  }

  try {
    const report = migrateProjectDocument(legacy);
    await saveProjectToDb(report.document);
    await setLastActiveProjectId(report.document.id);
    clearLegacyLocalStorageProjects();
    return report.document;
  } catch {
    clearLegacyLocalStorageProjects();
    return null;
  }
}
