# Guided Experience Design

**Date:** 2026-08-26

**Status:** Approved in conversation

## Purpose

Make oxTARA approachable to a first-time automotive security practitioner without removing the professional workspaces, terminology, or workflows that experienced users rely on.

The change addresses three findings from the 2026-08-26 combined UX and accessibility audit:

1. Too many specialist destinations compete in the default navigation.
2. Analysis setup assumes TARA vocabulary before explaining the task.
3. The first-run workspace provides an empty canvas and duplicated progress instead of one clear next action.

## Product Principles

- Use plain-language questions to lead the journey and keep the professional term visible as secondary context.
- Reveal specialist workspaces progressively, without deleting or restricting them.
- Give each first-run state one primary action.
- Derive guidance from the existing project and readiness data. Do not add a second progress model.
- Preserve expert shortcuts, command-palette access, alerts, scoring, storage formats, and editors.
- Communicate state through text and semantics, not color alone.

## Scope

This design changes:

- sidebar information architecture and labels;
- new-analysis setup copy and optional examples;
- the zero-item TARA workspace;
- guided stage context above the existing TARA editors;
- tests and styles required by those surfaces.

This design does not change:

- the `Project` persistence schema;
- readiness scoring or ISO/SAE 21434 analysis logic;
- expert workspace routes or keyboard shortcuts;
- the command palette's ability to reach every workspace;
- Item, Asset, Damage, Threat, Attack Path, or Treatment domain models;
- the underlying ItemEditor or AssetEditor workflows beyond a contextual stage banner;
- authentication, sync, deployment, or AI provider behavior.

## 1. Progressive Navigation

### 1.1 Navigation groups

`NavDescriptor` gains a required `group` field with the literal values `"primary"`, `"advanced"`, or `"utility"`. `NAV` remains the complete, ordered registry used by the sidebar and command system.

The visible sidebar mapping is:

| Group | View | Sidebar label | Existing professional title |
|---|---|---|---|
| Primary | `dashboard` | Home | Command center |
| Primary | `tara` | Analysis | TARA workspace |
| Primary | `library` | Guidance | Threat intelligence library |
| Primary | `reports` | Reports | Evidence & reports |
| Advanced | `architecture` | Architecture | Architecture & data flows |
| Advanced | `safety` | Functional safety | Functional safety & HARA |
| Advanced | `assurance` | Assurance case | Cybersecurity assurance case |
| Advanced | `governance` | Governance | Enterprise governance |
| Advanced | `continuousAssurance` | Product assurance | Continuous product assurance |
| Utility | `settings` | Settings | Workspace settings |

Topbar and error-boundary titles keep the existing professional titles. The command palette continues to expose all ten destinations from the complete `NAV` registry. Navigation shortcuts keep their current view targets and project-required checks.

### 1.2 Advanced disclosure

- Expanded sidebars render Primary destinations first, an **Advanced** disclosure, then Settings as a utility destination.
- Advanced is collapsed for a user with no stored preference.
- The disclosure state is stored under `oxtara.advanced-nav-expanded` in `localStorage`.
- If storage is unavailable, disclosure still works in memory and defaults to collapsed on the next session.
- An active Advanced destination forces the group visible even when the stored preference is collapsed. This prevents the current page from disappearing from navigation.
- The Advanced control is a button with `aria-expanded` and `aria-controls`.
- Advanced destinations remain inside the same `aria-label="Workspace navigation"` navigation landmark and retain roving-tabindex behavior.
- When the entire sidebar is compact, the Advanced control remains available as an icon button. Activating it expands the sidebar and opens Advanced so the destinations have readable labels.
- Existing destination alerts, disabled project-required states, `aria-current`, titles, and keyboard behavior remain intact.

### 1.3 Navigation invariants

- `NAV` and `VIEWS` continue to cover each other one-to-one.
- Every descriptor has a non-empty sidebar label and one valid group.
- Every view remains reachable from the command palette.
- A project-required destination remains disabled in the sidebar and rejected by shortcuts when no project is open.
- Compact navigation never leaves an unlabeled interactive control.

## 2. Plain-Language Analysis Setup

### 2.1 Interaction model

Setup remains a single modal. A multi-step wizard is intentionally avoided because the three answers already map to one existing `createProject` call and experienced users benefit from seeing the whole scope at once.

The modal title becomes **Start an analysis**. Its fields are:

1. **What are you assessing?**
   - Helper: `Give this analysis a short, recognisable name.`
   - Placeholder: `Central gateway TARA`
   - Persists to `Project.name`.
2. **Who uses it and where does it operate?**
   - Helper: `Describe the vehicle, platform, service, or operating environment.`
   - Placeholder: `Connected passenger vehicle used by fleet operators`
   - Persists to `Project.vehicleType`.
