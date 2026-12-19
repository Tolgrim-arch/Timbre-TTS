/**
 * Common TTS-engine-agnostic provider contract for VoiceForge Studio.
 * Any local TTS engine or local testing audio provider (Development Audio Provider,
 * Web Speech, browser ONNX engines, external HTTP `/api/v1` servers, Piper ONNX,
 * Sherpa-ONNX, etc.) can implement this interface and register itself in
 * `engine/registerProviders.ts` without modifying React UI components or core
 * audio/DSP/export modules.
 */

export type TTSProviderStatus =
  | 'ready'
  | 'uninitialized'
  | 'initializing'
  | 'unavailable'
  | 'error';

/**
 * Provider architecture category declared purely as metadata.
 */
export type TTSProviderKind =
  | 'browser_neural'
  | 'local_backend'
  | 'system_speech'
  | 'development_test'
  | 'custom';

export const TTS_PROVIDER_KIND_LABELS: Record<TTSProviderKind, string> = {
  browser_neural: 'Neuronal en navegador',
  local_backend: 'Servidor local HTTP',
  system_speech: 'Voz del sistema',
  development_test: 'Entorno de pruebas',
  custom: 'Motor personalizado',
};

/**
 * Explicit granular lifecycle states for Preferences & Engine Manager inspection.
 */
export type TTSProviderLifecycleState =
  | 'not_installed'
  | 'disconnected'
  | 'connecting'
  | 'installing'
  | 'initializing'
  | 'available'
  | 'error';

export const LIFECYCLE_STATE_LABELS: Record<TTSProviderLifecycleState, string> =
  {
    not_installed: 'Sin instalar',
    disconnected: 'Desconectado',
    connecting: 'Conectando…',
    installing: 'Instalando…',
    initializing: 'Inicializando…',
    available: 'Disponible',
    error: 'Error',
  };

/**
 * Explicit, independent Engine / Provider availability states.
 * Never conflated with per-clip audio origin/synthesis states.
 */
export type EngineAvailabilityState =
  | 'not_installed' // Motor no instalado (e.g. optional neural model before explicit download)
  | 'available' // Motor disponible (ready for use)
  | 'disconnected'; // Motor desconectado (explicitly disconnected/disposed or runtime offline)

/**
 * Explicit, independent Clip / Audio origin & synthesis states.
 * Strictly distinguishes imported audio from genuinely synthesized TTS audio.
 */
export type ClipAudioState =
  | 'imported' // Audio importado (local WAV/MP3/OGG/etc. — never labeled as TTS)
  | 'generated' // Audio generado (genuinely synthesized by an active TTS provider)
  | 'synthesis_error'; // Error de síntesis (diagnostic error without corrupting clips)

export const ENGINE_STATE_LABELS: Record<EngineAvailabilityState, string> = {
  not_installed: 'Motor no instalado',
  available: 'Motor disponible',
  disconnected: 'Motor desconectado',
};

export const CLIP_AUDIO_STATE_LABELS: Record<ClipAudioState, string> = {
  imported: 'Audio importado',
  generated: 'Audio generado',
  synthesis_error: 'Error de síntesis',
};

export type TTSLanguageGroup = 'es' | 'en' | 'other';

export interface TTSProviderCapabilities {
  /** True for local development/testing providers that load audio samples rather than synthesizing speech */
  isTestEnvironment?: boolean;
  /** True for configurable external local HTTP TTS servers */
  isLocalHttpServer?: boolean;
  /** Explicit honesty flag: false when provider never generates speech from text */
  generatesSpeechFromText?: boolean;
  /** True when provider supplies user-imported local audio files */
  usesImportedAudio?: boolean;
  /** Whether synthesis returns raw Float32Array PCM suitable for waveform/DSP/WAV export */
  outputsPcmBuffer: boolean;
  supportsWavExport: boolean;
  supportsDspProcessing: boolean;
  supportsCancellation: boolean;
  requiresModelDownload: boolean;
  runsOffMainThread: boolean;
  supportsWebGPU: boolean;
  supportsStreaming: boolean;

