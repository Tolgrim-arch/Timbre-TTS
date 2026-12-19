/**
 * Modular, Dynamically Reorderable, Click-Free Web Audio DSP Graph (`EffectsChain`)
 * for VoiceForge Studio.
 *
 * Key real-time DSP guarantees:
 * - Every individual real-time effect stage has a true internal parallel dry/wet
 *   bypass `GainNode` pair (`moduleDryGain`, `moduleWetGain`) so toggling **Bypass
 *   individual** mid-playback crossfades cleanly in ~15 ms WITHOUT tearing down or
 *   disconnecting the running audio graph and without clicks!
 * - **Hot-reordering (`updateOrder`)** re-routes inter-stage connections with a brief
 *   (~10 ms) safety dip envelope on the wet bus without stopping the playing
 *   `AudioBufferSourceNode`.
 * - **Dual-`ConvolverNode` crossfade** for live Reverb IR parameter updates (`decaySec`,
 *   `roomSize`, `dampingHz`) swaps convolvers over 20 ms with zero pops or restarts.
 * - **Comprehensive `smoothAudioParam`** (`cancelAndHoldAtTime` + `setTargetAtTime`
 *   with 12–20 ms time constant) on ALL Web Audio `AudioParam`s.
 * - Exposes Pre-FX `inputAnalyser` for live Pre-FX Peak/RMS & FFT spectrum tapping.
 */

import {
  DSP_CONSTANTS,
  buildSoftCeilingCurve,
  smoothAudioParam,
} from './dsp/dspAlgorithms';
import {
  AudioDspParams,
  DEFAULT_AUDIO_DSP_PARAMS,
  clampNum,
  dbToLinear,
  linearToDb,
} from './types';
import {
  EffectChainConfig,
  EffectModuleInstance,
  EffectModuleType,
  EffectsChainLiveTelemetry,
  SaturationMode,
  buildIdentityWaveshaperCurve,
  buildWarmthHarmonicCurve,
  buildWaveshaperCurve,
  createDefaultEffectChainConfig,
  getEffectChainRoutingOrderSignature,
  getOrGenerateParametricStereoIr,
  getSortedModules,
  legacyDspToEffectChainConfig,
} from './effects';
import {
  VOICEFORGE_DEESSER_WORKLET_NAME,
  VOICEFORGE_DSP_WORKLET_NAME,
  VOICEFORGE_LIMITER_WORKLET_NAME,
  VOICEFORGE_NOISE_GATE_WORKLET_NAME,
} from './worklets/voiceForgeDspProcessor';

export interface EffectsChainOptions {
  /** Whether the AudioWorklet processors are registered on this live AudioContext. */
  useAudioWorklet?: boolean;
  /** Restrict graph wiring to a specific subset of real-time module types (used by segmented AudioRenderer). */
  allowedRealtimeTypes?: EffectModuleType[];
  /** Callback invoked with master output peak/RMS/clipping telemetry from AudioWorklet. */
  onMeterTelemetry?: (msg: {
    peakLinear: number;
    rmsLinear: number;
    clippedSamples: number;
  }) => void;
}

interface StageEndpoints {
  input: GainNode;
  procInput: GainNode;
  procOutput: GainNode;
  moduleDryGain: GainNode;
  moduleWetGain: GainNode;
  output: GainNode;
}

const IDENTITY_CURVE = buildIdentityWaveshaperCurve();
const DEFAULT_SAFETY_LIMITER_CURVE = buildSoftCeilingCurve(-0.2);

export class EffectsChain {
  readonly input: GainNode;
  readonly output: GainNode;

  private readonly ctx: BaseAudioContext;
  private readonly isOffline: boolean;
  private readonly allowedRealtimeTypes: Set<EffectModuleType> | null;

  // True Global A/B Bypass parallel branches & hot-reorder safety envelope
  private readonly dryBypassGain: GainNode;
  private readonly wetEntry: GainNode;
  private readonly wetTailEntry: GainNode;
  private readonly reorderEnvelopeGain: GainNode;
  private readonly wetOutputGain: GainNode;
  private reorderTimerId: number | null = null;

  // Pre-FX Input Analyser for live Pre-FX Peak/RMS & FFT spectrum tap
  private readonly inputAnalyser: AnalyserNode | null = null;
  private readonly inputTimeScratch: Float32Array<ArrayBuffer> | null = null;

  // Master telemetry & optional global safety limiter
  private readonly masterWorklet: AudioWorkletNode | null = null;
  private readonly globalSafetyLimiter: WaveShaperNode;

  // --- ALL 12 MODULAR REAL-TIME STAGES (each with internal dry/wet bypass pair) ---
  private readonly stages = new Map<EffectModuleType, StageEndpoints>();
  private readonly stageEnabledMap = new Map<EffectModuleType, boolean>();

  // 1. Gain
  private readonly gainNode: GainNode;

  // 2. Filters (Cascaded 12/24 dB/oct Butterworth HPF + LPF)
  private readonly hpf1: BiquadFilterNode;
  private readonly hpf2: BiquadFilterNode;
  private readonly lpf1: BiquadFilterNode;
  private readonly lpf2: BiquadFilterNode;
  private readonly fltHpfBypass1: GainNode;
  private readonly fltHpfActive1: GainNode;
  private readonly fltHpfSum1: GainNode;
  private readonly fltHpfBypass2: GainNode;
  private readonly fltHpfActive2: GainNode;
  private readonly fltHpfSum2: GainNode;
  private readonly fltLpfBypass1: GainNode;
  private readonly fltLpfActive1: GainNode;
  private readonly fltLpfSum1: GainNode;
  private readonly fltLpfBypass2: GainNode;
  private readonly fltLpfActive2: GainNode;

  // 3. Noise Gate (AudioWorklet with clean pass-through fallback)
  private readonly noiseGateWorklet: AudioWorkletNode | null = null;

  // 4. 4-Band Parametric EQ
  private readonly eqBands: BiquadFilterNode[] = [];

  // 5. De-esser (AudioWorklet split-band with safe peaking fallback)
  private readonly deEsserWorklet: AudioWorkletNode | null = null;
  private readonly deEsserFallbackFilter: BiquadFilterNode;

  // 6. Compressor
  private readonly compNode: DynamicsCompressorNode;
  private readonly compMakeup: GainNode;

  // 7. Vocal Presence
  private readonly presencePeak: BiquadFilterNode;
  private readonly presenceAir: BiquadFilterNode;

  // 8. Warmth
  private readonly warmthShelf: BiquadFilterNode;
  private readonly warmthShaper: WaveShaperNode;
  private readonly warmthDry: GainNode;
  private readonly warmthWet: GainNode;
  private lastWarmthCurveKey = '';

  // 9. Soft Saturation (4x oversample WaveShaper + Tone LPF + Wet/Dry + Output)
  private readonly satDriveGain: GainNode;
  private readonly satShaper: WaveShaperNode;
  private readonly satToneLpf: BiquadFilterNode;
  private readonly satDry: GainNode;
  private readonly satWet: GainNode;
  private readonly satOutput: GainNode;
  private lastSatCurveKey = '';

