# Standards Coverage Implementation Plan

**Goal:** A derived, honest coverage matrix (work product → workspace → state) shown in
Report Studio and printed in the Markdown, Word and JSON reports. Advisory only.

**Spec:** `docs/superpowers/specs/2026-09-21-standards-coverage-design.md`

**Global Constraints:** no new gates/scores/fingerprints; states derived from the existing
primitives; qualifier byte-identical everywhere; gates before commit (`npx tsc --noEmit`,
`npm run lint:styles`, `npm run test:run`).

## File Structure

| File | Responsibility |
|---|---|
| `src/lib/standards-coverage.ts` (+test) | rows, states, summary, qualifier, markdown renderer |
| `src/lib/engine.ts` | `## 9. Standards coverage` section in `generateReport` |
| `src/lib/report-docx.ts` | the same section as docx blocks |
| `src/lib/reporting.ts` | `coverage` field in `reportExport` |
| `src/views/Reports.tsx` (+report test) | `coverage` mode tab rendering the matrix |
| `src/styles/views.css` | tab table styles if needed (tokens only) |

Tasks: (1) module + tests, (2) three report renderers + JSON, (3) Reports tab, (4) gates +
browser evidence + README/product doc + commits (`docs(tara): design and plan the standards
coverage increment`, `feat(tara): derive a standards coverage matrix across the reports`,
`docs(tara): record standards-coverage delivery evidence`).
