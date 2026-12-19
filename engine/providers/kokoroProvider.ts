import {
  KokoroEngineClient,
  detectKokoroHardware,
} from '../kokoroEngine';
import {
  KOKORO_MODEL_ID,
  KokoroBackendPreference,
  KokoroDtypeOption,
  KokoroEngineSnapshot,
  KokoroHardwareCapabilities,
  KokoroVoiceMetadata,
} from '../kokoroTypes';
import {
  EngineAvailabilityState,
  TTSAvailabilityCheckResult,
  TTSCatalogRefreshResult,
  TTSInitOptions,
  TTSInitProgress,
  TTSModelDescriptor,
  TTSModelStatus,
  TTSParameterSpec,
  TTSProvider,
  TTSProviderCacheInfo,
  TTSProviderCapabilities,
  TTSProviderConfigField,
  TTSProviderError,
  TTSProviderKind,
  TTSProviderLifecycleState,
  TTSProviderStatus,
  TTSProviderStatusDetail,
  TTSSynthesisRequest,
  TTSSynthesisResult,
  TTSVoice,
} from '../ttsProvider';

const KOKORO_DOCUMENTED_LICENSE = 'Apache-2.0';
const KOKORO_ADAPTER_VERSION = '1.2.0';
const KOKORO_MODEL_VERSION = '1.0-ONNX';

function resolveKokoroDocumentedAccent(language: string): string | null {
  const lower = (language || '').toLowerCase();
  if (lower === 'en-us') return 'Estados Unidos (US)';
  if (lower === 'en-gb') return 'Reino Unido (GB)';
  return null;
}

const KOKORO_SEED_VOICES: TTSVoice[] = [
  {
    id: 'ef_dora',
    providerId: 'kokoro',
    name: 'Dora (ES)',
    language: 'es',
    languageLabel: 'Español',
    languageGroup: 'es',
    accent: null,
    modelId: KOKORO_MODEL_ID,
    license: KOKORO_DOCUMENTED_LICENSE,
    gender: 'female',
    style: 'Femenina',
    category: 'Kokoro Neuronal · Femenina',
    vocalCharacteristics: {
      gender: 'female',
      style: 'Femenina',
    },
    tags: ['neuronal', 'onnx', '24khz'],
    samplePhrase:
      'Señal neuronal Kokoro calibrada en español y lista para grabación.',
    isLocal: true,
    isNeural: true,
    verified: false,
  },
  {
    id: 'em_alex',
    providerId: 'kokoro',
    name: 'Alex (ES)',
    language: 'es',
    languageLabel: 'Español',
    languageGroup: 'es',
    accent: null,
    modelId: KOKORO_MODEL_ID,
    license: KOKORO_DOCUMENTED_LICENSE,
    gender: 'male',
    style: 'Masculina',
    category: 'Kokoro Neuronal · Masculina',
    vocalCharacteristics: {
      gender: 'male',
      style: 'Masculina',
    },
    tags: ['neuronal', 'onnx', '24khz'],
    samplePhrase:
      'Prueba neuronal de estudio en español. Dicción clara y rango equilibrado.',
    isLocal: true,
    isNeural: true,
    verified: false,
  },
  {
    id: 'em_santa',
    providerId: 'kokoro',
    name: 'Santa (ES)',
    language: 'es',
    languageLabel: 'Español',
    languageGroup: 'es',
    accent: null,
    modelId: KOKORO_MODEL_ID,
    license: KOKORO_DOCUMENTED_LICENSE,
    gender: 'male',
    style: 'Masculina',
    category: 'Kokoro Neuronal · Masculina',
    vocalCharacteristics: {
      gender: 'male',
      style: 'Masculina',
    },
    tags: ['neuronal', 'onnx', '24khz'],
    samplePhrase:
      'Registro neuronal en español listo para narración y diálogos.',
    isLocal: true,
    isNeural: true,
    verified: false,
  },
  {
    id: 'af_heart',
    providerId: 'kokoro',
    name: 'Heart (EN-US)',
    language: 'en-US',
    languageLabel: 'Inglés (US)',
    languageGroup: 'en',
    accent: 'Estados Unidos (US)',
    modelId: KOKORO_MODEL_ID,
    license: KOKORO_DOCUMENTED_LICENSE,
    gender: 'female',
    style: 'Femenina',
    category: 'Kokoro Neuronal · Femenina',
    vocalCharacteristics: {
      gender: 'female',
      style: 'Femenina',
    },
    tags: ['neuronal', 'onnx', '24khz'],
    samplePhrase: 'VoiceForge local neural engine check. Studio signal clear.',
    isLocal: true,
    isNeural: true,
    verified: false,
  },
  {
    id: 'am_adam',
    providerId: 'kokoro',
    name: 'Adam (EN-US)',
    language: 'en-US',
    languageLabel: 'Inglés (US)',
    languageGroup: 'en',
    accent: 'Estados Unidos (US)',
    modelId: KOKORO_MODEL_ID,
    license: KOKORO_DOCUMENTED_LICENSE,
    gender: 'male',
    style: 'Masculina',
    category: 'Kokoro Neuronal · Masculina',
    vocalCharacteristics: {
      gender: 'male',
      style: 'Masculina',
    },
    tags: ['neuronal', 'onnx', '24khz'],
    samplePhrase: 'Local Kokoro neural voice active and ready for dialogue.',
    isLocal: true,
    isNeural: true,
    verified: false,
  },
  {
    id: 'bf_emma',
    providerId: 'kokoro',
    name: 'Emma (EN-GB)',
    language: 'en-GB',
    languageLabel: 'Inglés (UK)',
    languageGroup: 'en',
    accent: 'Reino Unido (GB)',
    modelId: KOKORO_MODEL_ID,
    license: KOKORO_DOCUMENTED_LICENSE,
    gender: 'female',
    style: 'Femenina',
    category: 'Kokoro Neuronal · Femenina',
    vocalCharacteristics: {
      gender: 'female',
      style: 'Femenina',
    },
    tags: ['neuronal', 'onnx', '24khz'],
    samplePhrase: 'Studio vocal profile calibrated for narrative delivery.',
    isLocal: true,
    isNeural: true,
    verified: false,
  },
  {
    id: 'bm_george',
    providerId: 'kokoro',
    name: 'George (EN-GB)',
    language: 'en-GB',
    languageLabel: 'Inglés (UK)',
    languageGroup: 'en',
    accent: 'Reino Unido (GB)',
    modelId: KOKORO_MODEL_ID,
    license: KOKORO_DOCUMENTED_LICENSE,
    gender: 'male',
    style: 'Masculina',
    category: 'Kokoro Neuronal · Masculina',
    vocalCharacteristics: {
      gender: 'male',
      style: 'Masculina',
    },
    tags: ['neuronal', 'onnx', '24khz'],
    samplePhrase: 'Narrator channel calibrated for dramatic storytelling.',
    isLocal: true,
    isNeural: true,
    verified: false,
  },
];

