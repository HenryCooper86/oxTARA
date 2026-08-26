# Unified TARA Canvas Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the first working Analyst Command Deck foundation: TARA Canvas navigation, a canvas-dominant shell, stable lens/projection contracts, persistent local viewport preferences, and a reversible focus mode while preserving every existing System architecture workflow.

**Architecture:** Keep the `architecture` route id and canonical `Project` model intact. Add pure TARA Canvas contracts and a System-lens projection beside the existing architecture geometry, then compose the current `ArchitectureCanvas`, stencils, inspectors, validation, and threat review inside focused presentational workspace components. Persist only local view preferences outside analytical history; all existing domain edits continue through `app.mutateProject`.

**Tech Stack:** React 19, TypeScript 5.8, Vitest 3 node environment with server-rendered component tests, existing oxTARA CSS tokens, Phosphor React icons, Vite 7, Tauri 2 / Rust.

**Spec:** `docs/superpowers/specs/2026-08-26-unified-tara-canvas-design.md`

## Global Constraints

- The primary user is a single TARA / automotive cybersecurity analyst.
- The existing `architecture` view id, shortcuts, generated-threat identities, imports, exports, rule-pack behavior, and project-required guards remain stable.
- Only the System lens is model-editable in Phase 1; all five approved lens labels are visible, and unavailable lenses expose an accessible explanation rather than switching to an empty editor.
- Reuse existing tokens and Phosphor icons; do not introduce a parallel palette, raw color system, or icon dependency.
- The selected reference at `docs/superpowers/specs/assets/2026-08-26-tara-canvas-analyst-command-deck.png` is the visual hierarchy target.
- Focus mode changes in-app chrome only; it must not invoke native operating-system full screen or change window geometry.
- Viewport and panel preferences never enter analytical undo, governance audit, or baseline history.
- Existing architecture mutations remain one labeled undo entry per completed user command.
- Preserve the unrelated untracked `artifacts/usability-audit-2026-08-26/` directory and never stage it.
- Follow red-green-refactor for every behavior and push only after the phase verification gate passes.

---

## File Map

### New pure modules

- `src/lib/tara-canvas.ts` — lens descriptors, workspace preference schema, storage codec, object-reference types, and focus-key decision.
- `src/lib/tara-canvas.test.ts` — lens, preference, object-key, and keyboard-decision unit tests.
- `src/lib/tara-canvas-projection.ts` — deterministic System-lens projection from `Project` to normalized canvas nodes, edges, and groups.
- `src/lib/tara-canvas-projection.test.ts` — projection identity, relationship, and non-mutation tests.

### New presentational components

- `src/components/canvas/TaraCanvasWorkspace.tsx` — grid shell, focus-mode lifecycle, rail/inspector visibility, and slots for existing System content.
- `src/components/canvas/CanvasCommandBar.tsx` — lens tabs, global search, undo/redo, validation, and focus controls.
- `src/components/canvas/CanvasRail.tsx` — Add/Outline/Layers rail tabs and collapsible panel.
- `src/components/canvas/CanvasStatusBar.tsx` — selection, zoom, validation, autosave, and local-first status.
- `src/components/canvas/TaraCanvasWorkspace.test.tsx` — server-rendered semantics and source-level lifecycle guards.
- `src/components/canvas/index.ts` — stable exports consumed by the route.

### Existing files modified

- `src/lib/nav.ts` and `src/lib/nav.test.ts` — visible TARA Canvas identity with legacy search terms.
- `src/components/Shell.tsx` and `src/components/Shell.test.tsx` — professional title, architecture content class, and updated accessible labels.
- `src/components/ArchitectureCanvas.tsx` and `src/components/ArchitectureCanvas.test.tsx` — optional initial viewport and viewport-change callback.
- `src/views/Architecture.tsx` — Analyst Command Deck composition while retaining existing domain handlers and Analyze mode.
- `src/styles.css` — import the dedicated TARA Canvas stylesheet before responsive overrides.
- `src/styles/tara-canvas.css` — default and focus-mode workspace rules.
- `src/styles/responsive.css` and `src/styles/responsive.test.ts` — drawer/stack behavior at existing 1180 px and 900 px breakpoints.
- `docs/superpowers/specs/2026-08-26-unified-tara-canvas-design.md` — approved status.
- `docs/superpowers/ledgers/2026-08-26-unified-tara-canvas-phase-1.md` — final verification evidence and known Phase 1 boundaries.

---

