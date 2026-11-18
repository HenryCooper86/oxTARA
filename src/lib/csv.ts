// oxTARA — RFC 4180 CSV parsing for the register import (the counterpart of `csvCell` in
// risk-register.ts, which does the writing). Handles quoted fields with embedded commas,
// quotes and newlines, CRLF/LF/CBare-R line ends, a trailing end-of-record newline, and the
// UTF-8 BOM oxTARA's own export prepends so a re-import reads back cleanly.

export type CsvCell = string;
export type ColumnSeparator = "," | ";" | "\t";
interface CsvOptions {
  keepBlankRows?: boolean;
  separator?: ColumnSeparator;
}

/**
 * Parses CSV text into records. Every field is a string (numbers stay strings; the import
 * layer decides what types mean). A final record without a trailing newline is kept; a
 * trailing newline does not create an empty record; an entirely empty input is `[]`.
 */
export function parseCsv(text: string, options: CsvOptions = {}): CsvCell[][] {
  return Array.from(csvRecords(text, options));
}

export function* csvRecords(text: string, { keepBlankRows = false, separator = "," }: CsvOptions = {}): Generator<CsvCell[]> {
  const source = text.replace(/^\uFEFF/, "");
  let field = "";
  let record: CsvCell[] = [];
  let inQuotes = false;
  let fieldWasQuoted = false;
  // `endField` resets `fieldWasQuoted` as part of its reset, so it hands the flag back to
  // `endRecord` first: without that, the blank-line test below always saw `false` and a
  // record of one explicitly-quoted empty field (`""`) was dropped as if it were a blank line.
  const endField = () => {
    record.push(field);
    field = "";
    const wasQuoted = fieldWasQuoted;
    fieldWasQuoted = false;
    return wasQuoted;
  };
  const endRecord = () => {
    const lastFieldWasQuoted = endField();
    const completed = record;
    record = [];
    if (!keepBlankRows && completed.length === 1 && completed[0] === "" && !lastFieldWasQuoted) return null;
    return completed;
  };
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (inQuotes) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"' && field === "" && !fieldWasQuoted) {
      inQuotes = true;
      fieldWasQuoted = true;
      continue;
    }
    if (char === separator) {
      endField();
      continue;
    }
    if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i++;
      const completed = endRecord();
      if (completed) yield completed;
      continue;
    }
    field += char;
  }
  if (inQuotes) throw new Error("unterminated quoted field in CSV");
  // `fieldWasQuoted` still holds the final field's flag here (no endField ran yet), so a
  // file whose last line is exactly `""` flushes its record instead of vanishing.
  if (field !== "" || record.length > 0 || fieldWasQuoted) {
    const completed = endRecord();
    if (completed) yield completed;
  }
}
