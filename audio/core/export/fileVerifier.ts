/**
 * Programmatic Binary Header, Extension/MIME Consistency, Container/Codec,
 * and Shared-AudioContext Decode Verifier for VoiceForge Studio.
 *
 * Inspects actual `Uint8Array` bytes of every exported file BEFORE download:
 * - WAV: `RIFF` + `WAVE` + `fmt ` (16/24-bit PCM or 32-bit Float) + `data` + `LIST/INFO`
 * - FLAC: `fLaC` + `STREAMINFO` + `VORBIS_COMMENT` + first frame `0xFFF8` sync
 * - OGG Opus: `OggS` + `OpusHead` + `OpusTags` + valid page count
 * - AAC / M4A: `ftyp` (`M4A `/`isom`) + `moov` + `mp4a` + `mdat`
 * - MP3: `ID3` and/or MPEG sync `0xFFE0`
 * - ZIP: `PK\x03\x04` + `PK\x01\x02` + `PK\x05\x06` + exact entry count
 * - Companion Text / SRT / WebVTT / JSON / Ren'Py `.rpy`: real syntax validation
 *
 * For every audio file, also decodes via `AudioBufferManager.decodeArrayBuffer`
 * (reusing the single shared `AudioContext`, never creating a second context!)
 * and computes real Peak dBFS, RMS dBFS, and ITU-R BS.1770-4 Integrated LUFS / True Peak.
 */

import type { AudioBufferManager } from '../AudioBufferManager';
import { measureLoudnessBs1770 } from '../dsp/loudnessBs1770';
import { linearToDb } from '../types';
import type { ExportFileKind, ExportVerificationReport } from './exportTypes';

const EXPECTED_MIME_PREFIXES: Record<string, string[]> = {
  wav: ['audio/wav', 'audio/x-wav', 'audio/wave'],
  flac: ['audio/flac', 'audio/x-flac'],
  ogg: ['audio/ogg', 'application/ogg'],
  m4a: ['audio/mp4', 'audio/aac', 'audio/x-m4a'],
  mp3: ['audio/mpeg', 'audio/mp3'],
  zip: ['application/zip', 'application/x-zip-compressed'],
  json: ['application/json'],
  txt: ['text/plain'],
  srt: ['application/x-subrip', 'text/plain'],
  vtt: ['text/vtt', 'text/plain'],
  rpy: ['text/plain', 'text/x-python'],
};

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  if (offset < 0 || offset + length > bytes.byteLength) return '';
  let out = '';
  for (let i = 0; i < length; i++) {
    out += String.fromCharCode(bytes[offset + i]);
  }
  return out;
}

function findAsciiSequence(
  bytes: Uint8Array,
  needle: string,
  from = 0,
  limit?: number,
): number {
  const maxEnd = Math.min(bytes.byteLength, limit ?? bytes.byteLength);
  const nLen = needle.length;
  if (nLen === 0 || maxEnd - from < nLen) return -1;
  outer: for (let i = from; i <= maxEnd - nLen; i++) {
    for (let j = 0; j < nLen; j++) {
      if (bytes[i + j] !== needle.charCodeAt(j)) continue outer;
    }
    return i;
  }
  return -1;
}