function mapKokoroVoiceToTTSVoice(v: KokoroVoiceMetadata): TTSVoice {
  const isSpanish = v.languageGroup === 'es';
  const langTag =
    v.languageGroup === 'es'
      ? 'ES'
      : v.language.toUpperCase().replace('EN-', 'EN-');

  return {
    id: v.id,
    providerId: 'kokoro',
    name: `${v.name} (${langTag})`,
    language: v.language,
    languageLabel: v.languageLabel,
    languageGroup: v.languageGroup,
    accent: resolveKokoroDocumentedAccent(v.language),
    modelId: KOKORO_MODEL_ID,
    license: KOKORO_DOCUMENTED_LICENSE,
    gender: v.gender,
    style: v.genderLabel,
    category: `Kokoro · ${v.genderLabel} · ${v.languageLabel}`,
    vocalCharacteristics: {
      gender: v.gender,
      style: v.genderLabel,
    },
    tags: ['neuronal', 'onnx', '24khz'],
    samplePhrase: isSpanish
      ? `Hola, soy ${v.name}. Prueba de voz neuronal local en español.`
      : `Hello, I am ${v.name}. Local neural voice verification.`,
    isLocal: true,
    isNeural: true,
    verified: v.verifiedInModel,
  };
}

async function inspectKokoroBrowserCacheInternal(): Promise<TTSProviderCacheInfo> {
  if (typeof caches === 'undefined') {
    return { supported: false, fileCount: 0, totalBytes: 0 };
  }
  try {
    const names = await caches.keys();
    let fileCount = 0;
    let totalBytes = 0;
    for (const name of names) {
      const lowerName = name.toLowerCase();
      if (
        !lowerName.includes('transformer') &&
        !lowerName.includes('kokoro') &&
        !lowerName.includes('onnx') &&
        !lowerName.includes('huggingface')
      ) {
        continue;
      }
      const cache = await caches.open(name);
      const keys = await cache.keys();
      for (const req of keys) {
        if (
          req.url.toLowerCase().includes('kokoro') ||
          lowerName.includes('transformer')
        ) {
          fileCount++;
          try {
            const resp = await cache.match(req);
            const lenHdr = resp?.headers.get('content-length');
            if (lenHdr && Number.isFinite(Number(lenHdr))) {
              totalBytes += Number(lenHdr);
            }
          } catch {
            // Ignore opaque cache entry
          }
        }
      }
    }
    return { supported: true, fileCount, totalBytes };
  } catch {
    return { supported: false, fileCount: 0, totalBytes: 0 };
  }
}

