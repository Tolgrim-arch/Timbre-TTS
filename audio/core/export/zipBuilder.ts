/**
 * Genuine, Dependency-Free PKZIP Binary Archive Builder.
 *
 * Writes standards-compliant ZIP archives (`PK\x03\x04` Local File Headers,
 * exact IEEE 802.3 CRC-32 checksums, UTF-8 general-purpose flag `0x0800`,
 * nested subfolder paths, `PK\x01\x02` Central Directory records, and
 * `PK\x05\x06` End of Central Directory record).
 */

export interface ZipEntryInput {
  /** Archive-relative path (e.g. `game/audio/voice/dlg_01.wav`). */
  path: string;
  data: Uint8Array;
  modifiedAt?: Date;
}

export interface ZipArchiveResult {
  readonly bytes: Uint8Array;
  readonly blob: Blob;
  readonly entryCount: number;
  readonly totalUncompressedBytes: number;
  readonly normalizedPaths: string[];
}

// IEEE 802.3 reflected CRC-32 lookup table (polynomial 0xEDB88320)
const IEEE_CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? (0xedb88320 ^ (c >>> 1)) >>> 0 : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeIeeeCrc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = IEEE_CRC32_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function encodeDosDateTime(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

function sanitizeZipPath(rawPath: string): string {
  const normalized = rawPath
    .replace(/\\/g, '/')
    .split('/')
    .map((seg) => seg.trim())
    .filter((seg) => seg.length > 0 && seg !== '.' && seg !== '..')
    .join('/');
  return normalized || 'archivo.bin';
}

function deduplicatePath(path: string, seen: Set<string>): string {
  if (!seen.has(path)) {
    seen.add(path);
    return path;
  }
  const dotIdx = path.lastIndexOf('.');
  const slashIdx = path.lastIndexOf('/');
  const hasExt = dotIdx > slashIdx && dotIdx > 0;
  const base = hasExt ? path.slice(0, dotIdx) : path;
  const ext = hasExt ? path.slice(dotIdx) : '';
  let n = 2;
  while (seen.has(`${base}_${n}${ext}`)) {
    n += 1;
  }
  const unique = `${base}_${n}${ext}`;
  seen.add(unique);
  return unique;
}

/**
 * Packages one or more binary entries into a genuine `.zip` archive (STORE method 0).
 */
export function buildZipArchive(entries: readonly ZipEntryInput[]): ZipArchiveResult {
  const enc = new TextEncoder();
  const seenPaths = new Set<string>();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  const normalizedPaths: string[] = [];

  let localOffset = 0;
  let totalUncompressedBytes = 0;

  for (const entry of entries) {
    const cleanPath = deduplicatePath(sanitizeZipPath(entry.path), seenPaths);
    normalizedPaths.push(cleanPath);
    const nameBytes = enc.encode(cleanPath);
    const data = entry.data;
    const crc = computeIeeeCrc32(data);
    const size = data.byteLength;
    totalUncompressedBytes += size;
    const { dosTime, dosDate } = encodeDosDateTime(entry.modifiedAt ?? new Date());

    // Local File Header (30 bytes + filename)
    const localHeader = new Uint8Array(30 + nameBytes.byteLength);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // PK\x03\x04
    lv.setUint16(4, 20, true); // version needed to extract (2.0)
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // compression method: 0 (STORE)
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true); // compressed size
    lv.setUint32(22, size, true); // uncompressed size
    lv.setUint16(26, nameBytes.byteLength, true);
    lv.setUint16(28, 0, true); // extra field length
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, data);

    // Central Directory Header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.byteLength);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true); // PK\x01\x02
    cv.setUint16(4, 20, true); // version made by
    cv.setUint16(6, 20, true); // version needed
    cv.setUint16(8, 0x0800, true); // UTF-8 flag
    cv.setUint16(10, 0, true); // method: STORE
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.byteLength, true);
    cv.setUint16(30, 0, true); // extra len
    cv.setUint16(32, 0, true); // comment len
    cv.setUint16(34, 0, true); // disk number start
    cv.setUint16(36, 0, true); // internal attrs
    cv.setUint32(38, 0, true); // external attrs
    cv.setUint32(42, localOffset, true); // relative offset of local header
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    localOffset += localHeader.byteLength + size;
  }

  let centralSize = 0;
  for (const c of centralParts) centralSize += c.byteLength;

  // End of Central Directory Record (22 bytes)
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); // PK\x05\x06
  ev.setUint16(4, 0, true); // number of this disk
  ev.setUint16(6, 0, true); // disk where central dir starts
  ev.setUint16(8, entries.length, true); // entries on this disk
  ev.setUint16(10, entries.length, true); // total entries
  ev.setUint32(12, centralSize, true); // size of central dir
  ev.setUint32(16, localOffset, true); // offset of central dir
  ev.setUint16(20, 0, true); // archive comment length

  const totalBytes = localOffset + centralSize + eocd.byteLength;
  const out = new Uint8Array(totalBytes);
  let pos = 0;
  for (const part of localParts) {
    out.set(part, pos);
    pos += part.byteLength;
  }
  for (const part of centralParts) {
    out.set(part, pos);
    pos += part.byteLength;
  }
  out.set(eocd, pos);

  return {
    bytes: out,
    blob: new Blob([out], { type: 'application/zip' }),
    entryCount: entries.length,
    totalUncompressedBytes,
    normalizedPaths,
  };
}
