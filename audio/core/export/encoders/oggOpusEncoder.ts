/**
 * Real OGG Opus Audio Encoder using WebCodecs `AudioEncoder` + genuine
 * RFC 3533 / RFC 7845 `OggS` Container Muxer (`OpusHead`, `OpusTags`,
 * real Ogg CRC-32 polynomial `0x04C11DB7`, and monotonic 48 kHz granule positions).
 *
 * Strictly zero simulation: if WebCodecs Opus encoding is unavailable in the
 * current browser runtime, reports `available: false` honestly and throws if invoked.
 */

import { linearToDb } from '../../types';
import type { ExportBitrateKbps, ExportMetadataFields } from '../exportTypes';
import {
  EncodedAudioPayload,
  formatAndResampleChannelsOffline,
} from './wavEncoder';

interface WebCodecsAudioEncoderConfig {
  codec: string;
  sampleRate: number;
  numberOfChannels: number;
  bitrate?: number;
  opus?: {
    frameDuration?: number;
  };
}

interface WebCodecsEncodedChunk {
  readonly byteLength: number;
  readonly duration?: number | null;
  readonly timestamp: number;
  copyTo(dest: BufferSource): void;
}

interface WebCodecsAudioEncoderLike {
  configure(config: WebCodecsAudioEncoderConfig): void;
  encode(data: unknown): void;
  flush(): Promise<void>;
  close(): void;
}

interface WebCodecsAudioEncoderCtor {
  new (init: {
    output: (chunk: WebCodecsEncodedChunk, metadata?: unknown) => void;
    error: (err: DOMException) => void;
  }): WebCodecsAudioEncoderLike;
  isConfigSupported(
    config: WebCodecsAudioEncoderConfig,
  ): Promise<{ supported?: boolean }>;
}

interface WebCodecsAudioDataCtor {
  new (init: {
    format: 'f32-planar';
    sampleRate: number;
    numberOfFrames: number;
    numberOfChannels: number;
    timestamp: number;
    data: Float32Array;
  }): { close(): void };
}

function getWebCodecsConstructors(): {
  AudioEncoderCtor?: WebCodecsAudioEncoderCtor;
  AudioDataCtor?: WebCodecsAudioDataCtor;
} {
  const g = globalThis as unknown as {
    AudioEncoder?: WebCodecsAudioEncoderCtor;
    AudioData?: WebCodecsAudioDataCtor;
  };
  return {
    AudioEncoderCtor: g.AudioEncoder,
    AudioDataCtor: g.AudioData,
  };
}

// Precomputed Ogg CRC-32 lookup table (direct/non-reflected polynomial 0x04C11DB7)
const OGG_CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let r = (i << 24) >>> 0;
    for (let j = 0; j < 8; j++) {
      r =
        (r & 0x80000000) !== 0
          ? (((r << 1) ^ 0x04c11db7) >>> 0)
          : ((r << 1) >>> 0);
    }
    table[i] = r;
  }
  return table;
})();

function computeOggCrc32(page: Uint8Array): number {
  let crc = 0;
  for (let i = 0; i < page.length; i++) {
    crc = (((crc << 8) ^ OGG_CRC32_TABLE[((crc >>> 24) ^ page[i]) & 0xff]) >>> 0);
  }
  return crc >>> 0;
}

function buildOggPage(params: {
  packets: Uint8Array[];
  headerType: number;
  granulePosition: number;
  serialNumber: number;
  pageSequence: number;
}): Uint8Array {
  const lacingValues: number[] = [];
  let bodyLen = 0;
  for (const pkt of params.packets) {
    bodyLen += pkt.byteLength;
    let rem = pkt.byteLength;
    while (rem >= 255) {
      lacingValues.push(255);
      rem -= 255;
    }
    lacingValues.push(rem);
  }

  const headerLen = 27 + lacingValues.length;
  const page = new Uint8Array(headerLen + bodyLen);
  const view = new DataView(page.buffer);

  // 'OggS' capture pattern
  page[0] = 0x4f;
  page[1] = 0x67;
  page[2] = 0x67;
  page[3] = 0x53;
  page[4] = 0; // stream_structure_version
  page[5] = params.headerType & 0xff;

  // 64-bit little-endian granule position
  const gp = Math.max(0, Math.floor(params.granulePosition));
  const gpLo = gp >>> 0;
  const gpHi = Math.floor(gp / 0x100000000) >>> 0;
  view.setUint32(6, gpLo, true);
  view.setUint32(10, gpHi, true);

  view.setUint32(14, params.serialNumber >>> 0, true);
  view.setUint32(18, params.pageSequence >>> 0, true);
  view.setUint32(22, 0, true); // CRC placeholder
  page[26] = lacingValues.length & 0xff;
  for (let i = 0; i < lacingValues.length; i++) {
    page[27 + i] = lacingValues[i];
  }

  let offset = headerLen;
  for (const pkt of params.packets) {
    page.set(pkt, offset);
    offset += pkt.byteLength;
  }

  const crc = computeOggCrc32(page);
  view.setUint32(22, crc, true);
  return page;
}