  // 10. Delay (DelayNode + filtered feedback loop + Wet/Dry)
  private readonly delayNode: DelayNode;
  private readonly delayFeedback: GainNode;
  private readonly delayLowCut: BiquadFilterNode;
  private readonly delayHighCut: BiquadFilterNode;
  private readonly delayDry: GainNode;
  private readonly delayWet: GainNode;

  // 11. Reverb (Pre-delay + Dual-ConvolverNode crossfade + Wet/Dry)
  private readonly reverbPreDelay: DelayNode;
  private readonly reverbConvolverA: ConvolverNode;
  private readonly reverbConvolverB: ConvolverNode;
  private readonly reverbConvolverAGain: GainNode;
  private readonly reverbConvolverBGain: GainNode;
  private readonly reverbWetSum: GainNode;
  private readonly reverbDry: GainNode;
  private readonly reverbWet: GainNode;
  private activeReverbSlot: 'A' | 'B' = 'A';
  private lastReverbIrKey = '';

  // 12. Limiter (Input drive + fast DynamicsCompressorNode + AudioWorklet/Soft-clip ceiling)
  private readonly limiterDrive: GainNode;
  private readonly limiterComp: DynamicsCompressorNode;
  private readonly limiterWorklet: AudioWorkletNode | null = null;
  private readonly limiterFallbackShaper: WaveShaperNode;
  private lastLimiterCeilingKey = '';

  // Dynamic routing state (tracks structural order ONLY — individual bypass never disconnects!)
  private currentRoutingOrderSignature = '';
  private currentWiredOrder: EffectModuleType[] = [];
  private currentGlobalBypass = false;
  private disposed = false;

  // Live module telemetry state
  private telemetry: EffectsChainLiveTelemetry = {
    inputPeakDb: -96,
    inputRmsDb: -96,
    outputPeakDb: -96,
    outputRmsDb: -96,
    compressorReductionDb: 0,
    limiterReductionDb: 0,
    limiterCeilingHit: false,
    noiseGateOpen: true,
    noiseGateReductionDb: 0,
    deEsserReductionDb: 0,
    deEsserSibilanceDb: -96,
    timestampMs: 0,
  };

  private readonly allNodesToDisconnect: AudioNode[] = [];

