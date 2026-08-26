# Unified TARA Canvas Phase 2A Power Editing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a typed, dependency-aware System-canvas editing path with direct add/connect/remove, context actions, clipboard duplication, visual groups, position locks, and complete keyboard alternatives.

**Architecture:** Pure functions prepare and execute typed System commands; the store reads the latest project and records exactly one analytical mutation only after execution succeeds. `ArchitectureCanvas` remains the rendering/geometry engine and emits commands or UI requests, while `Architecture.tsx` coordinates dialogs and command results without directly mutating nested architecture records.

**Tech Stack:** React 19, TypeScript 5.8, Vitest 3, existing CSS token system, Vite 7, Tauri 2/Rust

**Spec:** `docs/superpowers/specs/2026-08-26-unified-tara-canvas-phase-2-design.md`

## Global Constraints

- Implement only Phase 2A; do not add Phase 3 lenses, baseline comparison, or external import mapping.
- Work on the user-authorized `main` branch; begin each task from a clean tree and preserve unrelated user changes.
- Add no runtime or development dependency. Reuse `Modal`, `OverlayListbox`, existing icons, viewport helpers, and design tokens.
- All System-canvas analytical mutations must dispatch typed commands; existing generated-threat insertion remains on its established non-canvas path.
- Cross-domain authored TARA, evidence, governance, baseline, and continuous-assurance records must never be cascade deleted.
- A command that fails or needs confirmation must not call `updateProject` and must not create history.
- Each applied command calls the analytical mutation choke point once with one deterministic undo label.
- Position locks block geometry and visual-group membership only; they do not freeze analytical property editing or relationships.
- Visual groups accept architecture-element nodes only, are exclusive and non-nested in Phase 2A, and never change trust-boundary semantics.
- Bare-key canvas shortcuts never fire from text entry, selects, contenteditable regions, or open dialogs.
- Follow red-green-refactor for every behavioral change and commit after every task.
- Keep `src/styles/responsive.css` imported last and place every new media query there.
- Finish Phase 2A with the complete JavaScript suite, style lint, frontend build, Rust tests, native Tauri package, bundle validation, accessibility/manual QA, visual comparison, commit, and push to `origin/main`.

---

## File Structure

### New pure modules

- `src/lib/tara-canvas-workspace.ts` — schema defaults, lazy workspace initialization, sanitation, preferred System geometry, and dual-write helpers.
- `src/lib/tara-canvas-commands.ts` — typed command union, preparation outcomes, deterministic labels, compatibility checks, and atomic execution.
- `src/lib/tara-canvas-impact.ts` — dependency discovery, impact grouping, stable confirmation fingerprints, and safe removal consequences.
- `src/lib/tara-canvas-clipboard.ts` — versioned clipboard payload parsing, copy extraction, id remapping, and normalized paste-command creation.
- `src/lib/tara-canvas-groups.ts` — visual-group geometry, collapsed proxies, hidden members, crossing-flow endpoint projection, and stale-member pruning.

### New UI modules

- `src/components/canvas/CanvasImpactPreview.tsx` — accessible destructive-impact confirmation.
- `src/components/canvas/CanvasContextMenu.tsx` — positioned, roving-focus context actions available by pointer and `Shift+F10`.
- `src/components/canvas/CanvasObjectPicker.tsx` — reusable modal/listbox for keyboard **Connect to…** target selection.
- `src/components/canvas/CanvasPastePreview.tsx` — safe, non-mutating external clipboard preview.

### Existing files changed

- `src/lib/types.ts` — canonical persisted canvas reference/workspace/group/saved-view types and optional `Project.canvasWorkspace`.
- `src/lib/tara-canvas.ts` — re-export canonical canvas types, UI-request types, selection helpers, and preference compatibility.
- `src/lib/tara-canvas-projection.ts` — prefer workspace geometry and expose visual-group metadata without mutating the project.
- `src/lib/store.tsx` — latest-project command preview/execution ports that skip history on non-applied outcomes.
- `src/components/ArchitectureCanvas.tsx` — direct manipulation, connect handles, group/proxy rendering, lock feedback, context requests, and keyboard dispatch.
- `src/components/canvas/CanvasRail.tsx` and `src/components/canvas/CanvasStatusBar.tsx` — group/lock/action status and enabled Phase 2A surfaces.
- `src/components/canvas/index.ts` — exports for the new UI modules.
- `src/views/Architecture.tsx` — command orchestration, dialog state, clipboard adapter, context actions, and removal of route-local System mutations.
- `src/lib/shortcuts.ts` — Phase 2A shortcut discoverability.
- `src/styles/tara-canvas.css`, `src/styles/views.css`, `src/styles/responsive.css` — context, preview, connection, group, proxy, and lock states.

---

### Task 1: Add and sanitize the persisted canvas workspace schema

**Files:**
- Modify: `src/lib/types.ts:19-105,264-290`
- Modify: `src/lib/tara-canvas.ts:1-70`
- Create: `src/lib/tara-canvas-workspace.ts`
- Create: `src/lib/tara-canvas-workspace.test.ts`
- Modify: `src/lib/tara-canvas-projection.ts:1-80`
- Modify: `src/lib/tara-canvas-projection.test.ts`

**Interfaces:**
- Consumes: `Project`, `Architecture`, `CanvasPosition`, `Viewport`.
- Produces: `CanvasObjectRef`, `CanvasWorkspaceState`, `CanvasVisualGroup`, `CanvasSavedView`, `readCanvasWorkspace(project)`, `ensureCanvasWorkspace(project)`, `systemCanvasArchitecture(project)`, `writeSystemLayout(project, entries)`.

- [ ] **Step 1: Write failing schema/default/compatibility tests**

Add tests that prove absent state is not written by reads, malformed entries are removed, legacy positions seed the rendered architecture, and a spatial write initializes workspace state while synchronizing legacy geometry:

```ts
it("reads an absent workspace without mutating a legacy project", () => {
  const project = makeProject({ architecture: architectureFixture() });
  const before = structuredClone(project);
  expect(readCanvasWorkspace(project)).toEqual(emptyCanvasWorkspace());
  expect(project).toEqual(before);
});

it("prefers valid System workspace geometry over legacy element positions", () => {
  const project = makeProject({
    architecture: architectureFixture(),
    canvasWorkspace: {
      schemaVersion: 1,
      layouts: { system: { "architectureElement:gateway": { x: 640, y: 320 } } },
      groups: [], collapsedGroupIds: [], lockedObjectKeys: [], savedViews: [],
    },
  });
  expect(systemCanvasArchitecture(project).elements[0].position).toEqual({ x: 640, y: 320 });
});

it("dual-writes a System move to workspace and legacy geometry", () => {
  const project = makeProject({ architecture: architectureFixture() });
  writeSystemLayout(project, { "architectureElement:gateway": { x: 720, y: 400 } });
  expect(project.canvasWorkspace?.layouts.system?.["architectureElement:gateway"]).toEqual({ x: 720, y: 400 });
  expect(project.architecture?.elements[0].position).toEqual({ x: 720, y: 400 });
});
```

- [ ] **Step 2: Run the focused tests and verify RED**

Run: `npm run test:run -- src/lib/tara-canvas-workspace.test.ts src/lib/tara-canvas-projection.test.ts`

Expected: FAIL because the persisted types and helpers do not exist.

