import test from 'node:test';
import assert from 'node:assert/strict';
import type { AudioBufferManager } from '../audio/core/AudioBufferManager';
import { encodeFlacFile } from '../audio/core/export/encoders/flacEncoder';
import { encodeWavFile } from '../audio/core/export/encoders/wavEncoder';
import { verifyGeneratedFile } from '../audio/core/export/fileVerifier';
import {
  buildZipArchive,
  computeIeeeCrc32,
} from '../audio/core/export/zipBuilder';
import {
  decodeZipTextEntry,
  isZipBuffer,
  readZipArchive,
} from '../audio/core/export/zipReader';

function readAscii(bytes: Uint8Array, start: number, len: number): string {
  let out = '';
  for (let i = 0; i < len; i++) {
    out += String.fromCharCode(bytes[start + i]);
  }
  return out;
}

function makeTestTone(sampleRate: number, durationSec: number): Float32Array {
  const len = Math.round(sampleRate * durationSec);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = 0.25 * Math.sin((2 * Math.PI * 440 * i) / sampleRate);
  }
  return out;
}

function createMockBufferManager(
  pcm: Float32Array,
  sampleRate: number,
  channels: number,
): AudioBufferManager {
  return {
    decodeArrayBuffer: async () => ({
      audioBuffer: {
        numberOfChannels: channels,
        sampleRate,
        length: pcm.length,
        duration: pcm.length / sampleRate,
        getChannelData: () => pcm,
      } as unknown as AudioBuffer,
      channels: Array.from({ length: channels }, () => pcm),
      monoPcm: pcm,
      sampleRate,
      numberOfChannels: channels,
      durationSec: pcm.length / sampleRate,
    }),
  } as unknown as AudioBufferManager;
}

test('encodeWavFile writes valid RIFF/WAVE header, format fields, and LIST/INFO tags', () => {
  const sr = 24000;
  const mono = makeTestTone(sr, 0.25);

  for (const bitDepth of [16, 24, 32] as const) {
    const wav = encodeWavFile([mono], sr, {
      bitDepth,
      dither: false,
      metadata: {
        title: 'Prueba Voz',
        artist: 'Caballero Aldric',
        project: 'VoiceForge Studio',
        language: 'es',
        comment: 'Test WAV',
      },
    });
    const view = new DataView(
      wav.bytes.buffer,
      wav.bytes.byteOffset,
      wav.bytes.byteLength,
    );
    assert.equal(readAscii(wav.bytes, 0, 4), 'RIFF');
    assert.equal(readAscii(wav.bytes, 8, 4), 'WAVE');
    assert.equal(readAscii(wav.bytes, 12, 4), 'fmt ');
    assert.equal(view.getUint16(20, true), bitDepth === 32 ? 3 : 1);
    assert.equal(view.getUint16(22, true), 1);
    assert.equal(view.getUint32(24, true), sr);
    assert.equal(view.getUint16(34, true), bitDepth);
    assert.equal(readAscii(wav.bytes, 36, 4), 'data');
    const dataSize = view.getUint32(40, true);
    assert.equal(dataSize, mono.length * (bitDepth / 8));

    // LIST/INFO chunk follows data chunk (aligned to even byte)
    const listPos = 44 + dataSize + (dataSize % 2);
    assert.equal(readAscii(wav.bytes, listPos, 4), 'LIST');
    assert.equal(readAscii(wav.bytes, listPos + 8, 4), 'INFO');
    assert.ok(wav.metadataTagsWritten.includes('INAM'));
    assert.ok(wav.metadataTagsWritten.includes('IART'));
  }
});

