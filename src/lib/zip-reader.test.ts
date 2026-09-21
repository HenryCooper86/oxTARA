import { describe, expect, it } from "vitest";
import { readZip } from "./zip-reader";
import { zipSync } from "./zip";
import { ZIP_BIG, ZIP_COMPRESSED, ZIP_DESCRIPTOR } from "./__fixtures__/ooxml-fixtures";

const decoder = new TextDecoder();

describe("readZip", () => {
  it("reads oxTARA's own stored-method archives", () => {
    const archive = zipSync([{ name: "a.txt", data: new TextEncoder().encode("stored content") }]);
    expect(decoder.decode(readZip(archive).get("a.txt")!)).toBe("stored content");
  });

  it("inflates DEFLATE entries from real compressors", () => {
    const parts = readZip(ZIP_COMPRESSED);
    expect(decoder.decode(parts.get("xl/workbook.xml")!)).toBe("<workbook/>".repeat(40));
    expect(parts.get("xl/worksheets/sheet1.xml")!.length).toBe("<sheet>".length + 2000 + "</sheet>".length);
  });

  it("reads data-descriptor entries whose local sizes are zero", () => {
    expect(decoder.decode(readZip(ZIP_DESCRIPTOR).get("later.bin")!)).toBe("descriptor-flagged payload");
  });

  it("rejects a non-zip buffer, a truncated archive and a CRC mismatch", () => {
    expect(() => readZip(new TextEncoder().encode("plain text, not a zip"))).toThrow(/not a zip archive/);
    expect(() => readZip(ZIP_BIG.subarray(0, ZIP_BIG.length - 60))).toThrow();
    // Flip a byte inside the first entry's compressed data (name "xl/workbook.xml" → data
    // starts at 30 + 15); either the inflator or the CRC check must reject the archive.
    const corrupt = ZIP_COMPRESSED.slice();
    corrupt[46] ^= 0xff;
    expect(() => readZip(corrupt)).toThrow();
  });

  it("refuses encrypted entries", () => {
    const archive = zipSync([{ name: "secret", data: new Uint8Array(0) }]);
    // The central directory sits after the data; set the encryption flag on its first entry.
    const centralOffset = archive.length - 22 - (46 + "secret".length);
    const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
    view.setUint16(centralOffset + 8, view.getUint16(centralOffset + 8, true) | 0x0001, true);
    expect(() => readZip(archive)).toThrow(/encrypted/);
  });
});
