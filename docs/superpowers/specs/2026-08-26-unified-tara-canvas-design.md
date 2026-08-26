# Unified TARA Canvas Design

**Date:** 2026-08-26

**Status:** Approved direction; specification pending final review

**Primary user:** TARA / automotive cybersecurity analyst

## Decision Summary

Replace the architecture-only advanced workspace with **TARA Canvas**, a unified visual workbench that projects the existing oxTARA analysis into five task-focused lenses:

1. System
2. Assets & Harm
3. Threats
4. Attack Paths
5. Risk Treatment

The selected visual direction is **Analyst Command Deck**: a balanced desktop workspace with a compact application sidebar, a lens and command bar, a collapsible model-tool rail, a canvas-dominant center, and a contextual inspector. The full-screen behavior from the Immersive Focus Canvas direction and the baseline comparison behavior from the Traceability Workbench direction are supporting states of the same workspace.

The selected visual target is [2026-08-26-tara-canvas-analyst-command-deck.png](assets/2026-08-26-tara-canvas-analyst-command-deck.png).

## Purpose

Make the canvas the primary advanced analysis surface for creating, connecting, reviewing, and maintaining an ISO/SAE 21434 TARA. An analyst should be able to move from architecture to assets, harm, threats, attack paths, risk treatment, residual risk, and evidence without losing spatial context or navigating among disconnected editors.

The workspace remains local-first, supports expert keyboard operation, and uses advisory completeness validation rather than a rigid sequence.

## Product Principles

- One analytical model, multiple lenses. A lens changes emphasis and visibility; it does not create a second copy of the data.
- Canvas first. Persistent chrome must earn its space and every panel must be collapsible.
- Freeform with guardrails. Analysts may work in any order while ISO/SAE 21434 warnings expose missing or inconsistent traceability.
- Reversible by default. Add, edit, move, connect, group, import, and delete operations participate in undo/redo.
- Explain consequential changes before applying them. Dependency impact is visible for deletion, bulk edits, imports, and baseline restoration.
- Preserve expert velocity. Search, shortcuts, command palette actions, direct manipulation, and bulk operations are first-class.
- Keep analytical and governed history distinct. Ordinary modeling is reversible; sealed baselines and governance evidence remain immutable.
- Preserve existing projects. All schema additions are optional, additive, and upgraded at the storage boundary.

## Scope

This design changes:

- the Advanced navigation destination from **Architecture** to **TARA Canvas**;
- the architecture workspace shell and its canvas controls;
- the canvas view model so it can project architecture and TARA domain records together;
- direct creation, connection, removal, multi-selection, duplication, grouping, navigation, and focus-mode interactions;
- lens-specific inspectors, overlays, validation, and trace navigation;
- canvas layout persistence, saved views, local session history presentation, and baseline comparison;
- structured attack steps and treatment controls needed for advanced canvas editing;
- import preview and canvas-aware exports;
- tests, migrations, accessibility behavior, and performance safeguards required by the new workspace.

This design does not add:

- real-time multi-user collaboration or remote synchronization;
- a new cloud service, authentication system, or telemetry pipeline;
- an alternative risk engine or a second ISO/SAE 21434 scoring model;
- a separate freeform whiteboard unrelated to the TARA domain;
- silent AI-authored changes to the analytical model;
- deletion or rewriting of immutable governance baselines or audit records.

## 1. Information Architecture

### 1.1 Navigation

- The existing `architecture` view id remains stable for shortcuts, persisted navigation, and compatibility.
- Its sidebar label changes from **Architecture** to **TARA Canvas**.
- Its professional topbar title changes from **Architecture & data flows** to **TARA Canvas**.
- The command palette recognizes both `TARA Canvas` and the legacy `Architecture` term.
- Existing project-required navigation behavior remains unchanged.

### 1.2 Workspace regions

The desktop workspace uses five coordinated regions:

1. **Application sidebar** — existing oxTARA navigation, collapsible through the current shell control.
2. **Command bar** — project breadcrumb, lens switcher, search, undo/redo, validation, saved view, baseline, and focus controls.
3. **Workspace rail** — collapsible tabs for Add, Outline, Layers, and Saved views.
4. **Canvas** — the primary infinite work surface, minimap, zoom, fit, layout, selection, and direct-manipulation affordances.
5. **Inspector** — contextual properties, relationships, evidence, warnings, and one selection-specific primary action.

