import { describe, expect, it } from "vitest";
import { crc32, zipSync, type ZipEntry } from "./zip";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Minimal ZIP reader for stored entries — enough to round-trip what `zipSync` writes. */
function readStoredEntries(archive: Uint8Array): { name: string; data: Uint8Array }[] {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const entries: { name: string; data: Uint8Array }[] = [];
  let offset = 0;
  while (view.getUint32(offset, true) === 0x04034b50) {
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const compressedSize = view.getUint32(offset + 18, true);
    const method = view.getUint16(offset + 8, true);
    expect(method).toBe(0);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLength + extraLength;
    entries.push({
      name: decoder.decode(archive.subarray(nameStart, nameStart + nameLength)),
      data: archive.subarray(dataStart, dataStart + compressedSize),
    });
    offset = dataStart + compressedSize;
  }
  // The central directory follows the last entry's data, the EOCD follows that.
  expect(view.getUint32(offset, true)).toBe(0x02014b50);
  let centralOffset = offset;
  while (view.getUint32(centralOffset, true) === 0x02014b50) {
    const nameLength = view.getUint16(centralOffset + 28, true);
    const extraLength = view.getUint16(centralOffset + 30, true);
    const commentLength = view.getUint16(centralOffset + 32, true);
    centralOffset += 46 + nameLength + extraLength + commentLength;
  }
  expect(view.getUint32(centralOffset, true)).toBe(0x06054b50);
  expect(view.getUint16(centralOffset + 8, true)).toBe(entries.length);
  expect(view.getUint16(centralOffset + 10, true)).toBe(entries.length);
  expect(view.getUint32(centralOffset + 16, true)).toBe(offset); // central-directory offset = end of entry data
  return entries;
}

describe("crc32", () => {
  it("matches the canonical check vector", () => {
    expect(crc32(encoder.encode("123456789"))).toBe(0xCBF43926);
  });

  it("is empty-input stable", () => {
    expect(crc32(new Uint8Array(0))).toBe(0x00000000);
  });
});

describe("zipSync", () => {
  const entry = (name: string, text: string): ZipEntry => ({ name, data: encoder.encode(text) });

  it("round-trips stored entries with names and bytes intact", () => {
    const archive = zipSync([entry("a.txt", "hello"), entry("nested/b.xml", "<x>&amp;</x>")]);
    const entries = readStoredEntries(archive);
    expect(entries.map((found) => found.name)).toEqual(["a.txt", "nested/b.xml"]);
    expect(decoder.decode(entries[0].data)).toBe("hello");
    expect(decoder.decode(entries[1].data)).toBe("<x>&amp;</x>");
  });

  it("writes a CRC that matches the entry bytes", () => {
    const archive = zipSync([entry("[Content_Types].xml", "payload")]);
    const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
    expect(view.getUint32(14, true)).toBe(crc32(encoder.encode("payload")));
  });

  it("produces identical bytes for identical input", () => {
    const first = zipSync([entry("one", "same"), entry("two", "content")]);
    const second = zipSync([entry("one", "same"), entry("two", "content")]);
    expect([...first]).toEqual([...second]);
  });

  it("rejects duplicate entry names", () => {
    expect(() => zipSync([entry("same", "a"), entry("same", "b")])).toThrow(/duplicate zip entry/);
  });

  it("carries an empty entry without corrupting the following one", () => {
    const archive = zipSync([entry("empty", ""), entry("after", "x")]);
    const entries = readStoredEntries(archive);
    expect(entries[0].data.length).toBe(0);
    expect(decoder.decode(entries[1].data)).toBe("x");
  });

  it("stores names verbatim — ZIP names are not XML, so no xml-escaping", () => {
    // Before the fix the name ran through xmlEscape: `a&b.xml` was stored as
    // `a&amp;b.xml` while the duplicate guard checked the raw name, so two names that
    // escape to the same bytes would have collided silently.
    const archive = zipSync([entry("a&b<c>.xml", "payload")]);
    expect(readStoredEntries(archive).map((found) => found.name)).toEqual(["a&b<c>.xml"]);
  });

  it("rejects a non-ASCII entry name, as the docblock promises", () => {
    expect(() => zipSync([entry("présentation.xml", "x")])).toThrow(/non-ASCII zip entry name/);
    expect(() => zipSync([entry("ok.xml", "x"), entry("日本語.xml", "y")])).toThrow(/non-ASCII zip entry name/);
  });
});
