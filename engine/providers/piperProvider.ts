import * as piper from '@mintplex-labs/piper-tts-web';
import type { VoiceId } from '@mintplex-labs/piper-tts-web';
import {
  TTSAvailabilityCheckResult,
  TTSCatalogRefreshResult,
  TTSInitOptions,
  TTSInitProgress,
  TTSModelDescriptor,
  TTSParameterSpec,
  TTSProvider,
  TTSProviderCapabilities,
  TTSProviderKind,
  TTSProviderLifecycleState,
  TTSProviderStatus,
  TTSProviderStatusDetail,
  TTSSynthesisRequest,
  TTSSynthesisResult,
  TTSVoice,
} from '../ttsProvider';

const PIPER_ADAPTER_VERSION = '1.0.0';
const PIPER_LICENSE = 'MIT';

const PIPER_CURATED_VOICES: TTSVoice[] = [
  {
    id: 'es_MX-claude-high',
    providerId: 'piper',
    name: 'Claude (ES-MX · Alta)',
    language: 'es-MX',
    languageLabel: 'Español (México)',
    languageGroup: 'es',
    accent: 'México (MX)',
    modelId: 'es_MX-claude-high',
    license: PIPER_LICENSE,
    gender: 'female',
    style: 'Narración clara · Alta calidad',
    category: 'Piper ONNX · Español',
    vocalCharacteristics: {
      gender: 'female',
      style: 'Narración clara',
    },
    tags: ['onnx', 'piper', 'youtube', 'high'],
    samplePhrase:
      'Bienvenidos a este nuevo video. Hoy vamos a explorar cómo funciona la síntesis de voz en el navegador.',
    isLocal: true,
    isNeural: true,
    verified: true,
  },
  {
    id: 'es_MX-ald-medium',
    providerId: 'piper',
    name: 'Ald (ES-MX · Media)',
    language: 'es-MX',
    languageLabel: 'Español (México)',
    languageGroup: 'es',
    accent: 'México (MX)',
    modelId: 'es_MX-ald-medium',
    license: PIPER_LICENSE,
    gender: 'male',
    style: 'Locución masculina · Media',
    category: 'Piper ONNX · Español',
    vocalCharacteristics: {
      gender: 'male',
      style: 'Locución',
    },
    tags: ['onnx', 'piper', 'youtube', 'medium'],
    samplePhrase:
      'Esta es una prueba de locución con Piper TTS, lista para exportar en alta calidad.',
    isLocal: true,
    isNeural: true,
    verified: true,
  },
  {
    id: 'es_ES-davefx-medium',
    providerId: 'piper',
    name: 'DaveFX (ES-ES · Media)',
    language: 'es-ES',
    languageLabel: 'Español (España)',
    languageGroup: 'es',
    accent: 'España (ES)',
    modelId: 'es_ES-davefx-medium',
    license: PIPER_LICENSE,
    gender: 'male',
    style: 'Narración · Media',
    category: 'Piper ONNX · Español',
    vocalCharacteristics: {
      gender: 'male',
      style: 'Narración',
    },
    tags: ['onnx', 'piper', 'youtube', 'medium'],
    samplePhrase:
      'Hola a todos, esta voz neuronal funciona directamente en tu navegador sin servidores externos.',
    isLocal: true,
    isNeural: true,
    verified: true,
  },
  {
    id: 'es_ES-sharvard-medium',
    providerId: 'piper',
    name: 'Sharvard (ES-ES · Media)',
    language: 'es-ES',
    languageLabel: 'Español (España)',
    languageGroup: 'es',
    accent: 'España (ES)',
    modelId: 'es_ES-sharvard-medium',
    license: PIPER_LICENSE,
    gender: 'neutral',
    style: 'Equilibrada · Media',
    category: 'Piper ONNX · Español',
    vocalCharacteristics: {
      gender: 'neutral',
      style: 'Equilibrada',
    },
    tags: ['onnx', 'piper', 'medium'],
    samplePhrase:
      'Audio nítido y legible para guiones, tutoriales y narración continua.',
    isLocal: true,
    isNeural: true,
    verified: true,
  },
  {
    id: 'en_US-lessac-high',
    providerId: 'piper',
    name: 'Lessac (EN-US · High)',
    language: 'en-US',
    languageLabel: 'English (US)',
    languageGroup: 'en',
    accent: 'United States (US)',
    modelId: 'en_US-lessac-high',
    license: PIPER_LICENSE,
    gender: 'female',
    style: 'Clear narration · High',
    category: 'Piper ONNX · English',
    vocalCharacteristics: {
      gender: 'female',
      style: 'Clear narration',
    },
    tags: ['onnx', 'piper', 'youtube', 'high'],
    samplePhrase:
      'Welcome back to the channel. Today we are testing browser-based neural speech synthesis.',
    isLocal: true,
    isNeural: true,
    verified: true,
  },
  {
    id: 'en_US-ryan-high',
    providerId: 'piper',
    name: 'Ryan (EN-US · High)',
    language: 'en-US',
    languageLabel: 'English (US)',
    languageGroup: 'en',
    accent: 'United States (US)',
    modelId: 'en_US-ryan-high',
    license: PIPER_LICENSE,
    gender: 'male',
    style: 'Documentary · High',
    category: 'Piper ONNX · English',
    vocalCharacteristics: {
      gender: 'male',
      style: 'Documentary',
    },
    tags: ['onnx', 'piper', 'youtube', 'high'],
    samplePhrase:
      'High-clarity neural voiceover running locally in your browser with full WAV export.',
    isLocal: true,
    isNeural: true,
    verified: true,
  },
  {
    id: 'en_GB-cori-high',
    providerId: 'piper',
    name: 'Cori (EN-GB · High)',
    language: 'en-GB',
    languageLabel: 'English (UK)',
    languageGroup: 'en',
    accent: 'United Kingdom (GB)',
    modelId: 'en_GB-cori-high',
    license: PIPER_LICENSE,
    gender: 'female',
    style: 'British narration · High',
    category: 'Piper ONNX · English',
    vocalCharacteristics: {
      gender: 'female',
      style: 'British narration',
    },
    tags: ['onnx', 'piper', 'youtube', 'high'],
    samplePhrase:
      'Crisp British narration synthesized directly in the browser.',
    isLocal: true,
    isNeural: true,
    verified: true,
  },
];

