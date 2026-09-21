// oxTARA — RFC 4180 CSV parsing for the register import (the counterpart of `csvCell` in
// risk-register.ts, which does the writing). Handles quoted fields with embedded commas,
// quotes and newlines, CRLF/LF/CBare-R line ends, a trailing end-of-record newline, and the
// UTF-8 BOM oxTARA's own export prepends so a re-import reads back cleanly.

export type CsvCell = string;

/**
 * Parses CSV text into records. Every field is a string (numbers stay strings; the import
 * layer decides what types mean). A final record without a trailing newline is kept; a
 * trailing newline does not create an empty record; an entirely empty input is `[]`.
 */
export function parseCsv(text: string): CsvCell[][] {
  const source = text.replace(/^\uFEFF/, "");
  const records: CsvCell[][] = [];
  let field = "";
  let record: CsvCell[] = [];
  let inQuotes = false;
  let fieldWasQuoted = false;
  const endField = () => {
    record.push(field);
    field = "";
    fieldWasQuoted = false;
  };
  const endRecord = () => {
    endField();
    // A record of one empty, unquoted field is the blank line between records — dropped.
    if (record.length === 1 && record[0] === "" && !fieldWasQuoted) {
      record = [];
      return;
    }
    records.push(record);
    record = [];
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
    if (char === ",") {
      endField();
      continue;
    }
    if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i++;
      endRecord();
      continue;
    }
    field += char;
  }
  if (inQuotes) throw new Error("unterminated quoted field in CSV");
  if (field !== "" || record.length > 0) endRecord();
  return records;
}
