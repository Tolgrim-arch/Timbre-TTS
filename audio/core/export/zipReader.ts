/**
 * Pure-TypeScript, Dependency-Free PKZIP Binary Archive Reader.
 *
 * Parses genuine PKZIP archives (`PK\x05\x06` End of Central Directory,
 * `PK\x01\x02` Central Directory entries, `PK\x03\x04` Local File Headers),
 * validates IEEE 802.3 CRC-32 checksums on every extracted entry, and supports
 * both Stored (method `0`) and Deflate (method `8`, via native
 * `DecompressionStream('deflate-raw')` when supported by the browser).
 */

import { computeIeeeCrc32 } from './zipBuilder';

export interface ZipReadEntry {
  readonly path: string;
  readonly bytes: Uint8Array;
  readonly compressionMethod: number;
  readonly compressedSize: number;
  readonly uncompressedSize: number;
  readonly crc32: number;
}

export interface ZipReadResult {
  readonly entries: ZipReadEntry[];
  readonly byPath: Map<string, Uint8Array>;
}

const SIG_EOCD = 0x06054b50; // PK\x05\x06
const SIG_CENTRAL = 0x02014b50; // PK\x01\x02
const SIG_LOCAL = 0x04034b50; // PK\x03\x04

const textDecoder = new TextDecoder('utf-8', { fatal: false });

export function isZipBuffer(data: ArrayBuffer | Uint8Array): boolean {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes.byteLength < 22) return false;
  return (
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07) &&
    (bytes[3] === 0x04 || bytes[3] === 0x06 || bytes[3] === 0x08)
  );
}

function findEocdOffset(bytes: Uint8Array, view: DataView): number {
  const len = bytes.byteLength;
  if (len < 22) return -1;
  // EOCD can be preceded by up to 65535 bytes of archive comment
  const minOffset = Math.max(0, len - 22 - 65535);
  for (let offset = len - 22; offset >= minOffset; offset--) {
    if (view.getUint32(offset, true) === SIG_EOCD) {
      const commentLen = view.getUint16(offset + 20, true);
      if (offset + 22 + commentLen === len) {
        return offset;
      }
    }
  }
  return -1;
}

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error(
      'Este navegador no soporta descompresión Deflate nativa (DecompressionStream) para archivos ZIP comprimidos.',
    );
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  void writer.write(copy).then(() => writer.close());

  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let totalLen = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      totalLen += value.byteLength;
    }
  }
  const merged = new Uint8Array(totalLen);
  let pos = 0;
  for (const chunk of chunks) {
    merged.set(chunk, pos);
    pos += chunk.byteLength;
  }
  return merged;
}

function normalizeArchivePath(rawPath: string): string {
  return rawPath
    .replace(/\\/g, '/')
    .split('/')
    .filter((seg) => seg.length > 0 && seg !== '.' && seg !== '..')
    .join('/');
}

/**
 * Parses and verifies a PKZIP archive buffer, returning all decoded entries
 * indexed by normalized archive path.
 */
export async function readZipArchive(
  input: ArrayBuffer | Uint8Array,
): Promise<ZipReadResult> {
  const bytes =
    input instanceof Uint8Array
      ? input
      : new Uint8Array(input);
  if (bytes.byteLength < 22) {
    throw new Error('El archivo ZIP está truncado o vacío.');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocdOffset = findEocdOffset(bytes, view);
  if (eocdOffset < 0) {
    throw new Error(
      'Archivo ZIP inválido: no se encontró el registro de fin del directorio central (EOCD).',
    );
  }

  const entryCount = view.getUint16(eocdOffset + 10, true);
  const centralSize = view.getUint32(eocdOffset + 12, true);
  const centralOffset = view.getUint32(eocdOffset + 16, true);

  if (
    centralOffset + centralSize > bytes.byteLength ||
    centralOffset > eocdOffset
  ) {
    throw new Error(
      'Archivo ZIP dañado: el directorio central excede el tamaño del archivo.',
    );
  }

  const entries: ZipReadEntry[] = [];
  const byPath = new Map<string, Uint8Array>();

  let cdPos = centralOffset;
  for (let i = 0; i < entryCount; i++) {
    if (cdPos + 46 > bytes.byteLength) {
      throw new Error('Archivo ZIP dañado: entrada del directorio central incompleta.');
    }
    const cdSig = view.getUint32(cdPos, true);
    if (cdSig !== SIG_CENTRAL) {
      throw new Error(
        `Archivo ZIP dañado: firma de directorio central inválida en entrada ${i + 1}.`,
      );
    }

    const compressionMethod = view.getUint16(cdPos + 10, true);
    const expectedCrc32 = view.getUint32(cdPos + 16, true);
    const compressedSize = view.getUint32(cdPos + 20, true);
    const uncompressedSize = view.getUint32(cdPos + 24, true);
    const nameLen = view.getUint16(cdPos + 28, true);
    const extraLen = view.getUint16(cdPos + 30, true);
    const commentLen = view.getUint16(cdPos + 32, true);
    const localHeaderOffset = view.getUint32(cdPos + 42, true);

    const nameBytes = bytes.subarray(cdPos + 46, cdPos + 46 + nameLen);
    const rawName = textDecoder.decode(nameBytes);
    cdPos += 46 + nameLen + extraLen + commentLen;

    // Skip directory entries
    if (rawName.endsWith('/')) continue;

    if (localHeaderOffset + 30 > bytes.byteLength) {
      throw new Error(`Entrada ZIP truncada: ${rawName}`);
    }
    if (view.getUint32(localHeaderOffset, true) !== SIG_LOCAL) {
      throw new Error(`Encabezado local ZIP inválido para: ${rawName}`);
    }

    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;

    if (dataEnd > bytes.byteLength) {
      throw new Error(`Datos comprimidos truncados para: ${rawName}`);
    }

    const rawSlice = bytes.subarray(dataStart, dataEnd);
    let extracted: Uint8Array;
    if (compressionMethod === 0) {
      extracted = new Uint8Array(rawSlice.byteLength);
      extracted.set(rawSlice);
    } else if (compressionMethod === 8) {
      extracted = await inflateRawBytes(rawSlice);
    } else {
      throw new Error(
        `Método de compresión ZIP no soportado (${compressionMethod}) en: ${rawName}`,
      );
    }

    if (extracted.byteLength !== uncompressedSize) {
      throw new Error(
        `Tamaño descomprimido inconsistente en «${rawName}» (esperado ${uncompressedSize} B, obtenido ${extracted.byteLength} B).`,
      );
    }

    const actualCrc = computeIeeeCrc32(extracted);
    if (actualCrc !== expectedCrc32) {
      throw new Error(
        `Fallo de verificación CRC-32 en «${rawName}»: el archivo puede estar dañado.`,
      );
    }

    const cleanPath = normalizeArchivePath(rawName);
    if (!cleanPath) continue;

    entries.push({
      path: cleanPath,
      bytes: extracted,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      crc32: actualCrc,
    });
    byPath.set(cleanPath, extracted);
  }

  return { entries, byPath };
}

export function decodeZipTextEntry(bytes: Uint8Array): string {
  return textDecoder.decode(bytes);
}
