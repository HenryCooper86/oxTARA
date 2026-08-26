# Guided Experience Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the approved guided-experience design into a production-ready oxTARA flow: a progressive sidebar, plain-language analysis setup, and one readiness-backed first-run journey.

**Architecture:** Keep the existing project schema, readiness engine, mutation paths, professional workspace titles, and shortcut targets intact. Add presentation-only navigation groups and a pure guided-experience projection, then compose controlled React components into Dashboard, Shell, and TARAView. The complete `NAV` registry stays in its current canonical shortcut order; the sidebar derives its display order by group without reordering that registry.

**Tech Stack:** React 19, TypeScript 5.8 in strict mode, Vite 7, Vitest in Node mode, server-rendered component tests, the existing icon and design-token system. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-08-26-guided-experience-design.md`

## Global Constraints

- Follow red-green-refactor for every behavior: add a test, observe the intended failure, implement the smallest production change, and observe the targeted test pass.
- Do not change the `Project`, Item, Asset, Damage, Threat, Attack Path, Treatment, readiness, or persistence schemas.
- Do not reorder the canonical `NAV` array. `commands.ts` resolves existing numeric navigation shortcuts from its positions. Sidebar display order must come from group filtering.
- Keep all ten views in the command palette and preserve project-required checks, keyboard shortcuts, alert badges, `aria-current`, and professional topbar titles.
- Keep all mutations on `app.createProject` and `app.mutateProject`; never mutate during render.
- React StrictMode is enabled. State updaters must remain free of side effects.
- `src/styles/responsive.css` stays the final style import, and all media queries added by this plan belong there.
- All CSS values use existing design tokens where the style lint requires them. Do not add inline SVGs, emoji icons, custom CSS art, or new image assets.
- The existing untracked `artifacts/usability-audit-2026-08-26/` directory is audit evidence owned by the user. Do not stage it.
- Each phase gets a focused conventional commit and an immediate `git push origin main`, as requested by the user. If a phase needs a corrective follow-up before its push, amend only the phase's unpushed commit.
- Before claiming completion, run the full automated gate and browser-based design QA at matching desktop and compact states.

## File and Interface Map

**New:**

| File | Responsibility |
|---|---|
| `src/lib/guided-experience.ts` | Setup examples and pure readiness-to-five-stage projection |
| `src/lib/guided-experience.test.ts` | Projection, progress, active-stage, and example contracts |
| `src/components/AnalysisSetupForm.tsx` | Controlled question-based setup fields and example choices |
| `src/components/AnalysisSetupForm.test.tsx` | Accessible copy, pressed state, disabled state, and callback wiring |
| `src/components/builder/GuidedJourney.tsx` | Zero-item checklist and non-empty stage banner |
| `src/components/builder/GuidedJourney.test.tsx` | Checklist action hierarchy and stage semantics |
| `src/views/TARAView.test.tsx` | Existing real-render harness extended for zero/non-empty workspace branches |

**Modified:**

| File | Change |
|---|---|
| `src/lib/nav.ts` | Required group metadata and stable group-filter helper; shorter sidebar labels |
| `src/lib/nav.test.ts` | Exact group memberships and order |
| `src/components/Shell.tsx` | Advanced disclosure state, persistence, compact coordination, grouped rendering |
| `src/components/Shell.test.tsx` | Default collapse, forced visibility, semantics, compact labeling, roving order |
| `src/views/Dashboard.tsx` | Controlled setup draft, examples, new copy, unchanged create path |
| `src/views/TARAView.tsx` | Checklist, boundary flow, pulse suppression, guided stage banner |
| `src/styles/layout.css` | Progressive-navigation styles |
| `src/styles/views.css` | Setup, checklist, and stage-banner styles |
| `src/styles/responsive.css` | Compact-width stacking and banner overflow |
| `design-qa.md` | Final reference-versus-build QA result and remaining P3 notes |

---

## Phase 0: Publish the approved specification and implementation contract

**Files:**

- Create: `docs/superpowers/plans/2026-08-26-guided-experience.md`
- Existing approved spec: `docs/superpowers/specs/2026-08-26-guided-experience-design.md`

- [x] **Step 1: Confirm only the plan and the already-approved spec are in scope**

```bash
git status --short --branch
git log -1 --oneline
```

Expected before this phase commit: `main` is one commit ahead of `origin/main`, and the only unrelated path is the untracked audit-artifact directory.

- [x] **Step 2: Run the documentation safety checks**

```bash
rg -n "T[B]D|T[O]DO|F[I]XME|decide later|to be determined" docs/superpowers/specs/2026-08-26-guided-experience-design.md docs/superpowers/plans/2026-08-26-guided-experience.md
git diff --check
```

Expected: the scan finds no unresolved planning markers; `git diff --check` exits 0.

- [x] **Step 3: Commit and push the implementation contract**

```bash
git add docs/superpowers/plans/2026-08-26-guided-experience.md
git commit -m "docs: plan guided experience implementation"
git push origin main
```

Expected: both the previously committed design spec and this plan are present on `origin/main`; the audit-artifact directory remains untracked.

---

## Phase 1: Progressive workspace navigation

**Files:**

- Modify: `src/lib/nav.ts`
- Modify: `src/lib/nav.test.ts`
- Modify: `src/lib/commands.ts`
- Modify: `src/lib/commands.test.ts`
- Modify: `src/components/Shell.tsx`
- Modify: `src/components/Shell.test.tsx`
- Modify: `src/components/overlay/CommandPalette.tsx`
- Modify: `src/styles/layout.css`
- Test unchanged: `src/lib/commands.test.ts`

**Interfaces:**

```ts
export type NavGroup = "primary" | "advanced" | "utility";

