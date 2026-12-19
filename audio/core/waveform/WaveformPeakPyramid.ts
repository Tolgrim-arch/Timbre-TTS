import { AudioAsset } from '../AudioAsset';

/**
 * Power-of-two hierarchical mipmap bucket sizes (samples per bucket).
 * Level 0 scans raw immutable PCM once; each coarser level reduces 4 child buckets
 * in O(N/bucketSize) without ever inventing, smoothing away peaks, or copying full PCM.
 */
export const PYRAMID_BUCKET_SIZES = [64, 256, 1024, 4096, 16384] as const;

export interface WaveformPyramidLevel {
  readonly bucketSize: number;
  readonly bucketCount: number;
  readonly min: Float32Array;
  readonly max: Float32Array;
  readonly rms: Float32Array;
}

export interface PeakSampleSummary {
  min: number;
  max: number;
  rms: number;
}

/**
 * Multi-resolution hierarchical peak & RMS pyramid built strictly from real immutable PCM.
 *
 * - Provides O(1) / O(few buckets) peak + RMS lookups at any zoom level so panning and
 *   zooming stay rock-solid at 60 FPS even on multi-minute recordings.
 * - Switches seamlessly to exact individual sample-level lookups when zoomed in to
 *   `<= 2 samples/pixel`.
 * - Cached per `assetId` inside `AudioAnalyzer` and automatically disposed when the
 *   owning `AudioAsset` is released.
 */
export class WaveformPeakPyramid {
  readonly assetId: string;
  readonly sampleRate: number;
  readonly sampleLength: number;
  readonly durationSec: number;

  private monoSamples: Float32Array;
  private levels: WaveformPyramidLevel[];
  private disposed = false;

  constructor(asset: AudioAsset) {
    this.assetId = asset.id;
    this.sampleRate = asset.sampleRate;
    this.sampleLength = asset.length;
    this.durationSec = asset.durationSec;

    // Single mono reference for exact sample-level zoom & level-0 construction
    const pcm = asset.getMonoPreviewPcm();
    this.monoSamples = pcm;
    this.levels = this.buildLevels(pcm);
  }

  private buildLevels(pcm: Float32Array): WaveformPyramidLevel[] {
    const len = pcm.length;
    if (len === 0) return [];

    const built: WaveformPyramidLevel[] = [];

    // Level 0: direct scan of raw real PCM (64 samples per bucket)
    const baseSize = PYRAMID_BUCKET_SIZES[0];
    const baseCount = Math.max(1, Math.ceil(len / baseSize));
    const baseMin = new Float32Array(baseCount);
    const baseMax = new Float32Array(baseCount);
    const baseRms = new Float32Array(baseCount);

    for (let b = 0; b < baseCount; b++) {
      const start = b * baseSize;
      const end = Math.min(len, start + baseSize);
      let mn = 1;
      let mx = -1;
      let sumSq = 0;
      const count = end - start;
      for (let i = start; i < end; i++) {
        const s = pcm[i];
        if (s < mn) mn = s;
        if (s > mx) mx = s;
        sumSq += s * s;
      }
      if (count <= 0) {
        mn = 0;
        mx = 0;
      }
      baseMin[b] = mn;
      baseMax[b] = mx;
      baseRms[b] = count > 0 ? Math.sqrt(sumSq / count) : 0;
    }

    built.push({
      bucketSize: baseSize,
      bucketCount: baseCount,
      min: baseMin,
      max: baseMax,
      rms: baseRms,
    });

    // Coarser levels: exact hierarchical reduction from previous level (factor = 4)
    for (let lvlIdx = 1; lvlIdx < PYRAMID_BUCKET_SIZES.length; lvlIdx++) {
      const prev = built[lvlIdx - 1];
      const bucketSize = PYRAMID_BUCKET_SIZES[lvlIdx];
      const factor = Math.max(1, Math.round(bucketSize / prev.bucketSize));
      const count = Math.max(1, Math.ceil(prev.bucketCount / factor));
      const mnArr = new Float32Array(count);
      const mxArr = new Float32Array(count);
      const rmsArr = new Float32Array(count);

      for (let b = 0; b < count; b++) {
        const start = b * factor;
        const end = Math.min(prev.bucketCount, start + factor);
        let mn = 1;
        let mx = -1;
        let sumRmsSq = 0;
        const n = end - start;
        for (let i = start; i < end; i++) {
          const pMin = prev.min[i];
          const pMax = prev.max[i];
          const pRms = prev.rms[i];
          if (pMin < mn) mn = pMin;
          if (pMax > mx) mx = pMax;
          sumRmsSq += pRms * pRms;
        }
        if (n <= 0) {
          mn = 0;
          mx = 0;
        }
        mnArr[b] = mn;
        mxArr[b] = mx;
        rmsArr[b] = n > 0 ? Math.sqrt(sumRmsSq / n) : 0;
      }

      built.push({
        bucketSize,
        bucketCount: count,
        min: mnArr,
        max: mxArr,
        rms: rmsArr,
      });
    }

    return built;
  }