async function clearKokoroBrowserCacheInternal(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const names = await caches.keys();
    for (const name of names) {
      const lowerName = name.toLowerCase();
      if (
        lowerName.includes('transformer') ||
        lowerName.includes('kokoro') ||
        lowerName.includes('onnx')
      ) {
        await caches.delete(name);
      }
    }
  } catch {
    // Ignore cache cleanup errors
  }
}

function estimateKokoroApproxSize(dtype: KokoroDtypeOption): {
  bytes: number;
  label: string;
} {
  switch (dtype) {
    case 'fp32':
      return { bytes: 326 * 1024 * 1024, label: '~326 MB (fp32)' };
    case 'fp16':
      return { bytes: 163 * 1024 * 1024, label: '~163 MB (fp16)' };
    case 'q4':
      return { bytes: 65 * 1024 * 1024, label: '~65 MB (q4)' };
    case 'q8':
      return { bytes: 92 * 1024 * 1024, label: '~92 MB (q8)' };
    case 'auto':
    default:
      return { bytes: 92 * 1024 * 1024, label: '~92–326 MB (auto)' };
  }
}

export interface KokoroProviderConfig {
  device: KokoroBackendPreference;
  dtype: KokoroDtypeOption;
  useWorker: boolean;
}

/**
 * Optional local neural TTS provider wrapping real `kokoro-js` +
 * `onnx-community/Kokoro-82M-v1.0-ONNX` (Web Worker + WebGPU/WASM fallback).
 *
 * STRICT ZERO AUTO-DOWNLOAD POLICY:
 * - Starts in `'not_installed'` (`status: 'uninitialized'`) with zero network
 *   requests, zero Worker startup, and zero ONNX/WASM allocations.
 * - `checkAvailability()` and `refreshCatalog()` inspect ONLY local hardware
 *   capabilities and browser CacheStorage—never downloading model weights.
 * - Downloads or initializes strictly on explicit user click (`downloadModel`,
 *   `loadModel`, `connect`, or `initialize`).
 */
export class KokoroTTSProvider implements TTSProvider {
  readonly id = 'kokoro';
  readonly name = 'Kokoro-82M (Neuronal Local ONNX)';
  readonly version = KOKORO_ADAPTER_VERSION;
  readonly kind: TTSProviderKind = 'browser_neural';
  readonly description =
    'Motor neuronal local opcional basado en onnx-community/Kokoro-82M-v1.0-ONNX (Web Worker, WebGPU con respaldo WASM). Genera PCM de 24 kHz apto para DSP Web Audio y exportación WAV.';
  readonly sampleRate = 24000;

  readonly capabilities: TTSProviderCapabilities = {
    isTestEnvironment: false,
    generatesSpeechFromText: true,
    usesImportedAudio: false,
    outputsPcmBuffer: true,
    supportsWavExport: true,
    supportsDspProcessing: true,
    supportsCancellation: true,
    requiresModelDownload: true,
    runsOffMainThread: true,
    supportsWebGPU: true,
    supportsStreaming: false,
    canConnect: true,
    canDisconnect: true,
    canCheckAvailability: true,
    canRefreshCatalog: true,
    canDownloadModels: true,
    canDeleteModels: true,
    canManageModels: true,
    supportsConfig: true,
  };

  readonly supportedParameters: TTSParameterSpec[] = [
    {
      id: 'device',
      label: 'Backend de inferencia',
      type: 'select',
      defaultValue: 'auto',
      appliesAt: 'init',
      options: [
        {
          value: 'auto',
          label: 'Automático (WebGPU → WASM)',
          detail: 'Usa GPU si hay adaptador; cae a WASM (CPU) automáticamente.',
        },
        {
          value: 'webgpu',
          label: 'WebGPU (GPU)',
          detail: 'Inferencia acelerada por GPU (recomendado fp32).',
        },
        {
          value: 'wasm',
          label: 'WASM (CPU)',
          detail: 'Máxima compatibilidad local en CPU (recomendado q8 o q4).',
        },
      ],
    },
    {
      id: 'dtype',
      label: 'Cuantización (dtype)',
      type: 'select',
      defaultValue: 'auto',
      appliesAt: 'init',
      options: [
        {
          value: 'auto',
          label: 'Automático',
          approxSize: 'fp32 GPU / q8 CPU',
          detail: 'Selección óptima según el backend activo.',
        },
        {
          value: 'fp32',
          label: 'fp32',
          approxSize: '~326 MB',
          detail: 'Máxima fidelidad (recomendado en WebGPU).',
        },
        {
          value: 'fp16',
          label: 'fp16',
          approxSize: '~163 MB',
          detail: 'Precisión media en GPU.',
        },
        {
          value: 'q8',
          label: 'q8',
          approxSize: '~92 MB',
          detail: 'Equilibrio calidad/velocidad en WASM.',
        },
        {
          value: 'q4',
          label: 'q4',
          approxSize: '~65 MB',
          detail: 'Bajo consumo de memoria RAM.',
        },
      ],
    },
    {
      id: 'speed',
      label: 'Velocidad',
      type: 'number',
      min: 0.65,
      max: 1.55,
      step: 0.01,
      defaultValue: 1.0,
      appliesAt: 'synthesis',
    },
  ];

