import { AudioAsset } from './AudioAsset';
import {
  AudioAssetMetadata,
  AudioAssetOrigin,
  AudioBufferMemoryStats,
  WorkletStatusState,
} from './types';
import { buildVoiceForgeDspWorkletSource } from './worklets/voiceForgeDspProcessor';

function inferFormatLabel(fileName: string, mimeType: string): string {
  const extMatch = fileName.match(/\.([a-z0-9]+)$/i);
  if (extMatch && extMatch[1]) {
    return extMatch[1].toUpperCase();
  }
  const mime = (mimeType || '').toLowerCase();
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

export interface DecodedAudioResult {
  audioBuffer: AudioBuffer;
  channels: Float32Array[];
  monoPcm: Float32Array;
  sampleRate: number;
  numberOfChannels: number;
  durationSec: number;
  asset?: AudioAsset;
}

/**
 * Single Shared `AudioContext` Owner & Non-Destructive Audio Asset / Buffer Manager.
 *
 * Responsibilities:
 * - Lazily instantiates and owns ONE single shared `AudioContext` for the entire app.
 * - Registers the genuine `AudioWorkletProcessor` (`voiceforge-dsp-processor`) once per
 *   `AudioContext` via Blob URL with automatic transparent fallback when unsupported.
 * - Decodes raw files and `ArrayBuffer`s through the shared context (zero duplicate contexts).
 * - Stores immutable `AudioAsset` instances and caches lazy `AudioBuffer` conversions.
 * - Tracks PCM memory consumption and supports explicit asset release and unused pruning.
 */
export class AudioBufferManager {
  private ctx: AudioContext | null = null;
  private workletState: WorkletStatusState = 'uninitialized';
  private workletDetail = 'Pendiente de inicialización de AudioContext';
  private workletLoadPromise: Promise<boolean> | null = null;

  private assets = new Map<string, AudioAsset>();
  private audioBufferCache = new Map<string, AudioBuffer>();
  private assetCounter = 0;
  private listeners = new Set<() => void>();

  private onAssetReleasedHook: ((assetId: string) => void) | null = null;

  setOnAssetReleasedHook(hook: ((assetId: string) => void) | null): void {
    this.onAssetReleasedHook = hook;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  /**
   * Lazily creates and returns the ONE shared `AudioContext` for VoiceForge Studio.
   */
  ensureContext(): AudioContext | null {
    if (this.ctx && this.ctx.state !== 'closed') {
      return this.ctx;
    }
    if (typeof window === 'undefined') return null;
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctor) {
      this.workletState = 'fallback';
      this.workletDetail = 'Web Audio API no disponible en este entorno';
      return null;
    }

    const ctx = new Ctor();
    this.ctx = ctx;
    this.workletState = 'uninitialized';
    this.workletDetail = 'Cargando módulo AudioWorklet...';
    this.workletLoadPromise = null;

    ctx.addEventListener?.('statechange', () => {
      this.emit();
    });

    // Kick off non-blocking AudioWorklet registration once for this shared context
    void this.ensureWorkletLoaded();
    this.emit();
    return ctx;
  }

  async resumeContext(): Promise<AudioContext | null> {
    const ctx = this.ensureContext();
    if (!ctx) return null;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // Autoplay policies may still require a direct user gesture
      }
    }
    this.emit();
    return ctx;
  }

  getContext(): AudioContext | null {
    if (this.ctx && this.ctx.state !== 'closed') {
      return this.ctx;
    }
    return null;
  }

  getContextState(): AudioContextState | 'uninitialized' {
    if (!this.ctx) return 'uninitialized';
    return this.ctx.state;
  }

  getSampleRate(): number {
    return this.ctx && this.ctx.state !== 'closed' ? this.ctx.sampleRate : 0;
  }

  getWorkletStatus(): { state: WorkletStatusState; detail: string } {
    return {
      state: this.workletState,
      detail: this.workletDetail,
    };
  }

  /**
   * Registers the genuine `voiceforge-dsp-processor` AudioWorklet once per AudioContext
   * using a clean Blob URL module. Automatically falls back if `audioWorklet` is unavailable
   * or blocked by browser security context (e.g., insecure origin).
   */
  async ensureWorkletLoaded(): Promise<boolean> {
    const ctx = this.ensureContext();
    if (!ctx) {
      this.workletState = 'fallback';
      this.workletDetail = 'Web Audio no disponible (respaldo)';
      return false;
    }
    if (this.workletState === 'active') return true;
    if (this.workletLoadPromise) return this.workletLoadPromise;

    const loadTask = (async (): Promise<boolean> => {
      if (
        typeof AudioWorkletNode === 'undefined' ||
        !ctx.audioWorklet ||
        typeof ctx.audioWorklet.addModule !== 'function' ||
        typeof Blob === 'undefined' ||
        typeof URL === 'undefined' ||
        typeof URL.createObjectURL !== 'function'
      ) {
        this.workletState = 'fallback';
        this.workletDetail =
          'AudioWorklet no soportado en este contexto; usando nodos Web Audio estándar';
        this.emit();
        return false;
      }

      const source = buildVoiceForgeDspWorkletSource();
      const blob = new Blob([source], { type: 'application/javascript' });
      const blobUrl = URL.createObjectURL(blob);
      try {
        await ctx.audioWorklet.addModule(blobUrl);
        this.workletState = 'active';
        this.workletDetail =
          'AudioWorklet activo (Puerta de ruido, De-esser, Limitador brickwall y telemetría 40 Hz)';
        this.emit();
        return true;
      } catch (err) {
        this.workletState = 'fallback';
        this.workletDetail = `Respaldo Web Audio (${
          err instanceof Error ? err.message : 'AudioWorklet bloqueado'
        })`;
        this.emit();
        return false;
      } finally {
        try {
          URL.revokeObjectURL(blobUrl);
        } catch {
          // Ignore revoke error
        }
      }
    })();

    this.workletLoadPromise = loadTask;
    return loadTask;
  }

  /**
   * Decodes any browser-supported audio `ArrayBuffer` (WAV, MP3, OGG, FLAC, M4A, WebM, AAC)
   * using the single shared `AudioContext`. Optionally registers an immutable `AudioAsset`.
   */
  async decodeArrayBuffer(
    arrayBuffer: ArrayBuffer,
    meta?: {
      id?: string;
      name?: string;
      origin?: AudioAssetOrigin;
      metadata?: AudioAssetMetadata;
      register?: boolean;
    },
  ): Promise<DecodedAudioResult> {
    const ctx = this.ensureContext();
    if (!ctx) {
      throw new Error(
        'Web Audio API no está disponible en este navegador para decodificar audio.',
      );
    }

    let decoded: AudioBuffer;
    try {
      decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    } catch {
      throw new Error(
        'No se pudo decodificar el búfer de audio. Verifica que el formato sea WAV, MP3, OGG, FLAC, M4A, WebM o AAC válido.',
      );
    }

    const numChannels = Math.max(1, decoded.numberOfChannels);
    const length = decoded.length;
    if (length <= 0) {
      throw new Error('El audio decodificado no contiene muestras PCM válidas.');
    }

    const channels: Float32Array[] = [];
    for (let ch = 0; ch < numChannels; ch++) {
      channels.push(new Float32Array(decoded.getChannelData(ch)));
    }

    const monoPcm = new Float32Array(length);
    if (numChannels === 1) {
      monoPcm.set(channels[0]);
    } else {
      const scale = 1 / numChannels;
      for (let ch = 0; ch < numChannels; ch++) {
        const chData = channels[ch];
        for (let i = 0; i < length; i++) {
          monoPcm[i] += chData[i] * scale;
        }
      }
    }

    const sampleRate = decoded.sampleRate || 44100;
    const durationSec = length / sampleRate;

    let asset: AudioAsset | undefined;
    if (meta?.register) {
      asset = this.registerPcm(channels, sampleRate, {
        id: meta.id,
        name: meta.name || 'Audio decodificado',
        origin: meta.origin ?? 'imported',
        metadata: {
          ...(meta.metadata ?? {}),
          originalChannels: numChannels,
        },
      });
      this.audioBufferCache.set(asset.id, decoded);
    }

    return {
      audioBuffer: decoded,
      channels,
      monoPcm,
      sampleRate,
      numberOfChannels: numChannels,
      durationSec,
      asset,
    };
  }

  /**
   * Imports a local `File` directly into an immutable `AudioAsset` using the shared `AudioContext`.
   */
  async importFromFile(
    file: File,
    options?: {
      id?: string;
      name?: string;
      metadata?: AudioAssetMetadata;
    },
  ): Promise<AudioAsset> {
    if (file.size <= 0) {
      throw new Error(`El archivo «${file.name}» está vacío (0 bytes).`);
    }
    const rawBuffer = await file.arrayBuffer();
    const formatLabel = inferFormatLabel(file.name, file.type);
    const decoded = await this.decodeArrayBuffer(rawBuffer, {
      id: options?.id,
      name: options?.name ?? stripExtension(file.name),
      origin: 'imported',
      register: true,
      metadata: {
        sourceFileName: file.name,
        formatLabel,
        mimeType: file.type || 'audio/*',
        fileSizeBytes: file.size,
        ...(options?.metadata ?? {}),
      },
    });
    if (!decoded.asset) {
      throw new Error(`No se pudo registrar el recurso para «${file.name}».`);
    }
    return decoded.asset;
  }

  /**
   * Registers raw PCM (`Float32Array` or `Float32Array[]`) as an immutable `AudioAsset`.
   * Works identically for imported audio and TTS-generated audio.
   */
  registerPcm(
    channels: Float32Array | Float32Array[],
    sampleRate: number,
    meta: {
      id?: string;
      name: string;
      origin: AudioAssetOrigin;
      metadata?: AudioAssetMetadata;
    },
  ): AudioAsset {
    const id =
      meta.id?.trim() ||
      `asset_${Date.now()}_${++this.assetCounter}_${Math.random().toString(36).slice(2, 6)}`;

    // If replacing an asset with the same ID, cleanly release the old one first
    if (this.assets.has(id)) {
      this.releaseAsset(id);
    }

    const channelList = Array.isArray(channels) ? channels : [channels];
    const asset = new AudioAsset({
      id,
      name: meta.name,
      origin: meta.origin,
      sampleRate,
      channels: channelList,
      metadata: meta.metadata,
    });

    this.assets.set(id, asset);
    this.emit();
    return asset;
  }

  getAsset(assetId: string): AudioAsset | undefined {
    return this.assets.get(assetId);
  }

  listAssets(): AudioAsset[] {
    return Array.from(this.assets.values());
  }

  /**
   * Lazily builds and caches a Web Audio `AudioBuffer` from an immutable `AudioAsset`.
   */
  getAudioBuffer(assetId: string): AudioBuffer | null {
    const asset = this.assets.get(assetId);
    if (!asset || asset.isDisposed() || asset.length === 0) return null;

    const cached = this.audioBufferCache.get(assetId);
    if (cached) return cached;

    const ctx = this.ensureContext();
    if (!ctx) return null;

    const buf = ctx.createBuffer(
      asset.numberOfChannels,
      asset.length,
      asset.sampleRate,
    );
    for (let ch = 0; ch < asset.numberOfChannels; ch++) {
      buf.getChannelData(ch).set(asset.getOriginalChannelCopy(ch));
    }
    this.audioBufferCache.set(assetId, buf);
    this.emit();
    return buf;
  }

  getMemoryStats(): AudioBufferMemoryStats {
    let totalPcmBytes = 0;
    for (const asset of this.assets.values()) {
      totalPcmBytes += asset.byteSize;
    }
    // Account for cached AudioBuffers held in Web Audio memory as well
    for (const buf of this.audioBufferCache.values()) {
      totalPcmBytes += buf.length * buf.numberOfChannels * 4;
    }
    return {
      assetCount: this.assets.size,
      cachedAudioBufferCount: this.audioBufferCache.size,
      totalPcmBytes,
      totalPcmMb: totalPcmBytes / (1024 * 1024),
    };
  }

  releaseAsset(assetId: string): boolean {
    const asset = this.assets.get(assetId);
    const hadBuffer = this.audioBufferCache.delete(assetId);
    if (asset) {
      asset.dispose();
      this.assets.delete(assetId);
    }
    if (asset || hadBuffer) {
      this.onAssetReleasedHook?.(assetId);
      this.emit();
      return true;
    }
    return false;
  }

  /**
   * Releases all cached `AudioAsset`s and `AudioBuffer`s whose IDs are NOT in `activeIds`.
   */
  pruneUnused(activeIds: Iterable<string>): {
    releasedCount: number;
    freedBytes: number;
  } {
    const keepSet = new Set<string>(activeIds);
    let releasedCount = 0;
    let freedBytes = 0;

    for (const [id, asset] of Array.from(this.assets.entries())) {
      if (keepSet.has(id)) continue;
      freedBytes += asset.byteSize;
      const buf = this.audioBufferCache.get(id);
      if (buf) {
        freedBytes += buf.length * buf.numberOfChannels * 4;
        this.audioBufferCache.delete(id);
      }
      asset.dispose();
      this.assets.delete(id);
      this.onAssetReleasedHook?.(id);
      releasedCount++;
    }

    // Also drop any orphaned AudioBuffers not backed by an active asset
    for (const [id, buf] of Array.from(this.audioBufferCache.entries())) {
      if (keepSet.has(id) && this.assets.has(id)) continue;
      freedBytes += buf.length * buf.numberOfChannels * 4;
      this.audioBufferCache.delete(id);
    }

    if (releasedCount > 0 || freedBytes > 0) {
      this.emit();
    }
    return { releasedCount, freedBytes };
  }

  async dispose(): Promise<void> {
    for (const [id, asset] of Array.from(this.assets.entries())) {
      asset.dispose();
      this.onAssetReleasedHook?.(id);
    }
    this.assets.clear();
    this.audioBufferCache.clear();
    this.workletLoadPromise = null;
    this.workletState = 'uninitialized';

    if (this.ctx) {
      const ctxToClose = this.ctx;
      this.ctx = null;
      if (ctxToClose.state !== 'closed') {
        try {
          await ctxToClose.close();
        } catch {
          // Ignore close errors
        }
      }
    }
    this.emit();
  }
}
