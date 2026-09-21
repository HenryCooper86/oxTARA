import { describe, expect, it } from "vitest";
import { parseCsv } from "./csv";

describe("parseCsv", () => {
  it("parses plain rows with CRLF", () => {
    expect(parseCsv("a,b,c\r\nd,e,f\r\n")).toEqual([["a", "b", "c"], ["d", "e", "f"]]);
  });

  it("keeps a final record without a trailing newline and drops none for having one", () => {
    expect(parseCsv("a,b\nc,d")).toEqual([["a", "b"], ["c", "d"]]);
    expect(parseCsv("a,b\n")).toEqual([["a", "b"]]);
  });

  it("handles quoted fields with commas, quotes and newlines", () => {
    expect(parseCsv('"a,b","he said ""hi""","line1\nline2",x')).toEqual([
      ["a,b", 'he said "hi"', "line1\nline2", "x"],
    ]);
  });

  it("strips the UTF-8 BOM oxTARA's export writes", () => {
    expect(parseCsv("\uFEFFItem,Asset\r\nVehicle,Gateway")).toEqual([["Item", "Asset"], ["Vehicle", "Gateway"]]);
  });

  it("treats LF alone as a record end and drops blank separator lines", () => {
    expect(parseCsv("one,two\n\nthree,four\n")).toEqual([["one", "two"], ["three", "four"]]);
  });

  it("keeps empty unquoted fields and single-column rows", () => {
    expect(parseCsv("a,,c")).toEqual([["a", "", "c"]]);
    expect(parseCsv("just one")).toEqual([["just one"]]);
  });

  it("treats an empty input as no records and rejects an unterminated quote", () => {
    expect(parseCsv("")).toEqual([]);
    expect(() => parseCsv('"starts but never ends')).toThrow(/unterminated/);
  });
});