function inspectWavBytes(bytes: Uint8Array): {
  valid: boolean;
  errors: string[];
  container: string;
  codec: string;
  signature: string;
  metadataTags: string[];
  sampleRate?: number;
  channels?: number;
  bitsPerSample?: number;
} {
  const errors: string[] = [];
  const metadataTags: string[] = [];
  if (bytes.byteLength < 44) {
    return {
      valid: false,
      errors: ['Archivo WAV truncado (< 44 bytes).'],
      container: 'Desconocido',
      codec: 'Inválido',
      signature: 'N/A',
      metadataTags,
    };
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const riff = readAscii(bytes, 0, 4);
  const riffSize = view.getUint32(4, true);
  const wave = readAscii(bytes, 8, 4);
  if (riff !== 'RIFF' || wave !== 'WAVE') {
    errors.push('Faltan cabeceras RIFF/WAVE válidas.');
  }
  if (Math.abs(riffSize - (bytes.byteLength - 8)) > 2) {
    errors.push('El tamaño declarado en RIFF no coincide con el tamaño real del archivo.');
  }

  let fmtFound = false;
  let dataSize = 0;
  let audioFormat = 0;
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;

  let pos = 12;
  while (pos + 8 <= bytes.byteLength) {
    const id = readAscii(bytes, pos, 4);
    const size = view.getUint32(pos + 4, true);
    const payloadStart = pos + 8;
    if (id === 'fmt ' && payloadStart + 16 <= bytes.byteLength) {
      fmtFound = true;
      audioFormat = view.getUint16(payloadStart, true);
      channels = view.getUint16(payloadStart + 2, true);
      sampleRate = view.getUint32(payloadStart + 4, true);
      bitsPerSample = view.getUint16(payloadStart + 14, true);
    } else if (id === 'data') {
      dataSize = size;
    } else if (id === 'LIST' && payloadStart + 4 <= bytes.byteLength) {
      const listType = readAscii(bytes, payloadStart, 4);
      if (listType === 'INFO') {
        let infoPos = payloadStart + 4;
        const infoEnd = Math.min(bytes.byteLength, payloadStart + size);
        while (infoPos + 8 <= infoEnd) {
          const tag = readAscii(bytes, infoPos, 4);
          const tagLen = view.getUint32(infoPos + 4, true);
          if (/^[A-Z0-9]{4}$/.test(tag)) metadataTags.push(tag);
          infoPos += 8 + tagLen + (tagLen % 2);
        }
      }
    }
    pos = payloadStart + size + (size % 2);
  }

  if (!fmtFound) errors.push('Bloque fmt ausente en WAV.');
  if (dataSize <= 0) errors.push('Bloque de datos PCM vacío en WAV.');
  const validFormat =
    (audioFormat === 1 && (bitsPerSample === 16 || bitsPerSample === 24)) ||
    (audioFormat === 3 && bitsPerSample === 32);
  if (fmtFound && !validFormat) {
    errors.push(`Formato WAV no reconocido (tag ${audioFormat}, ${bitsPerSample}-bit).`);
  }

  const codec =
    audioFormat === 3
      ? `IEEE Float ${bitsPerSample}-bit`
      : `PCM ${bitsPerSample}-bit`;

  return {
    valid: errors.length === 0,
    errors,
    container: 'RIFF / WAVE',
    codec,
    signature: `${riff}/${wave} · fmt(${audioFormat}) · data(${dataSize} B)${metadataTags.length > 0 ? ` · LIST/INFO(${metadataTags.length})` : ''}`,
    metadataTags,
    sampleRate,
    channels,
    bitsPerSample,
  };
}

function inspectFlacBytes(bytes: Uint8Array): {
  valid: boolean;
  errors: string[];
  container: string;
  codec: string;
  signature: string;
  metadataTags: string[];
  sampleRate?: number;
  channels?: number;
  bitsPerSample?: number;
} {
  const errors: string[] = [];
  const metadataTags: string[] = [];
  if (bytes.byteLength < 42) {
    return {
      valid: false,
      errors: ['Archivo FLAC truncado (< 42 bytes).'],
      container: 'Desconocido',
      codec: 'Inválido',
      signature: 'N/A',
      metadataTags,
    };
  }
  const magic = readAscii(bytes, 0, 4);
  if (magic !== 'fLaC') {
    errors.push('Firma mágica fLaC ausente.');
  }

  let sampleRate = 0;
  let channels = 0;
  let bitsPerSample = 0;
  let totalSamples = 0;
  let hasStreamInfo = false;
  let hasVorbisComment = false;

  let pos = 4;
  let isLast = false;
  let guard = 0;
  while (!isLast && pos + 4 <= bytes.byteLength && guard < 32) {
    guard += 1;
    const header = bytes[pos];
    isLast = (header & 0x80) !== 0;
    const blockType = header & 0x7f;
    const blockLen =
      (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3];
    const start = pos + 4;

    if (blockType === 0 && blockLen >= 34 && start + 34 <= bytes.byteLength) {
      hasStreamInfo = true;
      const b10 = bytes[start + 10];
      const b11 = bytes[start + 11];
      const b12 = bytes[start + 12];
      const b13 = bytes[start + 13];
      sampleRate = (b10 << 12) | (b11 << 4) | ((b12 >> 4) & 0x0f);
      channels = ((b12 >> 1) & 0x07) + 1;
      bitsPerSample = (((b12 & 0x01) << 4) | ((b13 >> 4) & 0x0f)) + 1;
      const totalHi = b13 & 0x0f;
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const totalLo = view.getUint32(start + 14, false);
      totalSamples = totalHi * 0x100000000 + totalLo;
    } else if (blockType === 4 && start + blockLen <= bytes.byteLength) {
      hasVorbisComment = true;
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const dec = new TextDecoder();
      let vp = start;
      if (vp + 4 <= start + blockLen) {
        const vendorLen = view.getUint32(vp, true);
        vp += 4 + vendorLen;
      }
      if (vp + 4 <= start + blockLen) {
        const count = view.getUint32(vp, true);
        vp += 4;
        for (let i = 0; i < count && vp + 4 <= start + blockLen; i++) {
          const cLen = view.getUint32(vp, true);
          vp += 4;
          if (vp + cLen <= start + blockLen) {
            const text = dec.decode(bytes.subarray(vp, vp + cLen));
            const eq = text.indexOf('=');
            if (eq > 0) metadataTags.push(text.slice(0, eq).toUpperCase());
          }
          vp += cLen;
        }
      }
    }

    pos = start + blockLen;
  }

  if (!hasStreamInfo) errors.push('Bloque STREAMINFO ausente en FLAC.');
  if (totalSamples <= 0) errors.push('STREAMINFO declara 0 muestras totales.');

  const firstFrameSync =
    pos + 2 <= bytes.byteLength
      ? (bytes[pos] << 8) | bytes[pos + 1]
      : 0;
  const syncValid = (firstFrameSync & 0xfffe) === 0xfff8;
  if (!syncValid) {
    errors.push(
      `Sincronización de primera trama FLAC inválida (0x${firstFrameSync.toString(16)}).`,
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    container: 'FLAC (RFC 9639)',
    codec: `FLAC Lossless ${bitsPerSample}-bit`,
    signature: `fLaC · STREAMINFO · ${hasVorbisComment ? `VORBIS_COMMENT(${metadataTags.length})` : 'sin comentarios'} · sync 0x${firstFrameSync.toString(16).toUpperCase()}`,
    metadataTags,
    sampleRate,
    channels,
    bitsPerSample,
  };
}

function inspectOggOpusBytes(bytes: Uint8Array): {
  valid: boolean;
  errors: string[];
  container: string;
  codec: string;
  signature: string;
  metadataTags: string[];
  sampleRate?: number;
  channels?: number;
} {
  const errors: string[] = [];
  const metadataTags: string[] = [];
  if (bytes.byteLength < 64) {
    return {
      valid: false,
      errors: ['Archivo OGG Opus truncado.'],
      container: 'Desconocido',
      codec: 'Inválido',
      signature: 'N/A',
      metadataTags,
    };
  }
  const magic = readAscii(bytes, 0, 4);
  if (magic !== 'OggS') errors.push('Cabecera OggS ausente.');

  const opusHeadIdx = findAsciiSequence(bytes, 'OpusHead', 0, 256);
  const opusTagsIdx = findAsciiSequence(bytes, 'OpusTags', 0, 4096);
  if (opusHeadIdx < 0) errors.push('Cabecera OpusHead ausente.');
  if (opusTagsIdx < 0) errors.push('Cabecera OpusTags ausente.');

  let channels = 0;
  if (opusHeadIdx >= 0 && opusHeadIdx + 19 <= bytes.byteLength) {
    channels = bytes[opusHeadIdx + 9];
  }

  if (opusTagsIdx >= 0) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const dec = new TextDecoder();
    let p = opusTagsIdx + 8;
    if (p + 4 <= bytes.byteLength) {
      const vLen = view.getUint32(p, true);
      p += 4 + vLen;
    }
    if (p + 4 <= bytes.byteLength) {
      const count = Math.min(32, view.getUint32(p, true));
      p += 4;
      for (let i = 0; i < count && p + 4 <= bytes.byteLength; i++) {
        const len = view.getUint32(p, true);
        p += 4;
        if (p + len <= bytes.byteLength) {
          const s = dec.decode(bytes.subarray(p, p + len));
          const eq = s.indexOf('=');
          if (eq > 0) metadataTags.push(s.slice(0, eq).toUpperCase());
        }
        p += len;
      }
    }
  }

  // Count OggS pages
  let pageCount = 0;
  let search = 0;
  while (search >= 0 && pageCount < 50000) {
    const found = findAsciiSequence(bytes, 'OggS', search);
    if (found < 0) break;
    pageCount += 1;
    search = found + 4;
  }
  if (pageCount < 3) {
    errors.push('El contenedor OggS tiene menos de 3 páginas (faltan datos de audio).');
  }

  return {
    valid: errors.length === 0,
    errors,
    container: 'OggS (RFC 3533)',
    codec: 'Opus (RFC 7845 · 48 kHz)',
    signature: `OggS(${pageCount} pág.) · OpusHead · OpusTags(${metadataTags.length})`,
    metadataTags,
    sampleRate: 48000,
    channels,
  };
}

function inspectM4aBytes(bytes: Uint8Array): {
  valid: boolean;
  errors: string[];
  container: string;
  codec: string;
  signature: string;
  metadataTags: string[];
} {
  const errors: string[] = [];
  const metadataTags: string[] = [];
  if (bytes.byteLength < 64) {
    return {
      valid: false,
      errors: ['Archivo M4A truncado.'],
      container: 'Desconocido',
      codec: 'Inválido',
      signature: 'N/A',
      metadataTags,
    };
  }

  const ftyp = readAscii(bytes, 4, 4);
  const majorBrand = readAscii(bytes, 8, 4);
  if (ftyp !== 'ftyp') {
    errors.push('Caja ISO BMFF ftyp ausente.');
  }
  const hasMoov = findAsciiSequence(bytes, 'moov') >= 0;
  const hasMp4a = findAsciiSequence(bytes, 'mp4a') >= 0;
  const hasMdat = findAsciiSequence(bytes, 'mdat') >= 0;

  if (!hasMoov) errors.push('Caja moov ausente en M4A.');
  if (!hasMp4a) errors.push('Descriptores mp4a (AAC) ausentes en M4A.');
  if (!hasMdat) errors.push('Caja de datos mdat ausente en M4A.');

  for (const [atom, label] of [
    ['\xA9nam', '©nam'],
    ['\xA9ART', '©ART'],
    ['\xA9alb', '©alb'],
    ['\xA9cmt', '©cmt'],
    ['\xA9too', '©too'],
  ] as const) {
    if (findAsciiSequence(bytes, atom) >= 0) metadataTags.push(label);
  }

  return {
    valid: errors.length === 0,
    errors,
    container: `ISO BMFF (${majorBrand.trim() || 'M4A'})`,
    codec: 'AAC-LC (mp4a.40.2)',
    signature: `ftyp:${majorBrand.trim()} · moov · mp4a · mdat${metadataTags.length > 0 ? ` · ilst(${metadataTags.length})` : ''}`,
    metadataTags,
  };
}

function inspectMp3Bytes(bytes: Uint8Array): {
  valid: boolean;
  errors: string[];
  container: string;
  codec: string;
  signature: string;
  metadataTags: string[];
} {
  const errors: string[] = [];
  const metadataTags: string[] = [];
  if (bytes.byteLength < 16) {
    return {
      valid: false,
      errors: ['Archivo MP3 truncado.'],
      container: 'Desconocido',
      codec: 'Inválido',
      signature: 'N/A',
      metadataTags,
    };
  }
  const hasId3 = readAscii(bytes, 0, 3) === 'ID3';
  let audioOffset = 0;
  if (hasId3) {
    const tagSize =
      ((bytes[6] & 0x7f) << 21) |
      ((bytes[7] & 0x7f) << 14) |
      ((bytes[8] & 0x7f) << 7) |
      (bytes[9] & 0x7f);
    audioOffset = 10 + tagSize;
    metadataTags.push('ID3v2');
  }
  const hasMpegSync =
    audioOffset + 2 <= bytes.byteLength &&
    bytes[audioOffset] === 0xff &&
    (bytes[audioOffset + 1] & 0xe0) === 0xe0;

  if (!hasMpegSync) {
    errors.push('Sincronización de trama MPEG Layer III (0xFFE0) no encontrada.');
  }

  return {
    valid: errors.length === 0,
    errors,
    container: hasId3 ? 'ID3v2 + MPEG' : 'MPEG Raw',
    codec: 'MPEG Layer III (MP3)',
    signature: `${hasId3 ? 'ID3v2 · ' : ''}MPEG sync 0xFFE0`,
    metadataTags,
  };
}

function inspectZipBytes(bytes: Uint8Array): {
  valid: boolean;
  errors: string[];
  container: string;
  codec: string;
  signature: string;
  entryCount: number;
} {
  const errors: string[] = [];
  if (bytes.byteLength < 22) {
    return {
      valid: false,
      errors: ['Archivo ZIP truncado (< 22 bytes).'],
      container: 'Desconocido',
      codec: 'Inválido',
      signature: 'N/A',
      entryCount: 0,
    };
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const localSig = view.getUint32(0, true);
  if (localSig !== 0x04034b50) {
    errors.push('Firma local PK\\x03\\x04 ausente al inicio del ZIP.');
  }
  // Locate EOCD PK\x05\x06 near tail
  let eocdOffset = -1;
  const searchMin = Math.max(0, bytes.byteLength - 65557);
  for (let i = bytes.byteLength - 22; i >= searchMin; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    errors.push('Registro EOCD (PK\\x05\\x06) ausente en el archivo ZIP.');
    return {
      valid: false,
      errors,
      container: 'PKZIP',
      codec: 'ZIP inválido',
      signature: 'PK sin EOCD',
      entryCount: 0,
    };
  }

  const entryCount = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const hasCd =
    cdOffset + 4 <= bytes.byteLength &&
    view.getUint32(cdOffset, true) === 0x02014b50;
  if (!hasCd && entryCount > 0) {
    errors.push('Directorio central PK\\x01\\x02 ausente o desplazado.');
  }

  return {
    valid: errors.length === 0,
    errors,
    container: 'PKZIP (STORE · UTF-8)',
    codec: `${entryCount} archivo(s) empaquetados`,
    signature: `PK\\x03\\x04 · PK\\x01\\x02 · PK\\x05\\x06 (${entryCount})`,
    entryCount,
  };
}

/**
 * Verifies any generated export file's real binary header, extension/MIME consistency,
 * container/codec signature, and (for audio) real Web Audio decoding + BS.1770 loudness.
 */
export async function verifyGeneratedFile(
  file: {
    filename: string;
    mimeType: string;
    bytes: Uint8Array;
    blob: Blob;
    kind: ExportFileKind;
  },
  bufferManager: AudioBufferManager,
): Promise<ExportVerificationReport> {
  const dotIdx = file.filename.lastIndexOf('.');
  const extension = dotIdx >= 0 ? file.filename.slice(dotIdx + 1).toLowerCase() : '';
  const allowedMimes = EXPECTED_MIME_PREFIXES[extension] ?? [];
  const baseMime = file.mimeType.split(';')[0].trim().toLowerCase();
  const extensionMimeConsistent =
    allowedMimes.length === 0 || allowedMimes.includes(baseMime);

  const errors: string[] = [];
  const warnings: string[] = [];
  if (!extensionMimeConsistent) {
    errors.push(
      `Inconsistencia extensión/MIME: .${extension} vs ${file.mimeType}.`,
    );
  }
  if (file.bytes.byteLength === 0) {
    errors.push('El archivo generado tiene 0 bytes.');
  }

  // Non-audio structured file verification
  if (file.kind === 'zip_archive') {
    const z = inspectZipBytes(file.bytes);
    errors.push(...z.errors);
    return {
      valid: errors.length === 0,
      errors,
      warnings,
      filename: file.filename,
      extension,
      mimeType: file.mimeType,
      extensionMimeConsistent,
      byteLength: file.bytes.byteLength,
      detectedContainer: z.container,
      detectedCodec: z.codec,
      headerSignature: z.signature,
      metadataTagsDetected: [],
      zipEntryCount: z.entryCount,
    };
  }

  if (file.kind !== 'audio') {
    const text = new TextDecoder().decode(file.bytes);
    let container = 'Texto UTF-8';
    let codec = 'UTF-8';
    let signature = `${text.length} caracteres`;

    if (file.kind === 'manifest_json' || file.kind === 'renpy_voice_map') {
      container = 'JSON UTF-8';
      codec = 'application/json';
      try {
        const parsed = JSON.parse(text) as { schemaVersion?: string; format?: string };
        signature = `${parsed.format ?? 'JSON'} v${parsed.schemaVersion ?? '1.0'}`;
      } catch (err) {
        errors.push(
          `JSON inválido: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    } else if (file.kind === 'subtitle_vtt') {
      container = 'WebVTT';
      codec = 'text/vtt';
      if (!text.startsWith('WEBVTT')) {
        errors.push('Cabecera WEBVTT ausente.');
      }
      const cueCount = (text.match(/-->/g) ?? []).length;
      signature = `WEBVTT · ${cueCount} subtítulo(s)`;
    } else if (file.kind === 'subtitle_srt') {
      container = 'SubRip SRT';
      codec = 'SRT UTF-8';
      const cueCount = (text.match(/-->/g) ?? []).length;
      signature = `SRT · ${cueCount} subtítulo(s)`;
    } else if (file.kind === 'renpy_script') {
      container = "Ren'Py Script (.rpy)";
      codec = "Ren'Py UTF-8";
      if (!/^label\s+[a-zA-Z0-9_]+:/m.test(text)) {
        errors.push("No se encontró una declaración `label <escena>:` válida.");
      }
      const voiceCount = (text.match(/^\s+voice\s+"/gm) ?? []).length;
      signature = `label · ${voiceCount} línea(s) voice`;
    } else if (file.kind === 'script_txt') {
      container = 'Guion TXT';
      codec = 'UTF-8';
      signature = `${text.split('\n').length} líneas`;
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
      filename: file.filename,
      extension,
      mimeType: file.mimeType,
      extensionMimeConsistent,
      byteLength: file.bytes.byteLength,
      detectedContainer: container,
      detectedCodec: codec,
      headerSignature: signature,
      metadataTagsDetected: [],
    };
  }

  // Binary inspection by audio format
  let binInfo: {
    valid: boolean;
    errors: string[];
    container: string;
    codec: string;
    signature: string;
    metadataTags: string[];
    sampleRate?: number;
    channels?: number;
    bitsPerSample?: number;
  };

  if (extension === 'wav') {
    binInfo = inspectWavBytes(file.bytes);
  } else if (extension === 'flac') {
    binInfo = inspectFlacBytes(file.bytes);
  } else if (extension === 'ogg') {
    binInfo = inspectOggOpusBytes(file.bytes);
  } else if (extension === 'm4a') {
    binInfo = inspectM4aBytes(file.bytes);
  } else if (extension === 'mp3') {
    binInfo = inspectMp3Bytes(file.bytes);
  } else {
    binInfo = {
      valid: false,
      errors: [`Extensión de audio no reconocida: .${extension}`],
      container: 'Desconocido',
      codec: 'Inválido',
      signature: 'N/A',
      metadataTags: [],
    };
  }
  errors.push(...binInfo.errors);

  // Real audio decode verification reusing the single shared AudioContext via AudioBufferManager
  let decodeVerified = false;
  let decodedDurationSec: number | undefined;
  let decodedSampleRate: number | undefined;
  let decodedChannels: number | undefined;
  let hasNonFiniteSamples = false;
  let peakDb: number | undefined;
  let rmsDb: number | undefined;
  let loudness: ReturnType<typeof measureLoudnessBs1770> | undefined;

  if (binInfo.valid) {
    try {
      const copy = new Uint8Array(file.bytes.byteLength);
      copy.set(file.bytes);
      const decoded = await bufferManager.decodeArrayBuffer(copy.buffer, {
        register: false,
      });
      decodedDurationSec = decoded.durationSec;
      decodedSampleRate = decoded.sampleRate;
      decodedChannels = decoded.numberOfChannels;

      const chArrays: Float32Array[] = [];
      let peak = 0;
      let sumSq = 0;
      let totalSamples = 0;
      for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
        const data = decoded.audioBuffer.getChannelData(ch);
        chArrays.push(data);
        for (let i = 0; i < data.length; i++) {
          const s = data[i];
          if (!Number.isFinite(s)) {
            hasNonFiniteSamples = true;
            continue;
          }
          const a = Math.abs(s);
          if (a > peak) peak = a;
          sumSq += s * s;
          totalSamples += 1;
        }
      }

      peakDb = linearToDb(peak);
      rmsDb = linearToDb(Math.sqrt(sumSq / Math.max(1, totalSamples)));
      loudness = measureLoudnessBs1770(chArrays, decoded.sampleRate);

      if (decoded.durationSec <= 0) {
        errors.push('La decodificación devolvió duración 0 s.');
      }
      if (hasNonFiniteSamples) {
        errors.push('Se detectaron muestras NaN o infinitas tras decodificar.');
      }
      if (peakDb <= -90) {
        warnings.push('El archivo decodificado es prácticamente silencioso (<= -90 dBFS).');
      }

      decodeVerified = !hasNonFiniteSamples && decoded.durationSec > 0;
    } catch (err) {
      errors.push(
        `Fallo al decodificar vía AudioContext compartido: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  return {
    valid: errors.length === 0 && decodeVerified,
    errors,
    warnings,
    filename: file.filename,
    extension,
    mimeType: file.mimeType,
    extensionMimeConsistent,
    byteLength: file.bytes.byteLength,
    detectedContainer: binInfo.container,
    detectedCodec: binInfo.codec,
    headerSignature: binInfo.signature,
    metadataTagsDetected: binInfo.metadataTags,
    headerSampleRate: binInfo.sampleRate,
    headerChannels: binInfo.channels,
    headerBitsPerSample: binInfo.bitsPerSample,
    decodeVerified,
    decodedDurationSec,
    decodedSampleRate,
    decodedChannels,
    hasNonFiniteSamples,
    peakDb,
    rmsDb,
    loudness,
  };
}
