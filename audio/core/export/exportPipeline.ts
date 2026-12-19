/**
 * Professional Sound Asset Offline Export Pipeline for VoiceForge Studio.
 *
 * Orchestrates all 7 export scopes on top of decoupled `AudioCore`:
 * 1. `original_audio`     — Untouched immutable `AudioAsset` PCM (bypassing DSP/Master)
 * 2. `processed_audio`    — Offline rendered active clip with DSP + Waveform Edits + Master
 * 3. `individual_clips`   — All or selected Script blocks with real PCM audio
 * 4. `independent_tracks` — Isolated offline stems per selected Multitrack track
 * 5. `full_mix`           — Full Multitrack (or Script sequential) mixdown + Master BS.1770
 * 6. `dialogue_package`   — Real per-block audio + TXT + SRT + WebVTT + JSON + optional Ren'Py
 * 7. `zip_package`        — Verified PKZIP archive bundling any multi-file package
 *
 * Every single generated file undergoes programmatic binary header, extension/MIME,
 * codec signature, and shared-`AudioContext` decode verification BEFORE returning!
 */

import type { AudioAsset } from '../AudioAsset';
import type { AudioCore } from '../AudioCore';
import {
  Bs1770LoudnessReport,
  measureLoudnessBs1770,
} from '../dsp/loudnessBs1770';
import { applyLoudnessNormalizationAndLimiting } from '../dsp/loudnessNormalizer';
import { isTrackAudible } from '../multitrack/multitrackModel';
import type { MultitrackProject } from '../multitrack/multitrackTypes';
import { PlaybackSelectionRange, clampNum, dbToLinear } from '../types';
import {
  buildScriptTxtContent,
  buildSubtitlesSrtContent,
  buildSubtitlesVttContent,
  buildTimingManifestJsonContent,
} from './companionExporters';
import {
  encodeChannelsToFormat,
  getExtensionForFormat,
  resolveEffectiveSampleRateForFormat,
} from './encoders/encoderRegistry';
import type { EncodedAudioPayload } from './encoders/wavEncoder';
import {
  CompanionExportOptions,
  DialogueTimingEntry,
  ExportEncodingParams,
  ExportFileKind,
  ExportJobProgress,
  ExportJobResult,
  ExportLoudnessSettings,
  ExportProcessingMode,
  ExportScopeTarget,
  ExportTimeRegionConfig,
  ExportableScriptBlockInput,
  GeneratedExportFile,
  RenpyExportOptions,
  SkippedBlockNotice,
  sanitizeAsciiSlug,
} from './exportTypes';
import { verifyGeneratedFile } from './fileVerifier';
import {
  buildRenpyAudioArchivePath,
  buildRenpyScriptArchivePath,
  buildRenpyScriptContent,
  buildRenpyVoiceMapJson,
  sanitizeRenpyIdentifier,
} from './renpyExporter';
import { ZipEntryInput, buildZipArchive } from './zipBuilder';

export interface RunExportJobParams {
  audioCore: AudioCore;
  projectName: string;
  scope: ExportScopeTarget;
  processingMode: ExportProcessingMode;
  encoding: ExportEncodingParams;
  outputBaseName: string;
  namingPattern: string;
  timeRegion: ExportTimeRegionConfig;
  loudness: ExportLoudnessSettings;
  companions: CompanionExportOptions;
  renpy: RenpyExportOptions;
  activeBlock: ExportableScriptBlockInput | null;
  allScriptBlocks: ExportableScriptBlockInput[];
  selectedBlockIds: Set<string>;
  multitrackProject: MultitrackProject;
  selectedTrackIds: Set<string>;
  applyVadDuckingOnStems: boolean;
  /** Sub-source for `zip_package`: determines what gets bundled inside the ZIP. */
  zipBundleSource?:
    | 'dialogue_package'
    | 'individual_clips'
    | 'independent_tracks'
    | 'full_mix';
  onProgress?: (progress: ExportJobProgress) => void;
  signal?: AbortSignal;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Exportación cancelada por el usuario.', 'AbortError');
  }
}

function resolveTimeRegionRange(
  cfg: ExportTimeRegionConfig,
  maxDurationSec: number,
): PlaybackSelectionRange | null {
  if (cfg.mode === 'all') return null;
  if (cfg.mode === 'selection' && cfg.selection) {
    const s = clampNum(cfg.selection.startSec, 0, maxDurationSec);
    const e = clampNum(cfg.selection.endSec, s, maxDurationSec);
    return e - s >= 0.02 ? { startSec: s, endSec: e } : null;
  }
  if (cfg.mode === 'custom') {
    const s = clampNum(cfg.customStartSec, 0, maxDurationSec);
    const e = clampNum(cfg.customEndSec, s, maxDurationSec);
    return e - s >= 0.02 ? { startSec: s, endSec: e } : null;
  }
  return null;
}

