import { describe, expect, it } from "vitest";
import { parseCsv } from "./csv";
import { parseRegisterGrid, readRegisterFile } from "./register-import";

describe("import error messages", () => {
  const bytes = (source: string) => new TextEncoder().encode(source);
  const message = (name: string, source: string) => {
    try {
      const file = readRegisterFile({ name, bytes: bytes(source) });
      if (!("text" in file)) throw new Error("expected text");
      parseRegisterGrid(parseCsv(file.text, { keepBlankRows: true, separator: file.separator }));
    } catch (error) {
      return (error as Error).message;
    }
    throw new Error("expected an error");
  };

  it("says an empty file is empty", () => {
    expect(message("empty.csv", "")).toMatch(/^This file is empty/);
    expect(message("blank.csv", "\n\n")).toMatch(/^This file is empty/);
  });

  it("lists the columns found when the threat column is missing", () => {
    const text = message("odd.csv", "Item,Asset\nA,B");
    expect(text).toMatch(/^No threat scenario column found/);
    expect(text).toContain("Columns found: “Item”, “Asset”.");
    expect(message("notes.txt", "hello world")).toContain("“hello world”");
  });

  it("explains why a reference-only file needs a threat name column", () => {
    const text = message("refs.csv", "Record ref,Threat ref\nAP-001,TS-001");
    expect(text).toMatch(/^A threat scenario name column is required/);
    expect(text).toContain("Columns found: “Record ref”, “Threat ref”.");
  });

  it("wraps a junk .xlsx without leading with the zip library's wording", () => {
    let error: Error | undefined;
    try { readRegisterFile({ name: "junk.xlsx", bytes: bytes("not a zip") }); } catch (caught) { error = caught as Error; }
    expect(error?.message).toMatch(/^This file is not a valid Excel workbook \(\.xlsx\)\./);
    expect(error?.message.split(" Detail:")[0]).not.toMatch(/zip/);
  });
});
