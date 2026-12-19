/**
 * Versioned Project Document Schema (`PROJECT_SCHEMA_VERSION = 2`) for VoiceForge Studio.
 *
 * Guarantees:
 * - Strictly metadata-only JSON documents referencing binary audio exclusively by `assetId`
 *   (NEVER embedding Base64 audio strings in project metadata or `localStorage`).
 * - Complete preservation of scripts, pronunciation dictionary, audio asset references,
 *   waveform non-destructive edit docs & markers, multitrack tracks/clips/crossfades/
 *   automation/ducking/master channel, A/B DSP chains, custom presets across all 4 categories,
 *   preferences snapshot, and TTS provider references.
 * - 100% openable even when referenced neural TTS providers are uninstalled or disconnected.
 */

import type {
  AbSnapshotSlot,
  EffectChainConfig,
  MultitrackProject,
  WaveformEditDocument,
} from '../audio/core';
import type { TTSProviderRegistry } from '../engine/ttsRegistry';
import type { MasteringConfig, StudioPreset } from '../presets/presetTypes';
import type {
  PronunciationRule,
  ScriptBlock,
  ScriptEditorViewMode,
} from '../script/scriptTypes';
import type { StudioPreferences } from './preferencesStorage';

export const PROJECT_SCHEMA_VERSION = 2 as const;
export const PORTABLE_PROJECT_FORMAT_ID = 'voiceforge-portable-project' as const;

