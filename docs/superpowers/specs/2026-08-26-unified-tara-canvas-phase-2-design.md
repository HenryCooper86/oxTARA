# Unified TARA Canvas Phase 2 — Power Editing Design

**Date:** 2026-08-26  
**Status:** Approved in conversation; awaiting written-spec review  
**Parent specification:** `docs/superpowers/specs/2026-08-26-unified-tara-canvas-design.md`  
**Visual target:** `docs/superpowers/specs/assets/2026-08-26-tara-canvas-analyst-command-deck.png`

## 1. Purpose

Phase 2 turns the Phase 1 System canvas from a capable architecture editor into a safe, high-throughput single-analyst desktop workspace. It adds one typed command path for direct manipulation, dependency-aware removal, clipboard operations, visual groups, position locks, context actions, search and jump, a minimap, named saved views, and keyboard parity.

The design preserves the analyst's freedom to work while making consequential edits explicit. ISO/SAE 21434 completeness guidance remains advisory. Phase 2 does not introduce approval gates or block ordinary modeling.

## 2. Delivery Structure

Phase 2 is delivered through two independently verified, committed, and pushed checkpoints, followed by one final Phase 2 acceptance.

### Phase 2A — Command safety and power editing

- typed System-canvas command infrastructure;
- direct add, connect, edit, move, resize, and remove;
- dependency impact previews;
- context actions;
- copy, paste, and duplicate;
- visual grouping and collapse;
- position locks;
- complete keyboard alternatives for editing operations.

### Phase 2B — Navigation and presentation power

- System-only search and jump;
- separate canvas navigation history;
- minimap navigation;
- named saved views;
- presentation-only saved-view persistence;
- complete keyboard alternatives for navigation operations.

Phase 2B starts only after Phase 2A passes its complete gate and is pushed. Phase 2 closes only after the two checkpoints pass together in the final integrated state.

## 3. Scope Boundaries

### In scope

- architecture elements, data flows, and trust-boundary regions projected in the System lens;
- existing System geometry, overlays, validation messages, inspector, Add rail, selection, bulk arrangement, undo/redo, focus mode, and project autosave;
- cross-domain dependency discovery for removal impact reporting;
- additive project state for layout, groups, locks, and saved views;
- interfaces intentionally shaped for the four Phase 3 TARA lenses.

### Out of scope

- editable Assets & Harm, Threats, Attack Paths, or Risk Treatment lenses;
- Phase 3 structured attack steps, treatment controls, completeness validation families, and stale-calculation handling;
- Phase 4 baseline comparison and baseline diff rendering;
- Phase 5 import mapping, canvas-aware export, progressive large-model rendering, and assurance-scale performance fixtures;
- multi-user collaboration, authorization, record checkout, and remote synchronization;
- arbitrary cross-project domain import through paste.

System search indexes all System-domain records in the current project, including records temporarily hidden by a layer or collapsed group. It does not index records from the other four TARA lenses in Phase 2. Removal impact analysis may inspect all TARA records because deletion safety cannot be limited to what the active lens renders.

## 4. Chosen Architecture

Phase 2 uses a typed, pure command core with thin canvas adapters. It does not extend the current route-local mutation handlers as the long-term editing model, and it does not extract a premature generic all-lens rendering framework.

The main responsibilities are:

1. **Projection** resolves canonical project records into System canvas objects.
2. **Interaction adapters** convert pointer, menu, inspector, and keyboard intent into typed commands.
3. **Command preparation** resolves references, validates compatibility and locks, normalizes inputs, and calculates dependency impact.
4. **Command execution** re-prepares against the latest project and applies exactly one atomic project mutation.
5. **Store/history** records one explicit analytical undo label and schedules the existing durable save.
6. **Reprojection** rebuilds the canvas and sanitizes selection after a successful commit.

`ArchitectureCanvas` remains the proven System rendering and geometry engine. `Architecture.tsx` coordinates view state and dispatch but no longer implements separate nested project mutations for System canvas operations.

Existing architecture-threat generation and insertion remain outside the canvas command union in Phase 2. They continue to use their established analytical workflow until the relevant TARA lenses are introduced.

