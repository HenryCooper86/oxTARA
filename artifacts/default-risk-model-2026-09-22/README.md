# Default risk model for new analyses — delivery evidence (2026-09-22)

Increment: `docs/superpowers/specs/2026-09-22-default-risk-model-design.md`. The product doc
twice listed "no organisation-level default for new analyses" as deliberately missing; this
closes it the smallest honest way — the default is captured from an analysis, never rebuilt.

## Browser verification (reference TARA, then a fresh analysis)

1. Reports → Risk matrix: edited the model (acceptable up to **none (1)**) and saved;
   the new **Default for new analyses** card showed the honest empty state
   ("Set a custom model on this analysis first") before the edit, then
   **Use this analysis's model** captured it — card reads "New analyses start with this
   analysis-captured model — Custom matrix · acceptable up to none (1)"
   (`ui-captured-default.png`).
2. Created a fresh analysis ("Default model check") via the dashboard; its
   Reports → Risk matrix caption reads **Custom matrix · acceptable up to none (1)** —
   the captured default was applied at creation (`ui-new-analysis-carries-model.png`).

Semantics are unit-pinned: `applyDefaultRiskModel` deep-copies a captured custom model onto
freshly created projects and writes nothing when the default is absent or is the ISO default
(untouched projects keep their pre-feature fingerprints); clearing the default never
rewrites existing projects. Persistence is device-local like the feasibility method.

## Gates

`npx tsc --noEmit` · `npm run lint:styles` · full suite **115 files / 2,114 tests passed**
(2 new) · `npm run build`.