- [ ] **Step 3: Add canonical persisted types to `types.ts`**

Use these exact public shapes, then import/re-export the canvas identity types from `tara-canvas.ts` so existing callers keep their import paths:

```ts
export type TaraCanvasLens = "system" | "assetsHarm" | "threats" | "attackPaths" | "riskTreatment";

export type CanvasObjectKind =
  | "architectureElement" | "dataFlow" | "trustBoundary"
  | "item" | "asset" | "securityProperty" | "damageScenario"
  | "hazardousEvent" | "safetyGoal" | "threatScenario"
  | "attackPath" | "attackStep" | "riskDecision"
  | "treatmentControl" | "testEvidence";

export interface CanvasObjectRef {
  kind: CanvasObjectKind;
  id: string;
  parentIds?: string[];
}

export interface CanvasLayoutRect {
  x: number;
  y: number;
  width?: number;
  height?: number;
}

export interface CanvasVisualGroup {
  id: string;
  lens: TaraCanvasLens;
  name: string;
  memberKeys: string[];
}

export interface CanvasLayerVisibility {
  elements: boolean;
  flows: boolean;
  trustBoundaries: boolean;
  analystGroups: boolean;
  labels: boolean;
  warnings: boolean;
}

export interface CanvasSavedView {
  id: string;
  name: string;
  lens: TaraCanvasLens;
  viewport: { x: number; y: number; k: number };
  layers: CanvasLayerVisibility;
  overlay: "none" | "risk" | "coverage";
  overlayLens: { stride: StrideCat | "all"; focus: "all" | "unacceptable" | "unmitigated" };
  collapsedGroupIds: string[];
  selected?: CanvasObjectRef;
}

export interface CanvasWorkspaceState {
  schemaVersion: 1;
  layouts: Partial<Record<TaraCanvasLens, Record<string, CanvasLayoutRect>>>;
  groups: CanvasVisualGroup[];
  collapsedGroupIds: string[];
  lockedObjectKeys: string[];
  savedViews: CanvasSavedView[];
}
```

Add `canvasWorkspace?: CanvasWorkspaceState` to `Project` immediately after `architecture?: Architecture`.

- [ ] **Step 4: Implement defensive workspace helpers**

Implement `emptyCanvasWorkspace`, `readCanvasWorkspace`, `ensureCanvasWorkspace`, `systemCanvasArchitecture`, and `writeSystemLayout`. Clone before applying workspace geometry, accept only finite coordinates, clamp scale through existing viewport helpers, deduplicate ids/keys, and remove group members that are not `architectureElement:*` keys.

The dual-write branch must use the object-key prefix rather than array order:

```ts
for (const [key, rect] of Object.entries(entries)) {
  workspace.layouts.system![key] = { ...rect };
  if (key.startsWith("architectureElement:")) {
    const id = key.slice("architectureElement:".length);
    const element = project.architecture?.elements.find((entry) => entry.id === id);
    if (element) element.position = { x: rect.x, y: rect.y };
  }
  if (key.startsWith("trustBoundary:")) {
    const id = key.slice("trustBoundary:".length);
    const boundary = project.architecture?.boundaries?.find((entry) => entry.id === id);
    if (boundary && rect.width !== undefined && rect.height !== undefined) {
      Object.assign(boundary, { x: rect.x, y: rect.y, width: rect.width, height: rect.height });
    }
  }
}
```

- [ ] **Step 5: Make System projection consume preferred geometry without mutation**

Change `projectSystemLens` to call `systemCanvasArchitecture(project)` and add a regression assertion that `project` remains byte-for-byte equal to its pre-projection clone.

- [ ] **Step 6: Run focused tests and verify GREEN**

Run: `npm run test:run -- src/lib/tara-canvas-workspace.test.ts src/lib/tara-canvas-projection.test.ts src/lib/tara-canvas.test.ts`

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/lib/types.ts src/lib/tara-canvas.ts src/lib/tara-canvas-workspace.ts src/lib/tara-canvas-workspace.test.ts src/lib/tara-canvas-projection.ts src/lib/tara-canvas-projection.test.ts
git commit -m "feat: add TARA Canvas workspace schema"
```

---

### Task 2: Build the typed System command lifecycle

**Files:**
- Create: `src/lib/tara-canvas-commands.ts`
- Create: `src/lib/tara-canvas-commands.test.ts`
- Create: `src/lib/tara-canvas-impact.ts` (shared impact types only; Task 4 adds discovery/application)
- Modify: `src/lib/tara-canvas-workspace.ts`

**Interfaces:**
- Consumes: canonical canvas types and workspace helpers from Task 1.
- Produces: `SystemCanvasCommand`, `CanvasCommandPlan`, `CanvasCommandExecution`, `prepareSystemCanvasCommand(project, command)`, `executeSystemCanvasCommand(project, command, acceptedImpactKey?)`.

- [ ] **Step 1: Write failing lifecycle and atomic CRUD tests**

Cover element/flow/boundary upsert, move-one, move-many, boundary replace, align/layout writes, stale refs, incompatible/self connections, and deterministic labels:

```ts
it("applies a move to a clone with one deterministic label", () => {
  const project = commandProject();
  const result = executeSystemCanvasCommand(project, {
    kind: "elements.move",
    positions: { gateway: { x: 640, y: 320 } },
  });
  expect(result.status).toBe("applied");
  if (result.status !== "applied") return;
  expect(result.label).toBe("Move architecture element");
  expect(result.project).not.toBe(project);
  expect(result.project.architecture?.elements[0].position).toEqual({ x: 640, y: 320 });
  expect(project).toEqual(commandProject());
});

it("rejects a flow whose target is missing without returning a project", () => {
  const result = prepareSystemCanvasCommand(commandProject(), {
    kind: "flow.upsert",
    flow: flowFixture({ targetId: "missing" }),
  });
  expect(result).toEqual(expect.objectContaining({ status: "rejected", reason: "Target element no longer exists." }));
});
```

- [ ] **Step 2: Run the focused test and verify RED**

Run: `npm run test:run -- src/lib/tara-canvas-commands.test.ts`

Expected: FAIL because the command module does not exist.

- [ ] **Step 3: Define the exact Phase 2A command and outcome unions**

```ts
export type SystemCanvasCommand =
  | { kind: "element.upsert"; element: ArchElement }
  | { kind: "flow.upsert"; flow: DataFlow }
  | { kind: "boundary.add"; boundary: TrustBoundaryRegion }
  | { kind: "boundary.rename"; id: string; name: string }
  | { kind: "boundary.replace-all"; boundaries: TrustBoundaryRegion[] }
  | { kind: "elements.move"; positions: Record<string, CanvasPosition> }
  | { kind: "selection.remove"; refs: CanvasObjectRef[] }
  | { kind: "selection.paste"; payload: CanvasPasteMaterialization }
  | { kind: "group.create"; group: CanvasVisualGroup }
  | { kind: "group.rename"; id: string; name: string }
  | { kind: "group.remove"; id: string }
  | { kind: "group.collapse"; id: string; collapsed: boolean }
  | { kind: "position.lock"; keys: string[]; locked: boolean };

export interface CanvasPasteMaterialization {
  elements: ArchElement[];
  flows: DataFlow[];
  positions: Record<string, CanvasPosition>;
}

