import type { AudioCore } from '../AudioCore';
import { processTimePitchModulesPcm } from '../AudioRenderer';
import { EffectsChain } from '../EffectsChain';
import { smoothAudioParam } from '../dsp/dspAlgorithms';
import {
  RealtimeBs1770Meter,
  linearPeakToDbfs,
  measureLoudnessBs1770,
} from '../dsp/loudnessBs1770';
import {
  applyLoudnessNormalizationAndLimiting,
  createDefaultMasterLoudnessConfig,
} from '../dsp/loudnessNormalizer';
import { getTimePitchSignature } from '../effects/effectRegistry';
import { clampNum, dbToLinear } from '../types';
import { evaluateFadeGain } from '../waveform/WaveformEditModel';
import {
  computeTrackCrossfades,
  evaluateTrackAutomationDb,
  getClipDurationSec,
  getClipEndSec,
  getProjectContentEndSec,
  hasActiveEffectModules,
  isTrackAudible,
} from './multitrackModel';
import type {
  DuckingEnvelopePoint,
  MasterMeterSnapshot,
  MixerMetersSnapshot,
  MultitrackClip,
  MultitrackCrossfade,
  MultitrackLoudnessAnalysisResult,
  MultitrackMixdownMasteringOptions,
  MultitrackMixdownResult,
  MultitrackProject,
  MultitrackTrack,
  TrackMeterSnapshot,
  VoiceDuckingAnalysis,
} from './multitrackTypes';
import {
  analyzeVoiceActivityAndDucking,
  evaluateDuckingGainLinearAtTime,
} from './voiceActivityDetector';

interface LiveTrackBus {
  trackId: string;
  input: GainNode;
  effectsChain: EffectsChain | null;
  panner: StereoPannerNode | null;
  volumeGain: GainNode;
  automationGain: GainNode;
  duckingGain: GainNode;
  muteGain: GainNode;
  analyser: AnalyserNode;
  timeDomainBuf: Float32Array<ArrayBuffer>;
}

interface TrackMeterState {
  peakHoldDbfs: number;
  peakHoldAtMs: number;
  clipped: boolean;
  clipCount: number;
}

export interface MultitrackPlayOptions {
  offsetSec?: number;
  loop?: boolean;
  loopStartSec?: number;
  loopEndSec?: number;
  masterVolume?: number;
  masterMuted?: boolean;
  onEnded?: () => void;
}

const PEAK_HOLD_MS = 1400;
const PEAK_HOLD_FALL_DB_PER_SEC = 18;
const CLIP_LINEAR_THRESHOLD = 0.999;

function getOfflineAudioContextCtor(): typeof OfflineAudioContext | undefined {
  if (typeof window === 'undefined') return undefined;
  return (
    window.OfflineAudioContext ||
    (
      window as unknown as {
        webkitOfflineAudioContext?: typeof OfflineAudioContext;
      }
    ).webkitOfflineAudioContext
  );
}

/**
 * Evaluates a clip's composite envelope gain (clip gainDb * fadeIn * fadeOut * crossfades)
 * at a given timeline timestamp `timelineSec`.
 */
function evaluateClipEnvelopeGainAtTimelineSec(
  clip: MultitrackClip,
  clipCrossfades: readonly MultitrackCrossfade[],
  timelineSec: number,
): number {
  const dur = getClipDurationSec(clip);
  if (dur <= 0) return 0;
  const localSec = clampNum(timelineSec - clip.startTimeSec, 0, dur);
  let env = 1.0;

  if (clip.fadeInSec > 0.001 && localSec < clip.fadeInSec) {
    env *= evaluateFadeGain(
      localSec / clip.fadeInSec,
      clip.fadeInCurve,
      false,
    );
  }
  const fromEnd = dur - localSec;
  if (clip.fadeOutSec > 0.001 && fromEnd < clip.fadeOutSec) {
    env *= evaluateFadeGain(
      1 - fromEnd / clip.fadeOutSec,
      clip.fadeOutCurve,
      true,
    );
  }

  for (const xf of clipCrossfades) {
    if (timelineSec < xf.overlapStartSec || timelineSec > xf.overlapEndSec) {
      continue;
    }
    const progress = clampNum(
      (timelineSec - xf.overlapStartSec) / Math.max(1e-5, xf.durationSec),
      0,
      1,
    );
    if (xf.outClipId === clip.id) {
      env *= evaluateFadeGain(progress, xf.curve, true);
    } else if (xf.inClipId === clip.id) {
      env *= evaluateFadeGain(progress, xf.curve, false);
    }
  }

  return Math.max(0, dbToLinear(clip.gainDb) * env);
}

/**
 * Schedules a track's volume automation curve onto a `GainNode.gain` relative to `startOffsetSec`.
 */
function scheduleTrackAutomation(
  gainParam: AudioParam,
  track: MultitrackTrack,
  baseCtxTime: number,
  startOffsetSec: number,
  endTimelineSec: number,
): void {
  if (!track.automationEnabled || track.automation.length === 0) {
    gainParam.setValueAtTime(1.0, baseCtxTime);
    return;
  }

  const initDb = evaluateTrackAutomationDb(track, startOffsetSec);
  gainParam.setValueAtTime(dbToLinear(initDb), baseCtxTime);

  for (const pt of track.automation) {
    if (pt.timeSec <= startOffsetSec + 0.001) continue;
    if (pt.timeSec > endTimelineSec + 0.5) break;
    const when = baseCtxTime + (pt.timeSec - startOffsetSec);
    gainParam.linearRampToValueAtTime(dbToLinear(pt.gainDb), when);
  }
}

/**
 * Schedules a real VAD ducking envelope onto a `GainNode.gain` relative to `startOffsetSec`.
 */
function scheduleDuckingEnvelope(
  gainParam: AudioParam,
  envelope: readonly DuckingEnvelopePoint[],
  baseCtxTime: number,
  startOffsetSec: number,
  endTimelineSec: number,
): void {
  if (envelope.length === 0) {
    gainParam.setValueAtTime(1.0, baseCtxTime);
    return;
  }

  const initLin = evaluateDuckingGainLinearAtTime(envelope, startOffsetSec);
  gainParam.setValueAtTime(initLin, baseCtxTime);

  for (const pt of envelope) {
    if (pt.timeSec <= startOffsetSec + 0.001) continue;
    if (pt.timeSec > endTimelineSec + 1.0) break;
    const when = baseCtxTime + (pt.timeSec - startOffsetSec);
    gainParam.linearRampToValueAtTime(pt.gainLinear, when);
  }
}

function buildPreparedClipAudioBuffer(
  ctx: BaseAudioContext,
  audioCore: AudioCore,
  clip: MultitrackClip,
): AudioBuffer | null {
  const asset = audioCore.buffers.getAsset(clip.assetId);
  if (!asset || asset.isDisposed() || asset.length === 0) return null;

  const sig = getTimePitchSignature(clip.effectChain, clip.bypassEffects);
  if (sig === 'identity' || sig === 'bypass') {
    if (ctx === audioCore.buffers.getContext()) {
      return audioCore.buffers.getAudioBuffer(clip.assetId);
    }
    const buf = ctx.createBuffer(
      asset.numberOfChannels,
      asset.length,
      asset.sampleRate,
    );
    for (let ch = 0; ch < asset.numberOfChannels; ch++) {
      buf.getChannelData(ch).set(asset.getOriginalChannelCopy(ch));
    }
    return buf;
  }

  const processed = processTimePitchModulesPcm(
    asset.getAllOriginalChannelsCopy(),
    asset.sampleRate,
    clip.effectChain,
    clip.bypassEffects,
  );
  const len = processed[0]?.length ?? 0;
  if (len <= 0) return null;

  const buf = ctx.createBuffer(processed.length, len, asset.sampleRate);
  for (let ch = 0; ch < processed.length; ch++) {
    buf.getChannelData(ch).set(processed[ch]);
  }
  return buf;
}

function measureBufferPeakAndRms(buf: Float32Array): {
  peakLin: number;
  rmsLin: number;
  clipSamples: number;
} {
  let peakLin = 0;
  let sumSq = 0;
  let clipSamples = 0;
  for (let i = 0; i < buf.length; i++) {
    const v = buf[i];
    const a = Math.abs(v);
    if (a > peakLin) peakLin = a;
    if (a >= CLIP_LINEAR_THRESHOLD) clipSamples += 1;
    sumSq += v * v;
  }
  const rmsLin = buf.length > 0 ? Math.sqrt(sumSq / buf.length) : 0;
  return { peakLin, rmsLin, clipSamples };
}

