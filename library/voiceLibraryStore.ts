import { AudioCore, getAudioCore } from '../audio/core';
import type {
  EngineAvailabilityState,
  TTSProvider,
  TTSVoice,
} from '../engine/ttsProvider';
import type { TTSProviderRegistry } from '../engine/ttsRegistry';
import {
  deletePersistedVoiceSample,
  loadPersistedVoiceSamples,
  loadVoiceLibraryState,
  savePersistedVoiceSample,
  saveVoiceLibraryState,
} from './voiceLibraryStorage';
import {
  ProviderCatalogSummary,
  VoiceCharacteristics,
  VoiceCollection,
  VoiceFolder,
  VoiceLibraryFacets,
  VoiceLibraryFilters,
  VoiceLibraryPersistedState,
  VoiceLibrarySnapshot,
  VoiceLibraryViewMode,
  VoiceResource,
  VoiceStoredSample,
  makeStableVoiceId,
} from './voiceLibraryTypes';

const MAX_COMPARE_VOICES = 6;
const MAX_RECENTS = 60;

type StoreListener = () => void;

const AVAILABILITY_RANK: Record<EngineAvailabilityState, number> = {
  available: 0,
  disconnected: 1,
  not_installed: 2,
};

function sanitizeDocumentedString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (
    lower === 'local-pcm' ||
    lower === 'no documentado' ||
    lower === 'no documentada' ||
    lower === 'unknown'
  ) {
    return null;
  }
  return trimmed;
}

function dedupeTags(providerTags: string[], customTags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of [...providerTags, ...customTags]) {
    const clean = t.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out;
}

function makeSampleAssetId(stableVoiceId: string): string {
  const safe = stableVoiceId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `vlib_sample_${safe}`;
}

/**
 * Engine-independent Voice & Vocal Resource Library reactive store.
 *
 * STRICT DECOUPLING:
 * - Zero imports from any concrete TTS provider (`KokoroTTSProvider`,
 *   `WebSpeechTTSProvider`, `DevelopmentAudioProvider`, `LocalBackendProvider`).
 * - Consumes ONLY the abstract `TTSProviderRegistry` / `TTSProvider` interfaces
 *   and `AudioCore` (`AudioBufferManager`, `AudioAnalyzer`).
 * - Automatically reconciles voices whenever any existing or future provider
 *   registers, connects, updates its voice catalog, changes availability, or disconnects.
 * - Never invents fake voices, languages, accents, licenses, or placeholder audio samples.
 */
export class VoiceLibraryStore {
  private readonly registry: TTSProviderRegistry;
  private readonly audioCore: AudioCore;

  private persisted: VoiceLibraryPersistedState;
  private userAttachedSamples = new Map<string, VoiceStoredSample>();
  private compareIds: string[] = [];

  private version = 0;
  private snapshot: VoiceLibrarySnapshot;
  private listeners = new Set<StoreListener>();

  private unsubRegistryEvents: () => void;
  private unsubAudioBuffers: () => void;

  constructor(registry: TTSProviderRegistry, audioCore?: AudioCore) {
    this.registry = registry;
    this.audioCore = audioCore ?? getAudioCore();
    this.persisted = loadVoiceLibraryState();

    this.snapshot = this.buildSnapshot();

    // Automatic reactive synchronization with ANY existing or future TTSProvider
    this.unsubRegistryEvents = this.registry.subscribeEvents(() => {
      this.reconcile();
    });

    // Reconcile whenever AudioCore buffers change (e.g. imported/released AudioAssets)
    this.unsubAudioBuffers = this.audioCore.buffers.subscribe(() => {
      this.reconcile();
    });

    // Hydrate real user-attached PCM samples stored in IndexedDB (zero neural downloads)
    void this.hydratePersistedSamples();
  }

