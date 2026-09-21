import { describe, expect, it } from "vitest";
import { readZipParts } from "./ooxml-test-utils";
import { buildXlsx, columnLetter, type XlsxSheet } from "./xlsx";

const sheet: XlsxSheet = {
  name: "Risk register",
  columns: [
    { header: "Record ref" },
    { header: "Initial risk" },
    { header: "Rationale", wrap: true },
    { header: "Feasibility method" },
  ],
  rows: [
    ["AP-001 & <paths>", 4, "Elapsed time dominates — the window is wide", "max"],
    ["AP-002", null, "Needs assessment", "average"],
  ],
};

function parts() {
  return readZipParts(buildXlsx([sheet]));
}

describe("columnLetter", () => {
  it("maps indexes to spreadsheet column labels", () => {
    expect(columnLetter(0)).toBe("A");
    expect(columnLetter(25)).toBe("Z");
    expect(columnLetter(26)).toBe("AA");
    expect(columnLetter(51)).toBe("AZ");
    expect(columnLetter(52)).toBe("BA");
  });
});

describe("buildXlsx", () => {
  it("writes the expected part set and content types", () => {
    const map = parts();
    expect([...map.keys()].sort()).toEqual([
      "[Content_Types].xml",
      "_rels/.rels",
      "docProps/app.xml",
      "docProps/core.xml",
      "xl/_rels/workbook.xml.rels",
      "xl/styles.xml",
      "xl/workbook.xml",
      "xl/worksheets/sheet1.xml",
    ]);
    expect(map.get("[Content_Types].xml")).toContain('PartName="/xl/worksheets/sheet1.xml"');
    expect(map.get("[Content_Types].xml")).toContain('ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"');
  });

  it("names the sheet in the workbook", () => {
    expect(parts().get("xl/workbook.xml")).toContain('name="Risk register"');
  });

  it("types numbers as numeric cells and text as inline strings", () => {
    const xml = parts().get("xl/worksheets/sheet1.xml")!;
    expect(xml).toContain('<c r="B2" s="2"><v>4</v></c>');
    expect(xml).not.toContain('<c r="B2" s="2" t="inlineStr">');
    expect(xml).toContain('<c r="A2" s="2" t="inlineStr"><is><t xml:space="preserve">AP-001 &amp; &lt;paths&gt;</t></is></c>');
  });

  it("skips null cells but keeps their column peers", () => {
    const xml = parts().get("xl/worksheets/sheet1.xml")!;
    expect(xml).toContain('<c r="C3" s="3" t="inlineStr"><is><t xml:space="preserve">Needs assessment</t></is></c>');
    expect(xml).not.toContain('r="B3"');
  });

  it("styles the header row, freezes it and adds an autofilter over the used range", () => {
    const xml = parts().get("xl/worksheets/sheet1.xml")!;
    expect(xml).toContain('<c r="A1" s="1"');
    expect(xml).toContain('<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>');
    expect(xml).toContain('<autoFilter ref="A1:D3"/>');
    expect(xml).toContain('<dimension ref="A1:D3"/>');
  });

  it("uses the wrap style only on wrap-flagged columns", () => {
    const xml = parts().get("xl/worksheets/sheet1.xml")!;
    expect(xml).toContain('<c r="C2" s="3"');
    expect(xml).toContain('<c r="A2" s="2"');
  });

  it("strips XML-invalid control characters from cell text", () => {
    const dirty = buildXlsx([{
      name: "S",
      columns: [{ header: "Text" }],
      rows: [["bad \u0001 control \u000B chars"]],
    }]);
    const xml = readZipParts(dirty).get("xl/worksheets/sheet1.xml")!;
    expect(xml).toContain("bad  control  chars");
    expect(xml).not.toContain("\u0001");
  });

  it("caps and sanitizes sheet names", () => {
    const map = readZipParts(buildXlsx([{
      name: "A very long sheet name that definitely exceeds Excel's 31 character limit",
      columns: [{ header: "X" }],
      rows: [],
    }]));
    const workbook = map.get("xl/workbook.xml")!;
    const name = /name="([^"]+)"/.exec(workbook)![1];
    expect(name.length).toBeLessThanOrEqual(31);
  });

  it("rejects an empty sheet list and duplicate sanitized names", () => {
    expect(() => buildXlsx([])).toThrow(/at least one sheet/);
    expect(() => buildXlsx([
      { name: "A/B", columns: [{ header: "X" }], rows: [] },
      { name: "A:B", columns: [{ header: "X" }], rows: [] },
    ])).toThrow(/distinct sheet names/);
  });

  it("is deterministic without meta timestamps", () => {
    const first = buildXlsx([sheet]);
    const second = buildXlsx([sheet]);
    expect([...first]).toEqual([...second]);
  });

  it("carries the title and creation time into the core properties when given", () => {
    const map = readZipParts(buildXlsx([sheet], { title: "Zonal — risk register", createdAt: "2026-09-21T10:00:00Z" }));
    const core = map.get("docProps/core.xml")!;
    expect(core).toContain("<dc:title>Zonal — risk register</dc:title>");
    expect(core).toContain('<dcterms:created xsi:type="dcterms:W3CDTF">2026-09-21T10:00:00Z</dcterms:created>');
  });
});
