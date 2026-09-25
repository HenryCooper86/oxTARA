# Draft TARA from the diagram — design

Date: 2026-09-25. Phase 8 of the improvement plan
(`2026-09-25-improvement-phases.md`): the honest, local answer to the "AI-accelerated
TARA" marketing of the commercial field — one click stages asset drafts from the diagram
the analyst already drew.

**Behaviour.** A pure module, `draftAssetsFromArchitecture(architecture)`, proposes one
draft per unlinked, non-boundary element: elements whose starter maps an `assetTemplate`
(the platform integration's provenance path) draft from that exact pack template; every
other element drafts through the built-in catalog matcher (`templateFor`), with an honest
"Generic ECU draft (no catalog match)" label when nothing matches. The Architecture view's
design mode gains **Draft assets…**, opening a modal checklist: one row per element with
its source label, checkboxes (all on), a target item selector, and a confirming add that
pushes the selected drafts as real assets and links their elements (`assetId`) — one
undo-able edit, toast reporting staged and linked counts.

**Honesty constraints.** Nothing is inserted without the explicit checklist confirmation —
the vendor-placement rule holds (pack templates are used only where the diagram's own
starter provenance names them, and the checklist says so per row). Drafts are drafts: the
same staged damage/threat/pending-control semantics as the Threat library, never asserted
risk values. Re-running skips elements already linked and assets already named in the
target item. Elements that already carry an `assetId` are never drafted.

**Non-goals.** No flow-derived threat generation (the rule pack's Analyze mode owns that);
 no automatic wiring to the AI assistant; no drafting for linked elements; no new UI on the
canvas itself beyond the toolbar button.

**Validation.** Unit tests: platform-template drafts via provenance, catalog fallback and
generic labelling, linked/boundary elements skipped. Gates as usual; browser run: on the
J6-starter analysis, Draft assets… lists the elements with the Journey pack template for
the compute element, adds the selection to the item, links the mapped element, and a
second run offers only the remaining unlinked elements.
