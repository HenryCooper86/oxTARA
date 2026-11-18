import { describe, expect, it } from "vitest";
import { buildXlsx } from "./xlsx";
import { zipSync } from "./zip";
import { readWorkbook, readWorkbookSheets } from "./xlsx-reader";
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

  it("preserves workbook tab order and resolves worksheets regardless of XML attribute order", () => {
    const parts = {
      "xl/workbook.xml": `<workbook><sheets><sheet r:id="r2" name="2026"/><sheet r:id="rc" name="Chart"/><sheet r:id="r1" name="2025"/></sheets></workbook>`,
      "xl/_rels/workbook.xml.rels": `<Relationships>
        <Relationship Target="/xl/worksheets/two.xml" Type="sheet/worksheet" Id="r2"/>
        <Relationship Target="chartsheets/chart.xml" Type="sheet/chartsheet" Id="rc"/>
        <Relationship Target="worksheets/one.xml" Type="sheet/worksheet" Id="r1"/>
      </Relationships>`,
      "xl/worksheets/two.xml": '<row r="1"><c r="A1"><v>2</v></c></row>',
      "xl/worksheets/one.xml": '<row r="1"><c r="A1"><v>1</v></c></row>',
      "xl/chartsheets/chart.xml": "<chartsheet/>",
    };
    const archive = zipSync(Object.entries(parts).map(([name, xml]) => ({ name, data: new TextEncoder().encode(xml) })));
    expect(readWorkbookSheets(archive)).toEqual([{ name: "2026", grid: [[2]] }, { name: "2025", grid: [[1]] }]);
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