A narrow status strip reports selected-object count, zoom, active filters, model completeness, autosave state, and stale-calculation state.

### 1.3 Visual contract

The selected mock is directional, while the existing oxTARA token system is authoritative for implementation values.

- Reuse current surface, border, typography, focus, risk, STRIDE, status, spacing, radius, elevation, and motion tokens. Do not introduce a parallel canvas palette.
- Preserve the application's warm light theme, dark-theme parity, compact uppercase metadata, restrained gold workspace accent, and Phosphor icon family.
- Default wide-screen targets are approximately 64 px for the collapsed workspace rail, 220 px when expanded, 300-340 px for the inspector, 48-56 px for the command bar, and at least 32 px for the status strip. The canvas receives all remaining space.
- The inspector and rail use simple dividers and the base workspace surface before borders or elevation. Floating canvas controls may use one restrained elevation token.
- Selected objects use the semantic focus/selection treatment, not risk color. Threat/attack-path, harm/risk, control/success, and warning colors retain their domain meanings.
- Node hierarchy comes from icon, title, type, status, and relationship emphasis. Nodes do not become miniature cards full of editable fields.
- At the default fit level, architecture and TARA object names are readable; secondary metadata progressively reduces before primary labels disappear.
- Empty canvas space is intentional. Panels, badges, warnings, and controls are not added merely to advertise capability.

### 1.4 Focus mode

Focus mode maximizes the canvas inside the native window:

- hides the application sidebar, page header, workspace rail, inspector, and nonessential status content;
- keeps a slim command strip with breadcrumb, lens, search, validation, and **Exit focus**;
- exposes the rail and inspector as temporary drawers without leaving focus mode;
- preserves selection, lens, viewport, filters, and open inspector section when entered or exited;
- exits through `Esc`, the explicit control, or the application View menu;
- does not invoke the operating system's full-screen mode or change window geometry.

## 2. Lens Model

Every lens projects a subset of one canonical traceability chain:

**System element → asset/security property → damage scenario → threat scenario → attack path/steps → feasibility and impact → risk decision → treatment/control → residual risk/evidence**

### 2.1 System

Primary objects are architecture elements, data flows, trust boundaries, protocols, interfaces, and modeled security controls. Existing STRIDE generation, risk and coverage overlays, model messages, boundary editing, attack-route tracing, and auto-layout remain available.

### 2.2 Assets & Harm

Primary objects are items, assets, security properties, damage scenarios, stakeholders, impact ratings, hazardous events, and safety-goal links. Architecture elements linked through `assetId` stay visible as context. The lens highlights unowned assets, missing properties, damage scenarios without impact rationale, and safety links that have drifted.

### 2.3 Threats

Primary objects are analyst-authored and architecture-generated threat scenarios. Source rule, STRIDE category, assumptions, applicability, status, linked elements/flows, duplicate candidates, and mitigation coverage are visible in context. Generated threats remain reviewable before insertion into the canonical TARA.

### 2.4 Attack Paths

Primary objects are threat scenarios, attack paths, ordered attack steps, prerequisites, pivot points, target assets, damage scenarios, and feasibility factors. Paths can share reusable steps without duplicating their underlying record. The lens differentiates authored attack paths from architecture-derived route suggestions.

### 2.5 Risk Treatment

Primary objects are attack paths, risk decisions, structured controls, evidence, implementation status, effectiveness, and residual ratings. Initial and residual risk remain visually distinct. Retain, share, avoid, and reduce decisions retain their existing semantics and rationale requirements.

### 2.6 Cross-lens behavior

- Selection uses a stable domain reference and follows the same object across lenses when that object is visible.
- **Trace forward** and **Trace backward** reveal the connected chain and may switch lens after an explicit user action.
- **Reveal connected** temporarily relaxes active filters and frames related objects.
- Lens switching preserves viewport by default; each saved view may override viewport and filters.
- Hidden object types never become deleted or out of scope merely because a lens does not show them.

