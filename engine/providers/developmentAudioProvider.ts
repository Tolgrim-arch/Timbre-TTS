import { getAudioCore } from '../../audio/core';
import {
  clearDevSamplesLocal,
  deleteDevSampleLocal,
  loadDevSamplesLocal,
  saveDevSampleLocal,
} from '../../studioStorage';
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
  TTSProviderError,
  TTSProviderKind,
  TTSProviderLifecycleState,
  TTSProviderStatus,
  TTSProviderStatusDetail,
  TTSSynthesisRequest,
  TTSSynthesisResult,
  TTSVoice,
} from '../ttsProvider';

export interface ImportedAudioSample {
  id: string;
  name: string;
  fileName: string;
  mimeType: string;
  formatLabel: string;
  fileSizeBytes: number;
  sampleRate: number;
  durationSec: number;
  originalChannels: number;
  pcm: Float32Array;
  peakDb: number;
  rmsDb: number;
  importedAt: number;
  persistedLocally: boolean;
}

export interface BatchImportResult {
  imported: ImportedAudioSample[];
  errors: { fileName: string; message: string }[];
}

function inferFormatLabel(fileName: string, mimeType: string): string {
  const extMatch = fileName.match(/\.([a-z0-9]+)$/i);
  if (extMatch && extMatch[1]) {
    return extMatch[1].toUpperCase();
  }
  const mime = mimeType.toLowerCase();
  if (mime.includes('wav')) return 'WAV';
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'MP3';
  if (mime.includes('ogg')) return 'OGG';
  if (mime.includes('flac')) return 'FLAC';
  if (mime.includes('mp4') || mime.includes('m4a') || mime.includes('aac')) {
    return 'M4A';
  }
  if (mime.includes('webm')) return 'WEBM';
  if (mime.includes('opus')) return 'OPUS';
  return 'AUDIO';
}

function stripExtension(fileName: string): string {
  const stripped = fileName.replace(/\.[^.]+$/, '').trim();
  return stripped || fileName;
}

function measurePcmDb(pcm: Float32Array): { peakDb: number; rmsDb: number } {
  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < pcm.length; i++) {
    const s = Number.isFinite(pcm[i]) ? pcm[i] : 0;
    const abs = Math.abs(s);
    if (abs > peak) peak = abs;
    sumSq += s * s;
  }
  const rms = Math.sqrt(sumSq / Math.max(1, pcm.length));
  const toDb = (lin: number) =>
    !Number.isFinite(lin) || lin <= 1e-6 ? -96 : 20 * Math.log10(lin);
  return { peakDb: toDb(peak), rmsDb: toDb(rms) };
}

function formatKhz(sr: number): string {
  if (sr === 44100) return '44,1 kHz';
  if (sr === 48000) return '48 kHz';
  if (sr === 24000) return '24 kHz';
  return `${(sr / 1000).toFixed(1).replace('.', ',')} kHz`;
}

/**
 * Local development & testing audio provider implementing the exact `TTSProvider`
 * contract.
 *
 * STRICT HONESTY POLICY:
 * - Explicitly labeled as a testing environment (`Entorno de pruebas · No genera voz desde texto`).
 * - NEVER fakes neural TTS or invents synthetic audio from text.
 * - Declares `canDownloadModels: false`, `canDeleteModels: false`, `canManageModels: false`,
 *   and `supportsConfig: false`.
 */
export class DevelopmentAudioProvider implements TTSProvider {
  readonly id = 'development_audio';
  readonly name = 'Development Audio Provider';
  readonly version = '1.0.0';
  readonly kind: TTSProviderKind = 'development_test';
  readonly subtitle = 'Entorno de pruebas · No genera voz desde texto';
  readonly description =
    'Entorno de desarrollo y pruebas locales sin descargas neuronales. Importa muestras de audio reales (WAV, MP3, OGG, FLAC, M4A, WebM, AAC) en PCM para probar DSP, preajustes, forma de onda, línea de tiempo y exportación WAV. No sintetiza voz a partir de texto.';
  readonly sampleRate = 44100;

