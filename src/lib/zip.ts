// oxTARA — minimal ZIP writer for the OOXML exports (xlsx.ts, docx.ts).
//
// Both Office Open XML formats are ZIP containers, and Excel, Word, LibreOffice, Numbers and
// Pages all open archives whose entries are *stored* (method 0, uncompressed) — so this
// ~100-line deterministic writer replaces a zip dependency entirely. It keeps the app's
// zero-runtime-dependency posture (a security workbench should not pull a decompression
// stack for its exports) and gives byte-stable output for the same input: fixed entry
// timestamps, entries written in the order given, no extra fields. Compression can be added
// behind `zipSync` later without any caller changing.

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** Standard IEEE CRC-32 (same polynomial zlib uses); `crc32("123456789")` is `0xCBF43926`. */
export function crc32(data: Uint8Array): number {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < data.length; i++) crc = CRC_TABLE[(crc ^ data[i]) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

// Fixed DOS date/time 1980-01-01 00:00 — the earliest a DOS timestamp can represent. Real
// modification times would make export bytes differ run to run for identical content; a
// fixed stamp keeps `zipSync` deterministic and unit-pinnable. The document's own creation
// time is carried honestly inside the OOXML docProps, not in the container.
const DOS_TIME = 0;
const DOS_DATE = (1 << 5) | 1; // (1980 - 1980) << 9 | month 1 << 5 | day 1

const LOCAL_HEADER_SIG = 0x04034b50;
const CENTRAL_HEADER_SIG = 0x02014b50;
const ENTRIES_END_SIG = 0x06054b50;
const UTF8_FLAG = 0x0800;

/**
 * Packs entries into a stored-method ZIP archive. Throws on duplicate names or a name that
 * is not pure ASCII (none of the OOXML part names we write are; UTF-8 flag is still set so
 * the intent is explicit if that ever changes).
 */
export function zipSync(entries: ZipEntry[]): Uint8Array {
  const seen = new Set<string>();
  for (const entry of entries) {
    if (seen.has(entry.name)) throw new Error(`duplicate zip entry: ${entry.name}`);
    seen.add(entry.name);
    // Enforced, not just documented: every caller today passes fixed OOXML part names
    // (pure ASCII). The duplicate guard above must run on the same bytes the archive
    // stores, so names are encoded verbatim below — never xmlEscape'd.
    // eslint-disable-next-line no-control-regex -- NUL is the first byte of the checked ASCII range
    if (!/^[\x00-\x7F]*$/.test(entry.name)) throw new Error(`non-ASCII zip entry name: ${entry.name}`);
  }
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const put16 = (view: DataView, position: number, value: number) => view.setUint16(position, value, true);
  const put32 = (view: DataView, position: number, value: number) => view.setUint32(position, value >>> 0, true);

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const checksum = crc32(entry.data);
    const local = new Uint8Array(30 + nameBytes.length);
    const localView = new DataView(local.buffer);
    put32(localView, 0, LOCAL_HEADER_SIG);
    put16(localView, 4, 20); // version needed: 2.0
    put16(localView, 6, UTF8_FLAG);
    put16(localView, 8, 0); // method: store
    put16(localView, 10, DOS_TIME);
    put16(localView, 12, DOS_DATE);
    put32(localView, 14, checksum);
    put32(localView, 18, entry.data.length);
    put32(localView, 22, entry.data.length);
    put16(localView, 26, nameBytes.length);
    put16(localView, 28, 0); // extra length
    local.set(nameBytes, 30);
    parts.push(local, entry.data);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(centralHeader.buffer);
    put32(centralView, 0, CENTRAL_HEADER_SIG);
    put16(centralView, 4, 20); // version made by
    put16(centralView, 6, 20); // version needed
    put16(centralView, 8, UTF8_FLAG);
    put16(centralView, 10, 0); // method: store
    put16(centralView, 12, DOS_TIME);
    put16(centralView, 14, DOS_DATE);
    put32(centralView, 16, checksum);
    put32(centralView, 20, entry.data.length);
    put32(centralView, 24, entry.data.length);
    put16(centralView, 28, nameBytes.length);
    put16(centralView, 30, 0); // extra
    put16(centralView, 32, 0); // comment
    put16(centralView, 34, 0); // disk start
    put16(centralView, 36, 0); // internal attributes
    put32(centralView, 38, 0); // external attributes
    put32(centralView, 42, offset);
    centralHeader.set(nameBytes, 46);
    central.push(centralHeader);

    offset += local.length + entry.data.length;
  }

  const centralSize = central.reduce((total, chunk) => total + chunk.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  put32(endView, 0, ENTRIES_END_SIG);
  put16(endView, 4, 0); // disk
  put16(endView, 6, 0); // disk with central directory
  put16(endView, 8, entries.length);
  put16(endView, 10, entries.length);
  put32(endView, 12, centralSize);
  put32(endView, 16, offset); // central-directory offset
  put16(endView, 20, 0); // comment length
  return concat([...parts, ...central, end]);
}

function concat(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
  let position = 0;
  for (const chunk of chunks) {
    out.set(chunk, position);
    position += chunk.length;
  }
  return out;
}
