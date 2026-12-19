import {
  AudioAssetMetadata,
  AudioAssetOrigin,
  AudioClipEditSettings,
  clampNum,
} from './types';

export interface CreateAudioAssetOptions {
  id: string;
  name: string;
  origin: AudioAssetOrigin;
  sampleRate: number;
  channels: Float32Array[];
  createdAt?: number;
  metadata?: AudioAssetMetadata;
  editSettings?: Partial<AudioClipEditSettings>;
}

/**
 * Strictly non-destructive immutable audio container.
 *
 * Original PCM channel samples are defensively cloned on creation and NEVER
 * exposed directly by reference. All DSP, trims, fades, gains, and exports
 * operate non-destructively on copies or downstream Web Audio graphs.
 */
export class AudioAsset {
  readonly id: string;
  name: string;
  readonly origin: AudioAssetOrigin;
  readonly sampleRate: number;
  readonly numberOfChannels: number;
  readonly length: number;
  readonly durationSec: number;
  readonly createdAt: number;
  readonly byteSize: number;

  private originalChannels: readonly Float32Array[];
  private cachedMonoPreview: Float32Array | null = null;
  private readonly metadata: Readonly<AudioAssetMetadata>;
  private editSettings: AudioClipEditSettings;
  private disposed = false;

  constructor(options: CreateAudioAssetOptions) {
    const safeSampleRate = Math.max(
      8000,
      Math.round(Number(options.sampleRate) || 44100),
    );
    const inputChannels =
      options.channels.length > 0 ? options.channels : [new Float32Array(0)];
    const frameLength = inputChannels[0]?.length ?? 0;

    // Defensively clone every channel so external mutations can never alter original PCM
    const clonedChannels: Float32Array[] = inputChannels.map((ch) => {
      const copy = new Float32Array(frameLength);
      const copyLen = Math.min(frameLength, ch.length);
      for (let i = 0; i < copyLen; i++) {
        const s = ch[i];
        copy[i] = Number.isFinite(s) ? s : 0;
      }
      return copy;
    });

    this.id = options.id;
    this.name = options.name;
    this.origin = options.origin;
    this.sampleRate = safeSampleRate;
    this.numberOfChannels = clonedChannels.length;
    this.length = frameLength;
    this.durationSec = frameLength / safeSampleRate;
    this.createdAt = options.createdAt ?? Date.now();
    this.originalChannels = Object.freeze(clonedChannels);
    this.byteSize = clonedChannels.reduce((acc, ch) => acc + ch.byteLength, 0);

    const metaCopy: AudioAssetMetadata = {
      ...(options.metadata ?? {}),
      originalChannels:
        options.metadata?.originalChannels ?? clonedChannels.length,
      custom: options.metadata?.custom
        ? { ...options.metadata.custom }
        : undefined,
    };
    this.metadata = Object.freeze(metaCopy);

    const defaultTrimEnd = this.durationSec;
    this.editSettings = {
      trimStartSec: clampNum(
        options.editSettings?.trimStartSec ?? 0,
        0,
        defaultTrimEnd,
      ),
      trimEndSec: clampNum(
        options.editSettings?.trimEndSec ?? defaultTrimEnd,
        0,
        defaultTrimEnd,
      ),
      gainDb: clampNum(options.editSettings?.gainDb ?? 0, -24, 24),
      fadeInSec: clampNum(
        options.editSettings?.fadeInSec ?? 0,
        0,
        defaultTrimEnd,
      ),
      fadeOutSec: clampNum(
        options.editSettings?.fadeOutSec ?? 0,
        0,
        defaultTrimEnd,
      ),
    };
  }

  /**
   * Returns an isolated copy of the original immutable PCM for a channel.
   */
  getOriginalChannelCopy(channelIndex = 0): Float32Array {
    if (this.disposed || this.originalChannels.length === 0) {
      return new Float32Array(0);
    }
    const idx = Math.max(
      0,
      Math.min(this.originalChannels.length - 1, Math.floor(channelIndex)),
    );
    return new Float32Array(this.originalChannels[idx]);
  }

  /**
   * Returns fresh isolated copies of all original PCM channels.
   */
  getAllOriginalChannelsCopy(): Float32Array[] {
    if (this.disposed) return [];
    return this.originalChannels.map((ch) => new Float32Array(ch));
  }

  /**
   * Returns a safe copy of a mono mixdown of the original PCM for waveform/analysis previews.
   */
  getMonoPreviewPcm(): Float32Array {
    if (this.disposed || this.length === 0) {
      return new Float32Array(0);
    }
    if (!this.cachedMonoPreview) {
      if (this.originalChannels.length === 1) {
        this.cachedMonoPreview = new Float32Array(this.originalChannels[0]);
      } else {
        const mono = new Float32Array(this.length);
        const scale = 1 / this.originalChannels.length;
        for (let ch = 0; ch < this.originalChannels.length; ch++) {
          const data = this.originalChannels[ch];
          for (let i = 0; i < this.length; i++) {
            mono[i] += data[i] * scale;
          }
        }
        this.cachedMonoPreview = mono;
      }
    }
    return new Float32Array(this.cachedMonoPreview);
  }

  getOriginalMetadata(): Readonly<AudioAssetMetadata> {
    return this.metadata;
  }

  getEditSettings(): Readonly<AudioClipEditSettings> {
    return { ...this.editSettings };
  }

  updateEditSettings(
    patch: Partial<AudioClipEditSettings>,
  ): Readonly<AudioClipEditSettings> {
    const nextStart = clampNum(
      patch.trimStartSec ?? this.editSettings.trimStartSec,
      0,
      this.durationSec,
    );
    const nextEnd = clampNum(
      patch.trimEndSec ?? this.editSettings.trimEndSec,
      nextStart,
      this.durationSec,
    );
    const span = Math.max(0, nextEnd - nextStart);
    this.editSettings = {
      trimStartSec: nextStart,
      trimEndSec: nextEnd,
      gainDb: clampNum(patch.gainDb ?? this.editSettings.gainDb, -24, 24),
      fadeInSec: clampNum(
        patch.fadeInSec ?? this.editSettings.fadeInSec,
        0,
        span,
      ),
      fadeOutSec: clampNum(
        patch.fadeOutSec ?? this.editSettings.fadeOutSec,
        0,
        span,
      ),
    };
    return this.getEditSettings();
  }

  isDisposed(): boolean {
    return this.disposed;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.originalChannels = Object.freeze([]);
    this.cachedMonoPreview = null;
  }
}