export type CanvasCommandPlan =
  | { status: "ready"; command: SystemCanvasCommand; label: string; nextSelection: CanvasCommandSelection }
  | { status: "confirmation"; command: SystemCanvasCommand; label: string; nextSelection: CanvasCommandSelection; impact: CanvasRemovalImpact; impactKey: string }
  | { status: "rejected"; command: SystemCanvasCommand; reason: string };

export type CanvasCommandExecution =
  | Extract<CanvasCommandPlan, { status: "confirmation" | "rejected" }>
  | { status: "applied"; project: Project; label: string; nextSelection: CanvasCommandSelection; announcement: string };
```

Use `CanvasCommandSelection = { kind: "element" | "flow" | "boundary" | "group"; id: string } | { kind: "elements"; ids: string[] } | null`. In `tara-canvas-impact.ts`, define the closed `CanvasImpactCategory`, `CanvasImpactConsequence`, `CanvasImpactItem`, and `CanvasRemovalImpact` interfaces shown in Task 4 so the command outcome never uses `unknown`; Task 4 adds the discovery/fingerprint functions. Keep removal, paste, and group command cases present but return a targeted rejection until Tasks 4-6 add their algorithms; tests in this task exercise only canonical CRUD/move cases.

- [ ] **Step 4: Implement preparation and clone-before-apply execution**

Preparation must resolve every referenced id and validate finite geometry before returning `ready`. Execution calls preparation first, returns non-ready plans untouched, clones once, applies the normalized command to the clone, writes workspace geometry with `writeSystemLayout`, synchronizes trust membership once, and returns the clone.

Use an exhaustive `never` guard so new command kinds cannot silently fall through:

```ts
function assertNever(value: never): never {
  throw new Error(`Unhandled System canvas command: ${JSON.stringify(value)}`);
}
```

- [ ] **Step 5: Run focused tests and verify GREEN**

Run: `npm run test:run -- src/lib/tara-canvas-commands.test.ts src/lib/tara-canvas-workspace.test.ts`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/lib/tara-canvas-commands.ts src/lib/tara-canvas-commands.test.ts src/lib/tara-canvas-impact.ts src/lib/tara-canvas-workspace.ts
git commit -m "feat: add typed TARA Canvas commands"
```

---

### Task 3: Dispatch commands through the latest-project store choke point

**Files:**
- Modify: `src/lib/store.tsx:98-145,258-390,1220-1270,1388-1405`
- Modify: `src/lib/store.test.ts`

**Interfaces:**
- Consumes: `prepareSystemCanvasCommand` and `executeSystemCanvasCommand` from Task 2.
- Produces on `AppCtx`: `previewCanvasCommand(command)` and `executeCanvasCommand(command, acceptedImpactKey?)`.

- [ ] **Step 1: Write failing tests for ready, rejected, and confirmation outcomes**

Build a plain-object harness around a new exported `createCanvasCommandDispatcher` and assert that only an applied result calls `updateProject`:

```ts
it("does not touch analytical history when command execution is rejected", () => {
  let updates = 0;
  const dispatch = createCanvasCommandDispatcher({
    currentRef: { current: commandProject() },
    updateProject: () => { updates += 1; },
  });
  const result = dispatch.execute({ kind: "elements.move", positions: { missing: { x: 1, y: 2 } } });
  expect(result.status).toBe("rejected");
  expect(updates).toBe(0);
});

it("forwards one applied project and its exact label", () => {
  const calls: Array<{ label?: string; project: Project }> = [];
  const current = commandProject();
  const dispatch = createCanvasCommandDispatcher({
    currentRef: { current },
    updateProject: (fn, label) => calls.push({ label, project: fn(current) }),
  });
  expect(dispatch.execute({ kind: "elements.move", positions: { gateway: { x: 9, y: 10 } } }).status).toBe("applied");
  expect(calls).toHaveLength(1);
  expect(calls[0].label).toBe("Move architecture element");
});
```

- [ ] **Step 2: Run the focused store tests and verify RED**

Run: `npm run test:run -- src/lib/store.test.ts`

Expected: FAIL because `createCanvasCommandDispatcher` is missing.

- [ ] **Step 3: Implement the dispatcher using `currentRef.current`**

```ts
export function createCanvasCommandDispatcher(ports: {
  currentRef: { current: Project | null };
  updateProject: (fn: (project: Project) => Project, label?: string) => void;
}) {
  return {
    preview(command: SystemCanvasCommand): CanvasCommandPlan {
      const project = ports.currentRef.current;
      return project
        ? prepareSystemCanvasCommand(project, command)
        : { status: "rejected", command, reason: "No project is open." };
    },
    execute(command: SystemCanvasCommand, acceptedImpactKey?: string): CanvasCommandExecution {
      const project = ports.currentRef.current;
      if (!project) return { status: "rejected", command, reason: "No project is open." };
      const result = executeSystemCanvasCommand(project, command, acceptedImpactKey);
      if (result.status === "applied") ports.updateProject(() => result.project, result.label);
      return result;
    },
  };
}
```

Instantiate once in `AppProvider`, wrap its methods in stable callbacks, add them to `AppCtx`, and expose them through the provider value.

- [ ] **Step 4: Prove rejected and confirmation paths leave history flags unchanged**

Extend the real `createProjectMutators` harness: execute a rejected command, then assert `history.size() === 0`, `canUndo === false`, and no save was scheduled.

- [ ] **Step 5: Run store and command tests and verify GREEN**

Run: `npm run test:run -- src/lib/store.test.ts src/lib/tara-canvas-commands.test.ts`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/lib/store.tsx src/lib/store.test.ts
git commit -m "feat: dispatch TARA Canvas commands atomically"
```

---

### Task 4: Add dependency impact previews and safe removal

**Files:**
- Modify: `src/lib/tara-canvas-impact.ts`
- Create: `src/lib/tara-canvas-impact.test.ts`
- Modify: `src/lib/tara-canvas-commands.ts`
- Modify: `src/lib/tara-canvas-commands.test.ts`
- Modify: `src/lib/tara-canvas-workspace.ts`

**Interfaces:**
- Consumes: `Project`, `CanvasObjectRef`, saved views, groups, locks, governance baselines, and architecture-source metadata.
- Produces: `CanvasImpactCategory`, `CanvasImpactItem`, `CanvasRemovalImpact`, `removalImpact(project, refs)`, `impactKey(impact)`, `applySafeRemoval(project, refs)`.

- [ ] **Step 1: Write failing impact discovery tests**

Cover incident flows, boundary membership, groups, locks, saved-view selection, retained cross-domain architecture sources, protected baselines, deduplication, deterministic ordering, and leaf deletion:

```ts
it("classifies incident flows for removal and authored threats as retained unresolved", () => {
  const impact = removalImpact(projectWithArchitectureThreat(), [{ kind: "architectureElement", id: "gateway" }]);
  expect(impact.items).toEqual(expect.arrayContaining([
    expect.objectContaining({ category: "architecture", ref: { kind: "dataFlow", id: "diag" }, consequence: "remove" }),
    expect.objectContaining({ category: "threats", consequence: "retain-unresolved" }),
  ]));
});

