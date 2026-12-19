/**
 * Portable Project Exporter & Importer (`.vfproj.zip` & Legacy `.json`).
 *
 * - Export `.vfproj.zip`:
 *   Bundles `manifest.json`, `project.json` (clean versioned `v2` schema with ZERO Base64),
 *   and `audio/<assetId>.wav` (genuine binary 32-bit IEEE Float WAV preserving full PCM
 *   precision for every referenced audio asset).
 * - Import `.vfproj.zip` / `.json`:
 *   Verifies PKZIP CRC-32 checksums via `zipReader.ts`, runs `migrateProjectDocument`,
 *   decodes every `audio/<assetId>.wav` via the single shared `AudioContext`, stores binary
 *   blobs inside IndexedDB `audioBlobs` and the migrated project inside `projects`, and
 *   supports duplicating as a new project ID so existing projects are never clobbered.
 */

import type { AudioCore } from '../audio/core';
import { encodeWavFile } from '../audio/core/export/encoders/wavEncoder';
import { ZipEntryInput, buildZipArchive } from '../audio/core/export/zipBuilder';
import {
  decodeZipTextEntry,
  isZipBuffer,
  readZipArchive,
} from '../audio/core/export/zipReader';
import {
  StoredAudioBlobRecord,
  getAudioBlobFromDb,
  getProjectFromDb,
  saveAudioBlobToDb,
  saveProjectToDb,
} from './projectDatabase';
import { migrateProjectDocument } from './projectMigrations';
import {
  PORTABLE_PROJECT_FORMAT_ID,
  PROJECT_SCHEMA_VERSION,
  PortableProjectManifest,
  ProjectAudioAssetRef,
  VoiceForgeProjectDocument,
  collectReferencedAssetIds,
  containsBase64AudioPayload,
  generateProjectId,
} from './projectSchema';

export interface PortableExportResult {
  filename: string;
  byteLength: number;
  audioFileCount: number;
  totalAudioBytes: number;
  missingAssetIds: string[];
}

export interface PortableImportResult {
  document: VoiceForgeProjectDocument;
  migratedFromVersion: number;
  warnings: string[];
  importedAudioCount: number;
  missingAudioIds: string[];
  totalAudioBytes: number;
  sourceKind: 'vfproj_zip' | 'json';
}

function slugifyFileName(name: string): string {
  const clean = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return clean || 'proyecto_voiceforge';
}

function sanitizeAssetFileStem(assetId: string): string {
  return assetId.replace(/[^a-zA-Z0-9._-]/g, '_');
}

/**
 * Exports a complete self-contained portable `.vfproj.zip` package containing:
 * - `manifest.json`
 * - `project.json` (clean `v2` schema, zero Base64 audio)
 * - `audio/<assetId>.wav` (32-bit IEEE Float WAV binaries)
 */