export interface ProjectAudioAssetRef {
  assetId: string;
  name: string;
  origin: 'imported' | 'generated';
  sampleRate: number;
  numberOfChannels: number;
  length: number;
  durationSec: number;
  byteLength: number;
  mimeType: string;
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

export interface ProjectTtsProviderRef {
  providerId: string;
  providerName: string;
  modelId?: string | null;
  voiceIds: string[];
  languages: string[];
  wasNeural: boolean;
}

export interface ProjectScriptSection {
  blocks: ScriptBlock[];
  activeBlockId: string;
  viewMode: ScriptEditorViewMode;
  pronunciationDictionary: PronunciationRule[];
}

export interface ProjectEffectsSection {
  activeSlot: AbSnapshotSlot;
  globalBypass: boolean;
  abSlotsByBlock: Record<
    string,
    {
      A: EffectChainConfig;
      B: EffectChainConfig;
    }
  >;
  assistLimiterOn: boolean;
}

export interface ProjectPresetsSnapshot {
  /** Custom user presets snapshot across all 4 categories (voice, effect, processing, mastering). */
  customPresets: StudioPreset[];
  activeMasteringPresetId: string;
  activeMasteringConfig: MasteringConfig;
}

export interface ProjectPreferencesSnapshot extends StudioPreferences {
  exportSampleRate: 24000 | 44100 | 48000;
  exportNormalize: boolean;
  exportIncludeRms: boolean;
  scriptFontSize: 'sm' | 'base';
}

export interface VoiceForgeProjectDocument {
  schemaVersion: typeof PROJECT_SCHEMA_VERSION;
  id: string;
  name: string;
  description: string;
  createdAt: number;
  updatedAt: number;
  lastOpenedAt: number;
  script: ProjectScriptSection;
  /** Binary audio references stored in IndexedDB `audioBlobs` or `.vfproj.zip` `audio/` (ZERO Base64). */
  audioAssets: ProjectAudioAssetRef[];
  /** Per-block non-destructive Waveform Editor regions, fades & markers keyed by `blockId`. */
  waveformEditDocs: Record<string, WaveformEditDocument>;
  /** Complete Multitrack Timeline + Mixer + Master Channel + VAD Ducking + Markers. */
  multitrack: MultitrackProject;
  /** Active A/B DSP slots, global bypass & safety limiter state. */
  effects: ProjectEffectsSection;
  /** Project presets snapshot across all 4 categories + active mastering profile. */
  presets: ProjectPresetsSnapshot;
  /** Project/studio preferences snapshot (local backend URL, timeouts, export defaults). */
  preferences: ProjectPreferencesSnapshot;
  /** Recorded TTS providers/models referenced by script blocks, clips, or deferred bindings. */
  ttsProviderRefs: ProjectTtsProviderRef[];
  activeProviderId: string;
  providerInitOptions: Record<string, Record<string, string | number>>;
}

export interface ProjectMigrationReport {
  document: VoiceForgeProjectDocument;
  migratedFromVersion: number;
  warnings: string[];
}

export interface ProjectSummaryItem {
  id: string;
  name: string;
  description: string;
  schemaVersion: number;
  createdAt: number;
  updatedAt: number;
  lastOpenedAt: number;
  blockCount: number;
  trackCount: number;
  clipCount: number;
  audioAssetCount: number;
  totalAudioBytes: number;
  ttsProviderRefs: ProjectTtsProviderRef[];
}

export interface AutosaveSnapshotRecord {
  projectId: string;
  projectName: string;
  savedAt: number;
  /** `updatedAt` of the last explicit save before this autosave was captured. */
  baseSavedAt: number;
  reason: string;
  document: VoiceForgeProjectDocument;
}

export interface PortableProjectManifest {
  format: typeof PORTABLE_PROJECT_FORMAT_ID;
  studio: 'VoiceForge Studio';
  schemaVersion: typeof PROJECT_SCHEMA_VERSION;
  projectId: string;
  projectName: string;
  exportedAt: string;
  audioFileCount: number;
  totalAudioBytes: number;
  audioFiles: Array<{
    assetId: string;
    path: string;
    byteLength: number;
    sampleRate: number;
    numberOfChannels: number;
    durationSec: number;
    origin: 'imported' | 'generated';
  }>;
}

export function generateProjectId(prefix = 'vfproj'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Collects EVERY `assetId` referenced anywhere inside a project document
 * (explicit `audioAssets`, `script.blocks`, `waveformEditDocs`, and `multitrack.clips`).
 */
export function collectReferencedAssetIds(
  doc: VoiceForgeProjectDocument,
): Set<string> {
  const ids = new Set<string>();
  for (const ref of doc.audioAssets) {
    if (ref?.assetId) ids.add(ref.assetId);
  }
  for (const blk of doc.script.blocks) {
    if (blk?.audioAssetId) ids.add(blk.audioAssetId);
  }
  for (const wdoc of Object.values(doc.waveformEditDocs)) {
    if (wdoc?.assetId) ids.add(wdoc.assetId);
    for (const r of wdoc?.regions ?? []) {
      if (r?.assetId) ids.add(r.assetId);
    }
  }
  for (const clip of doc.multitrack.clips) {
    if (clip?.assetId) ids.add(clip.assetId);
  }
  return ids;
}

/**
 * Builds a lightweight summary row for listing projects in Recent Projects UI.
 */
export function buildProjectSummary(
  doc: VoiceForgeProjectDocument,
): ProjectSummaryItem {
  const totalAudioBytes = doc.audioAssets.reduce(
    (acc, a) => acc + Math.max(0, a.byteLength || 0),
    0,
  );
  return {
    id: doc.id,
    name: doc.name,
    description: doc.description,
    schemaVersion: doc.schemaVersion,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    lastOpenedAt: doc.lastOpenedAt,
    blockCount: doc.script.blocks.length,
    trackCount: doc.multitrack.tracks.length,
    clipCount: doc.multitrack.clips.length,
    audioAssetCount: doc.audioAssets.length,
    totalAudioBytes,
    ttsProviderRefs: doc.ttsProviderRefs.map((r) => ({
      ...r,
      voiceIds: [...r.voiceIds],
      languages: [...r.languages],
    })),
  };
}

/**
 * Extracts deduplicated TTS provider references from script blocks, deferred
 * bindings, and audio asset metadata so projects always record which engines/models
 * they reference — even if those engines are currently uninstalled or offline.
 */
export function extractTtsProviderRefs(params: {
  blocks: readonly ScriptBlock[];
  audioAssets: readonly ProjectAudioAssetRef[];
  registry?: TTSProviderRegistry;
  existingRefs?: readonly ProjectTtsProviderRef[];
}): ProjectTtsProviderRef[] {
  const map = new Map<
    string,
    {
      providerId: string;
      providerName: string;
      modelId: string | null;
      voiceIds: Set<string>;
      languages: Set<string>;
      wasNeural: boolean;
    }
  >();

  const upsert = (
    providerId: string | null | undefined,
    opts: {
      providerName?: string;
      modelId?: string | null;
      voiceId?: string | null;
      language?: string | null;
      wasNeural?: boolean;
    },
  ) => {
    const cleanId = (providerId ?? '').trim();
    if (!cleanId || cleanId === 'local_file_attachment' || cleanId === 'multitrack_bridge') {
      return;
    }
    const registered = params.registry?.getProvider(cleanId);
    const defaultName =
      opts.providerName?.trim() ||
      registered?.name ||
      (cleanId === 'kokoro'
        ? 'Kokoro TTS (ONNX Local)'
        : cleanId === 'local-backend' || cleanId === 'local_backend'
          ? 'Servidor TTS Local (/api/v1)'
          : cleanId === 'web_speech'
            ? 'Voces del Sistema (Web Speech)'
            : cleanId === 'development_audio' || cleanId === 'dev_audio_provider'
              ? 'Development Audio Provider'
              : cleanId);
    const isNeural =
      opts.wasNeural ??
      Boolean(
        registered?.capabilities.requiresModelDownload ||
          cleanId === 'kokoro' ||
          cleanId === 'local-backend' ||
          cleanId === 'local_backend',
      );

    let entry = map.get(cleanId);
    if (!entry) {
      entry = {
        providerId: cleanId,
        providerName: defaultName,
        modelId: opts.modelId ?? registered?.getStatusDetail().loadedModelId ?? null,
        voiceIds: new Set<string>(),
        languages: new Set<string>(),
        wasNeural: isNeural,
      };
      map.set(cleanId, entry);
    } else {
      if (opts.providerName?.trim() && entry.providerName === cleanId) {
        entry.providerName = opts.providerName.trim();
      }
      if (!entry.modelId && opts.modelId) {
        entry.modelId = opts.modelId;
      }
      if (isNeural) entry.wasNeural = true;
    }

    if (opts.voiceId && opts.voiceId.trim()) {
      entry.voiceIds.add(opts.voiceId.trim());
    }
    if (opts.language && opts.language.trim()) {
      entry.languages.add(opts.language.trim());
    }
  };

  for (const prev of params.existingRefs ?? []) {
    upsert(prev.providerId, {
      providerName: prev.providerName,
      modelId: prev.modelId,
      wasNeural: prev.wasNeural,
    });
    const entry = map.get(prev.providerId);
    if (entry) {
      for (const v of prev.voiceIds) entry.voiceIds.add(v);
      for (const l of prev.languages) entry.languages.add(l);
    }
  }

  for (const blk of params.blocks) {
    if (blk.providerId) {
      const voice =
        blk.voiceId && params.registry
          ? params.registry.findVoiceByProvider(blk.providerId, blk.voiceId)?.voice
          : undefined;
      upsert(blk.providerId, {
        voiceId: blk.voiceId,
        modelId: voice?.modelId ?? null,
        language: voice?.language ?? null,
      });
    }
    if (blk.deferredVoiceBinding) {
      const db = blk.deferredVoiceBinding;
      upsert(db.targetProviderId, {
        providerName: db.targetProviderName,
        modelId: db.targetModelId ?? null,
        voiceId: db.targetVoiceId,
        language: db.language ?? null,
        wasNeural:
          db.targetProviderId === 'kokoro' ||
          db.targetProviderId === 'local-backend' ||
          db.targetProviderId === 'local_backend',
      });
    }
  }

  for (const asset of params.audioAssets) {
    if (asset.origin === 'generated' && asset.providerId) {
      upsert(asset.providerId, {
        providerName: asset.providerName,
        modelId: asset.modelId ?? null,
        voiceId: asset.voiceId ?? null,
        wasNeural: asset.isNeuralTts,
      });
    }
  }

  return Array.from(map.values()).map((e) => ({
    providerId: e.providerId,
    providerName: e.providerName,
    modelId: e.modelId,
    voiceIds: Array.from(e.voiceIds),
    languages: Array.from(e.languages),
    wasNeural: e.wasNeural,
  }));
}

/**
 * Verifies that a serialized project JSON string contains ZERO embedded Base64 audio payloads.
 */
export function containsBase64AudioPayload(serializedJson: string): boolean {
  return /data:audio\/[a-z0-9.+-]+;base64,/i.test(serializedJson);
}
