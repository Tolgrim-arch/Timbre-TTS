/**
 * Real AAC-LC / M4A Encoder using WebCodecs `AudioEncoder` (`mp4a.40.2`) +
 * genuine ISO BMFF (`.m4a`) Container Muxer (`ftyp`, `moov`, `mvhd`, `trak`,
 * `tkhd`, `mdia`, `mdhd`, `hdlr`, `minf`, `smhd`, `dinf`, `stbl`/`stsd`/`mp4a`/
 * `esds`/`stts`/`stsc`/`stsz`/`stco`, `udta/meta/ilst`, and `mdat`).
 *
 * Strictly zero simulation: if WebCodecs AAC encoding is unavailable in the
 * current browser runtime, reports `available: false` honestly.
 */

import { linearToDb } from '../../types';
import type { ExportBitrateKbps, ExportMetadataFields } from '../exportTypes';
import type { EncodedAudioPayload } from './wavEncoder';

interface WebCodecsAacEncoderConfig {
  codec: string;
  sampleRate: number;
  numberOfChannels: number;
  bitrate?: number;
  aac?: { format: 'aac' | 'adts' };
}

interface WebCodecsEncodedChunk {
  readonly byteLength: number;
  readonly duration?: number | null;
  readonly timestamp: number;
  copyTo(dest: BufferSource): void;
}

interface WebCodecsOutputMetadata {
  decoderConfig?: {
    description?: BufferSource;
  };
}

interface WebCodecsAudioEncoderLike {
  configure(config: WebCodecsAacEncoderConfig): void;
  encode(data: unknown): void;
  flush(): Promise<void>;
  close(): void;
}

interface WebCodecsAudioEncoderCtor {
  new (init: {
    output: (
      chunk: WebCodecsEncodedChunk,
      metadata?: WebCodecsOutputMetadata,
    ) => void;
    error: (err: DOMException) => void;
  }): WebCodecsAudioEncoderLike;
  isConfigSupported(
    config: WebCodecsAacEncoderConfig,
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

const AAC_SAMPLE_RATE_INDICES: Record<number, number> = {
  96000: 0,
  88200: 1,
  64000: 2,
  48000: 3,
  44100: 4,
  32000: 5,
  24000: 6,
  22050: 7,
  16000: 8,
  12000: 9,
  11025: 10,
  8000: 11,
};

function buildDefaultAudioSpecificConfig(
  sampleRate: number,
  channels: number,
): Uint8Array {
  // AudioObjectType = 2 (AAC-LC), 5 bits
  const objectType = 2;
  const freqIdx = AAC_SAMPLE_RATE_INDICES[sampleRate] ?? 3; // fallback 48kHz
  const chCfg = Math.max(1, Math.min(2, channels));
  const b0 = ((objectType << 3) | (freqIdx >> 1)) & 0xff;
  const b1 = (((freqIdx & 0x01) << 7) | (chCfg << 3)) & 0xff;
  return new Uint8Array([b0, b1]);
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  let len = 0;
  for (const p of parts) len += p.byteLength;
  const out = new Uint8Array(len);
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.byteLength;
  }
  return out;
}

function makeBox(type: string, ...payloads: Uint8Array[]): Uint8Array {
  let payloadLen = 0;
  for (const p of payloads) payloadLen += p.byteLength;
  const total = 8 + payloadLen;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, total, false);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i) & 0xff;
  let pos = 8;
  for (const p of payloads) {
    out.set(p, pos);
    pos += p.byteLength;
  }
  return out;
}

function makeFullBox(
  type: string,
  version: number,
  flags: number,
  ...payloads: Uint8Array[]
): Uint8Array {
  const vf = new Uint8Array(4);
  vf[0] = version & 0xff;
  vf[1] = (flags >> 16) & 0xff;
  vf[2] = (flags >> 8) & 0xff;
  vf[3] = flags & 0xff;
  return makeBox(type, vf, ...payloads);
}

