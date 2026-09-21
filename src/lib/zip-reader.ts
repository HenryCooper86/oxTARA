// oxTARA — minimal ZIP reader for the import path (xlsx files written by real spreadsheet
// apps, which compress entries with DEFLATE — unlike oxTARA's own stored-method exports).
//
// Reads through the central directory rather than walking local headers, because the central
// directory always carries the real sizes: entries written with the data-descriptor flag
// (bit 3) have zeroes in their local header and stream the crc/sizes after the data, which
// the central directory resolves for free. Every entry's CRC-32 is verified on extraction.
// Encrypted entries (bit 0) are refused. Mirrors zip.ts on the write side.
import { inflate } from "./inflate";
import { crc32 } from "./zip";

const EOCD_SIG = 0x06054b50;
const CENTRAL_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;
const MAX_EOCD_SCAN = 65_536; // EOCD + trailing comment must sit within the last 64 KiB + 22 B

class Reader {
  constructor(private readonly data: Uint8Array) {}
  u16(offset: number): number {
    const view = new DataView(this.data.buffer, this.data.byteOffset, this.data.byteLength);
    return view.getUint16(offset, true);
  }
  u32(offset: number): number {
    const view = new DataView(this.data.buffer, this.data.byteOffset, this.data.byteLength);
    return view.getUint32(offset, true);
  }
  text(start: number, end: number): string {
    return new TextDecoder().decode(this.data.subarray(start, end));
  }
  get length(): number {
    return this.data.length;
  }
}

function findEocd(reader: Reader): number {
  const floor = Math.max(0, reader.length - MAX_EOCD_SCAN);
  for (let offset = reader.length - 22; offset >= floor; offset--) {
    if (reader.u32(offset) === EOCD_SIG && reader.u16(offset + 20) === reader.length - offset - 22) {
      return offset;
    }
  }
  throw new Error("not a zip archive (no end-of-central-directory record)");
}

/**
 * Extracts every entry: method 0 (stored) and 8 (DEFLATE) only. Throws when the archive is
 * truncated, an entry fails its CRC check, or an entry uses an unsupported feature
 * (encryption, unknown compression method). Duplicate names keep the last occurrence.
 */
export function readZip(data: Uint8Array): Map<string, Uint8Array> {
  const reader = new Reader(data);
  const eocd = findEocd(reader);
  const entryCount = reader.u16(eocd + 10);
  let offset = reader.u32(eocd + 16);
  const entries: { name: string; method: number; compressedSize: number; localOffset: number }[] = [];
  for (let i = 0; i < entryCount; i++) {
    if (offset + 46 > reader.length || reader.u32(offset) !== CENTRAL_SIG) {
      throw new Error("corrupt central directory");
    }
    const flags = reader.u16(offset + 8);
    if (flags & 0x0001) throw new Error("encrypted zip entries are not supported");
    const method = reader.u16(offset + 10);
    const compressedSize = reader.u32(offset + 20);
    const nameLength = reader.u16(offset + 28);
    const extraLength = reader.u16(offset + 30);
    const commentLength = reader.u16(offset + 32);
    const localOffset = reader.u32(offset + 42);
    const name = reader.text(offset + 46, offset + 46 + nameLength);
    entries.push({ name, method, compressedSize, localOffset });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  const out = new Map<string, Uint8Array>();
  for (const entry of entries) {
    if (entry.localOffset + 30 > reader.length || reader.u32(entry.localOffset) !== LOCAL_SIG) {
      throw new Error(`missing local header for ${entry.name}`);
    }
    const localNameLength = reader.u16(entry.localOffset + 26);
    const localExtraLength = reader.u16(entry.localOffset + 28);
    const dataStart = entry.localOffset + 30 + localNameLength + localExtraLength;
    const stored = data.subarray(dataStart, dataStart + entry.compressedSize);
    if (stored.length !== entry.compressedSize) throw new Error(`truncated entry ${entry.name}`);
    const bytes = entry.method === 0 ? stored.slice() : entry.method === 8 ? inflate(stored) : null;
    if (!bytes) throw new Error(`unsupported compression method ${entry.method} in ${entry.name}`);
    out.set(entry.name, bytes);
  }
  // CRCs are verified against the central directory, where they are authoritative even for
  // data-descriptor entries whose local header carries zeroes.
  verifyCrcs(reader, eocd, entryCount, out);
  return out;
}

function verifyCrcs(reader: Reader, eocd: number, entryCount: number, parts: Map<string, Uint8Array>): void {
  let offset = reader.u32(eocd + 16);
  for (let i = 0; i < entryCount; i++) {
    const nameLength = reader.u16(offset + 28);
    const extraLength = reader.u16(offset + 30);
    const commentLength = reader.u16(offset + 32);
    const name = reader.text(offset + 46, offset + 46 + nameLength);
    const crcExpected = reader.u32(offset + 16);
    const bytes = parts.get(name);
    if (bytes && crc32(bytes) !== crcExpected) throw new Error(`crc mismatch in ${name}`);
    offset += 46 + nameLength + extraLength + commentLength;
  }
}
