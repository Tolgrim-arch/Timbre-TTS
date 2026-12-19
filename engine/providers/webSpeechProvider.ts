import {
  EngineAvailabilityState,
  TTSAvailabilityCheckResult,
  TTSCatalogRefreshResult,
  TTSInitOptions,
  TTSInitProgress,
  TTSModelDescriptor,
  TTSParameterSpec,
  TTSProvider,
  TTSProviderCapabilities,
  TTSProviderConfigField,
  TTSProviderKind,
  TTSProviderLifecycleState,
  TTSProviderStatus,
  TTSProviderStatusDetail,
  TTSSynthesisRequest,
  TTSSynthesisResult,
  TTSVoice,
} from '../ttsProvider';

const PRIORITY_SPANISH_KEYWORDS = [
  'sabina',
  'raul',
  'raúl',
  'pablo',
  'helena',
  'laura',
  'monica',
  'mónica',
  'paulina',
  'jorge',
  'dalia',
  'elena',
  'alonso',
  'paloma',
  'lucia',
  'lucía',
  'camila',
  'diego',
  'español',
  'spanish',
];

function estimateLiveSpeechDurationSec(text: string, rate = 1.0): number {
  const clean = text.trim();
  if (!clean) return 0.5;
  const clampedRate = Math.max(0.5, Math.min(2.0, rate));
  let spokenChars = 0;
  let spaces = 0;
  let shortPauses = 0;
  let longPauses = 0;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === ' ' || ch === '\n' || ch === '\t') {
      spaces++;
    } else if (ch === ',' || ch === ';' || ch === ':') {
      shortPauses++;
    } else if (ch === '.' || ch === '!' || ch === '?') {
      longPauses++;
    } else if (ch !== '¡' && ch !== '¿') {
      spokenChars++;
    }
  }

  const baseSec =
    spokenChars / 15.4 +
    spaces * 0.012 +
    shortPauses * 0.22 +
    longPauses * 0.36 +
    0.16;

  return Math.max(0.45, baseSec / clampedRate);
}

function inferGenderFromOsVoiceName(
  name: string,
): 'female' | 'male' | 'neutral' {
  const lower = name.toLowerCase();
  if (
    /sabina|helena|laura|monica|mónica|paulina|dalia|elena|paloma|lucia|lucía|camila|maria|maría|sofia|sofía|carmen|conchita|zira|aria|samantha|victoria|female|mujer/.test(
      lower,
    )
  ) {
    return 'female';
  }
  if (
    /raul|raúl|pablo|jorge|alonso|diego|carlos|alvaro|álvaro|enrique|miguel|david|mark|george|daniel|male|hombre/.test(
      lower,
    )
  ) {
    return 'male';
  }
  return 'neutral';
}

function scoreOsVoicePriority(v: SpeechSynthesisVoice): number {
  const lang = (v.lang || '').toLowerCase();
  const name = (v.name || '').toLowerCase();
  const isEs = lang.startsWith('es');
  const isEn = lang.startsWith('en');

  let score = isEs ? 0 : isEn ? 200 : 400;

  if (isEs) {
    const kwIdx = PRIORITY_SPANISH_KEYWORDS.findIndex((kw) =>
      name.includes(kw),
    );
    if (kwIdx !== -1) {
      score += kwIdx;
    } else {
      score += 60;
    }
    if (v.localService) score -= 5;
  }

  return score;
}

function extractRegionAccentFromLocale(lang: string): string | null {
  const parts = (lang || '').trim().split(/[-_]/);
  if (parts.length < 2) return null;
  const region = parts[1].toUpperCase();
  const REGION_LABELS: Record<string, string> = {
    ES: 'España (ES)',
    MX: 'México (MX)',
    AR: 'Argentina (AR)',
    CO: 'Colombia (CO)',
    CL: 'Chile (CL)',
    PE: 'Perú (PE)',
    VE: 'Venezuela (VE)',
    US: 'Estados Unidos (US)',
    GB: 'Reino Unido (GB)',
    UK: 'Reino Unido (UK)',
    AU: 'Australia (AU)',
    CA: 'Canadá (CA)',
    FR: 'Francia (FR)',
    DE: 'Alemania (DE)',
    IT: 'Italia (IT)',
    BR: 'Brasil (BR)',
    PT: 'Portugal (PT)',
    JP: 'Japón (JP)',
    '419': 'Latinoamérica (419)',
  };
  if (REGION_LABELS[region]) return REGION_LABELS[region];
  if (/^[A-Z]{2}$|^[0-9]{3}$/.test(region)) return region;
  return null;
}