export interface NavDescriptor {
  id: View;
  label: string;
  projectRequired: boolean;
  group: NavGroup;
}

export function navItemsByGroup(group: NavGroup): readonly NavDescriptor[];
```

`SidebarNavProps` gains `advancedExpanded: boolean` and `onToggleAdvanced: () => void`. `Shell` owns persisted disclosure state under `oxtara.advanced-nav-expanded` and coordinates it with the existing compact-sidebar state.

- [x] **Step 1: Add failing registry tests**

Extend `src/lib/nav.test.ts` with exact assertions:

```ts
expect(navItemsByGroup("primary").map(({ id, label }) => [id, label])).toEqual([
  ["dashboard", "Home"],
  ["tara", "Analysis"],
  ["library", "Guidance"],
  ["reports", "Reports"],
]);
expect(navItemsByGroup("advanced").map((item) => item.id)).toEqual([
  "architecture", "safety", "assurance", "governance", "continuousAssurance",
]);
expect(navItemsByGroup("utility").map((item) => item.id)).toEqual(["settings"]);
expect(new Set(NAV.map((item) => item.group))).toEqual(new Set(["primary", "advanced", "utility"]));
```

Keep the current one-to-one `NAV`/`VIEWS` and non-empty-label tests.

- [x] **Step 2: Observe RED**

```bash
npx vitest run src/lib/nav.test.ts
```

Expected failure: `navItemsByGroup` is not exported and descriptors do not have `group`.

- [x] **Step 3: Implement group metadata without moving registry entries**

Add `group` to every `NAV` descriptor while keeping the array's existing id order. Add the pure filter helper. Update the labels exactly as specified: Home, Analysis, Guidance, Reports, Architecture, Functional safety, Assurance case, Governance, Product assurance, Settings.

- [x] **Step 4: Observe the registry GREEN and prove shortcut targets did not move**

```bash
npx vitest run src/lib/nav.test.ts src/lib/commands.test.ts
```

Expected: both files pass, including all current numeric shortcut mappings.

- [x] **Step 5: Add failing sidebar rendering tests**

Extend `src/components/Shell.test.tsx` to render `SidebarNav` with the new disclosure props and assert:

```tsx
expect(markup).toContain('aria-expanded="false"');
expect(markup).toContain('aria-controls="advanced-workspaces"');
expect(markup).not.toContain('>Architecture<');
expect(markup.indexOf('>Home<')).toBeLessThan(markup.indexOf('>Advanced<'));
expect(markup.indexOf('>Advanced<')).toBeLessThan(markup.indexOf('>Settings<'));
```

Add separate cases proving:

- `advancedExpanded` renders all five Advanced destinations in the approved order;
- `activeView="architecture"` forces those destinations visible even when the preference is false;
- compact markup includes accessible `title`/screen-reader labels for Home, Advanced, and Settings;
- one enabled destination retains `tabindex="0"`, disabled destinations are skipped, and visible Advanced destinations participate in DOM order;
- Reports, Functional safety, and Product assurance badges still render with their existing accessible titles.

- [x] **Step 6: Observe the sidebar RED**

```bash
npx vitest run src/components/Shell.test.tsx
```

Expected failures: no Advanced disclosure, no grouped visibility, and no new props/state.

- [x] **Step 7: Implement grouped rendering and defensive persistence**

In `Shell.tsx`:

1. Add `ADVANCED_NAV_EXPANDED_KEY = "oxtara.advanced-nav-expanded"` and a defensive reader mirroring `readSidebarCollapsed`.
2. Derive Primary, Advanced, and Utility arrays with `navItemsByGroup`.
3. Build `visibleItems` as Primary + visible Advanced + Utility; reuse the existing alert and destination-button renderer so its accessibility behavior cannot fork.
4. Render a native Advanced disclosure button between Primary and Utility with `aria-expanded` and `aria-controls="advanced-workspaces"`.
5. Set `effectiveAdvancedExpanded = advancedExpanded || activeDescriptor.group === "advanced"`.
6. When compact Advanced is activated, expand the sidebar first and then open Advanced; use the existing icon system and a readable title/screen-reader label.
7. Write storage from an effect inside `try/catch`; the in-memory state remains authoritative if storage is unavailable.
8. Keep the professional `viewTitle` mapping unchanged.
9. Keep the former professional destination names as command-palette search terms, while rendering only the approved short label in the result. This preserves searches such as `risk`, `TARA`, and `threat` without cluttering the sidebar.

Add navigation styles using the existing sidebar, focus, border, surface, and text tokens.

- [x] **Step 8: Verify Phase 1**

```bash
npx vitest run src/lib/nav.test.ts src/lib/commands.test.ts src/components/Shell.test.tsx
npm run build
npm run lint:styles
```

Expected: all targeted tests pass; typecheck/build and style lint exit 0.

- [x] **Step 9: Commit and push Phase 1**

```bash
git add src/lib/nav.ts src/lib/nav.test.ts src/lib/commands.ts src/lib/commands.test.ts src/components/Shell.tsx src/components/Shell.test.tsx src/components/overlay/CommandPalette.tsx src/styles/layout.css docs/superpowers/plans/2026-08-26-guided-experience.md
git commit -m "feat: simplify workspace navigation"
git push origin main
```

---

## Phase 2: Plain-language analysis setup and pure guided model

**Files:**

- Create: `src/lib/guided-experience.ts`
- Create: `src/lib/guided-experience.test.ts`
- Create: `src/components/AnalysisSetupForm.tsx`
- Create: `src/components/AnalysisSetupForm.test.tsx`
- Modify: `src/views/Dashboard.tsx`
- Modify: `src/styles/views.css`
- Modify: `src/styles/responsive.css`

**Interfaces:**

```ts
export interface AnalysisSetupDraft {
  name: string;
  vehicleType: string;
  description: string;
}