  constructor(ctx: BaseAudioContext, options: EffectsChainOptions = {}) {
    this.ctx = ctx;
    this.isOffline =
      typeof OfflineAudioContext !== 'undefined' &&
      ctx instanceof OfflineAudioContext;
    this.allowedRealtimeTypes = options.allowedRealtimeTypes
      ? new Set(options.allowedRealtimeTypes)
      : null;

    const nyquist = ctx.sampleRate * 0.46;
    const track = <T extends AudioNode>(node: T): T => {
      this.allNodesToDisconnect.push(node);
      return node;
    };

    /**
     * Creates a modular stage wrapper with a true internal parallel dry/wet
     * bypass `GainNode` pair (`moduleDryGain`, `moduleWetGain`) so toggling
     * individual module bypass crossfades cleanly in ~15 ms without ever
     * tearing down or disconnecting the live graph.
     */
    const makeEndpoints = (type: EffectModuleType): StageEndpoints => {
      const input = track(ctx.createGain());
      const procInput = track(ctx.createGain());
      const procOutput = track(ctx.createGain());
      const moduleDryGain = track(ctx.createGain());
      const moduleWetGain = track(ctx.createGain());
      const output = track(ctx.createGain());

      // Dry bypass path inside this module
      input.connect(moduleDryGain);
      moduleDryGain.connect(output);
      // Processed wet path inside this module
      input.connect(procInput);
      procOutput.connect(moduleWetGain);
      moduleWetGain.connect(output);

      // Default neutral state until first updateEffectChain
      moduleDryGain.gain.setValueAtTime(1, ctx.currentTime);
      moduleWetGain.gain.setValueAtTime(0, ctx.currentTime);

      const ep: StageEndpoints = {
        input,
        procInput,
        procOutput,
        moduleDryGain,
        moduleWetGain,
        output,
      };
      this.stages.set(type, ep);
      this.stageEnabledMap.set(type, false);
      return ep;
    };

    this.input = track(ctx.createGain());
    this.output = track(ctx.createGain());
    this.dryBypassGain = track(ctx.createGain());
    this.wetEntry = track(ctx.createGain());
    this.wetTailEntry = track(ctx.createGain());
    this.reorderEnvelopeGain = track(ctx.createGain());
    this.reorderEnvelopeGain.gain.setValueAtTime(1, ctx.currentTime);
    this.wetOutputGain = track(ctx.createGain());

    if (!this.isOffline) {
      const inAn = track(ctx.createAnalyser());
      inAn.fftSize = 2048;
      inAn.smoothingTimeConstant = 0.72;
      this.input.connect(inAn);
      this.inputAnalyser = inAn;
      this.inputTimeScratch = new Float32Array(new ArrayBuffer(inAn.fftSize * 4));
    }

    // Dry global bypass branch
    this.input.connect(this.dryBypassGain);
    this.dryBypassGain.connect(this.output);
    // Wet chain entry
    this.input.connect(this.wetEntry);

    // --- 1. GAIN STAGE ---
    const epGain = makeEndpoints('gain');
    this.gainNode = track(ctx.createGain());
    epGain.procInput.connect(this.gainNode);
    this.gainNode.connect(epGain.procOutput);

    // --- 2. FILTERS STAGE (HPF 12/24 + LPF 12/24) ---
    const epFlt = makeEndpoints('filters');
    this.hpf1 = track(ctx.createBiquadFilter());
    this.hpf1.type = 'highpass';
    this.hpf2 = track(ctx.createBiquadFilter());
    this.hpf2.type = 'highpass';
    this.lpf1 = track(ctx.createBiquadFilter());
    this.lpf1.type = 'lowpass';
    this.lpf2 = track(ctx.createBiquadFilter());
    this.lpf2.type = 'lowpass';

    this.fltHpfBypass1 = track(ctx.createGain());
    this.fltHpfActive1 = track(ctx.createGain());
    this.fltHpfSum1 = track(ctx.createGain());
    this.fltHpfBypass2 = track(ctx.createGain());
    this.fltHpfActive2 = track(ctx.createGain());
    this.fltHpfSum2 = track(ctx.createGain());
    this.fltLpfBypass1 = track(ctx.createGain());
    this.fltLpfActive1 = track(ctx.createGain());
    this.fltLpfSum1 = track(ctx.createGain());
    this.fltLpfBypass2 = track(ctx.createGain());
    this.fltLpfActive2 = track(ctx.createGain());

    epFlt.procInput.connect(this.fltHpfBypass1);
    this.fltHpfBypass1.connect(this.fltHpfSum1);
    epFlt.procInput.connect(this.hpf1);
    this.hpf1.connect(this.fltHpfActive1);
    this.fltHpfActive1.connect(this.fltHpfSum1);

    this.fltHpfSum1.connect(this.fltHpfBypass2);
    this.fltHpfBypass2.connect(this.fltHpfSum2);
    this.fltHpfSum1.connect(this.hpf2);
    this.hpf2.connect(this.fltHpfActive2);
    this.fltHpfActive2.connect(this.fltHpfSum2);

    this.fltHpfSum2.connect(this.fltLpfBypass1);
    this.fltLpfBypass1.connect(this.fltLpfSum1);
    this.fltHpfSum2.connect(this.lpf1);
    this.lpf1.connect(this.fltLpfActive1);
    this.fltLpfActive1.connect(this.fltLpfSum1);

    this.fltLpfSum1.connect(this.fltLpfBypass2);
    this.fltLpfBypass2.connect(epFlt.procOutput);
    this.fltLpfSum1.connect(this.lpf2);
    this.lpf2.connect(this.fltLpfActive2);
    this.fltLpfActive2.connect(epFlt.procOutput);

    // --- 3. NOISE GATE STAGE ---
    const epGate = makeEndpoints('noise_gate');
    if (
      !this.isOffline &&
      options.useAudioWorklet &&
      typeof AudioWorkletNode !== 'undefined'
    ) {
      try {
        const gw = track(
          new AudioWorkletNode(ctx, VOICEFORGE_NOISE_GATE_WORKLET_NAME, {
            numberOfInputs: 1,
            numberOfOutputs: 1,
            outputChannelCount: [2],
          }),
        );
        gw.port.onmessage = (ev: MessageEvent) => {
          const d = ev.data;
          if (d && d.type === 'gate_meter') {
            this.telemetry.noiseGateOpen = Boolean(d.open);
            this.telemetry.noiseGateReductionDb =
              Number(d.gainReductionDb) || 0;
            this.telemetry.timestampMs = performance.now();
          }
        };
        this.noiseGateWorklet = gw;
        epGate.procInput.connect(gw);
        gw.connect(epGate.procOutput);
      } catch {
        epGate.procInput.connect(epGate.procOutput);
      }
    } else {
      epGate.procInput.connect(epGate.procOutput);
    }

    // --- 4. 4-BAND PARAMETRIC EQ STAGE ---
    const epEq = makeEndpoints('parametric_eq');
    let prevEq: AudioNode = epEq.procInput;
    for (let i = 0; i < 4; i++) {
      const band = track(ctx.createBiquadFilter());
      band.type = i === 0 ? 'lowshelf' : i === 3 ? 'highshelf' : 'peaking';
      band.gain.value = 0;
      prevEq.connect(band);
      prevEq = band;
      this.eqBands.push(band);
    }
    prevEq.connect(epEq.procOutput);

    // --- 5. DE-ESSER STAGE ---
    const epDe = makeEndpoints('de_esser');
    this.deEsserFallbackFilter = track(ctx.createBiquadFilter());
    this.deEsserFallbackFilter.type = 'peaking';
    this.deEsserFallbackFilter.frequency.value = Math.min(nyquist, 6500);
    this.deEsserFallbackFilter.Q.value = 2.8;
    this.deEsserFallbackFilter.gain.value = 0;

    if (
      !this.isOffline &&
      options.useAudioWorklet &&
      typeof AudioWorkletNode !== 'undefined'
    ) {
      try {
        const dw = track(
          new AudioWorkletNode(ctx, VOICEFORGE_DEESSER_WORKLET_NAME, {
            numberOfInputs: 1,
            numberOfOutputs: 1,
            outputChannelCount: [2],
          }),
        );
        dw.port.onmessage = (ev: MessageEvent) => {
          const d = ev.data;
          if (d && d.type === 'deesser_meter') {
            this.telemetry.deEsserReductionDb = Number(d.reductionDb) || 0;
            this.telemetry.deEsserSibilanceDb = Number(d.sibilanceDb) || -96;
            this.telemetry.timestampMs = performance.now();
          }
        };
        this.deEsserWorklet = dw;
        epDe.procInput.connect(dw);
        dw.connect(epDe.procOutput);
      } catch {
        epDe.procInput.connect(this.deEsserFallbackFilter);
        this.deEsserFallbackFilter.connect(epDe.procOutput);
      }
    } else {
      epDe.procInput.connect(this.deEsserFallbackFilter);
      this.deEsserFallbackFilter.connect(epDe.procOutput);
    }

    // --- 6. COMPRESSOR STAGE ---
    const epComp = makeEndpoints('compressor');
    this.compNode = track(ctx.createDynamicsCompressor());
    this.compMakeup = track(ctx.createGain());
    epComp.procInput.connect(this.compNode);
    this.compNode.connect(this.compMakeup);
    this.compMakeup.connect(epComp.procOutput);

    // --- 7. VOCAL PRESENCE STAGE ---
    const epPres = makeEndpoints('vocal_presence');
    this.presencePeak = track(ctx.createBiquadFilter());
    this.presencePeak.type = 'peaking';
    this.presencePeak.Q.value = 1.15;
    this.presenceAir = track(ctx.createBiquadFilter());
    this.presenceAir.type = 'highshelf';
    this.presenceAir.frequency.value = Math.min(nyquist, 8500);
    epPres.procInput.connect(this.presencePeak);
    this.presencePeak.connect(this.presenceAir);
    this.presenceAir.connect(epPres.procOutput);

    // --- 8. WARMTH STAGE ---
    const epWarm = makeEndpoints('warmth');
    this.warmthShelf = track(ctx.createBiquadFilter());
    this.warmthShelf.type = 'lowshelf';
    this.warmthShelf.frequency.value = Math.min(nyquist, 195);
    this.warmthShaper = track(ctx.createWaveShaper());
    this.warmthShaper.oversample = '2x';
    this.warmthShaper.curve = IDENTITY_CURVE;
    this.warmthDry = track(ctx.createGain());
    this.warmthWet = track(ctx.createGain());

    epWarm.procInput.connect(this.warmthShelf);
    this.warmthShelf.connect(this.warmthDry);
    this.warmthDry.connect(epWarm.procOutput);
    this.warmthShelf.connect(this.warmthShaper);
    this.warmthShaper.connect(this.warmthWet);
    this.warmthWet.connect(epWarm.procOutput);

    // --- 9. SOFT SATURATION STAGE (4x oversample) ---
    const epSat = makeEndpoints('soft_saturation');
    this.satDriveGain = track(ctx.createGain());
    this.satShaper = track(ctx.createWaveShaper());
    this.satShaper.oversample = '4x';
    this.satShaper.curve = IDENTITY_CURVE;
    this.satToneLpf = track(ctx.createBiquadFilter());
    this.satToneLpf.type = 'lowpass';
    this.satToneLpf.frequency.value = Math.min(nyquist, 9500);
    this.satToneLpf.Q.value = 0.71;
    this.satDry = track(ctx.createGain());
    this.satWet = track(ctx.createGain());
    this.satOutput = track(ctx.createGain());

    epSat.procInput.connect(this.satDry);
    this.satDry.connect(this.satOutput);
    epSat.procInput.connect(this.satDriveGain);
    this.satDriveGain.connect(this.satShaper);
    this.satShaper.connect(this.satToneLpf);
    this.satToneLpf.connect(this.satWet);
    this.satWet.connect(this.satOutput);
    this.satOutput.connect(epSat.procOutput);

    // --- 10. DELAY STAGE ---
    const epDly = makeEndpoints('delay');
    this.delayNode = track(ctx.createDelay(1.2));
    this.delayFeedback = track(ctx.createGain());
    this.delayLowCut = track(ctx.createBiquadFilter());
    this.delayLowCut.type = 'highpass';
    this.delayHighCut = track(ctx.createBiquadFilter());
    this.delayHighCut.type = 'lowpass';
    this.delayDry = track(ctx.createGain());
    this.delayWet = track(ctx.createGain());

    epDly.procInput.connect(this.delayDry);
    this.delayDry.connect(epDly.procOutput);
    epDly.procInput.connect(this.delayNode);
    this.delayNode.connect(this.delayLowCut);
    this.delayLowCut.connect(this.delayHighCut);
    this.delayHighCut.connect(this.delayWet);
    this.delayWet.connect(epDly.procOutput);
    this.delayHighCut.connect(this.delayFeedback);
    this.delayFeedback.connect(this.delayNode);

    // --- 11. REVERB STAGE (Pre-delay + Dual-ConvolverNode crossfade + Wet/Dry) ---
    const epRev = makeEndpoints('reverb');
    this.reverbPreDelay = track(ctx.createDelay(0.2));
    this.reverbConvolverA = track(ctx.createConvolver());
    this.reverbConvolverB = track(ctx.createConvolver());
    this.reverbConvolverAGain = track(ctx.createGain());
    this.reverbConvolverBGain = track(ctx.createGain());
    this.reverbWetSum = track(ctx.createGain());
    this.reverbDry = track(ctx.createGain());
    this.reverbWet = track(ctx.createGain());

    this.reverbConvolverAGain.gain.setValueAtTime(1, ctx.currentTime);
    this.reverbConvolverBGain.gain.setValueAtTime(0, ctx.currentTime);
    this.applyReverbImpulseResponse(1.35, 5800, 48, true);

    epRev.procInput.connect(this.reverbDry);
    this.reverbDry.connect(epRev.procOutput);
    epRev.procInput.connect(this.reverbPreDelay);
    this.reverbPreDelay.connect(this.reverbConvolverA);
    this.reverbConvolverA.connect(this.reverbConvolverAGain);
    this.reverbConvolverAGain.connect(this.reverbWetSum);
    this.reverbPreDelay.connect(this.reverbConvolverB);
    this.reverbConvolverB.connect(this.reverbConvolverBGain);
    this.reverbConvolverBGain.connect(this.reverbWetSum);
    this.reverbWetSum.connect(this.reverbWet);
    this.reverbWet.connect(epRev.procOutput);

    // --- 12. LIMITER STAGE ---
    const epLim = makeEndpoints('limiter');
    this.limiterDrive = track(ctx.createGain());
    this.limiterComp = track(ctx.createDynamicsCompressor());
    this.limiterComp.knee.value = 0;
    this.limiterComp.ratio.value = 20;
    this.limiterComp.attack.value = 0.001;
    this.limiterFallbackShaper = track(ctx.createWaveShaper());
    this.limiterFallbackShaper.oversample = '2x';
    this.limiterFallbackShaper.curve = DEFAULT_SAFETY_LIMITER_CURVE;

    if (
      !this.isOffline &&
      options.useAudioWorklet &&
      typeof AudioWorkletNode !== 'undefined'
    ) {
      try {
        const lw = track(
          new AudioWorkletNode(ctx, VOICEFORGE_LIMITER_WORKLET_NAME, {
            numberOfInputs: 1,
            numberOfOutputs: 1,
            outputChannelCount: [2],
          }),
        );
        lw.port.onmessage = (ev: MessageEvent) => {
          const d = ev.data;
          if (d && d.type === 'limiter_meter') {
            this.telemetry.limiterReductionDb = Number(d.reductionDb) || 0;
            this.telemetry.limiterCeilingHit = Boolean(d.ceilingHit);
            this.telemetry.timestampMs = performance.now();
          }
        };
        this.limiterWorklet = lw;
        epLim.procInput.connect(this.limiterComp);
        this.limiterComp.connect(lw);
        lw.connect(epLim.procOutput);
      } catch {
        epLim.procInput.connect(this.limiterDrive);
        this.limiterDrive.connect(this.limiterComp);
        this.limiterComp.connect(this.limiterFallbackShaper);
        this.limiterFallbackShaper.connect(epLim.procOutput);
      }
    } else {
      epLim.procInput.connect(this.limiterDrive);
      this.limiterDrive.connect(this.limiterComp);
      this.limiterComp.connect(this.limiterFallbackShaper);
      this.limiterFallbackShaper.connect(epLim.procOutput);
    }

    // --- MASTER OUTPUT TAIL (Reorder safety dip + Global Safety Limiter + Master AudioWorklet) ---
    this.globalSafetyLimiter = track(ctx.createWaveShaper());
    this.globalSafetyLimiter.curve = IDENTITY_CURVE;

    if (
      !this.isOffline &&
      options.useAudioWorklet &&
      typeof AudioWorkletNode !== 'undefined'
    ) {
      try {
        const mw = track(
          new AudioWorkletNode(ctx, VOICEFORGE_DSP_WORKLET_NAME, {
            numberOfInputs: 1,
            numberOfOutputs: 1,
            outputChannelCount: [2],
          }),
        );
        mw.port.onmessage = (ev: MessageEvent) => {
          const data = ev.data;
          if (data && data.type === 'meter') {
            const peakLin = Number(data.peakLinear) || 0;
            const rmsLin = Number(data.rmsLinear) || 0;
            this.telemetry.outputPeakDb = linearToDb(peakLin);
            this.telemetry.outputRmsDb = linearToDb(rmsLin);
            this.telemetry.timestampMs = performance.now();
            options.onMeterTelemetry?.({
              peakLinear: peakLin,
              rmsLinear: rmsLin,
              clippedSamples: Number(data.clippedSamples) || 0,
            });
          }
        };
        this.masterWorklet = mw;
      } catch {
        this.masterWorklet = null;
      }
    }

    this.wetTailEntry.connect(this.reorderEnvelopeGain);
    if (this.masterWorklet) {
      this.reorderEnvelopeGain.connect(this.masterWorklet);
      this.masterWorklet.connect(this.wetOutputGain);
    } else {
      this.reorderEnvelopeGain.connect(this.globalSafetyLimiter);
      this.globalSafetyLimiter.connect(this.wetOutputGain);
    }
    this.wetOutputGain.connect(this.output);

    // Initialize default chain routing & parameters
    this.updateEffectChain(createDefaultEffectChainConfig(), false, true, false);
  }

