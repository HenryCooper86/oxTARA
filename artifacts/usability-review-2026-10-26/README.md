# oxTARA usability review — 26 October 2026

oxTARA has a credible foundation for automotive cybersecurity engineering. Its setup form, linked risk register, explicit treatment decisions, and report review are useful. It is not yet consistently easy to understand: the same assessment receives contradictory status language, several different progress measures, and an abrupt change of workspace during the guided journey.

Audience assumption: automotive engineers in a pilot organisation performing or reviewing TARA. No pilot engineers were interviewed, and no internal process, risk policy, terminology, or reporting template was supplied. This is an expert walkthrough, not evidence of user adoption or standards compliance.

## Scope and method

Reviewed the current local frontend at `http://127.0.0.1:1420/` in Chrome, using its existing browser-local portfolio. Inspected the setup dialog without creating an analysis; opened the first existing Zonal Gateway Reference TARA; followed Continue analysis into treatment; inspected the register, report review, and export dialog. No assessment records or preferences were intentionally edited. Seven screenshots were captured, saved, reopened, and inspected in this run.

The browser already had a collapsed sidebar and expanded Advanced navigation. Source inspection confirms these are persisted preferences; the fresh default is an expanded sidebar with Advanced closed. The screenshots must not be presented as pristine first-launch defaults.

## Priority findings

### 1. High — Home gives false reassurance

**Evidence: steps 1, 4, 5, 6.** Home displays “Within threshold” and zero treatment gaps. The opened analysis has six attack paths needing decisions; report review says these are above the acceptable threshold and block approval.

The code explains the discrepancy: `Dashboard.tsx` derives its status from high/critical counts and `openTreatmentCount`. `projectReadiness()` in `engine.ts` defines that count as missing control coverage, separately from missing decisions. With proposed controls present, the badge can say “Within threshold” even though medium risks exceed this project's acceptance threshold.

**Change:** distinguish “Risks above threshold,” “Decisions needed,” and “Controls needing evidence.” Reserve “Within threshold” for a calculation that actually checks the applicable threshold. Use the same source of status across Home, register, and report. A control being recorded must not imply risk acceptance.

**Acceptance example:** this reference analysis should show six decisions needed on both Home and the register, with no green within-threshold badge.

### 2. High — The guided journey loses its context at treatment

**Evidence: steps 3–4.** “Continue analysis” opens “Assurance Workbench,” introduces Goals, Claims, CAL and publication gates, and replaces 86% analysis progress with 0% assurance readiness. The correct attack path is selected, which is good, but the user must infer why the workflow and score changed.

**Change:** retain the five-stage journey and selected asset while recording treatment, or give the destination a clear “Record risk treatment” heading and “Back to analysis” link. Expand the full assurance case only when needed. Label the action “Record treatment decision” rather than a generic Continue.

**Acceptance example:** an engineer can record a decision and resume the same analysis without needing to understand the assurance-case navigation model.

### 3. Medium — Progress is mechanically valid but hard to interpret

**Evidence: steps 3, 4, 6.** The interface shows “Step 5 of 5,” “6/7 steps recorded,” 86% analysis progress, 0% assurance readiness, and 73% report readiness for one project. These represent different sets of checks, but the relationship is not explained where the engineer encounters them.

**Change:** use one visible five-stage journey and describe outstanding work in counts: “6 treatment decisions remain” and “3 checks block approval.” Keep detailed completeness metrics available on demand. Treat these as completion indicators, never as confidence in the engineering conclusion.

### 4. Medium — Residual-risk guidance contradicts the register

**Evidence: treatment accessibility text and step 5.** Treatment says “Left blank, residual risk reports the same as initial.” The register shows “Not rated” and explains that residual risk appears only when explicit ratings are recorded. The treatment helper is below the captured viewport; its wording was verified in the live accessibility tree and `components/assurance/TreatmentPanel.tsx:445`. The register explanation is in `components/builder/RiskRegister.tsx:154`.

**Change:** use a shared explanation aligned with actual behavior: “Leave blank if residual risk has not been assessed.” If any output deliberately carries initial risk forward, label that explicitly as an assumption. The review did not test saving or exports, so it establishes a copy inconsistency, not the final calculation behavior.

### 5. Medium — Dense treatment and report layouts increase learning effort

**Evidence: steps 4 and 6.** The treatment sidebar truncates attack-path names and wraps STRIDE labels awkwardly. Feasibility uses ELA/SPE/KNO/WIN/EQU while report tables use different abbreviations. The report screen gives a large cover preview substantial space while actions and blockers occupy narrow columns.

