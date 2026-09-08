# Verified-only readiness gate verification — 8 September 2026

A project can now require more than an active control before a risk counts as treated. The new
per-project readiness policy (`Project.readinessPolicy`, absent by default) is read by one
function, `isTreated` in `src/lib/readiness-policy.ts`, and every surface that used to ask "does
this threat have an active control" now asks through that policy instead. Switching it from
"Any active control" to "A verified control with passing evidence" tightens the definition
everywhere at once — the analysis pulse, the dashboard tile, the report's priority rows and its
"Priority-risk treatment" gate, the Markdown and Report Studio methodology lines — without
touching the register itself.

## Verification

- `npx tsc --noEmit` — clean.
- `npm run lint:styles` — "Styles OK."
- `npm run test:run` — 99 files / 2,001 tests passed (baseline before this branch: 97 files /
  1,981 tests).
- `npm run build` — production build succeeded (built in 1.58s).

## Browser walkthrough

Vite dev server, Chrome, browser (localStorage) persistence, project "Zonal Gateway (colleague
copy)". Selects were driven through their native setters plus `change` events; everything else
is the real app.

1. `01-readiness-policy-card-default.jpg` — Reports → Risk matrix: the new card under the
   heatmap. "Treatment counts as done when" = "Any active control", Save disabled, caption
   "Readiness policy: Any active control". Fingerprint `fp1-3158294a96069adc`, sidebar 86%, no
   treatment gaps.
2. `02-policy-switched-warning.jpg` — select changed to "A verified control with passing
   evidence": the warning line "Switching the readiness policy demotes an approved report and
   can reopen treatment gaps." and Save enabled.
3. `03-saved-toast-treatment-gaps.jpg` — after Save: toast "Readiness policy updated — treatment
   now requires a verified control with passing evidence"; fingerprint moved to
   `fp1-88c4ffccd877ed0f`; sidebar dropped to 71% with "2 treatment gaps"; Save disabled again;
   caption reads the strict label.
4. `04-analysis-strict-treatment-hint.jpg` — Analysis workspace step 5 "Risk treatment" hint
   reads "Verify a control with passing evidence for every risk requiring treatment."; Analysis
   pulse 71%, 5/7 stages ready.
5. `05-dashboard-treatment-gaps.jpg` — Home dashboard tile "Treatment gaps" = 2; the project
   card's next best action is the strict hint; readiness 71%.
6. `06-report-readiness-strict-detail.jpg` — Report Studio publication gates: "Priority-risk
   treatment" blocking with "2 risks have no verified, tested control."; readiness 62% (7
   passed, 2 advisory, 4 blocking).
7. `07-priority-table-and-methodology-policy.jpg` — the priority threat scenarios table shows
   both rows as "Gap" (TS-001 with 4 controls / 1 implemented, TS-002 with 3 controls); the risk
   model block's head carries "Readiness policy: A verified control with passing evidence".
8. `08-gap-closed-by-verified-evidence.jpg` — Controls view: MT-004 (which has "1 · Passed"
   evidence) set to Verified → the "Verified" tile reads 1 and the sidebar reads 79% with "1
   treatment gap" (TS-001's gap closed; TS-002's stays).
9. `09-verified-without-evidence-gap-stays.jpg` — MT-008 (no evidence, linked to TS-002) set to
   Verified → tile "Verified" = 2 but still "1 treatment gap": a status click alone never clears
   the strict gate.
10. `10-policy-reset.jpg` — Reports → Risk matrix: policy reset to "Any active control", toast
    "Readiness policy reset — any active control counts as treatment", sidebar back to 86% with
    no treatment gaps.

## Checks without a screenshot

- Fingerprint round trip on the same project state: before `fp1-44cafe2a4f3f7fc4` → strict
  `fp1-b593916ec9b09ca7` → reset `fp1-44cafe2a4f3f7fc4`; the localStorage project carries no
  `readinessPolicy` key after the reset.
- Markdown export (real `generateReport` on a fixture with one Critical threat and one linked
  control): strict + verified with passing evidence → "controls defined (1, 1 implemented, 1
  verified with evidence)" and "Readiness policy: A verified control with passing evidence.";
  strict + proposed → "controls defined (1, 0 implemented, 0 verified with evidence)"; default →
  "controls defined (1, 1 implemented)" and "Readiness policy: Any active control." (no tally
  suffix).
- A page reload preserved the reset (dashboard "Treatment gaps" 0).

## Effects

- The fingerprint moves only when the policy is set — the field is absent for the default, so
  untouched projects keep their fingerprints and approved reports. Switching to the strict
  policy demotes an approved report, and the card's warning says so before Save is pressed.
- Under the strict policy, open-treatment counts can rise: the dashboard tile, the analysis
  pulse, the report readiness gate, the priority table and the report's control-coverage
  statement all follow the same `isTreated` definition, so they move together.
- No migration. The `readinessPolicy` field is written onto the project only when the policy is
  strict and deleted again on reset; a control's status is never changed by the policy itself.
- Not affected: decision gates, the assurance case, register review state, baseline comparison,
  and the canvas "unmitigated" lens, which keys on threat status rather than the readiness
  policy.
