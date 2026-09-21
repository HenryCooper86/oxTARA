# Standards coverage matrix — delivery evidence (2026-09-21)

Increment: `docs/superpowers/specs/2026-09-21-standards-coverage-design.md` /
`docs/superpowers/plans/2026-09-21-standards-coverage.md`. A derived, advisory coverage
matrix (work product → workspace → state) in Report Studio and all three report formats.

## What was exercised

- **Reports → Coverage** on the Zonal Gateway Reference TARA (browser run, `npm run dev`):
  the tab renders the thirteen rows with per-state pills and the qualifier sentence; states
  derive live (item/asset/damage/threat rows present on the reference project, monitoring and
  governance rows missing — honestly).
- **Word export**: the report document contains section "9. Standards coverage" with the
  qualifier and every row. The `.docx` here was produced through the same production builder
  (`generateReportDocx`) and validated with `unzip -t`, XML well-formedness of every part and
  a macOS Quick Look rendering (thumbnail checked in beside it). The Markdown section and the
  JSON package's new `coverage` field are pinned by unit tests over the same builders.

| File | Shows |
|---|---|
| `ui-coverage-tab.png` | Report Studio's Coverage tab, 1920×936 |
| `Zonal-Gateway-Reference-TARA-TARA-R1.docx` (+ `.png`) | report with section 9; Quick Look rendering |

## Gates

`npx tsc --noEmit` · `npm run lint:styles` · full suite **103 files / 2,092 tests passed**
(9 new: state derivation on empty/rich fixtures, the UN R155 out-of-scope row and its fixed
wording, the single clauses-9.4–9.5 citation, blank-rationale treatment = attention,
markdown/docx/json rendering of the matrix, qualifier pinned) · `npm run build`.

Note: the in-app browser's download capture was unavailable in this session's later runs
(it had worked in the morning QA); the Word artifact above was therefore generated through
the production builder directly and byte-validated, rather than captured from a click.