## 3. Canonical Data and Canvas Projection

### 3.1 Source of truth

`Project` remains the canonical analytical model. The canvas does not persist a parallel graph of domain content.

A pure projection module builds `CanvasNode[]`, `CanvasEdge[]`, groups, overlays, and validation references from the existing architecture, items, assets, damage scenarios, threats, paths, treatments, governance baselines, and evidence records. Every projected object carries a stable `CanvasObjectRef` that resolves back to its domain record.

The projection is deterministic for the same project, lens, filters, and saved layout. It contains no React state and performs no mutations.

### 3.2 Stable references

Object references use explicit kind and id fields rather than encoded display names. Required kinds are:

- `architectureElement`
- `dataFlow`
- `trustBoundary`
- `item`
- `asset`
- `securityProperty`
- `damageScenario`
- `hazardousEvent`
- `safetyGoal`
- `threatScenario`
- `attackPath`
- `attackStep`
- `riskDecision`
- `treatmentControl`
- `testEvidence`

Nested records include the minimum parent ids needed for unambiguous lookup. A reference that no longer resolves becomes a validation warning and is removed from persisted selection/view state on the next successful save.

### 3.3 Additive domain extensions

Advanced editing requires two structured records that the current string-based model cannot represent safely:

- `AttackStep`: stable id, title, description, order, prerequisites, optional reusable knowledge provenance, and optional evidence references.
- `TreatmentControl`: stable id, name, description, type, implementation status, effectiveness rationale, linked path/threat ids, verification evidence ids, and optional external reference.

`AttackPath.steps` is optional. Existing paths with no steps render as one path summary node and can be expanded into steps explicitly.

`Project.treatmentControls` is optional. Existing `ThreatScenario.mitigations` strings continue to render and may be promoted into structured controls by an explicit migration action; they are never converted silently.

Risk-treatment decisions may link structured controls by id while retaining the existing option, rationale, and residual rating fields.

### 3.4 Canvas workspace state

`Project.canvasWorkspace` is an optional additive record containing presentation state only:

- schema version;
- per-lens node positions and optional dimensions;
- collapsed group ids;
- locked object refs;
- named saved views;
- optional analyst notes attached to object refs.

It does not duplicate names, descriptions, ratings, relationships, or evidence. Node layout, grouping, locks, and analyst notes use ordinary reversible project mutations. Named saved views persist with the project through a presentation-state save path that does not create analytical undo entries.

The last active lens, viewport, zoom, rail width, inspector width, and open panel are local workspace preferences keyed by project id. They are stored defensively outside the analytical project, may be cleared without data loss, and never enter undo or baseline history. Transient selection, drag previews, menus, active marquee, and temporary traces remain component state and are not persisted.

## 4. Editing and Manipulation

### 4.1 Creation

An analyst can create objects through:

- drag from the Add panel;
- double-click on empty canvas and choose a compatible object type;
- the command palette or `A` shortcut;
- a quick-add button on compatible objects and relationships;
- paste or duplicate;
- import after preview.

Creation opens an inline compact form when the required data fits without ambiguity. Complex domain records open the contextual inspector or the existing full editor. Cancelling an incomplete creation removes the draft and does not add a history entry.

### 4.2 Connections

- Connection handles appear on hover, keyboard focus, or selection.
- Starting a connection highlights compatible target types.
- Dropping on an incompatible target explains why and leaves the source unchanged.
- A relationship picker appears only when the source/target pair supports more than one semantic relationship.
- New data flows request protocol and security details; new TARA trace links request only fields required by the canonical domain.
- Keyboard users can invoke **Connect to…**, search for a target, and choose a relationship without dragging.

### 4.3 Selection and bulk operations

- Click selects one object; `Shift` toggles; marquee selects intersecting objects; `Cmd/Ctrl+A` selects visible editable objects.
- Multi-selection supports move, align, distribute, group, tag, lock, duplicate, and compatible bulk-property edits.
- Bulk operations are one mutation and therefore one undo step.
- Mixed selections expose only operations valid for every selected object.
- Selection count and hidden selected objects are stated in the status strip.

