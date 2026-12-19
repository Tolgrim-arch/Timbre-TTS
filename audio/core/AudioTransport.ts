import { AudioAnalyzer, RealTimeMonitorSnapshot } from './AudioAnalyzer';
import { AudioBufferManager } from './AudioBufferManager';
import { processTimePitchModulesPcm } from './AudioRenderer';
import { EffectsChain } from './EffectsChain';
import {
  AbSnapshotSlot,
  ChainParitySummary,
  buildChainParitySummary,
  smoothAudioParam,
} from './dsp/dspAlgorithms';
import {
  EMPTY_EFFECTS_TELEMETRY,
  EffectChainConfig,
  EffectsChainLiveTelemetry,
  createDefaultEffectChainConfig,
  getTimePitchSignature,
  legacyDspToEffectChainConfig,
} from './effects';
import {
  AudioDspParams,
  DEFAULT_AUDIO_DSP_PARAMS,
  PlaybackSelectionRange,
  TransportStateSnapshot,
  TransportStatus,
  clampNum,
  dbToLinear,
} from './types';
import {
  WaveformEditDocument,
  evaluateFadeGain,
  getDocumentDurationSec,
  getPlacedRegions,
} from './waveform/WaveformEditModel';

export interface TransportPlayOptions {
  assetId?: string;
  editDocument?: WaveformEditDocument | null;
  offsetSec?: number;
  loop?: boolean;
  selection?: PlaybackSelectionRange | null;
  dsp?: AudioDspParams;
  bypassDsp?: boolean;
  playbackRate?: number;
  preserveClipLatch?: boolean;
  onEnded?: () => void;
}

export interface TimelinePlaybackClip {
  id: string;
  assetId: string;
  editDocument?: WaveformEditDocument | null;
  startOffsetSec: number;
  pauseBeforeMs?: number;
  pauseAfterMs: number;
  dsp: AudioDspParams;
  bypassDsp?: boolean;
  playbackRate?: number;
}

export interface TimelinePlaybackOptions {
  onClipChange?: (clipId: string) => void;
  onEnded?: () => void;
}

/**
 * Centralized single-source PCM audio transport for VoiceForge Studio.
 *
 * - Routes ALL live PCM playback through ONE shared `AudioContext` (`AudioBufferManager`),
 *   modular dynamically-ordered `EffectsChain` (+ `AudioWorkletNode`s when active),
 *   master volume/mute `GainNode`, and live `AnalyserNode` (`AudioAnalyzer`).
 * - Executes genuine WSOLA time-stretching and WSOLA+Cubic Hermite pitch-shifting
 *   non-destructively via an isolated cached `AudioBuffer` keyed by `(assetId, timePitchSig)`
 *   so duration-independent pitch shifting and pitch-independent time stretching work
 *   identically in live playback and offline WAV export!
 * - Maintains strictly ONE active `AudioBufferSourceNode` at any time.
 */
export class AudioTransport {
  private readonly bufferManager: AudioBufferManager;
  private readonly analyzer: AudioAnalyzer;

  private effectsChain: EffectsChain | null = null;
  private masterGain: GainNode | null = null;
  private analyserNode: AnalyserNode | null = null;
  private graphCtx: AudioContext | null = null;
  private graphHasWorklet = false;

  private activeSource: AudioBufferSourceNode | null = null;
  private activeRegionNodes: Array<{
    source: AudioBufferSourceNode;
    gain: GainNode;
  }> = [];
  private activeBuffer: AudioBuffer | null = null;
  private activeEditDoc: WaveformEditDocument | null = null;
  private activeSourceTimeScale = 1.0;
  private sessionId = 0;

  // Bounded cache of non-destructive WSOLA / Pitch-Shift processed AudioBuffers
  private timePitchBufferCache = new Map<string, AudioBuffer>();
  private readonly maxTimePitchCacheEntries = 10;

  private status: TransportStatus = 'idle';
  private assetId: string | null = null;
  private durationSec = 0;
  private startOffsetSec = 0;
  private pausedOffsetSec = 0;
  private startedAtCtxTime = 0;
  private volume = 0.94;
  private muted = false;
  private loop = false;
  private selection: PlaybackSelectionRange | null = null;
  private playbackRate = 1.0;
  private currentDsp: AudioDspParams = { ...DEFAULT_AUDIO_DSP_PARAMS };
  private bypassDsp = false;
  private activeSnapshotSlot: AbSnapshotSlot = 'A';
  private activeTimePitchSig = 'identity';
  private wsolaSwapTimerId: number | null = null;

  // Timeline sequence state
  private isTimelineSequence = false;
  private activeTimelineClipId: string | null = null;
  private timelinePauseTimerId: number | null = null;

  private onEndedCb: (() => void) | null = null;
  private onBeforeStartHook: (() => void) | null = null;

  private rafId: number | null = null;
  private listeners = new Set<(state: TransportStateSnapshot) => void>();

  constructor(bufferManager: AudioBufferManager, analyzer: AudioAnalyzer) {
    this.bufferManager = bufferManager;
    this.analyzer = analyzer;
  }

  setOnBeforeStart(hook: (() => void) | null): void {
    this.onBeforeStartHook = hook;
  }