  hasActiveWorklet(): boolean {
    return this.masterWorklet !== null;
  }

  getInputAnalyser(): AnalyserNode | null {
    return this.inputAnalyser;
  }

  connect(destination: AudioNode): void {
    if (this.disposed) return;
    this.output.connect(destination);
  }

  private setParam(
    param: AudioParam,
    value: number,
    immediate: boolean,
    timeConstantSec: number = DSP_CONSTANTS.PARAM_SMOOTH_TIME_SEC,
  ): void {
    smoothAudioParam(param, value, this.ctx.currentTime, {
      timeConstantSec,
      immediate,
      isOffline: this.isOffline,
    });
  }

  /**
   * Click-free Dual-`ConvolverNode` IR crossfade:
   * Loads the newly computed stereo IR onto the INACTIVE convolver and smoothly
   * crossfades over ~20 ms from the active convolver to the inactive convolver.
   * Zero clicks, zero pops, zero playback restarts!
   */
  private applyReverbImpulseResponse(
    decaySec: number,
    dampingHz: number,
    roomSizePct: number,
    immediate: boolean,
  ): void {
    const decay = Number(clampNum(decaySec, 0.2, 6.0).toFixed(2));
    const damp = Math.round(clampNum(dampingHz, 1000, 14000) / 250) * 250;
    const room = Math.round(clampNum(roomSizePct, 0, 100) / 5) * 5;
    const key = `${this.ctx.sampleRate}|${decay}|${damp}|${room}`;
    if (key === this.lastReverbIrKey) return;
    this.lastReverbIrKey = key;

    const channels = getOrGenerateParametricStereoIr(
      this.ctx.sampleRate,
      decay,
      damp,
      room,
    );
    const irBuf = this.ctx.createBuffer(
      2,
      channels[0].length,
      this.ctx.sampleRate,
    );
    irBuf.getChannelData(0).set(channels[0]);
    irBuf.getChannelData(1).set(channels[1]);

    if (this.isOffline || immediate) {
      this.reverbConvolverA.buffer = irBuf;
      this.activeReverbSlot = 'A';
      this.setParam(this.reverbConvolverAGain.gain, 1, true);
      this.setParam(this.reverbConvolverBGain.gain, 0, true);
      return;
    }

    const nextSlot: 'A' | 'B' = this.activeReverbSlot === 'A' ? 'B' : 'A';
    if (nextSlot === 'A') {
      this.reverbConvolverA.buffer = irBuf;
    } else {
      this.reverbConvolverB.buffer = irBuf;
    }
    this.activeReverbSlot = nextSlot;

    const fadeTc = DSP_CONSTANTS.REVERB_SWAP_CROSSFADE_SEC * 0.45;
    this.setParam(
      this.reverbConvolverAGain.gain,
      nextSlot === 'A' ? 1 : 0,
      false,
      fadeTc,
    );
    this.setParam(
      this.reverbConvolverBGain.gain,
      nextSlot === 'B' ? 1 : 0,
      false,
      fadeTc,
    );
  }

