import {
  KOKORO_CDN_URLS,
  KOKORO_MODEL_ID,
  KokoroActiveDevice,
  KokoroActiveDtype,
  KokoroBackendPreference,
  KokoroDownloadProgress,
  KokoroDtypeOption,
  KokoroEngineSnapshot,
  KokoroErrorInfo,
  KokoroExecutionContext,
  KokoroFileProgress,
  KokoroGenerationResult,
  KokoroHardwareCapabilities,
  KokoroProgressEvent,
  KokoroRawVoiceEntry,
  KokoroTTSInstance,
  KokoroVoiceMetadata,
} from './kokoroTypes';
import {
  buildKokoroWorkerSource,
  parseAndPrioritizeKokoroVoices,
  splitTextIntoNaturalChunks,
} from './kokoroWorkerScript';

interface KokoroModuleShape {
  KokoroTTS: {
    from_pretrained: (
      modelId: string,
      options: {
        dtype?: KokoroActiveDtype;
        device?: KokoroActiveDevice;
        progress_callback?: (info: KokoroProgressEvent) => void;
      },
    ) => Promise<KokoroTTSInstance>;
  };
}

interface WebGpuAdapterLike {
  info?: {
    vendor?: string;
    architecture?: string;
    device?: string;
    description?: string;
  };
  requestAdapterInfo?: () => Promise<{
    vendor?: string;
    architecture?: string;
    device?: string;
    description?: string;
  }>;
}

interface NavigatorWithGpu {
  gpu?: {
    requestAdapter: () => Promise<WebGpuAdapterLike | null>;
  };
  deviceMemory?: number;
}

/**
 * Classifies real browser / ONNX / WebGPU / CDN errors into clear Spanish diagnostics.
 */
export function classifyKokoroError(
  err: unknown,
  phase: 'init' | 'generate',
): KokoroErrorInfo {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null && 'message' in err
        ? String((err as { message?: unknown }).message)
        : String(err ?? 'Error desconocido');
  const lower = raw.toLowerCase();

  if (lower.includes('cancelad') || lower.includes('cancelled')) {
    return {
      category: 'cancelled',
      title: 'Síntesis cancelada',
      message: 'La solicitud anterior fue cancelada antes de completarse.',
      suggestion: 'Puedes iniciar una nueva generación cuando lo necesites.',
      rawDetail: raw,
    };
  }

  // Memory / OOM / WebGPU device lost
  if (
    lower.includes('out of memory') ||
    lower.includes('oom') ||
    lower.includes('allocation') ||
    lower.includes('device lost') ||
    lower.includes('memory') ||
    lower.includes('rangeerror') ||
    lower.includes('buffer size') ||
    lower.includes('std::bad_alloc')
  ) {
    return {
      category: 'memory',
      title: 'Memoria insuficiente (OOM)',
      message:
        'El navegador se quedó sin memoria de vídeo o RAM al cargar o ejecutar Kokoro-82M.',
      suggestion:
        'Cambia a cuantización q4 en modo WASM (CPU) para reducir el uso de memoria y cierra otras pestañas pesadas.',
      rawDetail: raw,
      canSwitchToLowMemoryWasm: true,
    };
  }

  // Network / Fetch / CORS / CDN / Hugging Face download failures
  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network') ||
    lower.includes('cors') ||
    lower.includes('cdn') ||
    lower.includes('404') ||
    lower.includes('403') ||
    lower.includes('502') ||
    lower.includes('503') ||
    lower.includes('offline') ||
    lower.includes('load failed') ||
    lower.includes('import')
  ) {
    return {
      category: 'network',
      title: 'Error de descarga o red',
      message:
        'No se pudieron descargar los archivos ONNX o el paquete kokoro-js desde la red.',
      suggestion:
        'Comprueba tu conexión a internet o si tu red bloquea Hugging Face / jsDelivr, y pulsa «Reintentar».',
      rawDetail: raw,
    };
  }

  // Compatibility (WebGPU shader/adapter, WebAssembly, Worker)
  if (
    lower.includes('webgpu') ||
    lower.includes('gpu') ||
    lower.includes('adapter') ||
    lower.includes('shader') ||
    lower.includes('wgsl') ||
    lower.includes('wasm') ||
    lower.includes('webassembly') ||
    lower.includes('sharedarraybuffer') ||
    lower.includes('not supported') ||
    lower.includes('unsupported')
  ) {
    return {
      category: 'compatibility',
      title: 'Incompatibilidad de aceleración de hardware',
      message:
        'El backend de hardware solicitado no es compatible con este dispositivo o navegador.',
      suggestion:
        'Usa el modo WASM (CPU) con cuantización q8 o q4 para máxima compatibilidad local.',
      rawDetail: raw,
      canSwitchToLowMemoryWasm: true,
    };
  }

  return {
    category: 'synthesis',
    title:
      phase === 'init'
        ? 'Error al inicializar Kokoro-82M'
        : 'Error durante la síntesis neuronal',
    message:
      phase === 'init'
        ? 'No se pudo inicializar el modelo local Kokoro-82M-v1.0-ONNX.'
        : 'Ocurrió un error al generar el audio neuronal para este texto.',
    suggestion:
      'Verifica que el texto no esté vacío, selecciona una voz verificada o reinicia el modelo en modo WASM (q8/q4).',
    rawDetail: raw,
    canSwitchToLowMemoryWasm: true,
  };
}