  subscribe(listener: (state: TransportStateSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snap = this.getState();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  private async ensureLiveGraph(): Promise<AudioContext | null> {
    const ctx = await this.bufferManager.resumeContext();
    if (!ctx) return null;

    const workletReady = await this.bufferManager.ensureWorkletLoaded();

    if (
      this.graphCtx !== ctx ||
      !this.effectsChain ||
      !this.masterGain ||
      !this.analyserNode ||
      (workletReady && !this.graphHasWorklet)
    ) {
      this.teardownLiveGraph();

      this.effectsChain = new EffectsChain(ctx, {
        useAudioWorklet: workletReady,
        onMeterTelemetry: (msg) => {
          this.analyzer.ingestWorkletTelemetry(msg);
        },
      });
      this.masterGain = ctx.createGain();
      this.analyserNode = ctx.createAnalyser();

      this.effectsChain.connect(this.masterGain);
      this.masterGain.connect(this.analyserNode);
      this.analyserNode.connect(ctx.destination);

      this.analyzer.attachAnalyser(this.analyserNode);
      this.analyzer.attachInputAnalyser(this.effectsChain.getInputAnalyser());
      this.graphCtx = ctx;
      this.graphHasWorklet = this.effectsChain.hasActiveWorklet();

      this.applyVolumeImmediate(ctx);
      this.effectsChain.updateParams(this.currentDsp, this.bypassDsp, true);
    }

    return ctx;
  }

  private teardownLiveGraph(): void {
    this.teardownActiveSource();
    if (this.effectsChain) {
      this.effectsChain.dispose();
      this.effectsChain = null;
    }
    if (this.masterGain) {
      try {
        this.masterGain.disconnect();
      } catch {
        // Ignore
      }
      this.masterGain = null;
    }
    if (this.analyserNode) {
      try {
        this.analyserNode.disconnect();
      } catch {
        // Ignore
      }
      this.analyserNode = null;
    }
    this.analyzer.attachAnalyser(null);
    this.analyzer.attachInputAnalyser(null);
    this.graphCtx = null;
    this.graphHasWorklet = false;
  }

  private cancelPendingWsolaSwap(): void {
    if (this.wsolaSwapTimerId !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.wsolaSwapTimerId);
      this.wsolaSwapTimerId = null;
    }
  }

  private teardownActiveSource(): void {
    this.cancelPendingWsolaSwap();
    if (this.timelinePauseTimerId !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.timelinePauseTimerId);
      this.timelinePauseTimerId = null;
    }
    if (this.activeSource) {
      try {
        this.activeSource.onended = null;
        this.activeSource.stop();
      } catch {
        // Ignore
      }
      try {
        this.activeSource.disconnect();
      } catch {
        // Ignore
      }
      this.activeSource = null;
    }
    if (this.activeRegionNodes.length > 0) {
      for (const pair of this.activeRegionNodes) {
        try {
          pair.source.onended = null;
          pair.source.stop();
        } catch {
          // Ignore
        }
        try {
          pair.source.disconnect();
        } catch {
          // Ignore
        }
        try {
          pair.gain.disconnect();
        } catch {
          // Ignore
        }
      }
      this.activeRegionNodes = [];
    }
  }

