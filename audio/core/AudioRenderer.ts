import { AudioAnalyzer } from './AudioAnalyzer';
import { AudioAsset } from './AudioAsset';
import { EffectsChain } from './EffectsChain';
import {
  MasterLoudnessConfig,
  applyLoudnessNormalizationAndLimiting,
} from './dsp/loudnessNormalizer';
import {
  applyPitchShiftIndependent,
  applyWsolaTimeStretch,
  processBrickwallLimiterOffline,
  processDeEsserOffline,
  processNoiseGateOffline,
} from './dsp/wsola';
import {
  EffectChainConfig,
  EffectModuleInstance,
  EffectModuleType,
  getRegisteredFormantShiftAlgorithm,
  getSortedModules,
  legacyDspToEffectChainConfig,
} from './effects';
import {
  AudioDspParams,
  OfflineAudioAnalysis,
  PlaybackSelectionRange,
  clampNum,
  dbToLinear,
} from './types';
import {
  WaveformEditDocument,
  evaluateRegionGainAtLocalSec,
  getDocumentDurationSec,
  getPlacedRegions,
} from './waveform/WaveformEditModel';

export { applyPitchShiftIndependent, applyWsolaTimeStretch };

export interface RenderAssetOptions {
  dsp: AudioDspParams;
  bypassDsp?: boolean;
  targetSampleRate?: number;
  selection?: PlaybackSelectionRange | null;
  editDocument?: WaveformEditDocument | null;
  normalizeTargetDb?: number;
  /** Optional verifiable ITU-R BS.1770-4 loudness normalization + brickwall limiting pass. */
  loudnessConfig?: Pick<
    MasterLoudnessConfig,
    | 'normalizationEnabled'
    | 'targetLufs'
    | 'peakLimiterEnabled'
    | 'peakCeilingDb'
    | 'limiterReleaseMs'
  >;
  /** Anti-click micro fade-in/fade-out in milliseconds (default: 3 ms). */
  microFadeMs?: number;
  /** When true, allows legacy `dsp.rate` WSOLA time-stretch when no explicit `effectChain` is attached. */
  applySpeedTimeStretch?: boolean;
  signal?: AbortSignal;
}

export interface TimelineRenderClip {
  id: string;
  asset: AudioAsset;
  editDocument?: WaveformEditDocument | null;
  dsp: AudioDspParams;
  bypassDsp?: boolean;
  startOffsetSec?: number;
  pauseBeforeMs?: number;
  pauseAfterMs?: number;
  selection?: PlaybackSelectionRange | null;
  applySpeedTimeStretch?: boolean;
}

export interface RenderTimelineOptions {
  targetSampleRate: number;
  normalizeTargetDb?: number;
  microFadeMs?: number;
  signal?: AbortSignal;
}

export interface RenderedAudioResult {
  audioBuffer: AudioBuffer | null;
  monoPcm: Float32Array;
  sampleRate: number;
  durationSec: number;
  analysis: OfflineAudioAnalysis;
}

const PCM_OFFLINE_MODULE_TYPES = new Set<EffectModuleType>([
  'time_stretch',
  'pitch_shift',
  'formant_shift',
  'noise_gate',
  'de_esser',
  'limiter',
]);

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Renderizado de audio cancelado.', 'AbortError');
  }
}

function resampleLinear(
  input: Float32Array,
  fromRate: number,
  toRate: number,
): Float32Array {
  if (fromRate === toRate || input.length === 0) return new Float32Array(input);
  const ratio = fromRate / toRate;
  const outLen = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = input[idx] ?? 0;
    const s1 = input[Math.min(input.length - 1, idx + 1)] ?? s0;
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}