  private client: KokoroEngineClient;
  private snapshot: KokoroEngineSnapshot;
  private config: KokoroProviderConfig = {
    device: 'auto',
    dtype: 'auto',
    useWorker: true,
  };
  private hardware: KokoroHardwareCapabilities = {
    checked: false,
    webGpuApiPresent: false,
    webGpuAdapterAvailable: false,
    webGpuAdapterLabel: null,
    wasmSupported: typeof WebAssembly !== 'undefined',
    workerSupported: typeof Worker !== 'undefined',
    cacheApiSupported: typeof caches !== 'undefined',
    deviceMemoryGb: null,
    recommendedDevice: 'wasm',
    recommendedDtype: 'q8',
  };
  private cacheInfo: TTSProviderCacheInfo = {
    supported: typeof caches !== 'undefined',
    fileCount: 0,
    totalBytes: 0,
  };
  private lastAvailabilityCheck: TTSAvailabilityCheckResult | null = null;
  private listeners = new Set<(detail: TTSProviderStatusDetail) => void>();
  private activeInitProgressCb: ((p: TTSInitProgress) => void) | null = null;
  private jobCounter = 0;
  private hasBeenInitialized = false;
  private manuallyDisconnected = false;

  constructor(
    client?: KokoroEngineClient,
    initialConfig?: Partial<KokoroProviderConfig>,
  ) {
    this.client = client ?? new KokoroEngineClient();
    this.snapshot = this.client.getSnapshot();
    if (initialConfig) {
      this.applyConfigPatch(initialConfig, false);
    }

    // Subscribe to internal engine snapshots; ZERO network/worker startup happens here
    this.client.subscribe((snap) => {
      this.snapshot = snap;
      if (snap.progress && this.activeInitProgressCb) {
        this.activeInitProgressCb({
          percent: snap.progress.percent,
          loadedBytes: snap.progress.loadedBytes,
          totalBytes: snap.progress.totalBytes,
          activeFile: snap.progress.activeFile,
          statusText: snap.progress.statusText,
          completedFiles: snap.progress.completedFiles,
          totalTrackedFiles: snap.progress.totalTrackedFiles,
        });
      }
      this.emit();
    });
  }

  get supportedLanguages(): string[] {
    return this.getSupportedLanguages();
  }

  getSupportedLanguages(): string[] {
    if (this.snapshot.voices.length > 0) {
      const langs = Array.from(
        new Set(this.snapshot.voices.map((v) => v.language)),
      );
      if (langs.length > 0) return langs;
    }
    return ['es', 'es-ES', 'es-419', 'en-US', 'en-GB'];
  }

  getRuntimeVersion(): string | null {
    if (this.snapshot.status === 'ready' || this.snapshot.status === 'generating') {
      const dev = this.snapshot.activeDevice
        ? this.snapshot.activeDevice.toUpperCase()
        : 'ONNX';
      return `kokoro-js · ${KOKORO_MODEL_VERSION} (${dev})`;
    }
    return `ONNX Runtime Web · ${KOKORO_MODEL_VERSION}`;
  }