export interface AnalysisSetupExample extends AnalysisSetupDraft {
  id: "connected-passenger-vehicle" | "central-gateway-ecu" | "ev-charging-station";
  label: string;
}

export type GuidedStageId = "boundary" | "assets" | "harm" | "attack" | "treatment";
export type GuidedStageStatus = "complete" | "current" | "upcoming";

export interface GuidedStage {
  id: GuidedStageId;
  question: string;
  professionalTerm: string;
  readinessIds: readonly ReadinessStep["id"][];
  progress: number;
  complete: boolean;
  status: GuidedStageStatus;
  detail: string;
}

export interface GuidedJourney {
  stages: readonly GuidedStage[];
  activeStage: GuidedStage;
  reviewReady: boolean;
}

export function buildGuidedJourney(readiness: ProjectReadiness): GuidedJourney;
```

`AnalysisSetupForm` is controlled: it receives `draft`, `selectedExampleId`, `onDraftChange`, `onSelectExample`, and `onSubmit`. Dashboard remains the only owner of modal visibility and the existing `app.createProject` call.

- [ ] **Step 1: Add failing pure-model tests**

Create `src/lib/guided-experience.test.ts` with literal readiness fixtures and assertions for:

- the three setup examples and their non-empty values;
- the exact five questions, professional terms, and readiness-id groupings;
- Attack progress equals the mean of Threats and Attack paths;
- the first incomplete guided stage is current, earlier stages are complete, and later stages are upcoming;
- when all seven readiness steps are complete, Treatment is the active displayed stage, `reviewReady` is true, and detail reads `Ready for review.`.

- [ ] **Step 2: Observe pure-model RED**

```bash
npx vitest run src/lib/guided-experience.test.ts
```

Expected failure: `guided-experience.ts` does not exist.

- [ ] **Step 3: Implement the pure model and examples**

Use one frozen stage-definition table. For each guided stage, select its existing readiness steps, compute arithmetic-mean progress, mark complete only when all mapped steps are complete, and use the first incomplete underlying detail. Do not calculate a second readiness score and do not import React or store code.

- [ ] **Step 4: Observe pure-model GREEN**

```bash
npx vitest run src/lib/guided-experience.test.ts src/lib/engine.test.ts
```

Expected: the new projection tests and unchanged readiness-engine tests pass.

- [ ] **Step 5: Add failing controlled-form tests**

Create `src/components/AnalysisSetupForm.test.tsx` using `renderToStaticMarkup`. Assert all approved questions, helpers, and placeholders; three native example buttons; exactly one example with `aria-pressed="true"`; and the disabled primary button for a blank first answer. Call the exported pure draft-update helper used by the form to prove editing clears the selected example without changing unrelated fields.

- [ ] **Step 6: Observe form RED**

```bash
npx vitest run src/components/AnalysisSetupForm.test.tsx
```

Expected failure: the component and helper do not exist.

- [ ] **Step 7: Implement and integrate the controlled setup form**

1. Render the approved example buttons and question-based fields in `AnalysisSetupForm`.
2. Give example choices `aria-pressed`; direct selection replaces all three draft values.
3. Preserve Enter-to-submit from the first field when the name is non-empty.
4. Refactor Dashboard's three draft state values into one `AnalysisSetupDraft` plus `selectedExampleId`.
5. Keep `app.createProject({ name, vehicleType, description })` unchanged.
6. On failure, keep the modal and draft intact. On success, clear both draft and selection, close the modal, and keep existing navigation/toast behavior with plain-language copy.
7. Change the modal title to `Start an analysis` and the footer action to `Create and define boundary`.

Add example-grid and field-flow styles to `views.css`; add only breakpoint rules to `responsive.css`.

- [ ] **Step 8: Verify Phase 2**

```bash
npx vitest run src/lib/guided-experience.test.ts src/components/AnalysisSetupForm.test.tsx src/lib/engine.test.ts
npm run build
npm run lint:styles
```

Expected: targeted tests, build, and style lint pass.

- [ ] **Step 9: Commit and push Phase 2**

```bash
git add src/lib/guided-experience.ts src/lib/guided-experience.test.ts src/components/AnalysisSetupForm.tsx src/components/AnalysisSetupForm.test.tsx src/views/Dashboard.tsx src/styles/views.css src/styles/responsive.css
git commit -m "feat: guide analysis setup with plain language"
git push origin main
```

---

## Phase 3: First-run checklist and readiness-backed stage banner

**Files:**

- Create: `src/components/builder/GuidedJourney.tsx`
- Create: `src/components/builder/GuidedJourney.test.tsx`
- Modify: `src/views/TARAView.test.tsx`
- Modify: `src/lib/guided-experience.ts`
- Modify: `src/lib/guided-experience.test.ts`
- Modify: `src/views/TARAView.tsx`
- Modify: `src/styles/views.css`
- Modify: `src/styles/responsive.css`

**Interfaces:**

```ts
export interface BoundaryExample {
  id: "whole-vehicle" | "gateway-or-ecu" | "connected-service";
  label: string;
  name: string;
  description: string;
}