function applyMicroFadeInPlace(
  pcm: Float32Array,
  sampleRate: number,
  fadeMs: number,
): void {
  if (fadeMs <= 0 || pcm.length < 4) return;
  const fadeSamples = Math.min(
    Math.floor(pcm.length / 2),
    Math.max(1, Math.floor((fadeMs / 1000) * sampleRate)),
  );
  for (let i = 0; i < fadeSamples; i++) {
    const gain = i / fadeSamples;
    pcm[i] *= gain;
    pcm[pcm.length - 1 - i] *= gain;
  }
}

function normalizeBufferInPlace(
  buffer: AudioBuffer | null,
  mono: Float32Array,
  targetDb: number,
): void {
  let peak = 0;
  for (let i = 0; i < mono.length; i++) {
    const a = Math.abs(mono[i]);
    if (a > peak) peak = a;
  }
  if (peak <= 1e-5) return;
  const scale = dbToLinear(targetDb) / peak;
  for (let i = 0; i < mono.length; i++) {
    mono[i] = clampNum(mono[i] * scale, -1, 1);
  }
  if (buffer) {
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const chData = buffer.getChannelData(ch);
      for (let i = 0; i < chData.length; i++) {
        chData[i] = clampNum(chData[i] * scale, -1, 1);
      }
    }
  }
}

function mixChannelsToMono(channels: Float32Array[]): Float32Array {
  if (channels.length === 0) return new Float32Array(0);
  if (channels.length === 1) return new Float32Array(channels[0]);
  const len = channels[0].length;
  const mono = new Float32Array(len);
  const scale = 1 / channels.length;
  for (let ch = 0; ch < channels.length; ch++) {
    const data = channels[ch];
    for (let i = 0; i < len; i++) {
      mono[i] += data[i] * scale;
    }
  }
  return mono;
}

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
 * Applies ONLY the Time/Pitch PCM modules (`time_stretch`, `pitch_shift`, and
 * optional registered `formant_shift` adapter) in exact chain order without
 * ever mutating the original channel arrays.
 * Used by BOTH `AudioTransport` (live playback) and `AudioRenderer` (offline export).
 */
export function processTimePitchModulesPcm(
  sourceChannels: Float32Array[],
  sampleRate: number,
  chain: EffectChainConfig,
  bypass: boolean,
): Float32Array[] {
  let channels: Float32Array[] = sourceChannels.map((c) => new Float32Array(c));
  if (bypass || channels.length === 0 || channels[0].length === 0) {
    return channels;
  }

  for (const mod of getSortedModules(chain)) {
    if (!mod.enabled || mod.availability !== 'implemented') continue;
    if (mod.type === 'time_stretch') {
      const speed = clampNum(Number(mod.params.speedFactor) || 1.0, 0.5, 2.0);
      if (Math.abs(speed - 1.0) >= 0.004) {
        channels = channels.map((ch) =>
          applyWsolaTimeStretch(ch, speed, sampleRate),
        );
      }
    } else if (mod.type === 'pitch_shift') {
      const semitones = clampNum(Number(mod.params.semitones) || 0, -12, 12);
      const cents = clampNum(Number(mod.params.cents) || 0, -50, 50);
      if (Math.abs(semitones) >= 0.02 || Math.abs(cents) >= 1) {
        channels = channels.map((ch) =>
          applyPitchShiftIndependent(ch, semitones, cents, sampleRate),
        );
      }
    } else if (mod.type === 'formant_shift') {
      const adapter = getRegisteredFormantShiftAlgorithm();
      if (adapter) {
        channels = adapter.processPcm(channels, sampleRate, {
          shiftSemitones: Number(mod.params.shiftSemitones) || 0,
          preservePitch: Boolean(mod.params.preservePitch ?? true),
        });
      }
    }
  }
  return channels;
}