  getConfigSchema(): TTSProviderConfigField[] {
    return [
      {
        key: 'device',
        label: 'Dispositivo de inferencia',
        description:
          'Selecciona aceleración WebGPU o ejecución compatible en WASM (CPU).',
        type: 'select',
        group: 'execution',
        defaultValue: 'auto',
        requiresReconnect: true,
        options: [
          {
            value: 'auto',
            label: 'Automático (WebGPU → WASM)',
            detail: 'Usa GPU si existe adaptador; cae a WASM automáticamente.',
          },
          {
            value: 'webgpu',
            label: 'WebGPU (GPU)',
            detail: 'Inferencia acelerada en GPU local.',
          },
          {
            value: 'wasm',
            label: 'WASM (CPU)',
            detail: 'Máxima compatibilidad sin requerir GPU.',
          },
        ],
      },
      {
        key: 'dtype',
        label: 'Cuantización / Precisión (dtype)',
        description:
          'Controla el tamaño descargado y el consumo de memoria RAM/VRAM.',
        type: 'select',
        group: 'execution',
        defaultValue: 'auto',
        requiresReconnect: true,
        options: [
          {
            value: 'auto',
            label: 'Automático (fp32 GPU / q8 CPU)',
          },
          { value: 'fp32', label: 'fp32 (~326 MB · Máxima fidelidad)' },
          { value: 'fp16', label: 'fp16 (~163 MB · GPU media)' },
          { value: 'q8', label: 'q8 (~92 MB · Equilibrado WASM)' },
          { value: 'q4', label: 'q4 (~65 MB · Bajo consumo RAM)' },
        ],
      },
      {
        key: 'useWorker',
        label: 'Ejecutar en Web Worker',
        description:
          'Mantiene la interfaz fluida a 60 FPS ejecutando la inferencia ONNX fuera del hilo principal.',
        type: 'boolean',
        group: 'execution',
        defaultValue: true,
        requiresReconnect: true,
      },
    ];
  }

  getConfig(): Record<string, unknown> {
    return {
      device: this.config.device,
      dtype: this.config.dtype,
      useWorker: this.config.useWorker,
    };
  }

  private applyConfigPatch(
    patch: Record<string, unknown>,
    shouldEmit = true,
  ): void {
    if (
      patch.device === 'auto' ||
      patch.device === 'webgpu' ||
      patch.device === 'wasm'
    ) {
      this.config.device = patch.device;
    }
    if (
      patch.dtype === 'auto' ||
      patch.dtype === 'fp32' ||
      patch.dtype === 'fp16' ||
      patch.dtype === 'q8' ||
      patch.dtype === 'q4'
    ) {
      this.config.dtype = patch.dtype;
    }
    if (typeof patch.useWorker === 'boolean') {
      this.config.useWorker = patch.useWorker;
    }
    if (shouldEmit) {
      this.emit();
    }
  }

  updateConfig(patch: Record<string, unknown>): void {
    this.applyConfigPatch(patch, true);
  }

  getStatus(): TTSProviderStatus {
    const s = this.snapshot.status;
    if (s === 'idle') return 'uninitialized';
    if (s === 'loading') return 'initializing';
    if (s === 'ready' || s === 'generating') return 'ready';
    if (s === 'error') return 'error';
    return 'uninitialized';
  }

  getEngineState(): EngineAvailabilityState {
    const status = this.getStatus();
    if (status === 'ready') return 'available';
    if (this.manuallyDisconnected) return 'disconnected';
    if (
      status === 'error' &&
      (this.snapshot.error?.category === 'network' || this.hasBeenInitialized)
    ) {
      return 'disconnected';
    }
    if (this.hasBeenInitialized || this.cacheInfo.fileCount > 0) {
      return status === 'initializing' ? 'not_installed' : 'disconnected';
    }
    return 'not_installed';
  }

  getLifecycleState(): TTSProviderLifecycleState {
    const s = this.snapshot.status;
    if (s === 'ready' || s === 'generating') return 'available';
    if (s === 'error') return 'error';
    if (s === 'loading') {
      const prog = this.snapshot.progress;
      const isAlreadyCached = this.cacheInfo.fileCount > 0 || this.hasBeenInitialized;
      if (
        !isAlreadyCached &&
        (!prog || prog.percent < 98 || prog.totalBytes > 0)
      ) {
        return 'installing';
      }
      return 'initializing';
    }
    if (this.manuallyDisconnected || this.cacheInfo.fileCount > 0 || this.hasBeenInitialized) {
      return 'disconnected';
    }
    return 'not_installed';
  }

