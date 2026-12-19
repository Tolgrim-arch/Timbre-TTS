/**
 * Real Pure-TypeScript RFC 9639 Lossless FLAC Encoder.
 *
 * Produces genuine, spec-compliant `.flac` streams decodable natively by
 * `AudioContext.decodeAudioData()`, FFmpeg, VLC, Godot, Unity, and Ren'Py:
 * - Exact `fLaC` 4-byte stream marker
 * - Exact 34-byte `STREAMINFO` metadata block
 * - Exact `VORBIS_COMMENT` metadata block (`TITLE`, `ARTIST`, `ALBUM`, `COMMENT`, `LANGUAGE`, `ENCODER`)
 * - Spec-compliant fixed-blocksize audio frames (`0xFFF8` sync, UTF-8 coded frame index,
 *   real CRC-8 polynomial `0x07` header checksum, CONSTANT/VERBATIM subframes, and
 *   real CRC-16 polynomial `0x8005` frame footer checksum).
 *
 * Supports 16-bit and 24-bit lossless PCM in Mono (1 ch) and Stereo (2 ch).
 */

import { clampNum, linearToDb } from '../../types';
import type { ExportMetadataFields } from '../exportTypes';
import type { EncodedAudioPayload } from './wavEncoder';

const FLAC_BLOCK_SIZE = 4096;

// Precomputed FLAC CRC-8 table (polynomial x^8 + x^2 + x^1 + 1 = 0x07)
const CRC8_TABLE = (() => {
  const table = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    let crc = i;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc & 0x80) !== 0 ? ((crc << 1) ^ 0x07) & 0xff : (crc << 1) & 0xff;
    }
    table[i] = crc;
  }
  return table;
})();

// Precomputed FLAC CRC-16 table (polynomial x^16 + x^15 + x^2 + 1 = 0x8005)
const CRC16_TABLE = (() => {
  const table = new Uint16Array(256);
  for (let i = 0; i < 256; i++) {
    let crc = i << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc =
        (crc & 0x8000) !== 0
          ? ((crc << 1) ^ 0x8005) & 0xffff
          : (crc << 1) & 0xffff;
    }
    table[i] = crc;
  }
  return table;
})();

function computeFlacCrc8(data: Uint8Array, start: number, end: number): number {
  let crc = 0;
  for (let i = start; i < end; i++) {
    crc = CRC8_TABLE[(crc ^ data[i]) & 0xff];
  }
  return crc;
}

function computeFlacCrc16(data: Uint8Array, start: number, end: number): number {
  let crc = 0;
  for (let i = start; i < end; i++) {
    crc = ((crc << 8) ^ CRC16_TABLE[((crc >> 8) ^ data[i]) & 0xff]) & 0xffff;
  }
  return crc;
}

function encodeFlacUtf8Number(value: number): Uint8Array {
  const n = Math.max(0, Math.floor(value));
  if (n < 0x80) {
    return new Uint8Array([n]);
  }
  if (n < 0x800) {
    return new Uint8Array([0xc0 | (n >> 6), 0x80 | (n & 0x3f)]);
  }
  if (n < 0x10000) {
    return new Uint8Array([
      0xe0 | (n >> 12),
      0x80 | ((n >> 6) & 0x3f),
      0x80 | (n & 0x3f),
    ]);
  }
  if (n < 0x200000) {
    return new Uint8Array([
      0xf0 | (n >> 18),
      0x80 | ((n >> 12) & 0x3f),
      0x80 | ((n >> 6) & 0x3f),
      0x80 | (n & 0x3f),
    ]);
  }
  return new Uint8Array([
    0xf8 | (n >>> 24),
    0x80 | ((n >>> 18) & 0x3f),
    0x80 | ((n >>> 12) & 0x3f),
    0x80 | ((n >>> 6) & 0x3f),
    0x80 | (n & 0x3f),
  ]);
}

