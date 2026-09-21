# Office Export Implementation Plan

**Goal:** Ship real `.docx` (TARA report) and `.xlsx` (risk + controls registers) exports with
zero new dependencies, from the same projections the Markdown/CSV exports use, through both
the native save dialog and the browser fallback.

**Architecture:** Three new pure modules under `src/lib` — `zip.ts` (deterministic STORE-method
ZIP writer + CRC-32), `xlsx.ts` and `docx.ts` (OOXML composers over tiny block models) — plus
`report-docx.ts` (fourth report renderer, walking the same sections as the Markdown report) and
`*RegisterXlsx` builders beside the existing CSV builders. A new Rust `write_binary_file`
command and a `saveBinaryFile` in file-exchange.ts carry the bytes out.

**Tech Stack:** Tauri v2 (one new command), React 19, TypeScript, Vitest (node environment),
style-token lint (no CSS changes expected).

**Spec:** `docs/superpowers/specs/2026-09-21-office-export-design.md`

## Global Constraints

- `src/lib/**` never imports from components/views; new modules import only within `src/lib`.
- Zero new npm dependencies and zero new cargo dependencies.
- Tests never assert on generated ids or timestamps; the ZIP writer is deterministic (fixed
  DOS timestamp) so byte-level assertions are allowed on the container but content assertions
  use structure/substring checks.
- All XML text passes the shared control-character-stripping `xmlEscape`; no raw user text is
  ever interpolated into XML.
- No stored project field, fingerprint, readiness calculation, gate or baseline changes.
- Gates before every commit: `npx tsc --noEmit`, `npm run lint:styles`, `npm run test:run`.

## File Structure

| File | Responsibility |
|---|---|
| `src/lib/zip.ts` (new) | `crc32`, `zipSync` — deterministic STORE-method ZIP |
| `src/lib/zip.test.ts` (new) | CRC vector, header/EOCD structure, round-trip reader |
| `src/lib/xlsx.ts` (new) | `XlsxSheet` model, `buildXlsx` |
| `src/lib/xlsx.test.ts` (new) | parts, cell typing, freeze/autofilter/widths, escaping |
| `src/lib/docx.ts` (new) | `DocxBlock` model, `buildDocx` |
| `src/lib/docx.test.ts` (new) | parts, styles, headings, tables, escaping, page setup |
| `src/lib/report-docx.ts` (new) | `generateReportDocx(project, method)` — section walk |
| `src/lib/report-docx.test.ts` (new) | section presence, table row parity vs shared projections |
| `src/lib/risk-register.ts` | `riskRegisterXlsx(rows)` |
| `src/lib/risk-register.test.ts` | headers/rows vs CSV on same input, numeric risk cells |
| `src/lib/controls-register.ts` | `controlsRegisterXlsx(rows)` |
| `src/lib/controls-register.test.ts` | headers/rows vs CSV on same input |
| `src/lib/download.ts` | `DownloadKind` + MIME types + `downloadBytesInBrowser` |
| `src/lib/file-exchange.ts` | `saveBinaryFile` |
| `src-tauri/src/lib.rs` | `write_binary_file` command + registration |
| `src/views/Reports.tsx` | Word export button |
| `src/components/builder/RiskRegister.tsx` | Excel export button |
| `src/components/builder/ControlsRegister.tsx` | Excel export button |

---

### Task 1: ZIP writer

`src/lib/zip.ts`: CRC-32 table (poly `0xEDB88320`), `crc32(data: Uint8Array): number`,
`ZipEntry { name: string; data: Uint8Array }`, `zipSync(entries): Uint8Array`. Local header
(sig `0x04034b50`, version 20, flags 0x0800 UTF-8, method 0, fixed time/date), central
directory (sig `0x02014b50`), EOCD (sig `0x06054b50`). Test: `crc32("123456789")` →
`0xCBF43926`; a test-local reader walks local headers back out and round-trips entry names +
bytes; EOCD count/offsets correct; two calls produce identical bytes.

### Task 2: XLSX composer

