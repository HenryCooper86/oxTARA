# Usability Audit Completion Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task-by-task. The user has authorized continuing through all remaining audit work in this session.

**Goal:** Finish the actionable product changes from the 26 October usability audit and verify the novice engineering journey.

**Architecture:** Retain the current React/Tauri model and engineering calculations. Make report review task-first, provide a separately created and explicitly labeled training example, and repair form accessibility without changing decision authority or publication gates.

**Tech Stack:** React 19, TypeScript, existing CSS tokens, Vitest, Tauri.

**Spec:** `artifacts/usability-review-2026-10-26/README.md`; first increment recorded in `artifacts/usability-improvements-2026-10-26/README.md`.

## Global Constraints

- Preserve all earlier uncommitted improvements and existing user assessments.
- Reuse existing risk, treatment, evidence, and report workflows; no new dependencies.
- Training content and synthetic evidence must be conspicuously labeled and must never overwrite an existing analysis.
- Retain explicit save, engineer decisions, and approval checks.
- Actual Tata interviews, organization policy confirmation, and assistive-technology certification cannot be represented as completed by an automated walkthrough.

## Review Focus

- Report draft versus approved/changed baseline: task layout must not bypass approval or editing restrictions.
- Missing/changed report sources: actions must navigate to the correct source or explain what is missing.
- Existing versus new examples: fresh creation must preserve old analyses and provenance.
- Grouped controls and keyboard users: each option must have its own accessible name, with a named group and usable focus order.
- Small desktop and zoomed layouts: review actions and decision controls must remain reachable without clipped content.

## Task 1 — Report review hierarchy

Files: `src/views/Reports.tsx`, `src/components/ReportReadinessPanel.tsx`, `src/styles/report.css`, `src/styles/responsive.css`, existing report tests.

Interface: Keep `ReportReadinessPanel({readiness,onInspect})` and the existing report/exports. Put readiness tasks and document review actions before the optional full report preview; retain source inspection as an expandable detail. `inspectCheck` must open actionable records where possible.

- [x] Add regression cases for actionable blockers, reviewer focus/edit lock, and draft preview/export availability.
- [x] Implement the task-first layout and source routing with existing components.
- [x] Run focused report tests and inspect desktop/small-desktop UI.

## Task 2 — Versioned training example

Files: new `src/lib/training-example.ts` and tests; Dashboard, Project types/persistence as needed; shared training notice and report identification.

Interface: An explicit training marker `{ id: string, version: number }` on the project; a pure population helper builds a coherent gateway chain using existing factories and sealing utilities. Dashboard creates a fresh project then populates it.

- [x] Test reference integrity, rating rationales, treatment/evidence consistency, training identification, and independence of repeated creations.
- [x] Replace the unversioned demonstration with a labeled worked example, including explained choices and a practice task.
- [x] Preserve training identity through report/package output without altering older assessments.
- [x] Run focused example/import/report tests.

## Task 3 — Accessible form controls

Files: `src/components/ui/` controls and their tests; local CSS only if needed.

- [x] Reproduce the Avoid option's incorrect accessible name and check shared Field/group behavior.
- [x] Repair group labeling without replacing individual option names; cover single fields and grouped controls.
- [x] Check keyboard behavior and visible focus in the live workflow; inspect measured contrast for key text/control states.

## Task 4 — Complete workflow verification and handoff

Files: `artifacts/usability-completion-2026-10-26/`, `docs/product/` concise user/pilot guidance.

- [ ] Browser creation walkthrough blocked: localhost origin permission was declined. Covered data workflow and training creation with automated tests; existing portfolio was not changed.
- [x] Exercise boundary through treatment and draft export via a full data workflow test; verify report navigation and controls in the existing authorized preview. Browser file download was blocked by permission.
- [x] Verify keyboard access, narrow desktop layout, and zoom/reflow where supported; save current screenshots.
- [x] Run the full test suite, production build, style lint, and diff checks; obtain independent read-only review.
- [x] Save an audit-item closure table, evidence/limitations, and a practical Tata pilot script. Report remaining external validation separately.

Work remains uncommitted for user review; no deployment or merge is requested.

## Completion decisions and limits

- Implemented together in the existing checkout, then moved all uncommitted work to `usability/tata-engineer-workflow`. No merge, deployment, or commit. This preserves the first increment without copying dirty files.
- Training creation happens before first persistence, rather than a follow-up ordinary mutation: protected governance/evidence must be sealed by their existing APIs. This also avoids leaving a partially populated training project.
- The training example explicitly uses the built-in matrix and maximum feasibility method so its teaching rationale remains reproducible. Real new analyses retain the user's device defaults.
- The isolated browser origin and file-download permission gates were declined. No bypass attempted. Existing authorized preview checks and automated tests provide partial verification; native file dialogs and a fresh browser creation walkthrough remain unverified.
- Independent review found one print regression; classified Important and fixed with a failing-then-passing native print event test. No other findings or deferred code issues.
- Formal Tata user validation, organization policy approval, screen-reader validation, and native deployment acceptance remain external to this implementation.

## Three-role follow-through

The user confirmed all three target roles: cybersecurity/TARA, ECU software and functional safety. No approved organization policy was supplied.

- [x] Add shared Guidance entry points, role responsibilities and report-review handoffs; simplify destination labels and permission explanations.
- [x] Add a linked, unrated synthetic HARA event to the unreleased training example. Test that classification stays pending and publication is blocked.
- [x] Exercise real provider creation/save/reopen callbacks against in-memory browser and native-command test doubles; preserve existing projects and real-project defaults, including save failure cases.
- [x] Reproduce and repair grouped evidence-checkbox and tag-entry names; check related grouped fields.
- [x] Verify existing-preview role navigation and evidence names without saving project data. Refresh screenshot and three-role pilot script.
- [x] Run 2,448 frontend tests across 138 files, production build, style lint and native tests (19 passed, 2 live-service tests ignored). Independent review found one Minor copy mismatch, corrected; no Critical or Important findings in this increment.

The earlier isolated-browser creation/download restrictions still apply. Native unit tests and mocked command-boundary coverage do not replace native UI/file-dialog verification.
