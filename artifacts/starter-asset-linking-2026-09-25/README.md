# Starter ↔ asset linking — delivery evidence (2026-09-25)

Phase 4 of the integration plan (`docs/superpowers/plans/2026-09-25-platform-integration-phases.md`):
starter elements connect to pack assets already in the analysis through the existing
`element.assetId` link — the field the element editor's "Link to TARA asset" picker writes,
canvas search indexes, and deletion impact assessment consumes. No new canvas UI.

## Browser verification (dev server localhost:1420)

1. **Apply order** — reference TARA (already carrying the "Horizon Journey ADAS platform"
   asset from the platform-packs QA): applying the **Journey-class ADAS domain controller**
   starter (replace confirmed) toasts
   *"— applied as the analysis diagram · 1 element linked to existing assets"*, and the
   persisted project shows exactly one linked element —
   `ADAS compute platform (Journey-class) → ast_mugf86f0_9suulf` (the Journey asset) —
   with the `arch-journey-adas-domain-controller` provenance intact.
2. **Add order** — "Platform starter check" analysis (J6 starter applied, no assets): created
   the system boundary item through the guided dialog, then added the
   **Horizon Journey ADAS platform** template from the pack; the toast reads
   *"added as an asset · 1 diagram element linked"*
   (`add-asset-links-element.png`) and the persisted project shows the same single link,
   created by `linkAssetIntoArchitecture` against the already-applied diagram.

Unit-pinned semantics: linking only writes `element.assetId` (never creates or mutates
assets), matches exact template names only, keeps existing links (second link attempt
counted 0), scopes reverse linking to the diagram's own starter via provenance, and a guard
test fails the suite if an `assetTemplate` stops naming a real pack asset.

Environment notes, honestly: navigation clicks dispatched from page context as before;
project state read from the browser's persisted localStorage after the debounced save
settled (an immediate read races the save, as seen twice this session).

## Gates

`npx tsc --noEmit` · `npm run lint:styles` · full suite **116 files / 2,139 tests passed**
(4 new) · `npm run build` · `cargo test` (16 passed).
