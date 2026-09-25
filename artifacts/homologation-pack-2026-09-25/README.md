# Homologation pack — delivery evidence (2026-09-25)

Phase 5 of the improvement plan (`docs/superpowers/plans/2026-09-25-improvement-phases.md`):
UN R155 Annex 5 mapping plus GB 44495-2024 / GB 44496-2024 coverage rows — the China-market
regulatory gap, mandatory for new type approvals there since 2026-01-01.

## Browser verification (reference TARA, dev server localhost:1420)

1. Reports → Coverage: the work-product matrix now carries **GB 44495-2024** (state derived
   from the TARA's own completeness — present on the reference analysis) and
   **GB 44496-2024** (out of scope, pointing at the SUMS boundary honestly), while the
   UN R155 CSMS row keeps its organizational-assessment sentence unchanged
   (`coverage-tab.png`).
2. Under the matrix, the **UN R155 Annex 5 mapping** panel renders the annex's seven areas
   in both parts with the keyword-derived qualifier and per-area detail ("N of M threat
   scenarios match this area (…)"), states Addressed / No match / No records — never a
   compliance claim.

Report renderers carry the same content: the Markdown report gains a "UN R155 Annex 5
mapping" subsection under section 9 (pinned by test), the DOCX gains the heading + table
(pinned by test), and the JSON package gains an `annexMapping` field beside `coverage`.

Unit-pinned honesty rules: citations stay at annex-part and area level (no bullet category
text reproduced); the GB 44495 row says clause-level mapping requires the licensed standard
text (the report-wide rule that report text never carries "not verified" wording caught the
first phrasing — reworded to the house-safe form, test updated with reasoning); no string
anywhere claims "compliant"; states derive from the same primitives as every other panel.

Environment notes, honestly: navigation clicks dispatched from page context as in the
previous QA rounds; the sidebar Reports button carries a badge ("Reports 2"), so exact-match
selectors miss it — substring matching is the reliable form.

## Gates

`npx tsc --noEmit` · `npm run lint:styles` · full suite **117 files / 2,145 tests passed**
(6 new) · `npm run build` · `cargo test` (16 passed).