  // Explicit management & connection capabilities (strictly gating Preferences UI controls)
  canConnect: boolean;
  canDisconnect: boolean;
  canCheckAvailability: boolean;
  canRefreshCatalog: boolean;
  /** ONLY true when provider genuinely supports downloading models on explicit user click */
  canDownloadModels: boolean;
  /** ONLY true when provider genuinely supports deleting cached/local models */
  canDeleteModels: boolean;
  /** ONLY true when provider genuinely supports loading/unloading/switching models */
  canManageModels: boolean;
  /** True when provider exposes a declarative configuration schema via `getConfigSchema()` */
  supportsConfig: boolean;
}

export type TTSModelStatus =
  | 'not_installed'
  | 'installing'
  | 'installed'
  | 'loaded'
  | 'error';

export const TTS_MODEL_STATUS_LABELS: Record<TTSModelStatus, string> = {
  not_installed: 'Sin instalar',
  installing: 'Instalando…',
  installed: 'Instalado',
  loaded: 'Cargado',
  error: 'Error',
};

export interface TTSModelDescriptor {
  id: string;
  name: string;
  version?: string;
  engine?: string;
  installed: boolean;
  loaded: boolean;
  status: TTSModelStatus;
  sizeBytes?: number;
  approxSizeLabel?: string;
  languages: string[];
  sampleRate?: number;
  quantization?: string;
  license?: string;
  description?: string;
  canDownload?: boolean;
  canDelete?: boolean;
  canLoad?: boolean;
  errorMessage?: string;
}

export type TTSProviderConfigFieldType =
  | 'url'
  | 'text'
  | 'number'
  | 'select'
  | 'boolean';

export type TTSProviderConfigGroup = 'connection' | 'execution' | 'general';

export interface TTSProviderConfigFieldOption {
  value: string;
  label: string;
  detail?: string;
}

export interface TTSProviderConfigField {
  key: string;
  label: string;
  description?: string;
  type: TTSProviderConfigFieldType;
  group: TTSProviderConfigGroup;
  defaultValue: string | number | boolean;
  placeholder?: string;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: TTSProviderConfigFieldOption[];
  requiresReconnect?: boolean;
}

export interface TTSAvailabilityCheckResult {
  providerId: string;
  checkedAt: number;
  available: boolean;
  lifecycleState: TTSProviderLifecycleState;
  engineState: EngineAvailabilityState;
  latencyMs?: number;
  engineVersion?: string;
  summary: string;
  details: string[];
  error?: TTSProviderError;
}

export interface TTSCatalogRefreshResult {
  providerId: string;
  refreshedAt: number;
  modelsCount: number;
  voicesCount: number;
  languagesCount: number;
  summary: string;
  error?: TTSProviderError;
}

export interface TTSParameterOption {
  value: string;
  label: string;
  detail?: string;
  approxSize?: string;
}

export interface TTSParameterSpec {
  id: string;
  label: string;
  type: 'number' | 'select';
  min?: number;
  max?: number;
  step?: number;
  defaultValue: number | string;
  options?: TTSParameterOption[];
  /** Whether this parameter configures provider initialization or per-utterance synthesis */
  appliesAt?: 'init' | 'synthesis';
}

export interface TTSImportedSampleMeta {
  fileName: string;
  formatLabel: string;
  mimeType: string;
  fileSizeBytes: number;
  sampleRate: number;
  durationSec: number;
  originalChannels: number;
  importedAt: number;
}

export interface TTSVoiceVocalCharacteristics {
  gender?: 'female' | 'male' | 'neutral';
  timbre?: string;
  style?: string;
  pitchProfile?: string;
  notes?: string;
  custom?: Record<string, string | number | boolean>;
}