### Task 1: Lock the Approved TARA Canvas Identity

**Files:**
- Modify: `src/lib/nav.test.ts`
- Modify: `src/components/Shell.test.tsx`
- Modify: `src/lib/nav.ts`
- Modify: `src/components/Shell.tsx`
- Modify: `docs/superpowers/specs/2026-08-26-unified-tara-canvas-design.md`

**Interfaces:**
- Consumes: existing `NavDescriptor`, `NAV`, `View`, and Shell `viewTitle` registry.
- Produces: `NAV` descriptor `{ id: "architecture", label: "TARA Canvas", searchTerms: "architecture data flows system design DFD" }` and Shell title `TARA Canvas`.

- [ ] **Step 1: Write failing navigation and Shell expectations**

In `src/lib/nav.test.ts`, add:

```ts
it("keeps the architecture route stable while presenting the approved TARA Canvas identity", () => {
  const canvas = NAV.find((item) => item.id === "architecture");
  expect(canvas).toMatchObject({
    label: "TARA Canvas",
    projectRequired: true,
    group: "advanced",
  });
  expect(canvas?.searchTerms).toContain("architecture");
  expect(canvas?.searchTerms).toContain("data flows");
});
```

Update Shell assertions that currently name Architecture so expanded, compact, and active states expect `TARA Canvas`, and add this topbar assertion:

```ts
it("uses TARA Canvas as the professional architecture-route title", () => {
  expect(shellSource).toContain('architecture: "TARA Canvas"');
});
```

- [ ] **Step 2: Run the focused tests and verify red**

Run:

```bash
npm run test:run -- src/lib/nav.test.ts src/components/Shell.test.tsx
```

Expected: failures show the old `Architecture` and `Architecture & data flows` labels.

- [ ] **Step 3: Implement the identity change**

Change the registry entry to:

```ts
{ id: "architecture", label: "TARA Canvas", searchTerms: "architecture data flows system design DFD", projectRequired: true, group: "advanced" },
```

Change the Shell title entry to:

```ts
architecture: "TARA Canvas",
```

Keep `id: "architecture"` unchanged and set the design spec status to `Approved in conversation`.

- [ ] **Step 4: Run the focused tests and verify green**

Run:

```bash
npm run test:run -- src/lib/nav.test.ts src/components/Shell.test.tsx
```

Expected: both files pass with no changed shortcut or grouping assertions.

- [ ] **Step 5: Commit the identity slice**

```bash
git add src/lib/nav.ts src/lib/nav.test.ts src/components/Shell.tsx src/components/Shell.test.tsx docs/superpowers/specs/2026-08-26-unified-tara-canvas-design.md
git commit -m "feat: introduce TARA Canvas workspace identity"
```

---

### Task 2: Define Lens, Reference, and Local Preference Contracts

**Files:**
- Create: `src/lib/tara-canvas.test.ts`
- Create: `src/lib/tara-canvas.ts`

**Interfaces:**
- Consumes: `Viewport` from `src/lib/canvas-viewport.ts`.
- Produces: `TaraCanvasLens`, `TARA_CANVAS_LENSES`, `CanvasRailTab`, `CanvasObjectRef`, `canvasObjectKey`, `CanvasWorkspacePreferences`, `DEFAULT_CANVAS_PREFERENCES`, `canvasPreferenceKey`, `parseCanvasPreferences`, `loadCanvasPreferences`, `saveCanvasPreferences`, and `canvasFocusKeyEffect`.

- [ ] **Step 1: Write the failing pure-contract tests**

Create `src/lib/tara-canvas.test.ts` with cases equivalent to:

```ts
import { describe, expect, it } from "vitest";
import {
  DEFAULT_CANVAS_PREFERENCES,
  TARA_CANVAS_LENSES,
  canvasFocusKeyEffect,
  canvasObjectKey,
  canvasPreferenceKey,
  loadCanvasPreferences,
  parseCanvasPreferences,
  saveCanvasPreferences,
} from "./tara-canvas";

describe("TARA Canvas contracts", () => {
  it("exposes the five approved lenses in order", () => {
    expect(TARA_CANVAS_LENSES.map(({ id, label }) => [id, label])).toEqual([
      ["system", "System"],
      ["assetsHarm", "Assets & Harm"],
      ["threats", "Threats"],
      ["attackPaths", "Attack Paths"],
      ["riskTreatment", "Risk Treatment"],
    ]);
  });

  it("falls back safely when stored preferences are corrupt or out of range", () => {
    expect(parseCanvasPreferences("not json")).toEqual(DEFAULT_CANVAS_PREFERENCES);
    expect(parseCanvasPreferences(JSON.stringify({ lens: "unknown", viewport: { x: 1, y: 2, k: 99 } }))).toEqual(DEFAULT_CANVAS_PREFERENCES);
  });

  it("round-trips valid local preferences without adding unknown fields", () => {
    const memory = new Map<string, string>();
    const storage = { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => memory.set(key, value) };
    const value = { ...DEFAULT_CANVAS_PREFERENCES, railTab: "outline" as const, viewport: { x: 24, y: -16, k: 0.8 } };
    saveCanvasPreferences(storage, "project-1", value);
    expect(loadCanvasPreferences(storage, "project-1")).toEqual(value);
    expect([...memory.keys()]).toEqual([canvasPreferenceKey("project-1")]);
  });

  it("creates stable explicit object keys", () => {
    expect(canvasObjectKey({ kind: "architectureElement", id: "ecu-1" })).toBe("architectureElement:ecu-1");
  });

  it("exits focus only for an unmodified Escape key", () => {
    expect(canvasFocusKeyEffect("Escape", false, false, false)).toBe("exit");
    expect(canvasFocusKeyEffect("Escape", true, false, false)).toBe("none");
    expect(canvasFocusKeyEffect("Enter", false, false, false)).toBe("none");
  });
});
```

- [ ] **Step 2: Run the test and verify red**

Run:

```bash
npm run test:run -- src/lib/tara-canvas.test.ts
```

Expected: module resolution fails because `tara-canvas.ts` does not exist.

- [ ] **Step 3: Implement the contracts and defensive codec**

Create `src/lib/tara-canvas.ts` with these exact public shapes:

```ts
import { clampScale, IDENTITY, type Viewport } from "./canvas-viewport";

export type TaraCanvasLens = "system" | "assetsHarm" | "threats" | "attackPaths" | "riskTreatment";
export type CanvasRailTab = "add" | "outline" | "layers" | "savedViews";
export type CanvasObjectKind = "architectureElement" | "dataFlow" | "trustBoundary" | "item" | "asset" | "damageScenario" | "threatScenario" | "attackPath" | "attackStep" | "riskDecision" | "treatmentControl" | "testEvidence";

export interface CanvasObjectRef { kind: CanvasObjectKind; id: string; parentIds?: string[] }
export interface CanvasWorkspacePreferences {
  lens: TaraCanvasLens;
  railTab: CanvasRailTab;
  railOpen: boolean;
  inspectorOpen: boolean;
  viewport: Viewport;
}

export const TARA_CANVAS_LENSES = [
  { id: "system", label: "System" },
  { id: "assetsHarm", label: "Assets & Harm" },
  { id: "threats", label: "Threats" },
  { id: "attackPaths", label: "Attack Paths" },
  { id: "riskTreatment", label: "Risk Treatment" },
] as const;

export const DEFAULT_CANVAS_PREFERENCES: CanvasWorkspacePreferences = {
  lens: "system", railTab: "add", railOpen: true, inspectorOpen: true, viewport: IDENTITY,
};
```

Validate parsed lens/tab literals, booleans, finite coordinates, and a scale already within `clampScale`. Catch storage access errors and return defaults; `saveCanvasPreferences` must no-op on storage errors. Use the key `oxtara.tara-canvas.${projectId}`. `canvasObjectKey` joins only kind and id. `canvasFocusKeyEffect` returns `"exit" | "none"`.

- [ ] **Step 4: Run pure tests and type-check**

Run:

```bash
npm run test:run -- src/lib/tara-canvas.test.ts src/lib/canvas-viewport.test.ts
npx tsc --noEmit
```

Expected: both test files pass and TypeScript exits zero.

- [ ] **Step 5: Commit the contract slice**

```bash
git add src/lib/tara-canvas.ts src/lib/tara-canvas.test.ts
git commit -m "feat: define TARA Canvas workspace contracts"
```

---

### Task 3: Add the Deterministic System-Lens Projection

**Files:**
- Create: `src/lib/tara-canvas-projection.test.ts`
- Create: `src/lib/tara-canvas-projection.ts`
- Modify: `src/lib/tara-canvas.ts`

