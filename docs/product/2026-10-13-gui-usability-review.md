# oxTARA GUI usability and product direction

Reviewed 2026-10-13 against `37ddf25`, followed by the approved GUI changes and the requested reporting/setup continuation in this working tree.

## Product judgment

The product has a coherent purpose: help an automotive cybersecurity engineer produce a traceable TARA, understand what remains unfinished, and give a reviewer the basis for each decision. The connected scope → asset → harm → attack path → treatment → evidence model supports that purpose. Local persistence, the reference assessment, deterministic ratings, and explicit review records are useful foundations.

The main product risk is breadth. An engineer should be able to finish the normal assessment through Home, Analysis, and Reports. Architecture, safety, governance, and continuous assurance should be available when the work calls for them. Their existence should not make a first assessment feel like several products to learn.

This is a source-based product and interaction review, not user research or proof of market demand. Browser access to the local app was declined. No live screenshots, layout measurements, interactive keyboard checks, or desktop-runtime checks were obtained in this pass.

## Flow findings

| Step | Source-based assessment | Finding and action |
| --- | --- | --- |
| 1. Start an analysis | Naming clarified; separate boundary step retained | Home has a clear start action and a reference assessment. The setup form now asks for “Analysis name” and marks environment/context as optional, explaining that system boundaries come next. This avoids using the same question for two different records. A later refinement could prefill a boundary for explicit review while retaining multiple-boundary support. |
| 2. Define scope and add assets | Improved in this pass | The item editor previously placed ISO 26262 safety goals ahead of assets, while the guide asked for assets. Assets now come first. Safety goals remain editable under a native expandable section with their count visible. |
| 3. Resume unfinished work | Improved in this pass | The stage banner previously described a project-wide gap without an action and could sit above an unrelated selected record. “Continue analysis” now opens the first unfinished boundary, asset, damage scenario, threat, or path. The text names the affected record. |
| 4. Inspect a threat | Accessibility defect addressed in markup | Threat expansion was a click handler on a `div`. It is now a native button with expanded state and a relationship to the visible content. Edit and delete remain separate buttons, named for the specific threat. Actual keyboard and screen-reader behavior still needs interactive verification. |
| 5. Record treatment | Strong existing traceability; clearer entry | The new continuation action opens the exact attack path in the existing treatment editor when controls meet the project policy but the treatment decision or rationale is missing. Control gaps stay in the threat editor. No ratings or approvals are written by navigation. |
| 6. Review and export | Simplified in the continuation | Reports now has one Export action with Word, PDF/print, and Markdown choices. Full-project JSON is clearly identified under backup/data options. Blocking checks appear before claims, their explanations wrap, and passed checks expand on demand. Technical metadata and optional narrative tools are expandable; a pending narrative opens for review. The sidebar now matches the preview's effective publication status after baseline drift. |

Sources: [Dashboard](../../src/views/Dashboard.tsx), [setup form](../../src/components/AnalysisSetupForm.tsx), [boundary editor](../../src/components/builder/ItemEditor.tsx), [analysis workspace](../../src/views/TARAView.tsx), [threat editor](../../src/components/builder/AssetEditor.tsx), [Reports](../../src/views/Reports.tsx).

## Approved changes delivered

- Assets appear before optional safety links. Existing safety records and editing actions are retained.
- The top bar uses the same workspace labels as the navigation registry. The analysis tree and edit dialog consistently use “boundary”; the explanatory copy retains the professional term “item.”
- Threat expansion is a keyboard-operable native button rather than a pointer-only container.
- The guide has a specific next task and a continuation action. Selection works across boundaries and assets rather than defaulting to the first record. It uses existing impact, feasibility, risk-threshold, treatment-policy, and decision-completeness checks.
- Once those core steps are recorded, the guide offers “Review report” and points to supporting evidence and publication checks. The analysis pulse is labelled “Analysis progress,” with “steps recorded,” to distinguish progress from approval.
- The Reports toolbar leads with Export. The format chooser preserves the existing export implementations and separates a full project package from a report document.
- Blocking publication checks precede report claims and retain their full explanatory text. Reviewer assignment focuses the reviewer input, or the revision controls if the approved revision is locked. Passed checks and review notes remain accessible in disclosures.
- Report metadata and optional narrative tools are expandable. A pending narrative remains exposed for engineer review. All approval checks remain unchanged.
- The portfolio now also says “Analysis progress,” and uses “Boundaries” consistently. Setup distinguishes the assessment name from optional environment/context and the subsequent boundary definition.
- Deferred assessment context can be added later from the scope publication check or Report details. The editor writes the project description; boundary descriptions remain separate. If context exists but a boundary is missing, the scope check opens Analysis. Approved revisions require a new revision before context or reviewer edits.

The continuation resolver is read-only. It does not fill missing ratings, accept generated material, weaken publication gates, or mark a risk accepted. The existing report checks remain responsible for publication readiness.

## Further simplification priorities

1. **Hands-on validation.** Verify the new continuation and export interactions with engineers. Check that participants distinguish analysis progress, report checks, recorded decisions, and approval.
2. **Setup continuity.** Evaluate whether prefilled boundary drafts would reduce repeated entry without implying that scope has already been reviewed. The current pass clarifies naming; it does not automatically create boundaries.
3. **Recovery and navigation.** The top-bar back arrow closes the project. A later GUI pass should evaluate whether users expect ordinary navigation instead. Check deletion undo, save failures, and import replacement with real interactions.
4. **Desktop density.** Verify the tree/editor/assistant combination and report columns at normal laptop sizes and enlarged text. The CSS has responsive rules, but source inspection cannot establish comfortable reading widths or absence of clipping.

## Validation and next user study

Automated checks cover navigation choices from empty scope through report review, multiple boundaries, invalid damage ratings, incomplete sibling paths, missing damage links, custom risk thresholds, verified controls with failing/passing evidence, exact treatment targets, rendered disclosure semantics, report-check ordering, stale-approval display, and export-option dispatch/disabled states. Final verification passed all 125 frontend test files / 2,234 tests, the production build, style checks, and whitespace checks. Independent source review identified the missing deferred-context editor; the fix was re-reviewed and the issue was resolved. The build retains the existing large-chunk and mixed Tauri import warnings. Rust was unchanged and its tests were not rerun for these GUI passes.

Run the following tasks with a small initial group of practicing engineers, using the GUI without a guided demonstration:

1. Create an assessment, define a boundary, and add an asset.
2. Record harm, an attack path, and the rationale for its ratings.
3. Leave and resume an assessment containing two boundaries; find the unfinished record.
4. Record a treatment decision and explain why “decision recorded” differs from accepted residual risk.
5. Locate a report blocker, inspect the source evidence, and export a draft.

Proposed acceptance targets: at least four of five participants complete each task without facilitator rescue; all participants distinguish calculated risk, recorded decision, and approval; no participant mistakes a progress percentage for a safety/compliance verdict. Record task completion, wrong turns, requests for help, and terminology confusion. These are future acceptance targets, not measured results.

Interactive release checks still required: mouse and keyboard continuation, focus after changing records, expand/collapse with Enter and Space, edit/delete independent of expansion, visible focus, screen-reader announcement of states, narrow-window and enlarged-text layouts, retention of safety-goal edits, the export dialog and native print flow, and adding omitted assessment context from the publication check.