export interface TTSVoice {
  id: string;
  providerId: string;
  name: string;
  language: string;
  languageLabel: string;
  languageGroup: TTSLanguageGroup;
  /** Documented regional accent/variant ONLY when explicitly provided by source metadata or locale region subtag */
  accent?: string | null;
  /** Internal model identifier ONLY when documented by the provider */
  modelId?: string | null;
  /** Documented license ONLY when declared by the provider/model */
  license?: string | null;
  gender?: 'female' | 'male' | 'neutral';
  style?: string;
  category?: string;
  /** Extensible documented vocal characteristics (never fabricated) */
  vocalCharacteristics?: TTSVoiceVocalCharacteristics;
  /** Documented tags declared by the provider */
  tags?: string[];
  /** Optional real AudioCore AudioAsset ID backing a stored PCM sample */
  sampleAssetId?: string | null;
  samplePhrase: string;
  isLocal: boolean;
  isNeural: boolean;
  /** True when this entry represents a local imported audio sample (not a TTS voice) */
  isImportedSample?: boolean;
  /** Metadata for local imported audio samples exposed by DevelopmentAudioProvider */
  sampleMetadata?: TTSImportedSampleMeta;
  /** True once verified against an active runtime catalog (e.g. loaded model or OS voices) */
  verified?: boolean;
  /** Optional OS SpeechSynthesisVoice URI for live-speech providers */
  systemVoiceURI?: string;
  /** Optional provider-specific extensible metadata bag */
  extensions?: Record<string, unknown>;
}

export interface TTSInitProgress {
  percent: number; // 0..100 monotonic real progress
  loadedBytes: number;
  totalBytes: number;
  activeFile: string;
  statusText: string;
  completedFiles?: number;
  totalTrackedFiles?: number;
}

export interface TTSProviderError {
  category: 'compatibility' | 'network' | 'memory' | 'synthesis' | 'cancelled';
  title: string;
  message: string;
  suggestion: string;
  rawDetail?: string;
  /** Optional provider-agnostic recovery init options (e.g. low-memory fallback) */
  recoveryOptions?: Record<string, string | number>;
  recoveryLabel?: string;
}

export interface TTSProviderCacheInfo {
  supported: boolean;
  fileCount: number;
  totalBytes: number;
}

export interface TTSProviderStatusDetail {
  providerId: string;
  status: TTSProviderStatus;
  /** Explicit independent studio engine state: not_installed | available | disconnected */
  engineState: EngineAvailabilityState;
  /** Granular lifecycle state: not_installed | disconnected | connecting | installing | initializing | available | error */
  lifecycleState: TTSProviderLifecycleState;
  /** Optional live runtime/server engine version reported dynamically by the provider */
  engineVersion?: string | null;
  backend: string | null;
  error: TTSProviderError | null;
  downloadProgress: TTSInitProgress | null;
  loadedModelId: string | null;
  runsOffMainThread: boolean;
  isSynthesizing: boolean;
  synthesizingProgress: {
    segmentId?: string;
    jobId?: string;
    chunkIndex: number;
    totalChunks: number;
    percent?: number;
    stage?: string;
    message?: string;
  } | null;
  fallbackNotice: string | null;
  diagnostics: string[];
  cacheInfo?: TTSProviderCacheInfo;
  lastAvailabilityCheck?: TTSAvailabilityCheckResult | null;
  hasSpanishVoices: boolean;
  voicesVerified: boolean;
}

export interface TTSInitOptions {
  device?: string;
  dtype?: string;
  useWorker?: boolean;
  params?: Record<string, string | number | boolean>;
}

export interface TTSSynthesisRequest {
  text: string;
  voiceId: string;
  speed?: number;
  pitchSemitones?: number;
  preferredGender?: 'female' | 'male';
  segmentId?: string;
  jobId?: string;
  params?: Record<string, string | number>;
}

export interface TTSLiveUtteranceSpec {
  text: string;
  voiceURI?: string;
  lang: string;
  rate: number;
  pitch: number;
}