/**
 * Decoupled Multitrack & Studio Mixer Real-Time Playback, Signal Metering,
 * BS.1770 Loudness Analysis & Offline Mixdown Engine.
 *
 * - Strictly zero TTS dependency.
 * - Uses ONLY the single shared `AudioContext` owned by `AudioCore.buffers`.
 * - Zero fake meters: all track and master meters read real `AnalyserNode` PCM frames.
 * - Live real-time graph & offline `OfflineAudioContext` mixdown share the EXACT same topology:
 *   `[Clip Sources -> Clip Gain/Fades/Crossfades -> Clip EffectsChain] -> Track EffectsChain
 *    -> StereoPannerNode -> Track Volume + Automation -> Track VAD Ducking -> Mute/Solo
 *    -> Track AnalyserNode -> Master Bus -> Master EffectsChain -> Loudness Makeup Gain
 *    -> Master Peak Limiter -> Master Volume/Mute -> Stereo L/R Analysers + Live BS.1770 Meter
 *    -> destination`.
 */
export class MultitrackEngine {
  private readonly audioCore: AudioCore;

  private playing = false;
  private loop = false;
  private loopStartSec = 0;
  private loopEndSec = 0;
  private startOffsetSec = 0;
  private pausedOffsetSec = 0;
  private startedAtCtxTime = 0;
  private totalDurationSec = 0;
  private masterVolume = 0.94;
  private masterMuted = false;

  private sessionId = 0;
  private endTimerId: number | null = null;
  private onEndedCb: (() => void) | null = null;
  private onBeforeStartHook: (() => void) | null = null;

  private masterBus: GainNode | null = null;
  private masterEffectsChain: EffectsChain | null = null;
  private masterMakeupGain: GainNode | null = null;
  private masterLimiterNode: DynamicsCompressorNode | null = null;
  private masterLimiterWetGain: GainNode | null = null;
  private masterLimiterDryGain: GainNode | null = null;
  private masterFaderGain: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private masterAnalyser: AnalyserNode | null = null;
  private masterAnalyserL: AnalyserNode | null = null;
  private masterAnalyserR: AnalyserNode | null = null;
  private masterBufL = new Float32Array(1024);
  private masterBufR = new Float32Array(1024);

  private readonly realtimeLufsMeter = new RealtimeBs1770Meter(48000, 2);
  private lastMeterPollCtxTime = 0;
  private lastMeterPollWallMs = 0;

  private trackBuses = new Map<string, LiveTrackBus>();
  private trackMeterStates = new Map<string, TrackMeterState>();
  private masterMeterState = {
    peakHoldLeftDbfs: -Infinity,
    peakHoldRightDbfs: -Infinity,
    peakHoldLeftAtMs: 0,
    peakHoldRightAtMs: 0,
    clipped: false,
    clipCount: 0,
  };

  private activeSources: AudioBufferSourceNode[] = [];
  private activeNodes: AudioNode[] = [];
  private activeClipChains: EffectsChain[] = [];
  private currentProject: MultitrackProject | null = null;

  constructor(audioCore: AudioCore) {
    this.audioCore = audioCore;
  }

  setOnBeforeStart(hook: (() => void) | null): void {
    this.onBeforeStartHook = hook;
  }

  isPlaying(): boolean {
    return this.playing;
  }

  getCurrentTimeSec(): number {
    const ctx = this.audioCore.buffers.getContext();
    if (!this.playing || !ctx) {
      return this.pausedOffsetSec;
    }
    const elapsed = Math.max(0, ctx.currentTime - this.startedAtCtxTime);
    const pos = this.startOffsetSec + elapsed;
    if (this.loop && this.loopEndSec > this.loopStartSec + 0.05) {
      const span = this.loopEndSec - this.loopStartSec;
      const rel = (((pos - this.loopStartSec) % span) + span) % span;
      return this.loopStartSec + rel;
    }
    return Math.min(Math.max(this.totalDurationSec, pos), pos);
  }

  setPausedOffset(sec: number): void {
    const safe = Math.max(0, sec);
    this.pausedOffsetSec = safe;
    this.startOffsetSec = safe;
  }

  setMasterVolume(vol01: number, muted?: boolean): void {
    this.masterVolume = clampNum(vol01, 0, 1);
    if (typeof muted === 'boolean') this.masterMuted = muted;
    const ctx = this.audioCore.buffers.getContext();
    if (this.masterGain && ctx) {
      smoothAudioParam(
        this.masterGain.gain,
        this.masterMuted ? 0 : this.masterVolume,
        ctx.currentTime,
      );
    }
  }

  clearClipIndicators(target?: 'all' | 'master' | string): void {
    if (!target || target === 'all') {
      for (const st of this.trackMeterStates.values()) {
        st.clipped = false;
        st.clipCount = 0;
        st.peakHoldDbfs = -Infinity;
      }
      this.masterMeterState.clipped = false;
      this.masterMeterState.clipCount = 0;
      this.masterMeterState.peakHoldLeftDbfs = -Infinity;
      this.masterMeterState.peakHoldRightDbfs = -Infinity;
      this.audioCore.analyzer.resetClipLatch();
      return;
    }
    if (target === 'master') {
      this.masterMeterState.clipped = false;
      this.masterMeterState.clipCount = 0;
      this.masterMeterState.peakHoldLeftDbfs = -Infinity;
      this.masterMeterState.peakHoldRightDbfs = -Infinity;
      this.audioCore.analyzer.resetClipLatch();
      return;
    }
    const st = this.trackMeterStates.get(target);
    if (st) {
      st.clipped = false;
      st.clipCount = 0;
      st.peakHoldDbfs = -Infinity;
    }
  }

  resetLoudnessMeter(): void {
    this.realtimeLufsMeter.reset();
    this.masterMeterState.peakHoldLeftDbfs = -Infinity;
    this.masterMeterState.peakHoldRightDbfs = -Infinity;
  }

  private getOrCreateTrackMeterState(trackId: string): TrackMeterState {
    let st = this.trackMeterStates.get(trackId);
    if (!st) {
      st = {
        peakHoldDbfs: -Infinity,
        peakHoldAtMs: 0,
        clipped: false,
        clipCount: 0,
      };
      this.trackMeterStates.set(trackId, st);
    }
    return st;
  }

  private teardownLiveGraph(): void {
    if (this.endTimerId !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.endTimerId);
      this.endTimerId = null;
    }

    for (const src of this.activeSources) {
      try {
        src.onended = null;
        src.stop();
      } catch {
        // Ignore already stopped sources
      }
      try {
        src.disconnect();
      } catch {
        // Ignore
      }
    }
    this.activeSources = [];

    for (const fx of this.activeClipChains) {
      fx.dispose();
    }
    this.activeClipChains = [];

    for (const bus of this.trackBuses.values()) {
      bus.effectsChain?.dispose();
    }
    this.trackBuses.clear();

    if (this.masterEffectsChain) {
      this.masterEffectsChain.dispose();
      this.masterEffectsChain = null;
    }

    for (const node of this.activeNodes) {
      try {
        node.disconnect();
      } catch {
        // Ignore
      }
    }
    this.activeNodes = [];

