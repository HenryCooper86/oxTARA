# Office export (DOCX report + XLSX registers) — design

Date: 2026-09-21. Audience: automotive security engineers doing daily ISO/SAE 21434 TARA work
(see `docs/product/2026-09-07-engineering-workflow.md`). First increment of the interchange
track: the deliverables engineers hand over every day are a **Word report** for the OEM or
assessment team and an **Excel register** for review-board mark-up; today oxTARA prints PDF,
exports Markdown/JSON, and exports CSV only.

## 1. Goal

Produce real Office Open XML files — a `.docx` of the TARA report and an `.xlsx` of the risk
register and the controls register — from the same computed projections the Markdown/CSV
exports use, with **zero new npm or cargo dependencies**.

Success: an engineer exports the report as `.docx`, opens it in Word/LibreOffice/Pages and
sees the same sections, tables and numbers as Report Studio, with styled headings and tables
they can mark up; exports the registers as `.xlsx` and gets sortable numeric risk columns, a
frozen header row, autofilter and wrapped rationale text. Both paths work in the desktop
shell (native save dialog) and the browser fallback (download). No fingerprint, baseline,
readiness score or stored project field changes.

## 2. Why zero dependencies

The app deliberately carries no runtime JS dependencies beyond React, the icon set and the
Tauri APIs, and the Rust side carries only what streaming needs — a supply-chain posture a
security workbench should keep. Both Office formats are ZIP containers of XML parts, and both
open correctly with **stored (method 0, uncompressed)** entries, so a ~120-line deterministic
ZIP writer plus two XML composers replace `docx`/`exceljs`/`zip.js` entirely. Deterministic
output (fixed entry order and timestamps) also makes the writers unit-pinnable byte-for-byte.

## 3. Scope

1. **`src/lib/zip.ts` (new, pure).** CRC-32 (table-based, standard IEEE polynomial) and
   `zipSync(entries: ZipEntry[]): Uint8Array` writing local file headers + central directory
   + EOCD, method 0, fixed DOS timestamp (1980-01-01 00:00). Entries are written in the order
   given; `zipSync` is deterministic for the same input.
2. **`src/lib/xlsx.ts` (new, pure).** A small sheet model and one composer:
   - `XlsxCell = string | number | boolean | null` (null → empty cell).
   - `XlsxSheet { name; columns: { header: string; width?: number; wrap?: boolean }[]; rows: XlsxCell[][] }`.
   - `buildXlsx(sheets: XlsxSheet[]): Uint8Array` — `[Content_Types].xml`, `_rels/.rels`,
     `docProps/core.xml` + `app.xml`, `xl/workbook.xml` + rels, `xl/styles.xml`,
     `xl/worksheets/sheetN.xml`.
   - Cells: inline strings (`t="inlineStr"`, `xml:space="preserve"`), real numbers (`<v>`),
     booleans (`t="b"`); text passes one `xmlEscape` that also strips XML-1.0-invalid
     control characters (user-authored rationale can contain them; they would make the file
     unopenable).
   - Presentation: bold header row with a neutral fill and borders, frozen first row,
     `autoFilter` over the used range, explicit column widths, wrap+top alignment for
     columns flagged `wrap` (rationale/description text). Risk columns carry **numbers**
     (sortable), not the CSV's `"4 — high"` composite; the label lives in dedicated text
     columns where the CSV had one composite, and "Needs assessment"/"Unassessed" stay text.
3. **`src/lib/docx.ts` (new, pure).** A minimal block model and composer:
   - `DocxBlock`s: `title`, `heading {level}`, `paragraph {runs: {text, bold?, italic?}[]}`,
     `table {headers, rows, widths?}`, `bullets {items}`, `note` (small grey), `callout`
     (shaded), `divider`, `pageBreak`.
   - `buildDocx(meta: {title; creator?; description?}, blocks: DocxBlock[]): Uint8Array` —
     A4 portrait `sectPr`, `styles.xml` with Normal/Title/Heading1–4 and a bordered table
     look (neutral header shading), `docProps` core+app naming oxTARA.
   - One `xmlEscape` (same control-character rule). Table layout is autofit; no images, no
     headers/footers, no fields.