/**
 * Honestly probes browser hardware capabilities (verifying an actual WebGPU adapter).
 */
export async function detectKokoroHardware(): Promise<KokoroHardwareCapabilities> {
  const nav =
    typeof navigator !== 'undefined'
      ? (navigator as unknown as NavigatorWithGpu)
      : null;
  const wasmSupported = typeof WebAssembly !== 'undefined';
  const workerSupported = typeof Worker !== 'undefined';
  const cacheApiSupported = typeof caches !== 'undefined';
  const deviceMemoryGb =
    nav && typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null;

  const webGpuApiPresent = Boolean(nav && 'gpu' in nav && nav.gpu);
  let webGpuAdapterAvailable = false;
  let webGpuAdapterLabel: string | null = null;

  if (webGpuApiPresent && nav?.gpu) {
    try {
      const adapter = await nav.gpu.requestAdapter();
      if (adapter) {
        webGpuAdapterAvailable = true;
        try {
          const info =
            adapter.info ??
            (typeof adapter.requestAdapterInfo === 'function'
              ? await adapter.requestAdapterInfo()
              : undefined);
          const parts = [
            info?.description,
            info?.vendor,
            info?.architecture,
          ].filter((p): p is string => Boolean(p && p.trim().length > 0));
          webGpuAdapterLabel = parts.length > 0 ? parts.join(' · ') : 'Adaptador WebGPU activo';
        } catch {
          webGpuAdapterLabel = 'Adaptador WebGPU activo';
        }
      }
    } catch {
      webGpuAdapterAvailable = false;
    }
  }

  const recommendedDevice: KokoroActiveDevice = webGpuAdapterAvailable
    ? 'webgpu'
    : 'wasm';
  const recommendedDtype: KokoroActiveDtype = webGpuAdapterAvailable
    ? 'fp32'
    : deviceMemoryGb !== null && deviceMemoryGb <= 4
      ? 'q4'
      : 'q8';

  return {
    checked: true,
    webGpuApiPresent,
    webGpuAdapterAvailable,
    webGpuAdapterLabel,
    wasmSupported,
    workerSupported,
    cacheApiSupported,
    deviceMemoryGb,
    recommendedDevice,
    recommendedDtype,
  };
}

function resolveDtypeForDevice(
  pref: KokoroDtypeOption,
  device: KokoroActiveDevice,
): KokoroActiveDtype {
  if (pref !== 'auto') return pref;
  return device === 'webgpu' ? 'fp32' : 'q8';
}

/**
 * Aggregates real per-file `progress_callback` events from `@huggingface/transformers` / `kokoro-js`
 * without ever inventing fake progress or allowing erratic backward jumps.
 */
class RealDownloadProgressTracker {
  private files = new Map<string, KokoroFileProgress>();
  private maxPercent = 0;

  reset(): void {
    this.files.clear();
    this.maxPercent = 0;
  }