  private performImmediateRewire(order: EffectModuleType[]): void {
    try {
      this.wetEntry.disconnect();
    } catch {
      // Ignore
    }
    for (const prevType of this.currentWiredOrder) {
      const ep = this.stages.get(prevType);
      if (ep) {
        try {
          ep.output.disconnect();
        } catch {
          // Ignore
        }
      }
    }

    let prevNode: AudioNode = this.wetEntry;
    for (const type of order) {
      const ep = this.stages.get(type);
      if (!ep) continue;
      prevNode.connect(ep.input);
      prevNode = ep.output;
    }
    prevNode.connect(this.wetTailEntry);
    this.currentWiredOrder = order;
  }

  /**
   * Hot-reorders the live modular chain WITHOUT stopping playback.
   * Because individual module bypass is handled via internal `moduleDryGain`/`moduleWetGain`
   * crossfades, this method ONLY triggers when the user actually reorders modules.
   * During live playback it applies a brief (~10 ms) click-free safety crossfade
   * envelope on `reorderEnvelopeGain` around the node swap.
   */
  updateOrder(chain: EffectChainConfig, immediate = false): void {
    if (this.disposed) return;

    const sig = getEffectChainRoutingOrderSignature(chain);
    if (
      sig === this.currentRoutingOrderSignature &&
      this.currentRoutingOrderSignature !== ''
    ) {
      return;
    }

    const nextOrder: EffectModuleType[] = [];
    for (const mod of getSortedModules(chain)) {
      if (mod.availability !== 'implemented') continue;
      if (!this.stages.has(mod.type)) continue;
      if (this.allowedRealtimeTypes && !this.allowedRealtimeTypes.has(mod.type)) {
        continue;
      }
      nextOrder.push(mod.type);
    }

    const isInitialWire = this.currentRoutingOrderSignature === '';
    this.currentRoutingOrderSignature = sig;

    if (
      this.isOffline ||
      immediate ||
      isInitialWire ||
      typeof window === 'undefined'
    ) {
      this.performImmediateRewire(nextOrder);
      return;
    }

    // Live hot-reorder: brief 10 ms safety envelope dip -> rewire -> smooth 12 ms restore
    if (this.reorderTimerId !== null) {
      window.clearTimeout(this.reorderTimerId);
      this.reorderTimerId = null;
    }
    const now = this.ctx.currentTime;
    const duckSec = DSP_CONSTANTS.REORDER_SAFETY_DUCK_SEC;
    smoothAudioParam(this.reorderEnvelopeGain.gain, 0.001, now, {
      timeConstantSec: duckSec * 0.3,
      immediate: false,
      isOffline: false,
    });

    this.reorderTimerId = window.setTimeout(() => {
      this.reorderTimerId = null;
      if (this.disposed) return;
      this.performImmediateRewire(nextOrder);
      smoothAudioParam(this.reorderEnvelopeGain.gain, 1.0, this.ctx.currentTime, {
        timeConstantSec: duckSec * 0.45,
        immediate: false,
        isOffline: false,
      });
    }, Math.round(duckSec * 1000));
  }

  /**
   * Smoothly sets each individual module's internal parallel dry/wet bypass
   * `GainNode` pair (`moduleDryGain`, `moduleWetGain`) in ~15 ms without ever
   * disconnecting the live graph.
   */
  private applyModuleBypassGains(
    byType: Map<EffectModuleType, EffectModuleInstance>,
    immediate: boolean,
  ): void {
    const fadeTc = DSP_CONSTANTS.BYPASS_CROSSFADE_TIME_SEC * 0.45;
    for (const [type, ep] of this.stages.entries()) {
      const mod = byType.get(type);
      const allowed =
        !this.allowedRealtimeTypes || this.allowedRealtimeTypes.has(type);
      const isEnabled = Boolean(
        allowed && mod && mod.enabled && mod.availability === 'implemented',
      );
      this.stageEnabledMap.set(type, isEnabled);
      this.setParam(ep.moduleDryGain.gain, isEnabled ? 0 : 1, immediate, fadeTc);
      this.setParam(ep.moduleWetGain.gain, isEnabled ? 1 : 0, immediate, fadeTc);
    }
  }