async function decodeWavBlobToAudioBuffer(
  blob: Blob,
  audioContext?: AudioContext | null,
): Promise<AudioBuffer> {
  const arrayBuffer = await blob.arrayBuffer();
  if (audioContext && typeof audioContext.decodeAudioData === 'function') {
    return audioContext.decodeAudioData(arrayBuffer.slice(0));
  }
  const Ctx =
    typeof window !== 'undefined'
      ? window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext
      : null;
  if (!Ctx) {
    throw new Error(
      'AudioContext no está disponible en este entorno para decodificar Piper WAV.',
    );
  }
  const ctx = new Ctx();
  try {
    return await ctx.decodeAudioData(arrayBuffer.slice(0));
  } finally {
    if (typeof ctx.close === 'function') {
      void ctx.close().catch(() => {});
    }
  }
}

export class PiperTTSProvider implements TTSProvider {
  readonly id = 'piper';
  readonly name = 'Piper TTS (Navegador · ONNX)';
  readonly kind: TTSProviderKind = 'local_neural';
  readonly description =
    'Motor neuronal ligero en el navegador (ONNX/WASM) con voces claras en español e inglés, ideal para YouTube y exportación directa a WAV/MP3.';
  readonly version = PIPER_ADAPTER_VERSION;
  readonly license = PIPER_LICENSE;
  readonly sampleRate = 22050;
  readonly supportedLanguages = ['es-MX', 'es-ES', 'en-US', 'en-GB'];
  readonly supportedParameters: TTSParameterSpec[] = [];

  readonly capabilities: TTSProviderCapabilities = {
    supportsStreaming: false,
    supportsCancellation: false,
    supportsVoiceCloning: false,
    supportsCustomVoices: false,
    supportsAudioBufferOutput: true,
    supportsLivePreviewOnly: false,
    supportsEffects: true,
    supportsConfig: false,
    supportsLocalServer: false,
    requiresDownload: true,
    isExternalServer: false,
  };