export const BOUNDARY_EXAMPLES: readonly BoundaryExample[];

export function FirstRunChecklist(props: {
  selectedExampleId: BoundaryExample["id"] | null;
  onDefineBoundary: () => void;
  onSelectExample: (example: BoundaryExample) => void;
  onBrowseExamples: () => void;
}): React.ReactElement;

export function GuidedStageBanner(props: {
  journey: GuidedJourney;
}): React.ReactElement;
```

- [ ] **Step 1: Add failing journey render tests**

Create `src/components/builder/GuidedJourney.test.tsx` and assert:

- checklist question order is Boundary, Assets, Harm;
- first checklist row has `aria-current="step"` and the later two visibly say `Next`;
- only `Define system boundary` uses the primary button class;
- `Browse examples` is secondary;
- Whole vehicle, Gateway or ECU, and Connected service render as native buttons with pressed state;
- banner renders `Step 2 of 5`, all five stage labels and textual statuses, the active question, professional term, detail, and exactly one `aria-current="step"`.

- [ ] **Step 2: Observe journey RED**

```bash
npx vitest run src/components/builder/GuidedJourney.test.tsx
```

Expected failure: `GuidedJourney.tsx` and boundary examples do not exist.

- [ ] **Step 3: Implement presentational journey components**

Keep both components context-free and mutation-free. Reuse existing Button, Card/Pill conventions, icons, and state tokens. Upcoming steps are visible non-interactive previews. The stage list may scroll at compact widths, while the active question and detail remain outside that scroll container.

- [ ] **Step 4: Observe component GREEN**

```bash
npx vitest run src/components/builder/GuidedJourney.test.tsx src/lib/guided-experience.test.ts
```

- [ ] **Step 5: Add failing real-render TARA integration tests**

Extend the existing `src/views/TARAView.test.tsx` mock harness so its hoisted holder owns both `pending` and `project`, and the real `TARAView` receives `holder.project` through `useApp`. Preserve the current selection-wiring tests against the existing non-empty fixture. Add a zero-item fixture and assert its server-rendered markup:

- contains the real checklist heading, three questions, and `Define system boundary`;
- contains `No system boundaries yet.` in the left tree;
- contains no `analysis-pulse-card` and no generic `empty-state` center card;
- contains no guided stage banner before a boundary exists.

Render the existing non-empty fixture and assert the opposite branch:

- contains `analysis-pulse-card` and the guided stage banner;
- contains the unchanged ItemEditor or AssetEditor output selected by the real view state;
- does not contain the zero-item checklist heading.

These tests exercise the real TARAView render branches. Keep the file's existing narrow raw-source test only for the event-handler wire that static rendering genuinely cannot invoke; do not add source-text assertions for the new journey.

- [ ] **Step 6: Observe integration RED**

```bash
npx vitest run src/views/TARAView.test.tsx
```

Expected failures: zero-item rendering still uses the generic EmptyState and non-empty rendering has no stage banner.

- [ ] **Step 7: Integrate the journey into TARAView**

1. Derive `journey` from the existing memoized readiness using `buildGuidedJourney`.
2. Render `FirstRunChecklist` whenever `project.items.length === 0`.
3. Hide the analysis pulse only in that zero-item state and change the left empty copy to `No system boundaries yet.`.
4. Change the tree action from Item to Boundary.
5. Let a boundary example prefill `itemName` and `itemDesc`, set pressed state, and open the existing modal without saving.
6. Use `Define system boundary` / `Save boundary` for the zero-item modal and `Add boundary` for later boundaries; use the approved question labels and helper.
7. Keep `newItem`, `app.mutateProject`, selection reset, and safe toast path intact.
8. For non-empty analyses, render `GuidedStageBanner` above the unchanged ItemEditor or AssetEditor.

Add checklist and banner styles to `views.css`, with narrow-layout stacking/overflow only in `responsive.css`.

- [ ] **Step 8: Verify Phase 3**

```bash
npx vitest run src/lib/guided-experience.test.ts src/components/builder/GuidedJourney.test.tsx src/views/TARAView.test.tsx src/lib/engine.test.ts
npm run build
npm run lint:styles
```

Expected: model, render, wiring, build, and style checks pass.

- [ ] **Step 9: Commit and push Phase 3**

```bash
git add src/lib/guided-experience.ts src/lib/guided-experience.test.ts src/components/builder/GuidedJourney.tsx src/components/builder/GuidedJourney.test.tsx src/views/TARAView.tsx src/views/TARAView.test.tsx src/styles/views.css src/styles/responsive.css
git commit -m "feat: add guided first-run analysis journey"
git push origin main
```

---

## Phase 4: Full verification, visual comparison, and polish

**Files:**

- Modify only if verification finds a defect: files from Phases 1–3 and their focused tests
- Modify: `design-qa.md`
- Modify: this plan to mark completed checkboxes and record final commands

- [ ] **Step 1: Run the complete automated gate**

```bash
npm run test:run
npm run build
npm run lint:styles
git diff --check
```

Expected: every command exits 0 with no new warnings.

- [ ] **Step 2: Run the local app in the approved in-app browser**

Use the project's existing dev command and a free fixed port. Verify at desktop (1440×900) and compact width (390×844):

- fresh sidebar: Home, Analysis, Guidance, Reports, collapsed Advanced, Settings;
- Advanced expand/collapse, persistence after reload, forced visibility on an active Advanced view, and compact-mode expansion;
- project-required disabled states with no open project;
- setup modal labels, editable example selection, Enter submit, disabled blank submit, failure preservation, and success flow;
- zero-item checklist, one primary action, example prefill, Browse examples, and hidden pulse;
- first saved boundary, visible stage banner, current-stage semantics, and unchanged editors;
- Tab/Shift+Tab, ArrowUp/ArrowDown, Enter/Space, visible focus, clipping, zoom, and console errors.

- [ ] **Step 3: Perform blocking design QA**

Capture the implementation at the same state and viewport as the relevant 2026-08-26 audit/Figma evidence. Compare the reference and implementation together. Update `design-qa.md` with P0–P3 findings and `final result: passed` only after all P0/P1/P2 findings are fixed and recaptured. Keep remaining P3 notes explicit.

If a defect requires code changes, first add or strengthen the smallest focused test that would have caught it, observe RED, apply the fix, observe GREEN, and rerun the full gate.

- [ ] **Step 4: Review the final diff and scope**

```bash
git status --short --branch
git diff --stat origin/main...HEAD
git diff --check
rg -n "T[B]D|T[O]DO|F[I]XME|decide later|to be determined" docs/superpowers/plans/2026-08-26-guided-experience.md design-qa.md
```

Expected: only guided-experience implementation, tests, styles, plan tracking, and QA evidence are part of the phase; audit artifacts remain untracked.

- [ ] **Step 5: Commit and push verification evidence or polish**

```bash
git add design-qa.md docs/superpowers/plans/2026-08-26-guided-experience.md
git add src/lib/nav.ts src/lib/nav.test.ts src/lib/guided-experience.ts src/lib/guided-experience.test.ts src/components/Shell.tsx src/components/Shell.test.tsx src/components/AnalysisSetupForm.tsx src/components/AnalysisSetupForm.test.tsx src/components/builder/GuidedJourney.tsx src/components/builder/GuidedJourney.test.tsx src/views/Dashboard.tsx src/views/TARAView.tsx src/views/TARAView.test.tsx src/styles/layout.css src/styles/views.css src/styles/responsive.css
git commit -m "test: verify guided experience"
git push origin main
```

Before committing, omit unchanged paths from the staged set. Never stage `artifacts/usability-audit-2026-08-26/`.

- [ ] **Step 6: Confirm remote completion**

```bash
git status --short --branch
git log --oneline --decorate -5
git ls-remote --heads origin main
```

Expected: local `main` matches `origin/main`; the last four implementation commits are visible; the only remaining workspace entry is the user's untracked audit evidence.