  /**
   * Applies every parameter of the modular `EffectChainConfig` in place with
   * click-free parameter smoothing, internal per-module bypass crossfades,
   * dual-convolver reverb crossfading, and optional hot-reordering.
   */
  updateEffectChain(
    chain: EffectChainConfig,
    bypass = false,
    immediate = false,
    globalSafetyLimiter = false,
  ): void {
    if (this.disposed) return;

    const nyquist = this.ctx.sampleRate * 0.46;
    this.currentGlobalBypass = Boolean(bypass);

    // True Global Bypass crossfade (~15 ms)
    const bypassTc = DSP_CONSTANTS.BYPASS_CROSSFADE_TIME_SEC * 0.45;
    this.setParam(this.dryBypassGain.gain, bypass ? 1 : 0, immediate, bypassTc);
    this.setParam(this.wetOutputGain.gain, bypass ? 0 : 1, immediate, bypassTc);

    // Hot-reorder ONLY when user actually changed module sequence order
    this.updateOrder(chain, immediate);

    const byType = new Map<EffectModuleType, EffectModuleInstance>(
      chain.modules.map((m) => [m.type, m]),
    );

    // Smooth individual per-module parallel dry/wet bypass (~15 ms, zero disconnect)
    this.applyModuleBypassGains(byType, immediate);

    // 1. Gain
    const modGain = byType.get('gain');
    if (modGain) {
      const db = clampNum(Number(modGain.params.gainDb) || 0, -24, 24);
      const sign = Boolean(modGain.params.invertPhase) ? -1 : 1;
      this.setParam(this.gainNode.gain, dbToLinear(db) * sign, immediate);
    }

    // 2. Filters (HPF/LPF 12 or 24 dB/oct)
    const modFlt = byType.get('filters');
    if (modFlt) {
      const hpfOn = Boolean(modFlt.params.hpfEnabled);
      const hpf24 = hpfOn && Number(modFlt.params.hpfSlope) === 24;
      const hpfFreq = clampNum(
        Number(modFlt.params.hpfFreqHz) || 80,
        20,
        Math.min(500, nyquist),
      );
      const hpfQ = clampNum(Number(modFlt.params.hpfQ) || 0.71, 0.5, 4.0);
      this.setParam(this.hpf1.frequency, hpfFreq, immediate);
      this.setParam(this.hpf1.Q, hpfQ, immediate);
      this.setParam(this.hpf2.frequency, hpfFreq, immediate);
      this.setParam(this.hpf2.Q, hpfQ, immediate);
      this.setParam(this.fltHpfBypass1.gain, hpfOn ? 0 : 1, immediate);
      this.setParam(this.fltHpfActive1.gain, hpfOn ? 1 : 0, immediate);
      this.setParam(this.fltHpfBypass2.gain, hpf24 ? 0 : 1, immediate);
      this.setParam(this.fltHpfActive2.gain, hpf24 ? 1 : 0, immediate);

      const lpfOn = Boolean(modFlt.params.lpfEnabled);
      const lpf24 = lpfOn && Number(modFlt.params.lpfSlope) === 24;
      const lpfFreq = clampNum(
        Number(modFlt.params.lpfFreqHz) || 16000,
        2000,
        Math.min(20000, nyquist),
      );
      const lpfQ = clampNum(Number(modFlt.params.lpfQ) || 0.71, 0.5, 4.0);
      this.setParam(this.lpf1.frequency, lpfFreq, immediate);
      this.setParam(this.lpf1.Q, lpfQ, immediate);
      this.setParam(this.lpf2.frequency, lpfFreq, immediate);
      this.setParam(this.lpf2.Q, lpfQ, immediate);
      this.setParam(this.fltLpfBypass1.gain, lpfOn ? 0 : 1, immediate);
      this.setParam(this.fltLpfActive1.gain, lpfOn ? 1 : 0, immediate);
      this.setParam(this.fltLpfBypass2.gain, lpf24 ? 0 : 1, immediate);
      this.setParam(this.fltLpfActive2.gain, lpf24 ? 1 : 0, immediate);
    }

    // 3. Noise Gate (AudioWorklet with internal per-sample one-pole smoothing)
    const modGate = byType.get('noise_gate');
    if (modGate && this.noiseGateWorklet) {
      const p = this.noiseGateWorklet.parameters;
      const pEn = p.get('enabled');
      const pTh = p.get('thresholdDb');
      const pAt = p.get('attackMs');
      const pHo = p.get('holdMs');
      const pRe = p.get('releaseMs');
      const pRa = p.get('rangeDb');
      if (pEn) this.setParam(pEn, modGate.enabled ? 1 : 0, immediate);
      if (pTh) {
        this.setParam(
          pTh,
          clampNum(Number(modGate.params.thresholdDb) || -45, -80, -10),
          immediate,
        );
      }
      if (pAt) {
        this.setParam(
          pAt,
          clampNum(Number(modGate.params.attackMs) || 5, 1, 50),
          immediate,
        );
      }
      if (pHo) {
        this.setParam(
          pHo,
          clampNum(Number(modGate.params.holdMs) || 60, 10, 300),
          immediate,
        );
      }
      if (pRe) {
        this.setParam(
          pRe,
          clampNum(Number(modGate.params.releaseMs) || 140, 20, 500),
          immediate,
        );
      }
      if (pRa) {
        this.setParam(
          pRa,
          clampNum(Number(modGate.params.rangeDb) || -36, -80, 0),
          immediate,
        );
      }
    }

    // 4. 4-Band Parametric EQ
    const modEq = byType.get('parametric_eq');
    if (modEq) {
      for (let i = 0; i < 4; i++) {
        const b = i + 1;
        const node = this.eqBands[i];
        const bOn = Boolean(modEq.params[`b${b}Enabled`]);
        const rawType = String(modEq.params[`b${b}Type`] ?? 'peaking');
        const nextType: BiquadFilterType =
          rawType === 'lowshelf' ||
          rawType === 'highshelf' ||
          rawType === 'peaking'
            ? rawType
            : 'peaking';
        if (node.type !== nextType) node.type = nextType;
        const freq = clampNum(
          Number(modEq.params[`b${b}FreqHz`]) || 1000,
          20,
          nyquist,
        );
        const gain = bOn
          ? clampNum(Number(modEq.params[`b${b}GainDb`]) || 0, -18, 18)
          : 0;
        const q = clampNum(Number(modEq.params[`b${b}Q`]) || 1.0, 0.3, 12.0);
        this.setParam(node.frequency, freq, immediate);
        this.setParam(node.gain, gain, immediate);
        this.setParam(node.Q, q, immediate);
      }
    }

    // 5. De-esser
    const modDe = byType.get('de_esser');
    if (modDe) {
      const freq = clampNum(
        Number(modDe.params.freqHz) || 6500,
        4000,
        Math.min(10000, nyquist),
      );
      const q = clampNum(Number(modDe.params.q) || 2.8, 1.0, 8.0);
      const thresh = clampNum(
        Number(modDe.params.thresholdDb) || -24,
        -45,
        -5,
      );
      const maxRed = clampNum(
        Number(modDe.params.maxReductionDb) || 7.5,
        0,
        18,
      );
      if (this.deEsserWorklet) {
        const p = this.deEsserWorklet.parameters;
        const pEn = p.get('enabled');
        const pFr = p.get('freqHz');
        const pQ = p.get('q');
        const pTh = p.get('thresholdDb');
        const pMr = p.get('maxReductionDb');
        if (pEn) this.setParam(pEn, modDe.enabled ? 1 : 0, immediate);
        if (pFr) this.setParam(pFr, freq, immediate);
        if (pQ) this.setParam(pQ, q, immediate);
        if (pTh) this.setParam(pTh, thresh, immediate);
        if (pMr) this.setParam(pMr, maxRed, immediate);
      } else {
        this.setParam(this.deEsserFallbackFilter.frequency, freq, immediate);
        this.setParam(this.deEsserFallbackFilter.Q, q, immediate);
        this.setParam(
          this.deEsserFallbackFilter.gain,
          modDe.enabled ? -Math.min(12, maxRed * 0.65) : 0,
          immediate,
        );
      }
    }

    // 6. Compressor
    const modComp = byType.get('compressor');
    if (modComp) {
      this.setParam(
        this.compNode.threshold,
        clampNum(Number(modComp.params.thresholdDb) || -18, -60, 0),
        immediate,
      );
      this.setParam(
        this.compNode.ratio,
        clampNum(Number(modComp.params.ratio) || 3.5, 1, 20),
        immediate,
      );
      this.setParam(
        this.compNode.knee,
        clampNum(Number(modComp.params.kneeDb) || 12, 0, 40),
        immediate,
      );
      this.setParam(
        this.compNode.attack,
        clampNum(Number(modComp.params.attackMs) || 10, 1, 200) / 1000,
        immediate,
      );
      this.setParam(
        this.compNode.release,
        clampNum(Number(modComp.params.releaseMs) || 140, 30, 1000) / 1000,
        immediate,
      );
      this.setParam(
        this.compMakeup.gain,
        dbToLinear(clampNum(Number(modComp.params.makeupGainDb) || 0, 0, 24)),
        immediate,
      );
    }

    // 7. Vocal Presence
    const modPres = byType.get('vocal_presence');
    if (modPres) {
      const amountNorm =
        clampNum(Number(modPres.params.amount) || 0, 0, 100) / 100;
      const focusFreq = clampNum(
        Number(modPres.params.focusFreqHz) || 3200,
        2200,
        Math.min(5500, nyquist),
      );
      const airDb = clampNum(Number(modPres.params.airDb) || 0, 0, 9);
      this.setParam(this.presencePeak.frequency, focusFreq, immediate);
      this.setParam(this.presencePeak.gain, amountNorm * 6.5, immediate);
      this.setParam(
        this.presenceAir.gain,
        airDb * (0.4 + 0.6 * amountNorm),
        immediate,
      );
    }

    // 8. Warmth
    const modWarm = byType.get('warmth');
    if (modWarm) {
      const amountNorm =
        clampNum(Number(modWarm.params.amount) || 0, 0, 100) / 100;
      const bodyFreq = clampNum(
        Number(modWarm.params.bodyFreqHz) || 195,
        110,
        Math.min(320, nyquist),
      );
      const harmDrive = clampNum(
        Number(modWarm.params.harmonicDrive) || 0,
        0,
        100,
      );
      this.setParam(this.warmthShelf.frequency, bodyFreq, immediate);
      this.setParam(this.warmthShelf.gain, amountNorm * 7.5, immediate);

      const driveBucket = Math.round(harmDrive / 4) * 4;
      const key = `w:${driveBucket}`;
      if (key !== this.lastWarmthCurveKey) {
        this.lastWarmthCurveKey = key;
        this.warmthShaper.curve = buildWarmthHarmonicCurve(driveBucket);
      }
      const satMix = (harmDrive / 100) * 0.55;
      this.setParam(this.warmthDry.gain, 1 - satMix, immediate);
      this.setParam(this.warmthWet.gain, satMix, immediate);
    }

    // 9. Soft Saturation (4x oversample, smooth drive/mix/tone/output)
    const modSat = byType.get('soft_saturation');
    if (modSat) {
      const rawMode = String(modSat.params.mode ?? 'tanh');
      const mode: SaturationMode =
        rawMode === 'cubic' || rawMode === 'tube' ? rawMode : 'tanh';
      const driveDb = clampNum(Number(modSat.params.driveDb) || 0, 0, 24);
      const toneHz = clampNum(
        Number(modSat.params.toneHz) || 9500,
        2000,
        Math.min(18000, nyquist),
      );
      const mix = clampNum(Number(modSat.params.mix) || 0, 0, 100) / 100;
      const outDb = clampNum(Number(modSat.params.outputDb) || 0, -12, 6);

      const driveKey = `${mode}|${Math.round(driveDb * 2) / 2}`;
      if (driveKey !== this.lastSatCurveKey) {
        this.lastSatCurveKey = driveKey;
        this.satShaper.curve = buildWaveshaperCurve(mode, driveDb);
      }
      this.setParam(this.satDriveGain.gain, 1.0, immediate);
      this.setParam(this.satToneLpf.frequency, toneHz, immediate);
      this.setParam(this.satDry.gain, 1 - mix, immediate);
      this.setParam(this.satWet.gain, mix, immediate);
      this.setParam(this.satOutput.gain, dbToLinear(outDb), immediate);
    }

    // 10. Delay
    const modDly = byType.get('delay');
    if (modDly) {
      const timeSec =
        clampNum(Number(modDly.params.timeMs) || 240, 10, 1000) / 1000;
      const fb = clampNum(Number(modDly.params.feedback) || 0, 0, 85) / 100;
      const lowCut = clampNum(
        Number(modDly.params.lowCutHz) || 180,
        40,
        Math.min(800, nyquist),
      );
      const highCut = clampNum(
        Number(modDly.params.highCutHz) || 4800,
        1200,
        Math.min(16000, nyquist),
      );
      const mix = clampNum(Number(modDly.params.mix) || 0, 0, 100) / 100;

      this.setParam(this.delayNode.delayTime, timeSec, immediate, 0.02);
      this.setParam(this.delayFeedback.gain, fb, immediate);
      this.setParam(this.delayLowCut.frequency, lowCut, immediate);
      this.setParam(this.delayHighCut.frequency, highCut, immediate);
      this.setParam(this.delayDry.gain, 1 - mix * 0.45, immediate);
      this.setParam(this.delayWet.gain, mix, immediate);
    }

    // 11. Reverb (Dual-ConvolverNode click-free crossfade on IR updates)
    const modRev = byType.get('reverb');
    if (modRev) {
      const preDelaySec =
        clampNum(Number(modRev.params.preDelayMs) || 0, 0, 120) / 1000;
      const decaySec = clampNum(Number(modRev.params.decaySec) || 1.35, 0.2, 6.0);
      const dampingHz = clampNum(
        Number(modRev.params.dampingHz) || 5800,
        1000,
        14000,
      );
      const roomSize = clampNum(Number(modRev.params.roomSize) || 48, 0, 100);
      const mix = clampNum(Number(modRev.params.mix) || 0, 0, 100) / 100;

      this.setParam(this.reverbPreDelay.delayTime, preDelaySec, immediate, 0.018);
      if (modRev.enabled) {
        this.applyReverbImpulseResponse(decaySec, dampingHz, roomSize, immediate);
      }
      this.setParam(this.reverbDry.gain, 1 - mix * 0.4, immediate);
      this.setParam(this.reverbWet.gain, mix, immediate);
    }

    // 12. Limiter
    const modLim = byType.get('limiter');
    if (modLim) {
      const ceilingDb = clampNum(
        Number(modLim.params.ceilingDb) || -0.5,
        -6.0,
        -0.1,
      );
      const driveDb = clampNum(Number(modLim.params.inputDriveDb) || 0, 0, 12);
      const releaseMs = clampNum(Number(modLim.params.releaseMs) || 65, 10, 300);

      this.setParam(
        this.limiterComp.threshold,
        Math.max(-20, ceilingDb - 1.5),
        immediate,
      );
      this.setParam(this.limiterComp.release, releaseMs / 1000, immediate);

      if (this.limiterWorklet) {
        const p = this.limiterWorklet.parameters;
        const pEn = p.get('enabled');
        const pCe = p.get('ceilingDb');
        const pDr = p.get('inputDriveDb');
        const pRe = p.get('releaseMs');
        if (pEn) this.setParam(pEn, modLim.enabled ? 1 : 0, immediate);
        if (pCe) this.setParam(pCe, ceilingDb, immediate);
        if (pDr) this.setParam(pDr, driveDb, immediate);
        if (pRe) this.setParam(pRe, releaseMs, immediate);
      } else {
        this.setParam(this.limiterDrive.gain, dbToLinear(driveDb), immediate);
        const cKey = ceilingDb.toFixed(1);
        if (cKey !== this.lastLimiterCeilingKey) {
          this.lastLimiterCeilingKey = cKey;
          this.limiterFallbackShaper.curve = buildSoftCeilingCurve(ceilingDb);
        }
      }
    }

    // Master telemetry & optional global safety limiter
    if (this.masterWorklet) {
      const pWarm = this.masterWorklet.parameters.get('warmthDrive');
      const pRobo = this.masterWorklet.parameters.get('roboticMix');
      const pLim = this.masterWorklet.parameters.get('limiterEnabled');
      const pByp = this.masterWorklet.parameters.get('bypass');
      if (pWarm) this.setParam(pWarm, 0, immediate);
      if (pRobo) this.setParam(pRobo, 0, immediate);
      if (pLim) this.setParam(pLim, globalSafetyLimiter ? 1 : 0, immediate);
      if (pByp) this.setParam(pByp, bypass ? 1 : 0, immediate);
    } else {
      this.globalSafetyLimiter.curve = globalSafetyLimiter
        ? DEFAULT_SAFETY_LIMITER_CURVE
        : IDENTITY_CURVE;
    }
  }