**Change:** show short plain-language metric labels, with professional terms available in help. Make the selected path's complete name easy to inspect. Prioritize the remaining-work checklist and the current decision; let engineers expand evidence and publication detail when useful.

### 6. Medium — Existing learning examples need a version and review cue

**Evidence: steps 4–6.** The existing gateway reference contains media-player and infotainment scenarios and lacks feasibility rationales. An engineer learning from it may mistake these for an endorsed gateway assessment.

This is an older saved example. The current source already contains a gateway-specific template and matching tests, so this is not evidence that newly generated examples still have the same content.

**Change:** identify examples as training data, display their template version, and offer a separate current example without overwriting existing assessments. Provide at least one coherent worked chain with a rating rationale, linked control, evidence, and explained treatment decision.

## Walkthrough and screenshots

### 1. Home — needs correction

Clear primary action and portfolio overview. Status language can mislead about unresolved treatment decisions. Icon-only navigation in this saved layout relies on recognition; fresh defaults retain labels.

![Step 1 — Home](01-home.jpg)

### 2. Start an analysis — good

Only the name is required; optional context is clearly marked. Examples and the “Create and define boundary” label explain the next task. Name input receives visible focus, and Cancel returned focus to the initiating button. Creation itself was not submitted.

![Step 2 — Setup dialog](02-start.jpg)

### 3. Resume guided analysis — promising, inconsistent progress

Plain questions and a five-stage model are understandable. The next action names a specific path. The adjacent seven-step progress counter and generic Continue label weaken that clarity.

![Step 3 — Guided analysis](03-guided-analysis.jpg)

### 4. Record treatment — needs simplification

The correct path and its risk context are carried into the editor. Mandatory rationale and a disabled Save action make prerequisites visible. The workspace switch, unrelated assurance checks, truncated labels, and abbreviations add cognitive load. No decision was saved.

![Step 4 — Treatment workspace](04-treatment.jpg)

### 5. Review risk register — strong

Stable IDs, named missing decisions, separate initial/residual columns, filters, and direct record actions support daily work. Missing rationale remains visible. This is a strong model for the rest of the product's status language. File import/export and filter behavior were not exercised.

![Step 5 — Risk register](05-register.jpg)

### 6. Review report — useful, visually dense

Draft status, three specific approval blockers, reviewer assignment, and source references are explicit. Draft export remains available. The preview and two side panels compete for attention; prioritize the outstanding review tasks.

![Step 6 — Report review](06-reports.jpg)

### 7. Choose export — clear

Word, PDF, and Markdown each explain their purpose. The dialog says the exported document keeps Draft status. Files were not exported or opened, so format correctness is outside this review.

![Step 7 — Export choices](07-export.jpg)

## Accessibility observations and limits

Positive observations: visible input focus; focus restoration after setup cancellation; labeled controls in the accessibility tree; a skip-to-content link; textual statuses alongside colors.

Risks needing verification: small muted helper text, narrow treatment navigation, icon-only navigation in collapsed mode, and report readability at zoom. The accessibility tree exposed the Avoid treatment option with a generic decision label rather than “Avoid”; confirm its accessible name with a screen reader. No measured contrast, keyboard-only completion, screen-reader, zoom, or small-viewport audit was performed. No accessibility compliance claim is made.

The native Tauri shell, persistence, file dialogs, AI provider setup, team exchange, approval submission, large analyses, and fresh-project completion were not tested. The walkthrough used existing browser-local data. Source inspection supports the named causes but is not a regression test run.

## Recommended next increment

1. Correct Home status semantics and residual-risk wording.
2. Keep treatment within a clearly labeled guided journey; unify stage counts and explain outstanding work.
3. Improve treatment labels and report task hierarchy; supply a versioned, coherent worked example.
4. Validate with a small engineer pilot before expanding features.

For that pilot, propose tasks rather than a presentation: define a gateway boundary, add an asset and damage scenario, explain a feasibility rating, record treatment with rationale, identify what blocks approval, and export a draft. Ask engineers to explain “control proposed,” “decision recorded,” and “risk accepted” in their own words. Observe completion time, wrong turns, assistance needed, and interpretation errors. Suggested targets are hypotheses to agree with the team, not established usability benchmarks.

Confirm the pilot organisation's actual item structure, approved risk policy, reviewer responsibilities, supplier exchange format, and permitted AI deployment before claiming organization fit. Preserve the useful technical depth while making the normal path obvious: define scope → identify harm and attacks → assess risk → record treatment → review and share.