export async function exportPortableProjectZip(
  doc: VoiceForgeProjectDocument,
  audioCore: AudioCore,
): Promise<PortableExportResult> {
  const encoder = new TextEncoder();
  const referencedIds = Array.from(collectReferencedAssetIds(doc));
  const refById = new Map<string, ProjectAudioAssetRef>();
  for (const r of doc.audioAssets) {
    refById.set(r.assetId, r);
  }

  const audioEntries: ZipEntryInput[] = [];
  const manifestAudioFiles: PortableProjectManifest['audioFiles'] = [];
  const missingAssetIds: string[] = [];
  let totalAudioBytes = 0;

  for (const assetId of referencedIds) {
    const safeStem = sanitizeAssetFileStem(assetId);
    const archivePath = `audio/${safeStem}.wav`;

    // Prefer live AudioAsset in AudioCore.buffers (lossless 32-bit IEEE Float WAV)
    const liveAsset = audioCore.buffers.getAsset(assetId);
    if (liveAsset && !liveAsset.isDisposed() && liveAsset.length > 0) {
      const channels = liveAsset.getAllOriginalChannelsCopy();
      const encoded = encodeWavFile(channels, liveAsset.sampleRate, {
        bitDepth: 32,
        dither: false,
      });
      audioEntries.push({
        path: archivePath,
        data: encoded.bytes,
      });
      totalAudioBytes += encoded.bytes.byteLength;
      manifestAudioFiles.push({
        assetId,
        path: archivePath,
        byteLength: encoded.bytes.byteLength,
        sampleRate: liveAsset.sampleRate,
        numberOfChannels: liveAsset.numberOfChannels,
        durationSec: liveAsset.durationSec,
        origin: liveAsset.origin === 'generated' ? 'generated' : 'imported',
      });
      continue;
    }

    // Fallback to IndexedDB binary audioBlobs store (works for exporting unopened recent projects!)
    const stored = await getAudioBlobFromDb(assetId);
    if (stored && stored.blob && stored.blob.size > 0) {
      const rawBytes = new Uint8Array(await stored.blob.arrayBuffer());
      audioEntries.push({
        path: archivePath,
        data: rawBytes,
      });
      totalAudioBytes += rawBytes.byteLength;
      manifestAudioFiles.push({
        assetId,
        path: archivePath,
        byteLength: rawBytes.byteLength,
        sampleRate: stored.sampleRate,
        numberOfChannels: stored.numberOfChannels,
        durationSec: stored.durationSec,
        origin: stored.origin,
      });
      continue;
    }

    missingAssetIds.push(assetId);
  }

  const projectJsonText = JSON.stringify(doc, null, 2);
  if (containsBase64AudioPayload(projectJsonText)) {
    throw new Error(
      'Validación fallida: el documento de proyecto no puede contener audio Base64 embebido.',
    );
  }

  const manifest: PortableProjectManifest = {
    format: PORTABLE_PROJECT_FORMAT_ID,
    studio: 'VoiceForge Studio',
    schemaVersion: PROJECT_SCHEMA_VERSION,
    projectId: doc.id,
    projectName: doc.name,
    exportedAt: new Date().toISOString(),
    audioFileCount: audioEntries.length,
    totalAudioBytes,
    audioFiles: manifestAudioFiles,
  };

  const zipEntries: ZipEntryInput[] = [
    {
      path: 'manifest.json',
      data: encoder.encode(JSON.stringify(manifest, null, 2)),
    },
    {
      path: 'project.json',
      data: encoder.encode(projectJsonText),
    },
    ...audioEntries,
  ];

  const archive = buildZipArchive(zipEntries);
  const filename = `${slugifyFileName(doc.name)}.vfproj.zip`;
  audioCore.exporter.triggerDownload(archive.blob, filename);

  return {
    filename,
    byteLength: archive.bytes.byteLength,
    audioFileCount: audioEntries.length,
    totalAudioBytes,
    missingAssetIds,
  };
}

/**
 * Remaps every `assetId` inside a project document using a replacement map so
 * duplicating a project or importing as a new copy never collides with existing assets.
 */
export function remapDocumentAssetIds(
  doc: VoiceForgeProjectDocument,
  idMap: Map<string, string>,
): VoiceForgeProjectDocument {
  const mapId = (id: string | null | undefined): string | null => {
    if (!id) return null;
    return idMap.get(id) ?? id;
  };

  const nextBlocks = doc.script.blocks.map((b) => ({
    ...b,
    audioAssetId: mapId(b.audioAssetId),
  }));

  const nextAudioAssets = doc.audioAssets.map((a) => ({
    ...a,
    assetId: idMap.get(a.assetId) ?? a.assetId,
  }));

  const nextWaveformDocs: typeof doc.waveformEditDocs = {};
  for (const [blkId, wdoc] of Object.entries(doc.waveformEditDocs)) {
    nextWaveformDocs[blkId] = {
      ...wdoc,
      assetId: idMap.get(wdoc.assetId) ?? wdoc.assetId,
      regions: wdoc.regions.map((r) => ({
        ...r,
        assetId: idMap.get(r.assetId) ?? r.assetId,
      })),
    };
  }

  const nextClips = doc.multitrack.clips.map((c) => ({
    ...c,
    assetId: idMap.get(c.assetId) ?? c.assetId,
  }));

  return {
    ...doc,
    script: {
      ...doc.script,
      blocks: nextBlocks,
    },
    audioAssets: nextAudioAssets,
    waveformEditDocs: nextWaveformDocs,
    multitrack: {
      ...doc.multitrack,
      clips: nextClips,
    },
  };
}

/**
 * Imports a portable `.vfproj.zip` archive OR a legacy/v2 `.json` project file,
 * migrating schema versions cleanly, decoding all bundled WAV binaries via the
 * shared `AudioContext`, storing them into IndexedDB `audioBlobs` and `projects`,
 * and NEVER triggering any neural TTS model download.
 */