function makeEsdsBox(
  audioSpecificConfig: Uint8Array,
  bitrateBps: number,
): Uint8Array {
  const ascLen = audioSpecificConfig.byteLength;
  // DecoderSpecificInfo (tag 0x05)
  const decSpec = new Uint8Array(2 + ascLen);
  decSpec[0] = 0x05;
  decSpec[1] = ascLen & 0x7f;
  decSpec.set(audioSpecificConfig, 2);

  // DecoderConfigDescriptor (tag 0x04)
  const decCfgBody = new Uint8Array(13 + decSpec.byteLength);
  const decView = new DataView(decCfgBody.buffer);
  decCfgBody[0] = 0x40; // MPEG-4 Audio
  decCfgBody[1] = 0x15; // AudioStream (5 << 2 | 1)
  decCfgBody[2] = 0x00; // bufferSizeDB 24-bit
  decCfgBody[3] = 0x18;
  decCfgBody[4] = 0x00;
  decView.setUint32(5, bitrateBps, false); // maxBitrate
  decView.setUint32(9, bitrateBps, false); // avgBitrate
  decCfgBody.set(decSpec, 13);

  const decCfg = new Uint8Array(2 + decCfgBody.byteLength);
  decCfg[0] = 0x04;
  decCfg[1] = decCfgBody.byteLength & 0x7f;
  decCfg.set(decCfgBody, 2);

  // SLConfigDescriptor (tag 0x06)
  const slCfg = new Uint8Array([0x06, 0x01, 0x02]);

  // ES_Descriptor (tag 0x03)
  const esBodyLen = 3 + decCfg.byteLength + slCfg.byteLength;
  const esDesc = new Uint8Array(2 + esBodyLen);
  esDesc[0] = 0x03;
  esDesc[1] = esBodyLen & 0x7f;
  esDesc[2] = 0x00; // ES_ID
  esDesc[3] = 0x01;
  esDesc[4] = 0x00; // flags
  esDesc.set(decCfg, 5);
  esDesc.set(slCfg, 5 + decCfg.byteLength);

  return makeFullBox('esds', 0, 0, esDesc);
}

function makeIlstTextAtom(atomType: string, value: string): Uint8Array {
  const utf8 = new TextEncoder().encode(value);
  const dataHeader = new Uint8Array(8);
  dataHeader[3] = 1; // type 1 = UTF-8 string
  const dataBox = makeBox('data', dataHeader, utf8);
  return makeBox(atomType, dataBox);
}

function buildUdtaMetaBox(metadata?: ExportMetadataFields): {
  box: Uint8Array | null;
  tagsWritten: string[];
} {
  const atoms: Uint8Array[] = [];
  const tagsWritten: string[] = [];
  const add = (atomType: string, tagName: string, val?: string) => {
    const clean = (val ?? '').trim();
    if (clean.length > 0) {
      atoms.push(makeIlstTextAtom(atomType, clean));
      tagsWritten.push(tagName);
    }
  };
  add('\xA9nam', '©nam', metadata?.title);
  add('\xA9ART', '©ART', metadata?.artist);
  add('\xA9alb', '©alb', metadata?.project);
  add('\xA9cmt', '©cmt', metadata?.comment);
  add('\xA9day', '©day', metadata?.date || new Date().toISOString().slice(0, 10));
  add('\xA9too', '©too', metadata?.encoder || 'VoiceForge Studio');

  if (atoms.length === 0) return { box: null, tagsWritten: [] };

  const hdlrPayload = new Uint8Array(21);
  // pre_defined(4) + handler_type('mdir') + reserved('appl', 0, 0) + name(0)
  hdlrPayload.set([0x6d, 0x64, 0x69, 0x72], 4); // 'mdir'
  hdlrPayload.set([0x61, 0x70, 0x70, 0x6c], 8); // 'appl'
  const hdlr = makeFullBox('hdlr', 0, 0, hdlrPayload);
  const ilst = makeBox('ilst', ...atoms);
  const meta = makeFullBox('meta', 0, 0, hdlr, ilst);
  return { box: makeBox('udta', meta), tagsWritten };
}