**Interfaces:**
- Consumes: `Project`, `ArchElement`, `DataFlow`, `TrustBoundaryRegion`, `CanvasObjectRef`, and `canvasObjectKey`.
- Produces: `CanvasProjectionNode`, `CanvasProjectionEdge`, `CanvasProjectionGroup`, `CanvasProjection`, and `projectSystemLens(project: Project): CanvasProjection`.

- [ ] **Step 1: Write failing projection tests with an architecture fixture**

Create a test project with `makeProject()` from `src/lib/__fixtures__/project.ts`, then assign two elements, one flow, and one boundary. Assert:

```ts
const projection = projectSystemLens(project);
expect(projection.lens).toBe("system");
expect(projection.nodes.map((node) => node.key)).toEqual([
  "architectureElement:cloud",
  "architectureElement:gateway",
]);
expect(projection.edges).toEqual([
  expect.objectContaining({
    key: "dataFlow:remote-command",
    sourceKey: "architectureElement:cloud",
    targetKey: "architectureElement:gateway",
  }),
]);
expect(projection.groups[0]).toEqual(expect.objectContaining({ key: "trustBoundary:vehicle" }));
expect(project).toEqual(before);
```

Add a missing-endpoint case that excludes the broken edge and returns one advisory projection issue referring to `dataFlow:broken`.

- [ ] **Step 2: Run the projection test and verify red**

Run:

```bash
npm run test:run -- src/lib/tara-canvas-projection.test.ts
```

Expected: module resolution fails because the projection module does not exist.

- [ ] **Step 3: Implement normalized projection types and the System adapter**

Add these types to `tara-canvas.ts`:

```ts
export interface CanvasProjectionNode {
  key: string;
  ref: CanvasObjectRef;
  label: string;
  secondaryLabel: string;
  position?: { x: number; y: number };
}
export interface CanvasProjectionEdge {
  key: string;
  ref: CanvasObjectRef;
  label: string;
  sourceKey: string;
  targetKey: string;
}
export interface CanvasProjectionGroup {
  key: string;
  ref: CanvasObjectRef;
  label: string;
  rect: { x: number; y: number; width: number; height: number };
}
export interface CanvasProjectionIssue { key: string; summary: string; refs: CanvasObjectRef[] }
export interface CanvasProjection {
  lens: TaraCanvasLens;
  nodes: CanvasProjectionNode[];
  edges: CanvasProjectionEdge[];
  groups: CanvasProjectionGroup[];
  issues: CanvasProjectionIssue[];
}
```

Implement `projectSystemLens` as a pure ordered map of `project.architecture ?? { elements: [], flows: [] }`. Keep source array order, preserve stored positions, use element kind/protocol for secondary labels, map explicit boundary geometry only, and turn missing edge endpoints into issues without mutating or throwing.

- [ ] **Step 4: Run projection and legacy architecture tests**

Run:

```bash
npm run test:run -- src/lib/tara-canvas-projection.test.ts src/lib/dfd.test.ts src/lib/architecture-diagram.test.ts
npx tsc --noEmit
```

Expected: projection, DFD, diagram export, and type-check all pass.

- [ ] **Step 5: Commit the projection slice**

```bash
git add src/lib/tara-canvas.ts src/lib/tara-canvas-projection.ts src/lib/tara-canvas-projection.test.ts
git commit -m "feat: project system architecture into TARA Canvas"
```

---

### Task 4: Build the Analyst Command Deck Components

**Files:**
- Create: `src/components/canvas/CanvasCommandBar.tsx`
- Create: `src/components/canvas/CanvasRail.tsx`
- Create: `src/components/canvas/CanvasStatusBar.tsx`
- Create: `src/components/canvas/TaraCanvasWorkspace.tsx`
- Create: `src/components/canvas/TaraCanvasWorkspace.test.tsx`
- Create: `src/components/canvas/index.ts`

**Interfaces:**
- Consumes: `TaraCanvasLens`, `CanvasRailTab`, `TARA_CANVAS_LENSES`, existing `Button`, `Pill`, and Phosphor icons.
- Produces: `CanvasCommandBar`, `CanvasRail`, `CanvasStatusBar`, and `TaraCanvasWorkspace` presentational APIs.

- [ ] **Step 1: Write failing server-rendered component tests**

Render the workspace with plain props and assert:

```ts
expect(markup).toContain('aria-label="TARA Canvas lenses"');
expect(markup).toContain('role="tab"');
expect(markup).toContain('aria-selected="true"');
expect(markup).toContain('aria-disabled="true"');
expect(markup).toContain('aria-label="Search or jump in TARA Canvas"');
expect(markup).toContain('aria-label="Undo"');
expect(markup).toContain('aria-label="Redo"');
expect(markup).toContain('aria-label="Enter canvas focus mode"');
expect(markup).toContain('aria-label="Canvas tools"');
expect(markup).toContain('aria-label="Canvas inspector"');
expect(markup).toContain('aria-label="Canvas status"');
expect(markup).toContain("All changes saved");
```

Assert unavailable lens buttons remain visible, disabled, and titled `Available in a later canvas phase`. Assert a collapsed rail retains labelled icon buttons and does not render its panel body.

- [ ] **Step 2: Run the component test and verify red**

Run:

```bash
npm run test:run -- src/components/canvas/TaraCanvasWorkspace.test.tsx
```

Expected: imports fail because the canvas components do not exist.

- [ ] **Step 3: Implement focused presentational APIs**

Use these public prop contracts:

```ts
export interface CanvasCommandBarProps {
  lens: TaraCanvasLens;
  availableLenses: ReadonlySet<TaraCanvasLens>;
  canUndo: boolean;
  canRedo: boolean;
  validationCount: number;
  focusMode: boolean;
  inspectorOpen: boolean;
  onLensChange: (lens: TaraCanvasLens) => void;
  onUndo: () => void;
  onRedo: () => void;
  onSearch: () => void;
  onToggleFocus: () => void;
  onToggleInspector: () => void;
  actions?: ReactNode;
}

export interface CanvasRailProps {
  activeTab: CanvasRailTab;
  open: boolean;
  availableTabs: ReadonlySet<CanvasRailTab>;
  onTabChange: (tab: CanvasRailTab) => void;
  onToggle: () => void;
  children: ReactNode;
}

export interface TaraCanvasWorkspaceProps {
  commandBar: ReactNode;
  rail: ReactNode;
  canvas: ReactNode;
  inspector: ReactNode;
  statusBar: ReactNode;
  focusMode: boolean;
  inspectorOpen: boolean;
  onExitFocus: () => void;
  onToggleInspector: () => void;
}

export interface CanvasStatusBarProps {
  selectedCount: number;
  zoomPercent: number;
  validationLabel: string;
  saveLabel: string;
}
```

Use native buttons/tabs, visible text labels in expanded panels, `title` for icon-only controls, and `aria-live="polite"` on the status summary. Render the inspector only while `inspectorOpen`; keep the inspector toggle reachable from the command bar.

- [ ] **Step 4: Run the component and contract tests**

Run:

```bash
npm run test:run -- src/components/canvas/TaraCanvasWorkspace.test.tsx src/lib/tara-canvas.test.ts
npx tsc --noEmit
```

Expected: component semantics and type-check pass.

- [ ] **Step 5: Commit the component slice**

```bash
git add src/components/canvas src/lib/tara-canvas.ts
git commit -m "feat: add Analyst Command Deck components"
```

---

### Task 5: Make the Existing Architecture Viewport Restorable

**Files:**
- Modify: `src/components/ArchitectureCanvas.test.tsx`
- Modify: `src/components/ArchitectureCanvas.tsx`

**Interfaces:**
- Consumes: `Viewport` and `IDENTITY` from `canvas-viewport.ts`.
- Produces: optional `initialViewport?: Viewport` and `onViewportChange?: (viewport: Viewport) => void` props on `ArchitectureCanvas`.

- [ ] **Step 1: Add failing markup and source guards**

Add a server-rendered assertion that an explicit viewport appears in the world transform:

```ts
const markup = renderToStaticMarkup(
  <ArchitectureCanvas
    architecture={architecture}
    selected={null}
    onSelect={() => {}}
    initialViewport={{ x: 24, y: -16, k: 0.8 }}
  />,
);
expect(markup).toContain("translate(24px, -16px) scale(0.8)");
```

Add source assertions that the component calls `onViewportChange?.(viewport)` from an effect and skips first-fit when a supplied initial viewport exists.

- [ ] **Step 2: Run the canvas test and verify red**

Run:

```bash
npm run test:run -- src/components/ArchitectureCanvas.test.tsx
```

Expected: TypeScript/render assertions fail because the new props and transform initialization do not exist.

- [ ] **Step 3: Add controlled initialization and change notification**

Extend `ArchitectureCanvasProps` with the two optional props, destructure them, and initialize with:

```ts
const suppliedInitialViewport = initialViewport !== undefined;
const [viewport, setViewport] = useState<Viewport>(() => initialViewport ?? IDENTITY);
```