  getModels(): TTSModelDescriptor[] {
    const status = this.snapshot.status;
    const isLoaded = status === 'ready' || status === 'generating';
    const isCached = this.cacheInfo.fileCount > 0 || this.hasBeenInitialized;
    const isInstalling = status === 'loading';
    const isError = status === 'error';

    let modelStatus: TTSModelStatus = 'not_installed';
    if (isLoaded) {
      modelStatus = 'loaded';
    } else if (isInstalling) {
      modelStatus = 'installing';
    } else if (isError) {
      modelStatus = 'error';
    } else if (isCached) {
      modelStatus = 'installed';
    }

    const activeDtype = this.snapshot.activeDtype ?? this.config.dtype;
    const sizeInfo = estimateKokoroApproxSize(activeDtype);
    const sizeBytes =
      this.cacheInfo.totalBytes > 0 ? this.cacheInfo.totalBytes : sizeInfo.bytes;

    return [
      {
        id: KOKORO_MODEL_ID,
        name: 'Kokoro-82M v1.0 ONNX',
        version: KOKORO_MODEL_VERSION,
        engine: 'onnxruntime-web (kokoro-js)',
        installed: isLoaded || isCached,
        loaded: isLoaded,
        status: modelStatus,
        sizeBytes,
        approxSizeLabel:
          this.cacheInfo.totalBytes > 0 ? undefined : sizeInfo.label,
        languages: this.getSupportedLanguages(),
        sampleRate: this.sampleRate,
        quantization:
          activeDtype === 'auto'
            ? this.hardware.recommendedDtype
            : activeDtype,
        license: KOKORO_DOCUMENTED_LICENSE,
        description:
          'Modelo neuronal multilingüe ligero (82M parámetros) ejecutado 100% en el navegador con CacheStorage local. Se descarga únicamente bajo demanda explícita.',
        canDownload: !isLoaded && !isCached,
        canDelete: isLoaded || isCached,
        canLoad: true,
        errorMessage: isError ? this.snapshot.error?.message : undefined,
      },
    ];
  }

  getStatusDetail(): TTSProviderStatusDetail {
    const status = this.getStatus();
    const engineState = this.getEngineState();
    const lifecycleState = this.getLifecycleState();
    const backend = this.snapshot.activeDevice
      ? `${this.snapshot.activeDevice === 'webgpu' ? 'WebGPU' : 'WASM'} (${this.snapshot.activeDtype ?? 'q8'}) · ${
          this.snapshot.executionContext === 'worker'
            ? 'Web Worker'
            : 'Hilo principal'
        }`
      : null;

    const mappedError: TTSProviderError | null = this.snapshot.error
      ? {
          category: this.snapshot.error.category,
          title: this.snapshot.error.title,
          message: this.snapshot.error.message,
          suggestion: this.snapshot.error.suggestion,
          rawDetail: this.snapshot.error.rawDetail,
          recoveryOptions: this.snapshot.error.canSwitchToLowMemoryWasm
            ? { device: 'wasm', dtype: 'q4' }
            : undefined,
          recoveryLabel: this.snapshot.error.canSwitchToLowMemoryWasm
            ? 'Cambiar a WASM (q4) y reintentar'
            : undefined,
        }
      : null;

    const downloadProgress: TTSInitProgress | null = this.snapshot.progress
      ? {
          percent: this.snapshot.progress.percent,
          loadedBytes: this.snapshot.progress.loadedBytes,
          totalBytes: this.snapshot.progress.totalBytes,
          activeFile: this.snapshot.progress.activeFile,
          statusText: this.snapshot.progress.statusText,
          completedFiles: this.snapshot.progress.completedFiles,
          totalTrackedFiles: this.snapshot.progress.totalTrackedFiles,
        }
      : null;

    const diagnostics: string[] = [];
    if (this.hardware.checked) {
      diagnostics.push(
        `WebGPU: ${
          this.hardware.webGpuAdapterAvailable
            ? this.hardware.webGpuAdapterLabel || 'Adaptador listo'
            : 'No disponible (respaldo WASM)'
        }`,
      );
      diagnostics.push(
        `WASM: ${this.hardware.wasmSupported ? 'Disponible' : 'No soportado'} · Worker: ${
          this.hardware.workerSupported
            ? this.config.useWorker
              ? 'Activado'
              : 'Desactivado en preferencias'
            : 'No disponible'
        }`,
      );
      if (this.cacheInfo.supported) {
        diagnostics.push(
          this.cacheInfo.fileCount > 0
            ? `Caché local detectada: ${this.cacheInfo.fileCount} archivo(s)`
            : 'Caché local vacía (sin modelo descargado aún).',
        );
      }
    } else {
      diagnostics.push(
        'Opcional bajo demanda: no descarga ningún archivo hasta que pulses «Descargar» o «Inicializar».',
      );
    }

    return {
      providerId: this.id,
      status,
      engineState,
      lifecycleState,
      engineVersion: this.getRuntimeVersion(),
      backend,
      error: mappedError,
      downloadProgress,
      loadedModelId: status === 'ready' ? KOKORO_MODEL_ID : null,
      runsOffMainThread:
        this.snapshot.executionContext !== null
          ? this.snapshot.executionContext === 'worker'
          : this.config.useWorker && this.hardware.workerSupported,
      isSynthesizing: this.snapshot.status === 'generating',
      synthesizingProgress: this.snapshot.generatingProgress
        ? {
            segmentId: this.snapshot.generatingProgress.segmentId,
            chunkIndex: this.snapshot.generatingProgress.chunkIndex,
            totalChunks: this.snapshot.generatingProgress.totalChunks,
          }
        : null,
      fallbackNotice: this.snapshot.fallbackNotice,
      diagnostics,
      cacheInfo: this.cacheInfo,
      lastAvailabilityCheck: this.lastAvailabilityCheck,
      hasSpanishVoices:
        this.snapshot.voices.length > 0
          ? this.snapshot.hasSpanishNeuralVoices
          : true,
      voicesVerified: this.snapshot.voices.length > 0,
    };
  }