function buildOpusHeadPacket(
  channels: number,
  preSkip: number,
  inputSampleRate: number,
): Uint8Array {
  const pkt = new Uint8Array(19);
  const view = new DataView(pkt.buffer);
  const magic = 'OpusHead';
  for (let i = 0; i < 8; i++) pkt[i] = magic.charCodeAt(i);
  pkt[8] = 1; // version
  pkt[9] = channels & 0xff;
  view.setUint16(10, preSkip, true);
  view.setUint32(12, inputSampleRate, true);
  view.setInt16(16, 0, true); // output gain = 0 dB
  pkt[18] = 0; // channel mapping family 0 (mono/stereo)
  return pkt;
}

function buildOpusTagsPacket(
  metadata?: ExportMetadataFields,
): { packet: Uint8Array; tagsWritten: string[] } {
  const enc = new TextEncoder();
  const vendor = enc.encode(metadata?.encoder || 'VoiceForge Studio');
  const pairs: Array<[string, string]> = [];
  const add = (k: string, v?: string) => {
    const clean = (v ?? '').trim();
    if (clean.length > 0) pairs.push([k, clean]);
  };
  add('TITLE', metadata?.title);
  add('ARTIST', metadata?.artist);
  add('ALBUM', metadata?.project);
  add('COMMENT', metadata?.comment);
  add('LANGUAGE', metadata?.language);
  add('DATE', metadata?.date || new Date().toISOString().slice(0, 10));
  add('ENCODER', metadata?.encoder || 'VoiceForge Studio');

  const encoded = pairs.map(([k, v]) => enc.encode(`${k}=${v}`));
  let total = 8 + 4 + vendor.length + 4;
  for (const c of encoded) total += 4 + c.length;

  const pkt = new Uint8Array(total);
  const view = new DataView(pkt.buffer);
  const magic = 'OpusTags';
  for (let i = 0; i < 8; i++) pkt[i] = magic.charCodeAt(i);

  let pos = 8;
  view.setUint32(pos, vendor.length, true);
  pos += 4;
  pkt.set(vendor, pos);
  pos += vendor.length;

  view.setUint32(pos, encoded.length, true);
  pos += 4;
  for (const c of encoded) {
    view.setUint32(pos, c.length, true);
    pos += 4;
    pkt.set(c, pos);
    pos += c.length;
  }

  return { packet: pkt, tagsWritten: pairs.map(([k]) => k) };
}

/**
 * Probes genuine browser WebCodecs Opus encoding capability.
 */
export async function probeOggOpusSupport(): Promise<{
  available: boolean;
  reason: string;
}> {
  const { AudioEncoderCtor, AudioDataCtor } = getWebCodecsConstructors();
  if (!AudioEncoderCtor || !AudioDataCtor) {
    return {
      available: false,
      reason: 'No disponible en este navegador (requiere WebCodecs Opus)',
    };
  }
  try {
    const res = await AudioEncoderCtor.isConfigSupported({
      codec: 'opus',
      sampleRate: 48000,
      numberOfChannels: 2,
      bitrate: 128000,
    });
    if (res?.supported) {
      return {
        available: true,
        reason: 'Disponible vía WebCodecs Opus (48 kHz · contenedor OggS)',
      };
    }
    return {
      available: false,
      reason: 'No disponible en este navegador (requiere WebCodecs Opus)',
    };
  } catch {
    return {
      available: false,
      reason: 'No disponible en este navegador (requiere WebCodecs Opus)',
    };
  }
}

/**
 * Encodes Float32 PCM channels into a genuine RFC 7845 `.ogg` (Ogg Opus) stream
 * using WebCodecs `AudioEncoder` resampled to 48000 Hz.
 */