function buildM4aContainer(params: {
  aacFrames: Uint8Array[];
  sampleRate: number;
  channels: number;
  bitrateBps: number;
  audioSpecificConfig: Uint8Array;
  metadata?: ExportMetadataFields;
}): { bytes: Uint8Array; tagsWritten: string[] } {
  const { aacFrames, sampleRate, channels, bitrateBps, audioSpecificConfig } =
    params;
  const samplesPerFrame = 1024;
  const totalDurationTicks = aacFrames.length * samplesPerFrame;

  // ftyp box ('M4A ', 0, 'M4A ', 'mp42', 'isom')
  const ftypPayload = new Uint8Array(20);
  const enc = new TextEncoder();
  ftypPayload.set(enc.encode('M4A '), 0);
  // minor version 0 at 4..7
  ftypPayload.set(enc.encode('M4A '), 8);
  ftypPayload.set(enc.encode('mp42'), 12);
  ftypPayload.set(enc.encode('isom'), 16);
  const ftyp = makeBox('ftyp', ftypPayload);

  // mvhd
  const mvhdPayload = new Uint8Array(96);
  const mvhdView = new DataView(mvhdPayload.buffer);
  mvhdView.setUint32(8, sampleRate, false); // timescale
  mvhdView.setUint32(12, totalDurationTicks, false); // duration
  mvhdView.setUint32(16, 0x00010000, false); // rate 1.0
  mvhdView.setUint16(20, 0x0100, false); // volume 1.0
  // identity matrix at offset 32..68
  mvhdView.setUint32(32, 0x00010000, false);
  mvhdView.setUint32(48, 0x00010000, false);
  mvhdView.setUint32(64, 0x40000000, false);
  mvhdView.setUint32(92, 2, false); // next_track_ID
  const mvhd = makeFullBox('mvhd', 0, 0, mvhdPayload);

  // tkhd
  const tkhdPayload = new Uint8Array(80);
  const tkhdView = new DataView(tkhdPayload.buffer);
  tkhdView.setUint32(8, 1, false); // track_ID
  tkhdView.setUint32(16, totalDurationTicks, false); // duration
  tkhdView.setUint16(32, 0x0100, false); // volume 1.0
  tkhdView.setUint32(36, 0x00010000, false);
  tkhdView.setUint32(52, 0x00010000, false);
  tkhdView.setUint32(68, 0x40000000, false);
  const tkhd = makeFullBox('tkhd', 0, 3, tkhdPayload);

  // mdhd
  const mdhdPayload = new Uint8Array(20);
  const mdhdView = new DataView(mdhdPayload.buffer);
  mdhdView.setUint32(8, sampleRate, false);
  mdhdView.setUint32(12, totalDurationTicks, false);
  mdhdView.setUint16(16, 0x55c4, false); // undetermined ISO-639-2 language
  const mdhd = makeFullBox('mdhd', 0, 0, mdhdPayload);

  // hdlr (soun)
  const hdlrName = enc.encode('SoundHandler\0');
  const hdlrPayload = new Uint8Array(20 + hdlrName.length);
  hdlrPayload.set(enc.encode('soun'), 4);
  hdlrPayload.set(hdlrName, 20);
  const hdlr = makeFullBox('hdlr', 0, 0, hdlrPayload);

  // smhd
  const smhd = makeFullBox('smhd', 0, 0, new Uint8Array(4));

  // dinf -> dref -> url
  const urlBox = makeFullBox('url ', 0, 1);
  const drefCount = new Uint8Array(4);
  new DataView(drefCount.buffer).setUint32(0, 1, false);
  const dref = makeFullBox('dref', 0, 0, drefCount, urlBox);
  const dinf = makeBox('dinf', dref);

  // stsd -> mp4a -> esds
  const mp4aHeader = new Uint8Array(28);
  const mp4aView = new DataView(mp4aHeader.buffer);
  mp4aView.setUint16(6, 1, false); // data_reference_index
  mp4aView.setUint16(16, channels, false);
  mp4aView.setUint16(18, 16, false); // sampleSize
  mp4aView.setUint32(24, (sampleRate << 16) >>> 0, false);
  const esds = makeEsdsBox(audioSpecificConfig, bitrateBps);
  const mp4a = makeBox('mp4a', mp4aHeader, esds);
  const stsdCount = new Uint8Array(4);
  new DataView(stsdCount.buffer).setUint32(0, 1, false);
  const stsd = makeFullBox('stsd', 0, 0, stsdCount, mp4a);

  // stts (1 entry: sample_count = N, sample_delta = 1024)
  const sttsPayload = new Uint8Array(12);
  const sttsView = new DataView(sttsPayload.buffer);
  sttsView.setUint32(0, 1, false);
  sttsView.setUint32(4, aacFrames.length, false);
  sttsView.setUint32(8, samplesPerFrame, false);
  const stts = makeFullBox('stts', 0, 0, sttsPayload);

  // stsc (1 entry: first_chunk=1, samples_per_chunk=N, sdi=1)
  const stscPayload = new Uint8Array(16);
  const stscView = new DataView(stscPayload.buffer);
  stscView.setUint32(0, 1, false);
  stscView.setUint32(4, 1, false);
  stscView.setUint32(8, aacFrames.length, false);
  stscView.setUint32(12, 1, false);
  const stsc = makeFullBox('stsc', 0, 0, stscPayload);

  // stsz (exact size of every AAC access unit)
  const stszPayload = new Uint8Array(8 + aacFrames.length * 4);
  const stszView = new DataView(stszPayload.buffer);
  stszView.setUint32(0, 0, false);
  stszView.setUint32(4, aacFrames.length, false);
  for (let i = 0; i < aacFrames.length; i++) {
    stszView.setUint32(8 + i * 4, aacFrames[i].byteLength, false);
  }
  const stsz = makeFullBox('stsz', 0, 0, stszPayload);

  // Build stco with placeholder offset, compute moov length, then patch exact mdat payload offset!
  const makeMoovWithOffset = (mdatPayloadOffset: number) => {
    const stcoPayload = new Uint8Array(8);
    const stcoView = new DataView(stcoPayload.buffer);
    stcoView.setUint32(0, 1, false);
    stcoView.setUint32(4, mdatPayloadOffset, false);
    const stco = makeFullBox('stco', 0, 0, stcoPayload);
    const stbl = makeBox('stbl', stsd, stts, stsc, stsz, stco);
    const minf = makeBox('minf', smhd, dinf, stbl);
    const mdia = makeBox('mdia', mdhd, hdlr, minf);
    const trak = makeBox('trak', tkhd, mdia);
    return udta.box
      ? makeBox('moov', mvhd, trak, udta.box)
      : makeBox('moov', mvhd, trak);
  };

  const udta = buildUdtaMetaBox(params.metadata);
  const moovDry = makeMoovWithOffset(0);
  const mdatPayloadOffset = ftyp.byteLength + moovDry.byteLength + 8;
  const moov = makeMoovWithOffset(mdatPayloadOffset);
  const mdat = makeBox('mdat', concatBytes(aacFrames));

  return {
    bytes: concatBytes([ftyp, moov, mdat]),
    tagsWritten: udta.tagsWritten,
  };
}