### 4.4 Copy, duplicate, and paste

- Copy/paste preserves relationships whose endpoints are both copied.
- References to objects outside the copied set remain references only when the target exists in the destination project.
- Duplicate always creates new ids and a new independent trace chain for duplicated authored records.
- Pasting external text or JSON opens a preview; it never creates domain records silently.

### 4.5 Removal

- `Delete`, the context menu, and the inspector use the same removal command.
- A leaf object with no downstream references is removed immediately and can be undone.
- A referenced object opens an impact preview listing affected assets, threats, paths, controls, evidence, and saved views.
- The analyst may cancel, remove only the selected relationship, or remove the object and compatible dependent drafts.
- Immutable evidence, sealed baseline content, governance audit entries, and protected continuous-assurance records cannot be deleted from the canvas.
- A failed removal leaves the model and selection unchanged and presents a recoverable error.

### 4.6 Spatial tools

The workspace supports pan, zoom, fit selection, fit model, minimap navigation, snap grid, alignment guides, nudge, resize where the node type permits it, trust-zone containment, group collapse, lock, auto-layout, and saved views.

Existing deterministic routing and the 12,000-unit bounded world remain the initial geometry foundation. Layout runs once per user command and commits all positions in one mutation.

## 5. Command Bar and Panels

### 5.1 Command bar

The command bar contains:

- the five-lens switcher;
- global canvas search/jump;
- undo and redo with the next action label in the tooltip;
- validation status and warning count;
- saved-view selector;
- baseline compare selector;
- focus-mode control;
- an overflow menu for import, export, grid, layout, and shortcut help.

The primary object-creation action stays in the Add rail. The bar does not become a feature inventory.

### 5.2 Workspace rail

- **Add** is a searchable, lens-aware object library. Architecture stencils remain available in System.
- **Outline** is a hierarchical model navigator with warning counts and reveal/select actions.
- **Layers** controls visibility of object kinds, overlays, labels, trust zones, warnings, and baseline differences.
- **Saved views** creates, renames, updates, duplicates, and removes presentation-only views.

Only one rail tab is expanded at a time. The rail collapses to labeled icon buttons and remembers its width defensively.

### 5.3 Inspector

The inspector is selected-object-first, not lens-first. It presents:

- identity and status;
- editable properties;
- incoming and outgoing relationships;
- traceability and calculated values;
- evidence and provenance;
- validation messages;
- one primary action relevant to the selected record;
- destructive actions in a separated footer.

Sections remember expansion per object kind. Closing the inspector preserves selection. Pinning keeps it open while selection changes for comparison.

## 6. Search, Navigation, and Saved Views

Search covers name, id, object kind, STRIDE category, risk, status, security property, protocol, validation state, tags, and linked evidence metadata. Results are grouped by kind and show the containing lens.

Choosing a result switches lens if needed, reveals filtered layers, selects the object, frames it, and opens the inspector. The change is reversible through canvas navigation history without changing analytical undo/redo history.

A saved view stores:

- lens;
- viewport and zoom;
- layer visibility and filters;
- expanded/collapsed groups;
- optional selected object;
- optional baseline comparison.

Saved views are presentation state. Updating one does not change the TARA and does not affect risk calculation.

The store exposes a narrow presentation-state persistence method for saved views. It schedules the same durable project save but deliberately skips analytical history, governance audit, and calculated-state invalidation. It cannot modify domain records, canvas layout, locks, groups, or analyst notes.

## 7. Validation and Calculated State

Validation is advisory. It never blocks lens access or unrelated edits.

Validation findings have stable ids, severity (`info`, `warning`, `error`), standard reference where applicable, summary, rationale, affected object refs, and a recommended action. Selecting a finding reveals its objects and opens the relevant inspector section.

Initial validation families include:

- unresolved or orphaned references;
- architecture flows with missing endpoints or inconsistent boundary/security claims;
- assets without security properties;
- damage scenarios without impact rationale;
- threats without source, applicability decision, or target asset;
- paths without damage linkage, feasibility rationale, or steps when detailed modeling is expected;
- treatment-required risks without explicit option and rationale;
- reduce decisions without a linked mitigation/control;
- controls without verification evidence or effectiveness rationale;
- residual ratings older than an upstream change;
- baseline references whose digest verification fails.