  getVoices(): TTSVoice[] {
    if (this.snapshot.voices.length > 0) {
      const mapped = this.snapshot.voices.map(mapKokoroVoiceToTTSVoice);
      const existingIds = new Set(mapped.map((v) => v.id));
      const missingSeeds = KOKORO_SEED_VOICES.filter((v) => !existingIds.has(v.id));
      return [...missingSeeds, ...mapped];
    }
    return KOKORO_SEED_VOICES;
  }

  subscribe(listener: (detail: TTSProviderStatusDetail) => void): () => void {
    this.listeners.add(listener);
    listener(this.getStatusDetail());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const detail = this.getStatusDetail();
    for (const listener of this.listeners) {
      listener(detail);
    }
  }

  async probeEnvironment(): Promise<void> {
    const [hw, cache] = await Promise.all([
      detectKokoroHardware(),
      inspectKokoroBrowserCacheInternal(),
    ]);
    this.hardware = hw;
    this.cacheInfo = cache;
    this.emit();
  }

  /**
   * Non-destructive hardware & CacheStorage availability check.
   * STRICTLY ZERO model downloads!
   */
  async checkAvailability(): Promise<TTSAvailabilityCheckResult> {
    const t0 = performance.now();
    await this.probeEnvironment();
    const latencyMs = Math.max(1, Math.round(performance.now() - t0));
    const canRun = this.hardware.wasmSupported || this.hardware.webGpuAdapterAvailable;
    const isLoaded = this.getStatus() === 'ready';
    const hasCache = this.cacheInfo.fileCount > 0;

    const details: string[] = [
      `WebGPU: ${
        this.hardware.webGpuAdapterAvailable
          ? this.hardware.webGpuAdapterLabel || 'Adaptador disponible'
          : 'No disponible (usará WASM)'
      }`,
      `WebAssembly: ${this.hardware.wasmSupported ? 'Compatible' : 'No soportado'} · Web Worker: ${
        this.hardware.workerSupported ? 'Compatible' : 'No soportado'
      }`,
      hasCache
        ? `Caché local: ${this.cacheInfo.fileCount} archivo(s) encontrado(s)`
        : 'Caché local: sin modelo instalado (descarga manual bajo demanda).',
    ];

    const summary = !canRun
      ? 'Navegador incompatible: no se detectó WebGPU ni WebAssembly.'
      : isLoaded
        ? `Motor cargado y disponible (${this.snapshot.activeDevice?.toUpperCase() ?? 'ONNX'} · ${this.snapshot.activeDtype ?? 'q8'}).`
        : hasCache
          ? `Compatible (${this.hardware.recommendedDevice.toUpperCase()}) · Modelo en caché local listo para cargar.`
          : `Entorno compatible (${this.hardware.recommendedDevice.toUpperCase()} recomendado) · Sin descargar todavía.`;

    const result: TTSAvailabilityCheckResult = {
      providerId: this.id,
      checkedAt: Date.now(),
      available: isLoaded,
      lifecycleState: this.getLifecycleState(),
      engineState: this.getEngineState(),
      latencyMs,
      engineVersion: this.getRuntimeVersion() ?? undefined,
      summary,
      details,
    };
    this.lastAvailabilityCheck = result;
    this.emit();
    return result;
  }

  async refreshCatalog(): Promise<TTSCatalogRefreshResult> {
    await this.probeEnvironment();
    const models = this.getModels();
    const voices = this.getVoices();
    const langs = this.getSupportedLanguages();
    return {
      providerId: this.id,
      refreshedAt: Date.now(),
      modelsCount: models.length,
      voicesCount: voices.length,
      languagesCount: langs.length,
      summary: `Catálogo actualizado: ${models.length} modelo(s), ${voices.length} voz/voces (${this.snapshot.voices.length > 0 ? 'verificadas' : 'referencia previa a carga'}).`,
    };
  }

  async inspectCache(): Promise<TTSProviderCacheInfo> {
    this.cacheInfo = await inspectKokoroBrowserCacheInternal();
    this.emit();
    return this.cacheInfo;
  }