`src/lib/xlsx.ts`: `XlsxCell`, `XlsxSheet`, `buildXlsx(sheets)`. Parts per §3.2 of the spec.
Column letters helper; `dimension` ref; inline strings with `xml:space="preserve"`; numbers
as `<v>`; booleans `t="b"`; styles: xf0 default, xf1 header (bold, fill `E7E6E6`, thin
borders, centered), xf2 bordered top-aligned, xf3 = xf2 + wrap. Freeze pane `ySplit=1` on row
1; `autoFilter` over used range; `<cols>` from `width ?? clamp(header+max content length)`.
Tests assert part presence, content types, header row cells use xf1, numeric cells typed `n`
with no `t`, inline string content escaped (`&`, `<`, control chars stripped), autofilter ref,
frozen pane, wrap columns use xf3.

### Task 3: DOCX composer

`src/lib/docx.ts`: `DocxBlock` union (title/heading/paragraph/table/bullets/note/callout/
divider/pageBreak), `buildDocx(meta, blocks)`. `word/document.xml` (A4 sectPr 11906×16838
twips, 1134-twip margins; paragraphs via pPr styles; tables: tblPr `tblW 5000 pct`,
`tblLayout autofit`, thin borders, header row bold + `E7E6E6` shading; callout = single-cell
shaded table), `word/styles.xml` (Normal 11pt Calibri, Title, Heading1–4 with outline levels),
`docProps/core.xml` (title/creator oxTARA), `docProps/app.xml`. Tests: content types list
document+styles; headings carry `pStyle Heading1`…; table count and cell text escaped; `&`
survives as `&amp;`; sectPr page size present; bullets count; determinism.

### Task 4: Report DOCX walk

`src/lib/report-docx.ts`: `generateReportDocx(project, method): Uint8Array` mirroring the
Markdown sections 0–8 (cover meta table, executive summary + distribution table + threshold
callout, risk overview, item analysis, treatment, assurance case + Annex E qualifier, HARA,
AI evidence, methodology + matrix + CAL table). Reuses `treatmentDecisionRows`,
`priorityRisks`, `summarizeProject`, `controlsOf`, `controlEvidenceSummary`/`evidenceLabel`,
`recordRef`, `CAL_TABLE`, `CAL_QUALIFIER`, `readinessPolicySummary`, label maps from
engine/treatment/controls. Tests with fixture projects: every numbered section heading
present; risk-overview rows = total threat count; treatment-decision rows =
`treatmentDecisionRows().length`; a `&`-titled threat appears escaped; unassessed wording
appears.

### Task 5: Register XLSX builders

`riskRegisterXlsx(rows)` / `controlsRegisterXlsx(rows)` with the CSV headers; numeric cells
for Initial/Residual/Highest risk, Linked attack paths, Evidence records; wrap columns for
rationale/description; status/decision text columns identical strings to CSV. Tests compare
against `riskRegisterCsv`/`controlsRegisterCsv` on the same rows: same header list, same row
count, spot cells equal, risk cells numeric when assessed and `"Needs assessment"`/
`"Unassessed"` otherwise.

### Task 6: Binary save path + Rust command

`download.ts`: extend `DownloadKind`, MIME map; `downloadBytesInBrowser(filename, bytes, kind)`
(Blob + revoke). `file-exchange.ts`: `saveBinaryFile` mirroring `saveTextFile` (same dialog
flow; `invoke("write_binary_file", { path, data: Array.from(bytes) })`). `lib.rs`:
`#[tauri::command] fn write_binary_file(path: String, data: Vec<u8>)` + handler entry + a
storage test writing/reading bytes back. Frontend test: MIME map covers all kinds.

### Task 7: UI wiring

Reports.tsx: `exportDocx` beside `exportText` — filename `${slugify(project.name)}-TARA-R${studio.revision}.docx`,
toast `Report exported`; disabled while `exporting`. RiskRegister/ControlsRegister: primary
Excel button + secondary CSV (both reuse the filtered `visible` rows; exporting state shared).
Buttons carry `IconDownload`. No new tokens/classes needed; match existing button variants.

### Task 8: Gates, QA evidence, docs

`npx tsc --noEmit` + `npm run lint:styles` + `npm run test:run` + `npm run build` +
`cargo check`/`cargo test`. Browser run (`npm run dev`, localStorage fallback): export all
three artifacts from the reference TARA, record files + how they were opened under
`artifacts/office-export-2026-09-21/README.md`. Update README (features + structure lines) and
`docs/product/2026-09-07-engineering-workflow.md` with the delivered section. Commit subjects:
`feat(tara): write real docx and xlsx exports through a zero-dependency ooxml writer` then
`docs(tara): record office-export delivery evidence` (amended if needed).