  ingest(ev: KokoroProgressEvent): KokoroDownloadProgress {
    const fileKey = ev.file || ev.name || 'modelo';
    const existing = this.files.get(fileKey) ?? {
      file: fileKey,
      status: ev.status || 'progress',
      loaded: 0,
      total: 0,
      progress: 0,
    };

    const status = ev.status || existing.status;
    let loaded =
      typeof ev.loaded === 'number' && Number.isFinite(ev.loaded) && ev.loaded >= 0
        ? ev.loaded
        : existing.loaded;
    let total =
      typeof ev.total === 'number' && Number.isFinite(ev.total) && ev.total > 0
        ? ev.total
        : existing.total;
    let filePct =
      typeof ev.progress === 'number' && Number.isFinite(ev.progress)
        ? Math.max(0, Math.min(100, ev.progress))
        : existing.progress;

    if (status === 'done' || status === 'ready') {
      if (total > 0) loaded = total;
      filePct = 100;
    } else if (total > 0 && loaded > 0) {
      filePct = Math.min(100, (loaded / total) * 100);
    }

    const updated: KokoroFileProgress = {
      file: fileKey,
      status,
      loaded: Math.max(existing.loaded, loaded),
      total: Math.max(existing.total, total),
      progress: Math.max(existing.progress, filePct),
    };
    this.files.set(fileKey, updated);

    let sumLoaded = 0;
    let sumTotal = 0;
    let completedFiles = 0;
    let pctSum = 0;
    const fileList = Array.from(this.files.values());

    for (const f of fileList) {
      if (f.total > 0) {
        sumLoaded += Math.min(f.loaded, f.total);
        sumTotal += f.total;
      }
      if (f.status === 'done' || f.status === 'ready' || f.progress >= 100) {
        completedFiles++;
      }
      pctSum += f.progress;
    }

    let rawPercent = 0;
    if (sumTotal > 0) {
      rawPercent = (sumLoaded / sumTotal) * 100;
    } else if (fileList.length > 0) {
      rawPercent = pctSum / fileList.length;
    }

    if (status === 'ready') {
      rawPercent = 100;
    }

    // Prevent erratic downward bar jumps while staying strictly grounded in real bytes/file progress
    this.maxPercent = Math.max(
      this.maxPercent,
      Math.min(100, Math.round(rawPercent * 10) / 10),
    );

    const statusText =
      status === 'initiate'
        ? `Preparando ${fileKey}...`
        : status === 'download'
          ? `Descargando ${fileKey}...`
          : status === 'progress'
            ? `Descargando ${fileKey}`
            : status === 'done'
              ? `Archivo listo: ${fileKey}`
              : status === 'ready'
                ? 'Compilando sesión ONNX...'
                : `Cargando ${fileKey}...`;

    return {
      percent: this.maxPercent,
      loadedBytes: sumLoaded,
      totalBytes: sumTotal,
      activeFile: fileKey,
      statusText,
      completedFiles,
      totalTrackedFiles: fileList.length,
      files: fileList,
    };
  }
}

type SnapshotListener = (snapshot: KokoroEngineSnapshot) => void;

export class KokoroEngineClient {
  private worker: Worker | null = null;
  private workerBlobUrl: string | null = null;
  private mainThreadTts: KokoroTTSInstance | null = null;
  private mainThreadModule: KokoroModuleShape | null = null;
  private mainThreadCdnUrl: string | null = null;

  private opCounter = 0;
  private activeRequestId = 0;
  private cancelledRequests = new Set<number>();
  private initInFlight: Promise<KokoroEngineSnapshot> | null = null;
  private progressTracker = new RealDownloadProgressTracker();
  private listeners = new Set<SnapshotListener>();

  private snapshot: KokoroEngineSnapshot = {
    status: 'idle',
    modelId: KOKORO_MODEL_ID,
    activeDevice: null,
    activeDtype: null,
    executionContext: null,
    fallbackNotice: null,
    loadedCdnUrl: null,
    progress: null,
    voices: [],
    hasSpanishNeuralVoices: false,
    error: null,
    generatingProgress: null,
  };

  getSnapshot(): KokoroEngineSnapshot {
    return this.snapshot;
  }

