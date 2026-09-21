# Register import — delivery evidence (2026-09-21)

Increment: `docs/superpowers/specs/2026-09-21-register-import-design.md` /
`docs/superpowers/plans/2026-09-21-register-import.md`. Import a `.csv` or `.xlsx` risk
register from **Analysis → Risk register → Import rows…**: preview, then one undo-able
mutation that creates missing items/assets/threats/attack paths — never ratings.

## What was exercised (browser run, `npm run dev`, localStorage persistence)

1. **Round-trip, same project.** With the Zonal Gateway Reference TARA open, clicked
   **Import rows…** on the register that project's own export produced
   (`artifacts/office-export-2026-09-21/Zonal-Gateway-Reference-TARA-risk-register.xlsx`).
   Preview: **3 rows · 3 matched · 0 items, 0 assets, 0 threats, 0 attack paths to create**,
   each row "Matches AP-00x — nothing imported", with both refusal warnings ("Risk and rating
   columns are not imported…", "Treatment and review columns are not imported…") shown. Cancel.
2. **Fresh project, xlsx.** Created a blank analysis ("Import bootstrap check"), imported the
   same file. Preview: **3 rows · 0 matched · 1 item, 1 asset, 2 threats, 3 attack paths to
   create**. Import → toast "Imported 3 register rows". The register then shows the three
   paths with their refs (`TS-001`, `TS-002`, `AP-001`–`AP-003`), the original STRIDE
   classification, and honest state: **Needs assessment / No damage scenario / Not rated**.
3. **CSV path.** Imported a two-row legacy CSV (`Item,Asset,Threat,Attack path,STRIDE`):
   preview "2 rows · 0 matched · 1 item, 2 assets, 2 threats, 2 attack paths to create";
   import → "Imported 2 register rows".

One substitution, documented: the in-app browser cannot open a native file chooser, so the
picked `File` was assigned to the app's own `<input type="file">` via a page-side
`HTMLInputElement.click` interception — the app's real pick → parse → preview → apply code
path ran unchanged end to end.

## Captures

| File | Shows |
|---|---|
| `ui-import-preview.png` | xlsx preview in the fresh project (creates listed per row) |
| `ui-after-import.png` | toast + workspace right after applying |
| `ui-imported-register-rows.png` | the register after import: refs kept, rows Needs assessment |
| `ui-csv-preview.png` | CSV preview (2 rows to create) |
| `ui-final-state.png` | state after the CSV import |

## Gates

`npx tsc --noEmit` · `npm run lint:styles` · full suite **103 files / 2,083 tests passed**
(37 new: inflate round-trips over embedded zlib fixtures, zip reader stored/deflate/
data-descriptor/CRC/encryption, xlsx reader shared strings + gaps + entities, CSV RFC 4180
edge cases, plan/apply semantics incl. re-import-matches-everything, dialog render states) ·
`npm run build` · `cargo test` (15 Rust tests, incl. `read_binary_file`).