Upstream changes mark dependent calculated values stale. Stale values display their last calculation and the reason for staleness until recalculated. Recalculation is deterministic and one explicit mutation where it changes stored values.

## 8. Undo, History, and Baselines

### 8.1 Analytical undo/redo

The canvas uses the existing application-level bounded project history. Every canvas mutation carries a concise human-readable label. Pointer movement is preview-only and writes once on drop. Continuous typing continues to use the existing coalescing behavior.

The command bar exposes `canUndo`, `canRedo`, and the next action labels. Extending the history interface for display must not expose mutable snapshots to React components.

### 8.2 Immutable baselines

The canvas reuses the existing governance baseline model and digest verification. It does not introduce a competing baseline store.

- Creating a baseline uses the existing permission and audit behavior.
- Comparing a baseline projects its frozen snapshot through the same canvas projection and computes added, removed, changed, and relationship-drift markers.
- Baseline comparison never changes the live project and is not an undo entry.
- Opening a baseline object is read-only.
- **Create working copy from baseline** replaces analytical draft state through a new, explicit mutation while preserving current governance, continuous-assurance protected history, and the original baseline. The impact preview lists newer analytical work that will be superseded, and the operation can itself be undone during the session.

### 8.3 History presentation

The local history popover shows the current session's reversible labels and whether an entry was coalesced. It is not presented as an audit log. Governance history remains the authoritative immutable record for governed actions.

## 9. Import and Export

Imports use a four-step local workflow:

1. Parse without mutation.
2. Map source fields and object identities.
3. Validate, identify duplicates, and preview additions/changes/removals.
4. Apply merge or explicit replace as one reversible analytical mutation.

Initial formats are the existing oxTARA project package plus structured JSON and CSV mappings for supported record types. AUTOSAR or other specialist importers may be added behind the same preview contract; this design does not claim full AUTOSAR semantic coverage.

Exports support:

- current canvas view as a report-ready image or vector document through the existing diagram-model export path;
- selected trace chain;
- full machine-readable traceability graph;
- validation findings;
- baseline comparison;
- complete oxTARA project package.

Exported images include a title, lens, project version, baseline state, legend, and generation timestamp outside the modeled canvas bounds.

## 10. Accessibility and Keyboard Requirements

- Every canvas object is reachable without pointer input and has a stable accessible name containing object type, name, and key status.
- Arrow keys move focus spatially; `Enter` selects; `Space` toggles multi-selection; `Alt+Arrow` nudges; `Shift` increases the nudge step.
- `A` opens add, `C` starts connection, `Delete/Backspace` removes, `Cmd/Ctrl+D` duplicates, `Cmd/Ctrl+K` opens commands, `/` focuses search, `F` fits selection, and `Shift+F` toggles focus mode when not typing.
- Keyboard connection, grouping, alignment, resizing, and relationship navigation have non-drag alternatives.
- Lens tabs use the tab pattern; rail tabs and inspector disclosures expose current/expanded state.
- Status, risk, validation, baseline difference, and selection never rely on color alone.
- Focus mode moves focus to the canvas and returns it to its invoking control on exit.
- Opening a menu, inspector, impact preview, or import preview follows dialog/menu focus rules and restores focus on close.
- Reduced-motion preferences remove animated viewport transitions and drawer motion.
- The implementation does not claim WCAG conformance without keyboard, screen-reader, contrast, zoom, and native-WebView verification.

## 11. Responsive and Native-Window Behavior

- At wide desktop sizes, rail, canvas, and inspector may be visible together.
- Below the existing workbench breakpoint, the inspector becomes a drawer over the canvas.
- At compact widths, the rail and inspector are mutually exclusive drawers and the canvas remains the primary region.
- The lens switcher may horizontally scroll, but the active lens and validation state remain visible.
- The canvas has no fixed aspect ratio in TARA Canvas; it fills the available vertical workspace.
- Native window maximize is independent of canvas focus mode. Both can be used together.
- Print and report rendering remain separate from interactive responsive rules.

