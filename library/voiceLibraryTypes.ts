import type { EngineAvailabilityState } from '../engine/ttsProvider';

/**
 * Deterministic stable voice identifier across reloads and provider reconnects.
 * Format: `${providerId}::${voiceId}`
 */
export function makeStableVoiceId(providerId: string, voiceId: string): string {
  return `${providerId}::${voiceId}`;
}

export interface VoiceCharacteristics {
  gender?: 'female' | 'male' | 'neutral';
  timbre?: string;
  style?: string;
  pitchProfile?: string;
  /** Optional user-authored or provider-documented notes (never fabricated) */
  notes?: string;
  /** Extensible documented custom attributes from future providers */
  custom?: Record<string, string | number | boolean>;
}

export interface VoiceResourceCapabilities {
  outputsPcmBuffer: boolean;
  supportsWavExport: boolean;
  supportsDspProcessing: boolean;
  supportsCancellation: boolean;
  requiresModelDownload: boolean;
  generatesSpeechFromText: boolean;
  isTestEnvironment: boolean;
  sampleRate: number | null;
}

export interface VoiceStoredSample {
  /** Immutable AudioAsset ID inside AudioCore.buffers */
  assetId: string;
  fileName: string;
  durationSec: number;
  sampleRate: number;
  origin: 'imported' | 'generated';
  peakDbfs?: number;
  rmsDbfs?: number;
  formatLabel?: string;
  fileSizeBytes?: number;
  attachedAt: number;
  /** True when explicitly attached by the user (vs native provider sample) */
  userAttached?: boolean;
}

export interface VoiceResource {
  /** Deterministic stable identifier `${providerId}::${voiceId}` */
  id: string;
  /** Provider-local voice ID */
  voiceId: string;
  /** Exact documented voice name from provider / resource */
  name: string;
  sourceEngine: {
    providerId: string;
    providerName: string;
  };
  /** Internal model identifier ONLY when documented by provider (otherwise null) */
  modelId: string | null;
  /** Documented language code/label ONLY when provided (otherwise null) */
  language: string | null;
  /** Human-readable language label ONLY when language is documented */
  languageLabel: string | null;
  /** Documented regional accent/variant ONLY when explicitly documented (otherwise null) */
  accent: string | null;
  /** Extensible documented vocal attributes + optional user notes */
  vocalCharacteristics: VoiceCharacteristics;
  /** Tags documented by the source provider */
  providerTags: string[];
  /** Custom user-authored tags persisted by stable voice ID */
  customTags: string[];
  /** Deduplicated union of providerTags + customTags */
  tags: string[];
  /** Documented license ONLY when declared by provider/model (otherwise null) */
  license: string | null;
  /** Independent honest provider availability state */
  availability: EngineAvailabilityState;
  capabilities: VoiceResourceCapabilities;
  /** Optional real stored audio sample backed by AudioCore.buffers (NEVER invented) */
  sampleAudio: VoiceStoredSample | null;
  isFavorite: boolean;
  lastUsedAt: number | null;
  folderIds: string[];
  collectionIds: string[];
  samplePhrase: string;
  isImportedSample: boolean;
  systemVoiceURI?: string;
  verified: boolean;
  /** Extensible metadata bag for future providers */
  extensions: Record<string, unknown>;
}

export interface VoiceFolder {
  id: string;
  name: string;
  createdAt: number;
  voiceIds: string[];
}

export interface VoiceCollection {
  id: string;
  name: string;
  description?: string;
  createdAt: number;
  voiceIds: string[];
}

export type VoiceLibraryScope =
  | 'all'
  | 'favorites'
  | 'recents'
  | 'folders'
  | 'collections';

export type VoiceLibrarySortField =
  | 'name'
  | 'engine'
  | 'language'
  | 'availability'
  | 'recent'
  | 'favorites'
  | 'sample';

export type VoiceLibrarySortDir = 'asc' | 'desc';
export type VoiceLibraryViewMode = 'compact' | 'detailed';

export interface VoiceLibraryFilters {
  search: string;
  scope: VoiceLibraryScope;
  selectedFolderId: string | null;
  selectedCollectionId: string | null;
  providerId: string | null;
  language: string | null;
  accent: string | null;
  availability: EngineAvailabilityState | 'all';
  onlyWavExportable: boolean;
  onlyWithSample: boolean;
  onlyTextSynthesis: boolean;
  onlyDspSupported: boolean;
  selectedTags: string[];
  sortBy: VoiceLibrarySortField;
  sortDir: VoiceLibrarySortDir;
}

export const DEFAULT_VOICE_LIBRARY_FILTERS: VoiceLibraryFilters = {
  search: '',
  scope: 'all',
  selectedFolderId: null,
  selectedCollectionId: null,
  providerId: null,
  language: null,
  accent: null,
  availability: 'all',
  onlyWavExportable: false,
  onlyWithSample: false,
  onlyTextSynthesis: false,
  onlyDspSupported: false,
  selectedTags: [],
  sortBy: 'name',
  sortDir: 'asc',
};

export interface ProviderCatalogSummary {
  providerId: string;
  providerName: string;
  subtitle?: string;
  availability: EngineAvailabilityState;
  voiceCount: number;
  requiresModelDownload: boolean;
  isTestEnvironment: boolean;
  isLocalHttpServer: boolean;
}

export interface VoiceLibraryFacets {
  providers: { id: string; name: string; count: number }[];
  languages: { value: string; label: string; count: number }[];
  accents: { value: string; count: number }[];
  tags: { value: string; count: number }[];
}

export interface VoiceUserOverlay {
  customTags: string[];
  notes?: string;
}

export interface VoiceLibraryPersistedState {
  version: number;
  favorites: string[];
  recents: Record<string, number>;
  folders: VoiceFolder[];
  collections: VoiceCollection[];
  userOverlays: Record<string, VoiceUserOverlay>;
  viewMode: VoiceLibraryViewMode;
}

export interface PersistedVoiceSampleRecord {
  voiceResourceId: string;
  assetId: string;
  fileName: string;
  durationSec: number;
  sampleRate: number;
  origin: 'imported' | 'generated';
  peakDbfs?: number;
  rmsDbfs?: number;
  formatLabel?: string;
  fileSizeBytes?: number;
  attachedAt: number;
  pcmBuffer: ArrayBuffer;
}

export interface VoiceLibrarySnapshot {
  version: number;
  voices: VoiceResource[];
  providerSummaries: ProviderCatalogSummary[];
  folders: VoiceFolder[];
  collections: VoiceCollection[];
  compareIds: string[];
  viewMode: VoiceLibraryViewMode;
  facets: VoiceLibraryFacets;
}
