import { getAudioCore } from '../../audio/core';
import { saveStudioPreferences } from '../../storage/preferencesStorage';
import {
  LocalBackendClient,
  LocalBackendClientError,
  validateLocalBackendUrl,
} from '../clients/localBackendClient';
import {
  BackendCapabilitiesResponse,
  BackendHealthResponse,
  BackendJobAudioResult,
  BackendModelDescriptor,
  BackendParameterSpec,
  BackendSynthesizeRequest,
  BackendVoiceDescriptor,
  DEFAULT_LOCAL_BACKEND_URL,
  LocalBackendClientErrorCode,
} from '../contracts/localBackendContract';
import {
  EngineAvailabilityState,
  TTSAvailabilityCheckResult,
  TTSCatalogRefreshResult,
  TTSInitOptions,
  TTSInitProgress,
  TTSLanguageGroup,
  TTSModelDescriptor,
  TTSParameterSpec,
  TTSProvider,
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

export interface LocalBackendProviderConfig {
  baseUrl: string;
  timeoutMs: number;
  pollIntervalMs: number;
  preferAsync: boolean;
}

export interface LocalBackendConnectionTestResult {
  ok: boolean;
  testedUrl: string;
  latencyMs: number;
  health?: BackendHealthResponse;
  capabilities?: BackendCapabilitiesResponse;
  modelsCount?: number;
  voicesCount?: number;
  error?: {
    code: LocalBackendClientErrorCode;
    title: string;
    message: string;
    suggestion: string;
    httpStatus?: number;
  };
}

function classifyLanguageGroup(language: string): TTSLanguageGroup {
  const lower = (language || '').trim().toLowerCase();
  if (lower.startsWith('es')) return 'es';
  if (lower.startsWith('en')) return 'en';
  return 'other';
}

function normalizeGender(
  raw: string | undefined,
): 'female' | 'male' | 'neutral' {
  const lower = (raw || '').trim().toLowerCase();
  if (lower === 'female' || lower === 'f' || lower === 'femenino') {
    return 'female';
  }
  if (lower === 'male' || lower === 'm' || lower === 'masculino') {
    return 'male';
  }
  return 'neutral';
}

function extractBackendAccent(v: BackendVoiceDescriptor): string | null {
  const metaAccent = v.metadata?.accent;
  if (typeof metaAccent === 'string' && metaAccent.trim()) {
    return metaAccent.trim();
  }
  const locale = (v.locale || '').trim();
  const parts = locale.split(/[-_]/);
  if (parts.length >= 2 && parts[1]) {
    return `${parts[0].toLowerCase()}-${parts[1].toUpperCase()}`;
  }
  return null;
}

function mapBackendVoiceToTTSVoice(
  v: BackendVoiceDescriptor,
  providerId: string,
  models: BackendModelDescriptor[],
): TTSVoice {
  const lang = (v.locale || v.language || '').trim();
  const langGroup = classifyLanguageGroup(lang);
  const modelMeta = models.find((m) => m.id === v.modelId);
  const documentedLicense =
    (typeof v.metadata?.license === 'string' && v.metadata.license.trim()) ||
    (modelMeta?.license && modelMeta.license.trim()) ||
    null;
  const rawGender = normalizeGender(v.gender);
  const styleParts = [v.style, v.modelId ? `Modelo: ${v.modelId}` : ''].filter(
    Boolean,
  );
  return {
    id: v.id,
    providerId,
    name: v.name || v.id,
    language: lang,
    languageLabel: lang
      ? langGroup === 'es'
        ? `Español (${lang})`
        : lang.toUpperCase()
      : 'No documentado',
    languageGroup: langGroup,
    accent: extractBackendAccent(v),
    modelId: v.modelId ? v.modelId.trim() : null,
    license: documentedLicense,
    gender: rawGender,
    style: styleParts.join(' · ') || undefined,
    category: `Local HTTP · ${v.modelId || 'v1'}`,
    vocalCharacteristics: {
      gender: rawGender !== 'neutral' ? rawGender : undefined,
      style: v.style?.trim() || undefined,
      timbre:
        typeof v.metadata?.timbre === 'string' && v.metadata.timbre.trim()
          ? v.metadata.timbre.trim()
          : undefined,
      pitchProfile:
        typeof v.metadata?.pitchProfile === 'string' &&
        v.metadata.pitchProfile.trim()
          ? v.metadata.pitchProfile.trim()
          : undefined,
      notes:
        typeof v.metadata?.notes === 'string' && v.metadata.notes.trim()
          ? v.metadata.notes.trim()
          : undefined,
    },
    tags: Array.isArray(v.tags)
      ? v.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
      : [],
    samplePhrase:
      langGroup === 'es'
        ? `Hola, soy ${v.name || v.id}. Verificación de voz desde el servidor TTS local.`
        : `Hello, this is ${v.name || v.id}. Local TTS backend verification.`,
    isLocal: true,
    isNeural: true,
    verified: true,
    extensions: v.metadata ? { ...v.metadata } : {},
  };
}

function mapBackendParametersToTTSParameters(
  models: BackendModelDescriptor[],
  remoteParams: BackendParameterSpec[],
): TTSParameterSpec[] {
  const specs: TTSParameterSpec[] = [];

  if (models.length > 0) {
    const defaultModel =
      models.find((m) => m.loaded)?.id ??
      models.find((m) => m.installed)?.id ??
      models[0].id;
    specs.push({
      id: 'modelId',
      label: 'Modelo remoto',
      type: 'select',
      defaultValue: defaultModel,
      appliesAt: 'init',
      options: models.map((m) => ({
        value: m.id,
        label: m.name || m.id,
        detail: `${m.engine} · ${m.device}${m.loaded ? ' · Cargado' : ''}`,
        approxSize:
          m.sizeBytes > 0
            ? `${(m.sizeBytes / (1024 * 1024)).toFixed(0)} MB`
            : undefined,
      })),
    });
  }

  for (const p of remoteParams) {
    if (p.type === 'number') {
      specs.push({
        id: p.id,
        label: p.label || p.id,
        type: 'number',
        min: p.min,
        max: p.max,
        step: p.step,
        defaultValue:
          typeof p.defaultValue === 'number' ? p.defaultValue : 1.0,
        appliesAt: 'synthesis',
      });
    } else if (p.type === 'select' && p.options && p.options.length > 0) {
      specs.push({
        id: p.id,
        label: p.label || p.id,
        type: 'select',
        defaultValue: String(p.defaultValue ?? p.options[0].value),
        options: p.options.map((o) => ({
          value: o.value,
          label: o.label,
          detail: o.description,
        })),
        appliesAt: 'synthesis',
      });
    }
  }

  return specs;
}

function base64ToArrayBuffer(rawBase64: string): ArrayBuffer {
  const clean = rawBase64.includes(',')
    ? rawBase64.slice(rawBase64.indexOf(',') + 1)
    : rawBase64;
  const binary = atob(clean.trim());
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

async function decodeAudioBytesToMonoPcm(
  buffer: ArrayBuffer,
  mimeType: string,
  fallbackSampleRate = 24000,
): Promise<{ pcm: Float32Array; sampleRate: number; channels: number }> {
  const lowerMime = (mimeType || '').toLowerCase();

  if (
    lowerMime.includes('pcm') ||
    lowerMime.includes('f32') ||
    lowerMime === 'application/octet-stream'
  ) {
    if (buffer.byteLength >= 12) {
      const view = new DataView(buffer);
      const isRiff =
        view.getUint8(0) === 0x52 &&
        view.getUint8(1) === 0x49 &&
        view.getUint8(2) === 0x46 &&
        view.getUint8(3) === 0x46;
      if (!isRiff && buffer.byteLength % 4 === 0 && lowerMime.includes('pcm')) {
        const pcm = new Float32Array(buffer.slice(0));
        return {
          pcm,
          sampleRate: fallbackSampleRate > 0 ? fallbackSampleRate : 24000,
          channels: 1,
        };
      }
    }
  }

  try {
    const decoded = await getAudioCore().buffers.decodeArrayBuffer(buffer, {
      register: false,
    });
    if (decoded.monoPcm.length <= 0) {
      throw new Error(
        'El audio devuelto por el servidor local no contiene muestras PCM válidas.',
      );
    }
    return {
      pcm: decoded.monoPcm,
      sampleRate: decoded.sampleRate || fallbackSampleRate || 24000,
      channels: decoded.numberOfChannels,
    };
  } catch (err) {
    throw new Error(
      `No se pudo decodificar el audio devuelto por el servidor local (${mimeType || 'audio/wav'}): ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }
}

function mapClientErrorToProviderError(
  err: unknown,
  fallbackTitle: string,
): TTSProviderError {
  if (err instanceof LocalBackendClientError) {
    const category: TTSProviderError['category'] =
      err.code === 'cancelled'
        ? 'cancelled'
        : err.code === 'mixed_content_blocked'
          ? 'compatibility'
          : err.code === 'http_error' && err.backendError?.code === 'OUT_OF_MEMORY'
            ? 'memory'
            : err.code === 'http_error' || err.code === 'invalid_response'
              ? 'synthesis'
              : 'network';
    return {
      category,
      title: err.title,
      message: err.message,
      suggestion: err.suggestion,
      rawDetail: err.rawDetail,
    };
  }
  const msg = err instanceof Error ? err.message : String(err);
  return {
    category: 'network',
    title: fallbackTitle,
    message: msg,
    suggestion:
      'Verifica que el servidor TTS local esté activo en la URL configurada en Preferencias.',
  };
}

function waitWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Abortado', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      cleanup();
      reject(new DOMException('Abortado', 'AbortError'));
    };
    const cleanup = () => {
      signal?.removeEventListener('abort', onAbort);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Configurable external local HTTP TTS provider implementing the common
 * `TTSProvider` contract over the versioned `/api/v1` protocol.
 *
 * STRICT HONESTY & NON-BLOCKING OFFLINE POLICY:
 * - Starts in `engineState: 'disconnected'` (`Motor desconectado`) with ZERO
 *   automatic network requests on startup.
 * - NEVER fakes backend responses or simulates audio when offline.
 * - Declares `canDownloadModels: false` and `canDeleteModels: false`; model
 *   switching (`canManageModels`) is advertised ONLY if the connected server
 *   explicitly declares `supportsModelSwitching: true` in `/api/v1/capabilities`.
 */
export class LocalBackendProvider implements TTSProvider {
  readonly id = 'local-backend';
  readonly name = 'LocalBackendProvider';
  readonly version = '1.1.0';
  readonly kind: TTSProviderKind = 'local_backend';
  readonly subtitle = 'Servidor TTS local (HTTP /api/v1)';
  readonly description =
    'Conector HTTP versionado (/api/v1) para servidores TTS ejecutados localmente (Python, ONNX, Piper, XTTS, F5-TTS, etc.). Nunca simula respuestas ni audio: se conecta bajo demanda a la dirección configurada.';

  private client: LocalBackendClient;
  private config: LocalBackendProviderConfig;

  private status: TTSProviderStatus = 'uninitialized';
  private engineState: EngineAvailabilityState = 'disconnected';
  private lastError: TTSProviderError | null = null;
  private initProgress: TTSInitProgress | null = null;
  private lastAvailabilityCheck: TTSAvailabilityCheckResult | null = null;

  private health: BackendHealthResponse | null = null;
  private serverCapabilities: BackendCapabilitiesResponse | null = null;
  private models: BackendModelDescriptor[] = [];
  private rawVoices: BackendVoiceDescriptor[] = [];
  private voices: TTSVoice[] = [];
  private selectedModelId: string | null = null;

  private isSynthesizing = false;
  private synthesizingProgress: TTSProviderStatusDetail['synthesizingProgress'] =
    null;
  private activeAbortController: AbortController | null = null;
  private activeRemoteJobId: string | null = null;
  private activeRemoteCancelUrl: string | undefined = undefined;
  private jobCounter = 0;

  private listeners = new Set<(detail: TTSProviderStatusDetail) => void>();

  constructor(initialConfig?: Partial<LocalBackendProviderConfig>) {
    this.config = {
      baseUrl: initialConfig?.baseUrl || DEFAULT_LOCAL_BACKEND_URL,
      timeoutMs: initialConfig?.timeoutMs ?? 15000,
      pollIntervalMs: initialConfig?.pollIntervalMs ?? 400,
      preferAsync: initialConfig?.preferAsync ?? false,
    };
    this.client = new LocalBackendClient({
      baseUrl: this.config.baseUrl,
      timeoutMs: this.config.timeoutMs,
    });
  }

  get sampleRate(): number {
    if (this.serverCapabilities?.defaultSampleRate) {
      return this.serverCapabilities.defaultSampleRate;
    }
    const activeModel = this.models.find((m) => m.id === this.selectedModelId);
    if (activeModel?.sampleRate) return activeModel.sampleRate;
    return 24000;
  }

  get supportedLanguages(): string[] {
    return this.getSupportedLanguages();
  }

  get capabilities(): TTSProviderCapabilities {
    const canSwitchModels = Boolean(
      this.serverCapabilities?.supportsModelSwitching && this.models.length > 0,
    );
    return {
      isTestEnvironment: false,
      isLocalHttpServer: true,
      generatesSpeechFromText: true,
      usesImportedAudio: false,
      outputsPcmBuffer: true,
      supportsWavExport: true,
      supportsDspProcessing: true,
      supportsCancellation:
        this.serverCapabilities?.supportsJobCancellation ?? true,
      requiresModelDownload: false,
      runsOffMainThread: true,
      supportsWebGPU: false,
      supportsStreaming: this.serverCapabilities?.supportsStreaming ?? false,
      canConnect: true,
      canDisconnect: true,
      canCheckAvailability: true,
      canRefreshCatalog: true,
      canDownloadModels: false,
      canDeleteModels: false,
      canManageModels: canSwitchModels,
      supportsConfig: true,
    };
  }

  get supportedParameters(): TTSParameterSpec[] {
    return mapBackendParametersToTTSParameters(
      this.models,
      this.serverCapabilities?.supportedParameters ?? [],
    );
  }

  getRuntimeVersion(): string | null {
    if (this.health) {
      return `${this.health.serverName} v${this.health.serverVersion} (API ${this.health.apiVersion})`;
    }
    return 'Contrato HTTP /api/v1';
  }

  getConfigSchema(): TTSProviderConfigField[] {
    return [
      {
        key: 'baseUrl',
        label: 'Dirección del servidor local',
        description:
          'URL base de tu servidor local compatible con docs/TTS_PROVIDER_API.md (se usa con CORS y sin cookies).',
        type: 'url',
        group: 'connection',
        defaultValue: DEFAULT_LOCAL_BACKEND_URL,
        placeholder: DEFAULT_LOCAL_BACKEND_URL,
        requiresReconnect: true,
      },
      {
        key: 'timeoutMs',
        label: 'Tiempo de espera',
        description: 'Tiempo máximo de espera para solicitudes HTTP al servidor.',
        type: 'number',
        group: 'connection',
        defaultValue: 15000,
        min: 1500,
        max: 180000,
        step: 500,
        unit: 'ms',
      },
      {
        key: 'pollIntervalMs',
        label: 'Intervalo de consulta async',
        description: 'Frecuencia de consulta para trabajos HTTP 202 (/api/v1/jobs/{id}).',
        type: 'number',
        group: 'connection',
        defaultValue: 400,
        min: 150,
        max: 10000,
        step: 50,
        unit: 'ms',
      },
      {
        key: 'preferAsync',
        label: 'Preferir trabajos asíncronos (HTTP 202)',
        description:
          'Envía async: true cuando el servidor declara soporte en /api/v1/capabilities.',
        type: 'boolean',
        group: 'execution',
        defaultValue: false,
      },
    ];
  }

  getConfig(): Record<string, unknown> {
    return {
      baseUrl: this.config.baseUrl,
      timeoutMs: this.config.timeoutMs,
      pollIntervalMs: this.config.pollIntervalMs,
      preferAsync: this.config.preferAsync,
    };
  }

  getTypedConfig(): LocalBackendProviderConfig {
    return { ...this.config };
  }

  updateConfig(patch: Record<string, unknown>): void {
    const nextPatch: Partial<LocalBackendProviderConfig> = {};
    if (typeof patch.baseUrl === 'string') {
      nextPatch.baseUrl = patch.baseUrl;
    }
    if (patch.timeoutMs !== undefined && Number.isFinite(Number(patch.timeoutMs))) {
      nextPatch.timeoutMs = Math.max(
        1500,
        Math.min(180000, Math.round(Number(patch.timeoutMs))),
      );
    }
    if (
      patch.pollIntervalMs !== undefined &&
      Number.isFinite(Number(patch.pollIntervalMs))
    ) {
      nextPatch.pollIntervalMs = Math.max(
        150,
        Math.min(10000, Math.round(Number(patch.pollIntervalMs))),
      );
    }
    if (typeof patch.preferAsync === 'boolean') {
      nextPatch.preferAsync = patch.preferAsync;
    }

    this.configure(nextPatch);
    saveStudioPreferences({
      localBackendUrl: this.config.baseUrl,
      localBackendTimeoutMs: this.config.timeoutMs,
      localBackendPollIntervalMs: this.config.pollIntervalMs,
      localBackendPreferAsync: this.config.preferAsync,
    });
  }

  getDiscoveredModels(): BackendModelDescriptor[] {
    return [...this.models];
  }

  getModels(): TTSModelDescriptor[] {
    const canSwitch = Boolean(this.serverCapabilities?.supportsModelSwitching);
    return this.models.map((m) => {
      const isSelected = this.selectedModelId === m.id;
      const isLoaded = Boolean(m.loaded || isSelected);
      const quant =
        typeof m.metadata?.quantization === 'string'
          ? m.metadata.quantization
          : undefined;
      return {
        id: m.id,
        name: m.name || m.id,
        version: m.version,
        engine: m.engine,
        installed: Boolean(m.installed),
        loaded: isLoaded,
        status: isLoaded
          ? 'loaded'
          : m.installed
            ? 'installed'
            : 'not_installed',
        sizeBytes: m.sizeBytes > 0 ? m.sizeBytes : undefined,
        languages: Array.isArray(m.languages) ? [...m.languages] : [],
        sampleRate: m.sampleRate > 0 ? m.sampleRate : undefined,
        quantization: quant,
        license: m.license,
        description: `Dispositivo remoto: ${m.device || 'cpu'}${
          isSelected ? ' · Seleccionado como predeterminado' : ''
        }`,
        canDownload: false,
        canDelete: false,
        canLoad: canSwitch && m.installed,
      };
    });
  }

  getHealthSnapshot(): BackendHealthResponse | null {
    return this.health ? { ...this.health } : null;
  }

  configure(next: Partial<LocalBackendProviderConfig>): void {
    const prevUrl = this.client.getBaseUrl();
    const merged: LocalBackendProviderConfig = {
      baseUrl: next.baseUrl ?? this.config.baseUrl,
      timeoutMs: next.timeoutMs ?? this.config.timeoutMs,
      pollIntervalMs: next.pollIntervalMs ?? this.config.pollIntervalMs,
      preferAsync: next.preferAsync ?? this.config.preferAsync,
    };
    this.config = merged;
    this.client.setTimeoutMs(merged.timeoutMs);
    const urlRes = this.client.setBaseUrl(merged.baseUrl);
    if (urlRes.valid) {
      this.config.baseUrl = urlRes.normalizedUrl;
    }

    if (urlRes.valid && urlRes.normalizedUrl !== prevUrl) {
      this.cancel();
      this.health = null;
      this.serverCapabilities = null;
      this.models = [];
      this.rawVoices = [];
      this.voices = [];
      this.selectedModelId = null;
      this.lastError = null;
      this.lastAvailabilityCheck = null;
      this.status = 'uninitialized';
      this.engineState = 'disconnected';
    }
    this.emit();
  }

  clearError(): void {
    if (!this.lastError) return;
    this.lastError = null;
    if (this.status === 'error') {
      this.status = 'uninitialized';
    }
    this.emit();
  }

  getStatus(): TTSProviderStatus {
    return this.status;
  }

  getEngineState(): EngineAvailabilityState {
    return this.engineState;
  }

  getLifecycleState(): TTSProviderLifecycleState {
    if (this.status === 'initializing') return 'connecting';
    if (this.status === 'ready' && this.engineState === 'available') {
      return 'available';
    }
    if (this.status === 'error' || this.lastError) return 'error';
    return 'disconnected';
  }

  getSupportedLanguages(): string[] {
    if (
      this.serverCapabilities &&
      this.serverCapabilities.supportedLanguages.length > 0
    ) {
      return [...this.serverCapabilities.supportedLanguages];
    }
    const fromVoices = Array.from(
      new Set(this.voices.map((v) => v.language).filter(Boolean)),
    );
    if (fromVoices.length > 0) return fromVoices;
    return ['es', 'en'];
  }

  getVoices(): TTSVoice[] {
    return [...this.voices];
  }

  getStatusDetail(): TTSProviderStatusDetail {
    const urlCheck = validateLocalBackendUrl(this.config.baseUrl);
    const diagnostics: string[] = [
      `Servidor configurado: ${this.config.baseUrl} (contrato /api/v1)`,
    ];

    if (this.engineState === 'available' && this.health) {
      diagnostics.push(
        `${this.health.serverName} v${this.health.serverVersion} · Dispositivo: ${this.health.device}${
          this.health.gpuAvailable ? ' (GPU disponible)' : ''
        } · Modelos: ${this.models.length} · Voces: ${this.voices.length}`,
      );
      if (this.serverCapabilities) {
        const flags: string[] = [];
        if (this.serverCapabilities.supportsAsyncJobs) flags.push('Jobs async');
        if (this.serverCapabilities.supportsJobCancellation) {
          flags.push('Cancelación remota');
        }
        if (this.serverCapabilities.supportsModelSwitching) {
          flags.push('Cambio de modelo');
        }
        if (flags.length > 0) {
          diagnostics.push(`Capacidades: ${flags.join(' · ')}`);
        }
      }
    } else {
      diagnostics.push(
        'Sin conexión activa. Inicia tu servidor TTS local compatible con docs/TTS_PROVIDER_API.md y pulsa «Conectar».',
      );
      if (urlCheck.securityNotice) {
        diagnostics.push(urlCheck.securityNotice);
      }
    }

    const spanishCount = this.voices.filter(
      (v) => v.languageGroup === 'es',
    ).length;

    return {
      providerId: this.id,
      status: this.status,
      engineState: this.engineState,
      lifecycleState: this.getLifecycleState(),
      engineVersion: this.getRuntimeVersion(),
      backend:
        this.engineState === 'available' && this.health
          ? `${this.health.serverName} (${this.health.device}) · ${this.config.baseUrl}`
          : null,
      error: this.lastError,
      downloadProgress: this.initProgress,
      loadedModelId: this.selectedModelId,
      runsOffMainThread: true,
      isSynthesizing: this.isSynthesizing,
      synthesizingProgress: this.synthesizingProgress,
      fallbackNotice: null,
      diagnostics,
      lastAvailabilityCheck: this.lastAvailabilityCheck,
      hasSpanishVoices: spanishCount > 0,
      voicesVerified: this.engineState === 'available' && this.voices.length > 0,
    };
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

  /**
   * Non-destructive live connection test executing `GET /api/v1/health` + discovery.
   */
  async testConnection(
    override?: Partial<LocalBackendProviderConfig>,
    signal?: AbortSignal,
  ): Promise<LocalBackendConnectionTestResult> {
    const targetUrl = override?.baseUrl ?? this.config.baseUrl;
    const timeoutMs = override?.timeoutMs ?? this.config.timeoutMs;
    const probeClient = new LocalBackendClient({
      baseUrl: targetUrl,
      timeoutMs,
    });

    const t0 = performance.now();
    try {
      const health = await probeClient.checkHealth(signal);
      const latencyMs = Math.max(1, Math.round(performance.now() - t0));

      const [capabilities, modelsRes, voicesRes] = await Promise.all([
        probeClient.getCapabilities(signal),
        probeClient.listModels(signal),
        probeClient.listVoices(undefined, signal),
      ]);

      return {
        ok: true,
        testedUrl: probeClient.getBaseUrl(),
        latencyMs,
        health,
        capabilities,
        modelsCount: modelsRes.models.length,
        voicesCount: voicesRes.voices.length,
      };
    } catch (err) {
      const latencyMs = Math.max(1, Math.round(performance.now() - t0));
      if (err instanceof LocalBackendClientError) {
        return {
          ok: false,
          testedUrl: probeClient.getBaseUrl(),
          latencyMs,
          error: {
            code: err.code,
            title: err.title,
            message: err.message,
            suggestion: err.suggestion,
            httpStatus: err.httpStatus,
          },
        };
      }
      return {
        ok: false,
        testedUrl: probeClient.getBaseUrl(),
        latencyMs,
        error: {
          code: 'cors_or_network',
          title: 'Error al probar conexión',
          message: err instanceof Error ? err.message : String(err),
          suggestion:
            'Verifica la URL del servidor y los encabezados CORS en docs/TTS_PROVIDER_API.md.',
        },
      };
    }
  }

  /**
   * Standardized non-destructive health probe (`GET /api/v1/health`).
   * Never blocks startup and never fakes online responses.
   */
  async checkAvailability(): Promise<TTSAvailabilityCheckResult> {
    const t0 = performance.now();
    const probeClient = new LocalBackendClient({
      baseUrl: this.config.baseUrl,
      timeoutMs: Math.min(this.config.timeoutMs, 8000),
    });

    try {
      const health = await probeClient.checkHealth();
      const latencyMs = Math.max(1, Math.round(performance.now() - t0));
      const engineVersion = `${health.serverName} v${health.serverVersion} (API ${health.apiVersion})`;
      const result: TTSAvailabilityCheckResult = {
        providerId: this.id,
        checkedAt: Date.now(),
        available: true,
        lifecycleState: this.engineState === 'available' ? 'available' : 'disconnected',
        engineState: this.engineState,
        latencyMs,
        engineVersion,
        summary: `Servidor accesible en ${probeClient.getBaseUrl()} (${latencyMs} ms) · ${engineVersion}`,
        details: [
          `Estado remoto: ${health.status} · Dispositivo: ${health.device}${health.gpuAvailable ? ' (GPU disponible)' : ''}`,
          `Modelos cargados en servidor: ${health.loadedModelsCount}`,
          this.engineState === 'available'
            ? 'Conexión activa en el estudio.'
            : 'Servidor listo: pulsa «Conectar» para descubrir modelos y voces.',
        ],
      };
      this.lastAvailabilityCheck = result;
      this.emit();
      return result;
    } catch (err) {
      const latencyMs = Math.max(1, Math.round(performance.now() - t0));
      const mapped = mapClientErrorToProviderError(
        err,
        'Servidor TTS local no accesible',
      );
      const result: TTSAvailabilityCheckResult = {
        providerId: this.id,
        checkedAt: Date.now(),
        available: false,
        lifecycleState: 'error',
        engineState: 'disconnected',
        latencyMs,
        summary: `${mapped.title} (${latencyMs} ms)`,
        details: [mapped.message, mapped.suggestion],
        error: mapped,
      };
      this.lastAvailabilityCheck = result;
      this.emit();
      return result;
    }
  }

  /**
   * Refreshes capabilities, models, and voices from `/api/v1` and emits to the registry
   * so `VoiceLibraryStore` updates automatically.
   */
  async refreshCatalog(): Promise<TTSCatalogRefreshResult> {
    try {
      await this.initialize();
      const models = this.getModels();
      const voices = this.getVoices();
      const langs = this.getSupportedLanguages();
      return {
        providerId: this.id,
        refreshedAt: Date.now(),
        modelsCount: models.length,
        voicesCount: voices.length,
        languagesCount: langs.length,
        summary: `Catálogo remoto actualizado: ${models.length} modelo(s), ${voices.length} voz/voces, ${langs.length} idioma(s).`,
      };
    } catch (err) {
      const mapped =
        this.lastError ??
        mapClientErrorToProviderError(
          err,
          'No se pudo actualizar el catálogo remoto',
        );
      return {
        providerId: this.id,
        refreshedAt: Date.now(),
        modelsCount: this.models.length,
        voicesCount: this.voices.length,
        languagesCount: this.getSupportedLanguages().length,
        summary: mapped.message,
        error: mapped,
      };
    }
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

  async loadModel(modelId: string): Promise<void> {
    if (!this.serverCapabilities?.supportsModelSwitching) {
      throw new Error(
        'El servidor TTS local conectado no declara soporte para cambio de modelo en /api/v1/capabilities.',
      );
    }
    const found = this.models.find((m) => m.id === modelId);
    if (!found) {
      throw new Error(`El modelo «${modelId}» no figura en /api/v1/models.`);
    }
    this.selectedModelId = found.id;
    this.emit();
  }

  async initialize(
    options?: TTSInitOptions,
    onProgress?: (progress: TTSInitProgress) => void,
  ): Promise<void> {
    if (options?.params && typeof options.params.modelId === 'string') {
      this.selectedModelId = options.params.modelId;
    }

    this.cancel();
    const controller = new AbortController();
    this.activeAbortController = controller;

    this.status = 'initializing';
    this.lastError = null;
    const reportProgress = (percent: number, activeFile: string, statusText: string) => {
      const p: TTSInitProgress = {
        percent,
        loadedBytes: 0,
        totalBytes: 0,
        activeFile,
        statusText,
      };
      this.initProgress = p;
      onProgress?.(p);
      this.emit();
    };

    reportProgress(
      15,
      '/api/v1/health',
      `Comprobando salud del servidor en ${this.config.baseUrl}...`,
    );

    try {
      const health = await this.client.checkHealth(controller.signal);

      reportProgress(
        45,
        '/api/v1/capabilities · /models · /voices',
        `Descubriendo capacidades, modelos y voces de ${health.serverName}...`,
      );

      const [capabilities, modelsRes, voicesRes] = await Promise.all([
        this.client.getCapabilities(controller.signal),
        this.client.listModels(controller.signal),
        this.client.listVoices(undefined, controller.signal),
      ]);

      this.health = health;
      this.serverCapabilities = capabilities;
      this.models = modelsRes.models;
      this.rawVoices = voicesRes.voices;
      this.voices = voicesRes.voices.map((v) =>
        mapBackendVoiceToTTSVoice(v, this.id, this.models),
      );

      if (
        !this.selectedModelId ||
        !this.models.some((m) => m.id === this.selectedModelId)
      ) {
        this.selectedModelId =
          modelsRes.defaultModelId ??
          this.models.find((m) => m.loaded)?.id ??
          this.models[0]?.id ??
          null;
      }

      this.status = 'ready';
      this.engineState = 'available';
      this.lastError = null;
      this.initProgress = null;
      this.emit();
    } catch (err) {
      this.health = null;
      this.serverCapabilities = null;
      this.models = [];
      this.rawVoices = [];
      this.voices = [];
      this.initProgress = null;
      this.engineState = 'disconnected';
      this.status = 'error';
      this.lastError = mapClientErrorToProviderError(
        err,
        'No se pudo conectar con el servidor TTS local',
      );
      this.emit();
      throw new Error(this.lastError.message);
    } finally {
      if (this.activeAbortController === controller) {
        this.activeAbortController = null;
      }
    }
  }

  async refresh(): Promise<void> {
    await this.initialize();
  }

  async synthesize(request: TTSSynthesisRequest): Promise<TTSSynthesisResult> {
    if (this.engineState !== 'available' || this.status !== 'ready') {
      throw new Error(
        `Motor desconectado: LocalBackendProvider no está conectado a ${this.config.baseUrl}. Conéctalo desde Preferencias → Motores TTS y Modelos.`,
      );
    }

    const cleanText = request.text.trim();
    if (!cleanText) {
      throw new Error('Escribe texto en el segmento antes de sintetizar.');
    }

    if (
      this.serverCapabilities?.maxTextLength &&
      cleanText.length > this.serverCapabilities.maxTextLength
    ) {
      throw new Error(
        `El texto supera el límite del servidor local (${cleanText.length} / ${this.serverCapabilities.maxTextLength} caracteres).`,
      );
    }

    const selectedVoice =
      this.rawVoices.find((v) => v.id === request.voiceId) ??
      this.rawVoices[0];
    if (!selectedVoice) {
      throw new Error(
        'El servidor TTS local no expone ninguna voz disponible en GET /api/v1/voices.',
      );
    }

    if (this.isSynthesizing) {
      this.cancel();
    }

    const controller = new AbortController();
    this.activeAbortController = controller;
    const clientJobId = request.jobId || `vf_local_${Date.now()}_${++this.jobCounter}`;
    const targetModelId =
      (typeof request.params?.modelId === 'string' && request.params.modelId) ||
      selectedVoice.modelId ||
      this.selectedModelId ||
      undefined;

    const wantsAsync = Boolean(
      this.config.preferAsync && this.serverCapabilities?.supportsAsyncJobs,
    );

    const payload: BackendSynthesizeRequest = {
      text: cleanText,
      voiceId: selectedVoice.id,
      modelId: targetModelId,
      language: selectedVoice.locale || selectedVoice.language || undefined,
      outputFormat: 'wav',
      sampleRate: selectedVoice.sampleRate || this.sampleRate,
      parameters: {
        ...(typeof request.speed === 'number' ? { speed: request.speed } : {}),
        ...(typeof request.pitchSemitones === 'number'
          ? { pitch: request.pitchSemitones }
          : {}),
        ...(request.params ?? {}),
      },
      async: wantsAsync,
      clientJobId,
    };

    const startedAt = performance.now();
    this.isSynthesizing = true;
    this.activeRemoteJobId = null;
    this.activeRemoteCancelUrl = undefined;
    this.synthesizingProgress = {
      segmentId: request.segmentId,
      jobId: clientJobId,
      chunkIndex: 1,
      totalChunks: 1,
      percent: 5,
      stage: 'requesting',
      message: 'Enviando solicitud al servidor local...',
    };
    this.emit();

    try {
      const response = await this.client.synthesize(payload, controller.signal);

      let audioBytes: ArrayBuffer;
      let mimeType = 'audio/wav';
      let finalJobId = response.jobId || clientJobId;
      let fallbackSampleRate = payload.sampleRate || this.sampleRate;
      let resolvedModelId = targetModelId;

      if (response.mode === 'sync_binary') {
        audioBytes = response.audioBuffer;
        mimeType = response.mimeType;
        fallbackSampleRate = response.sampleRate ?? fallbackSampleRate;
        resolvedModelId = response.modelId ?? resolvedModelId;
      } else if (response.mode === 'sync') {
        mimeType = response.mimeType || 'audio/wav';
        fallbackSampleRate = response.sampleRate || fallbackSampleRate;
        if (response.audioBase64) {
          audioBytes = base64ToArrayBuffer(response.audioBase64);
        } else if (response.audioUrl) {
          const downloaded = await this.client.fetchAudioBytes(
            response.audioUrl,
            controller.signal,
          );
          audioBytes = downloaded.buffer;
          mimeType = downloaded.mimeType || mimeType;
        } else {
          throw new Error(
            'El servidor devolvió una respuesta síncrona sin audioBase64 ni audioUrl.',
          );
        }
      } else {
        finalJobId = response.jobId;
        this.activeRemoteJobId = response.jobId;
        this.activeRemoteCancelUrl = response.cancelUrl;

        this.synthesizingProgress = {
          segmentId: request.segmentId,
          jobId: response.jobId,
          chunkIndex: response.progress.chunkIndex ?? 1,
          totalChunks: response.progress.totalChunks ?? 1,
          percent: response.progress.percent,
          stage: response.progress.stage,
          message: response.progress.message || 'Trabajo en cola en el servidor...',
        };
        this.emit();

        let completedResult: BackendJobAudioResult | null = null;
        while (!completedResult) {
          await waitWithAbort(this.config.pollIntervalMs, controller.signal);
          const job = await this.client.getJob(
            response.jobId,
            controller.signal,
            response.pollUrl,
          );

          this.synthesizingProgress = {
            segmentId: request.segmentId,
            jobId: job.jobId,
            chunkIndex: job.progress.chunkIndex ?? 1,
            totalChunks: job.progress.totalChunks ?? 1,
            percent: job.progress.percent,
            stage: job.progress.stage,
            message: job.progress.message,
          };
          this.emit();

          if (job.status === 'completed') {
            if (!job.result) {
              throw new Error(
                `El trabajo ${job.jobId} finalizó pero no incluyó el objeto "result" con el audio.`,
              );
            }
            completedResult = job.result;
            break;
          }

          if (job.status === 'failed') {
            const errMsg =
              job.error?.message ||
              `El servidor local notificó un fallo en el trabajo ${job.jobId}.`;
            throw new Error(errMsg);
          }

          if (job.status === 'cancelled') {
            throw new Error('Síntesis cancelada en el servidor local.');
          }
        }

        if (!completedResult) {
          throw new Error(
            'El trabajo asíncrono terminó sin devolver datos de audio.',
          );
        }

        mimeType = completedResult.mimeType || 'audio/wav';
        fallbackSampleRate = completedResult.sampleRate || fallbackSampleRate;
        resolvedModelId = completedResult.modelId ?? resolvedModelId;

        if (completedResult.audioBase64) {
          audioBytes = base64ToArrayBuffer(completedResult.audioBase64);
        } else if (completedResult.audioUrl) {
          const downloaded = await this.client.fetchAudioBytes(
            completedResult.audioUrl,
            controller.signal,
          );
          audioBytes = downloaded.buffer;
          mimeType = downloaded.mimeType || mimeType;
        } else {
          throw new Error(
            'El resultado del trabajo completado no contiene audioBase64 ni audioUrl.',
          );
        }
      }

      const decoded = await decodeAudioBytesToMonoPcm(
        audioBytes,
        mimeType,
        fallbackSampleRate,
      );
      const elapsedMs = Math.max(1, Math.round(performance.now() - startedAt));
      const durationSec = decoded.pcm.length / Math.max(1, decoded.sampleRate);

      return {
        mode: 'pcm',
        pcm: decoded.pcm,
        sampleRate: decoded.sampleRate,
        durationSec,
        voiceId: selectedVoice.id,
        voiceName: selectedVoice.name || selectedVoice.id,
        providerId: this.id,
        jobId: finalJobId,
        audioState: 'generated',
        origin: 'tts',
        isNeuralTts: true,
        resolvedFromVoiceId:
          request.voiceId && request.voiceId !== selectedVoice.id
            ? request.voiceId
            : undefined,
        metadata: {
          modelId: resolvedModelId,
          backendLabel: this.health
            ? `${this.health.serverName} (${this.health.device})`
            : `Local HTTP (${this.config.baseUrl})`,
          elapsedMs,
          chunkCount: this.synthesizingProgress?.totalChunks ?? 1,
          originalChannels: decoded.channels,
        },
      };
    } catch (err) {
      if (
        err instanceof LocalBackendClientError &&
        (err.code === 'connection_refused' ||
          err.code === 'cors_or_network' ||
          err.code === 'private_network_access_blocked' ||
          err.code === 'mixed_content_blocked')
      ) {
        this.engineState = 'disconnected';
        this.status = 'error';
        this.lastError = mapClientErrorToProviderError(
          err,
          'Se perdió la conexión con el servidor TTS local',
        );
      }
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new Error('Síntesis cancelada.');
      }
      throw err;
    } finally {
      if (this.activeAbortController === controller) {
        this.activeAbortController = null;
      }
      this.activeRemoteJobId = null;
      this.activeRemoteCancelUrl = undefined;
      this.isSynthesizing = false;
      this.synthesizingProgress = null;
      this.emit();
    }
  }

  cancel(jobId?: string): void {
    const remoteJobToCancel = jobId || this.activeRemoteJobId;
    const cancelUrl = this.activeRemoteCancelUrl;

    if (this.activeAbortController) {
      try {
        this.activeAbortController.abort();
      } catch {
        // Ignore abort errors
      }
      this.activeAbortController = null;
    }

    this.activeRemoteJobId = null;
    this.activeRemoteCancelUrl = undefined;
    this.isSynthesizing = false;
    this.synthesizingProgress = null;
    this.initProgress = null;

    if (remoteJobToCancel) {
      void this.client
        .cancelJob(remoteJobToCancel, undefined, cancelUrl)
        .catch(() => {
          // Best-effort remote cancellation; never throw on cancel()
        });
    }

    this.emit();
  }

  async dispose(): Promise<void> {
    this.cancel();
    this.health = null;
    this.serverCapabilities = null;
    this.models = [];
    this.rawVoices = [];
    this.voices = [];
    this.selectedModelId = null;
    this.lastError = null;
    this.status = 'uninitialized';
    this.engineState = 'disconnected';
    this.emit();
  }
}