Set `hasFitted` initially to `suppliedInitialViewport`. Notify the parent from an effect keyed to the three scalar viewport fields and the callback:

```ts
useEffect(() => {
  onViewportChange?.(viewport);
}, [viewport.x, viewport.y, viewport.k, onViewportChange]);
```

Do not write to `Project`, localStorage, or history inside the canvas.

- [ ] **Step 4: Run canvas, viewport, and type tests**

Run:

```bash
npm run test:run -- src/components/ArchitectureCanvas.test.tsx src/lib/canvas-viewport.test.ts
npx tsc --noEmit
```

Expected: all tests pass and existing keyboard, drag, boundary, alignment, and broken-flow cases remain green.

- [ ] **Step 5: Commit the viewport slice**

```bash
git add src/components/ArchitectureCanvas.tsx src/components/ArchitectureCanvas.test.tsx
git commit -m "feat: restore TARA Canvas viewport state"
```

---

### Task 6: Compose Existing System Workflows Inside TARA Canvas

**Files:**
- Create: `src/views/Architecture.test.tsx`
- Modify: `src/views/Architecture.tsx`
- Modify: `src/components/Shell.tsx`

**Interfaces:**
- Consumes: Task 2 preference codec, Task 4 workspace components, Task 5 viewport props, existing architecture mutations, `app.openOverlay("search")`, `app.undo`, `app.redo`, `app.canUndo`, `app.canRedo`, and `app.saveState`.
- Produces: the System-lens Analyst Command Deck route with Add/Outline/Layers rail views and the unchanged Design/Analyze workflows.

- [ ] **Step 1: Write failing route-composition tests**

Extract and export pure presentation helpers from `Architecture.tsx` so the node test environment can verify them:

```ts
export function architectureSelectionCount(selection: ArchitectureSelection, multi: string[]): number;
export function canvasValidationLabel(errorCount: number, warningCount: number): string;
```

Test that single selection counts once, multi-selection deduplicates the selected id, and validation text distinguishes `Model valid`, one warning, and plural errors. Add source guards for `TaraCanvasWorkspace`, `CanvasCommandBar`, `CanvasRail`, `CanvasStatusBar`, `loadCanvasPreferences`, `saveCanvasPreferences`, and `view-content-architecture`.

- [ ] **Step 2: Run the route tests and verify red**

Run:

```bash
npm run test:run -- src/views/Architecture.test.tsx src/components/Shell.test.tsx
```

Expected: helper exports and workspace composition are absent.

- [ ] **Step 3: Add local workspace state and debounced preference saving**

On project change, load preferences with guarded browser storage:

```ts
const initialPreferences = loadCanvasPreferences(window.localStorage, project.id);
const [canvasPreferences, setCanvasPreferences] = useState(initialPreferences);
```

Key the architecture route subtree by `project.id` or reset preferences in an effect so switching projects cannot reuse another project's viewport. Save changed preferences after 200 ms and cancel the pending timer on dependency change/unmount. Keep focus mode in separate non-persisted state.

- [ ] **Step 4: Replace the page/title/workbench chrome with the new composition**

Render:

```tsx
<TaraCanvasWorkspace
  focusMode={focusMode}
  onExitFocus={() => setFocusMode(false)}
  commandBar={<CanvasCommandBar ... />}
  rail={<CanvasRail ...>{railContent}</CanvasRail>}
  canvas={mode === "design" ? designContent : analyzeContent}
  inspector={mode === "design" ? selectionInspector : threatInspector}
  statusBar={<CanvasStatusBar ... />}
/>
```

Wire command actions as follows:

- Search calls `app.openOverlay("search")`.
- Undo/redo call the store method and toast the returned label when present.
- Validation count derives from existing `validateArchitecture` messages.
- Focus toggles local `focusMode`.
- `availableLenses` is `new Set(["system"])`; unavailable lenses remain visible and disabled.
- Add rail renders `StencilPalette` and the existing add flow/custom element/trust zone actions.
- Outline rail renders elements and flows as buttons that select through the existing selection path.
- Layers rail renders `OverlayControls` and model-message summary.
- Existing Design/Analyze switching remains available as a compact secondary control.
- The existing `ArchitectureCanvas`, `ModelMessages`, `SelectionInspector`, generated-threat review, import/deduplication, and modals remain the implementation of System work.

Add `view-content-architecture` to Shell's main-content class expression so CSS can remove generic page padding only for this route.