it("changes the confirmation key when dependencies change", () => {
  const before = removalImpact(projectWithArchitectureThreat(), [gatewayRef]);
  const changed = projectWithArchitectureThreat();
  changed.architecture!.flows.push(flowFixture({ id: "new-flow" }));
  expect(impactKey(removalImpact(changed, [gatewayRef]))).not.toBe(impactKey(before));
});
```

- [ ] **Step 2: Run focused tests and verify RED**

Run: `npm run test:run -- src/lib/tara-canvas-impact.test.ts src/lib/tara-canvas-commands.test.ts`

Expected: FAIL because impact discovery/fingerprinting and removal execution are not implemented.

- [ ] **Step 3: Implement deterministic impact categories and fingerprints**

Use this closed category/consequence vocabulary:

```ts
export type CanvasImpactCategory = "architecture" | "assets" | "threats" | "attackPaths" | "treatment" | "evidence" | "savedViews" | "protectedHistory";
export type CanvasImpactConsequence = "remove" | "unlink" | "prune-presentation" | "retain-unresolved" | "retain-protected";

export interface CanvasImpactItem {
  category: CanvasImpactCategory;
  ref: CanvasObjectRef | { kind: "savedView" | "baseline"; id: string };
  label: string;
  consequence: CanvasImpactConsequence;
  detail: string;
}

export interface CanvasRemovalImpact {
  roots: CanvasObjectRef[];
  items: CanvasImpactItem[];
}
```

Sort by category order, consequence order, kind, then id. Build `impactKey` from the sorted semantic tuple with `JSON.stringify`; do not include labels that analysts may rename while the dialog is open.

- [ ] **Step 4: Implement safe removal and presentation pruning**

For elements, remove the element and incident flows. For flows, remove only the flow. For boundaries, remove geometry and strip the boundary name from element membership. Prune removed keys from layout, groups, locks, collapsed ids, and saved-view selections. Do not edit `ThreatScenario.architectureSource`, evidence, governance, baselines, or continuous assurance.

```ts
export function applySafeRemoval(project: Project, refs: CanvasObjectRef[]): void {
  const elementIds = new Set(refs.filter((ref) => ref.kind === "architectureElement").map((ref) => ref.id));
  const flowIds = new Set(refs.filter((ref) => ref.kind === "dataFlow").map((ref) => ref.id));
  const boundaryIds = new Set(refs.filter((ref) => ref.kind === "trustBoundary").map((ref) => ref.id));
  const removedBoundaryNames = new Set(project.architecture?.boundaries?.filter((entry) => boundaryIds.has(entry.id)).map((entry) => entry.name) ?? []);
  if (project.architecture) {
    project.architecture.elements = project.architecture.elements.filter((entry) => !elementIds.has(entry.id));
    project.architecture.flows = project.architecture.flows.filter((entry) => !flowIds.has(entry.id) && !elementIds.has(entry.sourceId) && !elementIds.has(entry.targetId));
    project.architecture.boundaries = project.architecture.boundaries?.filter((entry) => !boundaryIds.has(entry.id));
    project.architecture.elements.forEach((entry) => { entry.boundaries = entry.boundaries.filter((name) => !removedBoundaryNames.has(name)); });
  }
  pruneCanvasWorkspace(project);
}
```

- [ ] **Step 5: Wire confirmation into command preparation/execution**

`selection.remove` returns `ready` only when the impact has no item beyond the selected record itself. Otherwise return `confirmation`. Execution applies only when `acceptedImpactKey === plan.impactKey`; a changed impact returns the fresh `confirmation` outcome instead.

```ts
const plan = prepareSystemCanvasCommand(project, command);
if (plan.status !== "confirmation") return plan;
if (acceptedImpactKey !== plan.impactKey) return plan;
const next = structuredClone(project);
applySafeRemoval(next, command.refs);
return applied(next, plan.label, plan.nextSelection, `${command.refs.length} canvas object${command.refs.length === 1 ? "" : "s"} removed`);
```

- [ ] **Step 6: Run focused tests and verify GREEN**

Run: `npm run test:run -- src/lib/tara-canvas-impact.test.ts src/lib/tara-canvas-commands.test.ts src/lib/store.test.ts`

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/lib/tara-canvas-impact.ts src/lib/tara-canvas-impact.test.ts src/lib/tara-canvas-commands.ts src/lib/tara-canvas-commands.test.ts src/lib/tara-canvas-workspace.ts
git commit -m "feat: preview TARA Canvas removal impact"
```

---

### Task 5: Add versioned copy, duplicate, and paste commands

**Files:**
- Create: `src/lib/tara-canvas-clipboard.ts`
- Create: `src/lib/tara-canvas-clipboard.test.ts`
- Modify: `src/lib/tara-canvas-commands.ts`
- Modify: `src/lib/tara-canvas-commands.test.ts`

**Interfaces:**
- Consumes: System architecture, selected canvas refs, `uid`, world bounds, and `selection.paste` from Task 2.
- Produces: `CanvasClipboardPayloadV1`, `CanvasClipboardRead`, `copySystemSelection`, `encodeCanvasClipboard`, `parseCanvasClipboard`, `materializeCanvasPaste`.

- [ ] **Step 1: Write failing clipboard and id-remapping tests**

```ts
it("copies only flows whose two endpoints are copied", () => {
  const payload = copySystemSelection(clipboardProject(), [elementRef("a"), elementRef("b")]);
  expect(payload.elements.map(({ id }) => id)).toEqual(["a", "b"]);
  expect(payload.flows.map(({ id }) => id)).toEqual(["a-to-b"]);
});

it("materializes stable new ids and remaps both endpoints", () => {
  const ids = ["copy-a", "copy-b", "copy-flow"];
  const command = materializeCanvasPaste(clipboardProject(), payloadFixture(), { x: 400, y: 300 }, () => ids.shift()!);
  expect(command.payload.flows[0]).toEqual(expect.objectContaining({ sourceId: "copy-a", targetId: "copy-b", id: "copy-flow" }));
});

it("classifies arbitrary JSON as external without creating a command", () => {
  expect(parseCanvasClipboard('{"name":"not a canvas payload"}')).toEqual(expect.objectContaining({ kind: "external" }));
});
```

- [ ] **Step 2: Run focused tests and verify RED**

Run: `npm run test:run -- src/lib/tara-canvas-clipboard.test.ts src/lib/tara-canvas-commands.test.ts`

Expected: FAIL because the clipboard module is missing.

- [ ] **Step 3: Implement the versioned payload and parser**

```ts
export const CANVAS_CLIPBOARD_MIME = "application/x-oxtara-canvas+json";
export const CANVAS_CLIPBOARD_VERSION = 1;

export interface CanvasClipboardPayloadV1 {
  type: "oxtara-system-canvas";
  version: 1;
  sourceProjectId: string;
  elements: ArchElement[];
  flows: DataFlow[];
  origin: CanvasPosition;
}

export type CanvasClipboardRead =
  | { kind: "canvas"; payload: CanvasClipboardPayloadV1 }
  | { kind: "external"; text: string; format: "json" | "text" }
  | { kind: "invalid"; reason: string };
```

Validate every field structurally, reject unsupported versions, and never accept prototype-bearing values as records. Return external preview data for non-canvas text/JSON.

- [ ] **Step 4: Implement deterministic materialization**

Generate the complete id map once when the UI creates the command. Offset geometry by `32px` per duplicate/paste generation, preserve an externally referenced endpoint only when it resolves in the destination, drop any flow that cannot resolve both endpoints, and clamp positions to the existing 12,000-unit world.

