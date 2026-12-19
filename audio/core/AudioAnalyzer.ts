import { AudioAsset } from './AudioAsset';
import { DSP_CONSTANTS } from './dsp/dspAlgorithms';
import { WaveformPeakPyramid } from './waveform/WaveformPeakPyramid';
import { EffectsChainLiveTelemetry } from './effects/effectTypes';
import {
  LiveAudioMetrics,
  OfflineAudioAnalysis,
  WorkletMeterTelemetry,
  clampNum,
  linearToDb,
} from './types';

export type FftSizeOption = 1024 | 2048 | 4096;
export type AnalyzerTapMode = 'post' | 'pre';

export interface RealTimeMonitorSnapshot {
  /** Pre-FX (Entrada) Peak & RMS dBFS + 1.5s Peak-Hold */
  inputPeakDb: number;
  inputRmsDb: number;
  inputPeakHoldDb: number;
  /** Post-FX (Salida) Peak & RMS dBFS + 1.5s Peak-Hold */
  outputPeakDb: number;
  outputRmsDb: number;
  outputPeakHoldDb: number;
  /** Latched clipping indicator (>= -0.05 dBFS / |sample| >= 0.99426) */
  clipLatched: boolean;
  totalClippedSamples: number;
  isCurrentlyClipping: boolean;
  /** Live Gain Reduction telemetry (all values <= 0 dB) */
  compressorGrDb: number;
  limiterGrDb: number;
  deEsserGrDb: number;
  noiseGateGrDb: number;
  noiseGateOpen: boolean;
  totalGrDb: number;
  maxGrHoldDb: number;
  /** Active meter source & FFT configuration */
  source: 'worklet' | 'analyser' | 'idle';
  fftSize: FftSizeOption;
  smoothing: number;
}

function extractMonoAndInfo(
  source: AudioAsset | AudioBuffer | Float32Array,
  sampleRateOverride?: number,
): {
  pcm: Float32Array;
  sampleRate: number;
  numberOfChannels: number;
  cacheKeyPrefix: string | null;
} {
  if (source instanceof AudioAsset) {
    return {
      pcm: source.getMonoPreviewPcm(),
      sampleRate: source.sampleRate,
      numberOfChannels: source.numberOfChannels,
      cacheKeyPrefix: `asset:${source.id}`,
    };
  }
  if (source instanceof Float32Array) {
    return {
      pcm: source,
      sampleRate: Math.max(8000, sampleRateOverride ?? 44100),
      numberOfChannels: 1,
      cacheKeyPrefix: null,
    };
  }
  // AudioBuffer
  const channels = Math.max(1, source.numberOfChannels);
  const len = source.length;
  const mono = new Float32Array(len);
  if (channels === 1) {
    mono.set(source.getChannelData(0));
  } else {
    const scale = 1 / channels;
    for (let ch = 0; ch < channels; ch++) {
      const chData = source.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        mono[i] += chData[i] * scale;
      }
    }
  }
  return {
    pcm: mono,
    sampleRate: source.sampleRate || sampleRateOverride || 44100,
    numberOfChannels: channels,
    cacheKeyPrefix: null,
  };
}

/**
 * Dual-mode audio analyzer & real-time telemetry suite for VoiceForge Studio:
 * - Real-time (60 FPS on single shared AudioContext):
 *   - Pre-FX (Entrada) & Post-FX (Salida) real Peak dBFS + RMS dBFS with 1.5s peak-hold
 *   - Latched clipping detector (`>= -0.05 dBFS`, `|sample| >= 0.99426`) + clipped sample count
 *   - Selectable FFT resolution (`1024 / 2048 / 4096`), smoothing, and Pre-FX/Post-FX tap
 *   - Combined Gain Reduction tracking (Compressor + Limiter + De-esser + Noise Gate) + Max GR Hold
 * - Offline: exact PCM peak/RMS dBFS, clipping sample count, DC offset, active speech duration,
 *   and cached multi-resolution waveform peak buckets.
 */
export class AudioAnalyzer {
  private analyserNode: AnalyserNode | null = null;
  private inputAnalyserNode: AnalyserNode | null = null;

  private fftSize: FftSizeOption = 2048;
  private fftSmoothing = 0.76;