3. **What connects to it or sits outside its boundary?**
   - Helper: `Note important interfaces, external services, users, and operating context.`
   - Placeholder: `Telematics cloud, diagnostic tools, mobile app, CAN and Ethernet networks`
   - Persists to `Project.description`.

The primary action becomes **Create and define boundary**. It remains disabled until the first answer is non-empty. Enter in the first field retains the existing submit behavior when valid.

### 2.2 Optional examples

Three example buttons appear before the fields:

- Connected passenger vehicle
- Central gateway ECU
- EV charging station

Selecting an example populates all three draft values with editable example copy. It does not create or mutate a project. Users may edit, replace, or clear every populated value before submission.

Example buttons are real buttons with visible selected state and an accessible pressed state. Selecting a different example replaces the current draft only after direct activation; typing never auto-selects or rewrites an example.

### 2.3 Persistence and errors

Submission continues through the existing `app.createProject` path. A failed create keeps the modal open and preserves all draft values. A successful create clears the drafts, closes the modal, and uses the existing success toast/navigation behavior with updated plain-language copy.

No saved-project migration is required.

## 3. Guided First-Run Workspace

### 3.1 Single source of progression

Guidance is derived from `projectReadiness(project, method).steps`. A new pure guided-experience module groups the existing readiness steps into five user-facing stages:

| Guided stage | Question | Professional term | Existing readiness steps |
|---|---|---|---|
| Boundary | What are you assessing? | System boundary | `scope` |
| Assets | What needs protection? | Assets | `assets` |
| Harm | What harm could occur? | Damage scenarios | `damage` |
| Attack | How could it happen? | Threats and attack paths | `threats`, `paths` |
| Treatment | What will you do about it? | Risk treatment | `treatment`, `treatmentDecision` |

A guided stage is complete only when all mapped readiness steps are complete. Its progress is the arithmetic mean of the mapped readiness-step progress values. The active stage is the first incomplete stage; when every stage is complete, Treatment remains the displayed stage and the state reads **Ready for review**.

This grouping affects presentation only. Existing readiness details, score, next action, and treatment counts remain unchanged.

### 3.2 Zero-item workspace

When `project.items.length === 0`, the center workspace renders a dedicated first-run checklist instead of the generic EmptyState.

The checklist shows the first three fundamentals:

1. **What are you assessing?** — System boundary
2. **What needs protection?** — Assets
3. **What harm could occur?** — Damage scenarios

The first step is current and exposes the only primary action: **Define system boundary**. **Browse examples** remains a secondary action that opens Guidance. Later steps are visible previews with explicit `Next` state; they are not interactive and do not lock expert navigation.

The left item tree remains present for orientation but its empty message becomes `No system boundaries yet.` The separate analysis-pulse card is hidden while there are zero items, removing duplicated and spatially distant progress guidance.

### 3.3 Define-boundary modal

The existing Add Item modal is reworded for the zero-item journey:

- Title: **Define system boundary**
- First field: **What vehicle, platform, or component are you assessing?**
- First-field helper: `This becomes the first item in the professional analysis model.`
- Description field: **What does it do, and what is inside this boundary?**
- Primary action: **Save boundary**

When items already exist, the tree action remains compact but uses **Boundary** rather than **Item**. The modal uses the same question-based labels and **Add boundary** as its primary action.

The first-run checklist offers three boundary examples that prefill the modal without saving:

- Whole vehicle
- Gateway or ECU
- Connected service

### 3.4 Stage banner after first boundary

Once an item exists, the generic center editors continue to render unchanged. A compact guided stage banner appears above them and contains:

- the active user question as the heading;
- the professional term as secondary text;
- `Step N of 5`;
- complete/current/upcoming states for all five stages;
- the existing readiness detail for the first incomplete underlying step.

The banner is contextual guidance, not a new navigation control. It does not change the selected item or asset and it does not prevent experienced users from editing later-stage information.

The current stage uses `aria-current="step"`. Completed, current, and upcoming state is available in visible text or accessible text, not color alone.

## 4. Component and Module Boundaries

### `src/lib/nav.ts`

- Owns the full navigation registry and group metadata.
- Exposes stable group filtering without importing React.
- Remains the command palette's source of destination ids and labels.

### `src/components/Shell.tsx`

- Owns sidebar collapse and Advanced disclosure state because compact-sidebar behavior coordinates both.
- Persists the disclosure preference defensively.
- Passes grouped descriptors and disclosure controls to `SidebarNav`.
- Keeps alert computation, project availability, shortcuts, and topbar behavior unchanged.

### `src/lib/guided-experience.ts`

- Owns setup examples and their three field values.
- Defines guided stage metadata and the pure readiness-to-guided-stage projection.
- Contains no React, storage, or project mutation.