```ts
const idBySource = new Map(payload.elements.map((element) => [element.id, newId("elm")]));
const elements = payload.elements.map((element) => ({
  ...structuredClone(element),
  id: idBySource.get(element.id)!,
  position: constrainCanvasPosition(offset(element.position ?? payload.origin, anchor, 32)),
}));
const flows = payload.flows.flatMap((flow) => {
  const sourceId = idBySource.get(flow.sourceId) ?? (destinationIds.has(flow.sourceId) ? flow.sourceId : undefined);
  const targetId = idBySource.get(flow.targetId) ?? (destinationIds.has(flow.targetId) ? flow.targetId : undefined);
  return sourceId && targetId ? [{ ...structuredClone(flow), id: newId("flow"), sourceId, targetId }] : [];
});
```

- [ ] **Step 5: Apply paste atomically in the command engine**

`selection.paste` inserts every normalized element and flow, writes layout geometry, and returns all new element ids as the multi-selection in one applied result. A payload with no insertable object is rejected before cloning.

```ts
next.architecture ??= { elements: [], flows: [] };
next.architecture.elements.push(...command.payload.elements);
next.architecture.flows.push(...command.payload.flows);
writeSystemLayout(next, command.payload.positions);
return applied(next, "Paste canvas objects", { kind: "elements", ids: command.payload.elements.map(({ id }) => id) }, `${command.payload.elements.length} canvas objects pasted`);
```

- [ ] **Step 6: Run focused tests and verify GREEN**

Run: `npm run test:run -- src/lib/tara-canvas-clipboard.test.ts src/lib/tara-canvas-commands.test.ts`

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/lib/tara-canvas-clipboard.ts src/lib/tara-canvas-clipboard.test.ts src/lib/tara-canvas-commands.ts src/lib/tara-canvas-commands.test.ts
git commit -m "feat: add TARA Canvas clipboard commands"
```

---

### Task 6: Add visual groups, collapse projection, and position locks

**Files:**
- Create: `src/lib/tara-canvas-groups.ts`
- Create: `src/lib/tara-canvas-groups.test.ts`
- Modify: `src/lib/tara-canvas-commands.ts`
- Modify: `src/lib/tara-canvas-commands.test.ts`
- Modify: `src/lib/tara-canvas-workspace.ts`
- Modify: `src/lib/tara-canvas.ts`

**Interfaces:**
- Consumes: workspace groups/collapsed ids/locked keys and preferred System architecture.
- Produces: `ResolvedCanvasGroup`, `ResolvedCanvasGroups`, `resolveCanvasGroups`, `groupRect`, `projectFlowThroughGroups`, `lockedSystemKeys`.

- [ ] **Step 1: Write failing group/lock behavior tests**

Cover exclusive membership, non-nesting, stale-member pruning, derived bounds, collapse proxies, internal-flow hiding, crossing-flow proxy endpoints, group movement, locked-member rejection, group lock expansion, and collapse while locked:

```ts
it("hides internal flows and redirects crossing endpoints through a collapsed proxy", () => {
  const resolved = resolveCanvasGroups(groupProject());
  expect(resolved.hiddenElementIds).toEqual(new Set(["a", "b"]));
  expect(resolved.hiddenFlowIds).toEqual(new Set(["internal"]));
  expect(projectFlowThroughGroups(flowFixture({ id: "crossing", sourceId: "a", targetId: "outside" }), resolved))
    .toEqual(expect.objectContaining({ sourceGroupId: "powertrain" }));
});

it("rejects movement when any requested element is position locked", () => {
  const plan = prepareSystemCanvasCommand(lockedProject(), {
    kind: "elements.move", positions: { a: { x: 10, y: 20 }, b: { x: 30, y: 40 } },
  });
  expect(plan).toEqual(expect.objectContaining({ status: "rejected", reason: "Unlock 1 position before moving this selection." }));
});
```

- [ ] **Step 2: Run focused tests and verify RED**

Run: `npm run test:run -- src/lib/tara-canvas-groups.test.ts src/lib/tara-canvas-commands.test.ts`

Expected: FAIL because group resolution and group/lock command cases are incomplete.

- [ ] **Step 3: Implement pure group geometry and collapse projection**

Use `NODE_WIDTH`, `NODE_HEIGHT`, and `24px` padding. Expanded groups use the bounding union of member node rectangles. Collapsed proxies use the group's top-left derived position with ordinary node dimensions. A flow with both endpoints in the same collapsed group hides; a flow with one hidden endpoint uses that group proxy center for rendering while keeping canonical endpoint ids unchanged.

```ts
const rect = unionRects(memberIds.map((id) => nodeRect(positions.get(id)!)));
const padded = { x: rect.x - 24, y: rect.y - 24, width: rect.width + 48, height: rect.height + 48 };
const proxy = { x: padded.x, y: padded.y, width: NODE_WIDTH, height: NODE_HEIGHT };
```

- [ ] **Step 4: Implement group commands**

`group.create` requires two or more existing, unlocked architecture-element keys, rejects members already in another group, and inserts a stable group record. `group.remove` removes only presentation grouping. Rename trims the name and rejects empty values. Collapse/expand updates only the project's default `collapsedGroupIds`.

```ts
case "group.create":
  ensureCanvasWorkspace(next).groups.push({ ...command.group, memberKeys: [...new Set(command.group.memberKeys)] });
  break;
case "group.remove":
  workspace.groups = workspace.groups.filter((group) => group.id !== command.id);
  workspace.collapsedGroupIds = workspace.collapsedGroupIds.filter((id) => id !== command.id);
  break;
case "group.collapse":
  workspace.collapsedGroupIds = command.collapsed
    ? [...new Set([...workspace.collapsedGroupIds, command.id])]
    : workspace.collapsedGroupIds.filter((id) => id !== command.id);
  break;
```

- [ ] **Step 5: Implement lock commands and enforce them in spatial preparation**

`position.lock` deduplicates keys and expands group keys supplied by UI into their member element keys before command creation. Movement, boundary replacement, group create/remove, and paste-overwrite preparation rejects affected locked keys. Property upsert and flow upsert remain valid.

```ts
case "position.lock": {
  const keys = new Set(workspace.lockedObjectKeys);
  command.keys.forEach((key) => command.locked ? keys.add(key) : keys.delete(key));
  workspace.lockedObjectKeys = [...keys].sort();
  break;
}
```

- [ ] **Step 6: Run focused tests and verify GREEN**

Run: `npm run test:run -- src/lib/tara-canvas-groups.test.ts src/lib/tara-canvas-commands.test.ts src/lib/tara-canvas-workspace.test.ts`

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/lib/tara-canvas-groups.ts src/lib/tara-canvas-groups.test.ts src/lib/tara-canvas-commands.ts src/lib/tara-canvas-commands.test.ts src/lib/tara-canvas-workspace.ts src/lib/tara-canvas.ts
git commit -m "feat: add TARA Canvas groups and position locks"
```

---

### Task 7: Build accessible command surfaces

**Files:**
- Create: `src/components/canvas/CanvasImpactPreview.tsx`
- Create: `src/components/canvas/CanvasImpactPreview.test.tsx`
- Create: `src/components/canvas/CanvasContextMenu.tsx`
- Create: `src/components/canvas/CanvasContextMenu.test.tsx`
- Create: `src/components/canvas/CanvasObjectPicker.tsx`
- Create: `src/components/canvas/CanvasObjectPicker.test.tsx`
- Create: `src/components/canvas/CanvasPastePreview.tsx`
- Create: `src/components/canvas/CanvasPastePreview.test.tsx`
- Modify: `src/components/canvas/index.ts`
- Modify: `src/styles/tara-canvas.css`
- Modify: `src/styles/responsive.css`