function resolveEffectiveChainForRender(options: RenderAssetOptions): EffectChainConfig {
  if (options.dsp.effectChain && Array.isArray(options.dsp.effectChain.modules)) {
    return options.dsp.effectChain;
  }
  const derived = legacyDspToEffectChainConfig(options.dsp);
  // In legacy mode, only time-stretch via WSOLA when `applySpeedTimeStretch` is enabled
  if (!options.applySpeedTimeStretch) {
    for (const mod of derived.modules) {
      if (mod.type === 'time_stretch') {
        mod.enabled = false;
      }
    }
  }
  return derived;
}

function estimateTailSecForModules(modules: EffectModuleInstance[]): number {
  let tail = 0;
  for (const m of modules) {
    if (!m.enabled || m.availability !== 'implemented') continue;
    if (m.type === 'reverb') {
      const decay = clampNum(Number(m.params.decaySec) || 1.2, 0.2, 6.0);
      const pre = clampNum(Number(m.params.preDelayMs) || 0, 0, 120) / 1000;
      tail = Math.max(tail, Math.min(2.2, pre + decay * 0.65));
    } else if (m.type === 'delay') {
      const tSec = clampNum(Number(m.params.timeMs) || 240, 10, 1000) / 1000;
      const fb = clampNum(Number(m.params.feedback) || 0, 0, 85) / 100;
      const echoes = fb > 0.05 ? Math.min(5, Math.ceil(1.8 / Math.max(0.15, 1 - fb))) : 1;
      tail = Math.max(tail, Math.min(1.8, tSec * echoes));
    }
  }
  return tail;
}

/**
 * Non-destructive offline processing engine powered by modular `EffectsChain`
 * (`OfflineAudioContext`) + sample-accurate PCM DSP (`wsola.ts`).
 *
 * Executes every enabled module in the EXACT user-defined `order` from `EffectChainConfig`
 * (matching live `AudioTransport` order), never mutating the source `AudioAsset`.
 */
export class AudioRenderer {
  private readonly analyzer: AudioAnalyzer;

  constructor(analyzer: AudioAnalyzer) {
    this.analyzer = analyzer;
  }

  private async runOfflineWebAudioSegment(
    channels: Float32Array[],
    sampleRate: number,
    outSampleRate: number,
    chain: EffectChainConfig,
    moduleTypes: EffectModuleType[],
    tailSec: number,
    globalSafetyLimiter: boolean,
    signal?: AbortSignal,
  ): Promise<{ channels: Float32Array[]; audioBuffer: AudioBuffer | null }> {
    throwIfAborted(signal);
    const OfflineCtor = getOfflineAudioContextCtor();
    const srcLen = channels[0]?.length ?? 0;
    if (!OfflineCtor || srcLen === 0) {
      const resampled = channels.map((c) =>
        resampleLinear(c, sampleRate, outSampleRate),
      );
      return { channels: resampled, audioBuffer: null };
    }

    const totalDurSec = srcLen / Math.max(1, sampleRate) + Math.max(0, tailSec);
    const outSamples = Math.max(1, Math.ceil(totalDurSec * outSampleRate));
    const hasStereoSpace = moduleTypes.includes('reverb') || channels.length > 1;
    const numOutCh = hasStereoSpace ? 2 : 1;

    const offline = new OfflineCtor(numOutCh, outSamples, outSampleRate);
    const srcBuf = offline.createBuffer(channels.length, srcLen, sampleRate);
    for (let ch = 0; ch < channels.length; ch++) {
      srcBuf.getChannelData(ch).set(channels[ch]);
    }

    const src = offline.createBufferSource();
    src.buffer = srcBuf;

    const fx = new EffectsChain(offline, {
      useAudioWorklet: false,
      allowedRealtimeTypes: moduleTypes,
    });
    fx.updateEffectChain(chain, false, true, globalSafetyLimiter);

    src.connect(fx.input);
    fx.connect(offline.destination);
    src.start(0);

    const rendered = await offline.startRendering();
    fx.dispose();
    throwIfAborted(signal);

    const outChannels: Float32Array[] = [];
    for (let ch = 0; ch < rendered.numberOfChannels; ch++) {
      outChannels.push(new Float32Array(rendered.getChannelData(ch)));
    }
    return { channels: outChannels, audioBuffer: rendered };
  }