test('encodeFlacFile writes fLaC marker, STREAMINFO, VORBIS_COMMENT, and 0xFFF8 frame sync', () => {
  const sr = 44100;
  const mono = makeTestTone(sr, 0.2);
  const flac = encodeFlacFile([mono], sr, {
    bitDepth: 16,
    metadata: {
      title: 'Escena 01',
      artist: 'Sabia Lyra',
      project: 'VoiceForge Studio',
      language: 'es',
      comment: 'Lossless check',
    },
  });

  assert.equal(readAscii(flac.bytes, 0, 4), 'fLaC');
  // First metadata block: STREAMINFO (type 0, length 34)
  assert.equal(flac.bytes[4] & 0x7f, 0);
  const streamInfoLen =
    (flac.bytes[5] << 16) | (flac.bytes[6] << 8) | flac.bytes[7];
  assert.equal(streamInfoLen, 34);

  // Skip STREAMINFO (4 + 34 = 38) -> VORBIS_COMMENT (last block 0x84)
  assert.equal(flac.bytes[42], 0x84);
  const vcLen =
    (flac.bytes[43] << 16) | (flac.bytes[44] << 8) | flac.bytes[45];
  const firstFramePos = 46 + vcLen;
  const syncWord =
    (flac.bytes[firstFramePos] << 8) | flac.bytes[firstFramePos + 1];
  assert.equal(syncWord & 0xfffe, 0xfff8);
});

test('zipBuilder and zipReader round-trip UTF-8 paths, payloads, and CRC-32 accurately', async () => {
  const encoder = new TextEncoder();
  const payloadA = encoder.encode('Diálogo en español: ¡Ñandú y crónicas ágiles!');
  const payloadB = new Uint8Array([0, 1, 2, 127, 128, 254, 255]);

  const archive = buildZipArchive([
    { path: 'guion/escena_ñ.txt', data: payloadA },
    { path: 'audio/binario.bin', data: payloadB },
  ]);

  assert.equal(isZipBuffer(archive.bytes), true);
  assert.equal(archive.entryCount, 2);

  const parsed = await readZipArchive(archive.bytes);
  assert.equal(parsed.entries.length, 2);

  const readA = parsed.byPath.get('guion/escena_ñ.txt');
  assert.ok(readA);
  assert.equal(decodeZipTextEntry(readA), 'Diálogo en español: ¡Ñandú y crónicas ágiles!');
  assert.equal(computeIeeeCrc32(readA), computeIeeeCrc32(payloadA));

  const readB = parsed.byPath.get('audio/binario.bin');
  assert.ok(readB);
  assert.deepEqual(readB, payloadB);
});

test('readZipArchive rejects corrupted CRC-32 payload', async () => {
  const archive = buildZipArchive([
    { path: 'test.txt', data: new TextEncoder().encode('integridad') },
  ]);
  const corrupted = new Uint8Array(archive.bytes);
  // Flip one byte inside local payload (header is 30 + filename length 8 = 38)
  corrupted[38] ^= 0xff;
  await assert.rejects(() => readZipArchive(corrupted), /CRC-32/i);
});

test('verifyGeneratedFile accepts valid WAV/FLAC/ZIP and rejects corrupted or mismatched files', async () => {
  const sr = 24000;
  const tone = makeTestTone(sr, 0.15);
  const mockBuf = createMockBufferManager(tone, sr, 1);

  const wav = encodeWavFile([tone], sr, { bitDepth: 16, dither: false });
  const wavReport = await verifyGeneratedFile(
    {
      filename: 'linea_01.wav',
      mimeType: 'audio/wav',
      bytes: wav.bytes,
      blob: wav.blob,
      kind: 'audio',
    },
    mockBuf,
  );
  assert.equal(wavReport.valid, true);
  assert.equal(wavReport.decodeVerified, true);

  // Extension/MIME mismatch must fail
  const mismatch = await verifyGeneratedFile(
    {
      filename: 'linea_01.mp3',
      mimeType: 'audio/wav',
      bytes: wav.bytes,
      blob: wav.blob,
      kind: 'audio',
    },
    mockBuf,
  );
  assert.equal(mismatch.valid, false);
  assert.equal(mismatch.extensionMimeConsistent, false);

  // Corrupted header must fail
  const badBytes = new Uint8Array(wav.bytes);
  badBytes[0] = 0x58; // 'X' instead of 'R'
  const badReport = await verifyGeneratedFile(
    {
      filename: 'corrupto.wav',
      mimeType: 'audio/wav',
      bytes: badBytes,
      blob: new Blob([badBytes], { type: 'audio/wav' }),
      kind: 'audio',
    },
    mockBuf,
  );
  assert.equal(badReport.valid, false);
  assert.ok(badReport.errors.length > 0);
});