  private status: TTSProviderStatus = 'uninitialized';
  private lifecycleState: TTSProviderLifecycleState = 'uninitialized';
  private lastError: string | null = null;
  private statusListeners = new Set<(detail: TTSProviderStatusDetail) => void>();
  private progressListeners = new Set<(progress: TTSInitProgress) => void>();
  private storedVoices = new Set<string>();
  private initPromise: Promise<void> | null = null;

  constructor() {
    if (typeof navigator !== 'undefined' && navigator.storage?.getDirectory) {
      void piper
        .stored()
        .then((ids) => {
          ids.forEach((id) => this.storedVoices.add(id));
          if (ids.length > 0 && this.status === 'not_installed') {
            this.status = 'ready';
            this.lifecycleState = 'ready';
            this.emitStatus();
          }
        })
        .catch(() => {});
    }
  }

  getStatus(): TTSProviderStatus {
    return this.status;
  }

  getEngineState(): EngineAvailabilityState {
    if (this.status === 'ready') return 'available';
    if (this.status === 'initializing') return 'downloading';
    if (this.status === 'error') return 'error';
    return 'not_installed';
  }

  getLifecycleState(): TTSProviderLifecycleState {
    return this.lifecycleState;
  }

  getModels(): TTSModelDescriptor[] {
    return PIPER_CURATED_VOICES.map((v) => ({
      id: v.id,
      providerId: this.id,
      name: v.name,
      language: v.language,
      installed: this.storedVoices.has(v.id),
      loaded: this.storedVoices.has(v.id),
      languages: [v.language],
      sizeBytes: 0,
      license: PIPER_LICENSE,
      isLocal: true,
    }));
  }

  getSupportedLanguages(): string[] {
    return this.supportedLanguages;
  }

  getConfigSchema() {
    return [];
  }

  getConfig(): Record<string, unknown> {
    return {};
  }

  updateConfig(): void {}

  cancel(): void {}

  getStatusDetail(): TTSProviderStatusDetail {
    return {
      providerId: this.id,
      status: this.status,
      lifecycleState: this.lifecycleState,
      availability: this.status === 'ready' ? 'available' : 'not_installed',
      message:
        this.status === 'ready'
          ? `Piper listo (${this.storedVoices.size} voz/voces en caché OPFS)`
          : 'Motor no instalado. Haz clic en Inicializar para descargar la voz base (es_MX-claude-high).',
      lastError: this.lastError,
      isLocal: true,
      requiresDownload: true,
      downloadedBytes: 0,
      totalBytes: 0,
      modelCount: PIPER_CURATED_VOICES.length,
      voiceCount: PIPER_CURATED_VOICES.length,
    };
  }