  private timeDomainScratch: Float32Array<ArrayBuffer> | null = null;
  private inputTimeDomainScratch: Float32Array<ArrayBuffer> | null = null;
  private frequencyScratch: Uint8Array<ArrayBuffer> | null = null;
  private floatFrequencyScratch: Float32Array<ArrayBuffer> | null = null;

  private lastWorkletTelemetry: WorkletMeterTelemetry | null = null;

  // Latched clipping & ballistic peak-hold state
  private clipLatched = false;
  private totalClippedSamples = 0;
  private inputPeakHoldDb = -96;
  private inputPeakHoldTimeMs = 0;
  private outputPeakHoldDb = -96;
  private outputPeakHoldTimeMs = 0;
  private maxGrHoldDb = 0;
  private maxGrHoldTimeMs = 0;

  private peakCache = new Map<string, Float32Array>();
  private readonly maxPeakCacheEntries = 64;
  private pyramidCache = new Map<string, WaveformPeakPyramid>();

  private configureAnalyserNode(node: AnalyserNode): void {
    try {
      node.fftSize = this.fftSize;
      node.smoothingTimeConstant = this.fftSmoothing;
      node.minDecibels = -90;
      node.maxDecibels = 0;
    } catch {
      // Ignore configuration edge errors
    }
  }

  private allocateScratchBuffers(): void {
    const activeNode = this.analyserNode ?? this.inputAnalyserNode;
    if (!activeNode) {
      this.timeDomainScratch = null;
      this.inputTimeDomainScratch = null;
      this.frequencyScratch = null;
      this.floatFrequencyScratch = null;
      return;
    }
    const fftN = activeNode.fftSize;
    const bins = activeNode.frequencyBinCount;
    this.timeDomainScratch = new Float32Array(new ArrayBuffer(fftN * 4));
    this.inputTimeDomainScratch = new Float32Array(new ArrayBuffer(fftN * 4));
    this.frequencyScratch = new Uint8Array(new ArrayBuffer(bins));
    this.floatFrequencyScratch = new Float32Array(new ArrayBuffer(bins * 4));
  }

  attachAnalyser(node: AnalyserNode | null): void {
    this.analyserNode = node;
    if (node) {
      this.configureAnalyserNode(node);
    }
    this.allocateScratchBuffers();
  }

  attachInputAnalyser(node: AnalyserNode | null): void {
    this.inputAnalyserNode = node;
    if (node) {
      this.configureAnalyserNode(node);
    }
    this.allocateScratchBuffers();
  }

  setFftSize(size: FftSizeOption): void {
    if (size !== 1024 && size !== 2048 && size !== 4096) return;
    if (this.fftSize === size) return;
    this.fftSize = size;
    if (this.analyserNode) this.configureAnalyserNode(this.analyserNode);
    if (this.inputAnalyserNode) {
      this.configureAnalyserNode(this.inputAnalyserNode);
    }
    this.allocateScratchBuffers();
  }

  getFftSize(): FftSizeOption {
    return this.fftSize;
  }

  setFftSmoothing(value: number): void {
    const safe = clampNum(value, 0.05, 0.95);
    this.fftSmoothing = safe;
    if (this.analyserNode) this.analyserNode.smoothingTimeConstant = safe;
    if (this.inputAnalyserNode) {
      this.inputAnalyserNode.smoothingTimeConstant = safe;
    }
  }

  getFftSmoothing(): number {
    return this.fftSmoothing;
  }

  ingestWorkletTelemetry(msg: {
    peakLinear: number;
    rmsLinear: number;
    clippedSamples: number;
  }): void {
    const peakLinear = Number.isFinite(msg.peakLinear)
      ? Math.max(0, msg.peakLinear)
      : 0;
    const rmsLinear = Number.isFinite(msg.rmsLinear)
      ? Math.max(0, msg.rmsLinear)
      : 0;
    const clippedSamples = Math.max(0, Math.floor(msg.clippedSamples || 0));
    const peakDb = linearToDb(peakLinear);
    const isClip =
      clippedSamples > 0 ||
      peakLinear >= DSP_CONSTANTS.CLIP_THRESHOLD_LINEAR ||
      peakDb >= DSP_CONSTANTS.CLIP_THRESHOLD_DB;

    if (isClip) {
      this.clipLatched = true;
      this.totalClippedSamples += Math.max(1, clippedSamples);
    }

    this.lastWorkletTelemetry = {
      peakLinear,
      rmsLinear,
      peakDb,
      rmsDb: linearToDb(rmsLinear),
      clippedSamples,
      isClipping: isClip,
      timestampMs: performance.now(),
    };
  }