  async clearCache(): Promise<void> {
    this.client.unload();
    this.hasBeenInitialized = false;
    this.manuallyDisconnected = false;
    await clearKokoroBrowserCacheInternal();
    this.cacheInfo = await inspectKokoroBrowserCacheInternal();
    this.emit();
  }

  async connect(
    options?: TTSInitOptions,
    onProgress?: (progress: TTSInitProgress) => void,
  ): Promise<void> {
    return this.initialize(options, onProgress);
  }

  async disconnect(): Promise<void> {
    return this.dispose();
  }

  async downloadModel(
    _modelId: string,
    onProgress?: (progress: TTSInitProgress) => void,
  ): Promise<void> {
    await this.initialize(undefined, onProgress);
  }

  async loadModel(
    _modelId: string,
    onProgress?: (progress: TTSInitProgress) => void,
  ): Promise<void> {
    await this.initialize(undefined, onProgress);
  }

  async unloadModel(_modelId: string): Promise<void> {
    await this.dispose();
  }

  async deleteModel(_modelId: string): Promise<void> {
    await this.clearCache();
  }

  async initialize(
    options?: TTSInitOptions,
    onProgress?: (progress: TTSInitProgress) => void,
  ): Promise<void> {
    const rawDevice = String(
      options?.device ?? options?.params?.device ?? this.config.device ?? 'auto',
    );
    const backendPreference: KokoroBackendPreference =
      rawDevice === 'webgpu' || rawDevice === 'wasm' ? rawDevice : 'auto';

    const rawDtype = String(
      options?.dtype ?? options?.params?.dtype ?? this.config.dtype ?? 'auto',
    );
    const dtypePreference: KokoroDtypeOption =
      rawDtype === 'fp32' ||
      rawDtype === 'fp16' ||
      rawDtype === 'q8' ||
      rawDtype === 'q4'
        ? rawDtype
        : 'auto';

    const useWorker =
      typeof options?.useWorker === 'boolean'
        ? options.useWorker
        : typeof options?.params?.useWorker === 'boolean'
          ? options.params.useWorker
          : this.config.useWorker;

    this.config = {
      device: backendPreference,
      dtype: dtypePreference,
      useWorker,
    };

    this.manuallyDisconnected = false;
    this.activeInitProgressCb = onProgress ?? null;
    try {
      const snap = await this.client.initialize({
        backendPreference,
        dtypePreference,
        useWorker,
        hardware: this.hardware.checked ? this.hardware : undefined,
      });
      this.cacheInfo = await inspectKokoroBrowserCacheInternal();
      if (snap.status === 'ready') {
        this.hasBeenInitialized = true;
      }
      this.emit();
      if (snap.status !== 'ready') {
        throw new Error(
          snap.error?.message ||
            'No se pudo inicializar el proveedor Kokoro-82M.',
        );
      }
    } finally {
      this.activeInitProgressCb = null;
    }
  }

  async synthesize(request: TTSSynthesisRequest): Promise<TTSSynthesisResult> {
    if (this.getStatus() !== 'ready') {
      throw new Error(
        'Kokoro-82M no está inicializado. Descárgalo explícitamente desde Preferencias → Motores TTS y Modelos.',
      );
    }

    const jobId = request.jobId || `kokoro_job_${++this.jobCounter}`;
    const res = await this.client.generateSpeech({
      text: request.text,
      voiceId: request.voiceId,
      preferredGender: request.preferredGender,
      speed: request.speed,
      segmentId: request.segmentId,
    });

    const verifiedVoice = this.snapshot.voices.find(
      (v) => v.id === res.voiceId,
    );
    const voiceName = verifiedVoice
      ? `${verifiedVoice.name} (${res.voiceId})`
      : res.voiceId;

    const backendLabel = `${res.device === 'webgpu' ? 'WebGPU' : 'WASM'} (${res.dtype}) · ${
      res.executionContext === 'worker' ? 'Worker' : 'Hilo principal'
    }`;

    return {
      mode: 'pcm',
      pcm: res.pcm,
      sampleRate: res.sampleRate,
      durationSec: res.durationSec,
      voiceId: res.voiceId,
      voiceName,
      providerId: this.id,
      jobId,
      audioState: 'generated',
      origin: 'tts',
      isNeuralTts: true,
      resolvedFromVoiceId: res.resolvedFromVoiceId,
      metadata: {
        modelId: KOKORO_MODEL_ID,
        backendLabel,
        elapsedMs: res.elapsedMs,
        chunkCount: res.chunkCount,
      },
    };
  }

  cancel(_jobId?: string): void {
    this.client.cancelGeneration();
  }

  async dispose(): Promise<void> {
    this.client.unload();
    this.manuallyDisconnected = true;
    this.emit();
  }
}