  private async hydratePersistedSamples(): Promise<void> {
    try {
      const records = await loadPersistedVoiceSamples();
      if (records.length === 0) return;
      let added = 0;
      for (const rec of records) {
        if (!rec.pcmBuffer || rec.pcmBuffer.byteLength === 0) continue;
        const pcm = new Float32Array(rec.pcmBuffer.slice(0));
        if (pcm.length === 0) continue;
        const assetId = rec.assetId || makeSampleAssetId(rec.voiceResourceId);
        if (!this.audioCore.buffers.getAsset(assetId)) {
          this.audioCore.buffers.registerPcm(pcm, rec.sampleRate || 44100, {
            id: assetId,
            name: rec.fileName,
            origin: rec.origin,
            metadata: {
              sourceFileName: rec.fileName,
              formatLabel: rec.formatLabel,
              fileSizeBytes: rec.fileSizeBytes,
            },
          });
        }
        this.userAttachedSamples.set(rec.voiceResourceId, {
          assetId,
          fileName: rec.fileName,
          durationSec:
            rec.durationSec || pcm.length / Math.max(1, rec.sampleRate || 44100),
          sampleRate: rec.sampleRate || 44100,
          origin: rec.origin,
          peakDbfs: rec.peakDbfs,
          rmsDbfs: rec.rmsDbfs,
          formatLabel: rec.formatLabel,
          fileSizeBytes: rec.fileSizeBytes,
          attachedAt: rec.attachedAt || Date.now(),
          userAttached: true,
        });
        added++;
      }
      if (added > 0) {
        this.reconcile();
      }
    } catch {
      // Ignore IndexedDB hydration errors cleanly
    }
  }

  subscribe(listener: StoreListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): VoiceLibrarySnapshot {
    return this.snapshot;
  }

  getVoiceById(stableId: string): VoiceResource | undefined {
    return this.snapshot.voices.find((v) => v.id === stableId);
  }

  getVoiceByProviderAndVoiceId(
    providerId: string,
    voiceId: string,
  ): VoiceResource | undefined {
    return this.getVoiceById(makeStableVoiceId(providerId, voiceId));
  }

  getProtectedSampleAssetIds(): string[] {
    const ids = new Set<string>();
    for (const s of this.userAttachedSamples.values()) {
      if (s.assetId) ids.add(s.assetId);
    }
    for (const v of this.snapshot.voices) {
      if (v.sampleAudio?.assetId) {
        ids.add(v.sampleAudio.assetId);
      }
    }
    return Array.from(ids);
  }

