/**
 * Domain types for VoiceForge Studio's Professional Sound Asset Export System.
 * Strictly decoupled from TTS providers and UI components.
 */

import type { Bs1770LoudnessReport } from '../dsp/loudnessBs1770';
import type { MasterLoudnessConfig } from '../dsp/loudnessNormalizer';
import type { AudioAssetOrigin, PlaybackSelectionRange } from '../types';
import type { WaveformEditDocument } from '../waveform/WaveformEditModel';

export type ExportAudioFormat = 'wav' | 'flac' | 'ogg_opus' | 'aac_m4a' | 'mp3';

export type ExportSampleRate = 16000 | 22050 | 24000 | 44100 | 48000;

export type ExportBitDepth = 16 | 24 | 32;

export type ExportBitrateKbps = 64 | 96 | 128 | 192 | 256 | 320;

export type ExportChannelMode = 'mono' | 'stereo';

export type ExportProcessingMode = 'original' | 'processed';

export type ExportScopeTarget =
  | 'original_audio'
  | 'processed_audio'
  | 'individual_clips'
  | 'independent_tracks'
  | 'full_mix'
  | 'dialogue_package'
  | 'zip_package';

export type ExportTimeRegionMode = 'all' | 'selection' | 'custom';

export interface ExportMetadataFields {
  title: string;
  artist: string;
  project: string;
  language: string;
  comment: string;
  date?: string;
  encoder?: string;
}

export interface CodecCapabilityInfo {
  readonly format: ExportAudioFormat;
  readonly label: string;
  readonly shortLabel: string;
  readonly extension: string;
  readonly mimeType: string;
  readonly available: boolean;
  readonly lossless: boolean;
  readonly reason: string;
  readonly supportedSampleRates: readonly ExportSampleRate[];
  readonly forcedSampleRate?: ExportSampleRate;
  readonly supportedBitDepths: readonly ExportBitDepth[];
  readonly supportedBitratesKbps: readonly ExportBitrateKbps[];
  readonly supportsMetadata: boolean;
  readonly encoderKind: 'native_pcm' | 'pure_ts_flac' | 'webcodecs' | 'unavailable';
}

export interface CompanionExportOptions {
  includeTxt: boolean;
  includeSrt: boolean;
  includeVtt: boolean;
  includeJsonManifest: boolean;
  includeRenpy: boolean;
  packageAsZip: boolean;
}

export interface RenpyExportOptions {
  enabled: boolean;
  sceneLabel: string;
  voiceFolder: string;
  filePrefix: string;
  includeDefineCharacter: boolean;
  includePauses: boolean;
  generateVoiceMap: boolean;
  useGameFolderHierarchy: boolean;
}

export interface DialogueTimingEntry {
  readonly index: number;
  readonly blockId: string;
  readonly title: string;
  readonly speakerName: string;
  readonly renpyCharId: string;
  readonly text: string;
  readonly audioFilename: string;
  readonly audioPath: string;
  readonly audioOrigin: AudioAssetOrigin;
  readonly startSec: number;
  readonly endSec: number;
  readonly realDurationSec: number;
  readonly pauseBeforeMs: number;
  readonly pauseAfterMs: number;
  readonly sampleRate: number;
  readonly channels: number;
  readonly peakDb: number;
  readonly rmsDb: number;
  readonly integratedLufs: number | null;
  readonly truePeakDbtp: number;
  readonly markers?: Array<{ id: string; timeSec: number; label: string }>;
  readonly editRegionCount?: number;
}

export interface SkippedBlockNotice {
  readonly blockId: string;
  readonly title: string;
  readonly reason: string;
}

export type ExportFileKind =
  | 'audio'
  | 'subtitle_srt'
  | 'subtitle_vtt'
  | 'script_txt'
  | 'manifest_json'
  | 'renpy_script'
  | 'renpy_voice_map'
  | 'zip_archive';