- [ ] **Step 5: Run route, shell, canvas, DFD, and import tests**

Run:

```bash
npm run test:run -- src/views/Architecture.test.tsx src/components/Shell.test.tsx src/components/ArchitectureCanvas.test.tsx src/lib/dfd.test.ts src/lib/architecture-threats.test.ts
npx tsc --noEmit
```

Expected: the new shell tests pass and every preserved architecture behavior remains green.

- [ ] **Step 6: Commit the integration slice**

```bash
git add src/views/Architecture.tsx src/views/Architecture.test.tsx src/components/Shell.tsx src/components/Shell.test.tsx
git commit -m "feat: move system analysis into TARA Canvas"
```

---

### Task 7: Implement Focus Mode and Responsive Visual Fidelity

**Files:**
- Modify: `src/components/canvas/TaraCanvasWorkspace.test.tsx`
- Modify: `src/components/canvas/TaraCanvasWorkspace.tsx`
- Modify: `src/styles.css`
- Create: `src/styles/tara-canvas.css`
- Modify: `src/styles/responsive.css`
- Modify: `src/styles/responsive.test.ts`

**Interfaces:**
- Consumes: `canvasFocusKeyEffect`, existing shell ids/classes, design tokens, and workspace component class names.
- Produces: root class `tara-canvas-focus-mode`, full-height default workspace, focus-mode chrome suppression, and responsive rail/inspector drawers.

- [ ] **Step 1: Add failing focus lifecycle and CSS contract tests**

In the component test, use the raw TSX source to assert:

```ts
expect(workspaceSource).toContain('document.documentElement.classList.toggle("tara-canvas-focus-mode", focusMode)');
expect(workspaceSource).toContain('document.documentElement.classList.remove("tara-canvas-focus-mode")');
expect(workspaceSource).toContain('canvasFocusKeyEffect(event.key, event.metaKey, event.ctrlKey, event.altKey)');
```

Import `tara-canvas.css?raw` and assert selectors for `.tara-canvas-workspace`, `.tara-canvas-commandbar`, `.tara-canvas-grid`, `.tara-canvas-rail`, `.tara-canvas-inspector`, `.tara-canvas-statusbar`, and `.tara-canvas-focus-mode`. Extend `responsive.test.ts` to require TARA Canvas inspector-drawer behavior under 1180 px and mutually exclusive panel layout under 900 px.

- [ ] **Step 2: Run the component and responsive tests and verify red**

Run:

```bash
npm run test:run -- src/components/canvas/TaraCanvasWorkspace.test.tsx src/styles/responsive.test.ts
```

Expected: source and stylesheet contracts fail because focus lifecycle and dedicated styles are absent.

- [ ] **Step 3: Implement reversible focus lifecycle**

In `TaraCanvasWorkspace`, toggle the root class from an effect, remove it on cleanup, and install a window keydown listener only while focused. On unmodified Escape call `onExitFocus`. Save the invoking focus-control element before entry and restore it after focus exits when it is still connected. Move focus to the canvas region on entry using a programmatically focusable workspace element.

- [ ] **Step 4: Implement the selected Analyst Command Deck hierarchy**

Import `tara-canvas.css` between `views.css` and `responsive.css`. Use existing tokens to provide:

- zero generic route padding and a full-height workspace;
- a 52 px command bar;
- a 64 px collapsed rail and approximately 220 px open rail;
- a flexible canvas center with no fixed aspect ratio;
- a 320 px inspector;
- a 34 px status strip;
- restrained dividers and one elevation token for floating canvas controls;
- selected/focus styling separate from risk colors;
- compact, readable 14-16 px primary UI text using token sizes.

Under `.tara-canvas-focus-mode`, hide `#app-sidebar` and `.topbar`, remove outer route padding, retain the command bar, and collapse the rail/inspector unless their explicit drawer state is open. Do not call a Tauri or browser fullscreen API.

- [ ] **Step 5: Add responsive behavior at existing breakpoints**

At 1180 px, make the inspector an overlay drawer anchored inside the workspace. At 900 px, keep the canvas visible while rail and inspector use mutually exclusive full-height drawers; allow the lens tablist to scroll horizontally without hiding the active System tab or validation state.

- [ ] **Step 6: Run style, component, and full frontend verification**

Run:

```bash
npm run test:run -- src/components/canvas/TaraCanvasWorkspace.test.tsx src/styles/responsive.test.ts src/styles/base.test.ts src/components/ArchitectureCanvas.test.tsx src/components/Shell.test.tsx
npm run lint:styles
npm run build
```