export async function importPortableProjectFile(
  file: File,
  audioCore: AudioCore,
  options?: { duplicateAsNewId?: boolean },
): Promise<PortableImportResult> {
  if (!file || file.size === 0) {
    throw new Error('El archivo seleccionado está vacío.');
  }

  const arrayBuffer = await file.arrayBuffer();
  const isZip =
    isZipBuffer(arrayBuffer) ||
    file.name.toLowerCase().endsWith('.zip');

  const duplicateAsNewId = options?.duplicateAsNewId ?? true;

  if (!isZip) {
    // Legacy or metadata-only `.json` project import
    const text = new TextDecoder('utf-8').decode(new Uint8Array(arrayBuffer));
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error(
        'No se pudo analizar el archivo JSON: formato JSON inválido.',
      );
    }

    const migration = migrateProjectDocument(parsed);
    let doc = migration.document;
    const warnings = [...migration.warnings];

    const existingConflict = await getProjectFromDb(doc.id);
    if (duplicateAsNewId || existingConflict) {
      doc = {
        ...doc,
        id: generateProjectId('vfproj'),
        name: existingConflict ? `${doc.name} (Importado)` : doc.name,
        updatedAt: Date.now(),
        lastOpenedAt: Date.now(),
      };
    }

    const referencedIds = Array.from(collectReferencedAssetIds(doc));
    const missingAudioIds: string[] = [];
    for (const assetId of referencedIds) {
      const existingBlob = await getAudioBlobFromDb(assetId);
      if (!existingBlob) missingAudioIds.push(assetId);
    }
    if (missingAudioIds.length > 0) {
      warnings.push(
        `Este archivo JSON solo contiene metadatos: ${missingAudioIds.length} recurso(s) de audio no estaban incluidos. Usa paquetes portables .vfproj.zip para incluir el audio binario.`,
      );
    }

    const saved = await saveProjectToDb(doc);
    if (!saved.ok) {
      throw new Error(saved.error || 'No se pudo guardar el proyecto importado.');
    }

    return {
      document: doc,
      migratedFromVersion: migration.migratedFromVersion,
      warnings,
      importedAudioCount: 0,
      missingAudioIds,
      totalAudioBytes: 0,
      sourceKind: 'json',
    };
  }

  // --- PORTABLE `.vfproj.zip` IMPORT ---
  const zip = await readZipArchive(arrayBuffer);
  const projectEntryBytes = zip.byPath.get('project.json');
  if (!projectEntryBytes) {
    throw new Error(
      'Paquete .vfproj.zip inválido: falta el archivo obligatorio «project.json».',
    );
  }

  let parsedProject: unknown;
  try {
    parsedProject = JSON.parse(decodeZipTextEntry(projectEntryBytes));
  } catch {
    throw new Error(
      'Paquete .vfproj.zip dañado: «project.json» no contiene JSON válido.',
    );
  }

  let manifest: PortableProjectManifest | null = null;
  const manifestBytes = zip.byPath.get('manifest.json');
  if (manifestBytes) {
    try {
      manifest = JSON.parse(
        decodeZipTextEntry(manifestBytes),
      ) as PortableProjectManifest;
    } catch {
      manifest = null;
    }
  }

  const migration = migrateProjectDocument(parsedProject);
  let doc = migration.document;
  const warnings = [...migration.warnings];

  const existingConflict = await getProjectFromDb(doc.id);
  const shouldAssignNewIds = Boolean(duplicateAsNewId || existingConflict);

  const originalReferencedIds = Array.from(collectReferencedAssetIds(doc));
  const assetIdMap = new Map<string, string>();
  const now = Date.now();

  if (shouldAssignNewIds) {
    for (const oldId of originalReferencedIds) {
      assetIdMap.set(
        oldId,
        `${oldId}_imp_${now.toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      );
    }
    doc = remapDocumentAssetIds(doc, assetIdMap);
    doc = {
      ...doc,
      id: generateProjectId('vfproj'),
      name: existingConflict ? `${doc.name} (Importado)` : doc.name,
      updatedAt: now,
      lastOpenedAt: now,
    };
  }

  // Build map from oldAssetId -> archive WAV path
  const audioPathByOldId = new Map<string, string>();
  if (manifest?.audioFiles) {
    for (const af of manifest.audioFiles) {
      if (af.assetId && af.path) {
        audioPathByOldId.set(af.assetId, af.path);
      }
    }
  }

  const refByNewId = new Map<string, ProjectAudioAssetRef>();
  for (const ref of doc.audioAssets) {
    refByNewId.set(ref.assetId, ref);
  }

  let importedAudioCount = 0;
  let totalAudioBytes = 0;
  const missingAudioIds: string[] = [];

  for (const oldAssetId of originalReferencedIds) {
    const targetAssetId = assetIdMap.get(oldAssetId) ?? oldAssetId;
    const expectedPath =
      audioPathByOldId.get(oldAssetId) ??
      `audio/${sanitizeAssetFileStem(oldAssetId)}.wav`;
    const wavBytes =
      zip.byPath.get(expectedPath) ??
      zip.byPath.get(`audio/${oldAssetId}.wav`);

    if (!wavBytes || wavBytes.byteLength === 0) {
      missingAudioIds.push(targetAssetId);
      continue;
    }

    try {
      const exactBuf = wavBytes.buffer.slice(
        wavBytes.byteOffset,
        wavBytes.byteOffset + wavBytes.byteLength,
      ) as ArrayBuffer;
      const refMeta = refByNewId.get(targetAssetId);

      // Decode through the ONE shared AudioContext and register immediately in AudioCore.buffers
      const decoded = await audioCore.buffers.decodeArrayBuffer(exactBuf, {
        id: targetAssetId,
        name: refMeta?.name || targetAssetId,
        origin: refMeta?.origin === 'generated' ? 'generated' : 'imported',
        register: true,
        metadata: {
          sourceFileName: refMeta?.sourceFileName,
          formatLabel: refMeta?.formatLabel ?? 'WAV',
          mimeType: 'audio/wav',
          fileSizeBytes: wavBytes.byteLength,
          originalChannels: refMeta?.originalChannels,
          providerLabel: refMeta?.providerName,
          voiceLabel: refMeta?.voiceName,
        },
      });

      const wavBlob = new Blob([exactBuf], { type: 'audio/wav' });
      const blobRecord: StoredAudioBlobRecord = {
        assetId: targetAssetId,
        name: refMeta?.name || targetAssetId,
        origin: refMeta?.origin === 'generated' ? 'generated' : 'imported',
        sampleRate: decoded.sampleRate,
        numberOfChannels: decoded.numberOfChannels,
        length: decoded.audioBuffer.length,
        durationSec: decoded.durationSec,
        byteLength: wavBlob.size,
        mimeType: 'audio/wav',
        blob: wavBlob,
        sourceFileName: refMeta?.sourceFileName,
        formatLabel: refMeta?.formatLabel ?? 'WAV',
        originalChannels: refMeta?.originalChannels ?? decoded.numberOfChannels,
        fileSizeBytes: wavBlob.size,
        providerId: refMeta?.providerId,
        providerName: refMeta?.providerName,
        modelId: refMeta?.modelId,
        voiceId: refMeta?.voiceId,
        voiceName: refMeta?.voiceName,
        backendLabel: refMeta?.backendLabel,
        isNeuralTts: refMeta?.isNeuralTts,
        createdAt: refMeta?.createdAt ?? now,
        updatedAt: now,
      };

      await saveAudioBlobToDb(blobRecord);
      importedAudioCount += 1;
      totalAudioBytes += wavBlob.size;

      // Ensure doc.audioAssets contains up-to-date metadata
      const { blob: _omit, ...cleanRef } = blobRecord;
      void _omit;
      refByNewId.set(targetAssetId, cleanRef);
    } catch (err) {
      warnings.push(
        `No se pudo decodificar «${expectedPath}»: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      missingAudioIds.push(targetAssetId);
    }
  }

  doc = {
    ...doc,
    audioAssets: Array.from(refByNewId.values()),
  };

  const saved = await saveProjectToDb(doc);
  if (!saved.ok) {
    throw new Error(saved.error || 'No se pudo guardar el proyecto en IndexedDB.');
  }

  return {
    document: doc,
    migratedFromVersion: migration.migratedFromVersion,
    warnings,
    importedAudioCount,
    missingAudioIds,
    totalAudioBytes,
    sourceKind: 'vfproj_zip',
  };
}
