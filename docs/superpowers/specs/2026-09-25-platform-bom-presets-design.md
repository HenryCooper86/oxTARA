# Platform BOM presets — design

Date: 2026-09-25. Phase 3 of the vendor integration plan
(`2026-09-25-platform-integration-phases.md`): a platform pack can seed the analysis's product
BOM with supplier-attributed entries, through the existing permission-gated, audited
inventory path.

**Behaviour.** `PlatformPack` gains `bomPreset: BomPresetComponent[]` (`{ name, type, scope? }`
— deliberately nothing else: no version, no purl, no cpe). `seedPlatformBom(project, pack,
actorId)` folds each entry through the existing `addBomComponent` (permission
`manageInventory`, audit action `component.added`, `source` extended with `"platformPack"`),
with a stable bomRef `platform:<packId>:<slug>` so seeding is idempotent — entries already
present are skipped and reported, never duplicated. The Threat library's Platform packs tab
gains a **Bill of materials** block per pack: what the preset contains, an explicit **Seed N
components** button (disabled without an open analysis or when the active governance role
cannot manage the inventory, with the reason as the button title), and a toast reporting
added/skipped counts.

**Honesty constraints.** Preset entries carry identity only: names state public product facts
(the compute platform, the Ubuntu-based system image, the ROS 2 stack, firmware), supplier is
the pack vendor, and **every seeded version is the literal `unpinned`** — a placeholder the
analyst replaces per deployment, because the preset cannot know the deployed part number or
release. No preset entry ships a purl or cpe: package coordinates the vendor does not publish
would be invented data. Advisory monitoring stays honest by construction — the OSV monitor
queries components with a package URL, so seeded entries participate exactly when the analyst
pins real coordinates. Tests pin all of this: version is always `unpinned`, supplier is the
pack vendor, no purl/cpe, re-seeding skips everything, seeding without the governance
permission throws the existing authorization error.

**Non-goals.** No automatic seeding when an asset template or starter is added (the button is
the only path); no import receipt (receipts are for documents; the audit trail carries each
addition); no BOM export; no version lookups; no changes to monitor scheduling.

**Validation.** Unit tests with a governed-project fixture (permission granted and denied),
idempotence, stable bomRefs, preset shape rules. Gates as usual; browser run: seed on the
reference analysis (governance configured), see the entries in Product assurance → inventory
with supplier and `unpinned` versions, re-seed reports all skipped, and the Operations
monitoring card counts remain honest (no package URLs yet).
