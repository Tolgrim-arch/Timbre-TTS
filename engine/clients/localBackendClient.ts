import {
  BackendApiError,
  BackendApiErrorEnvelope,
  BackendBinaryAudioHeaders,
  BackendCancelJobResponse,
  BackendCapabilitiesResponse,
  BackendHealthResponse,
  BackendJobProgress,
  BackendJobStatusResponse,
  BackendModelsResponse,
  BackendSynthesizeAsyncResponse,
  BackendSynthesizeRequest,
  BackendSynthesizeResponse,
  BackendSynthesizeSyncBinaryResponse,
  BackendSynthesizeSyncJsonResponse,
  BackendVoicesResponse,
  DEFAULT_LOCAL_BACKEND_URL,
  LOCAL_BACKEND_ENDPOINTS,
  LocalBackendClientErrorCode,
  LocalBackendUrlValidationResult,
  VOICEFORGE_RESPONSE_HEADERS,
} from '../contracts/localBackendContract';

const DEFAULT_TIMEOUT_MS = 15000;

function isLoopbackHost(hostname: string): boolean {
  const clean = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (clean === 'localhost' || clean === '::1' || clean === '0:0:0:0:0:0:0:1') {
    return true;
  }
  if (clean === '127.0.0.1' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(clean)) {
    return true;
  }
  return false;
}