/**
 * Probes genuine browser WebCodecs AAC-LC (`mp4a.40.2`) encoding capability.
 */
export async function probeAacM4aSupport(): Promise<{
  available: boolean;
  reason: string;
}> {
  const { AudioEncoderCtor, AudioDataCtor } = getWebCodecsConstructors();
  if (!AudioEncoderCtor || !AudioDataCtor) {
    return {
      available: false,
      reason: 'No disponible en este navegador (requiere WebCodecs AAC)',
    };
  }
  try {
    const res = await AudioEncoderCtor.isConfigSupported({
      codec: 'mp4a.40.2',
      sampleRate: 48000,
      numberOfChannels: 2,
      bitrate: 192000,
    });
    if (res?.supported) {
      return {
        available: true,
        reason: 'Disponible vía WebCodecs AAC-LC (contenedor ISO BMFF .m4a)',
      };
    }
    return {
      available: false,
      reason: 'No disponible en este navegador (requiere WebCodecs AAC)',
    };
  } catch {
    return {
      available: false,
      reason: 'No disponible en este navegador (requiere WebCodecs AAC)',
    };
  }
}

/**
 * Encodes Float32 PCM channels into a genuine ISO BMFF `.m4a` AAC-LC file
 * using WebCodecs `AudioEncoder`.
 */
