export const KOKORO_MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';

export const KOKORO_CDN_URLS = [
  'https://cdn.jsdelivr.net/npm/kokoro-js/+esm',
  'https://esm.sh/kokoro-js',
] as const;

export type KokoroBackendPreference = 'auto' | 'webgpu' | 'wasm';
export type KokoroActiveDevice = 'webgpu' | 'wasm';
export type KokoroDtypeOption = 'auto' | 'fp32' | 'fp16' | 'q8' | 'q4';
export type KokoroActiveDtype = 'fp32' | 'fp16' | 'q8' | 'q4';
export type KokoroExecutionContext = 'worker' | 'main_thread';

export type KokoroEngineStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'generating'
  | 'error';

export type KokoroErrorCategory =
  | 'compatibility'
  | 'network'
  | 'memory'
  | 'synthesis'
  | 'cancelled';

export interface KokoroErrorInfo {
  category: KokoroErrorCategory;
  title: string;
  message: string;
  suggestion: string;
  rawDetail?: string;
  canSwitchToLowMemoryWasm?: boolean;
}

export interface KokoroHardwareCapabilities {
  checked: boolean;
  webGpuApiPresent: boolean;
  webGpuAdapterAvailable: boolean;
  webGpuAdapterLabel: string | null;
  wasmSupported: boolean;
  workerSupported: boolean;
  cacheApiSupported: boolean;
  deviceMemoryGb: number | null;
  recommendedDevice: KokoroActiveDevice;
  recommendedDtype: KokoroActiveDtype;
}

export interface KokoroFileProgress {
  file: string;
  status: string;
  loaded: number;
  total: number;
  progress: number; // 0..100
}

export interface KokoroDownloadProgress {
  percent: number; // 0..100 monotonic real progress
  loadedBytes: number;
  totalBytes: number;
  activeFile: string;
  statusText: string;
  completedFiles: number;
  totalTrackedFiles: number;
  files: KokoroFileProgress[];
}

export interface KokoroVoiceMetadata {
  id: string;
  name: string;
  language: string;
  languageLabel: string;
  languageGroup: 'es' | 'en' | 'other';
  gender: 'female' | 'male' | 'neutral';
  genderLabel: string;
  traits?: string;
  overallGrade?: string;
  verifiedInModel: boolean;
}

export interface KokoroEngineSnapshot {
  status: KokoroEngineStatus;
  modelId: string;
  activeDevice: KokoroActiveDevice | null;
  activeDtype: KokoroActiveDtype | null;
  executionContext: KokoroExecutionContext | null;
  fallbackNotice: string | null;
  loadedCdnUrl: string | null;
  progress: KokoroDownloadProgress | null;
  voices: KokoroVoiceMetadata[];
  hasSpanishNeuralVoices: boolean;
  error: KokoroErrorInfo | null;
  generatingProgress: {
    segmentId?: string;
    chunkIndex: number;
    totalChunks: number;
  } | null;
}

export interface KokoroGenerationResult {
  pcm: Float32Array;
  sampleRate: number;
  voiceId: string;
  resolvedFromVoiceId?: string;
  durationSec: number;
  elapsedMs: number;
  device: KokoroActiveDevice;
  dtype: KokoroActiveDtype;
  executionContext: KokoroExecutionContext;
  chunkCount: number;
}

// Raw kokoro-js runtime structural types (loaded via dynamic ESM CDN)
export interface KokoroRawVoiceEntry {
  name?: string;
  language?: string;
  gender?: string;
  traits?: string;
  targetQuality?: string;
  overallGrade?: string;
}

export interface KokoroRawAudio {
  audio: Float32Array;
  sampling_rate: number;
  toWav?: () => ArrayBuffer;
  toBlob?: () => Blob;
}

export interface KokoroTTSInstance {
  voices?: Record<string, KokoroRawVoiceEntry>;
  generate: (
    text: string,
    options?: { voice?: string; speed?: number },
  ) => Promise<KokoroRawAudio>;
}

export interface KokoroProgressEvent {
  status?: string;
  name?: string;
  file?: string;
  progress?: number;
  loaded?: number;
  total?: number;
}