function buildFallbackOsVoice(): TTSVoice {
  return {
    id: 'ws_default_es',
    providerId: 'web_speech',
    name: 'Voz del sistema (ES)',
    language: 'es-ES',
    languageLabel: 'Español (Sistema)',
    languageGroup: 'es',
    accent: null,
    modelId: null,
    license: null,
    gender: undefined,
    style: 'Sistema operativo',
    category: 'Web Speech · Predeterminada',
    vocalCharacteristics: {
      style: 'Sistema operativo (en vivo)',
    },
    tags: ['sistema-so', 'en-vivo'],
    samplePhrase:
      'Prueba inmediata con la voz local del sistema operativo en español.',
    isLocal: true,
    isNeural: false,
    verified: true,
  };
}

/**
 * Zero-download local OS / browser TTS provider built on Web Speech API.
 * Immediately ready on studio launch so users can audition scripts with zero
 * neural model downloads. Never fakes PCM buffers and never exposes model
 * download/delete buttons (`canDownloadModels: false`, `canDeleteModels: false`).
 */
export class WebSpeechTTSProvider implements TTSProvider {
  readonly id = 'web_speech';
  readonly name = 'Voces del Sistema (Web Speech)';
  readonly version = '1.0.0';
  readonly kind: TTSProviderKind = 'system_speech';
  readonly description =
    'Voces integradas del sistema operativo y navegador (prioriza español y Latinoamérica). Disponibles al instante sin descargas para preescucha en vivo.';
  readonly sampleRate = 0;

  readonly capabilities: TTSProviderCapabilities = {
    isTestEnvironment: false,
    generatesSpeechFromText: true,
    usesImportedAudio: false,
    outputsPcmBuffer: false,
    supportsWavExport: false,
    supportsDspProcessing: false,
    supportsCancellation: true,
    requiresModelDownload: false,
    runsOffMainThread: false,
    supportsWebGPU: false,
    supportsStreaming: true,
    canConnect: true,
    canDisconnect: true,
    canCheckAvailability: true,
    canRefreshCatalog: true,
    canDownloadModels: false,
    canDeleteModels: false,
    canManageModels: false,
    supportsConfig: false,
  };

  readonly supportedParameters: TTSParameterSpec[] = [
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
    {
      id: 'pitch',
      label: 'Tono (st)',
      type: 'number',
      min: -12,
      max: 12,
      step: 0.5,
      defaultValue: 0,
      appliesAt: 'synthesis',
    },
  ];

  private status: TTSProviderStatus = 'unavailable';
  private voices: TTSVoice[] = [];
  private languages: string[] = ['es-ES', 'es-MX', 'es-419', 'en-US'];
  private lastAvailabilityCheck: TTSAvailabilityCheckResult | null = null;
  private listeners = new Set<(detail: TTSProviderStatusDetail) => void>();
  private jobCounter = 0;
  private boundVoicesChanged: (() => void) | null = null;

  constructor() {
    this.attachAndLoadVoices();
  }

  get supportedLanguages(): string[] {
    return this.languages;
  }

  getSupportedLanguages(): string[] {
    return [...this.languages];
  }

  getRuntimeVersion(): string | null {
    return this.hasSpeechApi() ? 'Web Speech API (SO)' : null;
  }

  getModels(): TTSModelDescriptor[] {
    return [];
  }

  getConfigSchema(): TTSProviderConfigField[] {
    return [];
  }

  getConfig(): Record<string, unknown> {
    return {};
  }

  updateConfig(_patch: Record<string, unknown>): void {
    // No configurable fields
  }

