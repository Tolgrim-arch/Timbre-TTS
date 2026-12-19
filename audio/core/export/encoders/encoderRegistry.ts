/**
 * Runtime-Honest Audio Encoder Registry for VoiceForge Studio.
 *
 * Probes real browser capabilities (never simulating unsupported codecs) and
 * dispatches encoding to the genuine implementation for each compatible format:
 * - WAV PCM (16-bit / 24-bit / 32-bit Float + RIFF LIST/INFO) — Always available
 * - FLAC (Pure-TS RFC 9639 lossless 16-bit / 24-bit + VORBIS_COMMENT) — Always available
 * - OGG Opus (WebCodecs Opus + real OggS muxer) — Runtime probed
 * - AAC / M4A (WebCodecs AAC-LC + real ISO BMFF muxer) — Runtime probed
 * - MP3 (WebCodecs MPEG Layer III probe only) — Runtime probed, zero simulation
 */

import {
  ALL_EXPORT_SAMPLE_RATES,
  CodecCapabilityInfo,
  ExportAudioFormat,
  ExportEncodingParams,
  ExportSampleRate,
} from '../exportTypes';
import { encodeAacM4aFile, probeAacM4aSupport } from './aacM4aEncoder';
import { encodeFlacFile } from './flacEncoder';
import { encodeMp3File, probeMp3Support } from './mp3Encoder';
import { encodeOggOpusFile, probeOggOpusSupport } from './oggOpusEncoder';
import {
  EncodedAudioPayload,
  encodeWavFile,
  formatAndResampleChannelsOffline,
} from './wavEncoder';

let cachedCapabilities: CodecCapabilityInfo[] | null = null;

/**
 * Probes every audio format honestly at runtime.
 */
export async function detectCodecCapabilities(
  forceRefresh = false,
): Promise<CodecCapabilityInfo[]> {
  if (cachedCapabilities && !forceRefresh) {
    return cachedCapabilities;
  }

  const [opusProbe, aacProbe, mp3Probe] = await Promise.all([
    probeOggOpusSupport(),
    probeAacM4aSupport(),
    probeMp3Support(),
  ]);

  const list: CodecCapabilityInfo[] = [
    {
      format: 'wav',
      label: 'WAV PCM (Sin compresión)',
      shortLabel: 'WAV',
      extension: 'wav',
      mimeType: 'audio/wav',
      available: true,
      lossless: true,
      reason: 'Siempre disponible · PCM 16/24-bit y Float 32-bit + RIFF LIST/INFO',
      supportedSampleRates: ALL_EXPORT_SAMPLE_RATES,
      supportedBitDepths: [16, 24, 32],
      supportedBitratesKbps: [],
      supportsMetadata: true,
      encoderKind: 'native_pcm',
    },
    {
      format: 'flac',
      label: 'FLAC (Sin pérdida)',
      shortLabel: 'FLAC',
      extension: 'flac',
      mimeType: 'audio/flac',
      available: true,
      lossless: true,
      reason: 'Siempre disponible · Codificador FLAC RFC 9639 (16/24-bit + VORBIS_COMMENT)',
      supportedSampleRates: ALL_EXPORT_SAMPLE_RATES,
      supportedBitDepths: [16, 24],
      supportedBitratesKbps: [],
      supportsMetadata: true,
      encoderKind: 'pure_ts_flac',
    },
    {
      format: 'ogg_opus',
      label: 'OGG Opus',
      shortLabel: 'OGG',
      extension: 'ogg',
      mimeType: 'audio/ogg',
      available: opusProbe.available,
      lossless: false,
      reason: opusProbe.reason,
      supportedSampleRates: [48000],
      forcedSampleRate: 48000,
      supportedBitDepths: [],
      supportedBitratesKbps: [64, 96, 128, 192, 256],
      supportsMetadata: true,
      encoderKind: opusProbe.available ? 'webcodecs' : 'unavailable',
    },
    {
      format: 'aac_m4a',
      label: 'AAC / M4A',
      shortLabel: 'M4A',
      extension: 'm4a',
      mimeType: 'audio/mp4',
      available: aacProbe.available,
      lossless: false,
      reason: aacProbe.reason,
      supportedSampleRates: [22050, 24000, 44100, 48000],
      supportedBitDepths: [],
      supportedBitratesKbps: [96, 128, 192, 256, 320],
      supportsMetadata: true,
      encoderKind: aacProbe.available ? 'webcodecs' : 'unavailable',
    },
    {
      format: 'mp3',
      label: 'MP3 (MPEG Layer III)',
      shortLabel: 'MP3',
      extension: 'mp3',
      mimeType: 'audio/mpeg',
      available: mp3Probe.available,
      lossless: false,
      reason: mp3Probe.reason,
      supportedSampleRates: [22050, 24000, 44100, 48000],
      supportedBitDepths: [],
      supportedBitratesKbps: [128, 192, 256, 320],
      supportsMetadata: true,
      encoderKind: mp3Probe.available ? 'webcodecs' : 'unavailable',
    },
  ];

  cachedCapabilities = list;
  return list;
}

export function getExtensionForFormat(format: ExportAudioFormat): string {
  switch (format) {
    case 'wav':
      return 'wav';
    case 'flac':
      return 'flac';
    case 'ogg_opus':
      return 'ogg';
    case 'aac_m4a':
      return 'm4a';
    case 'mp3':
      return 'mp3';
  }
}

export function resolveEffectiveSampleRateForFormat(
  format: ExportAudioFormat,
  requested: ExportSampleRate,
): ExportSampleRate {
  if (format === 'ogg_opus') return 48000;
  if ((format === 'aac_m4a' || format === 'mp3') && requested === 16000) {
    return 24000;
  }
  return requested;
}

/**
 * Resamples/formats PCM channels via genuine `OfflineAudioContext` and encodes
 * into the selected real compatible format.
 */
export async function encodeChannelsToFormat(
  inputChannels: readonly Float32Array[],
  inputSampleRate: number,
  params: ExportEncodingParams,
): Promise<EncodedAudioPayload> {
  const effectiveSr = resolveEffectiveSampleRateForFormat(
    params.format,
    params.sampleRate,
  );
  const shaped = await formatAndResampleChannelsOffline(
    inputChannels,
    inputSampleRate,
    effectiveSr,
    params.channels,
  );

  switch (params.format) {
    case 'wav':
      return encodeWavFile(shaped, effectiveSr, {
        bitDepth: params.bitDepth,
        metadata: params.metadata,
        dither: true,
      });

    case 'flac':
      return encodeFlacFile(shaped, effectiveSr, {
        bitDepth: params.bitDepth === 24 ? 24 : 16,
        metadata: params.metadata,
      });

    case 'ogg_opus':
      return encodeOggOpusFile(shaped, effectiveSr, {
        bitrateKbps: params.bitrateKbps,
        metadata: params.metadata,
      });

    case 'aac_m4a':
      return encodeAacM4aFile(shaped, effectiveSr, {
        bitrateKbps: params.bitrateKbps,
        metadata: params.metadata,
      });

    case 'mp3':
      return encodeMp3File(shaped, effectiveSr, {
        bitrateKbps: params.bitrateKbps,
        metadata: params.metadata,
      });
  }
}
