/**
 * Honest MP3 Runtime Encoder Probe & Optional WebCodecs MP3 Encoder.
 *
 * Strictly zero simulation: NEVER renames WAV or other formats as `.mp3`.
 * Probes genuine WebCodecs `mp3` encoding support at runtime. When unavailable
 * (the common case in browsers without an MP3 WebCodecs encoder), cleanly marks
 * MP3 as `No disponible (sin codificador MP3 real compatible)` and refuses to encode.
 */

import { linearToDb } from '../../types';
import type { ExportBitrateKbps, ExportMetadataFields } from '../exportTypes';
import type { EncodedAudioPayload } from './wavEncoder';

interface WebCodecsMp3Config {
  codec: string;
  sampleRate: number;
  numberOfChannels: number;
  bitrate: number;
}

interface WebCodecsEncodedChunk {
  readonly byteLength: number;
  copyTo(dest: BufferSource): void;
}

interface WebCodecsAudioEncoderLike {
  configure(config: WebCodecsMp3Config): void;
  encode(data: unknown): void;
  flush(): Promise<void>;
  close(): void;
}

interface WebCodecsAudioEncoderCtor {
  new (init: {
    output: (chunk: WebCodecsEncodedChunk) => void;
    error: (err: DOMException) => void;
  }): WebCodecsAudioEncoderLike;
  isConfigSupported(
    config: WebCodecsMp3Config,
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

function encodeSynchsafe32(n: number): [number, number, number, number] {
  return [
    (n >> 21) & 0x7f,
    (n >> 14) & 0x7f,
    (n >> 7) & 0x7f,
    n & 0x7f,
  ];
}

function buildId3v23Tag(metadata?: ExportMetadataFields): {
  bytes: Uint8Array;
  tagsWritten: string[];
} {
  const enc = new TextEncoder();
  const frames: Uint8Array[] = [];
  const tagsWritten: string[] = [];

  const pushTextFrame = (id: string, val?: string) => {
    const clean = (val ?? '').trim();
    if (!clean) return;
    const textBytes = enc.encode(clean);
    const payloadLen = 1 + textBytes.length; // encoding byte 0x03 (UTF-8) + text
    const frame = new Uint8Array(10 + payloadLen);
    const view = new DataView(frame.buffer);
    for (let i = 0; i < 4; i++) frame[i] = id.charCodeAt(i);
    view.setUint32(4, payloadLen, false);
    frame[10] = 0x03; // UTF-8
    frame.set(textBytes, 11);
    frames.push(frame);
    tagsWritten.push(id);
  };

  pushTextFrame('TIT2', metadata?.title);
  pushTextFrame('TPE1', metadata?.artist);
  pushTextFrame('TALB', metadata?.project);
  pushTextFrame('TSSE', metadata?.encoder || 'VoiceForge Studio');
  pushTextFrame('TDRC', metadata?.date || new Date().toISOString().slice(0, 10));

  if (frames.length === 0) {
    return { bytes: new Uint8Array(0), tagsWritten: [] };
  }

  let bodySize = 0;
  for (const f of frames) bodySize += f.byteLength;
  const tag = new Uint8Array(10 + bodySize);
  tag[0] = 0x49; // 'I'
  tag[1] = 0x44; // 'D'
  tag[2] = 0x33; // '3'
  tag[3] = 0x04; // ID3v2.4 (native UTF-8 encoding 0x03)
  tag[4] = 0x00;
  tag[5] = 0x00;
  const ss = encodeSynchsafe32(bodySize);
  tag[6] = ss[0];
  tag[7] = ss[1];
  tag[8] = ss[2];
  tag[9] = ss[3];

  let pos = 10;
  for (const f of frames) {
    tag.set(f, pos);
    pos += f.byteLength;
  }

  return { bytes: tag, tagsWritten };
}

/**
 * Probes whether a genuine MP3 encoder is supported by the runtime.
 */
export async function probeMp3Support(): Promise<{
  available: boolean;
  reason: string;
}> {
  const { AudioEncoderCtor, AudioDataCtor } = getWebCodecsConstructors();
  if (!AudioEncoderCtor || !AudioDataCtor) {
    return {
      available: false,
      reason: 'No disponible (sin codificador MP3 real compatible)',
    };
  }
  try {
    const res = await AudioEncoderCtor.isConfigSupported({
      codec: 'mp3',
      sampleRate: 44100,
      numberOfChannels: 2,
      bitrate: 192000,
    });
    if (res?.supported) {
      return {
        available: true,
        reason: 'Disponible vía WebCodecs MPEG Layer III (ID3v2.4)',
      };
    }
    return {
      available: false,
      reason: 'No disponible (sin codificador MP3 real compatible)',
    };
  } catch {
    return {
      available: false,
      reason: 'No disponible (sin codificador MP3 real compatible)',
    };
  }
}

export async function encodeMp3File(
  inputChannels: readonly Float32Array[],
  sampleRate: number,
  options: {
    bitrateKbps: ExportBitrateKbps;
    metadata?: ExportMetadataFields;
  },
): Promise<EncodedAudioPayload> {
  const probe = await probeMp3Support();
  if (!probe.available) {
    throw new Error(
      'MP3 no disponible (sin codificador MP3 real compatible). VoiceForge Studio nunca simula formatos no implementados.',
    );
  }

  const { AudioEncoderCtor, AudioDataCtor } = getWebCodecsConstructors();
  if (!AudioEncoderCtor || !AudioDataCtor) {
    throw new Error('No disponible (sin codificador MP3 real compatible).');
  }

  const numChannels = Math.max(1, Math.min(2, inputChannels.length));
  const totalSamples = inputChannels[0]?.length ?? 0;
  if (totalSamples === 0) {
    throw new Error('No hay muestras PCM para codificar a MP3.');
  }

  let peak = 0;
  let sumSq = 0;
  for (let ch = 0; ch < numChannels; ch++) {
    const d = inputChannels[ch];
    for (let i = 0; i < totalSamples; i++) {
      const s = Number.isFinite(d[i]) ? d[i] : 0;
      const a = Math.abs(s);
      if (a > peak) peak = a;
      sumSq += s * s;
    }
  }

  const mp3Frames: Uint8Array[] = [];
  let encoderErr: Error | null = null;
  const encoder = new AudioEncoderCtor({
    output: (chunk) => {
      const buf = new Uint8Array(chunk.byteLength);
      chunk.copyTo(buf);
      if (buf.byteLength > 0) mp3Frames.push(buf);
    },
    error: (err) => {
      encoderErr = new Error(err?.message || 'Error en WebCodecs MP3.');
    },
  });

  encoder.configure({
    codec: 'mp3',
    sampleRate,
    numberOfChannels: numChannels,
    bitrate: options.bitrateKbps * 1000,
  });

  const frameSize = 1152;
  for (let start = 0; start < totalSamples; start += frameSize) {
    if (encoderErr) break;
    const count = Math.min(frameSize, totalSamples - start);
    const planar = new Float32Array(count * numChannels);
    for (let ch = 0; ch < numChannels; ch++) {
      planar.set(inputChannels[ch].subarray(start, start + count), ch * count);
    }
    const audioData = new AudioDataCtor({
      format: 'f32-planar',
      sampleRate,
      numberOfFrames: count,
      numberOfChannels: numChannels,
      timestamp: Math.round((start / sampleRate) * 1_000_000),
      data: planar,
    });
    encoder.encode(audioData);
    audioData.close();
  }

  await encoder.flush();
  encoder.close();

  if (encoderErr) throw encoderErr;
  if (mp3Frames.length === 0) {
    throw new Error('El codificador MP3 no produjo tramas MPEG válidas.');
  }

  const { bytes: id3, tagsWritten } = buildId3v23Tag(options.metadata);
  let totalBytes = id3.byteLength;
  for (const f of mp3Frames) totalBytes += f.byteLength;
  const bytes = new Uint8Array(totalBytes);
  bytes.set(id3, 0);
  let pos = id3.byteLength;
  for (const f of mp3Frames) {
    bytes.set(f, pos);
    pos += f.byteLength;
  }

  const rms = Math.sqrt(sumSq / Math.max(1, totalSamples * numChannels));
  return {
    bytes,
    blob: new Blob([bytes], { type: 'audio/mpeg' }),
    mimeType: 'audio/mpeg',
    extension: 'mp3',
    sampleRate,
    channels: numChannels,
    sampleCount: totalSamples * numChannels,
    durationSec: totalSamples / sampleRate,
    bitrateKbps: options.bitrateKbps,
    peakDb: linearToDb(peak),
    rmsDb: linearToDb(rms),
    metadataTagsWritten: tagsWritten,
  };
}
