/**
 * Versioned HTTP Contract & TypeScript Schemas for VoiceForge Studio Local TTS Backends.
 *
 * Defines the strict `/api/v1` protocol consumed by `LocalBackendClient` and
 * `LocalBackendProvider` to communicate with external locally executed TTS servers
 * (e.g. Python/FastAPI, ONNX Runtime, Piper, XTTS, F5-TTS, etc.).
 *
 * See `docs/TTS_PROVIDER_API.md` for the full server implementation specification.
 */

export const LOCAL_BACKEND_API_VERSION = 'v1' as const;
export const DEFAULT_LOCAL_BACKEND_URL = 'http://127.0.0.1:7860' as const;

export const LOCAL_BACKEND_ENDPOINTS = {
  health: `/api/${LOCAL_BACKEND_API_VERSION}/health`,
  models: `/api/${LOCAL_BACKEND_API_VERSION}/models`,
  voices: `/api/${LOCAL_BACKEND_API_VERSION}/voices`,
  capabilities: `/api/${LOCAL_BACKEND_API_VERSION}/capabilities`,
  synthesize: `/api/${LOCAL_BACKEND_API_VERSION}/synthesize`,
  jobStatus: (jobId: string): string =>
    `/api/${LOCAL_BACKEND_API_VERSION}/jobs/${encodeURIComponent(jobId)}`,
  jobCancel: (jobId: string): string =>
    `/api/${LOCAL_BACKEND_API_VERSION}/jobs/${encodeURIComponent(jobId)}/cancel`,
} as const;

/**
 * Custom response metadata headers exposed by synchronous binary `audio/wav`
 * responses from `POST /api/v1/synthesize`.
 * Servers MUST list these in `Access-Control-Expose-Headers`.
 */
export const VOICEFORGE_RESPONSE_HEADERS = {
  jobId: 'X-VoiceForge-Job-Id',
  sampleRate: 'X-VoiceForge-Sample-Rate',
  durationSec: 'X-VoiceForge-Duration-Sec',
  modelId: 'X-VoiceForge-Model-Id',
  voiceId: 'X-VoiceForge-Voice-Id',
  channels: 'X-VoiceForge-Channels',
  elapsedMs: 'X-VoiceForge-Elapsed-Ms',
} as const;

// ============================================================================
// 1. HEALTH — GET /api/v1/health
// ============================================================================

export type BackendHealthStatus = 'ok' | 'degraded' | 'starting';

export interface BackendHealthResponse {
  status: BackendHealthStatus;
  apiVersion: string;
  serverName: string;
  serverVersion: string;
  uptimeSec: number;
  device: string;
  gpuAvailable: boolean;
  loadedModelsCount: number;
  timestamp: string;
}

// ============================================================================
// 2. PARAMETERS & CAPABILITIES — GET /api/v1/capabilities
// ============================================================================

export type BackendAudioFormat = 'wav' | 'pcm_f32';

export type BackendParameterType = 'number' | 'string' | 'boolean' | 'select';

export interface BackendParameterOption {
  value: string;
  label: string;
  description?: string;
}

export interface BackendParameterSpec {
  id: string;
  label: string;
  type: BackendParameterType;
  description?: string;
  min?: number;
  max?: number;
  step?: number;
  defaultValue: number | string | boolean;
  options?: BackendParameterOption[];
  required?: boolean;
}

export interface BackendModelCapabilities {
  supportsSpeed?: boolean;
  supportsPitch?: boolean;
  supportsEmotion?: boolean;
  supportsSeed?: boolean;
  supportsStreaming?: boolean;
  supportsVoiceCloning?: boolean;
  supportsSSML?: boolean;
}

export interface BackendCapabilitiesResponse {
  apiVersion: string;
  maxTextLength: number;
  supportedAudioFormats: BackendAudioFormat[];
  defaultSampleRate: number;
  supportedSampleRates: number[];
  supportsAsyncJobs: boolean;
  supportsJobCancellation: boolean;
  supportsStreaming: boolean;
  supportsBatch: boolean;
  supportsModelSwitching: boolean;
  supportedLanguages: string[];
  supportedParameters: BackendParameterSpec[];
  corsOriginPolicy?: string;
}

// ============================================================================
// 3. MODELS — GET /api/v1/models
// ============================================================================

export interface BackendModelDescriptor {
  id: string;
  name: string;
  engine: string;
  version: string;
  installed: boolean;
  loaded: boolean;
  languages: string[];
  sampleRate: number;
  sizeBytes: number;
  license?: string;
  device: string;
  metadata: Record<string, unknown>;
  capabilities: BackendModelCapabilities;
  parameters: BackendParameterSpec[];
}

export interface BackendModelsResponse {
  apiVersion?: string;
  defaultModelId?: string;
  models: BackendModelDescriptor[];
}

// ============================================================================
// 4. VOICES — GET /api/v1/voices
// ============================================================================

export type BackendVoiceGender = 'female' | 'male' | 'neutral' | 'unknown';

export interface BackendVoiceDescriptor {
  id: string;
  name: string;
  modelId: string;
  language: string;
  locale: string;
  gender: BackendVoiceGender | string;
  style: string;
  sampleRate: number;
  tags: string[];
  defaultParameters: Record<string, unknown>;
  metadata: Record<string, unknown>;
}

