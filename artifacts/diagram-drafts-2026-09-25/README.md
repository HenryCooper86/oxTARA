# Draft TARA from the diagram — delivery evidence (2026-09-25)

Phase 8 of the improvement plan (`docs/superpowers/plans/2026-09-25-improvement-phases.md`):
the honest, local answer to "AI-accelerated TARA" — drafts staged from the diagram the
analyst already drew.

## Browser verification ("Platform starter check" — J6 starter applied, compute element
already linked to the Journey asset; dev server localhost:1420)

1. TARA Canvas (design mode) shows the **Draft assets…** button beside the mode tabs
   (`draft-button-on-canvas.png`).
2. The checklist modal names its sources per row — "Built-in catalog · ADAS Sensor
   (Camera / LiDAR / Radar)" for the sensor suite (keyword "perception" also matches the
   model store, which is the catalog's own matcher, uncheckable), platform pack templates
   only where the starter maps them, "Generic ECU draft" where nothing matches — with the
   target-item selector and the staged-semantics note (`draft-checklist-modal.png`). The
   already-linked compute element is absent from the list.
3. **Add 9 drafts** → toast "9 asset drafts staged"; the persisted analysis carries 10
   assets (the pre-existing Journey asset + the 9 drafts, named after their elements) and
   the one pre-existing element link, untouched.

Unit-pinned semantics: one proposal per unlinked non-boundary element; pack templates used
only via the starter's own `assetTemplate` mapping; catalog fallback via `templateFor`;
honest generic label; linked elements skipped.

Environment notes, honestly: navigation clicks dispatched from page context; first
dashboard click after the dev-server restart raced Vite's cold recompile (retried with
verification), consistent with the Phase 7 round.

## Gates

`npx tsc --noEmit` · `npm run lint:styles` · full suite **120 files / 2,160 tests passed**
(3 new) · `npm run build` · `cargo test` (16 passed).