export async function encodeAacM4aFile(
  inputChannels: readonly Float32Array[],
  sampleRate: number,
  options: {
    bitrateKbps: ExportBitrateKbps;
    metadata?: ExportMetadataFields;
  },
): Promise<EncodedAudioPayload> {
  const { AudioEncoderCtor, AudioDataCtor } = getWebCodecsConstructors();
  if (!AudioEncoderCtor || !AudioDataCtor) {
    throw new Error(
      'AAC / M4A no disponible en este navegador (requiere WebCodecs AAC).',
    );
  }

  const numChannels = Math.max(1, Math.min(2, inputChannels.length));
  const totalSamples = inputChannels[0]?.length ?? 0;
  if (totalSamples === 0) {
    throw new Error('No hay muestras PCM para codificar a AAC/M4A.');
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

  const bitrateBps = options.bitrateKbps * 1000;
  const config: WebCodecsAacEncoderConfig = {
    codec: 'mp4a.40.2',
    sampleRate,
    numberOfChannels: numChannels,
    bitrate: bitrateBps,
    aac: { format: 'aac' },
  };
  const support = await AudioEncoderCtor.isConfigSupported(config);
  if (!support?.supported) {
    throw new Error(
      'La configuración AAC/M4A seleccionada no está soportada por WebCodecs en este navegador.',
    );
  }

  const aacFrames: Uint8Array[] = [];
  let audioSpecificConfig: Uint8Array | null = null;
  let encoderErr: Error | null = null;

  const encoder = new AudioEncoderCtor({
    output: (chunk, metadata) => {
      if (!audioSpecificConfig && metadata?.decoderConfig?.description) {
        const desc = metadata.decoderConfig.description;
        if (desc instanceof ArrayBuffer) {
          audioSpecificConfig = new Uint8Array(desc.slice(0));
        } else if (ArrayBuffer.isView(desc)) {
          const viewBytes = new Uint8Array(
            desc.buffer,
            desc.byteOffset,
            desc.byteLength,
          );
          const copied = new Uint8Array(viewBytes.byteLength);
          copied.set(viewBytes);
          audioSpecificConfig = copied;
        }
      }
      const frame = new Uint8Array(chunk.byteLength);
      chunk.copyTo(frame);
      if (frame.byteLength > 0) aacFrames.push(frame);
    },
    error: (err) => {
      encoderErr = new Error(err?.message || 'Error en WebCodecs AudioEncoder (AAC).');
    },
  });

  encoder.configure(config);

  const chunkFrames = 1024;
  for (let start = 0; start < totalSamples; start += chunkFrames) {
    if (encoderErr) break;
    const count = Math.min(chunkFrames, totalSamples - start);
    const planar = new Float32Array(count * numChannels);
    for (let ch = 0; ch < numChannels; ch++) {
      planar.set(inputChannels[ch].subarray(start, start + count), ch * count);
    }
    const timestampUs = Math.round((start / sampleRate) * 1_000_000);
    const data = new AudioDataCtor({
      format: 'f32-planar',
      sampleRate,
      numberOfFrames: count,
      numberOfChannels: numChannels,
      timestamp: timestampUs,
      data: planar,
    });
    encoder.encode(data);
    data.close();
  }

  await encoder.flush();
  encoder.close();

  if (encoderErr) throw encoderErr;
  if (aacFrames.length === 0) {
    throw new Error('WebCodecs AudioEncoder no produjo tramas AAC válidas.');
  }

  const asc =
    audioSpecificConfig ?? buildDefaultAudioSpecificConfig(sampleRate, numChannels);
  const { bytes, tagsWritten } = buildM4aContainer({
    aacFrames,
    sampleRate,
    channels: numChannels,
    bitrateBps,
    audioSpecificConfig: asc,
    metadata: options.metadata,
  });

  const rms = Math.sqrt(sumSq / Math.max(1, totalSamples * numChannels));

  return {
    bytes,
    blob: new Blob([bytes as BlobPart], { type: 'audio/mp4' }),
    mimeType: 'audio/mp4',
    extension: 'm4a',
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