  /**
   * Non-destructively renders a single `AudioAsset` (full or selected range)
   * executing every enabled module in exact user-defined `order`.
   */
  async renderAsset(
    asset: AudioAsset,
    options: RenderAssetOptions,
  ): Promise<RenderedAudioResult> {
    throwIfAborted(options.signal);

    const targetSampleRate = Math.max(
      8000,
      Math.round(options.targetSampleRate ?? asset.sampleRate),
    );
    let currentSr = asset.sampleRate;
    let channels: Float32Array[];

    if (options.editDocument && options.editDocument.regions.length > 0) {
      // Assemble edited timeline directly from immutable AudioAsset region references + exact fade curves
      const placed = getPlacedRegions(options.editDocument);
      const docDur = getDocumentDurationSec(options.editDocument);
      const selStart = options.selection
        ? clampNum(options.selection.startSec, 0, docDur)
        : 0;
      const selEnd = options.selection
        ? clampNum(options.selection.endSec, selStart, docDur)
        : docDur;
      const totalOutSamples = Math.max(0, Math.round((selEnd - selStart) * currentSr));

      if (totalOutSamples <= 0 || placed.length === 0) {
        const empty = new Float32Array(0);
        return {
          audioBuffer: null,
          monoPcm: empty,
          sampleRate: targetSampleRate,
          durationSec: 0,
          analysis: this.analyzer.analyze(empty, targetSampleRate),
        };
      }

      const srcChannels = asset.getAllOriginalChannelsCopy();
      channels = srcChannels.map(() => new Float32Array(totalOutSamples));
      let writeCursor = 0;

      for (const p of placed) {
        const ovStart = Math.max(selStart, p.timelineStartSec);
        const ovEnd = Math.min(selEnd, p.timelineEndSec);
        if (ovEnd <= ovStart) continue;

        const offsetSamples = Math.round((ovStart - p.timelineStartSec) * currentSr);
        const copyCount = Math.min(
          totalOutSamples - writeCursor,
          Math.max(0, Math.round((ovEnd - ovStart) * currentSr)),
        );
        const srcStart = Math.min(
          asset.length,
          p.region.sourceStartSample + Math.max(0, offsetSamples),
        );

        for (let i = 0; i < copyCount; i++) {
          const srcIdx = srcStart + i;
          if (srcIdx >= asset.length || srcIdx >= p.region.sourceEndSample) break;
          const localSec = (offsetSamples + i) / currentSr;
          const gain = evaluateRegionGainAtLocalSec(
            p.region,
            p.durationSec,
            localSec,
          );
          for (let ch = 0; ch < srcChannels.length; ch++) {
            channels[ch][writeCursor + i] = srcChannels[ch][srcIdx] * gain;
          }
        }
        writeCursor += copyCount;
      }

      if (writeCursor < totalOutSamples && writeCursor > 0) {
        channels = channels.map((ch) => ch.subarray(0, writeCursor));
      }
    } else {
      const edit = asset.getEditSettings();
      const rawStartSec = options.selection
        ? clampNum(options.selection.startSec, 0, asset.durationSec)
        : edit.trimStartSec;
      const rawEndSec = options.selection
        ? clampNum(options.selection.endSec, rawStartSec, asset.durationSec)
        : edit.trimEndSec;

      const startSample = Math.max(
        0,
        Math.min(asset.length, Math.floor(rawStartSec * asset.sampleRate)),
      );
      const endSample = Math.max(
        startSample,
        Math.min(asset.length, Math.ceil(rawEndSec * asset.sampleRate)),
      );
      const sliceLen = endSample - startSample;

      if (sliceLen <= 0) {
        const empty = new Float32Array(0);
        return {
          audioBuffer: null,
          monoPcm: empty,
          sampleRate: targetSampleRate,
          durationSec: 0,
          analysis: this.analyzer.analyze(empty, targetSampleRate),
        };
      }

      // Clone sliced original channels without ever mutating `asset`
      channels = asset
        .getAllOriginalChannelsCopy()
        .map((ch) => ch.slice(startSample, endSample));

      // Apply clip-level non-destructive trim gain & fade envelope
      const baseClipGain = dbToLinear(edit.gainDb);
      if (Math.abs(baseClipGain - 1) > 1e-4) {
        for (const ch of channels) {
          for (let i = 0; i < ch.length; i++) ch[i] *= baseClipGain;
        }
      }
      const fadeInSamples = Math.min(
        Math.floor((channels[0]?.length ?? 0) / 2),
        Math.floor(edit.fadeInSec * currentSr),
      );
      const fadeOutSamples = Math.min(
        Math.floor((channels[0]?.length ?? 0) / 2),
        Math.floor(edit.fadeOutSec * currentSr),
      );
      if (fadeInSamples > 1 || fadeOutSamples > 1) {
        for (const ch of channels) {
          for (let i = 0; i < fadeInSamples; i++) ch[i] *= i / fadeInSamples;
          for (let i = 0; i < fadeOutSamples; i++) {
            ch[ch.length - 1 - i] *= i / fadeOutSamples;
          }
        }
      }
    }

    const bypass = Boolean(options.bypassDsp);
    const chain = resolveEffectiveChainForRender(options);
    const orderedActive = bypass
      ? []
      : getSortedModules(chain).filter(
          (m) => m.enabled && m.availability === 'implemented',
        );

    let lastAudioBuffer: AudioBuffer | null = null;

    if (orderedActive.length === 0) {
      // Bypassed or empty chain: resample cleanly to targetSampleRate if needed
      if (currentSr !== targetSampleRate) {
        const res = await this.runOfflineWebAudioSegment(
          channels,
          currentSr,
          targetSampleRate,
          chain,
          [],
          0,
          false,
          options.signal,
        );
        channels = res.channels;
        lastAudioBuffer = res.audioBuffer;
        currentSr = targetSampleRate;
      }
    } else {
      // Partition ordered active modules into contiguous WebAudio runs vs exact PCM stages
      type ExecutionUnit =
        | { kind: 'pcm'; module: EffectModuleInstance }
        | { kind: 'webaudio'; modules: EffectModuleInstance[] };

      const units: ExecutionUnit[] = [];
      let pendingWebAudio: EffectModuleInstance[] = [];

      const flushWebAudio = () => {
        if (pendingWebAudio.length > 0) {
          units.push({ kind: 'webaudio', modules: pendingWebAudio });
          pendingWebAudio = [];
        }
      };

      for (const mod of orderedActive) {
        if (PCM_OFFLINE_MODULE_TYPES.has(mod.type)) {
          flushWebAudio();
          units.push({ kind: 'pcm', module: mod });
        } else {
          pendingWebAudio.push(mod);
        }
      }
      flushWebAudio();

      // Execute every unit strictly in user order!
      for (let uIdx = 0; uIdx < units.length; uIdx++) {
        throwIfAborted(options.signal);
        const unit = units[uIdx];
        const isLastUnit = uIdx === units.length - 1;

        if (unit.kind === 'pcm') {
          const m = unit.module;
          if (m.type === 'time_stretch') {
            const speed = clampNum(Number(m.params.speedFactor) || 1.0, 0.5, 2.0);
            if (Math.abs(speed - 1.0) >= 0.004) {
              channels = channels.map((ch) =>
                applyWsolaTimeStretch(ch, speed, currentSr),
              );
            }
          } else if (m.type === 'pitch_shift') {
            const st = clampNum(Number(m.params.semitones) || 0, -12, 12);
            const ct = clampNum(Number(m.params.cents) || 0, -50, 50);
            if (Math.abs(st) >= 0.02 || Math.abs(ct) >= 1) {
              channels = channels.map((ch) =>
                applyPitchShiftIndependent(ch, st, ct, currentSr),
              );
            }
          } else if (m.type === 'formant_shift') {
            const adapter = getRegisteredFormantShiftAlgorithm();
            if (adapter) {
              channels = adapter.processPcm(channels, currentSr, {
                shiftSemitones: Number(m.params.shiftSemitones) || 0,
                preservePitch: Boolean(m.params.preservePitch ?? true),
              });
            }
          } else if (m.type === 'noise_gate') {
            channels = processNoiseGateOffline(channels, currentSr, {
              thresholdDb: Number(m.params.thresholdDb) || -45,
              attackMs: Number(m.params.attackMs) || 5,
              holdMs: Number(m.params.holdMs) || 60,
              releaseMs: Number(m.params.releaseMs) || 140,
              rangeDb: Number(m.params.rangeDb) || -36,
            });
          } else if (m.type === 'de_esser') {
            channels = processDeEsserOffline(channels, currentSr, {
              freqHz: Number(m.params.freqHz) || 6500,
              q: Number(m.params.q) || 2.8,
              thresholdDb: Number(m.params.thresholdDb) || -24,
              maxReductionDb: Number(m.params.maxReductionDb) || 7.5,
            });
          } else if (m.type === 'limiter') {
            channels = processBrickwallLimiterOffline(channels, currentSr, {
              ceilingDb: Number(m.params.ceilingDb) || -0.5,
              inputDriveDb: Number(m.params.inputDriveDb) || 0,
              releaseMs: Number(m.params.releaseMs) || 65,
            });
          }
          lastAudioBuffer = null;
        } else {
          const tailSec = estimateTailSecForModules(unit.modules);
          const nextSr = isLastUnit ? targetSampleRate : currentSr;
          const res = await this.runOfflineWebAudioSegment(
            channels,
            currentSr,
            nextSr,
            chain,
            unit.modules.map((m) => m.type),
            tailSec,
            isLastUnit && Boolean(options.dsp.safetyLimiter),
            options.signal,
          );
          channels = res.channels;
          lastAudioBuffer = res.audioBuffer;
          currentSr = nextSr;
        }
      }

      // Apply optional global safety limiter if last stage was PCM and limiter wasn't already last
      if (
        options.dsp.safetyLimiter &&
        orderedActive[orderedActive.length - 1]?.type !== 'limiter'
      ) {
        channels = processBrickwallLimiterOffline(channels, currentSr, {
          ceilingDb: -0.2,
          inputDriveDb: 0,
          releaseMs: 50,
        });
        lastAudioBuffer = null;
      }

      if (currentSr !== targetSampleRate) {
        channels = channels.map((ch) =>
          resampleLinear(ch, currentSr, targetSampleRate),
        );
        currentSr = targetSampleRate;
        lastAudioBuffer = null;
      }
    }

    throwIfAborted(options.signal);

    if (
      options.loudnessConfig &&
      (options.loudnessConfig.normalizationEnabled ||
        options.loudnessConfig.peakLimiterEnabled)
    ) {
      const normRes = applyLoudnessNormalizationAndLimiting(
        channels,
        targetSampleRate,
        options.loudnessConfig,
      );
      channels = normRes.channels;
      lastAudioBuffer = null;
    }

    const monoPcm = mixChannelsToMono(channels);
    applyMicroFadeInPlace(monoPcm, targetSampleRate, options.microFadeMs ?? 3);

    if (typeof options.normalizeTargetDb === 'number') {
      normalizeBufferInPlace(lastAudioBuffer, monoPcm, options.normalizeTargetDb);
    }

    return {
      audioBuffer: lastAudioBuffer,
      monoPcm,
      sampleRate: targetSampleRate,
      durationSec: monoPcm.length / Math.max(1, targetSampleRate),
      analysis: this.analyzer.analyze(monoPcm, targetSampleRate),
    };
  }