  resetClipLatch(): void {
    this.clipLatched = false;
    this.totalClippedSamples = 0;
  }

  resetPeakHolds(): void {
    this.inputPeakHoldDb = -96;
    this.inputPeakHoldTimeMs = 0;
    this.outputPeakHoldDb = -96;
    this.outputPeakHoldTimeMs = 0;
    this.maxGrHoldDb = 0;
    this.maxGrHoldTimeMs = 0;
  }

  resetLiveMetrics(clearClip = false): void {
    this.lastWorkletTelemetry = null;
    if (clearClip) {
      this.resetClipLatch();
      this.resetPeakHolds();
    }
  }

  /**
   * Reads real-time Post-FX Peak dBFS, RMS dBFS, and clipping flag.
   * Prefers sample-accurate `AudioWorklet` telemetry when fresh (< 180 ms),
   * falling back seamlessly to `AnalyserNode` time-domain measurement.
   */
  getLiveMetrics(): LiveAudioMetrics {
    const now = performance.now();
    if (
      this.lastWorkletTelemetry &&
      now - this.lastWorkletTelemetry.timestampMs <= 180
    ) {
      return {
        peakLinear: this.lastWorkletTelemetry.peakLinear,
        peakDb: this.lastWorkletTelemetry.peakDb,
        rmsLinear: this.lastWorkletTelemetry.rmsLinear,
        rmsDb: this.lastWorkletTelemetry.rmsDb,
        isClipping: this.lastWorkletTelemetry.isClipping,
        clippedSamples: this.lastWorkletTelemetry.clippedSamples,
        source: 'worklet',
      };
    }

    if (this.analyserNode && this.timeDomainScratch) {
      if (this.timeDomainScratch.length !== this.analyserNode.fftSize) {
        this.allocateScratchBuffers();
      }
      const scratch = this.timeDomainScratch!;
      this.analyserNode.getFloatTimeDomainData(scratch);
      let peak = 0;
      let sumSq = 0;
      let clipped = 0;
      const len = scratch.length;
      for (let i = 0; i < len; i++) {
        const s = scratch[i];
        const a = Math.abs(s);
        if (a > peak) peak = a;
        if (a >= DSP_CONSTANTS.CLIP_THRESHOLD_LINEAR) clipped++;
        sumSq += s * s;
      }
      const rms = Math.sqrt(sumSq / Math.max(1, len));
      const peakDb = linearToDb(peak);
      const isClip =
        clipped > 0 ||
        peak >= DSP_CONSTANTS.CLIP_THRESHOLD_LINEAR ||
        peakDb >= DSP_CONSTANTS.CLIP_THRESHOLD_DB;
      if (isClip) {
        this.clipLatched = true;
        this.totalClippedSamples += Math.max(1, clipped);
      }
      return {
        peakLinear: peak,
        peakDb,
        rmsLinear: rms,
        rmsDb: linearToDb(rms),
        isClipping: isClip,
        clippedSamples: clipped,
        source: 'analyser',
      };
    }

    return {
      peakLinear: 0,
      peakDb: -96,
      rmsLinear: 0,
      rmsDb: -96,
      isClipping: false,
      clippedSamples: 0,
      source: 'idle',
    };
  }