## 12. Performance and Scale

The target is fluid editing with hundreds of visible objects and larger underlying projects.

- Projection and validation are pure and memoized by relevant project slices, lens, and filter state.
- Off-screen objects use progressive rendering or simplified representations.
- Labels and relationship detail reduce at distant zoom levels while accessible object names remain available.
- Pointer movement, panning, marquee selection, and connection previews do not mutate the project per frame.
- Drag and resize use request-animation-frame visual previews and commit once.
- Auto-layout and baseline diff run from immutable snapshots and may yield progress for large models.
- Search indexes stable text fields incrementally rather than scanning every render.
- The minimap uses simplified geometry and does not duplicate the interactive DOM.
- Development includes representative 100-, 300-, and 500-object fixtures and measurable interaction budgets.

## 13. Error Handling and Data Integrity

- Projection failure isolates the affected object and leaves the rest of the canvas usable.
- Persistence failure keeps the in-memory change, marks save state as failed, and offers retry/export rather than silently discarding work.
- Mutation commands validate references before commit and are atomic.
- Import parse, mapping, validation, and apply errors are separate and preserve the preview.
- Baseline digest failure disables comparison/restoration actions and routes to governance integrity details.
- A stale saved view falls back to the default lens and fit-model viewport while reporting removed references.
- Error messages identify the affected object and a recovery action; raw exceptions remain in diagnostic details.
- Existing immutable governance and continuous-assurance transition checks remain authoritative.

## 14. Component and Module Boundaries

### Existing modules retained

- `src/views/Architecture.tsx` remains the route entry during the compatibility period and becomes the TARA Canvas composition shell.
- `src/components/ArchitectureCanvas.tsx` remains the System-lens geometry foundation until generic primitives are extracted.
- `src/lib/canvas-*` modules remain the source for geometry, viewport, boundaries, labels, routing, overlays, and alignment.
- `src/lib/dfd.ts` and architecture threat modules remain the deterministic System-lens analysis source.
- `src/lib/store.tsx`, `src/lib/history.ts`, and `src/lib/governance.ts` remain the mutation, undo/redo, and baseline foundations.

### New pure modules

- `src/lib/tara-canvas.ts` — lens definitions, object references, projection contracts, compatibility rules, and saved-view types.
- `src/lib/tara-canvas-projection.ts` — canonical project to nodes/edges/groups projection.
- `src/lib/tara-canvas-validation.ts` — advisory findings and stale-state derivation.
- `src/lib/tara-canvas-diff.ts` — current-versus-baseline object and relationship diff.
- `src/lib/tara-canvas-commands.ts` — atomic add/connect/remove/duplicate/group commands and impact previews.
- `src/lib/tara-canvas-layout.ts` — per-lens layout adapters and layout-state sanitation.

### New UI modules

- `src/components/canvas/TaraCanvasWorkspace.tsx` — shell coordination and lens state.
- `src/components/canvas/CanvasCommandBar.tsx`
- `src/components/canvas/CanvasRail.tsx`
- `src/components/canvas/UnifiedCanvas.tsx`
- `src/components/canvas/CanvasInspector.tsx`
- `src/components/canvas/CanvasStatusBar.tsx`
- `src/components/canvas/CanvasMinimap.tsx`
- `src/components/canvas/CanvasImpactPreview.tsx`
- `src/components/canvas/CanvasBaselineDiff.tsx`

React components render projections and dispatch typed commands; they do not directly mutate nested project records.

## 15. Migration and Compatibility

- The project schema versioning path initializes absent `canvasWorkspace`, `treatmentControls`, and attack-path `steps` lazily.
- Existing architecture positions and trust-boundary geometry seed the System lens.
- Other lens positions are generated deterministically and persisted only after the analyst moves or saves a view.
- Existing mitigations remain strings until explicitly promoted to structured controls.
- Existing attack paths remain valid without steps.
- Existing governance baselines remain verifiable because optional additions do not rewrite historical snapshots.
- Existing architecture exports, generated threat ids, rule-pack references, project import/export, and command shortcuts retain their identifiers.
- Removing the new optional fields from a project still leaves a valid legacy-compatible analytical model, minus canvas presentation refinements.