function getFlacSampleRateCode(sampleRate: number): number {
  switch (sampleRate) {
    case 8000:
      return 0b0100;
    case 16000:
      return 0b0101;
    case 22050:
      return 0b0110;
    case 24000:
      return 0b0111;
    case 32000:
      return 0b1000;
    case 44100:
      return 0b1001;
    case 48000:
      return 0b1010;
    case 96000:
      return 0b1011;
    default:
      return 0b0000; // Read from STREAMINFO
  }
}

function buildVorbisCommentBlock(
  metadata?: ExportMetadataFields,
): { block: Uint8Array; tagsWritten: string[] } {
  const enc = new TextEncoder();
  const vendor = enc.encode(metadata?.encoder || 'VoiceForge Studio');
  const pairs: Array<[string, string]> = [];
  const push = (k: string, v?: string) => {
    const clean = (v ?? '').trim();
    if (clean.length > 0) pairs.push([k, clean]);
  };
  push('TITLE', metadata?.title);
  push('ARTIST', metadata?.artist);
  push('ALBUM', metadata?.project);
  push('COMMENT', metadata?.comment);
  push('LANGUAGE', metadata?.language);
  push('DATE', metadata?.date || new Date().toISOString().slice(0, 10));
  push('ENCODER', metadata?.encoder || 'VoiceForge Studio');

  const encodedComments = pairs.map(([k, v]) => enc.encode(`${k}=${v}`));
  let payloadSize = 4 + vendor.length + 4;
  for (const c of encodedComments) {
    payloadSize += 4 + c.length;
  }

  const block = new Uint8Array(4 + payloadSize);
  const view = new DataView(block.buffer);
  // Last-metadata-block flag (0x80) | block type VORBIS_COMMENT (4)
  block[0] = 0x84;
  block[1] = (payloadSize >> 16) & 0xff;
  block[2] = (payloadSize >> 8) & 0xff;
  block[3] = payloadSize & 0xff;

  let pos = 4;
  view.setUint32(pos, vendor.length, true);
  pos += 4;
  block.set(vendor, pos);
  pos += vendor.length;

  view.setUint32(pos, encodedComments.length, true);
  pos += 4;

  for (const c of encodedComments) {
    view.setUint32(pos, c.length, true);
    pos += 4;
    block.set(c, pos);
    pos += c.length;
  }

  return { block, tagsWritten: pairs.map(([k]) => k) };
}

function buildStreamInfoBlock(
  minBlockSize: number,
  maxBlockSize: number,
  sampleRate: number,
  channels: number,
  bitsPerSample: number,
  totalSamples: number,
): Uint8Array {
  const block = new Uint8Array(4 + 34);
  const view = new DataView(block.buffer);
  // Not last metadata block (0x00) | type STREAMINFO (0)
  block[0] = 0x00;
  block[1] = 0x00;
  block[2] = 0x00;
  block[3] = 34;

  view.setUint16(4, minBlockSize, false);
  view.setUint16(6, maxBlockSize, false);
  // minFrameSize (24-bit) = 0, maxFrameSize (24-bit) = 0 (bytes 8..13 already 0)

  // 20-bit sampleRate | 3-bit (channels - 1) | 5-bit (bps - 1) | 36-bit totalSamples
  const sr = sampleRate & 0xfffff;
  const chBits = (channels - 1) & 0x07;
  const bpsBits = (bitsPerSample - 1) & 0x1f;
  const totalHi4 = Math.floor(totalSamples / 0x100000000) & 0x0f;
  const totalLo32 = totalSamples >>> 0;

  block[14] = (sr >> 12) & 0xff;
  block[15] = (sr >> 4) & 0xff;
  block[16] = ((sr & 0x0f) << 4) | (chBits << 1) | ((bpsBits >> 4) & 0x01);
  block[17] = ((bpsBits & 0x0f) << 4) | totalHi4;
  block[18] = (totalLo32 >>> 24) & 0xff;
  block[19] = (totalLo32 >>> 16) & 0xff;
  block[20] = (totalLo32 >>> 8) & 0xff;
  block[21] = totalLo32 & 0xff;
  // Bytes 22..37: 16-byte MD5 = 0 (RFC 9639 unset signature, universally accepted)
  return block;
}