  /**
   * Computes a comprehensive 60 FPS monitoring snapshot combining:
   * - Pre-FX (Entrada) Peak & RMS + 1.5 s Peak-Hold
   * - Post-FX (Salida) Peak & RMS + 1.5 s Peak-Hold
   * - Latched Clipping LED & clipped sample counter
   * - Per-stage & combined Gain Reduction + Max GR Hold
   */
  getMonitorSnapshot(
    effectsTelemetry: EffectsChainLiveTelemetry,
    isPlaying: boolean,
  ): RealTimeMonitorSnapshot {
    const now = performance.now();
    const holdWindowMs = 1500;

    let inPeakDb = -96;
    let inRmsDb = -96;
    let outPeakDb = -96;
    let outRmsDb = -96;
    let isCurrentlyClipping = false;
    let source: 'worklet' | 'analyser' | 'idle' = 'idle';

    if (isPlaying) {
      // Pre-FX Input reading
      if (this.inputAnalyserNode && this.inputTimeDomainScratch) {
        if (
          this.inputTimeDomainScratch.length !== this.inputAnalyserNode.fftSize
        ) {
          this.allocateScratchBuffers();
        }
        const buf = this.inputTimeDomainScratch!;
        this.inputAnalyserNode.getFloatTimeDomainData(buf);
        let peak = 0;
        let sumSq = 0;
        for (let i = 0; i < buf.length; i++) {
          const s = buf[i];
          const a = Math.abs(s);
          if (a > peak) peak = a;
          sumSq += s * s;
        }
        inPeakDb = linearToDb(peak);
        inRmsDb = linearToDb(Math.sqrt(sumSq / Math.max(1, buf.length)));
      } else {
        inPeakDb = effectsTelemetry.inputPeakDb;
        inRmsDb = effectsTelemetry.inputRmsDb;
      }

      // Post-FX Output reading
      const liveOut = this.getLiveMetrics();
      outPeakDb = liveOut.peakDb;
      outRmsDb = liveOut.rmsDb;
      isCurrentlyClipping = liveOut.isClipping;
      source = liveOut.source;
    }

    // 1.5 s Peak-Hold with smooth decay afterward
    if (inPeakDb >= this.inputPeakHoldDb) {
      this.inputPeakHoldDb = inPeakDb;
      this.inputPeakHoldTimeMs = now;
    } else if (now - this.inputPeakHoldTimeMs > holdWindowMs) {
      this.inputPeakHoldDb = Math.max(inPeakDb, this.inputPeakHoldDb - 0.65);
    }

    if (outPeakDb >= this.outputPeakHoldDb) {
      this.outputPeakHoldDb = outPeakDb;
      this.outputPeakHoldTimeMs = now;
    } else if (now - this.outputPeakHoldTimeMs > holdWindowMs) {
      this.outputPeakHoldDb = Math.max(outPeakDb, this.outputPeakHoldDb - 0.65);
    }

    const compressorGrDb = isPlaying
      ? Math.min(0, effectsTelemetry.compressorReductionDb)
      : 0;
    const limiterGrDb = isPlaying
      ? Math.min(0, effectsTelemetry.limiterReductionDb)
      : 0;
    const deEsserGrDb = isPlaying
      ? Math.min(0, effectsTelemetry.deEsserReductionDb)
      : 0;
    const noiseGateGrDb = isPlaying
      ? Math.min(0, effectsTelemetry.noiseGateReductionDb)
      : 0;

    // Combined GR (sum of active dynamics stages capped at -48 dB)
    const totalGrDb = Math.max(
      -48,
      compressorGrDb + limiterGrDb + deEsserGrDb + noiseGateGrDb,
    );

    if (totalGrDb <= this.maxGrHoldDb) {
      this.maxGrHoldDb = totalGrDb;
      this.maxGrHoldTimeMs = now;
    } else if (now - this.maxGrHoldTimeMs > holdWindowMs) {
      this.maxGrHoldDb = Math.min(totalGrDb, this.maxGrHoldDb + 0.35);
    }

    return {
      inputPeakDb: inPeakDb,
      inputRmsDb: inRmsDb,
      inputPeakHoldDb: this.inputPeakHoldDb,
      outputPeakDb: outPeakDb,
      outputRmsDb: outRmsDb,
      outputPeakHoldDb: this.outputPeakHoldDb,
      clipLatched: this.clipLatched,
      totalClippedSamples: this.totalClippedSamples,
      isCurrentlyClipping,
      compressorGrDb,
      limiterGrDb,
      deEsserGrDb,
      noiseGateGrDb,
      noiseGateOpen: isPlaying ? effectsTelemetry.noiseGateOpen : true,
      totalGrDb,
      maxGrHoldDb: this.maxGrHoldDb,
      source,
      fftSize: this.fftSize,
      smoothing: this.fftSmoothing,
    };
  }

  /**
   * Returns current FFT frequency spectrum bins (0..255) from the selected tap (`post` or `pre`).
   */
  getFrequencyData(
    target?: Uint8Array<ArrayBuffer>,
    tap: AnalyzerTapMode = 'post',
  ): Uint8Array {
    const node =
      tap === 'pre' && this.inputAnalyserNode
        ? this.inputAnalyserNode
        : this.analyserNode;
    if (!node) {
      return target ?? new Uint8Array(0);
    }
    if (
      !this.frequencyScratch ||
      this.frequencyScratch.length !== node.frequencyBinCount
    ) {
      this.frequencyScratch = new Uint8Array(
        new ArrayBuffer(node.frequencyBinCount),
      );
    }
    const out =
      target && target.length === node.frequencyBinCount
        ? target
        : this.frequencyScratch;
    node.getByteFrequencyData(out);
    return out;
  }

