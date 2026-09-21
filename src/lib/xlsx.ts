// oxTARA — minimal XLSX writer (zero dependencies, see zip.ts for the container).
//
// Produces the part set a spreadsheet needs to open everywhere (Excel, LibreOffice,
// Numbers, Google Sheets): one worksheet per sheet with inline strings (no shared-string
// part to keep in sync), a three-style palette (header / bordered cell / wrapped cell),
// a frozen header row and an autofilter over the used range — the things a review board
// expects from a register. Cell types are typed, not parsed: numbers stay numbers (and are
// therefore sortable), text is never interpreted as a formula, so the CSV exports'
// formula-prefix neutralization has no equivalent to do here.
import { xmlEscape } from "./xml";
import { zipSync } from "./zip";

export type XlsxCell = string | number | boolean | null;

export interface XlsxColumn {
  header: string;
  /** Fixed column width in Excel character units; defaults to a length-derived width. */
  width?: number;
  /** Wrap long text in this column (rationale/description fields) instead of clipping. */
  wrap?: boolean;
}

export interface XlsxSheet {
  name: string;
  columns: XlsxColumn[];
  rows: XlsxCell[][];
}

export interface XlsxMeta {
  title?: string;
  /** W3CDTF timestamp for the core properties; omitted from the file when absent. */
  createdAt?: string;
}

const CONTENT_TYPES = (sheetCount: number): string => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${Array.from({ length: sheetCount }, (_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`;

const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`;

const WORKBOOK = (names: string[]): string => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((name, i) => `<sheet name="${xmlEscape(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`;

const WORKBOOK_RELS = (sheetCount: number): string => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${Array.from({ length: sheetCount }, (_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheetCount + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;

// xf indices used by the cell writer below: 0 default, 1 header, 2 bordered top-aligned,
// 3 bordered top-aligned + wrap.
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><color rgb="FF1F2937"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><color rgb="FF111827"/><name val="Calibri"/><family val="2"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE7E6E6"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFB9B9B9"/></left><right style="thin"><color rgb="FFB9B9B9"/></right><top style="thin"><color rgb="FFB9B9B9"/></top><bottom style="thin"><color rgb="FFB9B9B9"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

const APP = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>oxTARA</Application></Properties>`;

function coreProps(meta: XlsxMeta | undefined): string {
  const created = meta?.createdAt
    ? `<dcterms:created xsi:type="dcterms:W3CDTF">${xmlEscape(meta.createdAt)}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${xmlEscape(meta.createdAt)}</dcterms:modified>`
    : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">${meta?.title ? `<dc:title>${xmlEscape(meta.title)}</dc:title>` : ""}<dc:creator>oxTARA</dc:creator><cp:lastModifiedBy>oxTARA</cp:lastModifiedBy>${created}</cp:coreProperties>`;
}

/** 0 → A, 25 → Z, 26 → AA. */
export function columnLetter(index: number): string {
  let label = "";
  let n = index;
  do {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return label;
}

/** Excel sheet names are capped at 31 characters and forbid `[]:*?/\`. */
function sheetName(name: string): string {
  return (name.replace(/[\[\]:*?/\\]/g, " ").trim() || "Sheet1").slice(0, 31);
}

function columnWidth(column: XlsxColumn, columnIndex: number, rows: XlsxCell[][]): number {
  if (column.width !== undefined) return Math.max(3, Math.min(120, column.width));
  let longest = column.header.length;
  for (const row of rows) {
    const cell = row[columnIndex];
    if (cell !== null && cell !== undefined) longest = Math.max(longest, String(cell).length);
  }
  const capped = Math.max(9, Math.min(60, longest + 2));
  return column.wrap ? Math.max(capped, 28) : capped;
}

function cellXml(ref: string, style: number, value: XlsxCell): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "";
    return `<c r="${ref}" s="${style}"><v>${value}</v></c>`;
  }
  if (typeof value === "boolean") {
    return `<c r="${ref}" s="${style}" t="b"><v>${value ? 1 : 0}</v></c>`;
  }
  return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`;
}

function worksheet(sheet: XlsxSheet): string {
  const columnCount = sheet.columns.length;
  const lastColumn = columnLetter(Math.max(0, columnCount - 1));
  const lastRow = sheet.rows.length + 1;
  const usedRange = `A1:${lastColumn}${lastRow}`;
  const widths = sheet.columns.map((column, index) => {
    const width = columnWidth(column, index, sheet.rows);
    return `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`;
  }).join("");
  const headerRow = `<row r="1">${sheet.columns.map((column, index) => cellXml(`${columnLetter(index)}1`, 1, column.header)).join("")}</row>`;
  const dataRows = sheet.rows.map((row, rowIndex) => (
    `<row r="${rowIndex + 2}">${row.map((value, columnIndex) => {
      const column = sheet.columns[columnIndex];
      return cellXml(`${columnLetter(columnIndex)}${rowIndex + 2}`, column?.wrap ? 3 : 2, value);
    }).join("")}</row>`
  )).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="${usedRange}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${widths}</cols><sheetData>${headerRow}${dataRows}</sheetData><autoFilter ref="${usedRange}"/></worksheet>`;
}

/** Builds an .xlsx archive from the given sheets. Deterministic when `meta.createdAt` is absent. */
export function buildXlsx(sheets: XlsxSheet[], meta?: XlsxMeta): Uint8Array {
  if (!sheets.length) throw new Error("buildXlsx requires at least one sheet");
  const names = sheets.map((sheet) => sheetName(sheet.name));
  if (new Set(names).size !== names.length) throw new Error("buildXlsx requires distinct sheet names");
  const encoder = new TextEncoder();
  const part = (xml: string) => encoder.encode(xml);
  return zipSync([
    { name: "[Content_Types].xml", data: part(CONTENT_TYPES(sheets.length)) },
    { name: "_rels/.rels", data: part(ROOT_RELS) },
    { name: "docProps/core.xml", data: part(coreProps(meta)) },
    { name: "docProps/app.xml", data: part(APP) },
    { name: "xl/workbook.xml", data: part(WORKBOOK(names)) },
    { name: "xl/_rels/workbook.xml.rels", data: part(WORKBOOK_RELS(sheets.length)) },
    { name: "xl/styles.xml", data: part(STYLES) },
    ...sheets.map((sheet, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: part(worksheet(sheet)) })),
  ]);
}