  private hasSpeechApi(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof window.speechSynthesis !== 'undefined'
    );
  }

  private attachAndLoadVoices(): void {
    if (!this.hasSpeechApi()) {
      this.status = 'unavailable';
      this.voices = [];
      return;
    }

    this.status = 'ready';
    this.refreshVoices();

    if (!this.boundVoicesChanged) {
      this.boundVoicesChanged = () => {
        this.refreshVoices();
      };
      window.speechSynthesis.addEventListener?.(
        'voiceschanged',
        this.boundVoicesChanged,
      );
    }
  }

  private refreshVoices(): void {
    if (!this.hasSpeechApi()) {
      this.status = 'unavailable';
      this.voices = [];
      this.emit();
      return;
    }

    const raw = window.speechSynthesis.getVoices();
    const sorted = [...raw].sort((a, b) => {
      const sa = scoreOsVoicePriority(a);
      const sb = scoreOsVoicePriority(b);
      if (sa !== sb) return sa - sb;
      return a.name.localeCompare(b.name, 'es');
    });

    const mapped: TTSVoice[] = sorted.slice(0, 18).map((v, idx) => {
      const lang = v.lang || 'es-ES';
      const lowerLang = lang.toLowerCase();
      const isEs = lowerLang.startsWith('es');
      const isEn = lowerLang.startsWith('en');
      const cleanName =
        v.name.replace(/Microsoft |Google |Apple /g, '').trim() || v.name;
      const slug = v.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '');

      const accent = extractRegionAccentFromLocale(lang);
      const inferredGender = inferGenderFromOsVoiceName(v.name);
      return {
        id: `ws_${idx}_${slug || 'voice'}`,
        providerId: this.id,
        name: cleanName,
        language: lang,
        languageLabel: isEs ? `Español (${lang})` : lang,
        languageGroup: isEs ? 'es' : isEn ? 'en' : 'other',
        accent,
        modelId: null,
        license: null,
        gender: inferredGender,
        style: v.localService ? 'Local SO' : 'Navegador',
        category: `Sistema SO · ${lang}`,
        vocalCharacteristics: {
          gender: inferredGender !== 'neutral' ? inferredGender : undefined,
          style: v.localService ? 'Local SO' : 'Navegador',
        },
        tags: [v.localService ? 'local-so' : 'navegador', 'en-vivo'],
        samplePhrase: isEs
          ? `Hola, soy ${cleanName}. Preescucha inmediata con la voz del sistema.`
          : `Hello, this is ${cleanName}. Live operating system voice preview.`,
        isLocal: Boolean(v.localService),
        isNeural: false,
        verified: true,
        systemVoiceURI: v.voiceURI,
      };
    });

    if (mapped.length === 0) {
      this.voices = [buildFallbackOsVoice()];
      this.languages = ['es-ES', 'es-MX', 'es-419'];
    } else {
      this.voices = mapped;
      const uniqueLangs = Array.from(
        new Set(mapped.map((v) => v.language).filter(Boolean)),
      );
      this.languages =
        uniqueLangs.length > 0 ? uniqueLangs : ['es-ES', 'en-US'];
    }

    if (this.status !== 'uninitialized') {
      this.status = 'ready';
    }
    this.emit();
  }

  getStatus(): TTSProviderStatus {
    return this.status;
  }

  getEngineState(): EngineAvailabilityState {
    if (!this.hasSpeechApi()) return 'not_installed';
    return this.status === 'ready' ? 'available' : 'disconnected';
  }

  getLifecycleState(): TTSProviderLifecycleState {
    if (!this.hasSpeechApi()) return 'not_installed';
    if (this.status === 'ready') return 'available';
    if (this.status === 'error') return 'error';
    return 'disconnected';
  }

  getStatusDetail(): TTSProviderStatusDetail {
    const spanishCount = this.voices.filter(
      (v) => v.languageGroup === 'es',
    ).length;
    const engineState = this.getEngineState();
    const diagnostics = this.hasSpeechApi()
      ? engineState === 'available'
        ? [
            `API Web Speech disponible (${this.voices.length} voces detectadas, ${spanishCount} en español).`,
            'Sin descargas ni uso de GPU/WASM · Solo reproducción en vivo (no expone PCM para WAV).',
          ]
        : [
            'Motor desconectado manualmente. Pulsa «Conectar» para reactivar la síntesis del sistema.',
          ]
      : ['El navegador actual no expone window.speechSynthesis.'];

    return {
      providerId: this.id,
      status: this.status,
      engineState,
      lifecycleState: this.getLifecycleState(),
      engineVersion: this.getRuntimeVersion(),
      backend: this.status === 'ready' ? 'Web Speech SO' : null,
      error: null,
      downloadProgress: null,
      loadedModelId: null,
      runsOffMainThread: false,
      isSynthesizing: false,
      synthesizingProgress: null,
      fallbackNotice: null,
      diagnostics,
      lastAvailabilityCheck: this.lastAvailabilityCheck,
      hasSpanishVoices: spanishCount > 0,
      voicesVerified: this.voices.length > 0,
    };
  }

  getVoices(): TTSVoice[] {
    return this.voices;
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

  async checkAvailability(): Promise<TTSAvailabilityCheckResult> {
    const t0 = performance.now();
    const supported = this.hasSpeechApi();
    if (supported && this.status === 'ready') {
      this.refreshVoices();
    }
    const latencyMs = Math.max(1, Math.round(performance.now() - t0));
    const spanishCount = this.voices.filter((v) => v.languageGroup === 'es').length;

    const result: TTSAvailabilityCheckResult = {
      providerId: this.id,
      checkedAt: Date.now(),
      available: supported && this.status === 'ready',
      lifecycleState: this.getLifecycleState(),
      engineState: this.getEngineState(),
      latencyMs,
      engineVersion: this.getRuntimeVersion() ?? undefined,
      summary: !supported
        ? 'API window.speechSynthesis no soportada en este navegador.'
        : this.status === 'ready'
          ? `Web Speech disponible: ${this.voices.length} voces del SO (${spanishCount} en español).`
          : 'API Web Speech compatible, actualmente desconectada.',
      details: supported
        ? [
            `Voces detectadas: ${this.voices.length} (${spanishCount} en español)`,
            'Solo reproducción en vivo (no entrega PCM para DSP ni WAV).',
          ]
        : ['El entorno actual no expone síntesis de voz nativa del navegador.'],
    };
    this.lastAvailabilityCheck = result;
    this.emit();
    return result;
  }

  async refreshCatalog(): Promise<TTSCatalogRefreshResult> {
    this.refreshVoices();
    return {
      providerId: this.id,
      refreshedAt: Date.now(),
      modelsCount: 0,
      voicesCount: this.voices.length,
      languagesCount: this.languages.length,
      summary: `Catálogo del sistema actualizado: ${this.voices.length} voz/voces en ${this.languages.length} idioma(s).`,
    };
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

  async initialize(
    _options?: TTSInitOptions,
    onProgress?: (progress: TTSInitProgress) => void,
  ): Promise<void> {
    if (!this.hasSpeechApi()) {
      this.status = 'unavailable';
      this.emit();
      throw new Error(
        'La API Web Speech no está disponible en este navegador.',
      );
    }
    this.status = 'ready';
    this.attachAndLoadVoices();
    onProgress?.({
      percent: 100,
      loadedBytes: 0,
      totalBytes: 0,
      activeFile: 'Web Speech SO',
      statusText: 'Voces del sistema listas (sin descarga)',
    });
    this.emit();
  }

  async synthesize(request: TTSSynthesisRequest): Promise<TTSSynthesisResult> {
    if (!this.hasSpeechApi()) {
      throw new Error(
        'Motor no instalado: la API Web Speech no está disponible en este navegador.',
      );
    }
    if (this.status !== 'ready') {
      throw new Error(
        'Motor desconectado: vuelve a conectar «Voces del Sistema (Web Speech)» en Preferencias para sintetizar.',
      );
    }

    const cleanText = request.text.trim();
    if (!cleanText) {
      throw new Error('Escribe texto en el segmento antes de preescuchar.');
    }

    const jobId = request.jobId || `ws_job_${++this.jobCounter}`;
    const voice =
      this.voices.find((v) => v.id === request.voiceId) ??
      this.voices.find((v) => v.languageGroup === 'es') ??
      this.voices[0] ??
      buildFallbackOsVoice();

    const rate = Math.max(0.5, Math.min(2.0, Number(request.speed) || 1.0));
    const pitchSemitones = Number(request.pitchSemitones) || 0;
    const pitch = Math.max(0.2, Math.min(2.0, 1 + pitchSemitones / 12));

    return {
      mode: 'live-speech',
      utteranceSpec: {
        text: cleanText,
        voiceURI: voice.systemVoiceURI,
        lang: voice.language || 'es-ES',
        rate,
        pitch,
      },
      estimatedDurationSec: estimateLiveSpeechDurationSec(cleanText, rate),
      voiceId: voice.id,
      voiceName: voice.name,
      providerId: this.id,
      jobId,
      audioState: 'generated',
      origin: 'tts',
      isNeuralTts: false,
      metadata: {
        backendLabel: 'Web Speech SO',
      },
    };
  }

  cancel(_jobId?: string): void {
    if (this.hasSpeechApi()) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore browser cancel errors
      }
    }
  }

  async dispose(): Promise<void> {
    this.cancel();
    if (this.hasSpeechApi() && this.boundVoicesChanged) {
      window.speechSynthesis.removeEventListener?.(
        'voiceschanged',
        this.boundVoicesChanged,
      );
      this.boundVoicesChanged = null;
    }
    this.status = 'uninitialized';
    this.emit();
  }
}