export interface BackendVoicesResponse {
  apiVersion?: string;
  voices: BackendVoiceDescriptor[];
}

// ============================================================================
// 5. SYNTHESIZE — POST /api/v1/synthesize
// ============================================================================

export interface BackendSynthesizeParameters {
  speed?: number;
  pitch?: number;
  emotion?: string;
  seed?: number;
  [key: string]: unknown;
}

export interface BackendSynthesizeRequest {
  text: string;
  voiceId: string;
  modelId?: string;
  language?: string;
  outputFormat: BackendAudioFormat;
  sampleRate?: number;
  parameters?: BackendSynthesizeParameters;
  async?: boolean;
  clientJobId?: string;
}

export interface BackendBinaryAudioHeaders {
  jobId?: string;
  sampleRate?: number;
  durationSec?: number;
  modelId?: string;
  voiceId?: string;
  channels?: number;
  elapsedMs?: number;
}

/**
 * Synchronous 200 OK binary audio response (e.g. `Content-Type: audio/wav` or `audio/pcm`).
 */
export interface BackendSynthesizeSyncBinaryResponse {
  mode: 'sync_binary';
  jobId: string;
  audioBuffer: ArrayBuffer;
  mimeType: string;
  sampleRate?: number;
  channels?: number;
  durationSec?: number;
  modelId?: string;
  headers: BackendBinaryAudioHeaders;
}

/**
 * Synchronous 200 OK JSON response with embedded base64 audio or downloadable audioUrl.
 */
export interface BackendSynthesizeSyncJsonResponse {
  mode: 'sync';
  jobId: string;
  audioBase64?: string;
  audioUrl?: string;
  mimeType: string;
  sampleRate: number;
  channels: number;
  durationSec: number;
  metadata?: Record<string, unknown>;
}

export interface BackendJobProgress {
  percent: number; // 0..100
  stage: string;
  message?: string;
  chunkIndex?: number;
  totalChunks?: number;
  etaSec?: number;
}

/**
 * Asynchronous 202 Accepted job creation response.
 */
export interface BackendSynthesizeAsyncResponse {
  mode: 'async';
  jobId: string;
  status: 'queued' | 'running';
  pollUrl: string;
  cancelUrl: string;
  progress: BackendJobProgress;
}

export type BackendSynthesizeResponse =
  | BackendSynthesizeSyncBinaryResponse
  | BackendSynthesizeSyncJsonResponse
  | BackendSynthesizeAsyncResponse;

// ============================================================================
// 6. JOBS — GET /api/v1/jobs/{id} & POST /api/v1/jobs/{id}/cancel
// ============================================================================

export type BackendJobStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface BackendJobAudioResult {
  audioBase64?: string;
  audioUrl?: string;
  mimeType: string;
  sampleRate: number;
  channels: number;
  durationSec: number;
  modelId?: string;
  voiceId?: string;
  metadata?: Record<string, unknown>;
}

export interface BackendJobStatusResponse {
  jobId: string;
  status: BackendJobStatus;
  progress: BackendJobProgress;
  createdAt: string;
  updatedAt: string;
  result?: BackendJobAudioResult;
  error?: BackendApiError;
  metadata?: Record<string, unknown>;
}

export type BackendCancelJobStatus =
  | 'cancelled'
  | 'already_completed'
  | 'already_cancelled'
  | 'not_found';

export interface BackendCancelJobResponse {
  jobId: string;
  status: BackendCancelJobStatus;
  cancelled: boolean;
  message?: string;
}

// ============================================================================
// 7. STANDARDIZED SERVER & CLIENT ERROR TAXONOMY
// ============================================================================

export type BackendErrorCode =
  | 'INVALID_REQUEST'
  | 'TEXT_TOO_LONG'
  | 'VOICE_NOT_FOUND'
  | 'MODEL_NOT_FOUND'
  | 'MODEL_NOT_LOADED'
  | 'UNSUPPORTED_FORMAT'
  | 'UNSUPPORTED_SAMPLE_RATE'
  | 'SYNTHESIS_FAILED'
  | 'JOB_NOT_FOUND'
  | 'JOB_CANCELLED'
  | 'OUT_OF_MEMORY'
  | 'RATE_LIMITED'
  | 'SERVER_BUSY'
  | 'INTERNAL_ERROR'
  | (string & {});

export interface BackendApiError {
  code: BackendErrorCode;
  message: string;
  details?: Record<string, unknown>;
  retryable?: boolean;
  requestId?: string;
}

export interface BackendApiErrorEnvelope {
  error: BackendApiError;
  apiVersion?: string;
  timestamp?: string;
}

/**
 * Frontend client-side connection & transport error taxonomy.
 */
export type LocalBackendClientErrorCode =
  | 'connection_refused'
  | 'cors_or_network'
  | 'mixed_content_blocked'
  | 'private_network_access_blocked'
  | 'timeout'
  | 'http_error'
  | 'invalid_response'
  | 'cancelled';

export interface LocalBackendUrlValidationResult {
  valid: boolean;
  normalizedUrl: string;
  protocol: 'http:' | 'https:' | null;
  hostname: string;
  port: string;
  isLoopback: boolean;
  isPrivateLan: boolean;
  isMixedContentBlocked: boolean;
  isPnaRisk: boolean;
  errorMessage?: string;
  securityNotice?: string;
}