export async function encodeOggOpusFile(
  inputChannels: readonly Float32Array[],
  inputSampleRate: number,
  options: {
    bitrateKbps: ExportBitrateKbps;
    metadata?: ExportMetadataFields;
  },
): Promise<EncodedAudioPayload> {
  const { AudioEncoderCtor, AudioDataCtor } = getWebCodecsConstructors();
  if (!AudioEncoderCtor || !AudioDataCtor) {
    throw new Error(
      'OGG Opus no disponible en este navegador (requiere WebCodecs Opus).',
    );
  }

  const numChannels = Math.max(1, Math.min(2, inputChannels.length));
  const channelMode = numChannels === 2 ? 'stereo' : 'mono';
  // RFC 7845 Opus operates strictly at 48000 Hz internal clock
  const targetSr = 48000;
  const resampled = await formatAndResampleChannelsOffline(
    inputChannels,
    inputSampleRate,
    targetSr,
    channelMode,
  );
  const totalSamples = resampled[0]?.length ?? 0;
  if (totalSamples === 0) {
    throw new Error('No hay muestras PCM para codificar a OGG Opus.');
  }

  let peak = 0;
  let sumSq = 0;
  for (let ch = 0; ch < numChannels; ch++) {
    const d = resampled[ch];
    for (let i = 0; i < totalSamples; i++) {
      const s = Number.isFinite(d[i]) ? d[i] : 0;
      const a = Math.abs(s);
      if (a > peak) peak = a;
      sumSq += s * s;
    }
  }

  const support = await AudioEncoderCtor.isConfigSupported({
    codec: 'opus',
    sampleRate: targetSr,
    numberOfChannels: numChannels,
    bitrate: options.bitrateKbps * 1000,
  });
  if (!support?.supported) {
    throw new Error(
      'La configuración OGG Opus seleccionada no está soportada por WebCodecs en este navegador.',
    );
  }

  const opusPackets: Array<{ data: Uint8Array; samples: number }> = [];
  let encoderErr: Error | null = null;

  const encoder = new AudioEncoderCtor({
    output: (chunk) => {
      const buf = new Uint8Array(chunk.byteLength);
      chunk.copyTo(buf);
      const durUs = chunk.duration ?? 20000;
      const samples = Math.max(120, Math.round((durUs / 1_000_000) * targetSr));
      opusPackets.push({ data: buf, samples });
    },
    error: (err) => {
      encoderErr = new Error(err?.message || 'Error en WebCodecs AudioEncoder (Opus).');
    },
  });

  encoder.configure({
    codec: 'opus',
    sampleRate: targetSr,
    numberOfChannels: numChannels,
    bitrate: options.bitrateKbps * 1000,
    opus: { frameDuration: 20000 },
  });

  // Feed 20 ms (960-sample) planar f32 frames
  const frameLen = 960;
  for (let start = 0; start < totalSamples; start += frameLen) {
    if (encoderErr) break;
    const count = Math.min(frameLen, totalSamples - start);
    const planar = new Float32Array(count * numChannels);
    for (let ch = 0; ch < numChannels; ch++) {
      planar.set(resampled[ch].subarray(start, start + count), ch * count);
    }
    const timestampUs = Math.round((start / targetSr) * 1_000_000);
    const audioData = new AudioDataCtor({
      format: 'f32-planar',
      sampleRate: targetSr,
      numberOfFrames: count,
      numberOfChannels: numChannels,
      timestamp: timestampUs,
      data: planar,
    });
    encoder.encode(audioData);
    audioData.close();
  }

  await encoder.flush();
  encoder.close();

  if (encoderErr) {
    throw encoderErr;
  }
  if (opusPackets.length === 0) {
    throw new Error('WebCodecs AudioEncoder no produjo paquetes Opus válidos.');
  }

  // Mux into genuine OggS container
  const serialNumber = (Date.now() ^ 0x56464f50) >>> 0;
  const preSkip = 312;
  const pages: Uint8Array[] = [];

  // Page 0: OpusHead (BOS = 0x02)
  pages.push(
    buildOggPage({
      packets: [buildOpusHeadPacket(numChannels, preSkip, inputSampleRate)],
      headerType: 0x02,
      granulePosition: 0,
      serialNumber,
      pageSequence: 0,
    }),
  );

  // Page 1: OpusTags
  const { packet: tagsPkt, tagsWritten } = buildOpusTagsPacket(options.metadata);
  pages.push(
    buildOggPage({
      packets: [tagsPkt],
      headerType: 0x00,
      granulePosition: 0,
      serialNumber,
      pageSequence: 1,
    }),
  );

  // Audio pages: pack up to 25 packets (~0.5 s) per page for compact streaming overhead
  let seq = 2;
  let granule = preSkip;
  const packetsPerPage = 25;
  const finalGranuleTarget = totalSamples + preSkip;

  for (let i = 0; i < opusPackets.length; i += packetsPerPage) {
    const slice = opusPackets.slice(i, i + packetsPerPage);
    const isLast = i + packetsPerPage >= opusPackets.length;
    for (const p of slice) granule += p.samples;
    const pageGranule = isLast ? Math.min(granule, finalGranuleTarget) : granule;
    pages.push(
      buildOggPage({
        packets: slice.map((p) => p.data),
        headerType: isLast ? 0x04 : 0x00,
        granulePosition: pageGranule,
        serialNumber,
        pageSequence: seq++,
      }),
    );
  }

  let totalBytes = 0;
  for (const p of pages) totalBytes += p.byteLength;
  const bytes = new Uint8Array(totalBytes);
  let writePos = 0;
  for (const p of pages) {
    bytes.set(p, writePos);
    writePos += p.byteLength;
  }

  const rms = Math.sqrt(sumSq / Math.max(1, totalSamples * numChannels));

  return {
    bytes,
    blob: new Blob([bytes], { type: 'audio/ogg;codecs=opus' }),
    mimeType: 'audio/ogg',
    extension: 'ogg',
    sampleRate: targetSr,
    channels: numChannels,
    sampleCount: totalSamples * numChannels,
    durationSec: totalSamples / targetSr,
    bitrateKbps: options.bitrateKbps,
    peakDb: linearToDb(peak),
    rmsDb: linearToDb(rms),
    metadataTagsWritten: tagsWritten,
  };
}
