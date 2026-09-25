# Vendor platform packs — design

Date: 2026-09-25. First increment of a vendor-integration direction: oxTARA analyses are
increasingly built on Horizon Robotics ADAS silicon and D-Robotics RDK robot platforms, and the
built-in library today carries only vendor-neutral content. This increment adds curated
**platform packs** — vendor-scoped asset/threat templates for those two families — as explicit
Library content, without touching the automatic suggestion machinery.

**Behaviour.** A new module `src/lib/platform-catalog.ts` defines `PlatformPack { id, vendor,
blurb, templates }` and ships two packs: **Horizon Robotics** (Journey-series ADAS compute
platform; the model development/deployment toolchain around it) and **D-Robotics** (the RDK
developer kits; a deployed robot platform built on RDK compute). Templates reuse the exact
`AssetTemplate` schema from `catalog.ts`, so they flow through the same staging semantics
(mitigations become `pendingControlTitles`, no control links) via a new exported producer
`draftAssetFromTemplate(t, name?, description?)` — `draftAsset` becomes a thin wrapper over it,
keeping one instantiation path for both sources. The Threat library gains a **Platform packs**
tab: per-vendor sections, the same search/card pattern, and "Add to project" against the target
item.

**Placement rule.** Platform templates deliberately stay outside `matchTemplates`,
`templateFor`, `suggest*` and the offline QA fallback. Vendor content enters an analysis only
through an explicit Library action, never through automatic matching — a user describing "an
ADAS ECU" must not silently receive vendor-specific drafts. A guard test pins this.

**Honesty constraints.** Only public product facts name the vendor (Journey series and its BPU
neural compute; RDK kits X3/X5/S100 on Sunrise silicon; ROS 2-based robot software). No claim is
made about vendor security features (secure boot, TEE, crypto engines) — platform internals are
not public, so mitigations read as recommended controls, not descriptions of shipped ones.
Feasibility tuples follow the anchor convention in `catalog.ts`'s header comment (feasibility
direction, no flat tuples, no `equipment: 5` on physical vectors) and are analyst-adjustable
defaults exactly like the existing catalog's; a mirrored fingerprint pins them.

**Non-goals.** No integration with automatic suggestions or the offline assistant; no BOM /
supplier entries auto-added from a template; no architecture (DFD) templates — that is the next
increment and will write the still-unused `Architecture.template` provenance field; no risk
values asserted beyond template defaults; no new dependencies.

**Validation.** `platform-catalog.test.ts` mirrors the catalog invariants (range, non-flat,
physical⇏equipment 5), fingerprints every rated path, pins one anchor literal per pack, checks
staging through `draftAssetFromTemplate`, and guards that no platform template resolves through
`templateFor`. Gates as usual; browser run: Platform packs tab renders both vendors, search
filters, a template added to an item appears with its damage/threat counts in the TARA view.
