# Starter ↔ asset linking — design

Date: 2026-09-25. Phase 4 of the vendor integration plan
(`2026-09-25-platform-integration-phases.md`): starter elements connect to pack assets
already in the analysis through the existing `element.assetId` link — the field the element
editor's "Link to TARA asset" picker writes, canvas search indexes, and deletion impact
assessment consumes. No new canvas UI; this wires the platform content into machinery that
already exists.

**Behaviour.** `ArchitectureTemplateElement` gains an optional `assetTemplate` — the exact
name of a pack asset template that element represents. `applyArchitectureTemplate` accepts an
optional `resolveAssetId(assetTemplateName)` callback; when it returns an id for an element's
`assetTemplate`, that id becomes the element's `assetId`. The reverse order gets a pure
helper: `linkAssetIntoArchitecture(architecture, assetName, assetId, packs = PLATFORM_PACKS)`
sets `assetId` on every starter element whose `assetTemplate` matches the asset name and that
has no link yet, returning the new architecture and an honest link count. In the Threat
library: applying a starter resolves links against the analysis's existing assets (toast
reports how many elements linked), and adding a platform asset to an analysis links any
matching unlinked elements of the current diagram (toast likewise).

**Honesty constraints.** Linking never creates or mutates assets — it only sets
`element.assetId`, exactly as the manual picker does. Matches are exact template names only
(no fuzzy matching that could silently link the wrong asset); an element keeps any existing
link. A guard test pins that every `assetTemplate` in the template data names a real pack
asset template, so a rename on either side fails the suite instead of silently unlinking.

**Non-goals.** No new canvas affordances (the picker stays the manual path); no re-linking or
unlinking actions; no propagation into reports (they read assets directly today); no linking
for the built-in (non-platform) catalog.

**Validation.** Unit tests: apply-with-resolver links mapped elements only; apply without a
resolver leaves every `assetId` unset; `linkAssetIntoArchitecture` links only matching
unlinked elements and counts honestly; the `assetTemplate` guard. Gates as usual; browser
run: with the J6 starter applied, add the "Horizon Journey ADAS platform" asset from the
pack — the toast reports the link and the compute element's editor shows the asset under
"Link to TARA asset".