  readonly capabilities: TTSProviderCapabilities = {
    isTestEnvironment: true,
    generatesSpeechFromText: false,
    usesImportedAudio: true,
    outputsPcmBuffer: true,
    supportsWavExport: true,
    supportsDspProcessing: true,
    supportsCancellation: true,
    requiresModelDownload: false,
    runsOffMainThread: false,
    supportsWebGPU: false,
    supportsStreaming: false,
    canConnect: true,
    canDisconnect: true,
    canCheckAvailability: true,
    canRefreshCatalog: true,
    canDownloadModels: false,
    canDeleteModels: false,
    canManageModels: false,
    supportsConfig: false,
  };

  readonly supportedParameters: TTSParameterSpec[] = [];

  private status: TTSProviderStatus = 'ready';
  private engineState: EngineAvailabilityState = 'available';
  private lastError: TTSProviderError | null = null;
  private lastAvailabilityCheck: TTSAvailabilityCheckResult | null = null;
  private samples: ImportedAudioSample[] = [];
  private listeners = new Set<(detail: TTSProviderStatusDetail) => void>();
  private jobCounter = 0;
  private hydrated = false;

  constructor() {
    void this.hydrateFromIndexedDb();
  }

  get supportedLanguages(): string[] {
    return ['es', 'local-pcm'];
  }

  getSupportedLanguages(): string[] {
    return ['Muestras locales (PCM)'];
  }