4. **`src/lib/report-docx.ts` (new, pure).** `generateReportDocx(project, method): Uint8Array`
   walks the **same sections in the same order** as the Markdown `generateReport`
   (engine.ts): cover meta, 1 executive summary (+ risk distribution table, threshold
   callout), 2 risk overview, 3 item analysis (damage tables, threat/attack-path tables,
   control lists), 4 risk treatment, 5 assurance case (goals, claims, treatment decisions,
   Annex E qualifier), 6 HARA interface, 7 AI evidence ledger, 8 methodology (matrix, scales,
   CAL table). It reuses the exported projections — `treatmentDecisionRows`, `priorityRisks`,
   `summarizeProject`, `controlsOf`, `recordRef`, `CAL_TABLE` — the same way ReportDocument.tsx
   and reportExport do; it introduces no new computed claim. This is the fourth renderer of
   the report (Markdown, Report Studio, JSON, DOCX), consistent with the existing
   architecture; shared populations stay shared through those projections.
5. **Register exports.** `riskRegisterXlsx(rows): Uint8Array` (risk-register.ts) and
   `controlsRegisterXlsx(rows): Uint8Array` (controls-register.ts) sit beside the CSV
   builders, same headers, same filtered-row input — the export is of **visible rows only**,
   like CSV. Formulas are not an XLSX injection vector (cell types are typed, not `=`-parsed),
   so no CSV-style prefixing is needed.
6. **Binary save path.** `DownloadKind` grows `"docx" | "xlsx"` with proper OOXML MIME types.
   `file-exchange.ts` gains `saveBinaryFile(filename, bytes, kind, filterName)`: Tauri → new
   Rust command `write_binary_file(path, data: Vec<u8>)`; browser → Blob download. The Rust
   command is registered beside `write_text_file`; no plugin, no new crate.
7. **UI.** Report Studio's export row gains **Word (.docx)** beside Markdown/JSON (same
   revision-based filename stem, `.docx`). The risk register and controls register export
   buttons become **Excel (.xlsx)** with CSV retained as a secondary action. Toasts follow the
   existing pattern. No new settings, no keyboard shortcuts.

## 4. Non-goals (deliberate)

- **No import** of DOCX/XLSX, no CSV import, no migration tooling — that is the next
  increment in the interchange track, designed separately.
- No PDF writer (print-to-PDF already exists and covers it), no PPTX, no GSN export.
- No headers/footers, page numbers, TOC fields or cover images in the DOCX — sections and
  Word's own navigation (heading styles) are enough for review mark-up; richer chrome can
  come later without format breakage.
- No multi-sheet workbook combining registers; one sheet per export, like CSV.
- No change to any stored project field, fingerprint, readiness calculation, report gate,
  baseline comparison or governance record. Exports stay pure projections: bytes in, bytes
  out, nothing written back.

## 5. Risks and mitigations

- **Word/Excel compatibility.** Mitigated by strict adherence to the minimal OOXML shapes
  (the same part set the formats' own examples use), inline strings over shared strings
  (fewer parts to get wrong), and QA opening the produced files in real applications
  (macOS Numbers/Pages/Quick Look at minimum, LibreOffice if available) plus the existing
  browser-run evidence pattern recorded under `artifacts/`.
- **Silent divergence from the Markdown report.** The DOCX walk shares the projections and
  is pinned by tests that assert section presence and table row counts against the same
  computations (threat counts, `treatmentDecisionRows().length`, HARA rows) rather than
  eyeballing.
- **File size.** Stored (uncompressed) entries make large models bigger than a zipped
  equivalent; a register of thousands of rows stays well under a few MB, acceptable for the
  daily case. Compression can be added inside `zip.ts` later without touching callers.

## 6. Validation

Unit tests for every new module (CRC-32 known vector, ZIP round-trip reader in-test, XLSX
part shapes and cell typing, DOCX escaping and structure, register projections vs the CSV
builders on the same rows, report-docx section/row parity). Full gates before commit:
`npx tsc --noEmit`, `npm run lint:styles`, `npm run test:run`, `npm run build`, `cargo check`.
Browser-run export evidence (both registers + the report) recorded under
`artifacts/office-export-2026-09-21/`, files opened in real Office-compatible apps.
