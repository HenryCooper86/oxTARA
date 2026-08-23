# Command Center & Threat Library QA

Date: 2026-08-23 (Phase 2 visual overhaul re-verification pass, Task 12)

## Scope

- Command center (`dashboard` view): portfolio stats, empty state, analysis portfolio cards, new-analysis flow, reference-TARA seeding.
- Threat library (`library` view): built-in asset-template catalog (Asset templates tab) and STRIDE-organized control catalog (Mitigation catalog tab).

Neither workspace had a prior QA record; this is their first.

## Interaction verification

- Started from an empty portfolio (fresh browser profile / empty `localStorage`); the kickoff panel rendered with "Create blank analysis" and "Open reference TARA" actions.
- Clicked "Explore a reference TARA" (hero action) — the sample project ("Zonal Gateway Reference TARA": 1 item, 1 asset, 4 threat scenarios, 3 damage scenarios, 4-element/3-flow architecture) was created and the app navigated straight to the TARA workspace, as `createProject` does for every new analysis.
- Returned to Command center via the sidebar nav; portfolio stats (`1 Active analyses`, `1 Assets in scope`, `4 Threat scenarios`, `1 High + critical risks`, `0 Treatment gaps`) matched the seeded project.
- Clicked "New analysis" — the "Start a new TARA" modal opened; clicked "Cancel" — the modal closed without creating a project (confirmed no extra portfolio card appeared).
- Clicked the "Zonal Gateway Reference TARA" project card — the app opened the project and navigated to `TARA workspace`, confirmed via the active sidebar nav item.
- Switched to Threat library. Typed "gateway" into the asset-template search field — the grid filtered down and the "Central Gateway" template remained visible among the results; cleared the field to restore the full 14-template grid.
- Clicked the "Mitigation catalog" tab — it became the active tab and rendered STRIDE-organized control groups (General automotive security controls, Spoofing, Tampering, Repudiation, Information disclosure, Denial of service, Elevation of privilege), each with a bulleted list of concrete controls.
- Did not exercise "Add to item" (inserting a template's damage/threat/control set into the open project's item) this pass — noted as unverified below.

## Visual verification

Captured via headless Chrome + CDP, 1920x936, dark and light, against the reference project.

- Command center, dark, 1920×936: `artifacts/design-qa/command-center-dark.png`
- Command center, light, 1920×936: `artifacts/design-qa/command-center-light.png`
- Threat library (Asset templates), dark, 1920×936: `artifacts/design-qa/threat-library-dark.png`
- Threat library (Asset templates), light, 1920×936: `artifacts/design-qa/threat-library-light.png`
- Threat library (Mitigation catalog), dark, 1920×936: `artifacts/design-qa/threat-library-mitigation-dark.png`

All five captures directly viewed.

**Command center.** The hero ("Turn vehicle architecture into defensible risk decisions."),
its three capability actions (Start an analysis / Explore a reference TARA / Open threat
intelligence) and the three-item proof list render cleanly in both themes. The five portfolio
stat tiles and the analysis-portfolio card below (risk pill, readiness bar, item/asset/threat/
path counts, next-best-action row) are legible with correct color coding — the amber "1 high
risk" pill keeps sufficient contrast against both the dark card and the light card fill. No
clipped text, no color regressions, no layout shift between themes beyond the expected
background/ink inversion.

**Threat library — Asset templates.** All 14 built-in asset-template cards render in a clean
4-column grid at this width, each with a title, description and 2-4 security-property pills
(Confidentiality/Integrity/Availability/Authenticity/Authorization/Non-repudiation). Pills stay
legible and color-coded consistently in both themes; card borders and hover affordances (the
chevron icon) are visible without being distracting.

**Threat library — Mitigation catalog.** Six STRIDE-organized control-group cards (plus the
general-controls card) render as two-column tiles with bulleted control lists; text wraps
cleanly with no truncation observed across the longer bullet items (e.g. "Message
authentication (MACs / CANsec) on critical signals"). Only captured in dark theme this pass —
light theme for this specific tab was not captured (see gap below).

No visual defect was found in any of the five captures.

## What was not verified this pass

- Threat library's "Add to item" action (inserting a template into the open project) was not
  exercised — only browsing and search/tab switching were verified.
- Mitigation catalog was not captured in light theme (Asset templates was, in both themes; the
  two tabs share the same card/pill primitives, so a regression specific to Mitigation catalog's
  light rendering is unlikely but not directly confirmed).
- Narrow-window behavior was not checked for either workspace; this pass verified 1920x936 only.
- The empty-portfolio kickoff panel (`.kickoff-panel`) was exercised once during interaction
  verification but not separately screenshotted in both themes.

final result: passed
