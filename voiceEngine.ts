import {
  AudioDspParams,
  PlaybackSelectionRange,
  TimelinePlaybackClip,
  TimelineRenderClip,
  WavVerificationResult,
  WaveformEditDocument,
  dbToLinear,
  getAudioCore,
  getDocumentDurationSec,
  linearToDb,
} from './audio/core';
import { processBrickwallLimiterOffline } from './audio/core/dsp/wsola';
import {
  ScriptSegment,
  VocalPreset,
  VoiceDspParams,
  getConfig,
} from './constants';
import type { TTSVoice } from './engine/ttsProvider';
import type { MasteringConfig } from './presets/presetTypes';
import type { PronunciationRule, ScriptBlock } from './script/scriptTypes';

/**
 * Applies final mastering stage (sub-sonic HPF, output gain, LUFS/Peak targeting,
 * brickwall limiter ceiling/drive/release, and mono/stereo channel formatting)
 * identically for verified single-segment and full-timeline WAV export.
 */
function applyMasteringStageToPcm(
  inputMono: Float32Array,
  sampleRate: number,
  mastering: MasteringConfig | undefined,
  normalizeFallback: boolean,
): { channels: Float32Array[]; peakTargetDb?: number; bitDepth: 16 | 32 } {
  const pcm = new Float32Array(inputMono);
  if (!mastering) {
    return {
      channels: [pcm],
      peakTargetDb: normalizeFallback
        ? getConfig('autoNormalizeTargetDb')
        : undefined,
      bitDepth: 16,
    };
  }

  // 1. Optional sub-sonic high-pass filter (1-pole Butterworth approximation, 20..120 Hz)
  if (mastering.subSonicHighPassHz >= 20 && pcm.length > 2) {
    const fc = Math.min(120, Math.max(20, mastering.subSonicHighPassHz));
    const rc = 1 / (2 * Math.PI * fc);
    const dt = 1 / Math.max(8000, sampleRate);
    const alpha = rc / (rc + dt);
    let prevX = pcm[0];
    let prevY = 0;
    for (let i = 0; i < pcm.length; i++) {
      const x = pcm[i];
      const y = alpha * (prevY + x - prevX);
      pcm[i] = y;
      prevX = x;
      prevY = y;
    }
  }

  // 2. Output trim gain
  if (Math.abs(mastering.outputGainDb) >= 0.05) {
    const gain = dbToLinear(mastering.outputGainDb);
    for (let i = 0; i < pcm.length; i++) {
      pcm[i] *= gain;
    }
  }

  // 3. Integrated loudness targeting (ITU-R BS.1770 RMS approximation) when normalization enabled
  if (mastering.enableNormalization && pcm.length > 0) {
    let sumSq = 0;
    let activeCount = 0;
    for (let i = 0; i < pcm.length; i++) {
      const s = pcm[i];
      const sq = s * s;
      // Gate silence below -55 dBFS when estimating dialogue loudness
      if (sq > 3.16e-6) {
        sumSq += sq;
        activeCount += 1;
      }
    }
    if (activeCount > 0) {
      const gatedRmsDb = linearToDb(Math.sqrt(sumSq / activeCount));
      // Target loudness clamped to reasonable makeup boost (+14 dB max)
      const desiredGainDb = Math.max(
        -18,
        Math.min(14, mastering.targetLoudnessLufs - gatedRmsDb),
      );
      const lufsGain = dbToLinear(desiredGainDb);
      for (let i = 0; i < pcm.length; i++) {
        pcm[i] *= lufsGain;
      }
    }
  }

  // 4. Final brickwall limiter governed by mastering ceiling/drive/release
  let processedChannels: Float32Array[] = [pcm];
  if (mastering.limiterEnabled) {
    processedChannels = processBrickwallLimiterOffline(
      processedChannels,
      sampleRate,
      {
        ceilingDb: mastering.limiterCeilingDb,
        inputDriveDb: mastering.limiterDriveDb,
        releaseMs: mastering.limiterReleaseMs,
      },
    );
  }

  // 5. Peak ceiling enforcement
  const targetPeak = mastering.enableNormalization
    ? Math.min(mastering.targetPeakDbfs, mastering.limiterCeilingDb)
    : undefined;

  if (typeof targetPeak === 'number') {
    const ch0 = processedChannels[0];
    let peak = 0;
    for (let i = 0; i < ch0.length; i++) {
      const a = Math.abs(ch0[i]);
      if (a > peak) peak = a;
    }
    const maxAllowed = dbToLinear(targetPeak);
    if (peak > maxAllowed && peak > 1e-6) {
      const scale = maxAllowed / peak;
      for (let i = 0; i < ch0.length; i++) {
        ch0[i] *= scale;
      }
    }
  }

  // 6. Channel format (mono vs dual-channel stereo WAV)
  if (mastering.channels === 'stereo') {
    const mono = processedChannels[0];
    processedChannels = [mono, new Float32Array(mono)];
  }

  return {
    channels: processedChannels,
    peakTargetDb: undefined, // Already mastered & peak-guarded above
    bitDepth: mastering.bitDepth,
  };
}

function createAudioBufferFromChannels(
  channels: Float32Array[],
  sampleRate: number,
): AudioBuffer | Float32Array {
  if (channels.length <= 1) return channels[0] ?? new Float32Array(0);
  const ctx = getAudioCore().buffers.getContext();
  if (ctx) {
    const buf = ctx.createBuffer(channels.length, channels[0].length, sampleRate);
    for (let ch = 0; ch < channels.length; ch++) {
      buf.getChannelData(ch).set(channels[ch]);
    }
    return buf;
  }
  return channels[0];
}

type ExportableSegment = ScriptBlock | ScriptSegment;

function resolveExportableDsp(
  seg: ExportableSegment,
  preset: VocalPreset,
): VoiceDspParams {
  if ('synthesisParams' in seg && seg.synthesisParams) {
    return seg.synthesisParams;
  }
  if ('dspOverride' in seg && seg.dspOverride) {
    return seg.dspOverride;
  }
  return preset.dsp;
}

function getPauseBeforeMs(seg: ExportableSegment): number {
  return 'pauseBeforeMs' in seg && typeof seg.pauseBeforeMs === 'number'
    ? Math.max(0, seg.pauseBeforeMs)
    : 0;
}

export type ClipSourceKind = 'tts_provider' | 'imported_audio';
export type ClipAudioOrigin = 'imported' | 'tts';
export type ExportAudioOrigin = 'imported' | 'tts' | 'mixed';