  /**
   * Returns true calibrated dB FFT spectrum bins (`-90 dB` .. `0 dB`) from the selected tap.
   */
  getFloatFrequencyData(tap: AnalyzerTapMode = 'post'): Float32Array {
    const node =
      tap === 'pre' && this.inputAnalyserNode
        ? this.inputAnalyserNode
        : this.analyserNode;
    if (!node) return new Float32Array(0);
    if (
      !this.floatFrequencyScratch ||
      this.floatFrequencyScratch.length !== node.frequencyBinCount
    ) {
      this.floatFrequencyScratch = new Float32Array(
        new ArrayBuffer(node.frequencyBinCount * 4),
      );
    }
    node.getFloatFrequencyData(this.floatFrequencyScratch);
    return this.floatFrequencyScratch;
  }

  /**
   * Runs exact offline PCM analysis on any `AudioAsset`, `AudioBuffer`, or `Float32Array`.
   */
  analyze(
    source: AudioAsset | AudioBuffer | Float32Array,
    sampleRateOverride?: number,
  ): OfflineAudioAnalysis {
    const { pcm, sampleRate, numberOfChannels } = extractMonoAndInfo(
      source,
      sampleRateOverride,
    );
    const length = pcm.length;
    if (length === 0) {
      return {
        peakLinear: 0,
        peakDb: -96,
        rmsLinear: 0,
        rmsDb: -96,
        clippingSampleCount: 0,
        dcOffset: 0,
        activeSpeechDurationSec: 0,
        durationSec: 0,
        sampleRate,
        numberOfChannels,
        length: 0,
        hasNonFinite: false,
      };
    }

    let peak = 0;
    let sumSq = 0;
    let sum = 0;
    let clippingSampleCount = 0;
    let hasNonFinite = false;

    for (let i = 0; i < length; i++) {
      const s = pcm[i];
      if (!Number.isFinite(s)) {
        hasNonFinite = true;
        continue;
      }
      const a = Math.abs(s);
      if (a > peak) peak = a;
      if (a >= DSP_CONSTANTS.CLIP_THRESHOLD_LINEAR) clippingSampleCount++;
      sumSq += s * s;
      sum += s;
    }

    // Active speech duration: count 20 ms windows with RMS > -45 dBFS (~0.005623)
    const winLen = Math.max(1, Math.floor(sampleRate * 0.02));
    const speechThresh = 0.0056234;
    let activeWindows = 0;
    const totalWindows = Math.ceil(length / winLen);
    for (let w = 0; w < totalWindows; w++) {
      const start = w * winLen;
      const end = Math.min(length, start + winLen);
      let wSq = 0;
      for (let i = start; i < end; i++) {
        const s = Number.isFinite(pcm[i]) ? pcm[i] : 0;
        wSq += s * s;
      }
      const wRms = Math.sqrt(wSq / Math.max(1, end - start));
      if (wRms >= speechThresh) {
        activeWindows++;
      }
    }

    const rms = Math.sqrt(sumSq / length);
    const durationSec = length / Math.max(1, sampleRate);
    const activeSpeechDurationSec = Math.min(
      durationSec,
      activeWindows * (winLen / Math.max(1, sampleRate)),
    );

    return {
      peakLinear: peak,
      peakDb: linearToDb(peak),
      rmsLinear: rms,
      rmsDb: linearToDb(rms),
      clippingSampleCount,
      dcOffset: sum / length,
      activeSpeechDurationSec,
      durationSec,
      sampleRate,
      numberOfChannels,
      length,
      hasNonFinite,
    };
  }