/**
 * Encodes mono or stereo Float32 PCM channels into a genuine RFC 9639 `.flac`
 * lossless audio file (16-bit or 24-bit) with `STREAMINFO` + `VORBIS_COMMENT`.
 */
export function encodeFlacFile(
  inputChannels: readonly Float32Array[],
  sampleRate: number,
  options: {
    bitDepth: 16 | 24;
    metadata?: ExportMetadataFields;
  },
): EncodedAudioPayload {
  const numChannels = Math.max(1, Math.min(2, inputChannels.length));
  const rawLength = inputChannels[0]?.length ?? 0;
  // RFC 9639 requires block size >= 16
  const totalSamples = Math.max(16, rawLength);
  const bitsPerSample = options.bitDepth === 24 ? 24 : 16;
  const bytesPerSample = bitsPerSample / 8;

  // Quantize to signed integer arrays (16-bit or 24-bit) & measure real peak/RMS
  const quantized: Int32Array[] = [];
  let peak = 0;
  let sumSq = 0;

  for (let ch = 0; ch < numChannels; ch++) {
    const src = inputChannels[ch];
    const dst = new Int32Array(totalSamples);
    for (let i = 0; i < totalSamples; i++) {
      const raw = i < rawLength && src ? src[i] : 0;
      const safe = Number.isFinite(raw) ? clampNum(raw, -1, 1) : 0;
      const absS = Math.abs(safe);
      if (absS > peak) peak = absS;
      sumSq += safe * safe;
      if (bitsPerSample === 16) {
        dst[i] =
          safe < 0
            ? Math.max(-32768, Math.round(safe * 32768))
            : Math.min(32767, Math.round(safe * 32767));
      } else {
        dst[i] =
          safe < 0
            ? Math.max(-8388608, Math.round(safe * 8388608))
            : Math.min(8388607, Math.round(safe * 8388607));
      }
    }
    quantized.push(dst);
  }

  const singleFrameSize = Math.min(FLAC_BLOCK_SIZE, totalSamples);
  const streamInfo = buildStreamInfoBlock(
    totalSamples <= FLAC_BLOCK_SIZE ? singleFrameSize : FLAC_BLOCK_SIZE,
    totalSamples <= FLAC_BLOCK_SIZE ? singleFrameSize : FLAC_BLOCK_SIZE,
    sampleRate,
    numChannels,
    bitsPerSample,
    totalSamples,
  );
  const { block: vorbisComment, tagsWritten } = buildVorbisCommentBlock(
    options.metadata,
  );

  const chunks: Uint8Array[] = [];
  // 4-byte stream marker 'fLaC'
  chunks.push(new Uint8Array([0x66, 0x4c, 0x61, 0x43]));
  chunks.push(streamInfo);
  chunks.push(vorbisComment);

  const srCode = getFlacSampleRateCode(sampleRate);
  const chAssign = numChannels === 2 ? 0b0001 : 0b0000; // Independent stereo or mono
  const bpsCode = bitsPerSample === 24 ? 0b110 : 0b100;

  let frameIndex = 0;
  for (let start = 0; start < totalSamples; start += FLAC_BLOCK_SIZE) {
    const bs = Math.min(FLAC_BLOCK_SIZE, totalSamples - start);
    const isStandard4096 = bs === 4096;
    const bsCode = isStandard4096 ? 0b1100 : 0b0111; // 0b0111 -> 16-bit (bs - 1)
    const utf8FrameNum = encodeFlacUtf8Number(frameIndex);

    // Check which channels can use CONSTANT subframe vs VERBATIM subframe
    const isConstant: boolean[] = [];
    let subframesByteLen = 0;
    for (let ch = 0; ch < numChannels; ch++) {
      const q = quantized[ch];
      const first = q[start];
      let allSame = true;
      for (let i = 1; i < bs; i++) {
        if (q[start + i] !== first) {
          allSame = false;
          break;
        }
      }
      isConstant.push(allSame);
      subframesByteLen += 1 + (allSame ? bytesPerSample : bs * bytesPerSample);
    }

    const headerLenWithoutCrc =
      4 + utf8FrameNum.length + (isStandard4096 ? 0 : 2);
    const headerLen = headerLenWithoutCrc + 1; // + CRC-8
    const frameLen = headerLen + subframesByteLen + 2; // + CRC-16
    const frame = new Uint8Array(frameLen);

    // Sync code (14 bits: 0x3FFE) + reserved (0) + fixed blocking strategy (0)
    frame[0] = 0xff;
    frame[1] = 0xf8;
    frame[2] = (bsCode << 4) | (srCode & 0x0f);
    frame[3] = (chAssign << 4) | (bpsCode << 1);

    let pos = 4;
    frame.set(utf8FrameNum, pos);
    pos += utf8FrameNum.length;

    if (!isStandard4096) {
      const bsMinus1 = bs - 1;
      frame[pos++] = (bsMinus1 >> 8) & 0xff;
      frame[pos++] = bsMinus1 & 0xff;
    }

    // Frame header CRC-8
    frame[pos++] = computeFlacCrc8(frame, 0, headerLenWithoutCrc);

    // Subframes (1-byte header + byte-aligned 16-bit or 24-bit big-endian signed samples)
    for (let ch = 0; ch < numChannels; ch++) {
      const q = quantized[ch];
      if (isConstant[ch]) {
        frame[pos++] = 0x00; // 0 (pad) | 000000 (CONSTANT) | 0 (no wasted bits)
        const s = q[start];
        if (bitsPerSample === 16) {
          frame[pos++] = (s >> 8) & 0xff;
          frame[pos++] = s & 0xff;
        } else {
          frame[pos++] = (s >> 16) & 0xff;
          frame[pos++] = (s >> 8) & 0xff;
          frame[pos++] = s & 0xff;
        }
      } else {
        frame[pos++] = 0x02; // 0 (pad) | 000001 (VERBATIM) | 0 (no wasted bits)
        if (bitsPerSample === 16) {
          for (let i = 0; i < bs; i++) {
            const s = q[start + i];
            frame[pos++] = (s >> 8) & 0xff;
            frame[pos++] = s & 0xff;
          }
        } else {
          for (let i = 0; i < bs; i++) {
            const s = q[start + i];
            frame[pos++] = (s >> 16) & 0xff;
            frame[pos++] = (s >> 8) & 0xff;
            frame[pos++] = s & 0xff;
          }
        }
      }
    }

    // Frame footer CRC-16 (big-endian)
    const crc16 = computeFlacCrc16(frame, 0, pos);
    frame[pos++] = (crc16 >> 8) & 0xff;
    frame[pos++] = crc16 & 0xff;

    chunks.push(frame);
    frameIndex += 1;
  }

  let totalBytes = 0;
  for (const c of chunks) totalBytes += c.byteLength;
  const bytes = new Uint8Array(totalBytes);
  let writePos = 0;
  for (const c of chunks) {
    bytes.set(c, writePos);
    writePos += c.byteLength;
  }

  const rms = Math.sqrt(sumSq / Math.max(1, totalSamples * numChannels));

  return {
    bytes,
    blob: new Blob([bytes], { type: 'audio/flac' }),
    mimeType: 'audio/flac',
    extension: 'flac',
    sampleRate,
    channels: numChannels,
    sampleCount: totalSamples * numChannels,
    durationSec: totalSamples / Math.max(1, sampleRate),
    bitDepth: bitsPerSample,
    peakDb: linearToDb(peak),
    rmsDb: linearToDb(rms),
    metadataTagsWritten: tagsWritten,
  };
}
