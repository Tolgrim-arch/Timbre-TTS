/**
 * Real RIFF/WAVE PCM & IEEE Float Audio Encoder with RIFF `LIST/INFO` Metadata
 * and genuine `OfflineAudioContext` resampling.
 *
 * Supports:
 * - 16-bit signed integer PCM (formatTag = 1) with TPDF dither
 * - 24-bit signed integer PCM (formatTag = 1) with TPDF dither
 * - 32-bit IEEE Float (formatTag = 3)
 * - Mono (1 ch) & Stereo (2 ch)
 * - Sample rates: 16000, 22050, 24000, 44100, 48000 Hz
 */

import { resampleCubicHermite } from '../../dsp/wsola';
import { clampNum, linearToDb } from '../../types';
import type {
  ExportBitDepth,
  ExportChannelMode,
  ExportMetadataFields,
} from '../exportTypes';

export interface EncodedAudioPayload {
  readonly bytes: Uint8Array;
  readonly blob: Blob;
  readonly mimeType: string;
  readonly extension: string;
  readonly sampleRate: number;
  readonly channels: number;
  readonly sampleCount: number;
  readonly durationSec: number;
  readonly bitDepth?: number;
  readonly bitrateKbps?: number;
  readonly peakDb: number;
  readonly rmsDb: number;
  readonly metadataTagsWritten: string[];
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
 * Formats input PCM channels to exact mono/stereo and resamples via real
 * `OfflineAudioContext` whenever the target sample rate differs.
 */
export async function formatAndResampleChannelsOffline(
  inputChannels: readonly Float32Array[],
  fromSampleRate: number,
  toSampleRate: number,
  channelMode: ExportChannelMode,
): Promise<Float32Array[]> {
  const targetChCount = channelMode === 'stereo' ? 2 : 1;
  const srcLen = inputChannels[0]?.length ?? 0;
  if (srcLen === 0) {
    return Array.from({ length: targetChCount }, () => new Float32Array(0));
  }

  // 1. Channel count conversion (never mutating input arrays)
  let shaped: Float32Array[];
  if (targetChCount === 1) {
    if (inputChannels.length === 1) {
      shaped = [new Float32Array(inputChannels[0])];
    } else {
      const mono = new Float32Array(srcLen);
      const inv = 1 / inputChannels.length;
      for (let ch = 0; ch < inputChannels.length; ch++) {
        const d = inputChannels[ch];
        for (let i = 0; i < srcLen; i++) {
          mono[i] += (d[i] ?? 0) * inv;
        }
      }
      shaped = [mono];
    }
  } else {
    if (inputChannels.length >= 2) {
      shaped = [
        new Float32Array(inputChannels[0]),
        new Float32Array(inputChannels[1]),
      ];
    } else {
      shaped = [
        new Float32Array(inputChannels[0]),
        new Float32Array(inputChannels[0]),
      ];
    }
  }

  const safeFrom = Math.max(8000, Math.round(fromSampleRate));
  const safeTo = Math.max(8000, Math.round(toSampleRate));
  if (safeFrom === safeTo) {
    return shaped;
  }

  // 2. Genuine OfflineAudioContext band-limited resampling
  const OfflineCtor = getOfflineAudioContextCtor();
  if (OfflineCtor) {
    const outSamples = Math.max(1, Math.round((srcLen / safeFrom) * safeTo));
    const offline = new OfflineCtor(targetChCount, outSamples, safeTo);
    const srcBuf = offline.createBuffer(targetChCount, srcLen, safeFrom);
    for (let ch = 0; ch < targetChCount; ch++) {
      srcBuf.getChannelData(ch).set(shaped[ch]);
    }
    const srcNode = offline.createBufferSource();
    srcNode.buffer = srcBuf;
    srcNode.connect(offline.destination);
    srcNode.start(0);
    const rendered = await offline.startRendering();
    const out: Float32Array[] = [];
    for (let ch = 0; ch < targetChCount; ch++) {
      out.push(new Float32Array(rendered.getChannelData(ch)));
    }
    return out;
  }

  // High-quality cubic Hermite fallback if OfflineAudioContext is unavailable
  const outSamples = Math.max(1, Math.round((srcLen / safeFrom) * safeTo));
  return shaped.map((ch) => resampleCubicHermite(ch, outSamples));
}

function writeAscii(target: Uint8Array, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    target[offset + i] = str.charCodeAt(i) & 0xff;
  }
}

