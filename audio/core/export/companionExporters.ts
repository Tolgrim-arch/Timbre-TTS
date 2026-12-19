/**
 * Companion Script (`.txt`), Subtitles (`.srt` & WebVTT `.vtt`), and
 * Versioned Timing Manifest (`.json`) Exporters for VoiceForge Studio.
 *
 * Every timestamp is derived strictly from REAL rendered PCM clip durations
 * and configured pauses — never fabricated for blocks lacking real PCM audio.
 */

import type { Bs1770LoudnessReport } from '../dsp/loudnessBs1770';
import type {
  DialogueTimingEntry,
  ExportAudioFormat,
  ExportBitDepth,
  ExportBitrateKbps,
  ExportChannelMode,
  ExportMetadataFields,
  ExportProcessingMode,
  ExportScopeTarget,
  ExportVerificationReport,
  SkippedBlockNotice,
} from './exportTypes';

function formatSrtTimestamp(sec: number): string {
  const totalMs = Math.max(0, Math.round((Number.isFinite(sec) ? sec : 0) * 1000));
  const hours = Math.floor(totalMs / 3_600_000);
  const mins = Math.floor((totalMs % 3_600_000) / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

function formatVttTimestamp(sec: number): string {
  const totalMs = Math.max(0, Math.round((Number.isFinite(sec) ? sec : 0) * 1000));
  const hours = Math.floor(totalMs / 3_600_000);
  const mins = Math.floor((totalMs % 3_600_000) / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

function formatBracketTime(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(3).padStart(6, '0')}`;
}

/**
 * Generates clean structured dialogue script `.txt` with speaker labels,
 * real PCM timestamps, and audio file mapping.
 */
export function buildScriptTxtContent(
  projectName: string,
  entries: readonly DialogueTimingEntry[],
  skippedBlocks: readonly SkippedBlockNotice[],
): string {
  const lines: string[] = [];
  lines.push(`VOICEFORGE STUDIO — GUION DE DIÁLOGOS`);
  lines.push(`Proyecto: ${projectName}`);
  lines.push(`Exportado: ${new Date().toISOString()}`);
  lines.push(`Bloques con audio real: ${entries.length}`);
  if (skippedBlocks.length > 0) {
    lines.push(`Bloques omitidos (sin audio PCM): ${skippedBlocks.length}`);
  }
  lines.push('================================================================');
  lines.push('');

  for (const e of entries) {
    const idx = String(e.index + 1).padStart(2, '0');
    lines.push(
      `[${idx}] ${e.speakerName} (${e.title}) | ${formatBracketTime(e.startSec)} -> ${formatBracketTime(e.endSec)} (${e.realDurationSec.toFixed(3)} s) | ${e.audioFilename}`,
    );
    lines.push(e.text.trim());
    lines.push('');
  }

  if (skippedBlocks.length > 0) {
    lines.push('----------------------------------------------------------------');
    lines.push('BLOQUES OMITIDOS POR FALTA DE AUDIO PCM:');
    for (const s of skippedBlocks) {
      lines.push(`- ${s.title} (${s.blockId}): ${s.reason}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

/**
 * Generates standards-compliant SubRip (`.srt`) subtitles from real PCM timings.
 */
export function buildSubtitlesSrtContent(
  entries: readonly DialogueTimingEntry[],
): string {
  const blocks: string[] = [];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const start = formatSrtTimestamp(e.startSec);
    const end = formatSrtTimestamp(Math.max(e.startSec + 0.05, e.endSec));
    const cleanText = e.text.replace(/\r\n/g, '\n').trim();
    blocks.push(`${i + 1}\n${start} --> ${end}\n${e.speakerName}: ${cleanText}`);
  }
  return blocks.join('\n\n') + (blocks.length > 0 ? '\n' : '');
}

/**
 * Generates standards-compliant WebVTT (`.vtt`) subtitles with `<v Personaje>` tags.
 */
export function buildSubtitlesVttContent(
  projectName: string,
  entries: readonly DialogueTimingEntry[],
): string {
  const lines: string[] = ['WEBVTT', `NOTE Generado por VoiceForge Studio — ${projectName}`, ''];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const start = formatVttTimestamp(e.startSec);
    const end = formatVttTimestamp(Math.max(e.startSec + 0.05, e.endSec));
    const safeSpeaker = e.speakerName.replace(/[<>]/g, '').trim() || 'Voz';
    const cleanText = e.text.replace(/\r\n/g, '\n').trim();
    lines.push(`cue_${String(i + 1).padStart(3, '0')}`);
    lines.push(`${start} --> ${end}`);
    lines.push(`<v ${safeSpeaker}>${cleanText}</v>`);
    lines.push('');
  }
  return lines.join('\n');
}

/**
 * Generates the versioned `voiceforge-export-manifest` (`schemaVersion: '1.0.0'`)
 * timing & technical metadata JSON file.
 */
export function buildTimingManifestJsonContent(params: {
  projectName: string;
  scope: ExportScopeTarget;
  processingMode: ExportProcessingMode;
  format: ExportAudioFormat;
  sampleRate: number;
  bitDepth?: ExportBitDepth;
  bitrateKbps?: ExportBitrateKbps;
  channels: ExportChannelMode;
  metadata: ExportMetadataFields;
  masterLoudness?: Bs1770LoudnessReport | null;
  entries: readonly DialogueTimingEntry[];
  skippedBlocks: readonly SkippedBlockNotice[];
  audioVerifications: readonly ExportVerificationReport[];
}): string {
  const totalRealDurationSec =
    params.entries.length > 0
      ? Math.max(...params.entries.map((e) => e.endSec))
      : params.audioVerifications.reduce(
          (acc, v) => acc + (v.decodedDurationSec ?? 0),
          0,
        );

  const payload = {
    format: 'voiceforge-export-manifest',
    schemaVersion: '1.0.0',
    generator: 'VoiceForge Studio',
    exportedAt: new Date().toISOString(),
    project: {
      name: params.projectName,
      scope: params.scope,
      processingMode: params.processingMode,
      metadata: params.metadata,
    },
    audioSettings: {
      format: params.format,
      sampleRate: params.sampleRate,
      bitDepth: params.bitDepth ?? null,
      bitrateKbps: params.bitrateKbps ?? null,
      channels: params.channels === 'stereo' ? 2 : 1,
      channelMode: params.channels,
    },
    loudnessBs1770: params.masterLoudness
      ? {
          standard: 'ITU-R BS.1770-4 / EBU R128',
          integratedLufs: params.masterLoudness.integratedLufs,
          maxMomentaryLufs: params.masterLoudness.maxMomentaryLufs,
          maxShortTermLufs: params.masterLoudness.maxShortTermLufs,
          lraLu: Number(params.masterLoudness.lraLu.toFixed(2)),
          samplePeakDbfs: params.masterLoudness.samplePeakDbfs,
          truePeakDbtp: params.masterLoudness.truePeakDbtp,
        }
      : null,
    summary: {
      totalExportedEntries: params.entries.length,
      skippedBlockCount: params.skippedBlocks.length,
      totalRealDurationSec: Number(totalRealDurationSec.toFixed(3)),
      allAudioFilesVerified: params.audioVerifications.every((v) => v.valid),
    },
    clips: params.entries.map((e) => ({
      index: e.index + 1,
      blockId: e.blockId,
      title: e.title,
      speakerName: e.speakerName,
      renpyCharacterId: e.renpyCharId,
      audioFilename: e.audioFilename,
      audioPath: e.audioPath,
      audioOrigin: e.audioOrigin,
      startSec: Number(e.startSec.toFixed(3)),
      endSec: Number(e.endSec.toFixed(3)),
      realDurationSec: Number(e.realDurationSec.toFixed(3)),
      pauseBeforeMs: e.pauseBeforeMs,
      pauseAfterMs: e.pauseAfterMs,
      sampleRate: e.sampleRate,
      channels: e.channels,
      peakDb: Number(e.peakDb.toFixed(2)),
      rmsDb: Number(e.rmsDb.toFixed(2)),
      integratedLufs: e.integratedLufs,
      truePeakDbtp: e.truePeakDbtp,
      markers: e.markers ?? [],
      editRegionCount: e.editRegionCount ?? 1,
      text: e.text,
    })),
    skippedBlocks: params.skippedBlocks,
    verification: params.audioVerifications.map((v) => ({
      filename: v.filename,
      extension: v.extension,
      mimeType: v.mimeType,
      valid: v.valid,
      byteLength: v.byteLength,
      detectedContainer: v.detectedContainer,
      detectedCodec: v.detectedCodec,
      headerSignature: v.headerSignature,
      metadataTagsDetected: v.metadataTagsDetected,
      decodeVerified: Boolean(v.decodeVerified),
      decodedDurationSec: v.decodedDurationSec ?? null,
      decodedSampleRate: v.decodedSampleRate ?? null,
      decodedChannels: v.decodedChannels ?? null,
      peakDb: v.peakDb ?? null,
      rmsDb: v.rmsDb ?? null,
      errors: v.errors,
    })),
  };

  return JSON.stringify(payload, null, 2) + '\n';
}