## 16. Delivery Phases

### Phase 1 — Canvas foundation

Add the TARA Canvas information architecture, projection contracts, additive workspace state, selected workspace shell, command bar, collapsible rail/inspector, saved viewport, and focus mode. Preserve existing System editing inside the new shell.

### Phase 2 — Power editing

Add typed command infrastructure, direct add/connect/remove, dependency impact previews, context actions, copy/paste/duplicate, grouping, locks, search/jump, minimap, saved views, and complete keyboard alternatives.

### Phase 3 — TARA lenses

Add Assets & Harm, Threats, Attack Paths, and Risk Treatment projections and inspectors; structured attack steps and treatment controls; end-to-end trace navigation; advisory completeness validation; and stale-calculation handling.

### Phase 4 — History and baselines

Expose reversible session history labels, add baseline projection/diff, comparison markers, change tray, and non-destructive working-copy restoration while reusing governance baselines.

### Phase 5 — Advanced assurance

Add import preview/mapping, canvas-aware exports, large-model progressive rendering, performance fixtures, accessibility verification, responsive/native-window QA, and final visual comparison against the selected reference.

Every phase is tested, committed, and pushed independently. A phase is not reported complete until its scoped verification passes.

## 17. Test Strategy

Development follows red-green-refactor for behavioral changes.

### Pure unit tests

- projection stability, object resolution, lens membership, and trace chains;
- relationship compatibility and atomic command results;
- deletion impact and protected-record rejection;
- layout-state sanitation and saved-view fallback;
- advisory validation and stale-state propagation;
- baseline object/relationship diff;
- additive migration from legacy fixtures;
- import mapping and duplicate handling.

### Component tests

- command bar state, lens tabs, focus mode, rail behavior, and inspector selection;
- direct and keyboard creation/connection/removal;
- multi-selection and one-mutation bulk actions;
- search reveal and cross-lens navigation;
- minimap and viewport controls;
- impact preview, import preview, and baseline comparison;
- accessible names, focus restoration, status text, and reduced motion;
- compact-window drawer behavior.

### Integration and regression tests

- existing architecture canvas tests continue to pass inside the new shell;
- existing STRIDE generation and import/deduplication remain deterministic;
- existing undo/redo, autosave, governance, baseline integrity, continuous assurance, report, and project migration suites remain green;
- old project fixtures open, edit, save, export, and reopen without data loss;
- focus mode and native window maximize can be combined and exited safely.

### Visual and native verification

- compare the implemented default state against the selected Analyst Command Deck reference at a matched desktop viewport;
- verify focus mode and baseline comparison as separate states;
- inspect light, dark, and system themes;
- test common desktop and compact window sizes;
- run keyboard-only creation, connection, selection, removal, undo, and focus-mode journeys in the packaged native app;
- verify production frontend build, Rust tests, Tauri release build, signing, and packaged-app smoke test.

## 18. Acceptance Criteria

The unified TARA Canvas is complete when:

1. TARA Canvas is reachable through navigation and commands without breaking legacy architecture entry points.
2. The selected Analyst Command Deck hierarchy is recognizably implemented using existing oxTARA tokens and components.
3. Focus mode materially increases usable canvas area and restores the prior workspace state on exit.
4. Analysts can add, connect, edit, duplicate, group, move, search, and remove supported objects with pointer or keyboard input.
5. Consequential removal and import operations show an accurate dependency preview and remain undoable when records are not protected.
6. All five lenses project one canonical model and preserve cross-lens traceability.
7. ISO/SAE 21434 completeness findings are navigable and advisory rather than workflow blockers.
8. Structured attack steps and treatment controls coexist safely with legacy paths and mitigation strings.
9. Undo/redo labels, autosave state, saved views, and baseline comparison behave distinctly and accurately.
10. Existing immutable governance and continuous-assurance history cannot be rewritten through canvas actions.
11. Hundreds of visible objects remain usable under the agreed performance fixtures.
12. Existing tests and the new canvas suites pass, the production app compiles, and the packaged native workflow is smoke-tested.
