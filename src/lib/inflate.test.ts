import { describe, expect, it } from "vitest";
import { inflate } from "./inflate";
import { DEFLATE_BINARY, DEFLATE_BINARY_HEX, DEFLATE_DYNAMIC, DEFLATE_EMPTY, DEFLATE_FIXED, DEFLATE_FIXED_TEXT, DEFLATE_OVERLAP, DEFLATE_OVERLAP_TEXT, DEFLATE_STORED, DEFLATE_STORED_TEXT, dynamicFixtureText } from "./__fixtures__/ooxml-fixtures";

const decoder = new TextDecoder();

function hexBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

describe("inflate", () => {
  it("round-trips a fixed-block stream produced by zlib", () => {
    expect(decoder.decode(inflate(DEFLATE_FIXED))).toBe(DEFLATE_FIXED_TEXT);
  });

  it("round-trips a dynamic-Huffman stream and its 4,558-byte plaintext", () => {
    const expected = dynamicFixtureText();
    expect(expected.length).toBe(4558);
    const roundTripped = inflate(DEFLATE_DYNAMIC);
    expect(roundTripped.length).toBe(expected.length);
    expect(decoder.decode(roundTripped)).toBe(expected);
  });

  it("round-trips binary bytes including 0x00 and 0xff", () => {
    expect([...inflate(DEFLATE_BINARY)]).toEqual([...hexBytes(DEFLATE_BINARY_HEX)]);
  });

  it("round-trips an empty stream", () => {
    expect(inflate(DEFLATE_EMPTY).length).toBe(0);
  });

  it("expands runs via overlapping back-references (distance < length)", () => {
    expect(decoder.decode(inflate(DEFLATE_OVERLAP))).toBe(DEFLATE_OVERLAP_TEXT);
  });

  it("handles a stored (uncompressed, level-0) block", () => {
    expect(decoder.decode(inflate(DEFLATE_STORED))).toBe(DEFLATE_STORED_TEXT);
  });

  it("rejects a truncated stream and garbage input", () => {
    expect(() => inflate(DEFLATE_DYNAMIC.subarray(0, Math.floor(DEFLATE_DYNAMIC.length / 2)))).toThrow();
    expect(() => inflate(new TextEncoder().encode("not deflate at all"))).toThrow();
  });
});
