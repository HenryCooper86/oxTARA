# Register Import Implementation Plan

**Goal:** Bootstrap a TARA from an existing Excel/CSV risk register: read `.csv`/`.xlsx`
(zero dependencies — own DEFLATE + ZIP reader), preview row by row, apply as one undo-able
mutation creating items/assets/threats/attack paths (never ratings).

**Spec:** `docs/superpowers/specs/2026-09-21-register-import-design.md`

**Global Constraints:** same as office export (src/lib purity, zero deps, no fingerprint/gate
changes, gates before commit: `npx tsc --noEmit`, `npm run lint:styles`, `npm run test:run`).
Imported risk/treatment columns are ignored with a warning — never imported.

## File Structure

| File | Responsibility |
|---|---|
| `src/lib/inflate.ts` (+test) | RFC 1951 decompression |
| `src/lib/zip-reader.ts` (+test) | stored + deflate entries, CRC verify |
| `src/lib/xlsx-reader.ts` (+test) | workbook → named sheet grids (shared strings, inline, s/str/b/n) |
| `src/lib/csv.ts` (+test) | RFC 4180 + BOM |
| `src/lib/register-import.ts` (+test) | header mapping, plan/preview, apply |
| `src/lib/file-exchange.ts` | `pickBinaryFile` |
| `src-tauri/src/lib.rs` | `read_binary_file` + test |
| `src/components/builder/RegisterImportDialog.tsx` (+test) | preview modal |
| `src/components/builder/RiskRegister.tsx` | Import rows… button |

Tasks: (1) inflate, (2) zip-reader, (3) xlsx-reader, (4) csv, (5) register-import plan/apply,
(6) file pick + Rust, (7) dialog + button, (8) gates + browser evidence + README/product doc +
commits (`docs(tara): design and plan the register import increment`,
`feat(tara): import risk-register rows from csv and excel`,
`docs(tara): record register-import delivery evidence`).
