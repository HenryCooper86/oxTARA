# Product direction: daily automotive TARA engineering

Audience confirmed by the user: automotive security engineers doing daily TARA work.

## Category evidence

The next improvements should reduce the time between finding an assessment gap and recording a defensible engineering decision.

- [itemis SECURE's TARA guide](https://www.itemis.com/en/products/itemis-secure/documentation/user-guide/tara?hsLang=en) describes both model navigation and a table projection of security-analysis content. A project-wide register is a useful baseline capability for reviewing multiple assets.
- [THREATGET](https://www.threatget.com/) emphasizes reusable analysis and traceable mitigations/design decisions. The relevant outcome for oxTARA is evidence reuse that preserves context and provenance.
- [itemis lifecycle integration](https://www.itemis.com/en/products/itemis-secure/lifecycle-integration/) positions TARA within the wider engineering lifecycle. Integration and change review should build on oxTARA's existing assurance modules rather than create a parallel analysis model.

These are public vendor descriptions, not independent product evaluations. The priorities below are our assessment of this repository and its current workflow.

## First increment: project-wide risk register

Implemented on `feat/risk-register`, based on the published polish checkpoint `49a6e8f`.

Engineers can open **Analysis → Risk register**, search across assets/threats/paths/record IDs, combine initial-risk and review-state filters, and export precisely the visible rows to CSV. Rows link to their source editor. Paths above the existing acceptance threshold link directly to their treatment decision form.

The register uses existing risk and treatment calculations. It does not modify project data or change the risk matrix. Missing paths, missing/broken damage links, or invalid initial ratings are marked unassessed. A recorded decision is not presented as acceptance or verified risk reduction. Residual risk requires explicit recorded ratings; invalid residual inputs are labeled for review.

The CSV includes model IDs, impact basis, and feasibility method. User-authored formula prefixes are neutralized for spreadsheet use. Native export follows the existing save-dialog/write-file flow; browser export uses a CSV download.

## Next priorities

1. **Consistent assessment quality across every surface.** The register explicitly distinguishes unknown risk; legacy summary/editor/report code still has numerical fallbacks for absent evidence. Align those semantics with a versioned model and compatibility tests before making stronger readiness claims. Independently validate methodology tables: `src/lib/treatment.ts` explicitly records that its CAL table is transcribed and unverified.
2. **Context-correct threat reuse.** Verify template selection with realistic ECU names and descriptions. During browser QA, the zonal gateway reference produced infotainment-oriented threats through `draftAsset`; this deserves a separate catalog-selection investigation and regression fixtures.
3. **Change-focused daily review.** Use existing provenance, saved views, baselines, and continuous-assurance records to show what changed since an engineer's last review, which decisions may be stale, and exactly which records require attention.

Measure success with realistic multi-asset tasks: time to find incomplete paths, clicks to record a decision, consistency of risk/unknown states across views, and export traceability back to source records. Avoid feature-count targets.

## Assessment consistency delivered

Calculation model v2 now propagates unassessed risk through editors, portfolio metadata, analysis summaries, architecture overlays and report projections. Missing paths/damage, broken links and invalid ratings block report approval. A partially assessed threat remains unassessed overall; its valid individual paths remain actionable in the register and treatment workbench. Persisted residual results require explicit valid ratings and a complete decision; malformed residual drafts no longer crash the preview.

Raw project records and the existing valid-input matrix are preserved. Report exports carry `assessmentModelVersion: 2`; report fingerprints deliberately change, requiring a new review of previously approved baselines. CAL verification remains outstanding because the table has not been compared with the licensed standard text.

## Context-correct reuse delivered

Template matching now uses complete words/phrases and ranks specific terms ahead of broad interface keywords. A recognized asset name takes precedence over neighboring systems in the description; opaque names fall back to description evidence. Charging-interface terms no longer select the BMS template. The reference gateway now produces gateway firewall/firmware scenarios and three gateway attack paths.

Validation: ten new selection regressions; full suite 83 files / 1,690 tests passed; production build and style checks passed. Production-browser regeneration confirmed the gateway paths. No template ratings or existing saved assessments were rewritten.