**Interfaces:**
- Consumes: command plans, impact items, canvas refs, `Modal`, and `OverlayListbox`.
- Produces: reusable presentational surfaces with no project mutation access.

- [ ] **Step 1: Write failing static-markup and pure keyboard tests**

Assert dialog names, grouped consequence counts, explicit cancel/confirm copy, unconditional live status, focus restoration through `Modal`, disabled menu items, roving Arrow/Home/End behavior, `Shift+F10` parity, and external paste's absence of an import action:

```tsx
it("states retained and removed consequences separately", () => {
  const markup = renderToStaticMarkup(<CanvasImpactPreview open plan={impactPlan()} onCancel={noop} onConfirm={noop} />);
  expect(markup).toContain('role="dialog"');
  expect(markup).toContain('aria-labelledby=');
  expect(markup).toContain("Removal impact");
  expect(markup).toContain("2 architecture records will be removed");
  expect(markup).toContain("1 threat reference will be retained and become unresolved");
  expect(markup).toContain("Confirm removal");
});

it("does not offer import for external JSON in Phase 2", () => {
  const markup = renderToStaticMarkup(<CanvasPastePreview open read={{ kind: "external", format: "json", text: "{}" }} onClose={noop} />);
  expect(markup).toContain("External JSON detected");
  expect(markup).not.toContain("Import");
});
```

- [ ] **Step 2: Run component tests and verify RED**

Run: `npm run test:run -- src/components/canvas/CanvasImpactPreview.test.tsx src/components/canvas/CanvasContextMenu.test.tsx src/components/canvas/CanvasObjectPicker.test.tsx src/components/canvas/CanvasPastePreview.test.tsx`

Expected: FAIL because the components do not exist.

- [ ] **Step 3: Implement impact and paste previews with existing `Modal`**

Render category sections from data, not hard-coded category presence. The confirm button includes the affected count, is the only destructive primary action, and invokes `onConfirm(plan.impactKey)`. External paste has only **Close** and explanatory copy pointing to the later import workflow.

```tsx
<Modal open={open} title="Removal impact" onClose={onCancel} footer={(
  <><Button variant="ghost" onClick={onCancel}>Cancel</Button><Button variant="danger" onClick={() => onConfirm(plan.impactKey)}>Confirm removal</Button></>
)}>
  {groupImpactItems(plan.impact.items).map((group) => <ImpactSection key={group.category} group={group} />)}
</Modal>
```

- [ ] **Step 4: Implement the context menu as a positioned menu surface**

Export and test `nextCanvasMenuIndex(items, current, key)`. On open, focus the first enabled item; ArrowUp/Down wrap, Home/End jump, Enter/Space select, Escape closes and restores focus. Use `role="menu"` and `role="menuitem"`; disabled items carry both native `disabled` and `aria-disabled`.

```tsx
<div ref={menuRef} role="menu" aria-label={label} className="tara-canvas-context-menu" style={{ left: point.x, top: point.y }}>
  {items.map((item, index) => <button key={item.id} role="menuitem" disabled={item.disabled} aria-disabled={item.disabled} tabIndex={index === activeIndex ? 0 : -1} onClick={() => selectCanvasMenuItem(item, onClose)}>{item.icon}{item.label}</button>)}
</div>
```

- [ ] **Step 5: Implement `CanvasObjectPicker` with `OverlayListbox`**

Accept already compatible targets, group them by object kind, keep focus in the query, and return exactly one `CanvasObjectRef`. The picker never computes compatibility itself.

```tsx
<Modal open={open} title="Connect to…" onClose={onClose}>
  <OverlayListbox items={targets} query={query} onQueryChange={setQuery} idOf={(target) => `canvas-target-${canvasObjectKey(target.ref)}`} groupOf={(target) => ({ key: target.ref.kind, label: target.kindLabel })} onSelect={(target) => onSelect(target.ref)} onClose={onClose} {...listboxCopy} />
</Modal>
```

- [ ] **Step 6: Add token-based styling and responsive containment**

Use existing surfaces, borders, elevation, status colors, radii, typography, and motion variables. Keep the context surface inside the viewport with `max-inline-size`/`max-block-size`; add only viewport-dependent media rules to `responsive.css`.

```css
.tara-canvas-context-menu { position: fixed; z-index: 220; min-width: 220px; max-width: min(320px, calc(100vw - 16px)); max-height: calc(100vh - 16px); overflow: auto; color: var(--text-primary); background: var(--surface-raised); border: 1px solid var(--border-strong); border-radius: var(--radius-lg); box-shadow: var(--elev-3); }
```

- [ ] **Step 7: Run component and style tests and verify GREEN**

Run: `npm run test:run -- src/components/canvas/CanvasImpactPreview.test.tsx src/components/canvas/CanvasContextMenu.test.tsx src/components/canvas/CanvasObjectPicker.test.tsx src/components/canvas/CanvasPastePreview.test.tsx src/components/ui/modal.test.tsx src/components/overlay/listbox.test.tsx`

Run: `npm run lint:styles`

Expected: PASS and `Styles OK.`

- [ ] **Step 8: Commit**

```bash
git add src/components/canvas src/styles/tara-canvas.css src/styles/responsive.css
git commit -m "feat: add TARA Canvas command surfaces"
```

---

### Task 8: Teach `ArchitectureCanvas` direct manipulation, groups, locks, and context requests

**Files:**
- Modify: `src/components/ArchitectureCanvas.tsx:59-130,348-1120`
- Modify: `src/components/ArchitectureCanvas.test.tsx`
- Modify: `src/styles/views.css:528-647`
- Modify: `src/styles/tara-canvas.css`

**Interfaces:**
- Consumes: `ResolvedCanvasGroups`, locked keys, typed commands, and accessible UI requests.
- Produces: `onCommand(command)`, `onRequest(request)`, and pointer/keyboard parity without owning project state.

- [ ] **Step 1: Write failing pure decision and rendered-markup tests**

Add exported pure helpers for canvas background actions, connection compatibility, lock-aware drag, and shortcut decisions. Assert connect handles appear on selected/focused nodes, locked nodes announce lock state and cannot begin geometry drag, expanded groups render boundaries, collapsed groups render one proxy and hide members/internal flows, crossing flows remain visible, and context requests carry world coordinates.

```ts
expect(canvasEditingKeyEffect({ key: "Delete", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false }, false))
  .toEqual({ kind: "remove" });
expect(canvasEditingKeyEffect({ key: "l", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false }, true))
  .toEqual({ kind: "toggle-lock" });
expect(canvasEditingKeyEffect({ key: "l", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false }, false))
  .toEqual({ kind: "none" });
expect(canvasEditingKeyEffect({ key: "a", metaKey: true, ctrlKey: false, shiftKey: false, altKey: false }, true))
  .toEqual({ kind: "select-all" });
expect(canvasEditingKeyEffect({ key: "f", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false }, true))
  .toEqual({ kind: "fit-selection" });
expect(canvasEditingKeyEffect({ key: "f", metaKey: false, ctrlKey: false, shiftKey: true, altKey: false }, true))
  .toEqual({ kind: "fit-model" });
```

