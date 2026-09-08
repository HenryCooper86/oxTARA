# Verified-only readiness gate — design

Date: 2026-09-08. Audience: automotive security engineers doing daily ISO/SAE 21434 TARA work
(see `docs/product/2026-09-07-engineering-workflow.md`). Follows the evidence-per-control
increment; delivers the gate deferred since structured mitigations.

## 1. Goal

Let a project choose a stricter meaning of "treated": a threat above the acceptable risk
threshold counts as treated only when at least one of its linked controls is **verified and
has passing sealed evidence**. The choice is a per-project policy that travels with the
exported file, is printed in the report, and changes every readiness surface consistently.

Success: an engineer switches the policy on, the analysis pulse and the report readiness gate
reopen every threat whose controls are only proposed or implemented, the report's coverage
sentence and methodology say which rule was applied, and a colleague opening the exported
file sees the same readiness.

## 2. Scope

1. **Record.** `project.readinessPolicy?: ReadinessPolicy` with
   ```ts
   export type TreatmentPolicy = "active" | "verified";
   export interface ReadinessPolicy {
     /** What makes a threat above the threshold count as treated. */
     treatment: TreatmentPolicy;
   }
   ```
   Absent means `{ treatment: "active" }` — today's rule (at least one non-rejected control).
   The field is written only when the policy is `verified` and deleted when reset to `active`,
   so untouched projects keep their fingerprints.
2. **One definition of treated.** `src/lib/readiness-policy.ts` (pure; imports `./controls`,
   `./control-evidence`, `./types`):
   - `DEFAULT_READINESS_POLICY: ReadinessPolicy = { treatment: "active" }` (frozen).
   - `readinessPolicyOf(project): ReadinessPolicy` — the stored policy when valid, else the
     default.
   - `isDefaultReadinessPolicy(policy): boolean`.
   - `treatingControls(project, threat, policy = DEFAULT_READINESS_POLICY): ResolvedControl[]` —
     `active`: `activeControls(project, threat)`; `verified`: the linked controls with
     `status === "verified"` whose `controlEvidenceSummary(project, control.id).latest?.outcome
     === "passed"`.
   - `isTreated(project, threat, policy): boolean` — `treatingControls(...).length > 0`.
   - `readinessPolicySummary(policy): string` — `"Any active control"` or
     `"A verified control with passing evidence"`.
   - `treatmentPolicyHint(policy): string` — the readiness-step hint: `"Add controls for every
     risk requiring treatment."` or `"Verify a control with passing evidence for every risk
     requiring treatment."`.
3. **Consumers** derive `readinessPolicyOf(project)` once and use `isTreated`:
   - `projectReadiness` (engine): `treated`, `openTreatmentCount`, the "Risk treatment" step's
     hint via `treatmentPolicyHint`. The dashboard's "Treatment gaps" and project-card next
     action follow because they are derived from `projectReadiness`.
   - `priorityRisks` (reporting): `treatmentState` "covered" vs "gap".
   - `reportReadiness` "treatment" check: `highWithoutTreatment` uses `isTreated`; detail under
     the strict policy reads `N risk(s) have no verified, tested control.` (default wording
     unchanged).
   - Report narrative (`deterministicNarrative`): the gap sentence says `… lack(s) a verified,
     tested control …` under the strict policy (default: `… a proposed mitigation …`), and the
     coverage sentence becomes `Verified controls with passing evidence cover every threat
     scenario above the acceptable risk threshold; residual-risk decisions still require
     engineering review.` (default sentence unchanged).
   - Claim C-007 keeps its text (it counts `openTreatmentCount`, which follows the policy).
   - Markdown report: the treatment section line prints `controls defined (N, M implemented,
     K verified with evidence)` under the strict policy; methodology gains the line
     `Readiness policy: <summary>` after the risk model prose.
   - Report Studio: the methodology block prints `Readiness policy: <summary>` under the risk
     model summary; `reportFingerprint` includes `readinessPolicy` when set.
   - Not affected, deliberately: the canvas "unmitigated" lens (it keys on the threat's
     workflow status, not on controls), decision gates, the assurance case, the risk register's
     review state, and the baseline comparison (the policy changes what the report claims, not
     the evidence a decision rests on).
4. **Editor.** The Reports → Risk matrix tab gains a **Readiness policy** card under the
   heatmap: a select `aria-label="Treatment counts as done when"` with options
   `Any active control` / `A verified control with passing evidence`, a Save button (disabled
   when unchanged), and while a change is pending the warning `Switching the readiness policy
   demotes an approved report and can reopen treatment gaps.` Save is one undo-able edit
   labelled `Update readiness policy`, applied by the pure `applyReadinessPolicy(p, policy)`
   (deletes the field when default, else sets a fresh copy), followed by the toast `Readiness
   policy updated — treatment now requires a verified control with passing evidence` or
   `Readiness policy reset — any active control counts as treatment`.

### Non-goals

- Per-edition or app-wide policies; an organisation default for new projects.
- Refusing the "verified" status without evidence (the advisory check covers it).
- Changing decision, assurance-case or safety gates; a migration; a Rust change.

## 3. Modules

- `src/lib/types.ts` — `TreatmentPolicy`, `ReadinessPolicy`, `Project.readinessPolicy?`.
- `src/lib/readiness-policy.ts` (new) — as in §2.2.
- `src/lib/engine.ts` — `projectReadiness`, the Markdown treatment line and methodology.
- `src/lib/reporting.ts` — `priorityRisks`, `reportReadiness`, `deterministicNarrative`,
  `reportFingerprint`.
- `src/components/ReportDocument.tsx` — methodology line.
- `src/components/ReadinessPolicyEditor.tsx` (new) — the card; `src/views/Reports.tsx` renders
  it under `RiskModelEditor`.
- `src/styles/report.css` — card spacing (tokens only).

## 4. Effects and compatibility

- Projects without the field are untouched: same readiness, same fingerprint, same report.
- Switching to `verified` changes the fingerprint (approved report → needs review) and may
  raise `openTreatmentCount`; both are the intended signal. Export carries the field; import
  needs no normalisation (`readinessPolicyOf` falls back to the default for an invalid value).

## 5. Testing

- `readiness-policy.test.ts`: `readinessPolicyOf` fallbacks; `treatingControls` under both
  policies with verified + passed, verified + failed latest, verified + blocked latest,
  implemented + passed, verified + no evidence, rejected + passed; summaries and hints.
- `engine.test.ts`: readiness treated/open counts and the step hint under both policies;
  Markdown treatment and methodology lines.
- `reporting.test.ts`: `treatmentState`, the treatment check detail, the narrative sentences,
  C-007 count, fingerprint moves only when the field is set.
- `ReadinessPolicyEditor.test.tsx`: static render of both states, disabled Save when
  unchanged, `applyReadinessPolicy` deletes/sets; `ReportDocument.test.tsx`: methodology line.
- Gates and a browser walkthrough under `artifacts/verified-only-readiness-gate-2026-09-08/`.