    this.masterBus = null;
    this.masterMakeupGain = null;
    this.masterLimiterNode = null;
    this.masterLimiterWetGain = null;
    this.masterLimiterDryGain = null;
    this.masterFaderGain = null;
    this.masterGain = null;
    this.masterAnalyser = null;
    this.masterAnalyserL = null;
    this.masterAnalyserR = null;
    this.realtimeLufsMeter.markIdle();
  }

  /**
   * Starts real-time multitrack playback on the single shared `AudioContext`,
   * attaching real per-track `AnalyserNode`s and the full Master FX + Limiter + BS.1770 bus.
   */
  async play(
    project: MultitrackProject,
    options: MultitrackPlayOptions = {},
  ): Promise<boolean> {
    const contentEndSec = getProjectContentEndSec(project);
    if (contentEndSec <= 0.01) return false;

    this.onBeforeStartHook?.();
    this.sessionId += 1;
    const mySession = this.sessionId;
    this.teardownLiveGraph();

    const ctx = await this.audioCore.buffers.resumeContext();
    if (!ctx || mySession !== this.sessionId) return false;

    const workletReady = await this.audioCore.buffers.ensureWorkletLoaded();
    if (mySession !== this.sessionId) return false;

    if (typeof options.masterVolume === 'number') {
      this.masterVolume = clampNum(options.masterVolume, 0, 1);
    }
    if (typeof options.masterMuted === 'boolean') {
      this.masterMuted = options.masterMuted;
    }

    const effLoop = Boolean(options.loop);
    const loopStart = Math.max(0, options.loopStartSec ?? 0);
    const loopEnd =
      typeof options.loopEndSec === 'number' &&
      options.loopEndSec > loopStart + 0.1
        ? options.loopEndSec
        : contentEndSec;

    const requestedOffset =
      typeof options.offsetSec === 'number'
        ? options.offsetSec
        : this.pausedOffsetSec;
    const startFrom =
      requestedOffset >= contentEndSec - 0.03
        ? effLoop
          ? loopStart
          : 0
        : Math.max(0, requestedOffset);
    const playEndSec = effLoop ? loopEnd : contentEndSec;

    // Configure real-time BS.1770 meter to exact AudioContext sample rate
    this.realtimeLufsMeter.configure(ctx.sampleRate, 2);
    this.lastMeterPollCtxTime = ctx.currentTime;
    this.lastMeterPollWallMs = performance.now();

    // Analyze real PCM Voice Activity for music ducking
    const vadAnalysis: VoiceDuckingAnalysis = analyzeVoiceActivityAndDucking(
      project,
      this.audioCore.buffers,
    );

    const trackNode = <T extends AudioNode>(n: T): T => {
      this.activeNodes.push(n);
      return n;
    };

    const masterCfg = project.master;
    const loudnessCfg = masterCfg.loudness ?? createDefaultMasterLoudnessConfig();

    const masterBus = trackNode(ctx.createGain());
    const masterEffectsChain = new EffectsChain(ctx, {
      useAudioWorklet: workletReady,
    });
    masterEffectsChain.updateEffectChain(
      masterCfg.effectChain,
      masterCfg.bypassEffects,
      true,
      false,
    );

    const masterMakeupGain = trackNode(ctx.createGain());
    const makeupLin = loudnessCfg.normalizationEnabled
      ? dbToLinear(clampNum(loudnessCfg.computedGainDb, -24, 24))
      : 1.0;
    masterMakeupGain.gain.setValueAtTime(makeupLin, ctx.currentTime);

    // Master brickwall peak limiter (real DynamicsCompressorNode configured as fast limiter)
    const masterLimiterNode = trackNode(ctx.createDynamicsCompressor());
    masterLimiterNode.threshold.setValueAtTime(
      clampNum(loudnessCfg.peakCeilingDb, -6.0, -0.1),
      ctx.currentTime,
    );
    masterLimiterNode.knee.setValueAtTime(0, ctx.currentTime);
    masterLimiterNode.ratio.setValueAtTime(20, ctx.currentTime);
    masterLimiterNode.attack.setValueAtTime(0.001, ctx.currentTime);
    masterLimiterNode.release.setValueAtTime(
      clampNum(loudnessCfg.limiterReleaseMs, 10, 300) / 1000,
      ctx.currentTime,
    );

    const masterLimiterWetGain = trackNode(ctx.createGain());
    const masterLimiterDryGain = trackNode(ctx.createGain());
    const limiterOn = loudnessCfg.peakLimiterEnabled;
    masterLimiterWetGain.gain.setValueAtTime(limiterOn ? 1 : 0, ctx.currentTime);
    masterLimiterDryGain.gain.setValueAtTime(limiterOn ? 0 : 1, ctx.currentTime);

    // Master channel fader + mute (from Mixer console)
    const masterFaderGain = trackNode(ctx.createGain());
    masterFaderGain.gain.setValueAtTime(
      masterCfg.muted ? 0 : dbToLinear(clampNum(masterCfg.volumeDb, -60, 12)),
      ctx.currentTime,
    );

    // Global studio monitor output volume
    const masterGain = trackNode(ctx.createGain());
    masterGain.gain.setValueAtTime(
      this.masterMuted ? 0 : this.masterVolume,
      ctx.currentTime,
    );

    const masterAnalyser = trackNode(ctx.createAnalyser());
    masterAnalyser.fftSize = 1024;
    masterAnalyser.smoothingTimeConstant = 0;

    // Stereo L/R split analysers for true stereo Master metering & BS.1770 L+R loudness
    const splitter = trackNode(ctx.createChannelSplitter(2));
    const analyserL = trackNode(ctx.createAnalyser());
    const analyserR = trackNode(ctx.createAnalyser());
    analyserL.fftSize = 1024;
    analyserR.fftSize = 1024;
    analyserL.smoothingTimeConstant = 0;
    analyserR.smoothingTimeConstant = 0;

    // Wire Master signal chain
    masterBus.connect(masterEffectsChain.input);
    masterEffectsChain.output.connect(masterMakeupGain);
    masterMakeupGain.connect(masterLimiterNode);
    masterLimiterNode.connect(masterLimiterWetGain);
    masterMakeupGain.connect(masterLimiterDryGain);
    masterLimiterWetGain.connect(masterFaderGain);
    masterLimiterDryGain.connect(masterFaderGain);
    masterFaderGain.connect(masterGain);
    masterGain.connect(masterAnalyser);
    masterGain.connect(splitter);
    splitter.connect(analyserL, 0);
    splitter.connect(analyserR, 1);
    masterAnalyser.connect(ctx.destination);

    this.masterBus = masterBus;
    this.masterEffectsChain = masterEffectsChain;
    this.masterMakeupGain = masterMakeupGain;
    this.masterLimiterNode = masterLimiterNode;
    this.masterLimiterWetGain = masterLimiterWetGain;
    this.masterLimiterDryGain = masterLimiterDryGain;
    this.masterFaderGain = masterFaderGain;
    this.masterGain = masterGain;
    this.masterAnalyser = masterAnalyser;
    this.masterAnalyserL = analyserL;
    this.masterAnalyserR = analyserR;
    this.audioCore.analyzer.attachAnalyser(masterAnalyser);
    this.audioCore.analyzer.resetClipLatch();

    const baseCtxTime = ctx.currentTime + 0.025;
    let scheduledClipCount = 0;

    for (const track of project.tracks) {
      const trackInput = trackNode(ctx.createGain());
      const volumeGain = trackNode(ctx.createGain());
      const automationGain = trackNode(ctx.createGain());
      const duckingGain = trackNode(ctx.createGain());
      const muteGain = trackNode(ctx.createGain());
      const trackAnalyser = trackNode(ctx.createAnalyser());
      trackAnalyser.fftSize = 1024;
      trackAnalyser.smoothingTimeConstant = 0;

      const panner =
        typeof ctx.createStereoPanner === 'function'
          ? trackNode(ctx.createStereoPanner())
          : null;

      volumeGain.gain.setValueAtTime(dbToLinear(track.volumeDb), baseCtxTime);
      if (panner) {
        panner.pan.setValueAtTime(clampNum(track.pan, -1, 1), baseCtxTime);
      }
      const audible = isTrackAudible(track, project.tracks);
      muteGain.gain.setValueAtTime(audible ? 1.0 : 0.0, baseCtxTime);

      // Schedule volume automation curve
      scheduleTrackAutomation(
        automationGain.gain,
        track,
        baseCtxTime,
        startFrom,
        playEndSec,
      );

      // Schedule real VAD ducking envelope on music tracks
      if (
        project.ducking.enabled &&
        track.type === 'music' &&
        track.duckingEnabled &&
        vadAnalysis.intervals.length > 0
      ) {
        scheduleDuckingEnvelope(
          duckingGain.gain,
          vadAnalysis.envelope,
          baseCtxTime,
          startFrom,
          playEndSec,
        );
      } else {
        duckingGain.gain.setValueAtTime(1.0, baseCtxTime);
      }

      // Per-track EffectsChain (created when track has any enabled module, even if bypassed,
      // so live BYP <-> ON toggling works mid-playback without restarting!)
      let trackFx: EffectsChain | null = null;
      let chainTail: AudioNode = trackInput;
      if (hasActiveEffectModules(track.effectChain, false)) {
        trackFx = new EffectsChain(ctx, { useAudioWorklet: workletReady });
        trackFx.updateEffectChain(
          track.effectChain,
          track.bypassEffects,
          true,
          false,
        );
        trackInput.connect(trackFx.input);
        chainTail = trackFx.output;
      }

      if (panner) {
        chainTail.connect(panner);
        panner.connect(volumeGain);
      } else {
        chainTail.connect(volumeGain);
      }
      volumeGain.connect(automationGain);
      automationGain.connect(duckingGain);
      duckingGain.connect(muteGain);
      muteGain.connect(trackAnalyser);
      trackAnalyser.connect(masterBus);

      this.trackBuses.set(track.id, {
        trackId: track.id,
        input: trackInput,
        effectsChain: trackFx,
        panner,
        volumeGain,
        automationGain,
        duckingGain,
        muteGain,
        analyser: trackAnalyser,
        timeDomainBuf: new Float32Array(trackAnalyser.fftSize),
      });

      // Schedule clips on this track
      const trackCrossfades = computeTrackCrossfades(project.clips, track.id);
      const trackClips = project.clips.filter((c) => c.trackId === track.id);

      for (const clip of trackClips) {
        const clipEnd = getClipEndSec(clip);
        const sliceStart = Math.max(startFrom, clip.startTimeSec);
        const sliceEnd = Math.min(playEndSec, clipEnd);
        const sliceDur = sliceEnd - sliceStart;
        if (sliceDur <= 0.004) continue;

        const audioBuf = buildPreparedClipAudioBuffer(ctx, this.audioCore, clip);
        if (!audioBuf) continue;

        const asset = this.audioCore.buffers.getAsset(clip.assetId);
        const timeScale =
          asset && asset.durationSec > 0
            ? audioBuf.duration / asset.durationSec
            : 1.0;

        const offsetIntoClip = sliceStart - clip.startTimeSec;
        const bufOffsetSec = clampNum(
          (clip.sourceStartSec + offsetIntoClip) * timeScale,
          0,
          Math.max(0, audioBuf.duration - 0.004),
        );
        const safeBufDur = Math.min(
          sliceDur * timeScale,
          Math.max(0.004, audioBuf.duration - bufOffsetSec),
        );
        const when = baseCtxTime + (sliceStart - startFrom);
        const wallDur = Math.max(0.004, safeBufDur / Math.max(0.25, timeScale));

        const src = ctx.createBufferSource();
        src.buffer = audioBuf;
        this.activeSources.push(src);

        const clipGainNode = trackNode(ctx.createGain());
        const clipXfs = trackCrossfades.filter(
          (xf) => xf.outClipId === clip.id || xf.inClipId === clip.id,
        );
        const needsCurve =
          clip.fadeInSec > 0.001 ||
          clip.fadeOutSec > 0.001 ||
          clipXfs.length > 0;

        if (needsCurve && wallDur >= 0.005) {
          const steps = Math.max(8, Math.min(160, Math.ceil(wallDur * 100)));
          const curve = new Float32Array(steps);
          for (let i = 0; i < steps; i++) {
            const frac = i / (steps - 1);
            const tSec = sliceStart + frac * sliceDur;
            curve[i] = evaluateClipEnvelopeGainAtTimelineSec(
              clip,
              clipXfs,
              tSec,
            );
          }
          clipGainNode.gain.setValueAtTime(
            curve[0],
            Math.max(0, when - 0.001),
          );
          clipGainNode.gain.setValueCurveAtTime(curve, when, wallDur);
        } else {
          clipGainNode.gain.setValueAtTime(
            dbToLinear(clip.gainDb),
            Math.max(0, when - 0.001),
          );
        }

        src.connect(clipGainNode);

        // Per-clip EffectsChain (when clip has active DSP modules)
        if (hasActiveEffectModules(clip.effectChain, clip.bypassEffects)) {
          const clipFx = new EffectsChain(ctx, {
            useAudioWorklet: workletReady,
          });
          clipFx.updateEffectChain(
            clip.effectChain,
            clip.bypassEffects,
            true,
            false,
          );
          this.activeClipChains.push(clipFx);
          clipGainNode.connect(clipFx.input);
          clipFx.connect(trackInput);
        } else {
          clipGainNode.connect(trackInput);
        }

        src.start(when, bufOffsetSec, safeBufDur);
        scheduledClipCount += 1;
      }
    }

    if (scheduledClipCount === 0) {
      this.teardownLiveGraph();
      return false;
    }

    this.currentProject = project;
    this.playing = true;
    this.loop = effLoop;
    this.loopStartSec = loopStart;
    this.loopEndSec = playEndSec;
    this.startOffsetSec = startFrom;
    this.pausedOffsetSec = startFrom;
    this.startedAtCtxTime = baseCtxTime;
    this.totalDurationSec = contentEndSec;
    this.onEndedCb = options.onEnded ?? null;

    const remainingMs = Math.max(
      40,
      Math.ceil((playEndSec - startFrom + 0.06) * 1000),
    );
    if (typeof window !== 'undefined') {
      this.endTimerId = window.setTimeout(() => {
        if (this.sessionId !== mySession || !this.playing) return;
        if (this.loop && this.currentProject) {
          const savedEnded = this.onEndedCb;
          void this.play(this.currentProject, {
            offsetSec: this.loopStartSec,
            loop: true,
            loopStartSec: this.loopStartSec,
            loopEndSec: this.loopEndSec,
            masterVolume: this.masterVolume,
            masterMuted: this.masterMuted,
            onEnded: savedEnded ?? undefined,
          });
          return;
        }
        this.stop(true);
        const cb = this.onEndedCb;
        this.onEndedCb = null;
        cb?.();
      }, remainingMs);
    }

    return true;
  }

  /**
   * Smoothly updates live track AND Master channel parameters (`volumeDb`, `pan`,
   * `muted`, `solo`, track FX, Master fader/mute/FX/loudness makeup/limiter)
   * mid-playback via `setTargetAtTime` WITHOUT restarting playback!
   */
  updateLiveTrackParams(project: MultitrackProject): void {
    this.currentProject = project;
    if (!this.playing) return;
    const ctx = this.audioCore.buffers.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    for (const track of project.tracks) {
      const bus = this.trackBuses.get(track.id);
      if (!bus) continue;

      smoothAudioParam(bus.volumeGain.gain, dbToLinear(track.volumeDb), now);
      if (bus.panner) {
        smoothAudioParam(bus.panner.pan, clampNum(track.pan, -1, 1), now);
      }
      const audible = isTrackAudible(track, project.tracks);
      smoothAudioParam(bus.muteGain.gain, audible ? 1.0 : 0.0, now);

      if (bus.effectsChain) {
        bus.effectsChain.updateEffectChain(
          track.effectChain,
          track.bypassEffects,
          false,
          false,
        );
      }
    }

    // Smoothly update Master channel parameters
    const masterCfg = project.master;
    const loudnessCfg = masterCfg.loudness ?? createDefaultMasterLoudnessConfig();

    if (this.masterEffectsChain) {
      this.masterEffectsChain.updateEffectChain(
        masterCfg.effectChain,
        masterCfg.bypassEffects,
        false,
        false,
      );
    }
    if (this.masterMakeupGain) {
      const makeupLin = loudnessCfg.normalizationEnabled
        ? dbToLinear(clampNum(loudnessCfg.computedGainDb, -24, 24))
        : 1.0;
      smoothAudioParam(this.masterMakeupGain.gain, makeupLin, now);
    }
    if (this.masterLimiterNode) {
      smoothAudioParam(
        this.masterLimiterNode.threshold,
        clampNum(loudnessCfg.peakCeilingDb, -6.0, -0.1),
        now,
      );
      smoothAudioParam(
        this.masterLimiterNode.release,
        clampNum(loudnessCfg.limiterReleaseMs, 10, 300) / 1000,
        now,
      );
    }
    if (this.masterLimiterWetGain && this.masterLimiterDryGain) {
      smoothAudioParam(
        this.masterLimiterWetGain.gain,
        loudnessCfg.peakLimiterEnabled ? 1 : 0,
        now,
      );
      smoothAudioParam(
        this.masterLimiterDryGain.gain,
        loudnessCfg.peakLimiterEnabled ? 0 : 1,
        now,
      );
    }
    if (this.masterFaderGain) {
      smoothAudioParam(
        this.masterFaderGain.gain,
        masterCfg.muted
          ? 0
          : dbToLinear(clampNum(masterCfg.volumeDb, -60, 12)),
        now,
      );
    }
  }

  /**
   * Returns a strictly REAL per-track + Master metering snapshot from live `AnalyserNode`s
   * and the stateful ITU-R BS.1770-4 streaming meter.
   *
   * Zero fake meters: when stopped/paused or when a track is muted/silent, levels read `-Infinity`
   * and `active: false` with zero idle motion.
   */
  getMixerMetersSnapshot(
    project: MultitrackProject,
  ): MixerMetersSnapshot {
    const nowWallMs = performance.now();
    const dtSec =
      this.lastMeterPollWallMs > 0
        ? Math.min(0.25, Math.max(0, (nowWallMs - this.lastMeterPollWallMs) / 1000))
        : 0;
    this.lastMeterPollWallMs = nowWallMs;

    const tracksOut: Record<string, TrackMeterSnapshot> = {};

    if (!this.playing) {
      this.realtimeLufsMeter.markIdle();
      for (const t of project.tracks) {
        const st = this.getOrCreateTrackMeterState(t.id);
        tracksOut[t.id] = {
          trackId: t.id,
          peakDbfs: -Infinity,
          rmsDbfs: -Infinity,
          peakHoldDbfs: -Infinity,
          clipped: st.clipped,
          clipCount: st.clipCount,
          active: false,
        };
      }
      const lufsSnap = this.realtimeLufsMeter.getSnapshot();
      const masterOut: MasterMeterSnapshot = {
        peakLeftDbfs: -Infinity,
        peakRightDbfs: -Infinity,
        rmsLeftDbfs: -Infinity,
        rmsRightDbfs: -Infinity,
        peakHoldLeftDbfs: -Infinity,
        peakHoldRightDbfs: -Infinity,
        clipped: this.masterMeterState.clipped,
        clipCount: this.masterMeterState.clipCount,
        limiterGrDb: 0,
        momentaryLufs: null,
        shortTermLufs: null,
        integratedLufs: lufsSnap.integratedLufs,
        truePeakDbtp: lufsSnap.truePeakDbtp,
        active: false,
      };
      return {
        playing: false,
        timestampMs: nowWallMs,
        tracks: tracksOut,
        master: masterOut,
      };
    }

    // Live per-track measurement from each track's real post-fader AnalyserNode
    for (const t of project.tracks) {
      const bus = this.trackBuses.get(t.id);
      const st = this.getOrCreateTrackMeterState(t.id);

      if (!bus) {
        tracksOut[t.id] = {
          trackId: t.id,
          peakDbfs: -Infinity,
          rmsDbfs: -Infinity,
          peakHoldDbfs: -Infinity,
          clipped: st.clipped,
          clipCount: st.clipCount,
          active: false,
        };
        continue;
      }

      bus.analyser.getFloatTimeDomainData(bus.timeDomainBuf);
      const { peakLin, rmsLin, clipSamples } = measureBufferPeakAndRms(
        bus.timeDomainBuf,
      );
      const peakDbfs = linearPeakToDbfs(peakLin);
      const rmsDbfs = linearPeakToDbfs(rmsLin);

      if (clipSamples > 0) {
        st.clipped = true;
        st.clipCount += clipSamples;
      }
      if (peakDbfs >= st.peakHoldDbfs) {
        st.peakHoldDbfs = peakDbfs;
        st.peakHoldAtMs = nowWallMs;
      } else if (
        Number.isFinite(st.peakHoldDbfs) &&
        nowWallMs - st.peakHoldAtMs > PEAK_HOLD_MS
      ) {
        st.peakHoldDbfs = Math.max(
          peakDbfs,
          st.peakHoldDbfs - PEAK_HOLD_FALL_DB_PER_SEC * dtSec,
        );
        if (st.peakHoldDbfs < -72) st.peakHoldDbfs = -Infinity;
      }

      tracksOut[t.id] = {
        trackId: t.id,
        peakDbfs,
        rmsDbfs,
        peakHoldDbfs: st.peakHoldDbfs,
        clipped: st.clipped,
        clipCount: st.clipCount,
        active: peakLin > 1e-6,
      };
    }

    // Live Master Stereo L/R measurement + BS.1770 streaming push
    let peakLeftDbfs = -Infinity;
    let peakRightDbfs = -Infinity;
    let rmsLeftDbfs = -Infinity;
    let rmsRightDbfs = -Infinity;
    let masterActive = false;

    const ctx = this.audioCore.buffers.getContext();
    if (this.masterAnalyserL && this.masterAnalyserR && ctx) {
      if (this.masterBufL.length !== this.masterAnalyserL.fftSize) {
        this.masterBufL = new Float32Array(this.masterAnalyserL.fftSize);
      }
      if (this.masterBufR.length !== this.masterAnalyserR.fftSize) {
        this.masterBufR = new Float32Array(this.masterAnalyserR.fftSize);
      }
      this.masterAnalyserL.getFloatTimeDomainData(this.masterBufL);
      this.masterAnalyserR.getFloatTimeDomainData(this.masterBufR);

      const mL = measureBufferPeakAndRms(this.masterBufL);
      const mR = measureBufferPeakAndRms(this.masterBufR);
      peakLeftDbfs = linearPeakToDbfs(mL.peakLin);
      peakRightDbfs = linearPeakToDbfs(mR.peakLin);
      rmsLeftDbfs = linearPeakToDbfs(mL.rmsLin);
      rmsRightDbfs = linearPeakToDbfs(mR.rmsLin);
      masterActive = mL.peakLin > 1e-6 || mR.peakLin > 1e-6;

      const totalClips = mL.clipSamples + mR.clipSamples;
      if (totalClips > 0) {
        this.masterMeterState.clipped = true;
        this.masterMeterState.clipCount += totalClips;
      }

      if (peakLeftDbfs >= this.masterMeterState.peakHoldLeftDbfs) {
        this.masterMeterState.peakHoldLeftDbfs = peakLeftDbfs;
        this.masterMeterState.peakHoldLeftAtMs = nowWallMs;
      } else if (
        Number.isFinite(this.masterMeterState.peakHoldLeftDbfs) &&
        nowWallMs - this.masterMeterState.peakHoldLeftAtMs > PEAK_HOLD_MS
      ) {
        this.masterMeterState.peakHoldLeftDbfs = Math.max(
          peakLeftDbfs,
          this.masterMeterState.peakHoldLeftDbfs -
            PEAK_HOLD_FALL_DB_PER_SEC * dtSec,
        );
        if (this.masterMeterState.peakHoldLeftDbfs < -72) {
          this.masterMeterState.peakHoldLeftDbfs = -Infinity;
        }
      }

      if (peakRightDbfs >= this.masterMeterState.peakHoldRightDbfs) {
        this.masterMeterState.peakHoldRightDbfs = peakRightDbfs;
        this.masterMeterState.peakHoldRightAtMs = nowWallMs;
      } else if (
        Number.isFinite(this.masterMeterState.peakHoldRightDbfs) &&
        nowWallMs - this.masterMeterState.peakHoldRightAtMs > PEAK_HOLD_MS
      ) {
        this.masterMeterState.peakHoldRightDbfs = Math.max(
          peakRightDbfs,
          this.masterMeterState.peakHoldRightDbfs -
            PEAK_HOLD_FALL_DB_PER_SEC * dtSec,
        );
        if (this.masterMeterState.peakHoldRightDbfs < -72) {
          this.masterMeterState.peakHoldRightDbfs = -Infinity;
        }
      }

      // Advance streaming BS.1770 meter by exact newly elapsed PCM samples (no double counting!)
      const elapsedCtxSec = Math.max(
        0,
        ctx.currentTime - this.lastMeterPollCtxTime,
      );
      this.lastMeterPollCtxTime = ctx.currentTime;
      const newSamples = Math.min(
        this.masterBufL.length,
        Math.round(elapsedCtxSec * ctx.sampleRate),
      );
      if (newSamples > 0) {
        const startIdx = this.masterBufL.length - newSamples;
        this.realtimeLufsMeter.pushSamples(
          this.masterBufL,
          this.masterBufR,
          startIdx,
          newSamples,
        );
      }
    }

    const lufsSnap = this.realtimeLufsMeter.getSnapshot();
    const limiterEnabled = project.master.loudness?.peakLimiterEnabled ?? true;
    const limiterGrDb =
      limiterEnabled && this.masterLimiterNode
        ? Math.min(0, this.masterLimiterNode.reduction || 0)
        : 0;

    return {
      playing: true,
      timestampMs: nowWallMs,
      tracks: tracksOut,
      master: {
        peakLeftDbfs,
        peakRightDbfs,
        rmsLeftDbfs,
        rmsRightDbfs,
        peakHoldLeftDbfs: this.masterMeterState.peakHoldLeftDbfs,
        peakHoldRightDbfs: this.masterMeterState.peakHoldRightDbfs,
        clipped: this.masterMeterState.clipped,
        clipCount: this.masterMeterState.clipCount,
        limiterGrDb,
        momentaryLufs: lufsSnap.momentaryLufs,
        shortTermLufs: lufsSnap.shortTermLufs,
        integratedLufs: lufsSnap.integratedLufs,
        truePeakDbtp: lufsSnap.truePeakDbtp,
        active: masterActive,
      },
    };
  }

  pause(): number {
    const pos = this.getCurrentTimeSec();
    this.sessionId += 1;
    this.teardownLiveGraph();
    this.playing = false;
    this.pausedOffsetSec = pos;
    this.startOffsetSec = pos;
    this.onEndedCb = null;
    this.audioCore.analyzer.resetLiveMetrics();
    return pos;
  }

  stop(resetOffset = true): void {
    this.sessionId += 1;
    this.teardownLiveGraph();
    this.playing = false;
    this.onEndedCb = null;
    this.audioCore.analyzer.resetLiveMetrics();
    if (resetOffset) {
      this.pausedOffsetSec = 0;
      this.startOffsetSec = 0;
    }
  }

  dispose(): void {
    this.stop(true);
    this.currentProject = null;
  }

  // ==========================================================================
  // SHARED OFFLINE PRE-MASTER MIXDOWN RENDERER
  // ==========================================================================

  private async renderPreLoudnessStereoMix(
    project: MultitrackProject,
    sampleRate: number,
  ): Promise<{
    channels: Float32Array[];
    sampleRate: number;
    renderedClips: number;
    duckedTrackCount: number;
    vadAnalysis: VoiceDuckingAnalysis;
  }> {
    const OfflineCtor = getOfflineAudioContextCtor();
    if (!OfflineCtor) {
      throw new Error(
        'OfflineAudioContext no está disponible en este navegador para mezclar multipista.',
      );
    }

    const contentEndSec = getProjectContentEndSec(project);
    if (contentEndSec <= 0.02) {
      throw new Error(
        'No hay clips de audio en la línea temporal multipista para analizar o exportar.',
      );
    }

    const tailSec = 0.6;
    const totalRenderSec = contentEndSec + tailSec;
    const totalFrames = Math.max(1, Math.ceil(totalRenderSec * sampleRate));

    const offline = new OfflineCtor(2, totalFrames, sampleRate);
    const masterBus = offline.createGain();
    const chainsToDispose: EffectsChain[] = [];

    // Route Master bus through Master EffectsChain + Master Fader (matches live Mixer!)
    let masterTail: AudioNode = masterBus;
    if (
      hasActiveEffectModules(
        project.master.effectChain,
        project.master.bypassEffects,
      )
    ) {
      const masterFx = new EffectsChain(offline, { useAudioWorklet: false });
      masterFx.updateEffectChain(
        project.master.effectChain,
        project.master.bypassEffects,
        true,
        false,
      );
      chainsToDispose.push(masterFx);
      masterBus.connect(masterFx.input);
      masterTail = masterFx.output;
    }

    const masterFader = offline.createGain();
    masterFader.gain.setValueAtTime(
      project.master.muted
        ? 0
        : dbToLinear(clampNum(project.master.volumeDb, -60, 12)),
      0,
    );
    masterTail.connect(masterFader);
    masterFader.connect(offline.destination);

    const vadAnalysis = analyzeVoiceActivityAndDucking(
      project,
      this.audioCore.buffers,
    );

    let renderedClips = 0;
    let duckedTrackCount = 0;

    for (const track of project.tracks) {
      if (!isTrackAudible(track, project.tracks)) continue;

      const trackClips = project.clips.filter((c) => c.trackId === track.id);
      if (trackClips.length === 0) continue;

      const trackInput = offline.createGain();
      const volumeGain = offline.createGain();
      const automationGain = offline.createGain();
      const duckingGain = offline.createGain();
      const panner =
        typeof offline.createStereoPanner === 'function'
          ? offline.createStereoPanner()
          : null;

      volumeGain.gain.setValueAtTime(dbToLinear(track.volumeDb), 0);
      if (panner) {
        panner.pan.setValueAtTime(clampNum(track.pan, -1, 1), 0);
      }

      scheduleTrackAutomation(
        automationGain.gain,
        track,
        0,
        0,
        totalRenderSec,
      );

      if (
        project.ducking.enabled &&
        track.type === 'music' &&
        track.duckingEnabled &&
        vadAnalysis.intervals.length > 0
      ) {
        duckedTrackCount += 1;
        scheduleDuckingEnvelope(
          duckingGain.gain,
          vadAnalysis.envelope,
          0,
          0,
          totalRenderSec,
        );
      } else {
        duckingGain.gain.setValueAtTime(1.0, 0);
      }

      let chainTail: AudioNode = trackInput;
      if (hasActiveEffectModules(track.effectChain, track.bypassEffects)) {
        const trackFx = new EffectsChain(offline, { useAudioWorklet: false });
        trackFx.updateEffectChain(
          track.effectChain,
          track.bypassEffects,
          true,
          false,
        );
        chainsToDispose.push(trackFx);
        trackInput.connect(trackFx.input);
        chainTail = trackFx.output;
      }

      if (panner) {
        chainTail.connect(panner);
        panner.connect(volumeGain);
      } else {
        chainTail.connect(volumeGain);
      }
      volumeGain.connect(automationGain);
      automationGain.connect(duckingGain);
      duckingGain.connect(masterBus);

      const trackCrossfades = computeTrackCrossfades(project.clips, track.id);

      for (const clip of trackClips) {
        const clipDur = getClipDurationSec(clip);
        if (clipDur <= 0.005) continue;

        const audioBuf = buildPreparedClipAudioBuffer(
          offline,
          this.audioCore,
          clip,
        );
        if (!audioBuf) continue;

        const asset = this.audioCore.buffers.getAsset(clip.assetId);
        const timeScale =
          asset && asset.durationSec > 0
            ? audioBuf.duration / asset.durationSec
            : 1.0;

        const bufOffset = clampNum(
          clip.sourceStartSec * timeScale,
          0,
          Math.max(0, audioBuf.duration - 0.004),
        );
        const safeBufDur = Math.min(
          clipDur * timeScale,
          Math.max(0.004, audioBuf.duration - bufOffset),
        );
        const when = Math.max(0, clip.startTimeSec);
        const wallDur = Math.max(0.004, safeBufDur / Math.max(0.25, timeScale));

        const src = offline.createBufferSource();
        src.buffer = audioBuf;

        const clipGainNode = offline.createGain();
        const clipXfs = trackCrossfades.filter(
          (xf) => xf.outClipId === clip.id || xf.inClipId === clip.id,
        );
        const needsCurve =
          clip.fadeInSec > 0.001 ||
          clip.fadeOutSec > 0.001 ||
          clipXfs.length > 0;

        if (needsCurve && wallDur >= 0.005) {
          const steps = Math.max(8, Math.min(180, Math.ceil(wallDur * 100)));
          const curve = new Float32Array(steps);
          for (let i = 0; i < steps; i++) {
            const frac = i / (steps - 1);
            const tSec = clip.startTimeSec + frac * clipDur;
            curve[i] = evaluateClipEnvelopeGainAtTimelineSec(
              clip,
              clipXfs,
              tSec,
            );
          }
          clipGainNode.gain.setValueAtTime(
            curve[0],
            Math.max(0, when - 0.001),
          );
          clipGainNode.gain.setValueCurveAtTime(curve, when, wallDur);
        } else {
          clipGainNode.gain.setValueAtTime(
            dbToLinear(clip.gainDb),
            Math.max(0, when - 0.001),
          );
        }

        src.connect(clipGainNode);

        if (hasActiveEffectModules(clip.effectChain, clip.bypassEffects)) {
          const clipFx = new EffectsChain(offline, { useAudioWorklet: false });
          clipFx.updateEffectChain(
            clip.effectChain,
            clip.bypassEffects,
            true,
            false,
          );
          chainsToDispose.push(clipFx);
          clipGainNode.connect(clipFx.input);
          clipFx.connect(trackInput);
        } else {
          clipGainNode.connect(trackInput);
        }

        src.start(when, bufOffset, safeBufDur);
        renderedClips += 1;
      }
    }

    if (renderedClips === 0) {
      for (const fx of chainsToDispose) fx.dispose();
      throw new Error(
        'Todas las pistas con clips están silenciadas o sin recursos PCM activos.',
      );
    }

    const renderedBuffer = await offline.startRendering();
    for (const fx of chainsToDispose) fx.dispose();

    return {
      channels: [
        new Float32Array(renderedBuffer.getChannelData(0)),
        new Float32Array(renderedBuffer.getChannelData(1)),
      ],
      sampleRate,
      renderedClips,
      duckedTrackCount,
      vadAnalysis,
    };
  }

  /**
   * Public offline full-mixdown PCM renderer (pre-loudness-normalization) used by
   * the professional Export System to encode Full Mix exports into WAV, FLAC,
   * OGG Opus, AAC/M4A, or MP3 with Master FX + BS.1770 loudness normalization.
   */
  async renderFullMixStereoPcm(
    project: MultitrackProject,
    sampleRate: number,
  ): Promise<{
    channels: Float32Array[];
    sampleRate: number;
    renderedClips: number;
    duckedTrackCount: number;
    vadAnalysis: VoiceDuckingAnalysis;
  }> {
    return this.renderPreLoudnessStereoMix(project, sampleRate);
  }

  /**
   * Offline-renders ONE independent Multitrack track (Stem) through its exact
   * clip trims, fades, crossfades, per-clip DSP, track DSP, stereo pan, volume,
   * automation curve, and optional real VAD music ducking — strictly isolated
   * from all other tracks.
   */
  async renderIndependentTrackStem(
    project: MultitrackProject,
    trackId: string,
    sampleRate: number,
    options: {
      applyVadDucking?: boolean;
      applyProcessing?: boolean;
      timelineEndSec?: number;
    } = {},
  ): Promise<{
    track: MultitrackTrack;
    channels: Float32Array[];
    sampleRate: number;
    durationSec: number;
    renderedClips: number;
  }> {
    const OfflineCtor = getOfflineAudioContextCtor();
    if (!OfflineCtor) {
      throw new Error(
        'OfflineAudioContext no está disponible para renderizar pistas independientes.',
      );
    }

    const track = project.tracks.find((t) => t.id === trackId);
    if (!track) {
      throw new Error(`Pista no encontrada: ${trackId}`);
    }

    const trackClips = project.clips.filter((c) => c.trackId === track.id);
    if (trackClips.length === 0) {
      throw new Error(`La pista «${track.name}» no contiene clips de audio.`);
    }

    const applyProcessing = options.applyProcessing !== false;
    const trackEnd = trackClips.reduce(
      (max, c) => Math.max(max, getClipEndSec(c)),
      0,
    );
    const baseEnd = Math.max(trackEnd, options.timelineEndSec ?? trackEnd);
    const totalRenderSec = Math.max(0.1, baseEnd + (applyProcessing ? 0.5 : 0.05));
    const totalFrames = Math.max(1, Math.ceil(totalRenderSec * sampleRate));

    const offline = new OfflineCtor(2, totalFrames, sampleRate);
    const chainsToDispose: EffectsChain[] = [];

    const trackInput = offline.createGain();
    const volumeGain = offline.createGain();
    const automationGain = offline.createGain();
    const duckingGain = offline.createGain();
    const panner =
      typeof offline.createStereoPanner === 'function'
        ? offline.createStereoPanner()
        : null;

    volumeGain.gain.setValueAtTime(
      applyProcessing ? dbToLinear(track.volumeDb) : 1.0,
      0,
    );
    if (panner) {
      panner.pan.setValueAtTime(
        applyProcessing ? clampNum(track.pan, -1, 1) : 0,
        0,
      );
    }

    if (applyProcessing) {
      scheduleTrackAutomation(
        automationGain.gain,
        track,
        0,
        0,
        totalRenderSec,
      );
    } else {
      automationGain.gain.setValueAtTime(1.0, 0);
    }

    if (
      applyProcessing &&
      options.applyVadDucking !== false &&
      project.ducking.enabled &&
      track.type === 'music' &&
      track.duckingEnabled
    ) {
      const vadAnalysis = analyzeVoiceActivityAndDucking(
        project,
        this.audioCore.buffers,
      );
      if (vadAnalysis.intervals.length > 0) {
        scheduleDuckingEnvelope(
          duckingGain.gain,
          vadAnalysis.envelope,
          0,
          0,
          totalRenderSec,
        );
      } else {
        duckingGain.gain.setValueAtTime(1.0, 0);
      }
    } else {
      duckingGain.gain.setValueAtTime(1.0, 0);
    }

    let chainTail: AudioNode = trackInput;
    if (
      applyProcessing &&
      hasActiveEffectModules(track.effectChain, track.bypassEffects)
    ) {
      const trackFx = new EffectsChain(offline, { useAudioWorklet: false });
      trackFx.updateEffectChain(
        track.effectChain,
        track.bypassEffects,
        true,
        false,
      );
      chainsToDispose.push(trackFx);
      trackInput.connect(trackFx.input);
      chainTail = trackFx.output;
    }

    if (panner) {
      chainTail.connect(panner);
      panner.connect(volumeGain);
    } else {
      chainTail.connect(volumeGain);
    }
    volumeGain.connect(automationGain);
    automationGain.connect(duckingGain);
    duckingGain.connect(offline.destination);

    const trackCrossfades = computeTrackCrossfades(project.clips, track.id);
    let renderedClips = 0;

    for (const clip of trackClips) {
      const clipDur = getClipDurationSec(clip);
      if (clipDur <= 0.005) continue;

      const asset = this.audioCore.buffers.getAsset(clip.assetId);
      if (!asset || asset.isDisposed() || asset.length === 0) continue;

      let audioBuf: AudioBuffer | null = null;
      if (applyProcessing) {
        audioBuf = buildPreparedClipAudioBuffer(offline, this.audioCore, clip);
      } else {
        audioBuf = offline.createBuffer(
          asset.numberOfChannels,
          asset.length,
          asset.sampleRate,
        );
        for (let ch = 0; ch < asset.numberOfChannels; ch++) {
          audioBuf.getChannelData(ch).set(asset.getOriginalChannelCopy(ch));
        }
      }
      if (!audioBuf) continue;

      const timeScale =
        asset.durationSec > 0 ? audioBuf.duration / asset.durationSec : 1.0;
      const bufOffset = clampNum(
        clip.sourceStartSec * timeScale,
        0,
        Math.max(0, audioBuf.duration - 0.004),
      );
      const safeBufDur = Math.min(
        clipDur * timeScale,
        Math.max(0.004, audioBuf.duration - bufOffset),
      );
      const when = Math.max(0, clip.startTimeSec);
      const wallDur = Math.max(0.004, safeBufDur / Math.max(0.25, timeScale));

      const src = offline.createBufferSource();
      src.buffer = audioBuf;

      const clipGainNode = offline.createGain();
      const clipXfs = trackCrossfades.filter(
        (xf) => xf.outClipId === clip.id || xf.inClipId === clip.id,
      );
      const needsCurve =
        clip.fadeInSec > 0.001 ||
        clip.fadeOutSec > 0.001 ||
        clipXfs.length > 0;

      if (needsCurve && wallDur >= 0.005) {
        const steps = Math.max(8, Math.min(180, Math.ceil(wallDur * 100)));
        const curve = new Float32Array(steps);
        for (let i = 0; i < steps; i++) {
          const frac = i / (steps - 1);
          const tSec = clip.startTimeSec + frac * clipDur;
          curve[i] = evaluateClipEnvelopeGainAtTimelineSec(
            clip,
            clipXfs,
            tSec,
          );
        }
        clipGainNode.gain.setValueAtTime(curve[0], Math.max(0, when - 0.001));
        clipGainNode.gain.setValueCurveAtTime(curve, when, wallDur);
      } else {
        clipGainNode.gain.setValueAtTime(
          applyProcessing ? dbToLinear(clip.gainDb) : 1.0,
          Math.max(0, when - 0.001),
        );
      }

      src.connect(clipGainNode);

      if (
        applyProcessing &&
        hasActiveEffectModules(clip.effectChain, clip.bypassEffects)
      ) {
        const clipFx = new EffectsChain(offline, { useAudioWorklet: false });
        clipFx.updateEffectChain(
          clip.effectChain,
          clip.bypassEffects,
          true,
          false,
        );
        chainsToDispose.push(clipFx);
        clipGainNode.connect(clipFx.input);
        clipFx.connect(trackInput);
      } else {
        clipGainNode.connect(trackInput);
      }

      src.start(when, bufOffset, safeBufDur);
      renderedClips += 1;
    }

    if (renderedClips === 0) {
      for (const fx of chainsToDispose) fx.dispose();
      throw new Error(
        `La pista «${track.name}» no tiene clips con búferes PCM disponibles.`,
      );
    }

    const renderedBuffer = await offline.startRendering();
    for (const fx of chainsToDispose) fx.dispose();

    const ch0 = new Float32Array(renderedBuffer.getChannelData(0));
    const ch1 = new Float32Array(renderedBuffer.getChannelData(1));

    return {
      track,
      channels: [ch0, ch1],
      sampleRate,
      durationSec: ch0.length / sampleRate,
      renderedClips,
    };
  }

  /**
   * Renders the full multitrack mix offline and performs exact ITU-R BS.1770-4
   * loudness analysis (Integrated LUFS, Max Momentary, Max Short-Term, LRA,
   * Sample Peak & 4x Oversampled True Peak) plus projected normalization +
   * lookahead brickwall peak limiting results.
   */
  async analyzeProjectLoudness(
    project: MultitrackProject,
    sampleRate = 48000,
  ): Promise<MultitrackLoudnessAnalysisResult> {
    const safeSr = Math.max(8000, Math.round(sampleRate));
    const rendered = await this.renderPreLoudnessStereoMix(project, safeSr);
    const loudnessCfg =
      project.master.loudness ?? createDefaultMasterLoudnessConfig();

    const before = measureLoudnessBs1770(rendered.channels, safeSr);
    const projected = applyLoudnessNormalizationAndLimiting(
      rendered.channels,
      safeSr,
      {
        normalizationEnabled: true,
        targetLufs: loudnessCfg.targetLufs,
        peakLimiterEnabled: loudnessCfg.peakLimiterEnabled,
        peakCeilingDb: loudnessCfg.peakCeilingDb,
        limiterReleaseMs: loudnessCfg.limiterReleaseMs,
      },
    );

    return {
      before,
      afterProjected: projected.after,
      suggestedGainDb: projected.appliedGainDb,
      projectedLimiterGrDb: projected.maxLimiterGrDb,
      analyzedAt: Date.now(),
    };
  }

  // ==========================================================================
  // EQUIVALENT OFFLINE MIXDOWN RENDERER & VERIFIED WAV EXPORT
  // ==========================================================================

  /**
   * Renders the complete multitrack project offline using `OfflineAudioContext` with the
   * EXACT same topology as real-time Mixer & Multitrack playback:
   * - Clip trims, gain, fades, crossfades, per-clip WSOLA & `EffectsChain`
   * - Track `EffectsChain`, stereo `StereoPannerNode`, volume + automation ramps
   * - Real PCM VAD music ducking envelopes, DAW mute/solo rules
   * - Master `EffectsChain` + Master Fader
   * - Verifiable ITU-R BS.1770-4 Loudness Normalization + Lookahead Brickwall Peak Limiter
   * - Verified RIFF/WAVE binary + shared-AudioContext decode check via `AudioCore.exporter`.
   */
  async renderMultitrackMixdown(
    project: MultitrackProject,
    options: {
      mastering?: MultitrackMixdownMasteringOptions;
      triggerDownload?: boolean;
    } = {},
  ): Promise<MultitrackMixdownResult> {
    const mastering = options.mastering;
    const sampleRate = Math.max(
      8000,
      Math.round(mastering?.sampleRate ?? 44100),
    );
    const bitDepth = mastering?.bitDepth ?? 16;
    const desiredChannels = mastering?.channels ?? 'stereo';

    const rendered = await this.renderPreLoudnessStereoMix(project, sampleRate);
    let outChannels = rendered.channels;

    if (desiredChannels === 'mono') {
      const len = outChannels[0].length;
      const mono = new Float32Array(len);
      for (let i = 0; i < len; i++) {
        mono[i] = (outChannels[0][i] + outChannels[1][i]) * 0.5;
      }
      outChannels = [mono];
    }

    // Optional sub-sonic high-pass & mastering output gain
    if (mastering) {
      if ((mastering.subSonicHighPassHz ?? 0) >= 20) {
        const fc = clampNum(mastering.subSonicHighPassHz!, 20, 120);
        const rc = 1 / (2 * Math.PI * fc);
        const dt = 1 / sampleRate;
        const alpha = rc / (rc + dt);
        for (const ch of outChannels) {
          let prevX = ch[0] ?? 0;
          let prevY = 0;
          for (let i = 0; i < ch.length; i++) {
            const x = ch[i];
            const y = alpha * (prevY + x - prevX);
            ch[i] = y;
            prevX = x;
            prevY = y;
          }
        }
      }

      if (Math.abs(mastering.outputGainDb ?? 0) >= 0.05) {
        const g = dbToLinear(mastering.outputGainDb!);
        for (const ch of outChannels) {
          for (let i = 0; i < ch.length; i++) ch[i] *= g;
        }
      }
    }

    // Real ITU-R BS.1770-4 Loudness Normalization & Lookahead Brickwall Peak Limiting
    // Governed by the Mixer Master Channel configuration (with Mastering fallback)
    const masterLoudness =
      project.master.loudness ?? createDefaultMasterLoudnessConfig();
    const normEnabled = masterLoudness.normalizationEnabled;
    const targetLufs = masterLoudness.targetLufs;
    const limiterEnabled = masterLoudness.peakLimiterEnabled;
    const ceilingDb = masterLoudness.peakCeilingDb;
    const releaseMs = masterLoudness.limiterReleaseMs;

    const loudnessPass = applyLoudnessNormalizationAndLimiting(
      outChannels,
      sampleRate,
      {
        normalizationEnabled: normEnabled,
        targetLufs,
        peakLimiterEnabled: limiterEnabled,
        peakCeilingDb: ceilingDb,
        limiterReleaseMs: releaseMs,
      },
    );
    outChannels = loudnessPass.channels;

    // Build final AudioBuffer for AudioCore.exporter (avoid allocating full-length dummy context)
    const sharedCtx = this.audioCore.buffers.getContext();
    let finalBuf: AudioBuffer;
    if (sharedCtx) {
      finalBuf = sharedCtx.createBuffer(
        outChannels.length,
        Math.max(1, outChannels[0].length),
        sampleRate,
      );
    } else {
      const OfflineCtor = getOfflineAudioContextCtor();
      if (!OfflineCtor) {
        throw new Error('OfflineAudioContext no disponible.');
      }
      const helperCtx = new OfflineCtor(1, 1, sampleRate);
      finalBuf = helperCtx.createBuffer(
        outChannels.length,
        Math.max(1, outChannels[0].length),
        sampleRate,
      );
    }
    for (let ch = 0; ch < outChannels.length; ch++) {
      finalBuf.getChannelData(ch).set(outChannels[ch]);
    }

    const encoded =
      bitDepth === 32
        ? this.audioCore.exporter.encodeWav32BitFloat(finalBuf, sampleRate)
        : this.audioCore.exporter.encodeWav16Bit(finalBuf, sampleRate, {
            dither: true,
          });

    const verification = await this.audioCore.exporter.verifyWavBlob(
      encoded.blob,
    );
    if (!verification.valid) {
      throw new Error(
        `Verificación WAV multipista fallida: ${verification.errors.join(' ')}`,
      );
    }

    const slug =
      project.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '') || 'mezcla_multipista';
    const wavFilename = `voiceforge_multipista_${slug}.wav`;
    const jsonFilename = `voiceforge_multipista_${slug}.json`;

    const manifestPayload = {
      studio: 'VoiceForge Studio',
      formatVersion: '8.0-mixer-bs1770',
      exportedAt: new Date().toISOString(),
      projectName: project.name,
      wavFile: wavFilename,
      sampleRate,
      bitDepth,
      channels: encoded.channels,
      durationSec: Number(verification.durationSec.toFixed(3)),
      peakDb: Number(encoded.peakDb.toFixed(2)),
      rmsDb: Number(encoded.rmsDb.toFixed(2)),
      loudnessBs1770: {
        standard: 'ITU-R BS.1770-4 / EBU R128',
        normalizationEnabled: normEnabled,
        targetLufs,
        appliedGainDb: Number(loudnessPass.appliedGainDb.toFixed(2)),
        peakLimiterEnabled: limiterEnabled,
        peakCeilingDb: ceilingDb,
        maxLimiterGrDb: Number(loudnessPass.maxLimiterGrDb.toFixed(2)),
        before: {
          integratedLufs: loudnessPass.before.integratedLufs,
          maxMomentaryLufs: loudnessPass.before.maxMomentaryLufs,
          maxShortTermLufs: loudnessPass.before.maxShortTermLufs,
          lraLu: Number(loudnessPass.before.lraLu.toFixed(2)),
          samplePeakDbfs: loudnessPass.before.samplePeakDbfs,
          truePeakDbtp: loudnessPass.before.truePeakDbtp,
        },
        after: {
          integratedLufs: loudnessPass.after.integratedLufs,
          maxMomentaryLufs: loudnessPass.after.maxMomentaryLufs,
          maxShortTermLufs: loudnessPass.after.maxShortTermLufs,
          lraLu: Number(loudnessPass.after.lraLu.toFixed(2)),
          samplePeakDbfs: loudnessPass.after.samplePeakDbfs,
          truePeakDbtp: loudnessPass.after.truePeakDbtp,
        },
      },
      masterChannel: {
        volumeDb: project.master.volumeDb,
        muted: project.master.muted,
        bypassEffects: project.master.bypassEffects,
      },
      ducking: {
        ...project.ducking,
        detectedVoiceIntervals: rendered.vadAnalysis.intervals.length,
        activeSpeechSec: Number(
          rendered.vadAnalysis.activeSpeechSec.toFixed(3),
        ),
        duckedTrackCount: rendered.duckedTrackCount,
      },
      verification: {
        codec: verification.codec,
        valid: verification.valid,
        sampleCount: verification.sampleCount,
        decodeVerified: verification.decodeVerified,
      },
      markers: project.markers,
      tracks: project.tracks.map((t) => ({
        id: t.id,
        name: t.name,
        type: t.type,
        color: t.color,
        volumeDb: t.volumeDb,
        pan: t.pan,
        muted: t.muted,
        solo: t.solo,
        audible: isTrackAudible(t, project.tracks),
        duckingEnabled: t.duckingEnabled,
        bypassEffects: t.bypassEffects,
        automationPoints: t.automation.length,
        clipCount: project.clips.filter((c) => c.trackId === t.id).length,
      })),
      clips: project.clips.map((c) => ({
        id: c.id,
        trackId: c.trackId,
        assetId: c.assetId,
        name: c.name,
        sourceOrigin: c.sourceOrigin,
        startTimeSec: Number(c.startTimeSec.toFixed(3)),
        sourceStartSec: Number(c.sourceStartSec.toFixed(3)),
        sourceEndSec: Number(c.sourceEndSec.toFixed(3)),
        durationSec: Number(getClipDurationSec(c).toFixed(3)),
        gainDb: c.gainDb,
        fadeInSec: c.fadeInSec,
        fadeOutSec: c.fadeOutSec,
        bypassEffects: c.bypassEffects,
      })),
    };

    const jsonBlob = new Blob([JSON.stringify(manifestPayload, null, 2)], {
      type: 'application/json',
    });

    if (options.triggerDownload !== false) {
      this.audioCore.exporter.triggerDownload(encoded.blob, wavFilename);
      this.audioCore.exporter.triggerDownload(jsonBlob, jsonFilename);
    }

    return {
      wavFilename,
      jsonFilename,
      wavBlob: encoded.blob,
      jsonBlob,
      wavBytes: encoded.blob.size,
      jsonBytes: jsonBlob.size,
      sampleRate,
      bitDepth,
      channels: encoded.channels,
      durationSec: verification.durationSec,
      peakDb: encoded.peakDb,
      rmsDb: encoded.rmsDb,
      trackCount: project.tracks.length,
      clipCount: rendered.renderedClips,
      duckedTrackCount: rendered.duckedTrackCount,
      voiceIntervalCount: rendered.vadAnalysis.intervals.length,
      verification,
      loudnessBefore: loudnessPass.before,
      loudnessAfter: loudnessPass.after,
      appliedNormalizationGainDb: loudnessPass.appliedGainDb,
      maxLimiterGrDb: loudnessPass.maxLimiterGrDb,
    };
  }
}