export interface ExportVerificationReport {
  readonly valid: boolean;
  readonly errors: string[];
  readonly warnings: string[];
  readonly filename: string;
  readonly extension: string;
  readonly mimeType: string;
  readonly extensionMimeConsistent: boolean;
  readonly byteLength: number;
  readonly detectedContainer: string;
  readonly detectedCodec: string;
  readonly headerSignature: string;
  readonly metadataTagsDetected: string[];
  readonly headerSampleRate?: number;
  readonly headerChannels?: number;
  readonly headerBitsPerSample?: number;
  readonly zipEntryCount?: number;
  readonly decodeVerified?: boolean;
  readonly decodedDurationSec?: number;
  readonly decodedSampleRate?: number;
  readonly decodedChannels?: number;
  readonly hasNonFiniteSamples?: boolean;
  readonly peakDb?: number;
  readonly rmsDb?: number;
  readonly loudness?: Bs1770LoudnessReport;
}

export interface GeneratedExportFile {
  readonly id: string;
  /** Path inside ZIP archive (e.g. `audio/01_aldric.wav` or `game/audio/voice/dlg_01.ogg`). */
  readonly archivePath: string;
  /** Standalone download filename (basename). */
  readonly filename: string;
  readonly extension: string;
  readonly mimeType: string;
  readonly kind: ExportFileKind;
  readonly blob: Blob;
  readonly bytes: number;
  readonly sourceLabel: string;
  readonly audioOrigin?: AudioAssetOrigin | 'mixed';
  readonly durationSec?: number;
  readonly sampleRate?: number;
  readonly channels?: number;
  readonly verification: ExportVerificationReport;
}

export interface ExportEncodingParams {
  format: ExportAudioFormat;
  sampleRate: ExportSampleRate;
  bitDepth: ExportBitDepth;
  bitrateKbps: ExportBitrateKbps;
  channels: ExportChannelMode;
  metadata: ExportMetadataFields;
}

export interface ExportJobProgress {
  readonly stage: string;
  readonly current: number;
  readonly total: number;
  readonly percent: number;
}

export interface ExportJobResult {
  readonly scope: ExportScopeTarget;
  readonly processingMode: ExportProcessingMode;
  readonly format: ExportAudioFormat;
  readonly files: GeneratedExportFile[];
  readonly zipFile: GeneratedExportFile | null;
  readonly skippedBlocks: SkippedBlockNotice[];
  readonly timingEntries: DialogueTimingEntry[];
  readonly allVerified: boolean;
  readonly elapsedMs: number;
  readonly exportedAt: string;
}

export interface ExportTimeRegionConfig {
  mode: ExportTimeRegionMode;
  selection: PlaybackSelectionRange | null;
  customStartSec: number;
  customEndSec: number;
}

export interface ExportLoudnessSettings {
  loudnessConfig: Pick<
    MasterLoudnessConfig,
    | 'normalizationEnabled'
    | 'targetLufs'
    | 'peakLimiterEnabled'
    | 'peakCeilingDb'
    | 'limiterReleaseMs'
  >;
  subSonicHighPassHz: number;
  outputGainDb: number;
}

export interface ExportableScriptBlockInput {
  readonly id: string;
  readonly title: string;
  readonly speakerName: string;
  readonly text: string;
  readonly pauseBeforeMs: number;
  readonly pauseAfterMs: number;
  readonly assetId: string | null;
  readonly audioOrigin: AudioAssetOrigin | null;
  readonly sourceFileName?: string | null;
  readonly dsp: import('../types').AudioDspParams;
  readonly bypassDsp: boolean;
  readonly editDocument: WaveformEditDocument | null;
}

export const ALL_EXPORT_SAMPLE_RATES: readonly ExportSampleRate[] = [
  16000, 22050, 24000, 44100, 48000,
];

export const ALL_EXPORT_BITRATES: readonly ExportBitrateKbps[] = [
  64, 96, 128, 192, 256, 320,
];

export function createDefaultRenpyOptions(): RenpyExportOptions {
  return {
    enabled: false,
    sceneLabel: 'escena_introduccion',
    voiceFolder: 'audio/voice',
    filePrefix: 'dlg',
    includeDefineCharacter: true,
    includePauses: true,
    generateVoiceMap: true,
    useGameFolderHierarchy: true,
  };
}

export function createDefaultCompanionOptions(): CompanionExportOptions {
  return {
    includeTxt: true,
    includeSrt: true,
    includeVtt: true,
    includeJsonManifest: true,
    includeRenpy: false,
    packageAsZip: true,
  };
}

export function sanitizeAsciiSlug(input: string, fallback = 'audio'): string {
  const normalized = input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return normalized.slice(0, 64) || fallback;
}