function isPrivateLanHost(hostname: string): boolean {
  const clean = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (isLoopbackHost(clean)) return false;
  if (clean.endsWith('.local') || clean.endsWith('.lan')) return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(clean)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(clean)) return true;
  const match172 = clean.match(/^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (match172) {
    const second = Number(match172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

function getCurrentPageProtocol(): string {
  if (typeof window === 'undefined' || !window.location) return 'http:';
  return window.location.protocol || 'http:';
}

/**
 * Validates and normalizes the user-configured local TTS backend URL.
 * Proactively detects Mixed Content (`https://` -> non-loopback `http://`) and
 * Private Network Access (PNA) preflight requirements (`https://` -> `http://127.0.0.1`).
 */
export function validateLocalBackendUrl(
  rawUrl: string,
): LocalBackendUrlValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return {
      valid: false,
      normalizedUrl: '',
      protocol: null,
      hostname: '',
      port: '',
      isLoopback: false,
      isPrivateLan: false,
      isMixedContentBlocked: false,
      isPnaRisk: false,
      errorMessage:
        'Introduce una dirección válida del servidor local (por ejemplo, http://127.0.0.1:7860).',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      normalizedUrl: '',
      protocol: null,
      hostname: '',
      port: '',
      isLoopback: false,
      isPrivateLan: false,
      isMixedContentBlocked: false,
      isPnaRisk: false,
      errorMessage:
        'URL inválida. Debe incluir el protocolo http:// o https:// (ejemplo: http://127.0.0.1:7860).',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      valid: false,
      normalizedUrl: '',
      protocol: null,
      hostname: parsed.hostname,
      port: parsed.port,
      isLoopback: false,
      isPrivateLan: false,
      isMixedContentBlocked: false,
      isPnaRisk: false,
      errorMessage:
        'Protocolo no soportado. Solo se permiten direcciones http:// o https://.',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      normalizedUrl: '',
      protocol: parsed.protocol,
      hostname: parsed.hostname,
      port: parsed.port,
      isLoopback: isLoopbackHost(parsed.hostname),
      isPrivateLan: isPrivateLanHost(parsed.hostname),
      isMixedContentBlocked: false,
      isPnaRisk: false,
      errorMessage:
        'No incluyas credenciales embebidas (usuario:contraseña@) en la URL del servidor.',
    };
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  const normalizedUrl = `${parsed.origin}${cleanPath}`;
  const isLoopback = isLoopbackHost(parsed.hostname);
  const isPrivateLan = isPrivateLanHost(parsed.hostname);
  const pageProtocol = getCurrentPageProtocol();

  const isMixedContentBlocked =
    pageProtocol === 'https:' && parsed.protocol === 'http:' && !isLoopback;
  const isPnaRisk =
    pageProtocol === 'https:' &&
    parsed.protocol === 'http:' &&
    (isLoopback || isPrivateLan);

  let securityNotice: string | undefined;
  if (isMixedContentBlocked) {
    securityNotice =
      'Contenido mixto (Mixed Content): esta aplicación se ejecuta en HTTPS y los navegadores bloquean peticiones HTTP hacia direcciones de red local (LAN) distintas de 127.0.0.1/localhost. Usa http://127.0.0.1:7860 o habilita HTTPS en el servidor LAN.';
  } else if (isPnaRisk) {
    securityNotice =
      'Página HTTPS → loopback HTTP: tu servidor local debe incluir las cabeceras CORS (Access-Control-Allow-Origin, Access-Control-Allow-Methods, Access-Control-Allow-Headers) y responder a preflight con Access-Control-Allow-Private-Network: true (Private Network Access).';
  }

  return {
    valid: true,
    normalizedUrl,
    protocol: parsed.protocol,
    hostname: parsed.hostname,
    port: parsed.port || (parsed.protocol === 'https:' ? '443' : '80'),
    isLoopback,
    isPrivateLan,
    isMixedContentBlocked,
    isPnaRisk,
    securityNotice,
  };
}

export class LocalBackendClientError extends Error {
  readonly code: LocalBackendClientErrorCode;
  readonly title: string;
  readonly suggestion: string;
  readonly httpStatus?: number;
  readonly backendError?: BackendApiError;
  readonly endpoint?: string;
  readonly rawDetail?: string;

  constructor(params: {
    code: LocalBackendClientErrorCode;
    title: string;
    message: string;
    suggestion: string;
    httpStatus?: number;
    backendError?: BackendApiError;
    endpoint?: string;
    rawDetail?: string;
  }) {
    super(params.message);
    this.name = 'LocalBackendClientError';
    this.code = params.code;
    this.title = params.title;
    this.suggestion = params.suggestion;
    this.httpStatus = params.httpStatus;
    this.backendError = params.backendError;
    this.endpoint = params.endpoint;
    this.rawDetail = params.rawDetail;
  }
}

function parseOptionalNumber(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function normalizeProgress(raw: unknown): BackendJobProgress {
  if (!isObjectRecord(raw)) {
    return { percent: 0, stage: 'processing' };
  }
  const pct = Number(raw.percent);
  return {
    percent: Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 0,
    stage: typeof raw.stage === 'string' ? raw.stage : 'processing',
    message: typeof raw.message === 'string' ? raw.message : undefined,
    chunkIndex:
      typeof raw.chunkIndex === 'number' && Number.isFinite(raw.chunkIndex)
        ? raw.chunkIndex
        : undefined,
    totalChunks:
      typeof raw.totalChunks === 'number' && Number.isFinite(raw.totalChunks)
        ? raw.totalChunks
        : undefined,
    etaSec:
      typeof raw.etaSec === 'number' && Number.isFinite(raw.etaSec)
        ? raw.etaSec
        : undefined,
  };
}

export function extractApiErrorEnvelope(
  payload: unknown,
): BackendApiError | undefined {
  if (!isObjectRecord(payload)) return undefined;
  const env = payload as Partial<BackendApiErrorEnvelope>;
  if (isObjectRecord(env.error) && typeof env.error.message === 'string') {
    return {
      code:
        typeof env.error.code === 'string' ? env.error.code : 'INTERNAL_ERROR',
      message: env.error.message,
      details: isObjectRecord(env.error.details)
        ? env.error.details
        : undefined,
      retryable:
        typeof env.error.retryable === 'boolean'
          ? env.error.retryable
          : undefined,
      requestId:
        typeof env.error.requestId === 'string'
          ? env.error.requestId
          : undefined,
    };
  }
  if (typeof payload.detail === 'string') {
    return {
      code: 'HTTP_ERROR',
      message: payload.detail,
    };
  }
  if (typeof payload.message === 'string') {
    return {
      code: typeof payload.code === 'string' ? payload.code : 'HTTP_ERROR',
      message: payload.message,
    };
  }
  return undefined;
}

export interface LocalBackendClientOptions {
  baseUrl?: string;
  timeoutMs?: number;
}

/**
 * Modular HTTP client for the VoiceForge Studio Local Backend `/api/v1` contract.
 *
 * Uses native `fetch` with:
 * - `mode: 'cors'`
 * - `credentials: 'omit'`
 * - `cache: 'no-store'`
 * - `AbortController` timeouts + caller cancellation signals
 * - Simple-CORS-friendly `GET` requests (no unnecessary custom headers)
 * - Proactive Mixed Content & Private Network Access (PNA) diagnostics in Spanish.
 */
export class LocalBackendClient {
  private baseUrl: string;
  private timeoutMs: number;

  constructor(options: LocalBackendClientOptions = {}) {
    const validated = validateLocalBackendUrl(
      options.baseUrl ?? DEFAULT_LOCAL_BACKEND_URL,
    );
    this.baseUrl = validated.valid
      ? validated.normalizedUrl
      : DEFAULT_LOCAL_BACKEND_URL;
    this.timeoutMs =
      typeof options.timeoutMs === 'number' && options.timeoutMs >= 1000
        ? options.timeoutMs
        : DEFAULT_TIMEOUT_MS;
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  setBaseUrl(url: string): LocalBackendUrlValidationResult {
    const result = validateLocalBackendUrl(url);
    if (result.valid) {
      this.baseUrl = result.normalizedUrl;
    }
    return result;
  }

  getTimeoutMs(): number {
    return this.timeoutMs;
  }

  setTimeoutMs(ms: number): void {
    if (Number.isFinite(ms) && ms >= 1000) {
      this.timeoutMs = Math.round(ms);
    }
  }

  validateCurrentUrl(): LocalBackendUrlValidationResult {
    return validateLocalBackendUrl(this.baseUrl);
  }

  resolveEndpointUrl(pathOrUrl: string): string {
    const trimmed = pathOrUrl.trim();
    if (/^https?:\/\//i.test(trimmed)) {
      return trimmed;
    }
    const cleanPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    return `${this.baseUrl}${cleanPath}`;
  }

  private async requestRaw(
    endpointPath: string,
    init: {
      method: 'GET' | 'POST';
      body?: string;
      headers?: Record<string, string>;
      signal?: AbortSignal;
      timeoutMs?: number;
    },
  ): Promise<Response> {
    const urlCheck = validateLocalBackendUrl(this.baseUrl);
    if (!urlCheck.valid) {
      throw new LocalBackendClientError({
        code: 'invalid_response',
        title: 'Dirección del servidor inválida',
        message:
          urlCheck.errorMessage ||
          'La URL configurada para el servidor local no es válida.',
        suggestion:
          'Abre Preferencias y verifica que la dirección tenga el formato http://127.0.0.1:7860.',
        endpoint: endpointPath,
      });
    }

    if (urlCheck.isMixedContentBlocked) {
      throw new LocalBackendClientError({
        code: 'mixed_content_blocked',
        title: 'Bloqueado por Contenido Mixto (HTTPS → HTTP LAN)',
        message: `El navegador bloquea peticiones HTTP desde una página HTTPS hacia la dirección de red local ${urlCheck.normalizedUrl}.`,
        suggestion:
          'Ejecuta el servidor TTS en loopback (http://127.0.0.1:7860 o http://localhost:7860) o habilita TLS/HTTPS en el servidor de tu red local.',
        endpoint: endpointPath,
      });
    }

    const fullUrl = this.resolveEndpointUrl(endpointPath);
    const effectiveTimeout = init.timeoutMs ?? this.timeoutMs;
    const controller = new AbortController();
    let timedOut = false;

    const timeoutHandle = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, effectiveTimeout);

    const onCallerAbort = () => {
      controller.abort();
    };

    if (init.signal) {
      if (init.signal.aborted) {
        window.clearTimeout(timeoutHandle);
        throw new LocalBackendClientError({
          code: 'cancelled',
          title: 'Operación cancelada',
          message: 'La petición al servidor local fue cancelada por el usuario.',
          suggestion: 'Puedes iniciar una nueva petición cuando desees.',
          endpoint: endpointPath,
        });
      }
      init.signal.addEventListener('abort', onCallerAbort, { once: true });
    }

    try {
      const fetchInit: RequestInit = {
        method: init.method,
        mode: 'cors',
        credentials: 'omit',
        cache: 'no-store',
        signal: controller.signal,
      };
      if (init.headers && Object.keys(init.headers).length > 0) {
        fetchInit.headers = init.headers;
      }
      if (init.body !== undefined) {
        fetchInit.body = init.body;
      }

      const response = await fetch(fullUrl, fetchInit);
      return response;
    } catch (err) {
      if (timedOut) {
        throw new LocalBackendClientError({
          code: 'timeout',
          title: 'Tiempo de espera agotado',
          message: `El servidor local en ${this.baseUrl} no respondió en ${(effectiveTimeout / 1000).toFixed(1)} s (${endpointPath}).`,
          suggestion:
            'Comprueba que el servidor TTS no esté sobrecargado o aumenta el tiempo de espera en Preferencias.',
          endpoint: endpointPath,
          rawDetail: err instanceof Error ? err.message : String(err),
        });
      }

      if (init.signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
        throw new LocalBackendClientError({
          code: 'cancelled',
          title: 'Operación cancelada',
          message: 'La petición al servidor local fue cancelada.',
          suggestion: 'Puedes volver a intentarlo cuando quieras.',
          endpoint: endpointPath,
          rawDetail: err instanceof Error ? err.message : String(err),
        });
      }

      const rawMsg = err instanceof Error ? err.message : String(err);

      if (urlCheck.isPnaRisk) {
        throw new LocalBackendClientError({
          code: 'private_network_access_blocked',
          title: 'Sin respuesta o bloqueado por CORS / Private Network Access',
          message: `No se pudo conectar con ${this.baseUrl} desde un origen HTTPS. El servidor puede estar apagado o el navegador bloqueó el preflight CORS / Private Network Access (PNA).`,
          suggestion:
            'Asegúrate de que el servidor local esté ejecutándose y devuelva las cabeceras Access-Control-Allow-Origin, Access-Control-Allow-Methods, Access-Control-Allow-Headers y Access-Control-Allow-Private-Network: true (más Access-Control-Expose-Headers para WAV binario).',
          endpoint: endpointPath,
          rawDetail: rawMsg,
        });
      }

      if (urlCheck.isLoopback) {
        throw new LocalBackendClientError({
          code: 'connection_refused',
          title: 'Servidor local inaccesible o sin cabeceras CORS',
          message: `No se pudo establecer conexión con ${this.baseUrl}. Es probable que no haya ningún servidor TTS ejecutándose en ese puerto o que falte la cabecera Access-Control-Allow-Origin.`,
          suggestion:
            'Inicia tu servidor TTS local en el puerto configurado (por defecto http://127.0.0.1:7860) y habilita CORS para este origen (consulta docs/TTS_PROVIDER_API.md).',
          endpoint: endpointPath,
          rawDetail: rawMsg,
        });
      }

      throw new LocalBackendClientError({
        code: 'cors_or_network',
        title: 'Error de red o bloqueo CORS',
        message: `Falló la conexión HTTP hacia ${this.baseUrl} (${endpointPath}).`,
        suggestion:
          'Verifica que el servidor esté accesible en tu red y configurado con Access-Control-Allow-Origin, Access-Control-Allow-Methods y Access-Control-Allow-Headers.',
        endpoint: endpointPath,
        rawDetail: rawMsg,
      });
    } finally {
      window.clearTimeout(timeoutHandle);
      if (init.signal) {
        init.signal.removeEventListener('abort', onCallerAbort);
      }
    }
  }

  private async throwForHttpError(
    response: Response,
    endpointPath: string,
  ): Promise<never> {
    let parsedJson: unknown = null;
    let rawText = '';
    try {
      rawText = await response.text();
      if (rawText.trim()) {
        parsedJson = JSON.parse(rawText);
      }
    } catch {
      // Response body was not JSON
    }

    const apiError = extractApiErrorEnvelope(parsedJson);
    const statusText = response.statusText || `HTTP ${response.status}`;

    throw new LocalBackendClientError({
      code: 'http_error',
      title: `Error del servidor local (HTTP ${response.status})`,
      message:
        apiError?.message ||
        `El servidor respondió con estado ${response.status} (${statusText}) en ${endpointPath}.`,
      suggestion:
        response.status === 404
          ? 'Verifica que el servidor implemente el contrato versionado /api/v1 documentado en docs/TTS_PROVIDER_API.md.'
          : response.status >= 500
            ? 'Revisa los registros (logs) del servidor TTS local para diagnosticar el error interno.'
            : 'Comprueba los parámetros enviados, la voz seleccionada y el formato solicitado.',
      httpStatus: response.status,
      backendError: apiError,
      endpoint: endpointPath,
      rawDetail: rawText ? rawText.slice(0, 300) : statusText,
    });
  }

  private async parseJsonOrThrow<T>(
    response: Response,
    endpointPath: string,
  ): Promise<T> {
    let text = '';
    try {
      text = await response.text();
      return JSON.parse(text) as T;
    } catch (err) {
      throw new LocalBackendClientError({
        code: 'invalid_response',
        title: 'Respuesta JSON inválida del servidor',
        message: `El servidor en ${this.baseUrl} no devolvió un JSON válido en ${endpointPath}.`,
        suggestion:
          'Comprueba que el endpoint responda con Content-Type: application/json conforme a docs/TTS_PROVIDER_API.md.',
        httpStatus: response.status,
        endpoint: endpointPath,
        rawDetail:
          text.slice(0, 200) ||
          (err instanceof Error ? err.message : String(err)),
      });
    }
  }

  // ==========================================================================
  // PUBLIC TYPED ENDPOINT METHODS (7 /api/v1 endpoints + audio fetch)
  // ==========================================================================

  /**
   * 1. `GET /api/v1/health`
   * Sends NO custom headers so simple CORS requests stay preflight-free when possible.
   */
  async checkHealth(signal?: AbortSignal): Promise<BackendHealthResponse> {
    const endpoint = LOCAL_BACKEND_ENDPOINTS.health;
    const response = await this.requestRaw(endpoint, {
      method: 'GET',
      signal,
    });
    if (!response.ok) {
      await this.throwForHttpError(response, endpoint);
    }
    const data = await this.parseJsonOrThrow<unknown>(response, endpoint);
    if (!isObjectRecord(data) || typeof data.status !== 'string') {
      throw new LocalBackendClientError({
        code: 'invalid_response',
        title: 'Esquema de salud incompatible',
        message:
          'La respuesta de GET /api/v1/health no incluye un campo "status" válido.',
        suggestion:
          'Verifica que el servidor siga el contrato v1 definido en docs/TTS_PROVIDER_API.md.',
        endpoint,
      });
    }
    const status =
      data.status === 'ok' ||
      data.status === 'degraded' ||
      data.status === 'starting'
        ? data.status
        : 'degraded';

    return {
      status,
      apiVersion:
        typeof data.apiVersion === 'string' ? data.apiVersion : 'v1',
      serverName:
        typeof data.serverName === 'string'
          ? data.serverName
          : 'Servidor TTS Local',
      serverVersion:
        typeof data.serverVersion === 'string'
          ? data.serverVersion
          : 'desconocida',
      uptimeSec:
        typeof data.uptimeSec === 'number' && Number.isFinite(data.uptimeSec)
          ? data.uptimeSec
          : 0,
      device: typeof data.device === 'string' ? data.device : 'cpu',
      gpuAvailable: Boolean(data.gpuAvailable),
      loadedModelsCount:
        typeof data.loadedModelsCount === 'number' &&
        Number.isFinite(data.loadedModelsCount)
          ? data.loadedModelsCount
          : 0,
      timestamp:
        typeof data.timestamp === 'string'
          ? data.timestamp
          : new Date().toISOString(),
    };
  }

  /**
   * 2. `GET /api/v1/models`
   */
  async listModels(signal?: AbortSignal): Promise<BackendModelsResponse> {
    const endpoint = LOCAL_BACKEND_ENDPOINTS.models;
    const response = await this.requestRaw(endpoint, {
      method: 'GET',
      signal,
    });
    if (!response.ok) {
      await this.throwForHttpError(response, endpoint);
    }
    const data = await this.parseJsonOrThrow<unknown>(response, endpoint);
    if (!isObjectRecord(data) || !Array.isArray(data.models)) {
      throw new LocalBackendClientError({
        code: 'invalid_response',
        title: 'Respuesta de modelos inválida',
        message:
          'GET /api/v1/models debe devolver un objeto con el arreglo "models".',
        suggestion:
          'Revisa el esquema BackendModelsResponse en docs/TTS_PROVIDER_API.md.',
        endpoint,
      });
    }
    return data as unknown as BackendModelsResponse;
  }

  /**
   * 3. `GET /api/v1/voices` (optional `?modelId=...` filter)
   */
  async listVoices(
    modelId?: string,
    signal?: AbortSignal,
  ): Promise<BackendVoicesResponse> {
    const endpoint = modelId
      ? `${LOCAL_BACKEND_ENDPOINTS.voices}?modelId=${encodeURIComponent(modelId)}`
      : LOCAL_BACKEND_ENDPOINTS.voices;
    const response = await this.requestRaw(endpoint, {
      method: 'GET',
      signal,
    });
    if (!response.ok) {
      await this.throwForHttpError(response, endpoint);
    }
    const data = await this.parseJsonOrThrow<unknown>(response, endpoint);
    if (!isObjectRecord(data) || !Array.isArray(data.voices)) {
      throw new LocalBackendClientError({
        code: 'invalid_response',
        title: 'Respuesta de voces inválida',
        message:
          'GET /api/v1/voices debe devolver un objeto con el arreglo "voices".',
        suggestion:
          'Revisa el esquema BackendVoicesResponse en docs/TTS_PROVIDER_API.md.',
        endpoint,
      });
    }
    return data as unknown as BackendVoicesResponse;
  }

  /**
   * 4. `GET /api/v1/capabilities`
   */
  async getCapabilities(
    signal?: AbortSignal,
  ): Promise<BackendCapabilitiesResponse> {
    const endpoint = LOCAL_BACKEND_ENDPOINTS.capabilities;
    const response = await this.requestRaw(endpoint, {
      method: 'GET',
      signal,
    });
    if (!response.ok) {
      await this.throwForHttpError(response, endpoint);
    }
    const data = await this.parseJsonOrThrow<unknown>(response, endpoint);
    if (!isObjectRecord(data)) {
      throw new LocalBackendClientError({
        code: 'invalid_response',
        title: 'Respuesta de capacidades inválida',
        message:
          'GET /api/v1/capabilities debe devolver un objeto JSON válido.',
        suggestion:
          'Revisa el esquema BackendCapabilitiesResponse en docs/TTS_PROVIDER_API.md.',
        endpoint,
      });
    }

    return {
      apiVersion:
        typeof data.apiVersion === 'string' ? data.apiVersion : 'v1',
      maxTextLength:
        typeof data.maxTextLength === 'number' &&
        Number.isFinite(data.maxTextLength)
          ? data.maxTextLength
          : 5000,
      supportedAudioFormats: Array.isArray(data.supportedAudioFormats)
        ? (data.supportedAudioFormats as BackendCapabilitiesResponse['supportedAudioFormats'])
        : ['wav'],
      defaultSampleRate:
        typeof data.defaultSampleRate === 'number' &&
        Number.isFinite(data.defaultSampleRate)
          ? data.defaultSampleRate
          : 24000,
      supportedSampleRates: Array.isArray(data.supportedSampleRates)
        ? (data.supportedSampleRates.filter(
            (n): n is number => typeof n === 'number' && Number.isFinite(n),
          ) as number[])
        : [24000],
      supportsAsyncJobs: Boolean(data.supportsAsyncJobs),
      supportsJobCancellation: Boolean(data.supportsJobCancellation),
      supportsStreaming: Boolean(data.supportsStreaming),
      supportsBatch: Boolean(data.supportsBatch),
      supportsModelSwitching: Boolean(data.supportsModelSwitching),
      supportedLanguages: Array.isArray(data.supportedLanguages)
        ? (data.supportedLanguages.filter(
            (s): s is string => typeof s === 'string',
          ) as string[])
        : ['es'],
      supportedParameters: Array.isArray(data.supportedParameters)
        ? (data.supportedParameters as BackendCapabilitiesResponse['supportedParameters'])
        : [],
      corsOriginPolicy:
        typeof data.corsOriginPolicy === 'string'
          ? data.corsOriginPolicy
          : undefined,
    };
  }

  /**
   * 5. `POST /api/v1/synthesize`
   * Sends ONLY `Content-Type: application/json` and `Accept: application/json, audio/wav`.
   * Cleanly handles:
   * - `200 OK` binary `audio/wav` (or `audio/pcm` / `application/octet-stream`)
   * - `200 OK` JSON sync (`audioBase64` or `audioUrl`)
   * - `202 Accepted` async job (`pollUrl`, `cancelUrl`, `progress`)
   */
  async synthesize(
    request: BackendSynthesizeRequest,
    signal?: AbortSignal,
  ): Promise<BackendSynthesizeResponse> {
    const endpoint = LOCAL_BACKEND_ENDPOINTS.synthesize;
    // Allow slightly longer timeout for synchronous synthesis on CPU backends
    const synthesisTimeout = Math.max(this.timeoutMs, 60000);
    const response = await this.requestRaw(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, audio/wav',
      },
      body: JSON.stringify(request),
      signal,
      timeoutMs: synthesisTimeout,
    });

    if (!response.ok) {
      await this.throwForHttpError(response, endpoint);
    }

    const contentType = (
      response.headers.get('content-type') || ''
    ).toLowerCase();

    // Case A: Synchronous binary audio stream (audio/wav, audio/pcm, application/octet-stream)
    if (
      contentType.includes('audio/') ||
      contentType.includes('application/octet-stream')
    ) {
      const audioBuffer = await response.arrayBuffer();
      if (audioBuffer.byteLength === 0) {
        throw new LocalBackendClientError({
          code: 'invalid_response',
          title: 'Audio binario vacío',
          message:
            'POST /api/v1/synthesize devolvió una respuesta de audio con 0 bytes.',
          suggestion:
            'Revisa el generador de audio del servidor local para asegurar que escriba datos PCM/WAV reales.',
          endpoint,
        });
      }

      const headers: BackendBinaryAudioHeaders = {
        jobId:
          response.headers.get(VOICEFORGE_RESPONSE_HEADERS.jobId) ?? undefined,
        sampleRate: parseOptionalNumber(
          response.headers.get(VOICEFORGE_RESPONSE_HEADERS.sampleRate),
        ),
        durationSec: parseOptionalNumber(
          response.headers.get(VOICEFORGE_RESPONSE_HEADERS.durationSec),
        ),
        modelId:
          response.headers.get(VOICEFORGE_RESPONSE_HEADERS.modelId) ??
          undefined,
        voiceId:
          response.headers.get(VOICEFORGE_RESPONSE_HEADERS.voiceId) ??
          undefined,
        channels: parseOptionalNumber(
          response.headers.get(VOICEFORGE_RESPONSE_HEADERS.channels),
        ),
        elapsedMs: parseOptionalNumber(
          response.headers.get(VOICEFORGE_RESPONSE_HEADERS.elapsedMs),
        ),
      };

      const binaryRes: BackendSynthesizeSyncBinaryResponse = {
        mode: 'sync_binary',
        jobId: headers.jobId || request.clientJobId || `sync_${Date.now()}`,
        audioBuffer,
        mimeType: contentType.split(';')[0].trim() || 'audio/wav',
        sampleRate: headers.sampleRate ?? request.sampleRate,
        channels: headers.channels ?? 1,
        durationSec: headers.durationSec,
        modelId: headers.modelId ?? request.modelId,
        headers,
      };
      return binaryRes;
    }

    // Case B: JSON payload (either 202 async job or 200 sync JSON)
    const data = await this.parseJsonOrThrow<unknown>(response, endpoint);
    if (!isObjectRecord(data)) {
      throw new LocalBackendClientError({
        code: 'invalid_response',
        title: 'Respuesta de síntesis inválida',
        message: 'POST /api/v1/synthesize devolvió un cuerpo JSON inválido.',
        suggestion:
          'Asegúrate de devolver audio/wav o un objeto JSON acorde al contrato /api/v1.',
        endpoint,
      });
    }

    if (response.status === 202 || data.mode === 'async') {
      const jobId =
        typeof data.jobId === 'string' && data.jobId.trim()
          ? data.jobId
          : '';
      if (!jobId) {
        throw new LocalBackendClientError({
          code: 'invalid_response',
          title: 'Trabajo asíncrono sin jobId',
          message:
            'El servidor devolvió 202 Accepted pero omitió el campo obligatorio "jobId".',
          suggestion:
            'Incluye "jobId", "pollUrl" y "cancelUrl" en la respuesta asíncrona 202.',
          endpoint,
        });
      }

      const asyncRes: BackendSynthesizeAsyncResponse = {
        mode: 'async',
        jobId,
        status: data.status === 'running' ? 'running' : 'queued',
        pollUrl:
          typeof data.pollUrl === 'string' && data.pollUrl.trim()
            ? data.pollUrl
            : LOCAL_BACKEND_ENDPOINTS.jobStatus(jobId),
        cancelUrl:
          typeof data.cancelUrl === 'string' && data.cancelUrl.trim()
            ? data.cancelUrl
            : LOCAL_BACKEND_ENDPOINTS.jobCancel(jobId),
        progress: normalizeProgress(data.progress),
      };
      return asyncRes;
    }

    // Case C: 200 OK JSON synchronous response
    const audioBase64 =
      typeof data.audioBase64 === 'string' ? data.audioBase64 : undefined;
    const audioUrl =
      typeof data.audioUrl === 'string' ? data.audioUrl : undefined;

    if (!audioBase64 && !audioUrl) {
      throw new LocalBackendClientError({
        code: 'invalid_response',
        title: 'Respuesta JSON sin datos de audio',
        message:
          'La respuesta síncrona de POST /api/v1/synthesize debe incluir "audioBase64" o "audioUrl".',
        suggestion:
          'Devuelve audio binario WAV o proporciona audioBase64 / audioUrl en el JSON de respuesta.',
        endpoint,
      });
    }

    const syncJsonRes: BackendSynthesizeSyncJsonResponse = {
      mode: 'sync',
      jobId:
        typeof data.jobId === 'string' && data.jobId.trim()
          ? data.jobId
          : request.clientJobId || `sync_${Date.now()}`,
      audioBase64,
      audioUrl,
      mimeType:
        typeof data.mimeType === 'string' ? data.mimeType : 'audio/wav',
      sampleRate:
        typeof data.sampleRate === 'number' && Number.isFinite(data.sampleRate)
          ? data.sampleRate
          : request.sampleRate ?? 24000,
      channels:
        typeof data.channels === 'number' && Number.isFinite(data.channels)
          ? data.channels
          : 1,
      durationSec:
        typeof data.durationSec === 'number' &&
        Number.isFinite(data.durationSec)
          ? data.durationSec
          : 0,
      metadata: isObjectRecord(data.metadata) ? data.metadata : undefined,
    };
    return syncJsonRes;
  }

  /**
   * 6. `GET /api/v1/jobs/{id}`
   */
  async getJob(
    jobId: string,
    signal?: AbortSignal,
    overridePollUrl?: string,
  ): Promise<BackendJobStatusResponse> {
    const endpoint = overridePollUrl || LOCAL_BACKEND_ENDPOINTS.jobStatus(jobId);
    const response = await this.requestRaw(endpoint, {
      method: 'GET',
      signal,
    });
    if (!response.ok) {
      await this.throwForHttpError(response, endpoint);
    }
    const data = await this.parseJsonOrThrow<unknown>(response, endpoint);
    if (!isObjectRecord(data) || typeof data.status !== 'string') {
      throw new LocalBackendClientError({
        code: 'invalid_response',
        title: 'Estado de trabajo inválido',
        message: `GET ${endpoint} no devolvió un estado de trabajo válido.`,
        suggestion:
          'Verifica el esquema BackendJobStatusResponse en docs/TTS_PROVIDER_API.md.',
        endpoint,
      });
    }

    const rawResult = isObjectRecord(data.result) ? data.result : undefined;
    const apiErr = isObjectRecord(data.error)
      ? extractApiErrorEnvelope({ error: data.error })
      : undefined;

    return {
      jobId: typeof data.jobId === 'string' ? data.jobId : jobId,
      status: data.status as BackendJobStatusResponse['status'],
      progress: normalizeProgress(data.progress),
      createdAt:
        typeof data.createdAt === 'string'
          ? data.createdAt
          : new Date().toISOString(),
      updatedAt:
        typeof data.updatedAt === 'string'
          ? data.updatedAt
          : new Date().toISOString(),
      result: rawResult
        ? {
            audioBase64:
              typeof rawResult.audioBase64 === 'string'
                ? rawResult.audioBase64
                : undefined,
            audioUrl:
              typeof rawResult.audioUrl === 'string'
                ? rawResult.audioUrl
                : undefined,
            mimeType:
              typeof rawResult.mimeType === 'string'
                ? rawResult.mimeType
                : 'audio/wav',
            sampleRate:
              typeof rawResult.sampleRate === 'number' &&
              Number.isFinite(rawResult.sampleRate)
                ? rawResult.sampleRate
                : 24000,
            channels:
              typeof rawResult.channels === 'number' &&
              Number.isFinite(rawResult.channels)
                ? rawResult.channels
                : 1,
            durationSec:
              typeof rawResult.durationSec === 'number' &&
              Number.isFinite(rawResult.durationSec)
                ? rawResult.durationSec
                : 0,
            modelId:
              typeof rawResult.modelId === 'string'
                ? rawResult.modelId
                : undefined,
            voiceId:
              typeof rawResult.voiceId === 'string'
                ? rawResult.voiceId
                : undefined,
            metadata: isObjectRecord(rawResult.metadata)
              ? rawResult.metadata
              : undefined,
          }
        : undefined,
      error: apiErr,
      metadata: isObjectRecord(data.metadata) ? data.metadata : undefined,
    };
  }

  /**
   * 7. `POST /api/v1/jobs/{id}/cancel`
   */
  async cancelJob(
    jobId: string,
    signal?: AbortSignal,
    overrideCancelUrl?: string,
  ): Promise<BackendCancelJobResponse> {
    const endpoint =
      overrideCancelUrl || LOCAL_BACKEND_ENDPOINTS.jobCancel(jobId);
    const response = await this.requestRaw(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: '{}',
      signal,
    });
    if (!response.ok) {
      await this.throwForHttpError(response, endpoint);
    }
    const data = await this.parseJsonOrThrow<unknown>(response, endpoint);
    if (!isObjectRecord(data)) {
      return {
        jobId,
        status: 'cancelled',
        cancelled: true,
      };
    }
    return {
      jobId: typeof data.jobId === 'string' ? data.jobId : jobId,
      status:
        data.status === 'cancelled' ||
        data.status === 'already_completed' ||
        data.status === 'already_cancelled' ||
        data.status === 'not_found'
          ? data.status
          : 'cancelled',
      cancelled: Boolean(data.cancelled ?? data.status === 'cancelled'),
      message: typeof data.message === 'string' ? data.message : undefined,
    };
  }

  /**
   * 8. Fetches raw audio bytes if the server returned an `audioUrl` instead of
   * inline binary or base64 data.
   */
  async fetchAudioBytes(
    audioUrl: string,
    signal?: AbortSignal,
  ): Promise<{ buffer: ArrayBuffer; mimeType: string }> {
    const endpoint = audioUrl.trim();
    if (!endpoint) {
      throw new LocalBackendClientError({
        code: 'invalid_response',
        title: 'URL de audio vacía',
        message: 'El servidor devolvió un campo "audioUrl" vacío.',
        suggestion:
          'Asegúrate de devolver una ruta válida (por ejemplo, /api/v1/jobs/{id}/audio).',
      });
    }

    const response = await this.requestRaw(endpoint, {
      method: 'GET',
      signal,
    });
    if (!response.ok) {
      await this.throwForHttpError(response, endpoint);
    }
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength === 0) {
      throw new LocalBackendClientError({
        code: 'invalid_response',
        title: 'Archivo de audio vacío',
        message: `La descarga desde ${endpoint} devolvió 0 bytes.`,
        suggestion:
          'Verifica que el archivo de audio generado exista en el servidor local.',
        endpoint,
      });
    }
    const mimeType =
      (response.headers.get('content-type') || 'audio/wav')
        .split(';')[0]
        .trim() || 'audio/wav';
    return { buffer, mimeType };
  }
}
