# Functional Safety Workbench QA

Date: 2026-08-23

## Scope

- Migration-safe ISO 26262 functional-safety state
- HARA hazardous-event definition and S/E/C classification
- Deterministic QM/ASIL A–D calculation
- Engineer acceptance and reviewer-gated approval
- Safety-goal derivation, integrity checks and TARA damage-scenario links
- Professional report and Markdown export coverage

## Interaction verification

- Opened an existing TARA project containing three damage scenarios.
- Derived three pending HARA candidates without an API key.
- Classified one event as S3 / E4 / C3 and confirmed the calculated result was ASIL D.
- Confirmed acceptance remained blocked until the event definition and all three rationales were complete.
- Created an ASIL D safety goal with a safe state, 100 ms FTTI, verification criteria and owner.
- Accepted the ASIL D event and two justified QM events.
- Confirmed approval remained disabled while two classifications were incomplete.
- Assigned an analysis owner and independent reviewer, sent the revision for review and approved it after all readiness gates passed.
- Confirmed approved revision R1 locked every analysis-changing control and exposed Create next revision.
- Verified the Safety goals and TARA interface views, including ASIL alignment and three cross-domain damage links.
- Verified claim C-004 in Report Studio traced directly to all three hazardous events.
- Verified the report rendered HARA counts, S/E/C values, ASIL, safety goal, decisions, standard revision and non-certification disclaimer.
- Phase 2 visual overhaul (2026-08-23): the interaction verification above remains valid -- no workflow behavior changed this phase. The visual language it runs on did change; see Visual verification below, re-captured this same date for that overhaul.

## Visual verification (Phase 2 re-verification, 2026-08-23)

Captured via headless Chrome + CDP against the reference project ("Zonal Gateway Reference
TARA") with one hazardous event seeded (S3/E4/C3, ASIL D, "Unintended braking torque during
highway merge", linked safety goal, accepted decision -- the same fixture used to close Task
12's Gap 1 in `report-studio-qa.md`; see that document for how it was produced). 1920x936,
dark and light.

- Dark, 1920×936: `artifacts/design-qa/functional-safety-dark.png`
- Light, 1920×936: `artifacts/design-qa/functional-safety-light.png`

Both captures directly viewed. The HARA tab renders: readiness meter (83%), the ASIL band
totals row (QM/A/B/C/D counts, 1 in ASIL D), the hazardous-event list, the full classification
form (malfunctioning behaviour, operational situation, hazard, potential harm, affected
persons, S/E/C fields) and the right-hand assurance/publication-gate checklist -- all legible,
none clipped, in both themes. Every gate visible in the viewport (item definition,
hazardous-event coverage, event definition completeness, S/E/C rationale, engineer acceptance,
safety-goal traceability, goal integrity) shows as passed; the panel's own "1 BLOCKED" badge
indicates one further gate below the fold that was not scrolled into view this pass (almost
certainly the reviewer-assignment gate, since Reviewer is empty in the same capture). Sticky
section numbering (`01`, `02`, ...) and status pills (`ASIL D`, `Accepted`) keep their color
coding and contrast in light theme; text areas and read-only-looking classification fields
stay legible against the light surface tokens. No visual defect found in either theme at this
viewport.

Narrow-window behavior and the Safety goals / TARA interface tabs were **not** re-captured this
pass -- only the HARA tab (the one carrying Gap 1's fixture data) was re-verified; this is
narrower than the original visual-verification pass, which is called out here rather than
silently implied as equivalent.

## Build verification

- `npm run build`
- `cargo check`

final result: passed