## 5. Command Contracts

### 5.1 Command families

The typed System command union covers:

- add, edit, move, duplicate, and remove architecture elements;
- add, edit, duplicate, and remove data flows;
- add, rename, move, resize, and remove trust-boundary regions;
- move, align, distribute, and arrange selections;
- group, ungroup, rename, collapse, and expand visual groups;
- lock and unlock positions;
- copy and paste normalized System subgraphs.

Every command carries a stable command kind, the target object references, the minimum required input, and the intended post-command selection. Components do not receive a project mutation callback.

### 5.2 Preparation outcomes

Command preparation returns exactly one of three outcomes:

- **ready** — valid and safe to execute without another decision;
- **confirmation required** — valid, but the impact preview must be accepted first;
- **rejected** — invalid, stale, incompatible, protected, or blocked by position locks, with an actionable reason.

A prepared outcome includes a normalized command, a deterministic history label, affected object references, warnings, and the intended next selection. It never mutates the project.

Confirmation is not an authorization token. When the analyst accepts a preview, execution prepares the command again against the latest project. If dependencies or references changed while the dialog was open, the updated preview replaces the stale one instead of applying stale assumptions.

### 5.3 Atomic execution

One command execution calls the existing analytical mutation choke point once. Bulk move, layout, group, duplicate, and removal commands therefore create one undo step each. No command may partially succeed.

After execution, the UI uses the command result to select newly created objects or retain the closest valid selection. A rejected or failed command preserves the project, current selection, multi-selection, clipboard, and viewport.

### 5.4 Compatibility rules

- Data-flow endpoints must resolve to compatible architecture elements and satisfy the existing flow-editor invariants.
- Starting a connection highlights compatible targets and disables incompatible targets with a reason.
- Trust-boundary regions are containment geometry, not data-flow endpoints.
- Mixed selections expose an operation only when it is valid for every selected object.
- Commands that would move or change group membership for a locked object are rejected before mutation.
- Existing legacy projects without Phase 2 workspace state remain editable without an eager migration.

## 6. Additive Workspace Data

`Project.canvasWorkspace` becomes an optional, schema-versioned record. Its Phase 2 shape contains:

- per-lens layout entries keyed by stable canvas object reference;
- analyst-defined visual groups with stable id, lens, name, and member references;
- collapsed group ids;
- locked object references;
- named saved views.

It never duplicates domain names, descriptions, ratings, relationships, evidence, or calculated risk values.

### 6.1 System geometry compatibility

When no System workspace layout exists, projection uses the current `ArchElement.position` and trust-boundary geometry exactly as Phase 1 does. The first Phase 2 spatial mutation lazily seeds the System workspace layout from the rendered geometry.

The workspace layout is the preferred canvas source after it exists. During Phase 2, System spatial commands also keep the legacy element positions and boundary geometry synchronized so existing reports, exports, and non-canvas consumers remain compatible. Domain relationships remain canonical only in the architecture model.

### 6.2 Analytical versus presentation state

Layout changes, groups, collapsed state, and position locks are ordinary reversible project mutations. They enter analytical undo history with explicit labels because they affect the analyst's working model.

The stored collapsed-group ids are the project's default canvas state. Applying a saved view or following a search result may use a transient collapsed-group override for navigation; that override does not rewrite the stored default or create analytical history. An explicit collapse or expand action outside saved-view navigation updates the stored default through an ordinary reversible command.

Saved views are presentation-only. A narrow saved-view store method accepts only the saved-view slice, merges it into the latest project, schedules the existing durable save, and deliberately skips:

- analytical undo/redo history;
- governance audit events;
- calculated-state invalidation;
- risk recalculation;
- modification of the project's analytical `updatedAt` value.

The narrow method cannot modify domain records, layouts, groups, the project's default collapsed-group ids, locks, or analyst notes.

## 7. Phase 2A Interaction Design

### 7.1 Add

The analyst can add a compatible System object by:

- dragging a stencil from the Add rail;
- activating a stencil from the Add rail and placing it;
- double-clicking empty canvas and choosing a type;
- pressing `A` while canvas focus is not inside an editor;
- using the empty-canvas context menu;
- pasting or duplicating.

Creation opens the existing compact editor when required fields need confirmation. Cancelling an incomplete creation removes the transient draft and creates no history entry.

### 7.2 Connect

Connection handles appear on hover, keyboard focus, or selection. Starting a connection highlights compatible targets. Dropping on an incompatible target leaves the source unchanged and explains the incompatibility.

Keyboard and menu users invoke **Connect to…**, search compatible targets, choose one, and complete the existing data-flow fields. Escape cancels a connection draft without history.

### 7.3 Remove and impact preview

`Delete`, context-menu removal, and inspector removal dispatch the same command.

- A leaf object with no downstream references removes immediately and remains undoable.
- A referenced object or multi-selection opens one impact preview before mutation.
- Removing an architecture element also removes incident data flows as compatible dependent architecture drafts.
- Removing a trust-boundary region clears its containment membership from affected architecture elements.
- Group membership, collapsed-group state, locks, and saved-view selections referencing removed objects are pruned safely.
- Authored assets, threats, attack paths, treatments, evidence, governance records, baselines, and continuous-assurance records are never cascade deleted.
- Cross-domain source references that become unresolved are retained and listed explicitly as consequences. Phase 3 validation will surface them as persistent completeness findings.

The preview groups consequences by architecture, assets, threats, attack paths, treatment, evidence, and saved views. It offers cancel, relationship-only removal when the selected target is a relationship, or confirmed object removal with the listed compatible dependents.

### 7.4 Copy, paste, and duplicate

The clipboard adapter serializes a versioned System-canvas payload independently of the command core. The command core receives already parsed, normalized data.

- Copying nodes preserves flows only when both endpoints are copied.
- References to objects outside the copied set remain references only when those objects resolve in the destination project.
- Duplicate and paste generate new ids for every authored object and remap internal relationships.
- A copied flow may retain its existing endpoints when both still resolve.
- New geometry is offset predictably and clamped to the 12,000-unit world.
- Malformed or unsupported payloads cannot mutate the project.
- External text or JSON opens a non-mutating preview explaining what was detected. Phase 2 does not convert it into domain records; full mapping belongs to Phase 5.

Copy does not create history. One paste or duplicate operation creates one history entry.

### 7.5 Visual groups

Analyst groups are presentation structures, not semantic trust boundaries. They do not alter containment, generated threats, security claims, or reports.

Phase 2 visual groups accept architecture-element nodes only. Data flows remain relationships and trust-boundary regions remain semantic containment, so neither can become a visual-group member. Grouping requires at least two visible nodes in the System lens. A group renders as a labeled analyst boundary derived from its members. Moving a group moves all members in one command. If any member is position-locked, group movement is unavailable and explains why.

Collapsing replaces the members with a compact group proxy showing name, object count, and visible warning count. Internal flows hide; flows crossing the group boundary terminate visually at the proxy while retaining their canonical endpoints. Search or jump to a hidden member expands the group before framing it.

### 7.6 Position locks

The action is named **Lock position**, avoiding the implication of record immutability. It blocks geometry changes and group-membership changes. It does not block editing analytical properties, adding or editing relationships, running analysis, or viewing traceability.

Applying a lock to a visual group locks all members in one command. Unlocking a group unlocks those members in one command. Collapse and expand remain available while positions are locked.

### 7.7 Context actions and keyboard parity

The context menu is object-aware and uses the same availability rules as commands. It is available by right-click and `Shift+F10`.

- Empty canvas: add, paste, select all, fit model.
- Node: edit, connect, copy, duplicate, group, lock position, remove.
- Flow: edit, copy, duplicate, remove.
- Trust boundary: rename, lock position, remove.
- Multi-selection: only universally valid bulk actions.

Primary shortcuts are:

- `A` — add while the canvas owns focus;
- `Cmd/Ctrl+C`, `Cmd/Ctrl+V`, `Cmd/Ctrl+D` — copy, paste, duplicate;
- `Delete` or `Backspace` — prepare removal;
- `Cmd/Ctrl+G`, `Cmd/Ctrl+Shift+G` — group, ungroup;
- `L` — toggle position lock while the canvas owns focus;
- `Shift+F10` — open context actions;
- existing arrows and `Alt+Arrow` behavior — focus navigation and position nudging;
- `Escape` — cancel the active transient operation or close the top canvas surface.

Shortcuts never intercept text entry, form controls, or open dialogs. Every shortcut action is also reachable through a labeled control or menu.

## 8. Phase 2B Navigation and Presentation

### 8.1 System search and jump

`Cmd/Ctrl+F` opens canvas search. Phase 2 indexes every architecture element, data flow, and trust-boundary region in the project, whether currently visible or temporarily hidden, by:

- name and stable id;
- object kind;
- protocol;
- security-property text exposed by the System model;
- current architecture validation state.

Results are grouped by object kind and state the containing lens. Choosing a result reveals its layer, expands a collapsed containing group, selects it, frames it, and opens the inspector.

The search contract includes the lens in every result even though Phase 2 emits only `system`. Phase 3 can add other lens indexes without changing consumers.

### 8.2 Canvas navigation history

Search jumps, minimap jumps, fit commands, and saved-view application record a small local back/forward navigation stack. Entries contain only transient viewport, layer, group-expansion, and selection presentation state. They do not enter project history or analytical undo/redo.

Navigation entries are bounded and keyed by project. They clear when the project closes and sanitize references when the projection changes.

### 8.3 Minimap

The minimap renders simplified geometry from the current projection and a viewport rectangle. It does not duplicate the interactive canvas DOM.

The analyst can click a location, drag the viewport rectangle, or focus the minimap and use arrow keys to pan. Home fits the model. Minimap movement updates the main viewport through the same bounded viewport helpers used by the canvas.

Collapsed groups render as proxies. Hidden layers remain hidden. The minimap has a clear accessible name and concise instructions; equivalent search and fit controls remain available outside it.

### 8.4 Saved views

The Saved views rail supports create, apply, rename, update, duplicate, and remove. A Phase 2 view stores:

- stable id and analyst-defined name;
- System lens;
- viewport and zoom;
- layer and overlay visibility;
- collapsed visual-group ids;
- optional selected object reference.

The baseline-comparison slot defined by the parent specification remains absent until Phase 4. Applying a view does not change analytical data. Missing object or group references are ignored during application and removed from persisted view state on the next successful saved-view update.

Applying a view installs its layer, overlay, collapsed-group, viewport, and selection values as transient navigation state. It does not overwrite the project's default layer or collapsed-group state. **Update saved view** is the explicit action that captures the current transient presentation back into that named view through the presentation-only save path.

## 9. Failure Handling and Feedback

- Preparation errors are inline and actionable, not generic exceptions.
- Failed execution leaves project, selection, clipboard, viewport, and dialogs unchanged.
- A stale confirmation is replaced by a freshly calculated preview.
- Save failure uses the existing persistent save-state indicator and retry path; successful in-memory work remains available.
- Clipboard-read denial retains in-app copy data for the current session and explains that cross-application paste is unavailable.
- Unsupported external paste never creates a silent partial import.
- Search with no result preserves the current canvas state.
- Applying a damaged saved view falls back field by field to the current safe presentation state.

Successful commands announce the operation and result count. Rejections announce the reason. Destructive confirmations state the exact number and kinds of affected records.

## 10. Accessibility

- Impact and external-paste previews are accessible dialogs with named headings, focus trapping, explicit primary and cancel actions, and focus restoration.
- Context actions use menu semantics and roving keyboard focus.
- Search uses an accessible combobox/listbox pattern with grouped results and stable active-descendant behavior.
- The canvas live region announces commands, selection counts, hidden selected objects, navigation results, and rejected actions.
- Connection handles are keyboard focusable when their object is focused or selected.
- Group proxies, lock state, collapsed state, and warning counts are exposed in accessible names and descriptions.
- Minimap navigation has keyboard support, but no task depends exclusively on interpreting minimap geometry.
- Pointer targets, focus rings, color contrast, reduced motion, and high-zoom behavior continue to use the existing design system and responsive rules.