  subscribe(listener: SnapshotListener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private updateSnapshot(patch: Partial<KokoroEngineSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }

  private terminateWorker(): void {
    if (this.worker) {
      try {
        this.worker.terminate();
      } catch {
        // Ignore terminate error
      }
      this.worker = null;
    }
    if (this.workerBlobUrl) {
      try {
        URL.revokeObjectURL(this.workerBlobUrl);
      } catch {
        // Ignore revoke error
      }
      this.workerBlobUrl = null;
    }
  }

  private createWorker(): Worker {
    this.terminateWorker();
    const source = buildKokoroWorkerSource();
    const blob = new Blob([source], { type: 'text/javascript' });
    const url = URL.createObjectURL(blob);
    const worker = new Worker(url, { type: 'module' });
    this.worker = worker;
    this.workerBlobUrl = url;
    return worker;
  }

  private async loadMainThreadModule(): Promise<{
    mod: KokoroModuleShape;
    cdnUrl: string;
  }> {
    if (this.mainThreadModule && this.mainThreadCdnUrl) {
      return { mod: this.mainThreadModule, cdnUrl: this.mainThreadCdnUrl };
    }
    const errors: string[] = [];
    for (const url of KOKORO_CDN_URLS) {
      try {
        const mod = (await import(/* @vite-ignore */ url)) as KokoroModuleShape;
        if (
          mod &&
          mod.KokoroTTS &&
          typeof mod.KokoroTTS.from_pretrained === 'function'
        ) {
          this.mainThreadModule = mod;
          this.mainThreadCdnUrl = url;
          return { mod, cdnUrl: url };
        }
        errors.push(`${url}: sin exportación KokoroTTS`);
      } catch (err) {
        errors.push(
          `${url}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
    throw new Error(
      `No se pudo importar kokoro-js en el navegador (${errors.join(' | ')})`,
    );
  }

  private async initInWorker(
    device: KokoroActiveDevice,
    dtype: KokoroActiveDtype,
  ): Promise<{
    voices: Record<string, KokoroRawVoiceEntry>;
    loadedCdnUrl: string | null;
  }> {
    const worker = this.createWorker();
    const opId = ++this.opCounter;
    this.progressTracker.reset();

    return new Promise((resolve, reject) => {
      const cleanup = () => {
        worker.removeEventListener('message', onMessage);
        worker.removeEventListener('error', onError);
      };

      const onError = (ev: ErrorEvent) => {
        cleanup();
        reject(
          new Error(
            ev.message || 'Error fatal al instanciar el Web Worker de Kokoro.',
          ),
        );
      };

      const onMessage = (ev: MessageEvent) => {
        const data = ev.data;
        if (!data || data.opId !== opId) return;

        if (data.type === 'progress') {
          const aggregated = this.progressTracker.ingest(
            (data.info || {}) as KokoroProgressEvent,
          );
          this.updateSnapshot({ progress: aggregated });
          return;
        }

        if (data.type === 'init_ok') {
          cleanup();
          resolve({
            voices: (data.voices || {}) as Record<string, KokoroRawVoiceEntry>,
            loadedCdnUrl: (data.loadedCdnUrl as string) || null,
          });
          return;
        }

        if (data.type === 'init_error') {
          cleanup();
          reject(
            new Error(
              data.error?.message ||
                'Error al cargar el modelo ONNX dentro del Web Worker.',
            ),
          );
        }
      };

      worker.addEventListener('message', onMessage);
      worker.addEventListener('error', onError);
      worker.postMessage({
        type: 'init',
        opId,
        modelId: KOKORO_MODEL_ID,
        device,
        dtype,
      });
    });
  }

  private async initOnMainThread(
    device: KokoroActiveDevice,
    dtype: KokoroActiveDtype,
  ): Promise<{
    voices: Record<string, KokoroRawVoiceEntry>;
    loadedCdnUrl: string;
  }> {
    this.terminateWorker();
    this.mainThreadTts = null;
    this.progressTracker.reset();

    const { mod, cdnUrl } = await this.loadMainThreadModule();
    const instance = await mod.KokoroTTS.from_pretrained(KOKORO_MODEL_ID, {
      dtype,
      device,
      progress_callback: (info) => {
        const aggregated = this.progressTracker.ingest(info || {});
        this.updateSnapshot({ progress: aggregated });
      },
    });
    this.mainThreadTts = instance;
    return {
      voices: instance.voices || {},
      loadedCdnUrl: cdnUrl,
    };
  }

  /**
   * Initializes `onnx-community/Kokoro-82M-v1.0-ONNX` with honest hardware detection,
   * real byte progress, Web Worker execution (with safe Main-Thread fallback),
   * and automatic WebGPU → WASM fallback.
   */
  async initialize(options: {
    backendPreference: KokoroBackendPreference;
    dtypePreference: KokoroDtypeOption;
    useWorker?: boolean;
    hardware?: KokoroHardwareCapabilities;
  }): Promise<KokoroEngineSnapshot> {
    if (this.initInFlight) {
      return this.initInFlight;
    }

    const task = (async (): Promise<KokoroEngineSnapshot> => {
      const hw = options.hardware?.checked
        ? options.hardware
        : await detectKokoroHardware();
      const allowWorker = options.useWorker !== false && hw.workerSupported;

      if (!hw.wasmSupported && !hw.webGpuAdapterAvailable) {
        const errInfo: KokoroErrorInfo = {
          category: 'compatibility',
          title: 'Navegador incompatible con ONNX local',
          message:
            'Tu navegador no expone WebAssembly ni WebGPU para ejecutar Kokoro-82M localmente.',
          suggestion:
            'Actualiza a una versión reciente de Chrome, Edge, Firefox o Safari.',
        };
        this.updateSnapshot({
          status: 'error',
          error: errInfo,
          progress: null,
        });
        return this.snapshot;
      }

      const attempts: Array<{
        device: KokoroActiveDevice;
        dtype: KokoroActiveDtype;
        context: KokoroExecutionContext;
        fallbackReason?: string;
      }> = [];

      const wantsWebGpu =
        options.backendPreference === 'webgpu' ||
        (options.backendPreference === 'auto' && hw.webGpuAdapterAvailable);

      if (wantsWebGpu && hw.webGpuAdapterAvailable) {
        const gpuDtype = resolveDtypeForDevice(options.dtypePreference, 'webgpu');
        if (allowWorker) {
          attempts.push({
            device: 'webgpu',
            dtype: gpuDtype,
            context: 'worker',
          });
        }
        attempts.push({
          device: 'webgpu',
          dtype: gpuDtype,
          context: 'main_thread',
          fallbackReason:
            options.useWorker === false
              ? 'Web Worker desactivado en preferencias; ejecutando WebGPU en hilo principal.'
              : hw.workerSupported
                ? 'WebGPU no estuvo disponible dentro del Web Worker; ejecutando WebGPU en hilo principal.'
                : 'Web Workers no disponibles; ejecutando WebGPU en hilo principal.',
        });
      }

      // Always queue WASM fallback unless user explicitly locked WebGPU-only and WebGPU wasn't even available
      const wasmDtype: KokoroActiveDtype =
        options.dtypePreference === 'q4'
          ? 'q4'
          : options.backendPreference === 'wasm' &&
              options.dtypePreference !== 'auto'
            ? options.dtypePreference
            : 'q8';

      const wasmFallbackReason =
        options.backendPreference === 'auto' && !hw.webGpuAdapterAvailable
          ? 'WebGPU no disponible en este equipo; usando WASM (CPU) automáticamente.'
          : wantsWebGpu
            ? 'WebGPU falló durante la inicialización; cambio automático a WASM (CPU).'
            : undefined;

      if (hw.wasmSupported) {
        if (allowWorker) {
          attempts.push({
            device: 'wasm',
            dtype: wasmDtype,
            context: 'worker',
            fallbackReason: wasmFallbackReason,
          });
        }
        attempts.push({
          device: 'wasm',
          dtype: wasmDtype,
          context: 'main_thread',
          fallbackReason:
            options.useWorker === false
              ? 'Web Worker desactivado en preferencias; ejecutando WASM en hilo principal.'
              : hw.workerSupported
                ? 'No se pudo iniciar el Web Worker; ejecutando WASM en hilo principal.'
                : wasmFallbackReason || 'Ejecutando WASM en hilo principal.',
        });
      }

      if (attempts.length === 0) {
        const errInfo: KokoroErrorInfo = {
          category: 'compatibility',
          title: 'WebGPU no disponible',
          message:
            'Seleccionaste WebGPU manualmente, pero este dispositivo no devolvió un adaptador WebGPU válido.',
          suggestion:
            'Cambia el motor a «Automático (WebGPU → WASM)» o «WASM (CPU)».',
          canSwitchToLowMemoryWasm: true,
        };
        this.updateSnapshot({ status: 'error', error: errInfo, progress: null });
        return this.snapshot;
      }

      this.updateSnapshot({
        status: 'loading',
        error: null,
        fallbackNotice: null,
        progress: {
          percent: 0,
          loadedBytes: 0,
          totalBytes: 0,
          activeFile: 'kokoro-js',
          statusText: 'Conectando con kokoro-js y onnx-community/Kokoro-82M-v1.0-ONNX...',
          completedFiles: 0,
          totalTrackedFiles: 0,
          files: [],
        },
      });

      let lastErr: unknown = null;
      for (const attempt of attempts) {
        try {
          this.updateSnapshot({
            activeDevice: attempt.device,
            activeDtype: attempt.dtype,
            executionContext: attempt.context,
            fallbackNotice: attempt.fallbackReason ?? null,
          });

          const res =
            attempt.context === 'worker'
              ? await this.initInWorker(attempt.device, attempt.dtype)
              : await this.initOnMainThread(attempt.device, attempt.dtype);

          const voices = parseAndPrioritizeKokoroVoices(res.voices, true);
          const hasSpanishNeuralVoices = voices.some(
            (v) => v.languageGroup === 'es',
          );

          this.updateSnapshot({
            status: 'ready',
            activeDevice: attempt.device,
            activeDtype: attempt.dtype,
            executionContext: attempt.context,
            fallbackNotice: attempt.fallbackReason ?? null,
            loadedCdnUrl: res.loadedCdnUrl,
            voices,
            hasSpanishNeuralVoices,
            error: null,
            progress: {
              percent: 100,
              loadedBytes: this.snapshot.progress?.loadedBytes ?? 0,
              totalBytes: this.snapshot.progress?.totalBytes ?? 0,
              activeFile: KOKORO_MODEL_ID,
              statusText: `Modelo listo · ${attempt.device.toUpperCase()} (${attempt.dtype})`,
              completedFiles: this.snapshot.progress?.completedFiles ?? 1,
              totalTrackedFiles: this.snapshot.progress?.totalTrackedFiles ?? 1,
              files: this.snapshot.progress?.files ?? [],
            },
          });

          return this.snapshot;
        } catch (err) {
          lastErr = err;
          // If it's a pure network/offline failure, retrying other backends won't help
          const classified = classifyKokoroError(err, 'init');
          if (classified.category === 'network') {
            break;
          }
        }
      }

      const finalErr = classifyKokoroError(lastErr, 'init');
      this.terminateWorker();
      this.mainThreadTts = null;
      this.updateSnapshot({
        status: 'error',
        activeDevice: null,
        activeDtype: null,
        executionContext: null,
        error: finalErr,
        progress: null,
      });
      return this.snapshot;
    })();

    this.initInFlight = task;
    try {
      return await task;
    } finally {
      this.initInFlight = null;
    }
  }

  /**
   * Resolves a requested voice ID strictly against the loaded `tts.voices` registry
   * so `kokoro-js` never throws `Voice not found`.
   */
  resolveVerifiedVoiceId(
    requestedId: string,
    preferredGender?: 'female' | 'male',
  ): { voiceId: string; wasRemapped: boolean } {
    const voices = this.snapshot.voices;
    if (voices.length === 0) {
      return { voiceId: requestedId, wasRemapped: false };
    }
    if (voices.some((v) => v.id === requestedId)) {
      return { voiceId: requestedId, wasRemapped: false };
    }

    // Prefer Spanish voices matching requested gender, then any Spanish, then matching gender, then first voice
    const genderToMatch =
      preferredGender ??
      (requestedId.charAt(1) === 'f'
        ? 'female'
        : requestedId.charAt(1) === 'm'
          ? 'male'
          : undefined);

    const spanishVoices = voices.filter((v) => v.languageGroup === 'es');
    if (spanishVoices.length > 0) {
      const genderMatch = genderToMatch
        ? spanishVoices.find((v) => v.gender === genderToMatch)
        : undefined;
      return {
        voiceId: (genderMatch ?? spanishVoices[0]).id,
        wasRemapped: true,
      };
    }

    if (genderToMatch) {
      const anyGender = voices.find((v) => v.gender === genderToMatch);
      if (anyGender) {
        return { voiceId: anyGender.id, wasRemapped: true };
      }
    }

    return { voiceId: voices[0].id, wasRemapped: true };
  }

  cancelGeneration(): void {
    const prev = this.activeRequestId;
    if (prev > 0) {
      this.cancelledRequests.add(prev);
      if (this.worker) {
        try {
          this.worker.postMessage({ type: 'cancel', requestId: prev });
        } catch {
          // Ignore worker postMessage errors
        }
      }
    }
    if (this.snapshot.status === 'generating') {
      this.updateSnapshot({
        status:
          this.worker || this.mainThreadTts ? 'ready' : 'idle',
        generatingProgress: null,
      });
    }
  }

  async generateSpeech(params: {
    text: string;
    voiceId: string;
    preferredGender?: 'female' | 'male';
    speed?: number;
    segmentId?: string;
    allowWebGpuFallback?: boolean;
  }): Promise<KokoroGenerationResult> {
    const cleanText = params.text.trim();
    if (!cleanText) {
      throw new Error('Escribe texto en el segmento antes de generar la voz.');
    }

    if (
      this.snapshot.status !== 'ready' &&
      this.snapshot.status !== 'generating'
    ) {
      throw new Error(
        'Kokoro-82M no está cargado todavía. Inicializa el modelo local primero.',
      );
    }

    // Supersede any stale in-flight request cleanly
    if (this.activeRequestId > 0) {
      this.cancelledRequests.add(this.activeRequestId);
      if (this.worker) {
        try {
          this.worker.postMessage({
            type: 'cancel',
            requestId: this.activeRequestId,
          });
        } catch {
          // Ignore
        }
      }
    }

    const requestId = ++this.activeRequestId;
    const chunks = splitTextIntoNaturalChunks(cleanText, 220);
    const { voiceId, wasRemapped } = this.resolveVerifiedVoiceId(
      params.voiceId,
      params.preferredGender,
    );
    const speed = Math.max(0.5, Math.min(2.0, Number(params.speed) || 1.0));
    const t0 = performance.now();

    this.updateSnapshot({
      status: 'generating',
      error: null,
      generatingProgress: {
        segmentId: params.segmentId,
        chunkIndex: 1,
        totalChunks: chunks.length,
      },
    });

    try {
      const result =
        this.snapshot.executionContext === 'worker' && this.worker
          ? await this.generateInWorker(
              requestId,
              chunks,
              voiceId,
              speed,
              params.segmentId,
            )
          : await this.generateOnMainThread(
              requestId,
              chunks,
              voiceId,
              speed,
              params.segmentId,
            );

      const elapsedMs = Math.round(performance.now() - t0);
      this.updateSnapshot({
        status: 'ready',
        generatingProgress: null,
        error: null,
      });

      return {
        pcm: result.pcm,
        sampleRate: result.sampleRate,
        voiceId,
        resolvedFromVoiceId: wasRemapped ? params.voiceId : undefined,
        durationSec: result.pcm.length / Math.max(1, result.sampleRate),
        elapsedMs,
        device: this.snapshot.activeDevice ?? 'wasm',
        dtype: this.snapshot.activeDtype ?? 'q8',
        executionContext: this.snapshot.executionContext ?? 'main_thread',
        chunkCount: chunks.length,
      };
    } catch (err) {
      const classified = classifyKokoroError(err, 'generate');

      // Automatic WebGPU inference failure fallback to WASM q8
      if (
        params.allowWebGpuFallback !== false &&
        classified.category !== 'cancelled' &&
        this.snapshot.activeDevice === 'webgpu'
      ) {
        const reinit = await this.initialize({
          backendPreference: 'wasm',
          dtypePreference: 'q8',
        });
        if (reinit.status === 'ready') {
          this.updateSnapshot({
            fallbackNotice:
              'La inferencia WebGPU falló en tiempo de ejecución; cambio automático a WASM (q8).',
          });
          return this.generateSpeech({
            ...params,
            allowWebGpuFallback: false,
          });
        }
      }

      if (classified.category === 'cancelled') {
        this.updateSnapshot({
          status: this.worker || this.mainThreadTts ? 'ready' : 'idle',
          generatingProgress: null,
        });
      } else {
        this.updateSnapshot({
          status: this.worker || this.mainThreadTts ? 'ready' : 'error',
          generatingProgress: null,
          error: classified,
        });
      }
      throw new Error(classified.message);
    }
  }

  private generateInWorker(
    requestId: number,
    chunks: string[],
    voice: string,
    speed: number,
    segmentId?: string,
  ): Promise<{ pcm: Float32Array; sampleRate: number }> {
    const worker = this.worker;
    if (!worker) {
      return Promise.reject(new Error('Web Worker de Kokoro no disponible.'));
    }
    const opId = ++this.opCounter;

    return new Promise((resolve, reject) => {
      const cleanup = () => {
        worker.removeEventListener('message', onMessage);
        worker.removeEventListener('error', onError);
      };

      const onError = (ev: ErrorEvent) => {
        cleanup();
        reject(new Error(ev.message || 'Error en Web Worker durante la síntesis.'));
      };

      const onMessage = (ev: MessageEvent) => {
        const data = ev.data;
        if (!data || data.opId !== opId) return;

        if (data.type === 'generate_progress') {
          this.updateSnapshot({
            generatingProgress: {
              segmentId,
              chunkIndex: Number(data.chunkIndex) || 1,
              totalChunks: Number(data.totalChunks) || chunks.length,
            },
          });
          return;
        }

        if (data.type === 'generate_cancelled') {
          cleanup();
          reject(new Error('Síntesis cancelada'));
          return;
        }

        if (data.type === 'generate_ok') {
          cleanup();
          const pcm =
            data.pcm instanceof Float32Array
              ? data.pcm
              : new Float32Array(data.pcm);
          resolve({
            pcm,
            sampleRate: Number(data.sampleRate) || 24000,
          });
          return;
        }

        if (data.type === 'generate_error') {
          cleanup();
          reject(
            new Error(
              data.error?.message || 'Error de inferencia en Kokoro Worker.',
            ),
          );
        }
      };

      worker.addEventListener('message', onMessage);
      worker.addEventListener('error', onError);
      worker.postMessage({
        type: 'generate',
        opId,
        requestId,
        chunks,
        voice,
        speed,
      });
    });
  }

  private async generateOnMainThread(
    requestId: number,
    chunks: string[],
    voice: string,
    speed: number,
    segmentId?: string,
  ): Promise<{ pcm: Float32Array; sampleRate: number }> {
    const tts = this.mainThreadTts;
    if (!tts) {
      throw new Error('Instancia principal de Kokoro-82M no disponible.');
    }

    const generated: Float32Array[] = [];
    let sampleRate = 24000;
    let totalSamples = 0;

    for (let i = 0; i < chunks.length; i++) {
      if (this.cancelledRequests.has(requestId)) {
        this.cancelledRequests.delete(requestId);
        throw new Error('Síntesis cancelada');
      }

      this.updateSnapshot({
        generatingProgress: {
          segmentId,
          chunkIndex: i + 1,
          totalChunks: chunks.length,
        },
      });

      // Yield briefly to keep UI responsive during main-thread fallback
      await new Promise((r) => setTimeout(r, 0));

      const raw = await tts.generate(chunks[i], { voice, speed });

      if (this.cancelledRequests.has(requestId)) {
        this.cancelledRequests.delete(requestId);
        throw new Error('Síntesis cancelada');
      }

      if (!raw || !raw.audio || raw.audio.length === 0) {
        throw new Error('kokoro-js devolvió un búfer de audio vacío.');
      }

      sampleRate = Number(raw.sampling_rate) || 24000;
      const chunkPcm =
        raw.audio instanceof Float32Array
          ? raw.audio
          : new Float32Array(raw.audio);
      generated.push(chunkPcm);
      totalSamples += chunkPcm.length;
    }

    const pauseSamples = Math.floor(sampleRate * 0.14);
    const totalWithPauses =
      totalSamples + Math.max(0, generated.length - 1) * pauseSamples;
    const merged = new Float32Array(Math.max(1, totalWithPauses));
    let offset = 0;
    for (let i = 0; i < generated.length; i++) {
      merged.set(generated[i], offset);
      offset += generated[i].length;
      if (i < generated.length - 1) {
        offset += pauseSamples;
      }
    }

    return { pcm: merged, sampleRate };
  }

  unload(): void {
    this.cancelGeneration();
    this.terminateWorker();
    this.mainThreadTts = null;
    this.progressTracker.reset();
    this.updateSnapshot({
      status: 'idle',
      activeDevice: null,
      activeDtype: null,
      executionContext: null,
      fallbackNotice: null,
      progress: null,
      voices: [],
      hasSpanishNeuralVoices: false,
      error: null,
      generatingProgress: null,
    });
  }
}

export const kokoroEngine = new KokoroEngineClient();
export type { KokoroVoiceMetadata };