  /**
   * Non-destructively renders a multi-clip timeline sequence (respecting per-clip offsets,
   * gaps, per-clip modular `EffectChainConfig`, and bypass flags) into a single master `AudioBuffer`.
   */
  async renderTimelineSequence(
    clips: TimelineRenderClip[],
    options: RenderTimelineOptions,
  ): Promise<RenderedAudioResult> {
    throwIfAborted(options.signal);

    const targetSampleRate = Math.max(8000, Math.round(options.targetSampleRate));
    if (clips.length === 0) {
      const empty = new Float32Array(0);
      return {
        audioBuffer: null,
        monoPcm: empty,
        sampleRate: targetSampleRate,
        durationSec: 0,
        analysis: this.analyzer.analyze(empty, targetSampleRate),
      };
    }

    const renderedClips: Array<{
      pcm: Float32Array;
      startSec: number;
      pauseAfterSec: number;
    }> = [];

    let sequentialCursorSec = 0;
    let totalDurationSec = 0;

    for (const clip of clips) {
      throwIfAborted(options.signal);
      const res = await this.renderAsset(clip.asset, {
        dsp: clip.dsp,
        bypassDsp: clip.bypassDsp,
        targetSampleRate,
        selection: clip.selection,
        editDocument: clip.editDocument,
        microFadeMs: options.microFadeMs ?? 3,
        applySpeedTimeStretch: clip.applySpeedTimeStretch,
        signal: options.signal,
      });
      const pauseBeforeSec = Math.max(0, (clip.pauseBeforeMs ?? 0) / 1000);
      const startSec =
        typeof clip.startOffsetSec === 'number' &&
        Number.isFinite(clip.startOffsetSec)
          ? Math.max(0, clip.startOffsetSec)
          : sequentialCursorSec + pauseBeforeSec;
      const pauseAfterSec = Math.max(0, (clip.pauseAfterMs ?? 0) / 1000);
      renderedClips.push({
        pcm: res.monoPcm,
        startSec,
        pauseAfterSec,
      });
      const clipEndSec = startSec + res.durationSec;
      sequentialCursorSec = clipEndSec + pauseAfterSec;
      totalDurationSec = Math.max(totalDurationSec, sequentialCursorSec);
    }

    throwIfAborted(options.signal);

    const totalSamples = Math.max(1, Math.ceil(totalDurationSec * targetSampleRate));
    const masterMono = new Float32Array(totalSamples);

    for (const rc of renderedClips) {
      const startIdx = Math.max(0, Math.floor(rc.startSec * targetSampleRate));
      const len = rc.pcm.length;
      for (let i = 0; i < len && startIdx + i < totalSamples; i++) {
        masterMono[startIdx + i] += rc.pcm[i];
      }
    }

    applyMicroFadeInPlace(masterMono, targetSampleRate, options.microFadeMs ?? 3);

    let masterAudioBuffer: AudioBuffer | null = null;
    const OfflineCtor = getOfflineAudioContextCtor();
    if (OfflineCtor) {
      const dummy = new OfflineCtor(1, 1, targetSampleRate);
      masterAudioBuffer = dummy.createBuffer(1, totalSamples, targetSampleRate);
      masterAudioBuffer.getChannelData(0).set(masterMono);
    }

    if (typeof options.normalizeTargetDb === 'number') {
      normalizeBufferInPlace(
        masterAudioBuffer,
        masterMono,
        options.normalizeTargetDb,
      );
    }

    return {
      audioBuffer: masterAudioBuffer,
      monoPcm: masterMono,
      sampleRate: targetSampleRate,
      durationSec: totalSamples / targetSampleRate,
      analysis: this.analyzer.analyze(masterMono, targetSampleRate),
    };
  }
}