## 11. Testing Strategy

All behavioral implementation follows red-green-refactor.

### Pure unit tests

- command preparation outcomes and compatibility matrices;
- stale-reference rejection and confirmation re-preparation;
- dependency discovery and impact categorization;
- atomic add, connect, remove, duplicate, paste, group, lock, and bulk commands;
- id remapping and internal-flow preservation;
- layout seeding, dual-write compatibility, world clamping, and state sanitation;
- search indexing and deterministic ranking;
- saved-view parsing, sanitation, and application;
- bounded navigation history.

### Store/history tests

- one analytical command produces one history entry with the expected label;
- failed and cancelled commands produce no history entry;
- saved-view create, update, rename, duplicate, and remove schedule durable saves while bypassing analytical history, governance audit, calculated-state invalidation, risk recalculation, and analytical `updatedAt`;
- undo/redo restores layout, groups, locks, and canonical System records together.

### Component and interaction tests

- pointer, context-menu, inspector, and keyboard paths dispatch equivalent commands;
- compatible target highlighting and connection cancellation;
- impact-preview content, acceptance, stale refresh, cancellation, focus trap, and focus restoration;
- copy/paste/duplicate behavior and unsupported external paste preview;
- group movement, collapse proxies, crossing-flow presentation, and lock feedback;
- search grouping, jump reveal/select/frame/open behavior, and no-result stability;
- minimap click, drag, keyboard navigation, and simplified rendering;
- saved-view lifecycle and separate navigation history;
- shortcut suppression inside editable controls.

### Regression and integration tests

- Phase 1 viewport persistence, focus mode, grid behavior, selection, marquee, multi-move, alignment, distribution, boundary editing, auto-layout, inspector, overlays, generated-threat workflow, and undo/redo remain intact;
- old projects with no `canvasWorkspace` open unchanged;
- removing optional Phase 2 workspace fields leaves a valid legacy-compatible project;
- project save, reload, and native application restart restore the intended analytical and presentation state.

## 12. Verification and Checkpoint Policy

Phase 2A and Phase 2B each require:

1. targeted red-green tests for every behavioral slice;
2. the complete JavaScript test suite;
3. style lint;
4. the production frontend build;
5. Rust tests;
6. native Tauri packaging;
7. bundle/signature validation appropriate to the existing ad-hoc signing setup;
8. manual interaction and accessibility checks for the checkpoint scope;
9. visual QA against the selected Analyst Command Deck reference and the previous accepted checkpoint;
10. a clean commit and successful push to `origin/main`.

The implementation may use focused internal commits, but the pushed Phase 2A and Phase 2B checkpoint commits must each represent a complete, verified state. Phase 2 is not reported complete until the integrated 2A+2B state passes the same final gate.

## 13. Acceptance Criteria

1. All System canvas mutations in scope dispatch typed commands rather than directly mutating nested project records from React components.
2. Pointer, context-menu, inspector, and keyboard entry points produce equivalent command outcomes.
3. A consequential removal cannot execute before a current dependency preview is accepted.
4. Cross-domain authored TARA, evidence, governance, baseline, and continuous-assurance records are never cascade deleted from the canvas.
5. Copy, paste, and duplicate preserve valid internal relationships, generate collision-free ids, and commit atomically.
6. Visual groups and position locks organize the canvas without changing trust-boundary semantics or analytical properties.
7. System search can reveal, select, frame, and inspect every projected System object, including members of collapsed groups.
8. Minimap, fit, search, and saved-view navigation are keyboard accessible and use a history separate from analytical undo/redo.
9. Saved-view changes persist durably without analytical history, audit, recalculation, baseline mutation, or analytical timestamp changes.
10. Existing projects, System editing, threat generation, viewport persistence, focus mode, autosave, and undo/redo continue to work.
11. Phase 2A and Phase 2B are independently verified and pushed, and the final integrated Phase 2 gate passes.