- [ ] **Step 2: Run the focused canvas tests and verify RED**

Run: `npm run test:run -- src/components/ArchitectureCanvas.test.tsx`

Expected: FAIL because the new props, helpers, groups, and connection handles are absent.

- [ ] **Step 3: Replace mutation callbacks with command/request ports**

Add these props while retaining existing read-only Analyze-mode defaults:

```ts
onCommand?: (command: SystemCanvasCommand) => void;
onRequest?: (request: CanvasUiRequest) => void;
resolvedGroups?: ResolvedCanvasGroups;
lockedObjectKeys?: ReadonlySet<string>;
```

`CanvasUiRequest` is a closed union for `add-at`, `edit`, `connect-from`, `connect-pair`, `context`, and `paste-at`. Existing `onMove`, `onMoveMany`, `onLayout`, and `onBoundaries` are removed from the Design-mode call path only after equivalent command dispatch is covered.

```ts
export type CanvasUiRequest =
  | { kind: "add-at"; position: CanvasPosition }
  | { kind: "edit"; selection: Exclude<ArchitectureSelection, null> }
  | { kind: "connect-from"; sourceId: string }
  | { kind: "connect-pair"; sourceId: string; targetId: string }
  | { kind: "context"; selection: ArchitectureSelection; screen: CanvasPosition; world: CanvasPosition }
  | { kind: "paste-at"; position: CanvasPosition };
```

- [ ] **Step 4: Dispatch spatial commands from existing drag/nudge/layout paths**

Convert `Map` positions to plain records at the boundary. Do not dispatch during pointer-move previews; dispatch once on pointer-up. A locked target never starts a draft. Boundary replacement dispatches the full materialized boundary list once.

```ts
const commitMoves = (moves: Map<string, CanvasPosition>) => onCommand?.({ kind: "elements.move", positions: Object.fromEntries(moves) });
const commitBoundaries = (boundaries: TrustBoundaryRegion[]) => onCommand?.({ kind: "boundary.replace-all", boundaries });
```

- [ ] **Step 5: Add direct add and connect gestures**

Double-clicking/background placement emits world coordinates. Add real `<button>` connection handles with an accessible name. Keyboard activation emits `connect-from`; pointer drag highlights compatible node ids supplied by the parent and emits `connect-pair` only on a compatible target. Escape clears the draft and announces cancellation.

```tsx
<button type="button" className="architecture-connect-handle" aria-label={`Connect from ${element.name}`} onClick={(event) => { event.stopPropagation(); onRequest?.({ kind: "connect-from", sourceId: element.id }); }} />
```

- [ ] **Step 6: Render group boundaries/proxies and lock feedback**

Expanded analyst groups render behind nodes but above trust-zone fills. Collapsed proxies are focusable/selectable `group` items in the roving order. Hidden member nodes and internal flows do not render or remain in focus order. Crossing flows use projected proxy endpoints. Add a real icon from the existing library for lock state; do not draw one with CSS or inline SVG.

```tsx
{resolvedGroups.groups.map((group) => group.collapsed
  ? <button key={group.id} className="architecture-group-proxy" aria-label={`${group.name}, collapsed group, ${group.memberIds.length} elements`} onClick={() => onSelect({ kind: "group", id: group.id })}>{group.name}<small>{group.memberIds.length} elements</small></button>
  : <div key={group.id} className="architecture-analyst-group" style={rectStyle(group.rect)}><span>{group.name}</span></div>)}
```

- [ ] **Step 7: Add context and keyboard requests**

Right-click prevents the browser menu only inside the canvas and emits the selected target plus screen/world point. `Shift+F10` opens context actions for the focused object. Delete/Backspace, copy/paste/duplicate, group/ungroup, `Cmd/Ctrl+A` select all, `F` fit selection, `Shift+F` fit model, `L`, and bare `A` add dispatch or request their typed equivalents only when the canvas owns focus and no editable descendant owns the keystroke.

```ts
const effect = canvasEditingKeyEffect(event, interactive && !isTextEntryTarget(event.target));
if (effect.kind !== "none") event.preventDefault();
if (effect.kind === "context") onRequest?.({ kind: "context", selection: focusedSelection, screen: focusedScreenPoint, world: focusedWorldPoint });
if (effect.kind === "select-all") onMulti?.(visibleUnlockedElementIds);
```

- [ ] **Step 8: Run focused tests and verify GREEN**

Run: `npm run test:run -- src/components/ArchitectureCanvas.test.tsx src/lib/tara-canvas-groups.test.ts src/lib/tara-canvas-commands.test.ts`

Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add src/components/ArchitectureCanvas.tsx src/components/ArchitectureCanvas.test.tsx src/styles/views.css src/styles/tara-canvas.css
git commit -m "feat: add direct TARA Canvas manipulation"
```

---

### Task 9: Integrate the command deck and remove route-local System mutations

**Files:**
- Modify: `src/views/Architecture.tsx:447-1090`
- Modify: `src/views/Architecture.test.tsx`
- Modify: `src/components/canvas/CanvasRail.tsx`
- Modify: `src/components/canvas/CanvasStatusBar.tsx`
- Modify: `src/components/canvas/TaraCanvasWorkspace.test.tsx`
- Modify: `src/lib/shortcuts.ts:91-128`
- Modify: `src/lib/shortcuts.test.ts`
- Modify: `src/styles/tara-canvas.css`
- Modify: `src/styles/responsive.css`

**Interfaces:**
- Consumes: store command dispatcher, UI surfaces, clipboard helpers, group resolution, and `ArchitectureCanvas` ports.
- Produces: the complete Phase 2A analyst workflow and no direct nested System mutation in React.

- [ ] **Step 1: Write failing route-composition and shortcut tests**

Assert that route source imports the command dispatcher types/components, no longer declares `mutateArchitecture`, and wires Add/Connect/Remove/Copy/Paste/Group/Lock through one result handler. Extend shortcut-sheet expectations with the exact Phase 2A rows.

```ts
expect(architectureSource).not.toContain("const mutateArchitecture =");
expect(architectureSource).toContain("app.executeCanvasCommand");
expect(architectureSource).toContain("CanvasImpactPreview");
expect(architectureSource).toContain("CanvasContextMenu");
expect(SHORTCUTS).toEqual(expect.arrayContaining([
  expect.objectContaining({ id: "canvas-add", keys: "A" }),
  expect.objectContaining({ id: "canvas-context", keys: "Shift+F10" }),
  expect.objectContaining({ id: "canvas-lock", keys: "L" }),
  expect.objectContaining({ id: "canvas-select-all", keys: "⌘A" }),
  expect.objectContaining({ id: "canvas-fit-selection", keys: "F" }),
]));
```

- [ ] **Step 2: Run route and shortcut tests and verify RED**

Run: `npm run test:run -- src/views/Architecture.test.tsx src/lib/shortcuts.test.ts src/components/canvas/TaraCanvasWorkspace.test.tsx`

Expected: FAIL because route orchestration and discoverability are not wired.

- [ ] **Step 3: Add one command-result handler**

`runCanvasCommand(command, acceptedImpactKey?)` calls `app.executeCanvasCommand`. Applied results update selection/multi-selection and announce/toast once. Confirmation stores the fresh plan for `CanvasImpactPreview`. Rejections toast the supplied reason. Confirming calls the same handler with the returned key; it does not bypass the store.

```ts
const runCanvasCommand = (command: SystemCanvasCommand, acceptedImpactKey?: string) => {
  const result = app.executeCanvasCommand(command, acceptedImpactKey);
  if (result.status === "confirmation") { setPendingImpact(result); return; }
  if (result.status === "rejected") { app.toast(result.reason, "error"); return; }
  applyCanvasCommandSelection(result.nextSelection, setSelection, setMulti);
  setPendingImpact(null);
  app.toast(result.announcement, "success");
};
```

- [ ] **Step 4: Convert every System mutation path**

Replace `saveElement`, `saveFlow`, stencil add, move, move-many, layout, boundary add/rename/remove/resize, inspector delete, and bulk arrangement writes with typed commands. Keep threat insertion functions unchanged because they are explicitly outside the Phase 2A command union.

```ts
const saveElement = (element: ArchElement) => runCanvasCommand({ kind: "element.upsert", element });
const saveFlow = (flow: DataFlow) => runCanvasCommand({ kind: "flow.upsert", flow });
const removeSelection = (refs: CanvasObjectRef[]) => runCanvasCommand({ kind: "selection.remove", refs });
```

- [ ] **Step 5: Wire add/place/connect/context interactions**

Maintain transient `placement`, `connectDraft`, `contextMenu`, `pendingImpact`, and `externalPaste` state. The Add rail supports click-to-place and HTML drag data. Connection picker receives only compatible targets, then opens `FlowModal` prefilled with source/target. Saving the form dispatches `flow.upsert`.

```ts
const requestConnect = (sourceId: string, targetId?: string) => targetId
  ? setEditing({ mode: "flow", initial: newFlowDraft(sourceId, targetId) })
  : setConnectDraft({ sourceId });
