# Platform BOM presets — delivery evidence (2026-09-25)

Phase 3 of the integration plan (`docs/superpowers/plans/2026-09-25-platform-integration-phases.md`):
a platform pack seeds the analysis's product BOM through the existing permission-gated,
audited inventory path.

## Browser verification (reference TARA, dev server localhost:1420)

1. Threat library → Platform packs: each pack gained a **Bill of materials** block with the
   honesty note ("Versions ship unpinned — pin the deployed release and package URL per
   entry; advisory monitors query components once a package URL is set") and a
   **Seed 3 components** button for Horizon Robotics (`bom-block-in-library.png`).
2. **Seed 3 components** → toast "3 Horizon Robotics components added to the product BOM"
   (the reference analysis's governance active member holds the inventory permission).
3. Product assurance → BOM: **5 tracked** — the three seeded entries render as
   Device/Firmware/Application · required · version **unpinned** · supplier **Horizon
   Robotics** · stable refs `platform:horizon-robotics:…` alongside the two pre-existing
   components (`bom-inventory.png`).
4. Re-seeding reports **"Horizon Robotics BOM entries are already in this analysis"** and
   adds nothing (idempotence, pinned by unit test).
5. Operations → Imports: the **Live fetch — OSV.dev** card reads **"2 BOM components with a
   package URL"** — the seeded unpinned entries are honestly excluded from advisory queries
   until an analyst pins coordinates. The card's empty-state copy now also mentions seeding
   a platform pack as a path to a queryable BOM.

Unit-pinned honesty rules: preset entries are `{ name, type }` only (no version/purl/cpe in
the data), every seeded version is the literal `unpinned`, supplier is the pack vendor,
seeding runs through `addBomComponent` (permission `manageInventory`, audit
`component.added`, source `platformPack`), and seeding as an observer throws the existing
`GovernanceAuthorizationError`.

Environment notes, honestly: as before, navigation clicks were dispatched from page context
(Playwright clicks stall on this app); the reference analysis's governance (owner as active
member) was configured in an earlier session.

## Gates

`npx tsc --noEmit` · `npm run lint:styles` · full suite **116 files / 2,135 tests passed**
(4 new) · `npm run build` · `cargo test` (16 passed).