Expected: focused tests, style-lint, TypeScript, and Vite production build all exit zero.

- [ ] **Step 7: Commit the visual/focus slice**

```bash
git add src/components/canvas/TaraCanvasWorkspace.tsx src/components/canvas/TaraCanvasWorkspace.test.tsx src/styles.css src/styles/tara-canvas.css src/styles/responsive.css src/styles/responsive.test.ts
git commit -m "feat: add immersive TARA Canvas focus mode"
```

---

### Task 8: Verify, Package, Record, and Push Phase 1

**Files:**
- Create: `docs/superpowers/ledgers/2026-08-26-unified-tara-canvas-phase-1.md`
- Create through native capture: `docs/superpowers/qa/2026-08-26-tara-canvas-phase-1/default-workspace.png`
- Create through native capture: `docs/superpowers/qa/2026-08-26-tara-canvas-phase-1/focus-mode.png`
- Create through comparison tooling: `docs/superpowers/qa/2026-08-26-tara-canvas-phase-1/reference-comparison.png`

**Interfaces:**
- Consumes: complete Phase 1 worktree, selected reference image, packaged oxTARA app, existing signing configuration.
- Produces: fresh verification evidence, native screenshots, comparison artifact, ledger, final Phase 1 commit, and synchronized remote branch.

- [ ] **Step 1: Run the complete frontend and Rust verification gate**

Run:

```bash
npm run test:run
npm run lint:styles
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
```

Expected: all frontend tests pass with zero failures, style lint exits zero, Vite production build exits zero, and all Rust tests pass.

- [ ] **Step 2: Build the packaged native application**

Run:

```bash
npm run tauri -- build
```

Expected: the release build produces `src-tauri/target/release/bundle/macos/oxTARA.app` and the configured disk image without signing or bundle verification errors.

- [ ] **Step 3: Smoke-test the real System workflow with Computer Use**

Open the packaged app, open **Zonal Gateway Reference TARA**, enter **TARA Canvas**, and verify:

1. Existing architecture elements, flows, boundaries, overlays, and model messages render.
2. Add an architecture element, undo it, redo it, then remove it through the existing editor.
3. Switch Add/Outline/Layers rail tabs and select Central Gateway from Outline.
4. Pan and zoom, leave the view, return, and verify the viewport preference restores.
5. Enter focus mode, press Escape, and verify the application chrome and invoking focus return.
6. Open Analyze, select a generated threat, and verify existing import-state controls remain present.

Use the reference project for read-only comparison and undo any temporary analytical smoke changes before final capture.

- [ ] **Step 4: Capture and compare the visual states**

Capture the default and focus states at the same native window size. Place the selected reference and default implementation capture side by side in one comparison image, then inspect hierarchy, canvas area, panel widths, typography, spacing, borders, radii, clipping, and focus/selection treatment. Correct visible regressions and rerun the relevant focused tests and production build after any code change.

- [ ] **Step 5: Write the verification ledger**

Record exact commands, pass counts, build artifacts, native scenarios, screenshot paths, visual differences intentionally deferred to later approved phases, commit ids, and upstream synchronization in `docs/superpowers/ledgers/2026-08-26-unified-tara-canvas-phase-1.md`.

- [ ] **Step 6: Commit verification artifacts**

```bash
git add docs/superpowers/ledgers/2026-08-26-unified-tara-canvas-phase-1.md docs/superpowers/qa/2026-08-26-tara-canvas-phase-1
git commit -m "test: verify TARA Canvas foundation"
```

- [ ] **Step 7: Confirm staging scope and push the phase**

Run:

```bash
git diff --check HEAD~1
git status --short
git log --oneline --decorate -10
git push
git rev-list --left-right --count HEAD...@{upstream}
```

Expected: only the preserved usability-audit directory remains untracked, the push succeeds, and upstream counts are `0 0`.

---

## Phase 1 Completion Boundary

Phase 1 is complete only when the new TARA Canvas shell is the shipped System workspace, existing architecture behavior is preserved, viewport restoration and focus mode work in the packaged app, all verification gates pass, and the phase is pushed.

Assets & Harm, Threats, Attack Paths, Risk Treatment editing, direct connection handles, bulk command infrastructure, saved views, structured attack steps/controls, baseline diff, import preview, and progressive large-model rendering remain governed by Phases 2-5 of the approved design specification and receive their own just-in-time executable plans before code changes.