  /**
   * Extracts interleaved `[min, max]` waveform peak buckets for Canvas 2D rendering,
   * with optional range slicing and automatic caching for `AudioAsset` instances.
   */
  extractWaveformPeaks(
    source: AudioAsset | AudioBuffer | Float32Array,
    bucketCount = 420,
    range?: { startRatio?: number; endRatio?: number },
  ): Float32Array {
    const startRatio = clampNum(range?.startRatio ?? 0, 0, 0.999);
    const endRatio = clampNum(range?.endRatio ?? 1, startRatio + 0.001, 1);

    const { pcm, cacheKeyPrefix } = extractMonoAndInfo(source);
    if (pcm.length === 0) {
      return new Float32Array(Math.max(32, bucketCount) * 2);
    }

    const cacheKey = cacheKeyPrefix
      ? `${cacheKeyPrefix}|${bucketCount}|${startRatio.toFixed(4)}|${endRatio.toFixed(4)}`
      : null;

    if (cacheKey && this.peakCache.has(cacheKey)) {
      return this.peakCache.get(cacheKey)!;
    }

    const startIdx = Math.floor(startRatio * pcm.length);
    const endIdx = Math.max(
      startIdx + 1,
      Math.min(pcm.length, Math.ceil(endRatio * pcm.length)),
    );
    const sliceLen = endIdx - startIdx;
    const count = Math.max(32, Math.min(bucketCount, sliceLen));
    const peaks = new Float32Array(count * 2);
    const step = sliceLen / count;

    for (let i = 0; i < count; i++) {
      const bStart = startIdx + Math.floor(i * step);
      const bEnd = Math.min(
        endIdx,
        Math.max(bStart + 1, startIdx + Math.floor((i + 1) * step)),
      );
      let min = 1;
      let max = -1;
      for (let j = bStart; j < bEnd; j++) {
        const s = pcm[j];
        if (s < min) min = s;
        if (s > max) max = s;
      }
      peaks[i * 2] = min;
      peaks[i * 2 + 1] = max;
    }

    if (cacheKey) {
      if (this.peakCache.size >= this.maxPeakCacheEntries) {
        const oldestKey = this.peakCache.keys().next().value;
        if (typeof oldestKey === 'string') {
          this.peakCache.delete(oldestKey);
        }
      }
      this.peakCache.set(cacheKey, peaks);
    }

    return peaks;
  }

  /**
   * Computes a normalized 60 Hz RMS envelope (0..1) for timelines, VU meters, and JSON export.
   */
  extractRmsEnvelope(
    source: AudioAsset | AudioBuffer | Float32Array,
    sampleRateOverride?: number,
    fps = 60,
  ): Float32Array {
    const { pcm, sampleRate } = extractMonoAndInfo(source, sampleRateOverride);
    const duration = pcm.length / Math.max(1, sampleRate);
    const frames = Math.max(1, Math.ceil(duration * fps));
    const env = new Float32Array(frames);
    const samplesPerFrame = Math.max(1, Math.floor(sampleRate / fps));

    for (let f = 0; f < frames; f++) {
      const start = f * samplesPerFrame;
      const end = Math.min(pcm.length, start + samplesPerFrame);
      let sumSq = 0;
      for (let i = start; i < end; i++) {
        const s = pcm[i];
        sumSq += s * s;
      }
      const rms = Math.sqrt(sumSq / Math.max(1, end - start));
      env[f] = Math.min(1, rms * 2.4);
    }

    return env;
  }

  /**
   * Returns (or lazily computes and caches) the genuine multi-resolution PCM
   * peak pyramid for an immutable `AudioAsset`. Automatically disposed when
   * `invalidateAssetCache(assetId)` is invoked on asset release.
   */
  getOrBuildPeakPyramid(asset: AudioAsset): WaveformPeakPyramid {
    const existing = this.pyramidCache.get(asset.id);
    if (existing && !existing.isDisposed() && existing.sampleLength === asset.length) {
      return existing;
    }
    if (existing) {
      existing.dispose();
      this.pyramidCache.delete(asset.id);
    }
    const built = new WaveformPeakPyramid(asset);
    this.pyramidCache.set(asset.id, built);
    return built;
  }

  invalidateAssetCache(assetId: string): void {
    const prefix = `asset:${assetId}|`;
    for (const key of Array.from(this.peakCache.keys())) {
      if (key.startsWith(prefix)) {
        this.peakCache.delete(key);
      }
    }
    const pyramid = this.pyramidCache.get(assetId);
    if (pyramid) {
      pyramid.dispose();
      this.pyramidCache.delete(assetId);
    }
  }

  clearCache(): void {
    this.peakCache.clear();
    for (const pyramid of this.pyramidCache.values()) {
      pyramid.dispose();
    }
    this.pyramidCache.clear();
  }
}
