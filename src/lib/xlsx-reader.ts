// oxTARA — minimal XLSX reader (zero dependencies; see zip-reader.ts for the container and
// inflate.ts for DEFLATE). Produces plain grids (header row + data rows of
// string | number | boolean | null) per named sheet, covering the cell types a spreadsheet
// actually writes for register-shaped data: inline strings (oxTARA's writer), shared strings
// (Excel's default), formula result strings, booleans and numbers. Dates and styles are out
// of scope: a risk register's columns are text and integers.
//
// Parsing is tolerant by design: a cell shape this reader does not recognize becomes null
// rather than an exception, because one odd cell in row 300 must not cost the engineer the
// other 299 rows. Structural failures (not a zip, no workbook) still throw.
import { readZip } from "./zip-reader";

export type SheetCell = string | number | boolean | null;
export type SheetGrid = SheetCell[][];

function xmlText(value: string): string {
  return value
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

/** Concatenates every `<t>` run of a shared-string `<si>` (plain and rich-text forms). */
function sharedStrings(xml: string): string[] {
  const out: string[] = [];
  for (const si of xml.match(/<si>([\s\S]*?)<\/si>/g) ?? []) {
    out.push((si.match(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g) ?? [])
      .map((t) => xmlText(t.replace(/<t(?:\s[^>]*)?>/, "").replace(/<\/t>/, "")))
      .join(""));
  }
  return out;
}

function cellValue(raw: string | undefined, type: string | undefined, strings: string[]): SheetCell {
  if (raw === undefined) return null;
  if (type === "inlineStr" || type === "str") return raw;
  if (type === "s") {
    const index = Number(raw);
    return Number.isInteger(index) && index >= 0 && index < strings.length ? strings[index] : null;
  }
  if (type === "b") return raw === "1";
  if (type === "e") return null; // formula error cells carry no usable value
  const numeric = Number(raw);
  return Number.isFinite(numeric) ? numeric : null;
}

/** "BC12" → { column: 54, row: 12 }; invalid refs are null. */
function parseCellRef(ref: string): { column: number; row: number } | null {
  const match = /^([A-Z]+)(\d+)$/.exec(ref);
  if (!match) return null;
  let column = 0;
  for (const char of match[1]) column = column * 26 + (char.charCodeAt(0) - 64);
  return { column: column - 1, row: Number(match[2]) - 1 };
}

function sheetGrid(xml: string, strings: string[]): SheetGrid {
  const grid: SheetCell[][] = [];
  for (const rowMatch of xml.match(/<row[^>]*?>([\s\S]*?)<\/row>/g) ?? []) {
    const rowRef = /r="(\d+)"/.exec(rowMatch);
    const rowIndex = rowRef ? Number(rowRef[1]) - 1 : grid.length;
    const row: SheetCell[] = grid[rowIndex] ?? [];
    for (const cellMatch of rowMatch.matchAll(/<c([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attributes = cellMatch[1];
      const inner = cellMatch[2] ?? "";
      const ref = /r="([A-Z]+\d+)"/.exec(attributes)?.[1];
      const type = /t="([a-zA-Z]+)"/.exec(attributes)?.[1];
      const inline = type === "inlineStr" ? (/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/.exec(inner)?.[1] ?? "") : undefined;
      const value = inline ?? /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
      const cell = cellValue(value === undefined ? undefined : xmlText(value), type, strings);
      if (cell === null || !ref) continue;
      const position = parseCellRef(ref);
      if (!position || position.row !== rowIndex) continue;
      row[position.column] = cell;
    }
    grid[rowIndex] = row;
  }
  // Densify: fill holes with null (including entirely missing rows, which stay sparse in
  // `grid`) and pad every row to the widest row's length so consumers index columns positionally.
  const width = grid.reduce((max, row) => Math.max(max, row.length), 0);
  return Array.from({ length: grid.length }, (_, rowIndex) => {
    const row = grid[rowIndex] ?? [];
    return Array.from({ length: width }, (_, column) => row[column] ?? null);
  });
}

export interface WorkbookSheet {
  name: string;
  grid: SheetGrid;
}

function attributes(tag: string): Record<string, string> {
  return Object.fromEntries(Array.from(tag.matchAll(/([^\s=<>"']+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g),
    (match) => [match[1], xmlText(match[2] ?? match[3])]));
}

/** Retain tab order even when worksheet names are numeric. */
export function readWorkbookSheets(data: Uint8Array): WorkbookSheet[] {
  const parts = readZip(data);
  const workbook = parts.get("xl/workbook.xml");
  if (!workbook) throw new Error("not an xlsx workbook (missing xl/workbook.xml)");
  const workbookXml = new TextDecoder().decode(workbook);
  const relsXml = new TextDecoder().decode(parts.get("xl/_rels/workbook.xml.rels") ?? new Uint8Array(0));
  const relTarget = new Map<string, string>();
  for (const [tag] of relsXml.matchAll(/<Relationship\b[^>]*>/g)) {
    const { Id, Target, Type } = attributes(tag);
    if (Id && Target && (!Type || Type.endsWith("/worksheet"))) relTarget.set(Id, Target.replace(/^\//, ""));
  }
  const strings = sharedStrings(new TextDecoder().decode(parts.get("xl/sharedStrings.xml") ?? new Uint8Array(0)));
  const sheets: WorkbookSheet[] = [];
  for (const [tag] of workbookXml.matchAll(/<sheet\b[^>]*>/g)) {
    const sheet = attributes(tag);
    const target = relTarget.get(sheet["r:id"]);
    const part = target ? parts.get(target.startsWith("xl/") ? target : `xl/${target}`) : undefined;
    if (sheet.name && part) sheets.push({ name: sheet.name, grid: sheetGrid(new TextDecoder().decode(part), strings) });
  }
  if (!sheets.length) throw new Error("xlsx workbook has no readable worksheets");
  return sheets;
}

/** Named access for consumers that already know the worksheet. */
export function readWorkbook(data: Uint8Array): Record<string, SheetGrid> {
  return Object.fromEntries(readWorkbookSheets(data).map(({ name, grid }) => [name, grid]));
}
