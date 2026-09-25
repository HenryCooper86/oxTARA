# GSN assurance case — delivery evidence (2026-09-25)

Phase 7 of the improvement plan (`docs/superpowers/plans/2026-09-25-improvement-phases.md`),
closing the deferred "GSN-style assurance case linking claims to sealed TestEvidenceRecords".

## Browser verification (reference TARA, dev server localhost:1420)

1. Reports → **Assurance case**: the derived GSN tree renders — root goal "G1 The
   cybersecurity risks … are adequately managed", the risk-treatment strategy over the
   threats above the threshold, per-threat goals with their decision contexts, control
   goals supported by **sealed-evidence solution nodes** (title, outcome, recorder, date,
   sha prefix), and undeveloped nodes exactly where support is missing
   (`assurance-case-view.png`). The stats pills count goals / evidence solutions /
   undeveloped; **Export Markdown** is offered beside them.
2. The qualifier sentence sits under the heading: everything derived from records the
   analysis already holds, undeveloped nodes shown honestly.

Unit-pinned semantics: missing decisions and unevidenced controls are undeveloped nodes,
never hidden; retained/accepted risks argue as explicit decisions, not mitigations;
evidence solutions report the sealed outcome unedited (a "failed" test renders as failed);
accepted vs draft assurance claims render differently; the markdown carries the qualifier
and indented ids (root mints G1 before any branch).

Environment notes, honestly: after the dev-server restart the first dashboard click raced
Vite's cold recompile — retried with verification; navigation clicks dispatched from page
context as before.

## Gates

`npx tsc --noEmit` · `npm run lint:styles` · full suite **119 files / 2,157 tests passed**
(6 new) · `npm run build` · `cargo test` (16 passed).