  /**
   * Backward-compatible entry point accepting `AudioDspParams`.
   */
  updateParams(
    params: AudioDspParams,
    bypass = false,
    immediate = false,
  ): void {
    const chain = params.effectChain
      ? params.effectChain
      : legacyDspToEffectChainConfig({
          ...DEFAULT_AUDIO_DSP_PARAMS,
          ...params,
        });
    this.updateEffectChain(
      chain,
      bypass,
      immediate,
      Boolean(params.safetyLimiter),
    );
  }

  /**
   * Reads real-time Input Peak/RMS, Output Peak/RMS, Compressor GR (`compNode.reduction`),
   * Limiter GR, Noise Gate open/attenuation, and De-esser sibilance GR.
   */
  getTelemetrySnapshot(): EffectsChainLiveTelemetry {
    if (this.inputAnalyser && this.inputTimeScratch) {
      const buf =
        this.inputTimeScratch.length === this.inputAnalyser.fftSize
          ? this.inputTimeScratch
          : new Float32Array(new ArrayBuffer(this.inputAnalyser.fftSize * 4));
      this.inputAnalyser.getFloatTimeDomainData(buf);
      let peak = 0;
      let sumSq = 0;
      const n = buf.length;
      for (let i = 0; i < n; i++) {
        const s = buf[i];
        const a = Math.abs(s);
        if (a > peak) peak = a;
        sumSq += s * s;
      }
      this.telemetry.inputPeakDb = linearToDb(peak);
      this.telemetry.inputRmsDb = linearToDb(Math.sqrt(sumSq / Math.max(1, n)));
    }

    const active = !this.currentGlobalBypass;
    const compActive = active && Boolean(this.stageEnabledMap.get('compressor'));
    this.telemetry.compressorReductionDb = compActive
      ? Math.min(
          0,
          Number.isFinite(this.compNode.reduction)
            ? this.compNode.reduction
            : 0,
        )
      : 0;

    if (!active || !this.stageEnabledMap.get('noise_gate')) {
      this.telemetry.noiseGateOpen = true;
      this.telemetry.noiseGateReductionDb = 0;
    }

    if (!active || !this.stageEnabledMap.get('de_esser')) {
      this.telemetry.deEsserReductionDb = 0;
    }

    if (!active || !this.stageEnabledMap.get('limiter')) {
      this.telemetry.limiterReductionDb = 0;
      this.telemetry.limiterCeilingHit = false;
    } else if (!this.limiterWorklet) {
      const limRed = Math.min(
        0,
        Number.isFinite(this.limiterComp.reduction)
          ? this.limiterComp.reduction
          : 0,
      );
      this.telemetry.limiterReductionDb = limRed;
      this.telemetry.limiterCeilingHit = limRed < -0.5;
    }

    return { ...this.telemetry };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.reorderTimerId !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.reorderTimerId);
      this.reorderTimerId = null;
    }
    for (const node of this.allNodesToDisconnect) {
      try {
        node.disconnect();
      } catch {
        // Ignore disconnect errors
      }
    }
    if (this.masterWorklet) this.masterWorklet.port.onmessage = null;
    if (this.noiseGateWorklet) this.noiseGateWorklet.port.onmessage = null;
    if (this.deEsserWorklet) this.deEsserWorklet.port.onmessage = null;
    if (this.limiterWorklet) this.limiterWorklet.port.onmessage = null;
  }
}