function buildRiffListInfoChunk(
  metadata?: ExportMetadataFields,
): { chunk: Uint8Array; tagsWritten: string[] } {
  const encoder = new TextEncoder();
  const rawEntries: Array<[string, string]> = [];
  const add = (fourcc: string, val?: string) => {
    const clean = (val ?? '').trim();
    if (clean.length > 0) {
      rawEntries.push([fourcc, clean]);
    }
  };

  add('INAM', metadata?.title);
  add('IART', metadata?.artist);
  add('IPRD', metadata?.project);
  add('ICMT', metadata?.comment);
  add('ILNG', metadata?.language);
  add(
    'ICRD',
    metadata?.date || new Date().toISOString().slice(0, 10),
  );
  add('ISFT', metadata?.encoder || 'VoiceForge Studio');

  if (rawEntries.length === 0) {
    return { chunk: new Uint8Array(0), tagsWritten: [] };
  }

  const encodedSubs: Array<{ fourcc: string; payload: Uint8Array; paddedLen: number }> = [];
  let subTotalBytes = 0;
  for (const [fourcc, value] of rawEntries) {
    const utf8 = encoder.encode(value);
    const withNul = new Uint8Array(utf8.length + 1);
    withNul.set(utf8, 0);
    withNul[utf8.length] = 0;
    const paddedLen = withNul.length + (withNul.length % 2);
    encodedSubs.push({ fourcc, payload: withNul, paddedLen });
    subTotalBytes += 8 + paddedLen;
  }

  const listPayloadSize = 4 + subTotalBytes; // 'INFO' + subchunks
  const totalBytes = 8 + listPayloadSize;
  const chunk = new Uint8Array(totalBytes);
  const view = new DataView(chunk.buffer);

  writeAscii(chunk, 0, 'LIST');
  view.setUint32(4, listPayloadSize, true);
  writeAscii(chunk, 8, 'INFO');

  let pos = 12;
  for (const sub of encodedSubs) {
    writeAscii(chunk, pos, sub.fourcc);
    view.setUint32(pos + 4, sub.payload.length, true);
    chunk.set(sub.payload, pos + 8);
    pos += 8 + sub.paddedLen;
  }

  return {
    chunk,
    tagsWritten: encodedSubs.map((s) => s.fourcc),
  };
}

/**
 * Encodes Float32 PCM channels into a standards-compliant RIFF/WAVE binary
 * supporting 16-bit PCM, 24-bit PCM, and 32-bit IEEE Float with embedded
 * RIFF `LIST/INFO` metadata tags.
 */
export function encodeWavFile(
  channels: readonly Float32Array[],
  sampleRate: number,
  options: {
    bitDepth: ExportBitDepth;
    metadata?: ExportMetadataFields;
    dither?: boolean;
  },
): EncodedAudioPayload {
  const numChannels = Math.max(1, Math.min(2, channels.length));
  const length = channels[0]?.length ?? 0;
  const bitDepth = options.bitDepth;
  const bytesPerSample = bitDepth / 8;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = length * blockAlign;
  const dataPadByte = dataSize % 2;

  const { chunk: listInfoChunk, tagsWritten } = buildRiffListInfoChunk(
    options.metadata,
  );

  const totalSize = 44 + dataSize + dataPadByte + listInfoChunk.byteLength;
  const bytes = new Uint8Array(totalSize);
  const view = new DataView(bytes.buffer);

  // RIFF Header
  writeAscii(bytes, 0, 'RIFF');
  view.setUint32(4, totalSize - 8, true);
  writeAscii(bytes, 8, 'WAVE');

  // fmt chunk
  writeAscii(bytes, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, bitDepth === 32 ? 3 : 1, true); // 1 = PCM int, 3 = IEEE float
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);

  // data chunk
  writeAscii(bytes, 36, 'data');
  view.setUint32(40, dataSize, true);

  const useDither = options.dither !== false && bitDepth !== 32;
  const lsbStep = bitDepth === 16 ? 1 / 32768 : 1 / 8388608;
  let peak = 0;
  let sumSq = 0;
  let offset = 44;

  for (let i = 0; i < length; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const raw = channels[ch]?.[i];
      const safe = Number.isFinite(raw) ? raw : 0;
      const ditherNoise = useDither
        ? (Math.random() - Math.random()) * lsbStep * 0.5
        : 0;
      const sample = clampNum(safe + ditherNoise, -1, 1);
      const absS = Math.abs(sample);
      if (absS > peak) peak = absS;
      sumSq += sample * sample;

      if (bitDepth === 16) {
        const s16 =
          sample < 0
            ? Math.max(-32768, Math.round(sample * 32768))
            : Math.min(32767, Math.round(sample * 32767));
        view.setInt16(offset, s16, true);
        offset += 2;
      } else if (bitDepth === 24) {
        const s24 =
          sample < 0
            ? Math.max(-8388608, Math.round(sample * 8388608))
            : Math.min(8388607, Math.round(sample * 8388607));
        bytes[offset] = s24 & 0xff;
        bytes[offset + 1] = (s24 >> 8) & 0xff;
        bytes[offset + 2] = (s24 >> 16) & 0xff;
        offset += 3;
      } else {
        view.setFloat32(offset, sample, true);
        offset += 4;
      }
    }
  }

  if (dataPadByte === 1) {
    bytes[offset] = 0;
    offset += 1;
  }

  if (listInfoChunk.byteLength > 0) {
    bytes.set(listInfoChunk, offset);
  }

  const totalSamples = Math.max(1, length * numChannels);
  const rms = Math.sqrt(sumSq / totalSamples);

  return {
    bytes,
    blob: new Blob([bytes], { type: 'audio/wav' }),
    mimeType: 'audio/wav',
    extension: 'wav',
    sampleRate,
    channels: numChannels,
    sampleCount: length * numChannels,
    durationSec: length / Math.max(1, sampleRate),
    bitDepth,
    peakDb: linearToDb(peak),
    rmsDb: linearToDb(rms),
    metadataTagsWritten: tagsWritten,
  };
}