export interface SynthesizedClip {
  /** Immutable AudioAsset ID inside AudioCore.buffers (never overwritten destructively). */
  assetId: string;
  segmentId: string;
  source: ClipSourceKind;
  /** Explicit honest audio state: 'imported' (Audio importado) or 'generated' (Audio generado) */
  audioState: 'imported' | 'generated';
  origin: ClipAudioOrigin;
  isNeuralTts: boolean;
  providerId: string;
  providerName: string;
  modelId?: string;
  voiceId: string;
  voiceName: string;
  backendLabel: string;
  sampleRate: number;
  durationSec: number;
  /** Immutable dry PCM snapshot copy (authoritative copy lives in AudioAsset). */
  dryPcm: Float32Array;
  /** Non-destructively rendered preview PCM for waveform & offline diagnostics. */
  wetPcm: Float32Array;
  dryPeakDb: number;
  wetPeakDb: number;
  wetRmsDb: number;
  isClipping: boolean;
  /** 60 Hz RMS envelope (0..1) for live VU fallback & optional JSON export */
  rmsEnvelope: Float32Array;
  /** Downsampled [min, max] pairs for crisp waveform rendering */
  dryPeaks: Float32Array;
  wetPeaks: Float32Array;
  engineLabel: string;
  elapsedMs: number;
  chunkCount: number;
  generatedAt: number;
  importedFilename?: string;
  sourceFileName?: string;
  formatLabel?: string;
  originalChannels?: number;
  fileSizeBytes?: number;
}

export type WavVerificationReport = WavVerificationResult;

export interface ExportBundleSummary {
  wavFilename: string;
  jsonFilename?: string;
  wavBlob: Blob;
  wavBytes: number;
  jsonBytes: number;
  durationSec: number;
  sampleRate: number;
  segmentCount: number;
  peakDb: number;
  rmsDb: number;
  voiceId: string;
  backendLabel: string;
  origin: ExportAudioOrigin;
  audioStateLabel: string;
  isNeuralTts: boolean;
  sourceFileName?: string;
  verification: WavVerificationReport;
}

export { dbToLinear, linearToDb };

export function toAudioDspParams(
  dsp: VoiceDspParams,
  safetyLimiter = false,
): AudioDspParams {
  return {
    ...dsp,
    safetyLimiter,
  };
}

export function estimateDialogueDurationSec(text: string, rate = 1.0): number {
  return estimateWebSpeechDurationSec(text, rate);
}

const measuredSpeechDurationCache = new Map<string, number>();

function makeSpeechDurationCacheKey(
  text: string,
  voiceURI: string | undefined,
  rate: number,
): string {
  return `${voiceURI || 'default'}|${rate.toFixed(2)}|${text.trim()}`;
}

/**
 * Calibrated Spanish speech duration estimator for OS Web Speech voices
 * and ungenerated dialogue timeline previews.
 */
export function estimateWebSpeechDurationSec(
  text: string,
  rate = 1.0,
): number {
  const clean = text.trim();
  if (!clean) return 0.5;
  const clampedRate = Math.max(0.5, Math.min(2.0, rate));
  let spokenChars = 0;
  let spaces = 0;
  let shortPauses = 0;
  let longPauses = 0;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === ' ' || ch === '\n' || ch === '\t') {
      spaces++;
    } else if (ch === ',' || ch === ';' || ch === ':') {
      shortPauses++;
    } else if (ch === '.' || ch === '!' || ch === '?') {
      longPauses++;
    } else if (ch !== '¡' && ch !== '¿') {
      spokenChars++;
    }
  }

  const baseSec =
    spokenChars / 15.4 +
    spaces * 0.012 +
    shortPauses * 0.22 +
    longPauses * 0.36 +
    0.16;

  return Math.max(0.45, baseSec / clampedRate);
}

export function getWebSpeechDurationSec(
  text: string,
  rate = 1.0,
  voiceURI?: string,
): number {
  const clean = text.trim();
  if (!clean) return 0.5;
  const key = makeSpeechDurationCacheKey(clean, voiceURI, rate);
  const cached = measuredSpeechDurationCache.get(key);
  if (typeof cached === 'number' && Number.isFinite(cached) && cached >= 0.3) {
    return cached;
  }
  return estimateWebSpeechDurationSec(clean, rate);
}

export function buildWaveformPeaks(
  pcm: Float32Array,
  bucketCount = 420,
): Float32Array {
  return getAudioCore().analyzer.extractWaveformPeaks(pcm, bucketCount);
}

export function buildRmsEnvelope(
  pcm: Float32Array,
  sampleRate: number,
  fps = 60,
): Float32Array {
  return getAudioCore().analyzer.extractRmsEnvelope(pcm, sampleRate, fps);
}

export function measureMetrics(pcm: Float32Array): {
  peakLinear: number;
  peakDb: number;
  rmsDb: number;
  hasNonFinite: boolean;
} {
  const res = getAudioCore().analyzer.analyze(pcm, 44100);
  return {
    peakLinear: res.peakLinear,
    peakDb: res.peakDb,
    rmsDb: res.rmsDb,
    hasNonFinite: res.hasNonFinite,
  };
}

/**
 * Non-destructively registers raw PCM (from any TTSProvider or local imported file)
 * as an immutable `AudioAsset` in `AudioCore.buffers` and renders a non-destructive
 * preview through `AudioCore.renderer` (`OfflineAudioContext` + `EffectsChain`).
 */