  subscribe(listener: (detail: TTSProviderStatusDetail) => void): () => void {
    this.statusListeners.add(listener);
    listener(this.getStatusDetail());
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  onStatusChange(
    listener: (detail: TTSProviderStatusDetail) => void,
  ): () => void {
    return this.subscribe(listener);
  }

  onProgress(listener: (progress: TTSInitProgress) => void): () => void {
    this.progressListeners.add(listener);
    return () => {
      this.progressListeners.delete(listener);
    };
  }

  private emitStatus(): void {
    const detail = this.getStatusDetail();
    this.statusListeners.forEach((fn) => fn(detail));
  }

  private emitProgress(progress: TTSInitProgress): void {
    this.progressListeners.forEach((fn) => fn(progress));
  }

  async checkAvailability(): Promise<TTSAvailabilityCheckResult> {
    try {
      const ids = await piper.stored();
      ids.forEach((id) => this.storedVoices.add(id));
      if (ids.length > 0) {
        this.status = 'ready';
        this.lifecycleState = 'ready';
        this.emitStatus();
      }
      return {
        providerId: this.id,
        available: true,
        status: this.status,
        message:
          ids.length > 0
            ? `Piper disponible con ${ids.length} modelo(s) en caché.`
            : 'Piper listo para descargar modelos bajo demanda.',
      };
    } catch (err) {
      return {
        providerId: this.id,
        available: false,
        status: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'No se pudo verificar el almacenamiento OPFS de Piper.',
      };
    }
  }

  async initialize(options?: TTSInitOptions): Promise<void> {
    if (this.initPromise) return this.initPromise;
    this.initPromise = (async () => {
      try {
        this.status = 'initializing';
        this.lifecycleState = 'downloading';
        this.lastError = null;
        this.emitStatus();

        const defaultVoice: VoiceId = 'es_MX-claude-high';
        if (!this.storedVoices.has(defaultVoice)) {
          await piper.download(defaultVoice, (p) => {
            const pct =
              p.total > 0 ? Math.round((p.loaded / p.total) * 100) : 0;
            const prog: TTSInitProgress = {
              providerId: this.id,
              phase: 'downloading',
              progress: pct,
              loadedBytes: p.loaded,
              totalBytes: p.total,
              message: `Descargando ${defaultVoice} (${pct}%)…`,
            };
            options?.onProgress?.(prog);
            this.emitProgress(prog);
          });
          this.storedVoices.add(defaultVoice);
        }

        this.status = 'ready';
        this.lifecycleState = 'ready';
        this.emitStatus();
      } catch (err) {
        this.status = 'error';
        this.lifecycleState = 'error';
        this.lastError =
          err instanceof Error ? err.message : 'Error al inicializar Piper TTS';
        this.emitStatus();
        throw err;
      } finally {
        this.initPromise = null;
      }
    })();
    return this.initPromise;
  }

  async listModels(): Promise<TTSModelDescriptor[]> {
    return PIPER_CURATED_VOICES.map((v) => ({
      id: v.id,
      providerId: this.id,
      name: v.name,
      language: v.language,
      status: this.storedVoices.has(v.id) ? 'ready' : 'not_installed',
      sizeBytes: 0,
      license: PIPER_LICENSE,
      isLocal: true,
    }));
  }

  getVoices(): TTSVoice[] {
    return PIPER_CURATED_VOICES;
  }

  async listVoices(): Promise<TTSVoice[]> {
    return PIPER_CURATED_VOICES;
  }

  async refreshCatalog(): Promise<TTSCatalogRefreshResult> {
    return {
      providerId: this.id,
      voices: PIPER_CURATED_VOICES,
      models: await this.listModels(),
      refreshedAt: Date.now(),
    };
  }

  getParameterSpecs(): TTSParameterSpec[] {
    return [];
  }

  async synthesize(request: TTSSynthesisRequest): Promise<TTSSynthesisResult> {
    const voiceId = (request.voiceId || 'es_MX-claude-high') as VoiceId;
    const text = (request.text || '').trim();
    if (!text) {
      throw new Error('El texto para sintetizar está vacío.');
    }

    if (!this.storedVoices.has(voiceId)) {
      this.status = 'initializing';
      this.lifecycleState = 'downloading';
      this.emitStatus();
      await piper.download(voiceId, (p) => {
        const pct = p.total > 0 ? Math.round((p.loaded / p.total) * 100) : 0;
        this.emitProgress({
          providerId: this.id,
          phase: 'downloading',
          progress: pct,
          loadedBytes: p.loaded,
          totalBytes: p.total,
          message: `Descargando voz ${voiceId} (${pct}%)…`,
        });
      });
      this.storedVoices.add(voiceId);
      this.status = 'ready';
      this.lifecycleState = 'ready';
      this.emitStatus();
    }

    const wavBlob = await piper.predict({
      text,
      voiceId,
    });

    const audioBuffer = await decodeWavBlobToAudioBuffer(
      wavBlob,
      request.audioContext,
    );

    return {
      audioBuffer,
      sampleRate: audioBuffer.sampleRate,
      durationSec: audioBuffer.duration,
      providerId: this.id,
      voiceId,
      modelId: voiceId,
    };
  }

  async dispose(): Promise<void> {
    this.statusListeners.clear();
    this.progressListeners.clear();
  }
}