```

- [ ] **Step 6: Wire clipboard and duplicate**

On copy, build and encode the versioned payload and retain an in-memory copy for the current session. On paste, prefer valid canvas MIME/text, otherwise show `CanvasPastePreview`. Materialize ids once before dispatch. Duplicate uses the same materialization with the current selection and a deterministic offset.

```ts
const duplicateSelection = () => {
  const payload = copySystemSelection(project, selectedCanvasRefs(selection, multi));
  runCanvasCommand(materializeCanvasPaste(project, payload, duplicateAnchor(payload), uid));
};
```

- [ ] **Step 7: Wire groups, collapse, locks, inspector, status, and rail**

Resolve visual groups from the current project, expose group actions in context/inspector, add group/lock counts to status copy, and show group rows in Outline. Search/saved-view tabs remain unavailable until Phase 2B. A group selection opens group identity/actions in the inspector without impersonating a trust boundary.

```tsx
<ArchitectureCanvas architecture={architecture} selected={selection} multi={multi} resolvedGroups={resolvedGroups} lockedObjectKeys={lockedKeys} onCommand={runCanvasCommand} onRequest={handleCanvasRequest} />
```

- [ ] **Step 8: Document every keyboard alternative**

Extend `CANVAS_DISPLAY_ONLY` with Add, Delete, Copy, Paste, Duplicate, Select all, Fit selection, Fit model, Group, Ungroup, Lock position, Context actions, and Cancel operation. Keep actual matching in the canvas component; do not add bare keys to the global `DEFS` table.

- [ ] **Step 9: Run the Phase 2A focused regression set and verify GREEN**

Run: `npm run test:run -- src/views/Architecture.test.tsx src/components/ArchitectureCanvas.test.tsx src/components/canvas/TaraCanvasWorkspace.test.tsx src/lib/tara-canvas-commands.test.ts src/lib/tara-canvas-impact.test.ts src/lib/tara-canvas-clipboard.test.ts src/lib/tara-canvas-groups.test.ts src/lib/store.test.ts src/lib/shortcuts.test.ts`

Run: `npm run lint:styles`

Expected: PASS and `Styles OK.`

- [ ] **Step 10: Commit**

```bash
git add src/views/Architecture.tsx src/views/Architecture.test.tsx src/components/canvas src/lib/shortcuts.ts src/lib/shortcuts.test.ts src/styles/tara-canvas.css src/styles/responsive.css
git commit -m "feat: complete TARA Canvas power editing"
```

---

### Task 10: Verify, package, visually inspect, commit, and push Phase 2A

**Files:**
- Modify: `design-qa.md`
- Create: `docs/superpowers/qa/2026-08-26-canvas-phase-2a/*`
- Modify only if a verification failure requires a scoped fix: Phase 2A implementation/test/style files

**Interfaces:**
- Consumes: complete Phase 2A implementation.
- Produces: a verified native checkpoint on `origin/main` and QA evidence for Phase 2B.

- [ ] **Step 1: Run the complete JavaScript suite**

Run: `npm run test:run`

Expected: every test file and test passes; record the final counts in the checkpoint notes.

- [ ] **Step 2: Run style and production build gates**

Run: `npm run lint:styles`

Expected: `Styles OK.`

Run: `npm run build`

Expected: TypeScript and Vite succeed. Existing documented chunk/import warnings may remain; new warnings must be fixed.

- [ ] **Step 3: Run Rust and native package gates**

Run: `cargo test --manifest-path src-tauri/Cargo.toml`

Expected: all Rust tests pass.

Run: `npm run tauri -- build`

Expected: `.app` and `.dmg` bundles are generated successfully.

- [ ] **Step 4: Validate the app bundle signature**

Run: `codesign --verify --deep --strict --verbose=2 src-tauri/target/release/bundle/macos/oxTARA.app`

Expected: valid on disk and satisfies its designated requirement under the existing ad-hoc signing setup.

- [ ] **Step 5: Perform manual interaction and accessibility QA**

Verify add by rail/placement/double-click/keyboard, connect by pointer and picker, incompatible-target feedback, leaf and impacted removal, stale-impact refresh, copy/paste/duplicate, external JSON preview, group/collapse/crossing flows, locks, context menu, every documented shortcut, focus restoration, undo/redo labels, autosave, focus mode, and Analyze mode regression.

- [ ] **Step 6: Perform combined visual QA**

Capture the selected Analyst Command Deck reference and the same native implementation viewport/state in one side-by-side comparison. Check spacing, hierarchy, clipping, group/proxy legibility, menu/dialog containment, focus rings, selected/locked states, and responsive behavior. Fix visible regressions and repeat the combined comparison.

Store evidence under `docs/superpowers/qa/2026-08-26-canvas-phase-2a/`. Update project-root `design-qa.md`; its final line must be exactly:

```text
final result: passed
```

- [ ] **Step 7: Re-run the complete gate after the last QA fix**

Repeat Steps 1-4 after any code/style change. Do not rely on pre-fix results.

- [ ] **Step 8: Commit the verified Phase 2A checkpoint**

```bash
git add design-qa.md docs/superpowers/qa/2026-08-26-canvas-phase-2a src
git commit -m "test: verify TARA Canvas Phase 2A"
```

If `git status --short` shows no remaining changes, do not create an empty commit.

- [ ] **Step 9: Push and prove synchronization**

Run: `git push origin main`

Run: `git status --short --branch`

Run: `git rev-parse HEAD`

Run: `git rev-parse origin/main`

Expected: clean `main...origin/main` with identical commit hashes. Stop before Phase 2B if any gate or synchronization check fails.