export async function buildClipFromPcm(params: {
  segmentId: string;
  source: ClipSourceKind;
  audioState?: 'imported' | 'generated';
  origin?: ClipAudioOrigin;
  isNeuralTts?: boolean;
  providerId: string;
  providerName: string;
  modelId?: string;
  dryPcm: Float32Array;
  sampleRate: number;
  voiceId: string;
  voiceName: string;
  backendLabel: string;
  dsp: VoiceDspParams;
  applySafetyLimiter: boolean;
  elapsedMs: number;
  chunkCount: number;
  importedFilename?: string;
  sourceFileName?: string;
  formatLabel?: string;
  originalChannels?: number;
  fileSizeBytes?: number;
}): Promise<SynthesizedClip> {
  const audioCore = getAudioCore();
  const audioState: 'imported' | 'generated' =
    params.audioState ??
    (params.source === 'imported_audio' ? 'imported' : 'generated');
  const origin: ClipAudioOrigin =
    params.origin ?? (audioState === 'imported' ? 'imported' : 'tts');
  const assetOrigin: 'imported' | 'generated' =
    audioState === 'imported' ? 'imported' : 'generated';
  const isNeuralTts =
    audioState === 'imported' ? false : Boolean(params.isNeuralTts);
  const resolvedSourceFile = params.sourceFileName ?? params.importedFilename;

  // Register immutable original PCM inside AudioCore.buffers (NEVER overwritten)
  const assetId = `clip_${params.segmentId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const asset = audioCore.buffers.registerPcm(params.dryPcm, params.sampleRate, {
    id: assetId,
    name: resolvedSourceFile || params.voiceName || params.segmentId,
    origin: assetOrigin,
    metadata: {
      sourceFileName: resolvedSourceFile,
      formatLabel: params.formatLabel,
      originalChannels: params.originalChannels ?? 1,
      fileSizeBytes: params.fileSizeBytes,
      providerLabel: params.providerName,
      voiceLabel: params.voiceName,
    },
  });

  const applyRateInDsp = audioState === 'imported';
  const dspParams = toAudioDspParams(params.dsp, params.applySafetyLimiter);

  const rendered = await audioCore.renderer.renderAsset(asset, {
    dsp: dspParams,
    bypassDsp: false,
    targetSampleRate: asset.sampleRate,
    applySpeedTimeStretch: applyRateInDsp,
    microFadeMs: 2,
  });

  const dryAnalysis = audioCore.analyzer.analyze(asset);
  const wetAnalysis = rendered.analysis;
  const clipThreshold = getConfig('clippingThresholdDb');

  return {
    assetId: asset.id,
    segmentId: params.segmentId,
    source: audioState === 'imported' ? 'imported_audio' : params.source,
    audioState,
    origin,
    isNeuralTts,
    providerId: params.providerId,
    providerName: params.providerName,
    modelId: audioState === 'imported' ? undefined : params.modelId,
    voiceId: params.voiceId,
    voiceName: params.voiceName,
    backendLabel: params.backendLabel,
    sampleRate: asset.sampleRate,
    durationSec: rendered.durationSec || asset.durationSec,
    dryPcm: asset.getMonoPreviewPcm(),
    wetPcm: rendered.monoPcm,
    dryPeakDb: dryAnalysis.peakDb,
    wetPeakDb: wetAnalysis.peakDb,
    wetRmsDb: wetAnalysis.rmsDb,
    isClipping: wetAnalysis.peakDb > clipThreshold,
    rmsEnvelope: audioCore.analyzer.extractRmsEnvelope(
      rendered.monoPcm,
      asset.sampleRate,
      60,
    ),
    dryPeaks: audioCore.analyzer.extractWaveformPeaks(asset, 420),
    wetPeaks: audioCore.analyzer.extractWaveformPeaks(rendered.monoPcm, 420),
    engineLabel: `${params.providerName} · ${params.backendLabel}`,
    elapsedMs: params.elapsedMs,
    chunkCount: params.chunkCount,
    generatedAt: Date.now(),
    importedFilename: resolvedSourceFile,
    sourceFileName: resolvedSourceFile,
    formatLabel: params.formatLabel,
    originalChannels: params.originalChannels,
    fileSizeBytes: params.fileSizeBytes,
  };
}

/**
 * Non-destructively updates waveform preview peaks & offline metrics for an existing clip
 * from its immutable `AudioAsset` using `AudioCore.renderer` + `AudioCore.analyzer`.
 * Original `AudioAsset` PCM is NEVER mutated.
 */
export async function reprocessClipNonDestructive(
  existing: SynthesizedClip,
  nextDsp: VoiceDspParams,
  applySafetyLimiter: boolean,
  signal?: AbortSignal,
  editDocument?: WaveformEditDocument | null,
): Promise<SynthesizedClip> {
  const audioCore = getAudioCore();
  let asset = audioCore.buffers.getAsset(existing.assetId);
  if (!asset || asset.isDisposed()) {
    asset = audioCore.buffers.registerPcm(existing.dryPcm, existing.sampleRate, {
      id: existing.assetId,
      name: existing.sourceFileName || existing.voiceName,
      origin: existing.audioState === 'imported' ? 'imported' : 'generated',
    });
  }

  const applySpeedTimeStretch = existing.audioState === 'imported';
  const rendered = await audioCore.renderer.renderAsset(asset, {
    dsp: toAudioDspParams(nextDsp, applySafetyLimiter),
    bypassDsp: false,
    targetSampleRate: asset.sampleRate,
    editDocument: editDocument ?? null,
    applySpeedTimeStretch,
    microFadeMs: 2,
    signal,
  });

  const clipThreshold = getConfig('clippingThresholdDb');
  return {
    ...existing,
    wetPcm: rendered.monoPcm,
    durationSec: rendered.durationSec || asset.durationSec,
    wetPeakDb: rendered.analysis.peakDb,
    wetRmsDb: rendered.analysis.rmsDb,
    isClipping: rendered.analysis.peakDb > clipThreshold,
    wetPeaks: audioCore.analyzer.extractWaveformPeaks(rendered.monoPcm, 420),
    rmsEnvelope: audioCore.analyzer.extractRmsEnvelope(
      rendered.monoPcm,
      asset.sampleRate,
      60,
    ),
  };
}

/**
 * Non-destructively renders a single segment from its immutable `AudioAsset` at the
 * target sample rate through `AudioCore.renderer`, encodes 16-bit PCM WAV via
 * `AudioCore.exporter`, and verifies binary + shared-AudioContext decode integrity.
 */
export async function exportSegmentWav(
  segment: ExportableSegment,
  voice: TTSVoice | undefined,
  preset: VocalPreset,
  clip: SynthesizedClip,
  options: {
    sampleRate: number;
    normalize: boolean;
    includeRmsJson: boolean;
    bypassDsp: boolean;
    safetyLimiter?: boolean;
    selection?: PlaybackSelectionRange | null;
    editDocument?: WaveformEditDocument | null;
    mastering?: MasteringConfig;
  },
): Promise<ExportBundleSummary> {
  if (
    (clip.source !== 'tts_provider' && clip.source !== 'imported_audio') ||
    clip.dryPcm.length === 0
  ) {
    throw new Error(
      'Este segmento no cuenta con un búfer PCM válido para exportar WAV.',
    );
  }

  const audioCore = getAudioCore();
  let asset = audioCore.buffers.getAsset(clip.assetId);
  if (!asset || asset.isDisposed()) {
    asset = audioCore.buffers.registerPcm(clip.dryPcm, clip.sampleRate, {
      id: clip.assetId,
      name: clip.sourceFileName || clip.voiceName,
      origin: clip.audioState === 'imported' ? 'imported' : 'generated',
    });
  }

  const effDsp = resolveExportableDsp(segment, preset);
  const resolvedSr = options.mastering?.sampleRate ?? options.sampleRate;
  const rendered = await audioCore.renderer.renderAsset(asset, {
    dsp: toAudioDspParams(effDsp, Boolean(options.safetyLimiter)),
    bypassDsp: options.bypassDsp,
    targetSampleRate: resolvedSr,
    selection: options.selection ?? null,
    editDocument: options.editDocument ?? null,
    normalizeTargetDb:
      !options.mastering && options.normalize
        ? getConfig('autoNormalizeTargetDb')
        : undefined,
    applySpeedTimeStretch: clip.audioState === 'imported',
    microFadeMs: 3,
  });

  const mastered = applyMasteringStageToPcm(
    rendered.monoPcm,
    resolvedSr,
    options.mastering,
    options.normalize,
  );
  const encodeInput = createAudioBufferFromChannels(
    mastered.channels,
    resolvedSr,
  );
  const encoded =
    mastered.bitDepth === 32
      ? audioCore.exporter.encodeWav32BitFloat(encodeInput, resolvedSr, {
          normalizeTargetDb: mastered.peakTargetDb,
        })
      : audioCore.exporter.encodeWav16Bit(encodeInput, resolvedSr, {
          normalizeTargetDb: mastered.peakTargetDb,
          dither: true,
        });

  // Full programmatic verification: RIFF/WAVE binary + non-silent RMS + shared-context decode check
  const verification = await audioCore.exporter.verifyWavBlob(encoded.blob);
  if (!verification.valid) {
    throw new Error(
      `Verificación WAV fallida: ${verification.errors.join(' ')}`,
    );
  }

  const safeSlug =
    segment.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '') || segment.id;
  const wavFilename = `voiceforge_${safeSlug}.wav`;
  const jsonFilename = `voiceforge_${safeSlug}.json`;

  const isImported =
    clip.audioState === 'imported' || clip.origin === 'imported';
  const audioStateLabel = isImported ? 'Audio importado' : 'Audio generado';

  const manifestResult = audioCore.exporter.buildAssetManifestJson({
    wavFilename,
    origin: isImported ? 'imported' : 'generated',
    sampleRate: resolvedSr,
    bitDepth: mastered.bitDepth,
    channels: encoded.channels,
    durationSec: verification.durationSec,
    peakDb: encoded.peakDb,
    rmsDb: encoded.rmsDb,
    normalized: options.mastering
      ? options.mastering.enableNormalization
      : options.normalize,
    dsp: toAudioDspParams(effDsp, Boolean(options.safetyLimiter)),
    verification,
    extra: {
      mastering: options.mastering ?? null,
      audioState: isImported ? 'imported' : 'generated',
      audioStateLabel,
      isNeuralTts: isImported ? false : clip.isNeuralTts,
      source: clip.source,
      sourceFileName: isImported
        ? clip.sourceFileName ?? clip.importedFilename
        : undefined,
      providerId: clip.providerId,
      providerName: clip.providerName,
      modelId: isImported ? undefined : clip.modelId,
      backend: clip.backendLabel,
      segment: {
        id: segment.id,
        title: segment.title,
        origin: isImported ? 'imported' : 'tts',
        audioState: isImported ? 'imported' : 'generated',
        audioStateLabel,
        isNeuralTts: isImported ? false : clip.isNeuralTts,
        sourceFileName: isImported
          ? clip.sourceFileName ?? clip.importedFilename
          : undefined,
        voiceId: clip.voiceId,
        voiceName: isImported ? clip.voiceName : voice?.name ?? clip.voiceName,
        preset: preset.name,
        emotion: segment.emotion,
        pauseBeforeMs: getPauseBeforeMs(segment),
        pauseAfterMs: segment.pauseAfterMs,
        srtTiming: 'srtTiming' in segment ? segment.srtTiming : undefined,
        text: segment.text,
        dsp: effDsp,
        regions: options.editDocument?.regions ?? [],
        markers: options.editDocument?.markers ?? [],
        rmsEnvelope60Hz: options.includeRmsJson
          ? Array.from(clip.rmsEnvelope, (v) => Number(v.toFixed(3)))
          : undefined,
      },
    },
  });

  audioCore.exporter.triggerDownload(encoded.blob, wavFilename);
  audioCore.exporter.triggerDownload(manifestResult.blob, jsonFilename);

  return {
    wavFilename,
    jsonFilename,
    wavBlob: encoded.blob,
    wavBytes: encoded.blob.size,
    jsonBytes: manifestResult.blob.size,
    durationSec: verification.durationSec,
    sampleRate: resolvedSr,
    segmentCount: 1,
    peakDb: encoded.peakDb,
    rmsDb: encoded.rmsDb,
    voiceId: clip.voiceId,
    backendLabel: clip.backendLabel,
    origin: isImported ? 'imported' : 'tts',
    audioStateLabel,
    isNeuralTts: isImported ? false : clip.isNeuralTts,
    sourceFileName: isImported
      ? clip.sourceFileName ?? clip.importedFilename
      : undefined,
    verification,
  };
}

/**
 * Non-destructively renders the full multi-clip timeline sequence through
 * `AudioCore.renderer`, encodes 16-bit PCM WAV via `AudioCore.exporter`, and
 * verifies binary + shared-AudioContext playability.
 */
export async function exportTimelineBundle(
  projectName: string,
  segments: ExportableSegment[],
  voices: TTSVoice[],
  presets: VocalPreset[],
  clips: Record<string, SynthesizedClip>,
  options: {
    sampleRate: number;
    normalize: boolean;
    includeRmsJson: boolean;
    bypassDsp: boolean;
    safetyLimiter?: boolean;
    mastering?: MasteringConfig;
    editDocuments?: Record<string, WaveformEditDocument>;
  },
): Promise<ExportBundleSummary> {
  const audioCore = getAudioCore();
  const renderClips: TimelineRenderClip[] = [];
  const manifestSegments: Record<string, unknown>[] = [];
  const usedVoices = new Set<string>();
  const usedProviders = new Set<string>();
  let hasImported = false;
  let hasGenerated = false;
  let hasNeuralTts = false;
  let backendLabel = 'PCM Local';
  let cursorSec = 0;

  for (const segment of segments) {
    const clip = clips[segment.id];
    if (!clip || clip.dryPcm.length === 0) continue;

    let asset = audioCore.buffers.getAsset(clip.assetId);
    if (!asset || asset.isDisposed()) {
      asset = audioCore.buffers.registerPcm(clip.dryPcm, clip.sampleRate, {
        id: clip.assetId,
        name: clip.sourceFileName || clip.voiceName,
        origin: clip.audioState === 'imported' ? 'imported' : 'generated',
      });
    }

    const isImported =
      clip.audioState === 'imported' || clip.origin === 'imported';
    if (isImported) hasImported = true;
    else hasGenerated = true;
    if (!isImported && clip.isNeuralTts) hasNeuralTts = true;

    usedVoices.add(clip.voiceId);
    usedProviders.add(clip.providerName);
    backendLabel = clip.backendLabel;

    const voice = voices.find((v) => v.id === segment.voiceId);
    const preset = presets.find((p) => p.id === segment.presetId) ?? presets[0];
    const effDsp = resolveExportableDsp(segment, preset);
    const pauseBeforeMs = getPauseBeforeMs(segment);
    const segEditDoc = options.editDocuments?.[segment.id] ?? null;

    renderClips.push({
      id: segment.id,
      asset,
      editDocument: segEditDoc,
      dsp: toAudioDspParams(effDsp, Boolean(options.safetyLimiter)),
      bypassDsp: options.bypassDsp,
      pauseBeforeMs,
      pauseAfterMs: segment.pauseAfterMs,
      applySpeedTimeStretch: isImported,
    });

    cursorSec += pauseBeforeMs / 1000;
    const startSec = cursorSec;
    const durSec =
      segEditDoc && segEditDoc.regions.length > 0
        ? getDocumentDurationSec(segEditDoc)
        : clip.durationSec;
    cursorSec += durSec + Math.max(0, segment.pauseAfterMs / 1000);

    manifestSegments.push({
      id: segment.id,
      title: segment.title,
      origin: isImported ? 'imported' : 'tts',
      audioState: isImported ? 'imported' : 'generated',
      audioStateLabel: isImported ? 'Audio importado' : 'Audio generado',
      isNeuralTts: isImported ? false : clip.isNeuralTts,
      sourceFileName: isImported
        ? clip.sourceFileName ?? clip.importedFilename
        : undefined,
      source: clip.source,
      providerId: clip.providerId,
      voiceId: clip.voiceId,
      voiceName: isImported ? clip.voiceName : voice?.name ?? clip.voiceName,
      preset: preset?.name ?? 'Personalizado',
      emotion: segment.emotion,
      text: segment.text,
      startSec: Number(startSec.toFixed(3)),
      endSec: Number((startSec + durSec).toFixed(3)),
      pauseBeforeMs,
      pauseAfterMs: segment.pauseAfterMs,
      srtTiming: 'srtTiming' in segment ? segment.srtTiming : undefined,
      regions: segEditDoc?.regions ?? [],
      markers: segEditDoc?.markers ?? [],
      peakDb: Number(clip.wetPeakDb.toFixed(2)),
      rmsEnvelope60Hz: options.includeRmsJson
        ? Array.from(clip.rmsEnvelope, (v) => Number(v.toFixed(3)))
        : undefined,
    });
  }

  if (renderClips.length === 0) {
    throw new Error(
      'No hay segmentos con audio PCM (sintetizado o importado) para exportar la línea de tiempo.',
    );
  }

  const resolvedSr = options.mastering?.sampleRate ?? options.sampleRate;
  const rendered = await audioCore.renderer.renderTimelineSequence(renderClips, {
    targetSampleRate: resolvedSr,
    normalizeTargetDb:
      !options.mastering && options.normalize
        ? getConfig('autoNormalizeTargetDb')
        : undefined,
    microFadeMs: 3,
  });

  const mastered = applyMasteringStageToPcm(
    rendered.monoPcm,
    resolvedSr,
    options.mastering,
    options.normalize,
  );
  const encodeInput = createAudioBufferFromChannels(
    mastered.channels,
    resolvedSr,
  );
  const encoded =
    mastered.bitDepth === 32
      ? audioCore.exporter.encodeWav32BitFloat(encodeInput, resolvedSr, {
          normalizeTargetDb: mastered.peakTargetDb,
        })
      : audioCore.exporter.encodeWav16Bit(encodeInput, resolvedSr, {
          normalizeTargetDb: mastered.peakTargetDb,
          dither: true,
        });

  const verification = await audioCore.exporter.verifyWavBlob(encoded.blob);
  if (!verification.valid) {
    throw new Error(
      `Verificación WAV maestra fallida: ${verification.errors.join(' ')}`,
    );
  }

  const safeProject =
    projectName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '') || 'guion_maestro';
  const wavFilename = `voiceforge_${safeProject}.wav`;
  const jsonFilename = `voiceforge_${safeProject}_manifest.json`;

  const bundleOrigin: ExportAudioOrigin =
    hasImported && hasGenerated
      ? 'mixed'
      : hasImported
        ? 'imported'
        : 'tts';
  const bundleStateLabel =
    bundleOrigin === 'mixed'
      ? 'Audio importado y generado'
      : bundleOrigin === 'imported'
        ? 'Audio importado'
        : 'Audio generado';

  const manifest = {
    studio: 'Timbre TTS',
    formatVersion: '6.0',
    origin: bundleOrigin,
    audioState:
      bundleOrigin === 'mixed'
        ? 'mixed'
        : bundleOrigin === 'imported'
          ? 'imported'
          : 'generated',
    audioStateLabel: bundleStateLabel,
    isNeuralTts: hasNeuralTts && !hasImported,
    providers: Array.from(usedProviders),
    backend: backendLabel,
    exportedAt: new Date().toISOString(),
    projectName,
    sampleRate: resolvedSr,
    bitDepth: mastered.bitDepth,
    channels: encoded.channels,
    normalized: options.mastering
      ? options.mastering.enableNormalization
      : options.normalize,
    mastering: options.mastering ?? null,
    peakDb: Number(encoded.peakDb.toFixed(2)),
    rmsDb: Number(encoded.rmsDb.toFixed(2)),
    totalDurationSec: Number(verification.durationSec.toFixed(3)),
    masterWavFile: wavFilename,
    verification: {
      codec: verification.codec,
      valid: verification.valid,
      sampleCount: verification.sampleCount,
      decodeVerified: verification.decodeVerified,
    },
    segments: manifestSegments,
  };

  const jsonBlob = new Blob([JSON.stringify(manifest, null, 2)], {
    type: 'application/json',
  });

  audioCore.exporter.triggerDownload(encoded.blob, wavFilename);
  audioCore.exporter.triggerDownload(jsonBlob, jsonFilename);

  return {
    wavFilename,
    jsonFilename,
    wavBlob: encoded.blob,
    wavBytes: encoded.blob.size,
    jsonBytes: jsonBlob.size,
    durationSec: verification.durationSec,
    sampleRate: resolvedSr,
    segmentCount: manifestSegments.length,
    peakDb: encoded.peakDb,
    rmsDb: encoded.rmsDb,
    voiceId: Array.from(usedVoices).join(', '),
    backendLabel: Array.from(usedProviders).join(' + ') || backendLabel,
    origin: bundleOrigin,
    audioStateLabel: bundleStateLabel,
    isNeuralTts: hasNeuralTts && !hasImported,
    verification,
  };
}

export function exportScriptJson(
  projectName: string,
  segments: ExportableSegment[],
  presets: VocalPreset[],
  pronunciationRules?: PronunciationRule[],
): { filename: string; bytes: number } {
  const payload = JSON.stringify(
    {
      studio: 'Timbre TTS',
      version: 6,
      exportedAt: new Date().toISOString(),
      projectName,
      segments,
      presets,
      pronunciationRules: pronunciationRules ?? [],
    },
    null,
    2,
  );
  const blob = new Blob([payload], { type: 'application/json' });
  const filename = 'voiceforge_guion_proyecto.json';
  getAudioCore().exporter.triggerDownload(blob, filename);
  return { filename, bytes: blob.size };
}

export type ActivePlaybackMode = 'none' | 'pcm' | 'web_speech';

function sliceTextFromFraction(
  text: string,
  fraction: number,
): { spokenText: string; actualFraction: number } {
  const clean = text.trim();
  if (!clean || fraction <= 0.03) {
    return { spokenText: clean, actualFraction: 0 };
  }
  const targetIdx = Math.floor(clean.length * Math.min(0.92, fraction));
  if (targetIdx <= 0) {
    return { spokenText: clean, actualFraction: 0 };
  }
  const nextSpace = clean.indexOf(' ', targetIdx);
  if (nextSpace === -1 || nextSpace >= clean.length - 2) {
    return { spokenText: clean, actualFraction: 0 };
  }
  const sliced = clean.slice(nextSpace + 1).trim();
  if (!sliced) {
    return { spokenText: clean, actualFraction: 0 };
  }
  return {
    spokenText: sliced,
    actualFraction: (nextSpace + 1) / clean.length,
  };
}

/**
 * Thin studio playback coordinator bridging:
 * - `AudioCore.transport` (for ALL PCM audio playback, live EffectsChain + AudioWorklet,
 *   volume/mute, loop, range selection, timeline sequence, and WAV verification)
 * - OS Web Speech (`window.speechSynthesis`) for live-speech-only OS voices
 *
 * Enforces strict single-voice mutual exclusion via `AudioTransport.setOnBeforeStart()`
 * without coupling `AudioCore` to any TTS provider!
 */
export class StudioVoicePlayer {
  private readonly audioCore = getAudioCore();
  private activeUtterance: SpeechSynthesisUtterance | null = null;
  private speechSessionId = 0;
  private activeMode: ActivePlaybackMode = 'none';
  private speechPlaying = false;
  private speechQueuedAtPerfMs = 0;
  private speechClockStartMs = 0;
  private speechLastTickPerfMs = 0;
  private speechHasStarted = false;
  private speechSmoothPosSec = 0;
  private speechRateMultiplier = 1.0;
  private speechTargetRateMultiplier = 1.0;
  private speechLastBoundaryMs = 0;
  private speechStartOffsetSec = 0;
  private speechPausedOffsetSec = 0;
  private speechDurationSec = 0;
  private speechLoop = false;
  private speechOnEndedCb: (() => void) | null = null;
  private loopTimeoutId: number | null = null;
  private speechSafetyTimeoutId: number | null = null;

  constructor() {
    // Whenever AudioCore.transport starts any PCM source, immediately cancel OS Web Speech
    this.audioCore.transport.setOnBeforeStart(() => {
      this.cancelWebSpeechOnly(false);
    });
  }

  private cancelWebSpeechOnly(resetOffset = false): void {
    this.speechSessionId += 1;

    if (this.loopTimeoutId !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.loopTimeoutId);
      this.loopTimeoutId = null;
    }
    if (this.speechSafetyTimeoutId !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.speechSafetyTimeoutId);
      this.speechSafetyTimeoutId = null;
    }

    if (this.activeUtterance) {
      this.activeUtterance.onstart = null;
      this.activeUtterance.onboundary = null;
      this.activeUtterance.onend = null;
      this.activeUtterance.onerror = null;
      this.activeUtterance.onpause = null;
      this.activeUtterance.onresume = null;
      this.activeUtterance = null;
    }

    if (
      typeof window !== 'undefined' &&
      typeof window.speechSynthesis !== 'undefined'
    ) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore browser cancel errors
      }
    }

    this.speechPlaying = false;
    this.speechHasStarted = false;
    this.speechQueuedAtPerfMs = 0;
    this.speechClockStartMs = 0;
    this.speechLastTickPerfMs = 0;
    this.speechLastBoundaryMs = 0;
    this.speechRateMultiplier = 1.0;
    this.speechTargetRateMultiplier = 1.0;
    this.speechOnEndedCb = null;

    if (this.activeMode === 'web_speech') {
      this.activeMode = 'none';
    }

    if (resetOffset) {
      this.speechPausedOffsetSec = 0;
      this.speechStartOffsetSec = 0;
      this.speechSmoothPosSec = 0;
    }
  }

  stopAllAudio(resetOffset = true): void {
    this.cancelWebSpeechOnly(resetOffset);
    this.audioCore.transport.stop(resetOffset);
    this.activeMode = 'none';
  }

  /**
   * Plays an immutable `AudioAsset` live through `AudioCore.transport` + live `EffectsChain`
   * + `AudioWorklet` (non-destructive, supports click-free real-time DSP & A/B Bypass updates).
   */
  async playAsset(
    assetId: string,
    options: {
      dsp: VoiceDspParams;
      bypassDsp: boolean;
      safetyLimiter: boolean;
      editDocument?: WaveformEditDocument | null;
      applySpeedStretch?: boolean;
      offsetSec?: number;
      loop?: boolean;
      selection?: PlaybackSelectionRange | null;
      onEnded?: () => void;
    },
  ): Promise<boolean> {
    this.cancelWebSpeechOnly(false);
    const dspParams = toAudioDspParams(options.dsp, options.safetyLimiter);

    // If no explicit modular effectChain is present, respect legacy applySpeedStretch flag
    // so generated TTS clips aren't double-stretched by `dsp.rate` unless user enables Time Stretching
    if (
      !dspParams.effectChain &&
      !options.applySpeedStretch &&
      Math.abs(dspParams.rate - 1.0) >= 0.015
    ) {
      dspParams.rate = 1.0;
    }

    const ok = await this.audioCore.transport.play({
      assetId,
      editDocument: options.editDocument ?? null,
      offsetSec: options.offsetSec,
      loop: options.loop,
      selection: options.selection,
      dsp: dspParams,
      bypassDsp: options.bypassDsp,
      onEnded: () => {
        if (this.activeMode === 'pcm') this.activeMode = 'none';
        options.onEnded?.();
      },
    });

    if (ok) {
      this.activeMode = 'pcm';
    }
    return ok;
  }

  /**
   * Plays raw Float32Array PCM (e.g., voice library sample preview) through the
   * centralized `AudioCore.transport` using the single shared `AudioContext`.
   */
  async playPcm(
    pcm: Float32Array,
    sampleRate: number,
    options: {
      offsetSec?: number;
      loop?: boolean;
      rangeStartSec?: number;
      rangeEndSec?: number;
      dsp?: VoiceDspParams;
      bypassDsp?: boolean;
      safetyLimiter?: boolean;
      onEnded?: () => void;
    } = {},
  ): Promise<boolean> {
    this.cancelWebSpeechOnly(false);
    const ctx = await this.audioCore.buffers.resumeContext();
    if (!ctx || pcm.length === 0) return false;

    const audioBuf = ctx.createBuffer(1, pcm.length, sampleRate);
    audioBuf.getChannelData(0).set(pcm);

    const selection =
      typeof options.rangeStartSec === 'number' &&
      typeof options.rangeEndSec === 'number' &&
      options.rangeEndSec > options.rangeStartSec + 0.03
        ? { startSec: options.rangeStartSec, endSec: options.rangeEndSec }
        : null;

    const ok = await this.audioCore.transport.playBuffer(audioBuf, {
      offsetSec: options.offsetSec,
      loop: options.loop,
      selection,
      dsp: options.dsp
        ? toAudioDspParams(options.dsp, Boolean(options.safetyLimiter))
        : undefined,
      bypassDsp: options.bypassDsp ?? true,
      playbackRate: 1.0,
      onEnded: () => {
        if (this.activeMode === 'pcm') this.activeMode = 'none';
        options.onEnded?.();
      },
    });
    if (ok) {
      this.activeMode = 'pcm';
    }
    return ok;
  }

  /**
   * Plays a multi-clip timeline sequence through `AudioCore.transport`.
   */
  async playTimelineSequence(
    clips: TimelinePlaybackClip[],
    startOffsetSec = 0,
    options: {
      onClipChange?: (clipId: string) => void;
      onEnded?: () => void;
    } = {},
  ): Promise<boolean> {
    this.cancelWebSpeechOnly(false);
    const ok = await this.audioCore.transport.playTimelineSequence(
      clips,
      startOffsetSec,
      {
        onClipChange: options.onClipChange,
        onEnded: () => {
          if (this.activeMode === 'pcm') this.activeMode = 'none';
          options.onEnded?.();
        },
      },
    );
    if (ok) {
      this.activeMode = 'pcm';
    }
    return ok;
  }

  /**
   * Decodes an exported `.wav` Blob via `AudioCore.buffers` (single shared `AudioContext`)
   * and plays it back dry through `AudioCore.transport` to verify playability.
   */
  async decodeAndPlayWavBlob(
    wavBlob: Blob,
    onEnded?: () => void,
  ): Promise<{
    durationSec: number;
    sampleRate: number;
    numberOfChannels: number;
  }> {
    this.stopAllAudio(true);
    const arrayBuf = await wavBlob.arrayBuffer();
    const decoded = await this.audioCore.buffers.decodeArrayBuffer(arrayBuf, {
      register: false,
    });

    const ok = await this.audioCore.transport.playBuffer(decoded.audioBuffer, {
      offsetSec: 0,
      loop: false,
      bypassDsp: true,
      playbackRate: 1.0,
      onEnded: () => {
        if (this.activeMode === 'pcm') this.activeMode = 'none';
        onEnded?.();
      },
    });
    if (ok) {
      this.activeMode = 'pcm';
    }

    return {
      durationSec: decoded.durationSec,
      sampleRate: decoded.sampleRate,
      numberOfChannels: decoded.numberOfChannels,
    };
  }

  playWebSpeech(
    text: string,
    dsp: VoiceDspParams,
    options: {
      voiceURI?: string;
      lang?: string;
      estimatedDurationSec: number;
      offsetSec?: number;
      loop?: boolean;
      onEnded?: () => void;
      onLoopRestart?: () => void;
      onDurationMeasured?: (measuredSec: number) => void;
      onError?: (errorCode: string) => void;
    },
  ): boolean {
    this.stopAllAudio(false);
    const sessionId = this.speechSessionId;

    if (
      typeof window === 'undefined' ||
      typeof window.speechSynthesis === 'undefined'
    ) {
      return false;
    }

    const clean = text.trim();
    if (!clean) return false;

    const clampedRate = Math.max(0.5, Math.min(2.0, dsp.rate));
    const cacheKey = makeSpeechDurationCacheKey(
      clean,
      options.voiceURI,
      clampedRate,
    );
    const cachedDur = measuredSpeechDurationCache.get(cacheKey);
    const totalDur = Math.max(
      0.4,
      typeof cachedDur === 'number' && Number.isFinite(cachedDur)
        ? cachedDur
        : options.estimatedDurationSec ||
            estimateWebSpeechDurationSec(clean, clampedRate),
    );
    const requestedOffset = Math.max(
      0,
      Math.min(totalDur - 0.05, options.offsetSec ?? 0),
    );
    const { spokenText, actualFraction } = sliceTextFromFraction(
      clean,
      requestedOffset / totalDur,
    );
    const startFrom = actualFraction * totalDur;

    try {
      const utter = new SpeechSynthesisUtterance(spokenText);
      const voices = window.speechSynthesis.getVoices();
      const chosen =
        (options.voiceURI &&
          voices.find((v) => v.voiceURI === options.voiceURI)) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('es'));

      if (chosen) {
        utter.voice = chosen;
        utter.lang = chosen.lang || options.lang || 'es-ES';
      } else {
        utter.lang = options.lang || 'es-ES';
      }

      const transportState = this.audioCore.transport.getState();
      utter.volume = transportState.muted ? 0 : transportState.volume;
      utter.rate = clampedRate;
      utter.pitch = Math.max(
        0.2,
        Math.min(2.0, 1 + dsp.pitchSemitones / 12),
      );

      this.speechDurationSec = totalDur;
      this.speechStartOffsetSec = startFrom;
      this.speechSmoothPosSec = startFrom;
      this.speechLoop = Boolean(options.loop);
      this.activeMode = 'web_speech';
      this.speechPlaying = true;
      this.speechHasStarted = false;
      this.speechQueuedAtPerfMs = performance.now();
      this.speechClockStartMs = 0;
      this.speechLastTickPerfMs = 0;
      this.speechLastBoundaryMs = 0;
      this.speechRateMultiplier = 1.0;
      this.speechTargetRateMultiplier = 1.0;
      this.speechOnEndedCb = options.onEnded ?? null;

      const finishNaturally = (fromOnEnd: boolean) => {
        if (this.speechSessionId !== sessionId) return;
        if (this.speechSafetyTimeoutId !== null) {
          window.clearTimeout(this.speechSafetyTimeoutId);
          this.speechSafetyTimeoutId = null;
        }
        this.activeUtterance = null;

        if (
          fromOnEnd &&
          this.speechHasStarted &&
          this.speechClockStartMs > 0
        ) {
          const elapsedSec = (performance.now() - this.speechClockStartMs) / 1000;
          if (elapsedSec >= 0.25 && actualFraction < 0.85) {
            const measuredFull =
              actualFraction <= 0.02
                ? elapsedSec
                : elapsedSec / Math.max(0.15, 1 - actualFraction);
            if (
              Number.isFinite(measuredFull) &&
              measuredFull >= 0.35 &&
              measuredFull <= 180
            ) {
              measuredSpeechDurationCache.set(cacheKey, measuredFull);
              options.onDurationMeasured?.(measuredFull);
            }
          }
        }

        if (this.speechLoop) {
          this.speechPlaying = false;
          this.activeMode = 'none';
          this.speechHasStarted = false;
          this.speechSmoothPosSec = 0;
          this.speechPausedOffsetSec = 0;
          options.onLoopRestart?.();
          this.loopTimeoutId = window.setTimeout(() => {
            if (this.speechSessionId !== sessionId) return;
            const refreshedDur = getWebSpeechDurationSec(
              clean,
              clampedRate,
              options.voiceURI,
            );
            this.playWebSpeech(text, dsp, {
              ...options,
              estimatedDurationSec: refreshedDur,
              offsetSec: 0,
            });
          }, 80);
        } else {
          this.speechPlaying = false;
          this.activeMode = 'none';
          this.speechHasStarted = false;
          this.speechSmoothPosSec = 0;
          this.speechPausedOffsetSec = 0;
          const cb = this.speechOnEndedCb;
          this.speechOnEndedCb = null;
          cb?.();
        }
      };

      utter.onstart = () => {
        if (this.speechSessionId !== sessionId) return;
        const now = performance.now();
        if (!this.speechHasStarted) {
          this.speechHasStarted = true;
          this.speechClockStartMs = now;
          this.speechLastTickPerfMs = now;
        }
        this.speechLastBoundaryMs = now;
      };

      utter.onboundary = (ev) => {
        if (this.speechSessionId !== sessionId) return;
        const now = performance.now();
        if (!this.speechHasStarted) {
          this.speechHasStarted = true;
          this.speechClockStartMs = now;
          this.speechLastTickPerfMs = now;
        }
        this.speechLastBoundaryMs = now;

        if (typeof ev.charIndex === 'number' && spokenText.length > 0) {
          const charFrac = Math.max(
            0,
            Math.min(1, ev.charIndex / spokenText.length),
          );
          const remainingSpan = Math.max(
            0.1,
            this.speechDurationSec - this.speechStartOffsetSec,
          );
          const expectedPosSec =
            this.speechStartOffsetSec + charFrac * remainingSpan;
          const errSec = expectedPosSec - this.speechSmoothPosSec;
          this.speechTargetRateMultiplier = Math.max(
            0.8,
            Math.min(1.25, 1.0 + errSec * 0.45),
          );
        }
      };

      utter.onend = () => {
        finishNaturally(true);
      };

      utter.onerror = (ev) => {
        if (this.speechSessionId !== sessionId) return;
        if (this.speechSafetyTimeoutId !== null) {
          window.clearTimeout(this.speechSafetyTimeoutId);
          this.speechSafetyTimeoutId = null;
        }
        this.activeUtterance = null;
        this.speechPlaying = false;
        this.activeMode = 'none';
        this.speechHasStarted = false;
        this.speechPausedOffsetSec = this.speechSmoothPosSec;
        const cb = this.speechOnEndedCb;
        this.speechOnEndedCb = null;
        const errCode = ev.error || 'unknown';
        if (errCode !== 'canceled' && errCode !== 'interrupted') {
          options.onError?.(errCode);
        }
        cb?.();
      };

      const remainingSec = Math.max(1, totalDur - startFrom);
      const watchdogMs = Math.max(12000, remainingSec * 3200 + 6000);
      this.speechSafetyTimeoutId = window.setTimeout(() => {
        if (this.speechSessionId !== sessionId) return;
        if (
          !window.speechSynthesis.speaking &&
          !window.speechSynthesis.pending
        ) {
          finishNaturally(false);
        }
      }, watchdogMs);

      this.activeUtterance = utter;
      window.speechSynthesis.speak(utter);
      return true;
    } catch {
      this.cancelWebSpeechOnly(false);
      return false;
    }
  }

  pause(): number {
    if (this.activeMode === 'pcm' || this.audioCore.transport.isPlaying()) {
      const pos = this.audioCore.transport.pause();
      this.activeMode = 'none';
      return pos;
    }
    const pos = this.getCurrentTime();
    this.cancelWebSpeechOnly(false);
    this.speechPausedOffsetSec = pos;
    return pos;
  }

  stop(resetOffset = true): void {
    this.stopAllAudio(resetOffset);
  }

  isPlaying(): boolean {
    return this.audioCore.transport.isPlaying() || this.speechPlaying;
  }

  isPlayingTimeline(): boolean {
    return this.audioCore.transport.isPlayingTimeline();
  }

  getActiveMode(): ActivePlaybackMode {
    if (this.audioCore.transport.isPlaying()) return 'pcm';
    if (this.speechPlaying) return 'web_speech';
    return 'none';
  }

  getSpeechActivityLevel(): number {
    if (!this.speechPlaying || this.activeMode !== 'web_speech') return 0;
    if (!this.speechHasStarted) return 0.04;
    const now = performance.now();
    const tSec = Math.max(0, (now - this.speechClockStartMs) / 1000);
    const sinceBoundarySec =
      this.speechLastBoundaryMs > 0
        ? Math.max(0, (now - this.speechLastBoundaryMs) / 1000)
        : 1;
    const boundaryBoost =
      sinceBoundarySec < 0.22 ? 0.22 * (1 - sinceBoundarySec / 0.22) : 0;
    const cadence =
      Math.abs(Math.sin(tSec * 9.5)) * 0.22 +
      Math.abs(Math.sin(tSec * 4.3 + 0.7)) * 0.12;
    return Math.min(0.82, 0.34 + cadence + boundaryBoost);
  }

  getCurrentTime(): number {
    if (this.audioCore.transport.isPlaying()) {
      return this.audioCore.transport.getCurrentTimeSec();
    }

    if (this.speechPlaying && this.activeMode === 'web_speech') {
      const now = performance.now();

      if (!this.speechHasStarted) {
        const waitMs = now - this.speechQueuedAtPerfMs;
        const isSpeaking =
          typeof window !== 'undefined' &&
          typeof window.speechSynthesis !== 'undefined' &&
          Boolean(window.speechSynthesis.speaking);
        if (waitMs >= 150 && (isSpeaking || waitMs >= 260)) {
          this.speechHasStarted = true;
          this.speechClockStartMs = now;
          this.speechLastTickPerfMs = now;
        } else {
          return this.speechSmoothPosSec;
        }
      }

      const dtSec = Math.max(
        0,
        Math.min(0.1, (now - this.speechLastTickPerfMs) / 1000),
      );
      this.speechLastTickPerfMs = now;

      const rateLerp = 1 - Math.exp(-3.5 * dtSec);
      this.speechRateMultiplier +=
        (this.speechTargetRateMultiplier - this.speechRateMultiplier) * rateLerp;

      const relaxLerp = 1 - Math.exp(-0.85 * dtSec);
      this.speechTargetRateMultiplier +=
        (1.0 - this.speechTargetRateMultiplier) * relaxLerp;

      const progressRatio =
        this.speechSmoothPosSec / Math.max(0.1, this.speechDurationSec);
      let tailScale = 1.0;
      if (progressRatio > 0.93) {
        tailScale = Math.max(
          0.18,
          1.0 - ((progressRatio - 0.93) / 0.065) * 0.82,
        );
      }

      const maxPos = this.speechDurationSec * 0.994;
      this.speechSmoothPosSec = Math.min(
        maxPos,
        this.speechSmoothPosSec +
          dtSec * this.speechRateMultiplier * tailScale,
      );
      return this.speechSmoothPosSec;
    }

    return Math.max(
      this.audioCore.transport.getCurrentTimeSec(),
      this.speechPausedOffsetSec,
    );
  }

  setPausedOffset(sec: number): void {
    const safe = Math.max(0, sec);
    this.speechPausedOffsetSec = safe;
    if (!this.speechPlaying) {
      this.speechSmoothPosSec = safe;
    }
    if (!this.audioCore.transport.isPlaying()) {
      this.audioCore.transport.seek(safe);
    }
  }
}