### `src/components/AnalysisSetupForm.tsx`

- Renders the three question-based fields and example choices from controlled props.
- Does not create projects itself.
- Lets Dashboard own modal state and submission through the existing app context.

### `src/components/builder/GuidedJourney.tsx`

- Renders `FirstRunChecklist` and `GuidedStageBanner` from plain props.
- Does not read app context or mutate projects.
- Exposes callbacks for define-boundary and browse-guidance actions.

### `src/views/Dashboard.tsx`

- Owns new-analysis draft state and submission.
- Applies a selected setup example to the controlled draft.
- Preserves drafts on create failure and clears them on success.

### `src/views/TARAView.tsx`

- Chooses between FirstRunChecklist and the existing editors.
- Derives guided stages from the existing readiness object.
- Owns boundary modal state and existing item creation mutation.
- Hides the analysis pulse only for the zero-item state.

## 5. Accessibility Requirements

- Advanced uses a native button with `aria-expanded` and `aria-controls`.
- The active destination continues to use `aria-current="page"`.
- The active guided stage uses `aria-current="step"`.
- Example choices use native buttons and `aria-pressed` when selected.
- Question text remains connected to form controls through the existing Field component.
- Disabled and upcoming states have text equivalents; color is supplementary.
- All icon-only compact controls have accessible labels and titles.
- Roving tabindex skips disabled destinations and includes visible Advanced destinations in DOM order.
- Revealing or hiding Advanced does not move focus unexpectedly.
- Activating Advanced from compact mode leaves focus on the now-expanded disclosure control.
- The first-run checklist contains one primary-styled action; secondary actions remain visually subordinate.
- The implementation does not claim WCAG conformance without browser, keyboard, contrast, zoom, and assistive-technology verification.

## 6. Responsive and Visual Behavior

- Expanded desktop navigation shows four Primary destinations, the Advanced disclosure, and Settings without exposing Advanced children initially.
- Compact navigation shows Primary icons, an Advanced icon control, and Settings. It does not show unlabeled nested destination icons.
- The first-run checklist fits the TARA center column at desktop widths and stacks vertically at compact widths.
- The stage banner may horizontally scroll its stage list at narrow widths, but its active question and next-action detail must remain visible without horizontal scrolling.
- Existing tokens, type scale, buttons, cards, pills, focus rings, radii, and spacing conventions are reused.
- No new image, illustration, or icon asset is required.

## 7. Test Strategy

Development follows red-green-refactor. Each behavior receives a failing test before production code.

### Unit tests

- `nav.test.ts` verifies group assignments, one-to-one view coverage, and the exact Primary/Advanced/Utility order.
- `guided-experience.test.ts` verifies setup examples, stage grouping, combined progress, active-stage selection, and all-complete review state.
- Existing engine tests continue to prove readiness scoring is unchanged.

### Render and wiring tests

- `Shell.test.tsx` verifies the accessible Advanced disclosure, collapsed default, forced visibility for an active Advanced view, compact-mode labels, project-required disabling, and preserved alert/current-page semantics.
- `AnalysisSetupForm.test.tsx` verifies question labels, helper text, examples, pressed state, and controlled callbacks.
- `GuidedJourney.test.tsx` verifies checklist order, one primary action, `aria-current="step"`, visible status text, and stage-banner copy.
- `TARAView.test.tsx` verifies the zero-item view uses the checklist, hides the pulse, and keeps existing selection/editor wiring intact.
- Dashboard wiring receives a focused source or extracted-handler test only where the repository's Node test environment cannot drive the modal interaction directly.

### Full verification gate

- `npm run test:run`
- `npm run build`
- `npm run lint:styles`
- Browser verification at desktop and compact widths for layout, clipping, disclosure behavior, focus, keyboard operation, and state announcements.
- Compare the implemented Command center, setup modal, and empty workspace against the 2026-08-26 audit evidence and confirm each targeted finding is materially addressed.

## 8. Acceptance Criteria

1. A first-time user sees Home, Analysis, Guidance, Reports, Advanced, and Settings rather than ten peer destinations.
2. Every existing workspace remains reachable and retains its professional topbar title.
3. Advanced is collapsed by default, persists its preference, and opens automatically for an active Advanced destination.
4. Analysis setup asks the three approved plain-language questions and supports editable examples without changing the project schema.
5. A zero-item analysis presents one central checklist with one primary action and no separate analysis-pulse card.
6. The first boundary flow uses question-based copy and the existing safe mutation path.
7. A five-stage banner guides non-empty analyses using the existing readiness source of truth.
8. Guidance never blocks expert work or changes readiness scoring.
9. Keyboard, focus, visible-state, and accessible-name behavior remains functional across expanded and compact navigation.
10. Unit, render, build, style, and browser verification gates pass without new warnings.
