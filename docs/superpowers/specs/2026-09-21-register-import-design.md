# Excel/CSV register import — design

Date: 2026-09-21. Audience: automotive security engineers doing daily ISO/SAE 21434 TARA work
(see `docs/product/2026-09-07-engineering-workflow.md`). Second increment of the interchange
track, following office export: nobody starts a TARA greenfield, so the switching moment is
being able to **bootstrap oxTARA from material a team already has** — an existing Excel risk
register, a CSV export from another tool, or oxTARA's own `.xlsx` round-tripped back in.

## 1. Goal

**Analysis → Risk register → Import rows…** reads a `.csv` or `.xlsx` file, previews exactly
what will happen row by row, and on confirmation creates the missing analysis scaffolding —
items, assets, threat scenarios and attack paths — matched against existing records by record
ref first and name second, in **one undo-able edit**.

Success: an engineer with an OEM template register in Excel imports it into a fresh project,
sees a preview table saying which items/assets/threats/paths will be created and which match
existing records, imports, and the TARA workspace + register now contain those records flagged
"Needs assessment" (never with invented ratings); importing oxTARA's own export back into the
project it came from matches every row and creates nothing; both CSV and XLSX paths work in the
desktop shell and the browser. Zero new dependencies (a DEFLATE decompressor and ZIP reader are
pure TS, ~350 lines, mirroring the zero-dependency export writer).

## 2. Reading the files

1. **`src/lib/inflate.ts` (new, pure).** RFC 1951 DEFLATE decompression (`inflate`), the
   standard fixed+dynamic Huffman "puff"-style implementation. The *only* place decompression
   exists; tests round-trip fixtures compressed by Node's `zlib.deflateRawSync` (fixed and
   dynamic blocks, stored blocks, empty input, large random buffer).
2. **`src/lib/zip-reader.ts` (new, pure).** `readZip(bytes): Map<string, Uint8Array>` over local
   file headers — method 0 (stored) and 8 (deflate, via `inflate`), UTF-8 names, sizes from the
   local header and the central directory (cross-checked; a mismatch is an error, not a guess).
   Data-descriptor (flag bit 3) entries are read by scanning to the next signature after the
   declared compressed size when the local header sizes are zero. CRC-32 verified per entry via
   `crc32` from zip.ts.
3. **`src/lib/xlsx-reader.ts` (new, pure).** `readWorkbook(bytes): { sheets: Record<string, string | number | boolean | null>[][] }`
   — parses `xl/workbook.xml` (sheet names + rel ids), `xl/_rels/workbook.xml.rels`, shared
   strings (`xl/sharedStrings.xml`, both `<t>` and rich-text `<r><t>` runs), and each worksheet:
   inline strings, `t="s"` shared-string refs, `t="str"` formula strings, `t="b"`, numbers, and
   empty cells (grid-spaced by the `r` attribute; missing cells are null). Dates and styles are
   out of scope: the register columns are text and integers. Unknown constructs degrade to null,
   never throw mid-file.
4. **`src/lib/csv.ts` (new, pure).** RFC 4180 parser: quoted fields, embedded commas/newlines/
   doubled quotes, CRLF and LF, a trailing newline, and a leading UTF-8 BOM (`\uFEFF`), which
   oxTARA's own CSV export writes. One subtle rule: a bare `\r` inside a quoted field is
   preserved; outside quotes `\r\n` and `\n` both end records.
5. **`src/lib/file-exchange.ts`** gains `pickBinaryFile(filterName, extensions)` mirroring
   `pickTextFile`: Tauri → new Rust `read_binary_file` command returning a byte array; browser →
   hidden `<input type="file">` + `FileReader`/`arrayBuffer()`.

## 3. The semantic layer: what an imported row means

**`src/lib/register-import.ts` (new, pure)** owns both the preview and the apply, so the file
format layer stays dumb:

- **`parseRegisterGrid(grid)`** takes a header row + data rows (from either reader), locates
  columns by header name case-insensitively — recognizing oxTARA's own export headers
  (`Item`, `Asset`, `Threat`, `Attack path`, `Record ref`, `Threat ref`, `STRIDE`, `Treatment`,
  `Feasibility rationale`) plus the common synonyms engineers actually have (`Item definition`,
  `Threat scenario`, `Attack Path/Vector`, `Damage scenario`? — no: damage scenarios are not in
  a flat register and are not invented) — and produces typed rows: `{ item, asset, threat,
  path?, ref?, threatRef?, stride?, treatment?, rationale? }` with per-row warnings for values
  it could not use (unknown STRIDE label, blank threat). Rows with a blank threat are skipped
  with a warning (there is nothing to hang them on). Risk columns are **deliberately not
  imported**: risk is computed from evidence a flat register does not carry; the preview says
  this once, in one sentence, not per row.
- **`planRegisterImport(project, rows)`** produces the preview: per row, `matched` (an existing
  path/threat by ref, else by exact item+asset+threat+path-name chain) or `creates` listing the
  records that would be created (`item`, `asset`, `threat`, `path` — a path row on a matched
  threat whose path title is new creates just the path). STRIDE is applied only to newly
  created threats (a matched threat keeps its own classification); rationale becomes the new
  path's `feasibilityRationale`; a recognized `Treatment` label
  (avoid/reduce/share/retain) is recorded as **nothing** — a treatment decision requires
  rationale and an engineer, so treatment text is ignored with a warning naming the column.
- **`applyRegisterImport(project, rows)`** performs exactly what the plan said as one mutation
  through the store's existing `mutateProject` (label `Import register rows`): creates records
  with `newItem`/`newAsset`/`newThreat`/`newAttackPath` defaults (everything unassessed),
  appends created paths to their threat, and never edits an existing record except appending a
  new path to an existing threat. Record refs are assigned by the existing ref machinery at
  creation, exactly as if the engineer had typed the row by hand.

## 4. UI

`RiskRegister.tsx` header gains **Import rows…** (visible in register mode, no project data
needed beyond the open project): file pick → `RegisterImportDialog` (new component) showing
summary sentences (N rows · M matched · K new records · warnings), the first 25 rows as a
preview table with per-row outcome, and Import/Cancel. Import applies one mutation, toasts
`Imported N register rows`, closes. Errors (not a zip, not a workbook, no recognizable header
row) surface as a toast and keep the dialog open with the message. The dialog is inert without
a file. No settings, no shortcuts, no changes to any other surface.

## 5. Non-goals (deliberate)

- No import of risk values, impact ratings or feasibility metrics — computed risk stays
  evidence-derived; importing numbers without evidence would launder someone else's ratings
  into oxTARA's risk claims.
- No treatment-decision import (an engineer records those, with rationale).
- No XLSX *writing* changes, no docx import, no project-package import changes (unchanged),
  no merge UI beyond match-by-ref/name, no localization of headers beyond the listed synonyms.
- No new stored project fields, fingerprint effects or gates: an import is ordinary project
  data creation, undo-able like typing.

## 6. Validation

Unit tests per module (inflate round-trips, zip reader over zip.ts's own output *and* over
zlib-deflated fixtures, xlsx reader over hand-built minimal workbooks incl. shared strings and
a real Excel-written shape, CSV edge cases, plan/apply semantics incl. the re-import-own-export
match-everything case and the no-blank-threat rule), plus a browser run: import the office-export
evidence `.xlsx` into a fresh project, verify rows created and flagged unassessed, and re-import
the freshly exported file matching everything. Gates: typecheck, styles, full suite, build,
cargo (new `read_binary_file` + test). Evidence under `artifacts/register-import-2026-09-21/`.