  private startClockLoop(): void {
    if (this.rafId !== null || typeof requestAnimationFrame === 'undefined') {
      return;
    }
    const tick = () => {
      if (this.status !== 'playing') {
        this.rafId = null;
        return;
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private stopClockLoop(): void {
    if (this.rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private applyVolumeImmediate(ctx: AudioContext): void {
    if (!this.masterGain) return;
    const target = this.muted ? 0 : this.volume;
    this.masterGain.gain.setValueAtTime(target, ctx.currentTime);
  }

  private getEffectiveRange(totalDur: number): { startSec: number; endSec: number } {
    if (!this.selection) {
      return { startSec: 0, endSec: totalDur };
    }
    const startSec = clampNum(this.selection.startSec, 0, totalDur);
    const endSec = clampNum(this.selection.endSec, startSec, totalDur);
    if (endSec - startSec < 0.03) {
      return { startSec: 0, endSec: totalDur };
    }
    return { startSec, endSec };
  }

  /**
   * Resolves either the original cached `AudioBuffer` or a non-destructively
   * WSOLA time-stretched / pitch-shifted `AudioBuffer` for `assetId`.
   */
  private getPreparedBufferForAsset(
    ctx: AudioContext,
    assetId: string,
    dsp: AudioDspParams,
    bypass: boolean,
  ): { buffer: AudioBuffer | null; timePitchSig: string } {
    const chain = dsp.effectChain
      ? dsp.effectChain
      : legacyDspToEffectChainConfig(dsp);
    const sig = getTimePitchSignature(chain, bypass);

    if (sig === 'identity' || sig === 'bypass') {
      return {
        buffer: this.bufferManager.getAudioBuffer(assetId),
        timePitchSig: sig,
      };
    }

    const cacheKey = `${assetId}|${sig}`;
    const cached = this.timePitchBufferCache.get(cacheKey);
    if (cached) {
      return { buffer: cached, timePitchSig: sig };
    }

    const asset = this.bufferManager.getAsset(assetId);
    if (!asset || asset.isDisposed() || asset.length === 0) {
      return { buffer: null, timePitchSig: sig };
    }

    const processedChannels = processTimePitchModulesPcm(
      asset.getAllOriginalChannelsCopy(),
      asset.sampleRate,
      chain,
      bypass,
    );
    const outLen = processedChannels[0]?.length ?? 0;
    if (outLen <= 0) {
      return {
        buffer: this.bufferManager.getAudioBuffer(assetId),
        timePitchSig: 'identity',
      };
    }

    const buf = ctx.createBuffer(
      processedChannels.length,
      outLen,
      asset.sampleRate,
    );
    for (let ch = 0; ch < processedChannels.length; ch++) {
      buf.getChannelData(ch).set(processedChannels[ch]);
    }

    if (this.timePitchBufferCache.size >= this.maxTimePitchCacheEntries) {
      const oldest = this.timePitchBufferCache.keys().next().value;
      if (typeof oldest === 'string') {
        this.timePitchBufferCache.delete(oldest);
      }
    }
    this.timePitchBufferCache.set(cacheKey, buf);
    return { buffer: buf, timePitchSig: sig };
  }

  invalidateAssetTimePitchCache(assetId: string): void {
    const prefix = `${assetId}|`;
    for (const k of Array.from(this.timePitchBufferCache.keys())) {
      if (k.startsWith(prefix)) {
        this.timePitchBufferCache.delete(k);
      }
    }
  }

  loadAsset(assetId: string): boolean {
    const asset = this.bufferManager.getAsset(assetId);
    if (!asset || asset.isDisposed()) return false;
    this.stop(true);
    this.assetId = assetId;
    this.activeBuffer = this.bufferManager.getAudioBuffer(assetId);
    this.durationSec = asset.durationSec;
    this.selection = null;
    this.pausedOffsetSec = 0;
    this.startOffsetSec = 0;
    this.emit();
    return true;
  }

  /**
   * Plays `assetId` through the modular `EffectsChain` (with real WSOLA time-stretch
   * & WSOLA+Cubic Hermite pitch-shift pre-buffer caching, preserving immutable source PCM).
   */
  async play(options: TransportPlayOptions = {}): Promise<boolean> {
    const targetAssetId = options.assetId ?? this.assetId;
    if (!targetAssetId) return false;

    const ctx = await this.ensureLiveGraph();
    if (!ctx) return false;

    const effDsp = options.dsp ? { ...options.dsp } : this.currentDsp;
    const effBypass =
      typeof options.bypassDsp === 'boolean' ? options.bypassDsp : this.bypassDsp;

    const { buffer, timePitchSig } = this.getPreparedBufferForAsset(
      ctx,
      targetAssetId,
      effDsp,
      effBypass,
    );
    if (!buffer) return false;

    this.assetId = targetAssetId;
    this.activeTimePitchSig = timePitchSig;

    const asset = this.bufferManager.getAsset(targetAssetId);
    const timeScale =
      asset && asset.durationSec > 0
        ? buffer.duration / asset.durationSec
        : 1.0;

    // When a non-destructive WaveformEditDocument is provided, schedule its regions
    // sequentially directly from the single immutable AudioBuffer (zero PCM buffer copying!)
    if (options.editDocument && options.editDocument.regions.length > 0) {
      return this.playEditDocumentBuffer(buffer, options.editDocument, timeScale, {
        ...options,
        assetId: targetAssetId,
        playbackRate: options.playbackRate ?? 1.0,
      });
    }

    this.activeEditDoc = null;
    this.activeSourceTimeScale = 1.0;

    // Playback rate is strictly 1.0 because pitch shifting & time stretching are
    // handled cleanly by real independent WSOLA + Cubic Hermite resampling!
    return this.playBuffer(buffer, {
      ...options,
      assetId: targetAssetId,
      playbackRate: options.playbackRate ?? 1.0,
    });
  }

  /**
   * Schedules all active `WaveformRegion[]` of a non-destructive `WaveformEditDocument`
   * sequentially directly from ONE shared `AudioBuffer` using `AudioBufferSourceNode.start(when, offsetSec, durationSec)`
   * + per-region `GainNode` fade-in/fade-out envelopes (`linear`, `equal_power`, `exponential`)
   * routed straight into the live `EffectsChain`.
   */
  private async playEditDocumentBuffer(
    audioBuffer: AudioBuffer,
    editDoc: WaveformEditDocument,
    sourceTimeScale: number,
    options: TransportPlayOptions = {},
  ): Promise<boolean> {
    this.onBeforeStartHook?.();
    this.sessionId += 1;
    const mySession = this.sessionId;
    this.teardownActiveSource();
    this.isTimelineSequence = false;
    this.activeTimelineClipId = null;

    if (options.dsp) {
      this.currentDsp = { ...options.dsp };
    }
    if (typeof options.bypassDsp === 'boolean') {
      this.bypassDsp = options.bypassDsp;
    }
    if (typeof options.loop === 'boolean') {
      this.loop = options.loop;
    }
    if (options.selection !== undefined) {
      this.selection = options.selection;
    }
    if (typeof options.assetId === 'string') {
      this.assetId = options.assetId;
    }

    const ctx = await this.ensureLiveGraph();
    if (!ctx || !this.effectsChain || mySession !== this.sessionId) {
      return false;
    }

    const placed = getPlacedRegions(editDoc);
    const rawDocDur = getDocumentDurationSec(editDoc);
    const safeScale =
      Number.isFinite(sourceTimeScale) && sourceTimeScale > 0.1
        ? sourceTimeScale
        : 1.0;
    const totalDur = rawDocDur * safeScale;
    if (placed.length === 0 || totalDur <= 0.005) return false;

    if (!options.preserveClipLatch) {
      this.analyzer.resetClipLatch();
    }

    const rate =
      typeof options.playbackRate === 'number' &&
      Number.isFinite(options.playbackRate)
        ? clampNum(options.playbackRate, 0.25, 4.0)
        : 1.0;

    this.effectsChain.updateParams(this.currentDsp, this.bypassDsp, true);
    this.activeBuffer = audioBuffer;
    this.activeEditDoc = editDoc;
    this.activeSourceTimeScale = safeScale;
    this.durationSec = totalDur;
    this.playbackRate = rate;

    const { startSec: rStart, endSec: rEnd } = this.getEffectiveRange(totalDur);
    const defaultStart =
      this.pausedOffsetSec >= rStart && this.pausedOffsetSec < rEnd - 0.03
        ? this.pausedOffsetSec
        : rStart;
    const startFrom = clampNum(
      options.offsetSec ?? defaultStart,
      rStart,
      Math.max(rStart, rEnd - 0.01),
    );

    const baseCtxTime = ctx.currentTime + 0.01;
    this.startOffsetSec = startFrom;
    this.pausedOffsetSec = startFrom;
    this.startedAtCtxTime = baseCtxTime;
    this.status = 'playing';
    this.onEndedCb = options.onEnded ?? null;

    const scheduledPairs: Array<{
      source: AudioBufferSourceNode;
      gain: GainNode;
    }> = [];
    let timelineCursor = startFrom;

    for (const p of placed) {
      const pStart = p.timelineStartSec * safeScale;
      const pEnd = p.timelineEndSec * safeScale;
      const sliceStart = Math.max(startFrom, pStart);
      const sliceEnd = Math.min(rEnd, pEnd);
      const sliceDur = sliceEnd - sliceStart;
      if (sliceDur <= 0.002) continue;

      const offsetIntoRegion = sliceStart - pStart;
      const bufOffsetSec = clampNum(
        p.sourceStartSec * safeScale + offsetIntoRegion,
        0,
        Math.max(0, audioBuffer.duration - 0.002),
      );
      const safeBufDur = Math.min(
        sliceDur,
        Math.max(0.002, audioBuffer.duration - bufOffsetSec),
      );
      const when = baseCtxTime + (timelineCursor - startFrom) / rate;
      const playWallDur = safeBufDur / rate;

      const src = ctx.createBufferSource();
      src.buffer = audioBuffer;
      src.playbackRate.setValueAtTime(rate, when);

      const regionGainNode = ctx.createGain();
      const baseGain = dbToLinear(p.region.gainDb);
      const regDurScaled = Math.max(0.002, p.durationSec * safeScale);
      const fadeInScaled = Math.min(regDurScaled, p.region.fadeInSec * safeScale);
      const fadeOutScaled = Math.min(
        regDurScaled - fadeInScaled,
        p.region.fadeOutSec * safeScale,
      );

      // Build exact sampled gain envelope curve for this region slice (handles linear, equal_power, exponential cleanly)
      const hasFades = fadeInScaled > 0.001 || fadeOutScaled > 0.001;
      if (hasFades && playWallDur >= 0.003) {
        const steps = Math.max(8, Math.min(128, Math.ceil(playWallDur * 120)));
        const curve = new Float32Array(steps);
        for (let i = 0; i < steps; i++) {
          const frac = i / (steps - 1);
          const localSec = offsetIntoRegion + frac * safeBufDur;
          let env = 1.0;
          if (fadeInScaled > 0.001 && localSec < fadeInScaled) {
            env *= evaluateFadeGain(
              localSec / fadeInScaled,
              p.region.fadeInCurve,
              false,
            );
          }
          const fromEnd = regDurScaled - localSec;
          if (fadeOutScaled > 0.001 && fromEnd < fadeOutScaled) {
            env *= evaluateFadeGain(
              1 - fromEnd / fadeOutScaled,
              p.region.fadeOutCurve,
              true,
            );
          }
          curve[i] = Math.max(0, baseGain * env);
        }
        regionGainNode.gain.setValueAtTime(curve[0], Math.max(0, when - 0.001));
        regionGainNode.gain.setValueCurveAtTime(curve, when, playWallDur);
      } else {
        regionGainNode.gain.setValueAtTime(baseGain, Math.max(0, when - 0.001));
      }

      src.connect(regionGainNode);
      regionGainNode.connect(this.effectsChain.input);
      src.start(when, bufOffsetSec, safeBufDur);

      scheduledPairs.push({ source: src, gain: regionGainNode });
      timelineCursor += safeBufDur;
    }

    if (scheduledPairs.length === 0) {
      this.status = 'idle';
      this.emit();
      return false;
    }

    this.activeRegionNodes = scheduledPairs;
    const lastPair = scheduledPairs[scheduledPairs.length - 1];
    lastPair.source.onended = () => {
      if (this.sessionId !== mySession) return;
      if (this.loop) {
        const savedEnded = this.onEndedCb;
        void this.playEditDocumentBuffer(audioBuffer, editDoc, safeScale, {
          assetId: this.assetId ?? undefined,
          editDocument: editDoc,
          offsetSec: rStart,
          loop: true,
          selection: this.selection,
          dsp: this.currentDsp,
          bypassDsp: this.bypassDsp,
          playbackRate: this.playbackRate,
          preserveClipLatch: true,
          onEnded: savedEnded ?? undefined,
        });
        return;
      }
      this.teardownActiveSource();
      this.status = 'idle';
      this.pausedOffsetSec = rStart;
      this.startOffsetSec = rStart;
      this.analyzer.resetLiveMetrics();
      this.stopClockLoop();
      const cb = this.onEndedCb;
      this.onEndedCb = null;
      this.emit();
      cb?.();
    };

    this.startClockLoop();
    this.emit();
    return true;
  }

  async playBuffer(
    audioBuffer: AudioBuffer,
    options: TransportPlayOptions = {},
  ): Promise<boolean> {
    this.onBeforeStartHook?.();
    this.sessionId += 1;
    const mySession = this.sessionId;
    this.teardownActiveSource();
    this.isTimelineSequence = false;
    this.activeTimelineClipId = null;

    if (options.dsp) {
      this.currentDsp = { ...options.dsp };
    }
    if (typeof options.bypassDsp === 'boolean') {
      this.bypassDsp = options.bypassDsp;
    }
    if (typeof options.loop === 'boolean') {
      this.loop = options.loop;
    }
    if (options.selection !== undefined) {
      this.selection = options.selection;
    }
    if (typeof options.assetId === 'string') {
      this.assetId = options.assetId;
    }

    const ctx = await this.ensureLiveGraph();
    if (!ctx || !this.effectsChain || mySession !== this.sessionId) {
      return false;
    }

    const totalDur = audioBuffer.duration;
    if (totalDur <= 0) return false;

    // Reset clip latch on fresh playback start (preserve across seamless WSOLA handoffs)
    if (!options.preserveClipLatch) {
      this.analyzer.resetClipLatch();
    }

    const rate =
      typeof options.playbackRate === 'number' &&
      Number.isFinite(options.playbackRate)
        ? clampNum(options.playbackRate, 0.25, 4.0)
        : 1.0;

    this.effectsChain.updateParams(this.currentDsp, this.bypassDsp, true);
    this.activeBuffer = audioBuffer;
    this.durationSec = totalDur;
    this.playbackRate = rate;

    const { startSec: rStart, endSec: rEnd } = this.getEffectiveRange(totalDur);
    const defaultStart =
      this.pausedOffsetSec >= rStart && this.pausedOffsetSec < rEnd - 0.04
        ? this.pausedOffsetSec
        : rStart;
    const startFrom = clampNum(
      options.offsetSec ?? defaultStart,
      rStart,
      Math.max(rStart, rEnd - 0.01),
    );

    const src = ctx.createBufferSource();
    src.buffer = audioBuffer;
    src.playbackRate.setValueAtTime(rate, ctx.currentTime);
    src.connect(this.effectsChain.input);

    this.startOffsetSec = startFrom;
    this.pausedOffsetSec = startFrom;
    this.startedAtCtxTime = ctx.currentTime;
    this.status = 'playing';
    this.onEndedCb = options.onEnded ?? null;

    if (this.loop) {
      src.loop = true;
      src.loopStart = rStart;
      src.loopEnd = rEnd;
      src.start(0, startFrom);
    } else {
      const remainingBufferSec = Math.max(0.02, rEnd - startFrom);
      src.start(0, startFrom, remainingBufferSec);
    }

    src.onended = () => {
      if (this.sessionId !== mySession || this.activeSource !== src) return;
      this.activeSource = null;
      if (!this.loop) {
        this.status = 'idle';
        this.pausedOffsetSec = rStart;
        this.startOffsetSec = rStart;
        this.analyzer.resetLiveMetrics();
        this.stopClockLoop();
        const cb = this.onEndedCb;
        this.onEndedCb = null;
        this.emit();
        cb?.();
      }
    };

    this.activeSource = src;
    this.startClockLoop();
    this.emit();
    return true;
  }

  async playTimelineSequence(
    clips: TimelinePlaybackClip[],
    startOffsetSec = 0,
    options: TimelinePlaybackOptions = {},
  ): Promise<boolean> {
    if (clips.length === 0) return false;

    this.onBeforeStartHook?.();
    this.sessionId += 1;
    const mySession = this.sessionId;
    this.teardownActiveSource();

    const ctx = await this.ensureLiveGraph();
    if (!ctx || !this.effectsChain || mySession !== this.sessionId) {
      return false;
    }

    let startIdx = 0;
    let initialLocalOffset = 0;
    for (let i = 0; i < clips.length; i++) {
      const buf = this.bufferManager.getAudioBuffer(clips[i].assetId);
      const dur = buf?.duration ?? 0;
      const endWithPause =
        clips[i].startOffsetSec + dur + Math.max(0, clips[i].pauseAfterMs / 1000);
      if (startOffsetSec < endWithPause || i === clips.length - 1) {
        startIdx = i;
        initialLocalOffset = clampNum(
          startOffsetSec - clips[i].startOffsetSec,
          0,
          Math.max(0, dur - 0.02),
        );
        break;
      }
    }

    this.isTimelineSequence = true;
    this.status = 'playing';
    this.onEndedCb = options.onEnded ?? null;
    this.startClockLoop();

    const playClipAtIndex = (index: number, localOffsetSec: number) => {
      if (this.sessionId !== mySession) return;
      if (index >= clips.length) {
        this.isTimelineSequence = false;
        this.activeTimelineClipId = null;
        this.status = 'idle';
        this.pausedOffsetSec = 0;
        this.startOffsetSec = 0;
        this.analyzer.resetLiveMetrics();
        this.stopClockLoop();
        const cb = this.onEndedCb;
        this.onEndedCb = null;
        this.emit();
        cb?.();
        return;
      }

      const clip = clips[index];
      if (!this.effectsChain || !this.graphCtx) {
        playClipAtIndex(index + 1, 0);
        return;
      }

      const bypass = Boolean(clip.bypassDsp);
      const { buffer: audioBuf } = this.getPreparedBufferForAsset(
        this.graphCtx,
        clip.assetId,
        clip.dsp,
        bypass,
      );
      if (!audioBuf) {
        playClipAtIndex(index + 1, 0);
        return;
      }

      const rate =
        typeof clip.playbackRate === 'number' && Number.isFinite(clip.playbackRate)
          ? clampNum(clip.playbackRate, 0.25, 4.0)
          : 1.0;

      this.currentDsp = { ...clip.dsp };
      this.bypassDsp = bypass;
      this.assetId = clip.assetId;
      this.activeBuffer = audioBuf;
      this.activeTimelineClipId = clip.id;
      this.durationSec = audioBuf.duration;
      this.playbackRate = rate;
      this.selection = null;
      this.loop = false;

      this.effectsChain.updateParams(this.currentDsp, this.bypassDsp, true);
      options.onClipChange?.(clip.id);

      const advanceToNextClip = () => {
        const nextClip = clips[index + 1];
        const pauseMs =
          Math.max(0, clip.pauseAfterMs || 0) +
          (nextClip ? Math.max(0, nextClip.pauseBeforeMs || 0) : 0);
        if (pauseMs > 15 && index + 1 < clips.length) {
          this.timelinePauseTimerId = window.setTimeout(() => {
            this.timelinePauseTimerId = null;
            playClipAtIndex(index + 1, 0);
          }, pauseMs);
        } else {
          playClipAtIndex(index + 1, 0);
        }
      };

      // If this clip has a non-destructive WaveformEditDocument, schedule its regions sequentially
      if (clip.editDocument && clip.editDocument.regions.length > 0) {
        const asset = this.bufferManager.getAsset(clip.assetId);
        const safeScale =
          asset && asset.durationSec > 0
            ? audioBuf.duration / asset.durationSec
            : 1.0;
        const placed = getPlacedRegions(clip.editDocument);
        const docDur = getDocumentDurationSec(clip.editDocument) * safeScale;
        this.durationSec = Math.max(0.02, docDur);
        const safeOffset = clampNum(
          localOffsetSec,
          0,
          Math.max(0, docDur - 0.02),
        );
        const baseCtxTime = this.graphCtx.currentTime + 0.008;
        this.startOffsetSec = safeOffset;
        this.pausedOffsetSec = safeOffset;
        this.startedAtCtxTime = baseCtxTime;

        const pairs: Array<{ source: AudioBufferSourceNode; gain: GainNode }> =
          [];
        let cursor = safeOffset;
        for (const p of placed) {
          const pStart = p.timelineStartSec * safeScale;
          const pEnd = p.timelineEndSec * safeScale;
          const s0 = Math.max(safeOffset, pStart);
          const s1 = pEnd;
          const sliceDur = s1 - s0;
          if (sliceDur <= 0.002) continue;
          const offsetInReg = s0 - pStart;
          const bufOffset = clampNum(
            p.sourceStartSec * safeScale + offsetInReg,
            0,
            Math.max(0, audioBuf.duration - 0.002),
          );
          const safeDur = Math.min(
            sliceDur,
            Math.max(0.002, audioBuf.duration - bufOffset),
          );
          const when = baseCtxTime + (cursor - safeOffset) / rate;
          const wallDur = safeDur / rate;

          const rSrc = this.graphCtx.createBufferSource();
          rSrc.buffer = audioBuf;
          rSrc.playbackRate.setValueAtTime(rate, when);

          const gNode = this.graphCtx.createGain();
          const baseG = dbToLinear(p.region.gainDb);
          const regDurScaled = Math.max(0.002, p.durationSec * safeScale);
          const fIn = Math.min(regDurScaled, p.region.fadeInSec * safeScale);
          const fOut = Math.min(
            regDurScaled - fIn,
            p.region.fadeOutSec * safeScale,
          );
          if ((fIn > 0.001 || fOut > 0.001) && wallDur >= 0.003) {
            const steps = Math.max(8, Math.min(96, Math.ceil(wallDur * 100)));
            const curve = new Float32Array(steps);
            for (let i = 0; i < steps; i++) {
              const frac = i / (steps - 1);
              const lSec = offsetInReg + frac * safeDur;
              let env = 1.0;
              if (fIn > 0.001 && lSec < fIn) {
                env *= evaluateFadeGain(lSec / fIn, p.region.fadeInCurve, false);
              }
              const rem = regDurScaled - lSec;
              if (fOut > 0.001 && rem < fOut) {
                env *= evaluateFadeGain(
                  1 - rem / fOut,
                  p.region.fadeOutCurve,
                  true,
                );
              }
              curve[i] = Math.max(0, baseG * env);
            }
            gNode.gain.setValueAtTime(curve[0], Math.max(0, when - 0.001));
            gNode.gain.setValueCurveAtTime(curve, when, wallDur);
          } else {
            gNode.gain.setValueAtTime(baseG, Math.max(0, when - 0.001));
          }

          rSrc.connect(gNode);
          gNode.connect(this.effectsChain.input);
          rSrc.start(when, bufOffset, safeDur);
          pairs.push({ source: rSrc, gain: gNode });
          cursor += safeDur;
        }

        if (pairs.length === 0) {
          advanceToNextClip();
          return;
        }

        this.activeRegionNodes = pairs;
        this.emit();
        pairs[pairs.length - 1].source.onended = () => {
          if (this.sessionId !== mySession) return;
          this.activeRegionNodes = [];
          advanceToNextClip();
        };
        return;
      }

      const safeOffset = clampNum(
        localOffsetSec,
        0,
        Math.max(0, audioBuf.duration - 0.02),
      );

      const src = this.graphCtx.createBufferSource();
      src.buffer = audioBuf;
      src.playbackRate.setValueAtTime(rate, this.graphCtx.currentTime);
      src.connect(this.effectsChain.input);

      this.startOffsetSec = safeOffset;
      this.pausedOffsetSec = safeOffset;
      this.startedAtCtxTime = this.graphCtx.currentTime;
      this.activeSource = src;
      this.emit();

      src.onended = () => {
        if (this.sessionId !== mySession || this.activeSource !== src) return;
        this.activeSource = null;
        advanceToNextClip();
      };

      src.start(0, safeOffset);
    };

    playClipAtIndex(startIdx, initialLocalOffset);
    return true;
  }

  pause(): number {
    const pos = this.getCurrentTimeSec();
    this.sessionId += 1;
    this.teardownActiveSource();
    this.isTimelineSequence = false;
    this.activeTimelineClipId = null;
    this.status = 'paused';
    this.pausedOffsetSec = pos;
    this.startOffsetSec = pos;
    this.onEndedCb = null;
    this.analyzer.resetLiveMetrics();
    this.stopClockLoop();
    this.emit();
    return pos;
  }

  stop(resetOffset = true): void {
    this.sessionId += 1;
    this.teardownActiveSource();
    this.isTimelineSequence = false;
    this.activeTimelineClipId = null;
    this.status = 'idle';
    this.onEndedCb = null;
    this.analyzer.resetLiveMetrics();
    this.stopClockLoop();
    if (resetOffset) {
      const rStart = this.selection ? this.selection.startSec : 0;
      this.pausedOffsetSec = rStart;
      this.startOffsetSec = rStart;
    }
    this.emit();
  }

  seek(timeSec: number): void {
    const clamped = clampNum(timeSec, 0, Math.max(0, this.durationSec));
    this.pausedOffsetSec = clamped;
    this.startOffsetSec = clamped;

    if (this.status === 'playing' && this.activeBuffer && !this.isTimelineSequence) {
      const savedEnded = this.onEndedCb;
      if (this.activeEditDoc && this.activeEditDoc.regions.length > 0) {
        void this.playEditDocumentBuffer(
          this.activeBuffer,
          this.activeEditDoc,
          this.activeSourceTimeScale,
          {
            assetId: this.assetId ?? undefined,
            editDocument: this.activeEditDoc,
            offsetSec: clamped,
            loop: this.loop,
            selection: this.selection,
            dsp: this.currentDsp,
            bypassDsp: this.bypassDsp,
            playbackRate: this.playbackRate,
            onEnded: savedEnded ?? undefined,
          },
        );
        return;
      }
      void this.playBuffer(this.activeBuffer, {
        offsetSec: clamped,
        loop: this.loop,
        selection: this.selection,
        dsp: this.currentDsp,
        bypassDsp: this.bypassDsp,
        playbackRate: this.playbackRate,
        onEnded: savedEnded ?? undefined,
      });
      return;
    }
    this.emit();
  }

  setVolume(linear0to1: number): void {
    this.volume = clampNum(linear0to1, 0, 1);
    if (this.masterGain && this.graphCtx) {
      const target = this.muted ? 0 : this.volume;
      smoothAudioParam(this.masterGain.gain, target, this.graphCtx.currentTime);
    }
    this.emit();
  }

  setMuted(muted: boolean): void {
    this.muted = Boolean(muted);
    if (this.masterGain && this.graphCtx) {
      const target = this.muted ? 0 : this.volume;
      smoothAudioParam(this.masterGain.gain, target, this.graphCtx.currentTime);
    }
    this.emit();
  }

  setSelection(range: PlaybackSelectionRange | null): void {
    this.selection = range
      ? {
          startSec: Math.max(0, Math.min(range.startSec, range.endSec)),
          endSec: Math.max(range.startSec, range.endSec),
        }
      : null;

    if (this.activeSource && this.loop && this.activeBuffer) {
      const { startSec, endSec } = this.getEffectiveRange(
        this.activeBuffer.duration,
      );
      this.activeSource.loopStart = startSec;
      this.activeSource.loopEnd = endSec;
    }
    this.emit();
  }

  setLoop(enabled: boolean): void {
    this.loop = Boolean(enabled);
    if (this.activeSource && this.activeBuffer) {
      const { startSec, endSec } = this.getEffectiveRange(
        this.activeBuffer.duration,
      );
      this.activeSource.loop = this.loop;
      this.activeSource.loopStart = startSec;
      this.activeSource.loopEnd = endSec;
    }
    this.emit();
  }

  /**
   * Smoothly updates live DSP parameters, individual module bypass, hot-reordering,
   * A/B snapshot switches, and global bypass IN PLACE without restarting playback!
   *
   * Only when offline WSOLA PCM modules (`time_stretch`, `pitch_shift`) change during
   * playback does this debounce (~120 ms), recompute the WSOLA buffer non-destructively,
   * and seamlessly hand off at the exact proportional playback position (never resetting to 00:00).
   */
  setEffectsParams(params: AudioDspParams, bypass: boolean): void {
    this.currentDsp = { ...params };
    this.bypassDsp = Boolean(bypass);

    if (this.effectsChain) {
      this.effectsChain.updateParams(this.currentDsp, this.bypassDsp, false);
    }

    if (
      this.status === 'playing' &&
      !this.isTimelineSequence &&
      this.assetId &&
      this.graphCtx
    ) {
      const chain = this.currentDsp.effectChain
        ? this.currentDsp.effectChain
        : legacyDspToEffectChainConfig(this.currentDsp);
      const nextSig = getTimePitchSignature(chain, this.bypassDsp);

      if (nextSig !== this.activeTimePitchSig) {
        this.cancelPendingWsolaSwap();
        const targetAssetId = this.assetId;
        const mySession = this.sessionId;
        if (typeof window !== 'undefined') {
          this.wsolaSwapTimerId = window.setTimeout(() => {
            this.wsolaSwapTimerId = null;
            if (
              this.status !== 'playing' ||
              this.isTimelineSequence ||
              this.sessionId !== mySession ||
              this.assetId !== targetAssetId ||
              !this.graphCtx
            ) {
              return;
            }
            const latestChain = this.currentDsp.effectChain
              ? this.currentDsp.effectChain
              : legacyDspToEffectChainConfig(this.currentDsp);
            const latestSig = getTimePitchSignature(latestChain, this.bypassDsp);
            if (latestSig === this.activeTimePitchSig) return;

            const prevFrac =
              this.durationSec > 0
                ? clampNum(this.getCurrentTimeSec() / this.durationSec, 0, 0.985)
                : 0;
            const prevSelectionFrac =
              this.selection && this.durationSec > 0
                ? {
                    startFrac: clampNum(
                      this.selection.startSec / this.durationSec,
                      0,
                      1,
                    ),
                    endFrac: clampNum(
                      this.selection.endSec / this.durationSec,
                      0,
                      1,
                    ),
                  }
                : null;

            const { buffer } = this.getPreparedBufferForAsset(
              this.graphCtx,
              targetAssetId,
              this.currentDsp,
              this.bypassDsp,
            );
            if (!buffer) return;

            this.activeTimePitchSig = latestSig;
            const scaledSelection = prevSelectionFrac
              ? {
                  startSec: prevSelectionFrac.startFrac * buffer.duration,
                  endSec: prevSelectionFrac.endFrac * buffer.duration,
                }
              : null;
            const savedEnded = this.onEndedCb;
            if (this.activeEditDoc && this.activeEditDoc.regions.length > 0) {
              const asset = this.bufferManager.getAsset(targetAssetId);
              const nextScale =
                asset && asset.durationSec > 0
                  ? buffer.duration / asset.durationSec
                  : 1.0;
              const nextDocDur =
                getDocumentDurationSec(this.activeEditDoc) * nextScale;
              const scaledDocSel = prevSelectionFrac
                ? {
                    startSec: prevSelectionFrac.startFrac * nextDocDur,
                    endSec: prevSelectionFrac.endFrac * nextDocDur,
                  }
                : null;
              void this.playEditDocumentBuffer(
                buffer,
                this.activeEditDoc,
                nextScale,
                {
                  assetId: targetAssetId,
                  editDocument: this.activeEditDoc,
                  offsetSec: prevFrac * nextDocDur,
                  loop: this.loop,
                  selection: scaledDocSel,
                  dsp: this.currentDsp,
                  bypassDsp: this.bypassDsp,
                  playbackRate: 1.0,
                  preserveClipLatch: true,
                  onEnded: savedEnded ?? undefined,
                },
              );
            } else {
              void this.playBuffer(buffer, {
                assetId: targetAssetId,
                offsetSec: prevFrac * buffer.duration,
                loop: this.loop,
                selection: scaledSelection,
                dsp: this.currentDsp,
                bypassDsp: this.bypassDsp,
                playbackRate: 1.0,
                preserveClipLatch: true,
                onEnded: savedEnded ?? undefined,
              });
            }
          }, 120);
        }
      } else {
        this.cancelPendingWsolaSwap();
      }
    }

    this.emit();
  }

  setEffectChain(chain: EffectChainConfig, bypass: boolean): void {
    this.setEffectsParams(
      {
        ...this.currentDsp,
        effectChain: chain,
      },
      bypass,
    );
  }

  setActiveSnapshotSlot(slot: AbSnapshotSlot): void {
    this.activeSnapshotSlot = slot === 'B' ? 'B' : 'A';
    this.emit();
  }

  getActiveSnapshotSlot(): AbSnapshotSlot {
    return this.activeSnapshotSlot;
  }

  getChainParitySummary(overrideChain?: EffectChainConfig): ChainParitySummary {
    const chain =
      overrideChain ??
      this.currentDsp.effectChain ??
      (this.currentDsp
        ? legacyDspToEffectChainConfig(this.currentDsp)
        : createDefaultEffectChainConfig());
    return buildChainParitySummary(chain, {
      activeSlot: this.activeSnapshotSlot,
      globalBypass: this.bypassDsp,
    });
  }

  getEffectsTelemetry(): EffectsChainLiveTelemetry {
    if (!this.effectsChain || this.status !== 'playing') {
      return { ...EMPTY_EFFECTS_TELEMETRY };
    }
    return this.effectsChain.getTelemetrySnapshot();
  }

  getMonitorSnapshot(): RealTimeMonitorSnapshot {
    return this.analyzer.getMonitorSnapshot(
      this.getEffectsTelemetry(),
      this.isPlaying(),
    );
  }

  isPlaying(): boolean {
    return this.status === 'playing';
  }

  isPlayingTimeline(): boolean {
    return this.status === 'playing' && this.isTimelineSequence;
  }

  getCurrentTimeSec(): number {
    if (this.status !== 'playing' || !this.graphCtx) {
      return this.pausedOffsetSec;
    }
    const elapsedBufferSec =
      Math.max(0, this.graphCtx.currentTime - this.startedAtCtxTime) *
      this.playbackRate;
    const { startSec: rStart, endSec: rEnd } = this.getEffectiveRange(
      this.durationSec,
    );
    const span = Math.max(0.02, rEnd - rStart);
    if (this.loop) {
      const rel = (this.startOffsetSec - rStart + elapsedBufferSec) % span;
      return rStart + Math.max(0, rel);
    }
    return Math.min(rEnd, this.startOffsetSec + elapsedBufferSec);
  }

  getState(): TransportStateSnapshot {
    return {
      status: this.status,
      assetId: this.assetId,
      currentTimeSec: this.getCurrentTimeSec(),
      durationSec: this.durationSec,
      volume: this.volume,
      muted: this.muted,
      loop: this.loop,
      selection: this.selection ? { ...this.selection } : null,
      playbackRate: this.playbackRate,
      bypassDsp: this.bypassDsp,
      isTimelineSequence: this.isTimelineSequence,
      activeTimelineClipId: this.activeTimelineClipId,
    };
  }

  dispose(): void {
    this.stop(true);
    this.teardownLiveGraph();
    this.timePitchBufferCache.clear();
    this.listeners.clear();
  }
}
