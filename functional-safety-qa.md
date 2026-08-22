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

## Visual verification

- Desktop viewport: 1920 × 932.
- Checked navigation hierarchy, three-panel workbench density, sticky editor heading, table readability, status contrast, overflow and disabled approved-state controls.
- Final screenshot: `artifacts/design-qa/functional-safety-workbench.png`.

## Build verification

- `npm run build`
- `cargo check`

final result: passed