export interface TTSPcmSynthesisResult {
  mode: 'pcm';
  pcm: Float32Array;
  sampleRate: number;
  durationSec: number;
  voiceId: string;
  voiceName: string;
  providerId: string;
  jobId: string;
  /** Explicit honest audio origin tag: 'imported' for DevelopmentAudioProvider, 'generated' for real TTS */
  audioState: 'imported' | 'generated';
  origin: 'imported' | 'tts';
  isNeuralTts: boolean;
  sourceFileName?: string;
  resolvedFromVoiceId?: string;
  metadata: {
    modelId?: string;
    backendLabel: string;
    elapsedMs: number;
    chunkCount: number;
    formatLabel?: string;
    originalChannels?: number;
    fileSizeBytes?: number;
  };
}

export interface TTSLiveSpeechSynthesisResult {
  mode: 'live-speech';
  utteranceSpec: TTSLiveUtteranceSpec;
  estimatedDurationSec: number;
  voiceId: string;
  voiceName: string;
  providerId: string;
  jobId: string;
  audioState: 'generated';
  origin: 'tts';
  isNeuralTts: false;
  metadata?: {
    backendLabel: string;
  };
}

export type TTSSynthesisResult =
  | TTSPcmSynthesisResult
  | TTSLiveSpeechSynthesisResult;

export interface TTSProvider {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly kind: TTSProviderKind;
  readonly subtitle?: string;
  readonly description: string;
  readonly sampleRate: number;
  readonly supportedLanguages: string[];
  readonly capabilities: TTSProviderCapabilities;
  readonly supportedParameters: TTSParameterSpec[];

  getStatus(): TTSProviderStatus;
  getEngineState(): EngineAvailabilityState;
  getLifecycleState(): TTSProviderLifecycleState;
  getRuntimeVersion?(): string | null;
  getStatusDetail(): TTSProviderStatusDetail;
  getVoices(): TTSVoice[];
  getModels(): TTSModelDescriptor[];
  getSupportedLanguages(): string[];
  subscribe(listener: (detail: TTSProviderStatusDetail) => void): () => void;

  /** Declarative provider configuration schema rendered dynamically in Preferences. */
  getConfigSchema(): TTSProviderConfigField[];
  getConfig(): Record<string, unknown>;
  updateConfig(patch: Record<string, unknown>): Promise<void> | void;

  /**
   * Non-destructive availability / hardware / health probe.
   * MUST NEVER download any model or trigger heavy allocations.
   */
  checkAvailability(): Promise<TTSAvailabilityCheckResult>;

  /**
   * Refreshes exposed models & voices cleanly and notifies subscribers so
   * `TTSProviderRegistry` and `VoiceLibraryStore` update automatically.
   */
  refreshCatalog(): Promise<TTSCatalogRefreshResult>;

  /** Strictly on-demand initialization / connection (never auto-downloads models on startup). */
  connect?(
    options?: TTSInitOptions,
    onProgress?: (progress: TTSInitProgress) => void,
  ): Promise<void>;
  initialize(
    options?: TTSInitOptions,
    onProgress?: (progress: TTSInitProgress) => void,
  ): Promise<void>;

  /** Synthesize text into real PCM/live-speech, or load an imported PCM sample on DevelopmentAudioProvider. */
  synthesize(request: TTSSynthesisRequest): Promise<TTSSynthesisResult>;

  /** Cleanly cancel an in-flight synthesis job when supported. */
  cancel(jobId?: string): void;

  /** Optional refresh of remote/local catalog without full teardown. */
  refresh?(): Promise<void>;

  /** Disconnect provider / terminate workers / release resources cleanly. */
  disconnect?(): Promise<void>;
  dispose(): Promise<void>;

  /** Optional capability-gated model lifecycle methods (ONLY called on explicit user action). */
  downloadModel?(
    modelId: string,
    onProgress?: (progress: TTSInitProgress) => void,
  ): Promise<void>;
  deleteModel?(modelId: string): Promise<void>;
  loadModel?(
    modelId: string,
    onProgress?: (progress: TTSInitProgress) => void,
  ): Promise<void>;
  unloadModel?(modelId: string): Promise<void>;

  /** Optional passive environment/cache inspection (must perform zero model downloads). */
  probeEnvironment?(): Promise<void>;
  inspectCache?(): Promise<TTSProviderCacheInfo>;
  clearCache?(): Promise<void>;
}