  getLevels(): readonly WaveformPyramidLevel[] {
    return this.levels;
  }

  /**
   * Returns `null` when `samplesPerPixel <= 2` (signaling exact sample-level polyline + dots),
   * or the coarsest pyramid level whose `bucketSize <= samplesPerPixel` so each pixel column
   * touches only a tiny constant number of buckets.
   */
  pickLevelForSamplesPerPixel(samplesPerPixel: number): WaveformPyramidLevel | null {
    if (this.disposed || this.levels.length === 0) return null;
    if (samplesPerPixel <= 2) return null;

    let chosen: WaveformPyramidLevel | null = null;
    for (let i = 0; i < this.levels.length; i++) {
      const lvl = this.levels[i];
      if (lvl.bucketSize <= samplesPerPixel) {
        chosen = lvl;
      } else {
        break;
      }
    }
    return chosen;
  }

  /**
   * Reads exact sample value at `sampleIndex` for sample-level zoom (`<= 2 samples/pixel`).
   */
  getSampleAt(sampleIndex: number): number {
    if (this.disposed || this.monoSamples.length === 0) return 0;
    const idx = Math.floor(sampleIndex);
    if (idx < 0 || idx >= this.monoSamples.length) return 0;
    return this.monoSamples[idx];
  }

  /**
   * Queries exact `[min, max, rms]` over `[startSample, endSample)` using the optimal
   * pyramid level (or direct raw PCM when the span is smaller than level 0's 64-sample bucket).
   */
  queryRangeSummary(
    startSample: number,
    endSample: number,
    preselectedLevel?: WaveformPyramidLevel | null,
  ): PeakSampleSummary {
    if (this.disposed || this.sampleLength === 0) {
      return { min: 0, max: 0, rms: 0 };
    }

    const s0 = Math.max(0, Math.min(this.sampleLength - 1, Math.floor(startSample)));
    const s1 = Math.max(s0 + 1, Math.min(this.sampleLength, Math.ceil(endSample)));
    const span = s1 - s0;

    // Direct raw PCM scan for fine zoom (< 64 samples per pixel column)
    if (span < PYRAMID_BUCKET_SIZES[0] || preselectedLevel === null) {
      let mn = 1;
      let mx = -1;
      let sumSq = 0;
      const pcm = this.monoSamples;
      for (let i = s0; i < s1; i++) {
        const v = pcm[i];
        if (v < mn) mn = v;
        if (v > mx) mx = v;
        sumSq += v * v;
      }
      return {
        min: mn,
        max: mx,
        rms: Math.sqrt(sumSq / Math.max(1, span)),
      };
    }

    const level =
      preselectedLevel ?? this.pickLevelForSamplesPerPixel(span);
    if (!level) {
      let mn = 1;
      let mx = -1;
      let sumSq = 0;
      const pcm = this.monoSamples;
      for (let i = s0; i < s1; i++) {
        const v = pcm[i];
        if (v < mn) mn = v;
        if (v > mx) mx = v;
        sumSq += v * v;
      }
      return {
        min: mn,
        max: mx,
        rms: Math.sqrt(sumSq / Math.max(1, span)),
      };
    }

    const b0 = Math.max(0, Math.floor(s0 / level.bucketSize));
    const b1 = Math.min(
      level.bucketCount,
      Math.max(b0 + 1, Math.ceil(s1 / level.bucketSize)),
    );
    let mn = 1;
    let mx = -1;
    let sumRmsSq = 0;
    const count = b1 - b0;
    for (let b = b0; b < b1; b++) {
      const lMin = level.min[b];
      const lMax = level.max[b];
      const lRms = level.rms[b];
      if (lMin < mn) mn = lMin;
      if (lMax > mx) mx = lMax;
      sumRmsSq += lRms * lRms;
    }
    if (count <= 0) return { min: 0, max: 0, rms: 0 };
    return {
      min: mn,
      max: mx,
      rms: Math.sqrt(sumRmsSq / count),
    };
  }

  /**
   * Returns approximate memory footprint in bytes of all pyramid levels + mono cache.
   */
  getByteSize(): number {
    if (this.disposed) return 0;
    let bytes = this.monoSamples.byteLength;
    for (const lvl of this.levels) {
      bytes += lvl.min.byteLength + lvl.max.byteLength + lvl.rms.byteLength;
    }
    return bytes;
  }

  isDisposed(): boolean {
    return this.disposed;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.monoSamples = new Float32Array(0);
    this.levels = [];
  }
}