  private persist(): void {
    saveVoiceLibraryState(this.persisted);
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  reconcile(): void {
    this.version += 1;
    this.snapshot = this.buildSnapshot();
    this.emit();
  }

  private resolveSampleForVoice(
    stableId: string,
    voice: TTSVoice,
  ): VoiceStoredSample | null {
    // 1. User-attached real sample takes precedence when backed by live AudioAsset
    const userSample = this.userAttachedSamples.get(stableId);
    if (userSample) {
      const asset = this.audioCore.buffers.getAsset(userSample.assetId);
      if (asset && !asset.isDisposed()) {
        return userSample;
      }
    }

    // 2. Provider-supplied real AudioAsset sample (e.g. imported local audio files)
    if (voice.sampleAssetId) {
      const asset = this.audioCore.buffers.getAsset(voice.sampleAssetId);
      if (asset && !asset.isDisposed() && asset.length > 0) {
        const analysis = this.audioCore.analyzer.analyze(asset);
        const assetMeta = asset.getOriginalMetadata();
        return {
          assetId: asset.id,
          fileName:
            voice.sampleMetadata?.fileName ||
            assetMeta.sourceFileName ||
            voice.name,
          durationSec: asset.durationSec,
          sampleRate: asset.sampleRate,
          origin: asset.origin === 'generated' ? 'generated' : 'imported',
          peakDbfs: analysis.peakDb,
          rmsDbfs: analysis.rmsDb,
          formatLabel:
            voice.sampleMetadata?.formatLabel || assetMeta.formatLabel,
          fileSizeBytes:
            voice.sampleMetadata?.fileSizeBytes || assetMeta.fileSizeBytes,
          attachedAt: voice.sampleMetadata?.importedAt || asset.createdAt,
          userAttached: false,
        };
      }
    }

    // 3. Strictly honest: NEVER invent a placeholder sample
    return null;
  }

  private mapProviderVoiceToResource(
    provider: TTSProvider,
    voice: TTSVoice,
    favoritesSet: Set<string>,
    folderIndex: Map<string, string[]>,
    collectionIndex: Map<string, string[]>,
  ): VoiceResource {
    const stableId = makeStableVoiceId(provider.id, voice.id);
    const availability = provider.getEngineState();
    const statusDetail = provider.getStatusDetail();
    const overlay = this.persisted.userOverlays[stableId];

    const documentedLanguage = voice.isImportedSample
      ? null
      : sanitizeDocumentedString(voice.language);
    const documentedLanguageLabel = documentedLanguage
      ? sanitizeDocumentedString(voice.languageLabel) ?? documentedLanguage
      : null;
    const documentedAccent = sanitizeDocumentedString(voice.accent);
    const documentedModelId =
      sanitizeDocumentedString(voice.modelId) ??
      (voice.isImportedSample
        ? null
        : sanitizeDocumentedString(statusDetail.loadedModelId));
    const documentedLicense = sanitizeDocumentedString(voice.license);

    const providerChars = voice.vocalCharacteristics ?? {};
    const documentedGender =
      providerChars.gender ??
      (voice.gender && voice.gender !== 'neutral' ? voice.gender : undefined);

    const vocalCharacteristics: VoiceCharacteristics = {
      ...(documentedGender ? { gender: documentedGender } : {}),
      ...(providerChars.timbre ? { timbre: providerChars.timbre } : {}),
      ...(providerChars.style || voice.style
        ? { style: providerChars.style ?? voice.style }
        : {}),
      ...(providerChars.pitchProfile
        ? { pitchProfile: providerChars.pitchProfile }
        : {}),
      ...(overlay?.notes || providerChars.notes
        ? { notes: overlay?.notes ?? providerChars.notes }
        : {}),
      ...(providerChars.custom ? { custom: { ...providerChars.custom } } : {}),
    };

    const providerTags = Array.isArray(voice.tags)
      ? voice.tags.filter((t) => typeof t === 'string' && t.trim().length > 0)
      : [];
    const customTags = overlay?.customTags ? [...overlay.customTags] : [];
    const tags = dedupeTags(providerTags, customTags);

    const sampleAudio = this.resolveSampleForVoice(stableId, voice);
    const sampleRate =
      sampleAudio?.sampleRate ??
      (voice.sampleMetadata?.sampleRate && voice.sampleMetadata.sampleRate > 0
        ? voice.sampleMetadata.sampleRate
        : provider.sampleRate > 0
          ? provider.sampleRate
          : null);

    return {
      id: stableId,
      voiceId: voice.id,
      name: voice.name,
      sourceEngine: {
        providerId: provider.id,
        providerName: provider.name,
      },
      modelId: documentedModelId,
      language: documentedLanguage,
      languageLabel: documentedLanguageLabel,
      accent: documentedAccent,
      vocalCharacteristics,
      providerTags,
      customTags,
      tags,
      license: documentedLicense,
      availability,
      capabilities: {
        outputsPcmBuffer: Boolean(provider.capabilities.outputsPcmBuffer),
        supportsWavExport: Boolean(provider.capabilities.supportsWavExport),
        supportsDspProcessing: Boolean(
          provider.capabilities.supportsDspProcessing,
        ),
        supportsCancellation: Boolean(
          provider.capabilities.supportsCancellation,
        ),
        requiresModelDownload: Boolean(
          provider.capabilities.requiresModelDownload,
        ),
        generatesSpeechFromText:
          provider.capabilities.generatesSpeechFromText ??
          !provider.capabilities.isTestEnvironment,
        isTestEnvironment: Boolean(provider.capabilities.isTestEnvironment),
        sampleRate,
      },
      sampleAudio,
      isFavorite: favoritesSet.has(stableId),
      lastUsedAt: this.persisted.recents[stableId] ?? null,
      folderIds: folderIndex.get(stableId) ?? [],
      collectionIds: collectionIndex.get(stableId) ?? [],
      samplePhrase: voice.samplePhrase,
      isImportedSample: Boolean(voice.isImportedSample),
      systemVoiceURI: voice.systemVoiceURI,
      verified: Boolean(voice.verified),
      extensions: voice.extensions ? { ...voice.extensions } : {},
    };
  }

  private buildSnapshot(): VoiceLibrarySnapshot {
    const favoritesSet = new Set(this.persisted.favorites);
    const folderIndex = new Map<string, string[]>();
    for (const folder of this.persisted.folders) {
      for (const vid of folder.voiceIds) {
        const list = folderIndex.get(vid);
        if (list) list.push(folder.id);
        else folderIndex.set(vid, [folder.id]);
      }
    }

    const collectionIndex = new Map<string, string[]>();
    for (const col of this.persisted.collections) {
      for (const vid of col.voiceIds) {
        const list = collectionIndex.get(vid);
        if (list) list.push(col.id);
        else collectionIndex.set(vid, [col.id]);
      }
    }

    const voices: VoiceResource[] = [];
    const providerSummaries: ProviderCatalogSummary[] = [];

    for (const provider of this.registry.listProviders()) {
      const providerVoices = provider.getVoices();
      const availability = provider.getEngineState();

      providerSummaries.push({
        providerId: provider.id,
        providerName: provider.name,
        subtitle: provider.subtitle,
        availability,
        voiceCount: providerVoices.length,
        requiresModelDownload: Boolean(
          provider.capabilities.requiresModelDownload,
        ),
        isTestEnvironment: Boolean(provider.capabilities.isTestEnvironment),
        isLocalHttpServer: Boolean(provider.capabilities.isLocalHttpServer),
      });

      for (const v of providerVoices) {
        voices.push(
          this.mapProviderVoiceToResource(
            provider,
            v,
            favoritesSet,
            folderIndex,
            collectionIndex,
          ),
        );
      }
    }

    // Keep only compareIds that still exist in active catalog
    const activeVoiceIds = new Set(voices.map((v) => v.id));
    this.compareIds = this.compareIds.filter((id) => activeVoiceIds.has(id));

    const facets = this.computeFacets(voices, providerSummaries);

    return {
      version: this.version,
      voices,
      providerSummaries,
      folders: this.persisted.folders.map((f) => ({
        ...f,
        voiceIds: [...f.voiceIds],
      })),
      collections: this.persisted.collections.map((c) => ({
        ...c,
        voiceIds: [...c.voiceIds],
      })),
      compareIds: [...this.compareIds],
      viewMode: this.persisted.viewMode,
      facets,
    };
  }

  private computeFacets(
    voices: VoiceResource[],
    providerSummaries: ProviderCatalogSummary[],
  ): VoiceLibraryFacets {
    const providerCounts = new Map<string, { name: string; count: number }>();
    for (const p of providerSummaries) {
      providerCounts.set(p.providerId, {
        name: p.providerName,
        count: p.voiceCount,
      });
    }

    const langMap = new Map<string, { label: string; count: number }>();
    const accentMap = new Map<string, number>();
    const tagMap = new Map<string, number>();

    for (const v of voices) {
      if (v.language) {
        const existing = langMap.get(v.language);
        if (existing) existing.count += 1;
        else {
          langMap.set(v.language, {
            label: v.languageLabel ?? v.language,
            count: 1,
          });
        }
      }
      if (v.accent) {
        accentMap.set(v.accent, (accentMap.get(v.accent) ?? 0) + 1);
      }
      for (const tag of v.tags) {
        tagMap.set(tag, (tagMap.get(tag) ?? 0) + 1);
      }
    }

    return {
      providers: Array.from(providerCounts.entries()).map(([id, info]) => ({
        id,
        name: info.name,
        count: info.count,
      })),
      languages: Array.from(langMap.entries())
        .map(([value, info]) => ({
          value,
          label: info.label,
          count: info.count,
        }))
        .sort((a, b) => a.label.localeCompare(b.label, 'es')),
      accents: Array.from(accentMap.entries())
        .map(([value, count]) => ({ value, count }))
        .sort((a, b) => a.value.localeCompare(b.value, 'es')),
      tags: Array.from(tagMap.entries())
        .map(([value, count]) => ({ value, count }))
        .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, 'es')),
    };
  }

  // ============================================================================
  // SEARCH, COMBINABLE FILTERS & SORTING
  // ============================================================================

  countActiveFilters(filters: VoiceLibraryFilters): number {
    let count = 0;
    if (filters.providerId) count++;
    if (filters.language) count++;
    if (filters.accent) count++;
    if (filters.availability !== 'all') count++;
    if (filters.onlyWavExportable) count++;
    if (filters.onlyWithSample) count++;
    if (filters.onlyTextSynthesis) count++;
    if (filters.onlyDspSupported) count++;
    if (filters.selectedTags.length > 0) count += filters.selectedTags.length;
    return count;
  }

  getFilteredVoices(filters: VoiceLibraryFilters): VoiceResource[] {
    const q = filters.search.trim().toLowerCase();
    const requiredTags = filters.selectedTags.map((t) => t.toLowerCase());

    const filtered = this.snapshot.voices.filter((v) => {
      // 1. Organization Scope
      if (filters.scope === 'favorites' && !v.isFavorite) return false;
      if (filters.scope === 'recents' && v.lastUsedAt === null) return false;
      if (filters.scope === 'folders') {
        if (filters.selectedFolderId) {
          if (!v.folderIds.includes(filters.selectedFolderId)) return false;
        } else if (v.folderIds.length === 0) {
          return false;
        }
      }
      if (filters.scope === 'collections') {
        if (filters.selectedCollectionId) {
          if (!v.collectionIds.includes(filters.selectedCollectionId)) {
            return false;
          }
        } else if (v.collectionIds.length === 0) {
          return false;
        }
      }

      // 2. Combinable Filters
      if (filters.providerId && v.sourceEngine.providerId !== filters.providerId) {
        return false;
      }
      if (filters.language && v.language !== filters.language) {
        return false;
      }
      if (filters.accent && v.accent !== filters.accent) {
        return false;
      }
      if (
        filters.availability !== 'all' &&
        v.availability !== filters.availability
      ) {
        return false;
      }
      if (filters.onlyWavExportable && !v.capabilities.supportsWavExport) {
        return false;
      }
      if (filters.onlyWithSample && !v.sampleAudio) {
        return false;
      }
      if (filters.onlyTextSynthesis && !v.capabilities.generatesSpeechFromText) {
        return false;
      }
      if (filters.onlyDspSupported && !v.capabilities.supportsDspProcessing) {
        return false;
      }
      if (requiredTags.length > 0) {
        const lowerTags = new Set(v.tags.map((t) => t.toLowerCase()));
        for (const rt of requiredTags) {
          if (!lowerTags.has(rt)) return false;
        }
      }

      // 3. Real-time Search across all documented & user fields
      if (q) {
        const haystack = [
          v.name,
          v.id,
          v.voiceId,
          v.modelId ?? '',
          v.sourceEngine.providerName,
          v.sourceEngine.providerId,
          v.language ?? '',
          v.languageLabel ?? '',
          v.accent ?? '',
          v.license ?? '',
          v.vocalCharacteristics.gender ?? '',
          v.vocalCharacteristics.timbre ?? '',
          v.vocalCharacteristics.style ?? '',
          v.vocalCharacteristics.pitchProfile ?? '',
          v.vocalCharacteristics.notes ?? '',
          v.sampleAudio?.fileName ?? '',
          ...v.tags,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });

    // 4. Multi-mode Sorting
    const dir = filters.sortDir === 'desc' ? -1 : 1;
    const effectiveSortBy =
      filters.scope === 'recents' && filters.sortBy === 'name'
        ? 'recent'
        : filters.sortBy;

    return [...filtered].sort((a, b) => {
      let cmp = 0;
      switch (effectiveSortBy) {
        case 'engine':
          cmp = a.sourceEngine.providerName.localeCompare(
            b.sourceEngine.providerName,
            'es',
          );
          break;
        case 'language': {
          const la = a.languageLabel ?? a.language ?? '\uffff';
          const lb = b.languageLabel ?? b.language ?? '\uffff';
          cmp = la.localeCompare(lb, 'es');
          break;
        }
        case 'availability':
          cmp =
            AVAILABILITY_RANK[a.availability] -
            AVAILABILITY_RANK[b.availability];
          break;
        case 'recent': {
          const ra = a.lastUsedAt ?? 0;
          const rb = b.lastUsedAt ?? 0;
          cmp = rb - ra; // Most recent first on asc
          break;
        }
        case 'favorites':
          cmp = (b.isFavorite ? 1 : 0) - (a.isFavorite ? 1 : 0);
          break;
        case 'sample':
          cmp = (b.sampleAudio ? 1 : 0) - (a.sampleAudio ? 1 : 0);
          break;
        case 'name':
        default:
          cmp = a.name.localeCompare(b.name, 'es');
          break;
      }
      if (cmp !== 0) return cmp * dir;
      return a.name.localeCompare(b.name, 'es');
    });
  }

  // ============================================================================
  // VIEW MODE, FAVORITES, RECENTS, TAGS & USER NOTES
  // ============================================================================

  setViewMode(mode: VoiceLibraryViewMode): void {
    if (this.persisted.viewMode === mode) return;
    this.persisted.viewMode = mode;
    this.persist();
    this.reconcile();
  }

  toggleFavorite(stableId: string): boolean {
    const idx = this.persisted.favorites.indexOf(stableId);
    let nextVal: boolean;
    if (idx >= 0) {
      this.persisted.favorites.splice(idx, 1);
      nextVal = false;
    } else {
      this.persisted.favorites.push(stableId);
      nextVal = true;
    }
    this.persist();
    this.reconcile();
    return nextVal;
  }

  recordRecent(stableId: string): void {
    this.persisted.recents[stableId] = Date.now();
    const entries = Object.entries(this.persisted.recents).sort(
      (a, b) => b[1] - a[1],
    );
    if (entries.length > MAX_RECENTS) {
      this.persisted.recents = Object.fromEntries(entries.slice(0, MAX_RECENTS));
    }
    this.persist();
    this.reconcile();
  }

  addCustomTag(stableId: string, rawTag: string): boolean {
    const clean = rawTag.trim();
    if (!clean) return false;
    const overlay = this.persisted.userOverlays[stableId] ?? { customTags: [] };
    if (
      overlay.customTags.some((t) => t.toLowerCase() === clean.toLowerCase())
    ) {
      return false;
    }
    overlay.customTags = [...overlay.customTags, clean];
    this.persisted.userOverlays[stableId] = overlay;
    this.persist();
    this.reconcile();
    return true;
  }

  removeCustomTag(stableId: string, tag: string): void {
    const overlay = this.persisted.userOverlays[stableId];
    if (!overlay) return;
    overlay.customTags = overlay.customTags.filter(
      (t) => t.toLowerCase() !== tag.toLowerCase(),
    );
    this.persist();
    this.reconcile();
  }

  setUserNotes(stableId: string, notes: string): void {
    const overlay = this.persisted.userOverlays[stableId] ?? { customTags: [] };
    const trimmed = notes.trim();
    overlay.notes = trimmed || undefined;
    this.persisted.userOverlays[stableId] = overlay;
    this.persist();
    this.reconcile();
  }

  // ============================================================================
  // FOLDERS & COLLECTIONS (PERSISTED IN LOCALSTORAGE)
  // ============================================================================

  createFolder(name: string): VoiceFolder | null {
    const clean = name.trim();
    if (!clean) return null;
    const folder: VoiceFolder = {
      id: `folder_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: clean,
      createdAt: Date.now(),
      voiceIds: [],
    };
    this.persisted.folders.push(folder);
    this.persist();
    this.reconcile();
    return folder;
  }

  renameFolder(folderId: string, nextName: string): boolean {
    const clean = nextName.trim();
    if (!clean) return false;
    const folder = this.persisted.folders.find((f) => f.id === folderId);
    if (!folder) return false;
    folder.name = clean;
    this.persist();
    this.reconcile();
    return true;
  }

  deleteFolder(folderId: string): void {
    this.persisted.folders = this.persisted.folders.filter(
      (f) => f.id !== folderId,
    );
    this.persist();
    this.reconcile();
  }

  toggleVoiceInFolder(stableId: string, folderId: string): boolean {
    const folder = this.persisted.folders.find((f) => f.id === folderId);
    if (!folder) return false;
    const idx = folder.voiceIds.indexOf(stableId);
    let assigned: boolean;
    if (idx >= 0) {
      folder.voiceIds.splice(idx, 1);
      assigned = false;
    } else {
      folder.voiceIds.push(stableId);
      assigned = true;
    }
    this.persist();
    this.reconcile();
    return assigned;
  }

  createCollection(name: string, description?: string): VoiceCollection | null {
    const clean = name.trim();
    if (!clean) return null;
    const col: VoiceCollection = {
      id: `col_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: clean,
      description: description?.trim() || undefined,
      createdAt: Date.now(),
      voiceIds: [],
    };
    this.persisted.collections.push(col);
    this.persist();
    this.reconcile();
    return col;
  }

  renameCollection(collectionId: string, nextName: string): boolean {
    const clean = nextName.trim();
    if (!clean) return false;
    const col = this.persisted.collections.find((c) => c.id === collectionId);
    if (!col) return false;
    col.name = clean;
    this.persist();
    this.reconcile();
    return true;
  }

  deleteCollection(collectionId: string): void {
    this.persisted.collections = this.persisted.collections.filter(
      (c) => c.id !== collectionId,
    );
    this.persist();
    this.reconcile();
  }

  toggleVoiceInCollection(stableId: string, collectionId: string): boolean {
    const col = this.persisted.collections.find((c) => c.id === collectionId);
    if (!col) return false;
    const idx = col.voiceIds.indexOf(stableId);
    let assigned: boolean;
    if (idx >= 0) {
      col.voiceIds.splice(idx, 1);
      assigned = false;
    } else {
      col.voiceIds.push(stableId);
      assigned = true;
    }
    this.persist();
    this.reconcile();
    return assigned;
  }

  // ============================================================================
  // REAL STORED AUDIO SAMPLES (ZERO NEURAL DOWNLOADS, SHARED AUDIOCORE)
  // ============================================================================

  async attachSampleFromFile(
    stableId: string,
    file: File,
  ): Promise<VoiceStoredSample> {
    const assetId = makeSampleAssetId(stableId);
    const asset = await this.audioCore.buffers.importFromFile(file, {
      id: assetId,
      name: file.name,
    });
    const analysis = this.audioCore.analyzer.analyze(asset);
    const assetMeta = asset.getOriginalMetadata();
    const monoCopy = asset.getMonoPreviewPcm().slice();
    const attachedAt = Date.now();

    const sample: VoiceStoredSample = {
      assetId: asset.id,
      fileName: file.name,
      durationSec: asset.durationSec,
      sampleRate: asset.sampleRate,
      origin: 'imported',
      peakDbfs: analysis.peakDb,
      rmsDbfs: analysis.rmsDb,
      formatLabel: assetMeta.formatLabel,
      fileSizeBytes: file.size,
      attachedAt,
      userAttached: true,
    };

    this.userAttachedSamples.set(stableId, sample);
    await savePersistedVoiceSample({
      voiceResourceId: stableId,
      assetId: asset.id,
      fileName: sample.fileName,
      durationSec: sample.durationSec,
      sampleRate: sample.sampleRate,
      origin: sample.origin,
      peakDbfs: sample.peakDbfs,
      rmsDbfs: sample.rmsDbfs,
      formatLabel: sample.formatLabel,
      fileSizeBytes: sample.fileSizeBytes,
      attachedAt,
      pcmBuffer: monoCopy.buffer,
    });

    this.reconcile();
    return sample;
  }

  async attachSampleFromAsset(
    stableId: string,
    sourceAssetId: string,
    origin: 'imported' | 'generated',
    fileNameOverride?: string,
  ): Promise<VoiceStoredSample | null> {
    const sourceAsset = this.audioCore.buffers.getAsset(sourceAssetId);
    if (!sourceAsset || sourceAsset.isDisposed() || sourceAsset.length === 0) {
      return null;
    }

    const monoCopy = sourceAsset.getMonoPreviewPcm().slice();
    const sourceMeta = sourceAsset.getOriginalMetadata();
    const targetAssetId = makeSampleAssetId(stableId);
    const fileName =
      fileNameOverride ||
      sourceMeta.sourceFileName ||
      `${sourceAsset.name}.wav`;

    const clonedAsset = this.audioCore.buffers.registerPcm(
      monoCopy,
      sourceAsset.sampleRate,
      {
        id: targetAssetId,
        name: fileName,
        origin,
        metadata: {
          ...sourceMeta,
          sourceFileName: fileName,
        },
      },
    );

    const analysis = this.audioCore.analyzer.analyze(clonedAsset);
    const attachedAt = Date.now();

    const sample: VoiceStoredSample = {
      assetId: clonedAsset.id,
      fileName,
      durationSec: clonedAsset.durationSec,
      sampleRate: clonedAsset.sampleRate,
      origin,
      peakDbfs: analysis.peakDb,
      rmsDbfs: analysis.rmsDb,
      formatLabel: sourceMeta.formatLabel || 'PCM',
      fileSizeBytes: monoCopy.byteLength,
      attachedAt,
      userAttached: true,
    };

    this.userAttachedSamples.set(stableId, sample);
    await savePersistedVoiceSample({
      voiceResourceId: stableId,
      assetId: clonedAsset.id,
      fileName: sample.fileName,
      durationSec: sample.durationSec,
      sampleRate: sample.sampleRate,
      origin: sample.origin,
      peakDbfs: sample.peakDbfs,
      rmsDbfs: sample.rmsDbfs,
      formatLabel: sample.formatLabel,
      fileSizeBytes: sample.fileSizeBytes,
      attachedAt,
      pcmBuffer: monoCopy.slice().buffer,
    });

    this.reconcile();
    return sample;
  }

  async detachSample(stableId: string): Promise<boolean> {
    const existing = this.userAttachedSamples.get(stableId);
    if (!existing) return false;
    this.userAttachedSamples.delete(stableId);
    this.audioCore.buffers.releaseAsset(existing.assetId);
    await deletePersistedVoiceSample(stableId);
    this.reconcile();
    return true;
  }

  // ============================================================================
  // MULTI-VOICE COMPARISON SELECTION (2..6 VOICES)
  // ============================================================================

  toggleCompareVoice(stableId: string): {
    added: boolean;
    limitReached: boolean;
  } {
    const idx = this.compareIds.indexOf(stableId);
    if (idx >= 0) {
      this.compareIds.splice(idx, 1);
      this.reconcile();
      return { added: false, limitReached: false };
    }
    if (this.compareIds.length >= MAX_COMPARE_VOICES) {
      return { added: false, limitReached: true };
    }
    this.compareIds.push(stableId);
    this.reconcile();
    return { added: true, limitReached: false };
  }

  removeCompareVoice(stableId: string): void {
    const next = this.compareIds.filter((id) => id !== stableId);
    if (next.length === this.compareIds.length) return;
    this.compareIds = next;
    this.reconcile();
  }

  clearCompareVoices(): void {
    if (this.compareIds.length === 0) return;
    this.compareIds = [];
    this.reconcile();
  }

  getComparedVoices(): VoiceResource[] {
    const out: VoiceResource[] = [];
    for (const id of this.compareIds) {
      const found = this.snapshot.voices.find((v) => v.id === id);
      if (found) out.push(found);
    }
    return out;
  }

  dispose(): void {
    this.unsubRegistryEvents();
    this.unsubAudioBuffers();
    this.listeners.clear();
  }
}