function sliceChannelsToRegion(
  channels: Float32Array[],
  sampleRate: number,
  range: PlaybackSelectionRange | null,
): Float32Array[] {
  if (!range || channels.length === 0) return channels;
  const total = channels[0].length;
  const sIdx = clampNum(Math.floor(range.startSec * sampleRate), 0, total);
  const eIdx = clampNum(Math.ceil(range.endSec * sampleRate), sIdx, total);
  if (eIdx - sIdx < 4) return channels;
  return channels.map((ch) => ch.slice(sIdx, eIdx));
}

function applyMasterPostChainToChannels(
  inputChannels: Float32Array[],
  sampleRate: number,
  loudness: ExportLoudnessSettings,
): { channels: Float32Array[]; loudnessReport: Bs1770LoudnessReport } {
  const working = inputChannels.map((c) => new Float32Array(c));

  // Optional sub-sonic high-pass filter
  if (loudness.subSonicHighPassHz >= 20) {
    const fc = clampNum(loudness.subSonicHighPassHz, 20, 120);
    const rc = 1 / (2 * Math.PI * fc);
    const dt = 1 / Math.max(8000, sampleRate);
    const alpha = rc / (rc + dt);
    for (const ch of working) {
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

  // Optional output trim gain
  if (Math.abs(loudness.outputGainDb) >= 0.05) {
    const g = dbToLinear(loudness.outputGainDb);
    for (const ch of working) {
      for (let i = 0; i < ch.length; i++) ch[i] *= g;
    }
  }

  // Verifiable ITU-R BS.1770-4 Loudness Normalization + Lookahead Brickwall Peak Limiter
  const pass = applyLoudnessNormalizationAndLimiting(
    working,
    sampleRate,
    loudness.loudnessConfig,
  );
  return {
    channels: pass.channels,
    loudnessReport: pass.after,
  };
}

function formatBlockFilename(
  pattern: string,
  params: {
    index: number;
    speaker: string;
    title: string;
    prefix: string;
    ext: string;
    renpyEnabled: boolean;
  },
): string {
  const idx = String(params.index + 1).padStart(2, '0');
  const spk = sanitizeAsciiSlug(params.speaker || 'voz', 'voz');
  const blk = sanitizeAsciiSlug(params.title || `bloque_${idx}`, `bloque_${idx}`);
  const pref = sanitizeAsciiSlug(params.prefix || 'dlg', 'dlg');

  if (params.renpyEnabled) {
    return `${pref}_${idx}_${spk}.${params.ext}`;
  }

  const raw = (pattern || '{indice}_{personaje}_{bloque}')
    .replace(/\{indice\}/gi, idx)
    .replace(/\{personaje\}/gi, spk)
    .replace(/\{bloque\}/gi, blk)
    .replace(/\{prefijo\}/gi, pref);
  const slug = sanitizeAsciiSlug(raw, `${idx}_${blk}`);
  return `${slug}.${params.ext}`;
}

async function renderBlockChannels(
  audioCore: AudioCore,
  block: ExportableScriptBlockInput,
  asset: AudioAsset,
  processingMode: ExportProcessingMode,
  targetSampleRate: number,
  loudness: ExportLoudnessSettings,
  region: PlaybackSelectionRange | null,
  signal?: AbortSignal,
): Promise<{
  channels: Float32Array[];
  sampleRate: number;
  loudnessReport: Bs1770LoudnessReport;
}> {
  if (processingMode === 'original') {
    // Untouched immutable AudioAsset PCM (bypassing DSP & Master!)
    const rawChannels = asset.getAllOriginalChannelsCopy();
    const sliced = sliceChannelsToRegion(rawChannels, asset.sampleRate, region);
    const report = measureLoudnessBs1770(sliced, asset.sampleRate);
    return {
      channels: sliced,
      sampleRate: asset.sampleRate,
      loudnessReport: report,
    };
  }

  const rendered = await audioCore.renderer.renderAsset(asset, {
    dsp: block.dsp,
    bypassDsp: block.bypassDsp,
    targetSampleRate,
    editDocument: block.editDocument,
    selection: region,
    applySpeedTimeStretch: block.audioOrigin === 'imported',
    microFadeMs: 3,
    signal,
  });

  let channels: Float32Array[];
  if (rendered.audioBuffer && rendered.audioBuffer.numberOfChannels > 1) {
    channels = [];
    for (let ch = 0; ch < rendered.audioBuffer.numberOfChannels; ch++) {
      channels.push(new Float32Array(rendered.audioBuffer.getChannelData(ch)));
    }
  } else {
    channels = [rendered.monoPcm];
  }

  const mastered = applyMasterPostChainToChannels(
    channels,
    rendered.sampleRate,
    loudness,
  );
  return {
    channels: mastered.channels,
    sampleRate: rendered.sampleRate,
    loudnessReport: mastered.loudnessReport,
  };
}

async function buildVerifiedAudioFile(params: {
  id: string;
  archivePath: string;
  filename: string;
  sourceLabel: string;
  audioOrigin?: 'imported' | 'generated' | 'mixed';
  encoded: EncodedAudioPayload;
  audioCore: AudioCore;
}): Promise<GeneratedExportFile> {
  const verification = await verifyGeneratedFile(
    {
      filename: params.filename,
      mimeType: params.encoded.mimeType,
      bytes: params.encoded.bytes,
      blob: params.encoded.blob,
      kind: 'audio',
    },
    params.audioCore.buffers,
  );

  return {
    id: params.id,
    archivePath: params.archivePath,
    filename: params.filename,
    extension: params.encoded.extension,
    mimeType: params.encoded.mimeType,
    kind: 'audio',
    blob: params.encoded.blob,
    bytes: params.encoded.bytes.byteLength,
    sourceLabel: params.sourceLabel,
    audioOrigin: params.audioOrigin,
    durationSec: verification.decodedDurationSec ?? params.encoded.durationSec,
    sampleRate: params.encoded.sampleRate,
    channels: params.encoded.channels,
    verification,
  };
}

async function buildVerifiedTextFile(params: {
  id: string;
  archivePath: string;
  filename: string;
  mimeType: string;
  kind: Exclude<ExportFileKind, 'audio' | 'zip_archive'>;
  content: string;
  sourceLabel: string;
  audioCore: AudioCore;
}): Promise<{ file: GeneratedExportFile; bytes: Uint8Array }> {
  const bytes = new TextEncoder().encode(params.content);
  const blob = new Blob([bytes], { type: params.mimeType });
  const verification = await verifyGeneratedFile(
    {
      filename: params.filename,
      mimeType: params.mimeType,
      bytes,
      blob,
      kind: params.kind,
    },
    params.audioCore.buffers,
  );

  const dotIdx = params.filename.lastIndexOf('.');
  const extension = dotIdx >= 0 ? params.filename.slice(dotIdx + 1).toLowerCase() : 'txt';

  return {
    bytes,
    file: {
      id: params.id,
      archivePath: params.archivePath,
      filename: params.filename,
      extension,
      mimeType: params.mimeType,
      kind: params.kind,
      blob,
      bytes: bytes.byteLength,
      sourceLabel: params.sourceLabel,
      verification,
    },
  };
}

/**
 * Runs the complete professional offline Sound Asset Export job with live
 * progress reporting, cancellation support, companion generation, optional
 * Ren'Py packaging, PKZIP archiving, and programmatic binary/decode verification.
 */
export async function runSoundAssetExportJob(
  params: RunExportJobParams,
): Promise<ExportJobResult> {
  const startedAt = performance.now();
  const {
    audioCore,
    projectName,
    scope,
    encoding,
    loudness,
    companions,
    renpy,
    signal,
    onProgress,
  } = params;

  const effectiveMode: ExportProcessingMode =
    scope === 'original_audio'
      ? 'original'
      : scope === 'processed_audio'
        ? 'processed'
        : params.processingMode;

  const effectiveSr = resolveEffectiveSampleRateForFormat(
    encoding.format,
    encoding.sampleRate,
  );
  const ext = getExtensionForFormat(encoding.format);
  const baseSlug = sanitizeAsciiSlug(
    params.outputBaseName || projectName,
    'voiceforge_export',
  );

  const generatedFiles: GeneratedExportFile[] = [];
  const zipEntries: ZipEntryInput[] = [];
  const timingEntries: DialogueTimingEntry[] = [];
  const skippedBlocks: SkippedBlockNotice[] = [];
  let masterLoudnessReport: Bs1770LoudnessReport | null = null;

  const emitProgress = (stage: string, current: number, total: number) => {
    const pct = total > 0 ? Math.min(100, Math.round((current / total) * 100)) : 0;
    onProgress?.({ stage, current, total, percent: pct });
  };

  const addFileAndZipEntry = (file: GeneratedExportFile, rawBytes: Uint8Array) => {
    generatedFiles.push(file);
    zipEntries.push({
      path: file.archivePath,
      data: rawBytes,
    });
  };

  // Resolve effective job behavior (zip_package delegates to its selected bundle source and forces ZIP)
  const effectivePipelineScope: Exclude<ExportScopeTarget, 'zip_package'> =
    scope === 'zip_package'
      ? params.zipBundleSource ?? 'dialogue_package'
      : scope;

  // =========================================================================
  // 1 & 2: ORIGINAL AUDIO / PROCESSED AUDIO (Active Clip)
  // =========================================================================
  if (
    effectivePipelineScope === 'original_audio' ||
    effectivePipelineScope === 'processed_audio'
  ) {
    const block = params.activeBlock;
    const asset = block?.assetId
      ? audioCore.buffers.getAsset(block.assetId)
      : undefined;
    if (!block || !asset || asset.isDisposed() || asset.length === 0) {
      throw new Error(
        'El bloque activo no contiene un recurso PCM real. Genera voz o importa un archivo de audio primero.',
      );
    }

    emitProgress(
      effectiveMode === 'original'
        ? 'Extrayendo PCM original sin modificar...'
        : 'Renderizando cadena DSP y Masterización offline...',
      1,
      3,
    );
    throwIfAborted(signal);

    const maxDur =
      effectiveMode === 'processed' &&
      block.editDocument &&
      block.editDocument.regions.length > 0
        ? block.editDocument.regions.reduce(
            (sum, r) =>
              sum + Math.max(0, r.sourceEndSample - r.sourceStartSample) / asset.sampleRate,
            0,
          )
        : asset.durationSec;
    const region = resolveTimeRegionRange(params.timeRegion, maxDur);

    const rendered = await renderBlockChannels(
      audioCore,
      block,
      asset,
      effectiveMode,
      effectiveSr,
      loudness,
      region,
      signal,
    );
    masterLoudnessReport = rendered.loudnessReport;

    emitProgress(`Codificando a ${encoding.format.toUpperCase()}...`, 2, 3);
    throwIfAborted(signal);

    const encoded = await encodeChannelsToFormat(
      rendered.channels,
      rendered.sampleRate,
      {
        ...encoding,
        metadata: {
          ...encoding.metadata,
          title: encoding.metadata.title || block.title,
          artist: encoding.metadata.artist || block.speakerName,
          project: encoding.metadata.project || projectName,
        },
      },
    );

    const suffix = effectiveMode === 'original' ? '_original' : '';
    const filename = `${baseSlug}${suffix}.${ext}`;
    const audioFile = await buildVerifiedAudioFile({
      id: `audio_${block.id}`,
      archivePath: `audio/${filename}`,
      filename,
      sourceLabel: `${block.title} (${effectiveMode === 'original' ? 'Original' : 'Procesado'})`,
      audioOrigin: block.audioOrigin ?? 'generated',
      encoded,
      audioCore,
    });
    addFileAndZipEntry(audioFile, encoded.bytes);

    timingEntries.push({
      index: 0,
      blockId: block.id,
      title: block.title,
      speakerName: block.speakerName,
      renpyCharId: sanitizeRenpyIdentifier(block.speakerName || block.title),
      text: block.text,
      audioFilename: filename,
      audioPath: audioFile.archivePath,
      audioOrigin: block.audioOrigin ?? 'generated',
      startSec: 0,
      endSec: audioFile.durationSec ?? encoded.durationSec,
      realDurationSec: audioFile.durationSec ?? encoded.durationSec,
      pauseBeforeMs: block.pauseBeforeMs,
      pauseAfterMs: block.pauseAfterMs,
      sampleRate: encoded.sampleRate,
      channels: encoded.channels,
      peakDb: audioFile.verification.peakDb ?? encoded.peakDb,
      rmsDb: audioFile.verification.rmsDb ?? encoded.rmsDb,
      integratedLufs:
        audioFile.verification.loudness?.integratedLufs ??
        rendered.loudnessReport.integratedLufs,
      truePeakDbtp:
        audioFile.verification.loudness?.truePeakDbtp ??
        rendered.loudnessReport.truePeakDbtp,
      markers: block.editDocument?.markers?.map((m) => ({
        id: m.id,
        timeSec: m.timeSec,
        label: m.label,
      })),
      editRegionCount: block.editDocument?.regions.length ?? 1,
    });
  }

  // =========================================================================
  // 3 & 6: INDIVIDUAL CLIPS & DIALOGUE PACKAGE (with optional Ren'Py Profile)
  // =========================================================================
  else if (
    effectivePipelineScope === 'individual_clips' ||
    effectivePipelineScope === 'dialogue_package'
  ) {
    const candidateBlocks =
      params.selectedBlockIds.size > 0
        ? params.allScriptBlocks.filter((b) => params.selectedBlockIds.has(b.id))
        : params.allScriptBlocks;

    const totalCandidates = Math.max(1, candidateBlocks.length);
    let timelineCursorSec = 0;

    for (let i = 0; i < candidateBlocks.length; i++) {
      throwIfAborted(signal);
      const block = candidateBlocks[i];
      const asset = block.assetId
        ? audioCore.buffers.getAsset(block.assetId)
        : undefined;

      if (!asset || asset.isDisposed() || asset.length === 0) {
        skippedBlocks.push({
          blockId: block.id,
          title: block.title,
          reason: 'Bloque sin búfer PCM real (genera voz o adjunta un audio).',
        });
        continue;
      }

      emitProgress(
        `Renderizando clip ${i + 1}/${totalCandidates}: ${block.title}`,
        i + 1,
        totalCandidates + 2,
      );

      const rendered = await renderBlockChannels(
        audioCore,
        block,
        asset,
        effectiveMode,
        effectiveSr,
        loudness,
        null,
        signal,
      );

      const encoded = await encodeChannelsToFormat(
        rendered.channels,
        rendered.sampleRate,
        {
          ...encoding,
          metadata: {
            ...encoding.metadata,
            title: block.title,
            artist: block.speakerName || encoding.metadata.artist,
            project: encoding.metadata.project || projectName,
          },
        },
      );

      const filename = formatBlockFilename(params.namingPattern, {
        index: timingEntries.length,
        speaker: block.speakerName,
        title: block.title,
        prefix: renpy.filePrefix,
        ext,
        renpyEnabled: renpy.enabled || companions.includeRenpy,
      });

      const archivePath =
        renpy.enabled || companions.includeRenpy
          ? buildRenpyAudioArchivePath(filename, renpy)
          : `audio/${filename}`;

      const audioFile = await buildVerifiedAudioFile({
        id: `clip_${block.id}`,
        archivePath,
        filename,
        sourceLabel: `${block.title} · ${block.speakerName}`,
        audioOrigin: block.audioOrigin ?? 'generated',
        encoded,
        audioCore,
      });
      addFileAndZipEntry(audioFile, encoded.bytes);

      const realDur = audioFile.durationSec ?? encoded.durationSec;
      const pauseBeforeSec = Math.max(0, block.pauseBeforeMs / 1000);
      const pauseAfterSec = Math.max(0, block.pauseAfterMs / 1000);
      timelineCursorSec += pauseBeforeSec;
      const startSec = timelineCursorSec;
      const endSec = startSec + realDur;
      timelineCursorSec = endSec + pauseAfterSec;

      timingEntries.push({
        index: timingEntries.length,
        blockId: block.id,
        title: block.title,
        speakerName: block.speakerName,
        renpyCharId: sanitizeRenpyIdentifier(block.speakerName || block.title),
        text: block.text,
        audioFilename: filename,
        audioPath: archivePath,
        audioOrigin: block.audioOrigin ?? 'generated',
        startSec,
        endSec,
        realDurationSec: realDur,
        pauseBeforeMs: block.pauseBeforeMs,
        pauseAfterMs: block.pauseAfterMs,
        sampleRate: encoded.sampleRate,
        channels: encoded.channels,
        peakDb: audioFile.verification.peakDb ?? encoded.peakDb,
        rmsDb: audioFile.verification.rmsDb ?? encoded.rmsDb,
        integratedLufs:
          audioFile.verification.loudness?.integratedLufs ??
          rendered.loudnessReport.integratedLufs,
        truePeakDbtp:
          audioFile.verification.loudness?.truePeakDbtp ??
          rendered.loudnessReport.truePeakDbtp,
        markers: block.editDocument?.markers?.map((m) => ({
          id: m.id,
          timeSec: m.timeSec,
          label: m.label,
        })),
        editRegionCount: block.editDocument?.regions.length ?? 1,
      });
    }

    if (generatedFiles.length === 0) {
      throw new Error(
        'Ninguno de los bloques seleccionados tiene audio PCM real para exportar.',
      );
    }
  }

  // =========================================================================
  // 4: INDEPENDENT TRACKS (Multitrack Stems)
  // =========================================================================
  else if (effectivePipelineScope === 'independent_tracks') {
    const mt = params.multitrackProject;
    const candidateTracks = mt.tracks.filter((t) => {
      const hasClips = mt.clips.some((c) => c.trackId === t.id);
      if (!hasClips) return false;
      if (params.selectedTrackIds.size > 0) {
        return params.selectedTrackIds.has(t.id);
      }
      return isTrackAudible(t, mt.tracks);
    });

    if (candidateTracks.length === 0) {
      throw new Error(
        'No hay pistas multipista seleccionadas/audibles con clips de audio para exportar como stems.',
      );
    }

    const projectEndSec = mt.clips.reduce(
      (max, c) =>
        Math.max(max, c.startTimeSec + Math.max(0.05, c.sourceEndSec - c.sourceStartSec)),
      0,
    );

    for (let i = 0; i < candidateTracks.length; i++) {
      throwIfAborted(signal);
      const track = candidateTracks[i];
      emitProgress(
        `Renderizando pista independiente ${i + 1}/${candidateTracks.length}: ${track.name}`,
        i + 1,
        candidateTracks.length + 1,
      );

      const stem = await audioCore.multitrack.renderIndependentTrackStem(
        mt,
        track.id,
        effectiveSr,
        {
          applyVadDucking: params.applyVadDuckingOnStems,
          applyProcessing: effectiveMode === 'processed',
          timelineEndSec: projectEndSec,
        },
      );

      const region = resolveTimeRegionRange(params.timeRegion, stem.durationSec);
      let stemChannels = sliceChannelsToRegion(stem.channels, stem.sampleRate, region);

      if (effectiveMode === 'processed' && loudness.loudnessConfig.peakLimiterEnabled) {
        const limPass = applyLoudnessNormalizationAndLimiting(
          stemChannels,
          stem.sampleRate,
          {
            ...loudness.loudnessConfig,
            // Preserve relative track fader balances on stems unless user explicitly requests loudness norm
            normalizationEnabled: false,
          },
        );
        stemChannels = limPass.channels;
      }

      const encoded = await encodeChannelsToFormat(
        stemChannels,
        stem.sampleRate,
        {
          ...encoding,
          metadata: {
            ...encoding.metadata,
            title: `${projectName} — Stem ${track.name}`,
            artist: encoding.metadata.artist || track.name,
            project: encoding.metadata.project || projectName,
          },
        },
      );

      const trackSlug = sanitizeAsciiSlug(track.name, `pista_${i + 1}`);
      const filename = `${baseSlug}_stem_${String(i + 1).padStart(2, '0')}_${trackSlug}.${ext}`;
      const audioFile = await buildVerifiedAudioFile({
        id: `stem_${track.id}`,
        archivePath: `stems/${filename}`,
        filename,
        sourceLabel: `Pista: ${track.name} (${stem.renderedClips} clip/s)`,
        audioOrigin: 'mixed',
        encoded,
        audioCore,
      });
      addFileAndZipEntry(audioFile, encoded.bytes);
    }
  }

  // =========================================================================
  // 5: FULL MIX (Multitrack Mixdown OR Sequential Script Mixdown)
  // =========================================================================
  else if (effectivePipelineScope === 'full_mix') {
    const mt = params.multitrackProject;
    const hasMultitrackClips = mt.clips.length > 0;

    emitProgress('Renderizando mezcla completa offline...', 1, 3);
    throwIfAborted(signal);

    let mixChannels: Float32Array[];
    let mixSampleRate: number = effectiveSr;
    let mixOrigin: 'imported' | 'generated' | 'mixed' = 'mixed';
    let sourceDesc = 'Mezcla Multipista';

    if (hasMultitrackClips) {
      const preMix = await audioCore.multitrack.renderFullMixStereoPcm(
        mt,
        effectiveSr,
      );
      mixChannels = preMix.channels;
      mixSampleRate = preMix.sampleRate;
      sourceDesc = `Mezcla Multipista (${preMix.renderedClips} clip/s)`;
    } else {
      // Fallback gracefully to full sequential Script timeline mixdown
      const readyBlocks = params.allScriptBlocks.filter((b) => {
        const a = b.assetId ? audioCore.buffers.getAsset(b.assetId) : undefined;
        return Boolean(a && !a.isDisposed() && a.length > 0);
      });
      if (readyBlocks.length === 0) {
        throw new Error(
          'No hay clips en Multipista ni bloques de Guion con audio PCM para mezclar.',
        );
      }

      const timelineClips = readyBlocks.map((b) => ({
        id: b.id,
        asset: audioCore.buffers.getAsset(b.assetId!)!,
        editDocument: b.editDocument,
        dsp: b.dsp,
        bypassDsp: effectiveMode === 'original' ? true : b.bypassDsp,
        pauseBeforeMs: b.pauseBeforeMs,
        pauseAfterMs: b.pauseAfterMs,
        applySpeedTimeStretch: b.audioOrigin === 'imported',
      }));

      const seqRendered = await audioCore.renderer.renderTimelineSequence(
        timelineClips,
        {
          targetSampleRate: effectiveSr,
          microFadeMs: 3,
          signal,
        },
      );
      mixChannels = [seqRendered.monoPcm];
      mixSampleRate = seqRendered.sampleRate;
      const hasImp = readyBlocks.some((b) => b.audioOrigin === 'imported');
      const hasGen = readyBlocks.some((b) => b.audioOrigin === 'generated');
      mixOrigin =
        hasImp && hasGen ? 'mixed' : hasImp ? 'imported' : 'generated';
      sourceDesc = `Mezcla de Guion (${readyBlocks.length} bloque/s)`;

      // Populate real sequential timing entries for companion SRT/VTT/TXT/JSON
      let cursor = 0;
      for (const b of params.allScriptBlocks) {
        const a = b.assetId ? audioCore.buffers.getAsset(b.assetId) : undefined;
        if (!a || a.isDisposed() || a.length === 0) {
          skippedBlocks.push({
            blockId: b.id,
            title: b.title,
            reason: 'Bloque sin búfer PCM real.',
          });
          continue;
        }
        const dur =
          b.editDocument && b.editDocument.regions.length > 0
            ? b.editDocument.regions.reduce(
                (s, r) => s + Math.max(0, r.sourceEndSample - r.sourceStartSample) / a.sampleRate,
                0,
              )
            : a.durationSec;
        cursor += Math.max(0, b.pauseBeforeMs / 1000);
        const startSec = cursor;
        const endSec = startSec + dur;
        cursor = endSec + Math.max(0, b.pauseAfterMs / 1000);
        timingEntries.push({
          index: timingEntries.length,
          blockId: b.id,
          title: b.title,
          speakerName: b.speakerName,
          renpyCharId: sanitizeRenpyIdentifier(b.speakerName || b.title),
          text: b.text,
          audioFilename: `${baseSlug}_mix.${ext}`,
          audioPath: `audio/${baseSlug}_mix.${ext}`,
          audioOrigin: b.audioOrigin ?? 'generated',
          startSec,
          endSec,
          realDurationSec: dur,
          pauseBeforeMs: b.pauseBeforeMs,
          pauseAfterMs: b.pauseAfterMs,
          sampleRate: effectiveSr,
          channels: encoding.channels === 'stereo' ? 2 : 1,
          peakDb: seqRendered.analysis.peakDb,
          rmsDb: seqRendered.analysis.rmsDb,
          integratedLufs: null,
          truePeakDbtp: seqRendered.analysis.peakDb,
        });
      }
    }

    const mixDur = (mixChannels[0]?.length ?? 0) / Math.max(1, mixSampleRate);
    const region = resolveTimeRegionRange(params.timeRegion, mixDur);
    mixChannels = sliceChannelsToRegion(mixChannels, mixSampleRate, region);

    if (effectiveMode === 'processed') {
      const mastered = applyMasterPostChainToChannels(
        mixChannels,
        mixSampleRate,
        loudness,
      );
      mixChannels = mastered.channels;
      masterLoudnessReport = mastered.loudnessReport;
    } else {
      masterLoudnessReport = measureLoudnessBs1770(mixChannels, mixSampleRate);
    }

    emitProgress(`Codificando mezcla a ${encoding.format.toUpperCase()}...`, 2, 3);
    throwIfAborted(signal);

    const encoded = await encodeChannelsToFormat(
      mixChannels,
      mixSampleRate,
      {
        ...encoding,
        metadata: {
          ...encoding.metadata,
          title: encoding.metadata.title || `${projectName} (Mezcla Completa)`,
          project: encoding.metadata.project || projectName,
        },
      },
    );

    const filename = `${baseSlug}_mix.${ext}`;
    const audioFile = await buildVerifiedAudioFile({
      id: 'full_mix',
      archivePath: `audio/${filename}`,
      filename,
      sourceLabel: sourceDesc,
      audioOrigin: mixOrigin,
      encoded,
      audioCore,
    });
    addFileAndZipEntry(audioFile, encoded.bytes);
  }

  // =========================================================================
  // COMPANION EXPORTS (TXT, SRT, WebVTT, Timing Manifest JSON, Ren'Py .rpy)
  // =========================================================================
  throwIfAborted(signal);
  const wantCompanions =
    effectivePipelineScope === 'dialogue_package' ||
    companions.includeTxt ||
    companions.includeSrt ||
    companions.includeVtt ||
    companions.includeJsonManifest ||
    companions.includeRenpy ||
    renpy.enabled;

  if (wantCompanions) {
    emitProgress('Generando guiones, subtítulos y manifiesto JSON...', 92, 100);
    const audioVerifications = generatedFiles
      .filter((f) => f.kind === 'audio')
      .map((f) => f.verification);

    if (companions.includeTxt && timingEntries.length > 0) {
      const txtContent = buildScriptTxtContent(
        projectName,
        timingEntries,
        skippedBlocks,
      );
      const { file, bytes } = await buildVerifiedTextFile({
        id: 'companion_txt',
        archivePath: `scripts/${baseSlug}_guion.txt`,
        filename: `${baseSlug}_guion.txt`,
        mimeType: 'text/plain;charset=utf-8',
        kind: 'script_txt',
        content: txtContent,
        sourceLabel: 'Guion estructurado (.txt)',
        audioCore,
      });
      addFileAndZipEntry(file, bytes);
    }

    if (companions.includeSrt && timingEntries.length > 0) {
      const srtContent = buildSubtitlesSrtContent(timingEntries);
      const { file, bytes } = await buildVerifiedTextFile({
        id: 'companion_srt',
        archivePath: `subtitles/${baseSlug}.srt`,
        filename: `${baseSlug}.srt`,
        mimeType: 'application/x-subrip;charset=utf-8',
        kind: 'subtitle_srt',
        content: srtContent,
        sourceLabel: `Subtítulos SubRip (${timingEntries.length} cues)`,
        audioCore,
      });
      addFileAndZipEntry(file, bytes);
    }

    if (companions.includeVtt && timingEntries.length > 0) {
      const vttContent = buildSubtitlesVttContent(projectName, timingEntries);
      const { file, bytes } = await buildVerifiedTextFile({
        id: 'companion_vtt',
        archivePath: `subtitles/${baseSlug}.vtt`,
        filename: `${baseSlug}.vtt`,
        mimeType: 'text/vtt;charset=utf-8',
        kind: 'subtitle_vtt',
        content: vttContent,
        sourceLabel: `Subtítulos WebVTT (${timingEntries.length} cues)`,
        audioCore,
      });
      addFileAndZipEntry(file, bytes);
    }

    if (companions.includeJsonManifest) {
      const manifestContent = buildTimingManifestJsonContent({
        projectName,
        scope,
        processingMode: effectiveMode,
        format: encoding.format,
        sampleRate: effectiveSr,
        bitDepth:
          encoding.format === 'wav' || encoding.format === 'flac'
            ? encoding.bitDepth
            : undefined,
        bitrateKbps:
          encoding.format === 'ogg_opus' ||
          encoding.format === 'aac_m4a' ||
          encoding.format === 'mp3'
            ? encoding.bitrateKbps
            : undefined,
        channels: encoding.channels,
        metadata: encoding.metadata,
        masterLoudness:
          masterLoudnessReport ??
          generatedFiles.find((f) => f.kind === 'audio')?.verification.loudness ??
          null,
        entries: timingEntries,
        skippedBlocks,
        audioVerifications,
      });
      const { file, bytes } = await buildVerifiedTextFile({
        id: 'companion_manifest_json',
        archivePath: `${baseSlug}_manifest.json`,
        filename: `${baseSlug}_manifest.json`,
        mimeType: 'application/json;charset=utf-8',
        kind: 'manifest_json',
        content: manifestContent,
        sourceLabel: 'Manifiesto temporal y técnico v1.0.0',
        audioCore,
      });
      addFileAndZipEntry(file, bytes);
    }

    if ((renpy.enabled || companions.includeRenpy) && timingEntries.length > 0) {
      const rpyContent = buildRenpyScriptContent(
        timingEntries.map((e) => ({
          index: e.index,
          blockId: e.blockId,
          title: e.title,
          speakerName: e.speakerName,
          text: e.text,
          audioFilename: e.audioFilename,
          realDurationSec: e.realDurationSec,
          startSec: e.startSec,
          endSec: e.endSec,
          pauseAfterMs: e.pauseAfterMs,
        })),
        renpy,
        projectName,
      );
      const rpyPaths = buildRenpyScriptArchivePath(renpy);
      const { file: rpyFile, bytes: rpyBytes } = await buildVerifiedTextFile({
        id: 'companion_renpy_rpy',
        archivePath: rpyPaths.archivePath,
        filename: rpyPaths.filename,
        mimeType: 'text/plain;charset=utf-8',
        kind: 'renpy_script',
        content: rpyContent,
        sourceLabel: `Script Ren'Py (${renpy.sceneLabel})`,
        audioCore,
      });
      addFileAndZipEntry(rpyFile, rpyBytes);

      if (renpy.generateVoiceMap) {
        const mapContent = buildRenpyVoiceMapJson(
          timingEntries,
          renpy,
          projectName,
        );
        const mapArchivePath = renpy.useGameFolderHierarchy
          ? 'game/renpy_voice_map.json'
          : 'renpy/renpy_voice_map.json';
        const { file: mapFile, bytes: mapBytes } = await buildVerifiedTextFile({
          id: 'companion_renpy_map',
          archivePath: mapArchivePath,
          filename: 'renpy_voice_map.json',
          mimeType: 'application/json;charset=utf-8',
          kind: 'renpy_voice_map',
          content: mapContent,
          sourceLabel: "Mapa de voces Ren'Py (.json)",
          audioCore,
        });
        addFileAndZipEntry(mapFile, mapBytes);
      }
    }
  }

  // =========================================================================
  // PKZIP ARCHIVE PACKAGING (for `zip_package` or multi-file ZIP toggle)
  // =========================================================================
  let zipFile: GeneratedExportFile | null = null;
  const shouldBuildZip =
    scope === 'zip_package' ||
    (companions.packageAsZip && zipEntries.length > 1);

  if (shouldBuildZip && zipEntries.length > 0) {
    emitProgress('Empaquetando y verificando archivo ZIP...', 98, 100);
    const archive = buildZipArchive(zipEntries);
    const zipSuffix =
      renpy.enabled || companions.includeRenpy
        ? '_renpy_pack'
        : effectivePipelineScope === 'independent_tracks'
          ? '_stems'
          : effectivePipelineScope === 'dialogue_package'
            ? '_dialogos'
            : '_paquete';
    const zipFilename = `${baseSlug}${zipSuffix}.zip`;
    const zipVerification = await verifyGeneratedFile(
      {
        filename: zipFilename,
        mimeType: 'application/zip',
        bytes: archive.bytes,
        blob: archive.blob,
        kind: 'zip_archive',
      },
      audioCore.buffers,
    );

    zipFile = {
      id: 'export_zip_archive',
      archivePath: zipFilename,
      filename: zipFilename,
      extension: 'zip',
      mimeType: 'application/zip',
      kind: 'zip_archive',
      blob: archive.blob,
      bytes: archive.bytes.byteLength,
      sourceLabel: `Paquete ZIP (${archive.entryCount} archivo/s)`,
      verification: zipVerification,
    };
  }

  emitProgress('Exportación y verificación completadas.', 100, 100);

  const allFilesToCheck = zipFile ? [...generatedFiles, zipFile] : generatedFiles;
  const allVerified = allFilesToCheck.every((f) => f.verification.valid);

  return {
    scope,
    processingMode: effectiveMode,
    format: encoding.format,
    files: generatedFiles,
    zipFile,
    skippedBlocks,
    timingEntries,
    allVerified,
    elapsedMs: Math.max(1, Math.round(performance.now() - startedAt)),
    exportedAt: new Date().toISOString(),
  };
}
