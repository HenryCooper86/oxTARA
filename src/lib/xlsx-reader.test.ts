import { describe, expect, it } from "vitest";
import { buildXlsx } from "./xlsx";
import { readWorkbook } from "./xlsx-reader";
import { XLSX_ENTITIES, XLSX_GAPS, XLSX_SHARED_STRINGS } from "./__fixtures__/ooxml-fixtures";

describe("readWorkbook", () => {
  it("round-trips oxTARA's own stored-method xlsx exports", () => {
    const archive = buildXlsx([{
      name: "Risk register",
      columns: [{ header: "Item" }, { header: "Initial risk" }],
      rows: [["Vehicle", 4], ["Chassis", "Needs assessment"]],
    }]);
    const sheets = readWorkbook(archive);
    expect(sheets["Risk register"]).toEqual([
      ["Item", "Initial risk"],
      ["Vehicle", 4],
      ["Chassis", "Needs assessment"],
    ]);
  });

  it("reads an Excel-style shared-strings workbook with DEFLATE entries", () => {
    const sheets = readWorkbook(XLSX_SHARED_STRINGS);
    expect(sheets.Register).toEqual([
      ["Item", "Risk", null, null],
      ["Vehicle & <fleet>", 4, true, "=SUM"],
    ]);
  });

  it("preserves grid positions: gaps become null cells, missing rows stay aligned", () => {
    expect(readWorkbook(XLSX_GAPS).Register).toEqual([
      ["A", null, "C"],
      [null, null, null],
      [null, "late", null],
    ]);
  });

  it("unescapes XML entities in cell text", () => {
    expect(readWorkbook(XLSX_ENTITIES).Register[0][0]).toBe("a & b <c> A");
  });

  it("throws for a non-workbook buffer", () => {
    expect(() => readWorkbook(new TextEncoder().encode("nope"))).toThrow(/not an xlsx workbook|not a zip/);
  });
});
