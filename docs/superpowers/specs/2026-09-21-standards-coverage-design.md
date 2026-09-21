# Standards coverage matrix — design

Date: 2026-09-21. Audience: automotive security engineers doing daily ISO/SAE 21434 TARA work
(see `docs/product/2026-09-07-engineering-workflow.md`). Third increment of the interchange
track: the thing auditors and OEM assessors literally ask for — *where* each engineering
activity's evidence lives and whether it is complete — as a derived, honest matrix instead of a
hand-maintained slide.

## 1. Goal

A **coverage matrix** over the analysis's own work products: one row per engineering activity
(item definition, asset identification, damage scenarios & impact rating, threat scenarios,
attack paths & feasibility, risk values, treatment decisions, cybersecurity goals & claims,
HARA interface, architecture basis, vulnerability/BOM monitoring, evidence governance), each
naming the workspace where the evidence lives, its current state, and a detail sentence —
plus one deliberately honest **out-of-scope row** for UN R155 (a CSMS is an organizational
assessment, not a workbench artefact).

Success: an engineer opens **Reports → Coverage**, reads the matrix, clicks into the work; the
same matrix prints in the Markdown report (section 9), the Word export and the JSON package
with the same rows; nothing new gates or blocks anything. An auditor sees where evidence lives
and where it is still missing — never the word "compliant".

## 2. Honesty rules (the design's core)

- **States, not claims.** Row states are `present` (the underlying check passes), `attention`
  (a warning exists), `missing` (blocking or absent) and `out-of-scope` — derived from the
  same primitives the existing gates use (`treatmentSummary`, `assuranceReadiness`,
  `safetyReadiness`, the architecture/monitoring summaries and plain model counts), so the
  matrix can never disagree with the readiness panel beside it.
- **Standard references only where the app already states them.** Rows cite
  `ISO/SAE 21434:2021` (engineering-activity level), `ISO 26262:2018`, `UN R155` at document
  level; the only sub-clause citation is "clauses 9.4–9.5" for goals/claims, the mapping the
  app already prints everywhere. No new clause numbers are invented; the matrix carries a
  qualifier that it is oxTARA's own informative mapping of work products, not a compliance
  determination.
- **Advisory only.** No publication gate, no readiness-score change, no fingerprint change.

## 3. Scope

1. **`src/lib/standards-coverage.ts` (new, pure).** `CoverageState`; `CoverageRow { id, activity, standards: string[], workspace, state, detail }`; `standardsCoverage(project, method): CoverageRow[]`; `coverageSummary(rows)`; `coverageQualifier` (one constant sentence, printed everywhere the matrix appears); `coverageMarkdown(rows)` (pipe table mirroring the report's style). Imports the primitive modules only — treatment, assurance, safety, continuous-assurance, risk-model — not engine/reporting (same function-level-module-cycle shape the engine↔treatment pair already uses; documented in the module comment).
2. **Markdown report.** `generateReport` (engine.ts) gains `## 9. Standards coverage` after
   Methodology: qualifier note + the table. Existing sections and pinned wording unchanged.
3. **Word report.** `report-docx.ts` gains the same section (heading, note, table).
4. **JSON package.** `reportExport` gains `coverage: CoverageRow[]` (additive; the report
   fingerprint is computed separately and unchanged).
5. **Report Studio.** A fourth mode tab **Coverage** beside Studio/Risk matrix/Evidence: the
   matrix table with per-state pills, the qualifier under it. Read-only.

## 4. Non-goals (deliberate)

- No new gates, scores, fingerprints, stored fields or settings.
- No sub-clause mapping beyond the established "clauses 9.4–9.5"; no R155 Annex 5 process
  citations; no ISO 24089 coverage; no export format of its own (it rides the existing ones).
- No per-row deep links beyond naming the workspace (the register/report already navigate).

## 5. Validation

Unit tests: state derivation on empty and rich fixture projects (every row, including the
UN R155 out-of-scope row and its fixed wording); matrix agrees with the primitives (e.g. a
missing rationale flips exactly the expected rows); markdown section present with the table;
docx contains the section heading and rows; JSON export carries the rows; qualifier pinned
byte-for-byte in all three renderers. Gates: typecheck, styles, full suite, build; browser
evidence under `artifacts/standards-coverage-2026-09-21/`.