  getRuntimeVersion(): string | null {
    return 'Web Audio Decode (PCM Local)';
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

  private async hydrateFromIndexedDb(force = false): Promise<void> {
    if (this.hydrated && !force) return;
    this.hydrated = true;
    try {
      const stored = await loadDevSamplesLocal();
      if (stored.length === 0) return;
      const existingIds = new Set(this.samples.map((s) => s.id));
      let added = 0;
      for (const rec of stored) {
        if (existingIds.has(rec.id)) continue;
        const pcm = new Float32Array(rec.pcmBuffer.slice(0));
        if (pcm.length === 0) continue;
        const hydratedSample: ImportedAudioSample = {
          id: rec.id,
          name: rec.name,
          fileName: rec.fileName,
          mimeType: rec.mimeType,
          formatLabel: rec.formatLabel,
          fileSizeBytes: rec.fileSizeBytes,
          sampleRate: rec.sampleRate,
          durationSec: rec.durationSec || pcm.length / Math.max(1, rec.sampleRate),
          originalChannels: rec.originalChannels || 1,
          pcm,
          peakDb: rec.peakDb,
          rmsDb: rec.rmsDb,
          importedAt: rec.importedAt,
          persistedLocally: true,
        };
        this.registerSampleAsset(hydratedSample);
        this.samples.push(hydratedSample);
        added++;
      }
      if (added > 0) {
        this.emit();
      }
    } catch {
      // Ignore IndexedDB hydration errors cleanly
    }
  }

  getStatus(): TTSProviderStatus {
    return this.status;
  }

  getEngineState(): EngineAvailabilityState {
    return this.engineState;
  }

  getLifecycleState(): TTSProviderLifecycleState {
    if (this.status === 'error' || this.lastError) return 'error';
    return this.engineState === 'available' ? 'available' : 'disconnected';
  }

  getStatusDetail(): TTSProviderStatusDetail {
    const diagnostics = [
      'Entorno de pruebas · No genera voz desde texto.',
      this.engineState === 'available'
        ? `Biblioteca local activa: ${this.samples.length} muestra(s) PCM importada(s).`
        : 'Proveedor desconectado manualmente. Conéctalo para asignar o procesar muestras importadas.',
      'Formatos soportados: WAV, MP3, OGG, FLAC, M4A, WebM, AAC y cualquier formato decodificable por el navegador.',
    ];

    return {
      providerId: this.id,
      status: this.status,
      engineState: this.engineState,
      lifecycleState: this.getLifecycleState(),
      engineVersion: this.getRuntimeVersion(),
      backend:
        this.engineState === 'available'
          ? `Audio local PCM (${this.samples.length} muestra${this.samples.length === 1 ? '' : 's'})`
          : null,
      error: this.lastError,
      downloadProgress: null,
      loadedModelId: null,
      runsOffMainThread: false,
      isSynthesizing: false,
      synthesizingProgress: null,
      fallbackNotice:
        'Entorno de pruebas: utiliza archivos de audio locales importados en lugar de síntesis de texto a voz.',
      diagnostics,
      lastAvailabilityCheck: this.lastAvailabilityCheck,
      hasSpanishVoices: true,
      voicesVerified: true,
    };
  }

  listSamples(): ImportedAudioSample[] {
    return [...this.samples];
  }

  getSample(sampleId: string): ImportedAudioSample | undefined {
    return this.samples.find((s) => s.id === sampleId);
  }

  private getSampleAssetId(sampleId: string): string {
    return `dev_asset_${sampleId}`;
  }

  private registerSampleAsset(sample: ImportedAudioSample): string {
    const assetId = this.getSampleAssetId(sample.id);
    const audioCore = getAudioCore();
    if (!audioCore.buffers.getAsset(assetId)) {
      audioCore.buffers.registerPcm(sample.pcm, sample.sampleRate, {
        id: assetId,
        name: sample.fileName || sample.name,
        origin: 'imported',
        metadata: {
          sourceFileName: sample.fileName,
          formatLabel: sample.formatLabel,
          mimeType: sample.mimeType,
          fileSizeBytes: sample.fileSizeBytes,
          originalChannels: sample.originalChannels,
          providerLabel: this.name,
          voiceLabel: sample.name,
        },
      });
    }
    return assetId;
  }

  getVoices(): TTSVoice[] {
    return this.samples.map((s) => {
      const durStr = s.durationSec.toFixed(1).replace('.', ',');
      const assetId = this.registerSampleAsset(s);
      return {
        id: s.id,
        providerId: this.id,
        name: s.name,
        language: '',
        languageLabel: 'Muestra importada · Pruebas',
        languageGroup: 'es',
        accent: null,
        modelId: null,
        license: null,
        gender: undefined,
        style: `${s.formatLabel} · ${durStr} s · ${formatKhz(s.sampleRate)}`,
        category: 'Muestra importada · Pruebas',
        vocalCharacteristics: {
          style: `${s.formatLabel} · ${s.originalChannels} ch · ${formatKhz(s.sampleRate)}`,
        },
        tags: ['muestra-importada', 'pruebas', s.formatLabel.toLowerCase()],
        sampleAssetId: assetId,
        samplePhrase: s.fileName,
        isLocal: true,
        isNeural: false,
        isImportedSample: true,
        sampleMetadata: {
          fileName: s.fileName,
          formatLabel: s.formatLabel,
          mimeType: s.mimeType,
          fileSizeBytes: s.fileSizeBytes,
          sampleRate: s.sampleRate,
          durationSec: s.durationSec,
          originalChannels: s.originalChannels,
          importedAt: s.importedAt,
        },
        verified: true,
      };
    });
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
    const hasWebAudio =
      typeof window !== 'undefined' &&
      (typeof window.AudioContext !== 'undefined' ||
        typeof (window as unknown as { webkitAudioContext?: unknown })
          .webkitAudioContext !== 'undefined');
    const latencyMs = Math.max(1, Math.round(performance.now() - t0));

    const result: TTSAvailabilityCheckResult = {
      providerId: this.id,
      checkedAt: Date.now(),
      available: hasWebAudio && this.engineState === 'available',
      lifecycleState: this.getLifecycleState(),
      engineState: this.engineState,
      latencyMs,
      engineVersion: this.getRuntimeVersion() ?? undefined,
      summary: hasWebAudio
        ? this.engineState === 'available'
          ? `Entorno de pruebas listo · ${this.samples.length} muestra(s) local(es) en PCM.`
          : 'Decodificador Web Audio disponible (proveedor actualmente desconectado).'
        : 'Web Audio API no disponible para decodificar muestras.',
      details: [
        'No sintetiza voz desde texto (entorno de pruebas con audio importado).',
        `Muestras locales cargadas: ${this.samples.length}`,
      ],
    };
    this.lastAvailabilityCheck = result;
    this.emit();
    return result;
  }

  async refreshCatalog(): Promise<TTSCatalogRefreshResult> {
    await this.hydrateFromIndexedDb(true);
    this.emit();
    return {
      providerId: this.id,
      refreshedAt: Date.now(),
      modelsCount: 0,
      voicesCount: this.samples.length,
      languagesCount: this.getSupportedLanguages().length,
      summary: `Biblioteca de pruebas actualizada: ${this.samples.length} muestra(s) PCM importada(s).`,
    };
  }

  async importAudioFiles(
    files: FileList | File[],
  ): Promise<BatchImportResult> {
    const list = Array.from(files);
    const imported: ImportedAudioSample[] = [];
    const errors: { fileName: string; message: string }[] = [];

    if (list.length === 0) {
      return { imported, errors };
    }

    const audioCore = getAudioCore();
    if (!audioCore.buffers.ensureContext()) {
      const msg =
        'Web Audio API no está disponible en este navegador para decodificar audio.';
      for (const f of list) {
        errors.push({ fileName: f.name, message: msg });
      }
      return { imported, errors };
    }

    for (const file of list) {
      try {
        if (file.size <= 0) {
          errors.push({
            fileName: file.name,
            message: `El archivo «${file.name}» está vacío (0 bytes).`,
          });
          continue;
        }

        const rawBuffer = await file.arrayBuffer();
        let decoded;
        try {
          decoded = await audioCore.buffers.decodeArrayBuffer(rawBuffer, {
            register: false,
          });
        } catch {
          errors.push({
            fileName: file.name,
            message: `No se pudo decodificar «${file.name}». Comprueba que sea un archivo WAV, MP3, OGG, FLAC, M4A, WebM o AAC válido y no esté dañado.`,
          });
          continue;
        }

        const originalChannels = Math.max(1, decoded.numberOfChannels);
        const mono = decoded.monoPcm;
        if (mono.length <= 0) {
          errors.push({
            fileName: file.name,
            message: `El archivo «${file.name}» no contiene muestras PCM válidas.`,
          });
          continue;
        }

        const sampleRate = decoded.sampleRate || 44100;
        const durationSec = decoded.durationSec;
        const { peakDb, rmsDb } = measurePcmDb(mono);
        const formatLabel = inferFormatLabel(file.name, file.type);
        const id = `dev_sample_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const importedAt = Date.now();
        const name = stripExtension(file.name);

        const pcmCopyForDb = mono.slice().buffer;
        const persistedLocally = await saveDevSampleLocal({
          id,
          name,
          fileName: file.name,
          mimeType: file.type || 'audio/*',
          formatLabel,
          fileSizeBytes: file.size,
          sampleRate,
          durationSec,
          originalChannels,
          peakDb,
          rmsDb,
          importedAt,
          pcmBuffer: pcmCopyForDb,
        });

        const sample: ImportedAudioSample = {
          id,
          name,
          fileName: file.name,
          mimeType: file.type || 'audio/*',
          formatLabel,
          fileSizeBytes: file.size,
          sampleRate,
          durationSec,
          originalChannels,
          pcm: mono,
          peakDb,
          rmsDb,
          importedAt,
          persistedLocally,
        };

        this.registerSampleAsset(sample);
        this.samples.push(sample);
        imported.push(sample);
      } catch (err) {
        errors.push({
          fileName: file.name,
          message:
            err instanceof Error
              ? err.message
              : `Error inesperado al leer «${file.name}».`,
        });
      }
    }

    if (imported.length > 0) {
      this.lastError = null;
      this.emit();
    }

    return { imported, errors };
  }

  async renameSample(sampleId: string, nextName: string): Promise<boolean> {
    const clean = nextName.trim();
    if (!clean) return false;
    const sample = this.samples.find((s) => s.id === sampleId);
    if (!sample) return false;
    sample.name = clean;
    if (sample.persistedLocally) {
      await saveDevSampleLocal({
        id: sample.id,
        name: sample.name,
        fileName: sample.fileName,
        mimeType: sample.mimeType,
        formatLabel: sample.formatLabel,
        fileSizeBytes: sample.fileSizeBytes,
        sampleRate: sample.sampleRate,
        durationSec: sample.durationSec,
        originalChannels: sample.originalChannels,
        peakDb: sample.peakDb,
        rmsDb: sample.rmsDb,
        importedAt: sample.importedAt,
        pcmBuffer: sample.pcm.slice().buffer,
      });
    }
    this.emit();
    return true;
  }

  async removeSample(sampleId: string): Promise<boolean> {
    const idx = this.samples.findIndex((s) => s.id === sampleId);
    if (idx === -1) return false;
    this.samples.splice(idx, 1);
    getAudioCore().buffers.releaseAsset(this.getSampleAssetId(sampleId));
    await deleteDevSampleLocal(sampleId);
    this.emit();
    return true;
  }

  async clearAllSamples(): Promise<void> {
    const audioCore = getAudioCore();
    for (const s of this.samples) {
      audioCore.buffers.releaseAsset(this.getSampleAssetId(s.id));
    }
    this.samples = [];
    await clearDevSamplesLocal();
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

  async initialize(
    _options?: TTSInitOptions,
    onProgress?: (progress: TTSInitProgress) => void,
  ): Promise<void> {
    this.status = 'ready';
    this.engineState = 'available';
    this.lastError = null;
    onProgress?.({
      percent: 100,
      loadedBytes: 0,
      totalBytes: 0,
      activeFile: 'Development Audio Provider',
      statusText: 'Entorno de pruebas conectado (sin descargas)',
    });
    this.emit();
  }

  async synthesize(request: TTSSynthesisRequest): Promise<TTSSynthesisResult> {
    if (this.engineState !== 'available' || this.status !== 'ready') {
      throw new Error(
        'Motor desconectado: Development Audio Provider está desconectado. Conéctalo en Preferencias para cargar muestras importadas.',
      );
    }

    if (this.samples.length === 0) {
      throw new Error(
        'Development Audio Provider es un entorno de pruebas y no genera voz desde texto. Importa primero un archivo de audio local (.wav, .mp3, .ogg, .flac, .m4a).',
      );
    }

    const sample = request.voiceId
      ? this.samples.find((s) => s.id === request.voiceId)
      : this.samples[0];

    if (!sample) {
      throw new Error(
        'La muestra importada seleccionada ya no existe en la biblioteca local. Selecciona otra muestra o importa un archivo de audio (.wav, .mp3, .ogg).',
      );
    }

    const jobId = request.jobId || `dev_audio_${++this.jobCounter}`;
    return {
      mode: 'pcm',
      pcm: new Float32Array(sample.pcm),
      sampleRate: sample.sampleRate,
      durationSec: sample.durationSec,
      voiceId: sample.id,
      voiceName: sample.name,
      providerId: this.id,
      jobId,
      audioState: 'imported',
      origin: 'imported',
      isNeuralTts: false,
      sourceFileName: sample.fileName,
      metadata: {
        backendLabel: `Audio importado (${sample.formatLabel} · ${sample.originalChannels} ch)`,
        elapsedMs: 1,
        chunkCount: 1,
        formatLabel: sample.formatLabel,
        originalChannels: sample.originalChannels,
        fileSizeBytes: sample.fileSizeBytes,
      },
    };
  }

  cancel(_jobId?: string): void {
    // No asynchronous remote/worker synthesis to cancel
  }

  async dispose(): Promise<void> {
    this.status = 'uninitialized';
    this.engineState = 'disconnected';
    this.emit();
  }
}
