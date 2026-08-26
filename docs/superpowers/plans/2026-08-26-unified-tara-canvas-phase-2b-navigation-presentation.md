# Unified TARA Canvas Phase 2B Navigation and Presentation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add System-only search/jump, separate canvas navigation history, keyboard-accessible minimap navigation, layer controls, and durable presentation-only saved views on top of the verified Phase 2A command foundation.

**Architecture:** Search, navigation history, view sanitation, and minimap geometry remain pure modules. The route owns transient presentation state and drives a controlled `ArchitectureCanvas` viewport; saved-view updates use a narrow store path that preserves saved views across analytical undo/redo while bypassing history, audit, recalculation, and analytical timestamps.

**Tech Stack:** React 19, TypeScript 5.8, Vitest 3, existing CSS token system, Vite 7, Tauri 2/Rust

**Spec:** `docs/superpowers/specs/2026-08-26-unified-tara-canvas-phase-2-design.md`

**Prerequisite:** `docs/superpowers/plans/2026-08-26-unified-tara-canvas-phase-2a-power-editing.md` is complete, verified, committed, and pushed.

## Global Constraints

- Begin only from the clean, pushed Phase 2A checkpoint on the user-authorized `main` branch.
- Implement only System search in Phase 2B; every result still carries `lens: "system"` for Phase 3 compatibility.
- Search must index System objects even when hidden by a layer or collapsed group, then reveal and frame the chosen object.
- Search jumps, fit commands, minimap jumps, and saved-view application use local navigation history, never analytical undo/redo.
- Applying a saved view installs transient presentation state and does not overwrite the project's default collapsed-group state.
- Only explicit **Update saved view** writes current transient presentation into a named view.
- Saved-view create/rename/update/duplicate/remove must persist durably without analytical history, governance audit, risk/calculated-state invalidation, baseline mutation, or analytical `updatedAt` changes.
- Analytical undo/redo must preserve the latest saved-view list exactly.
- Add no runtime or development dependency. Reuse the Phase 2A command deck, `Modal`, `OverlayListbox`, viewport helpers, icons, and tokens.
- Do not duplicate the canvas DOM inside the minimap; render simplified geometry only.
- Every minimap pointer operation has keyboard-equivalent search, fit, or focused-minimap behavior.
- Follow red-green-refactor and commit after every task.
- Keep all media queries in `src/styles/responsive.css`, which remains imported last.
- Finish Phase 2B and final integrated Phase 2 with the full JavaScript suite, style lint, frontend build, Rust tests, native package, bundle validation, accessibility/manual QA, combined visual QA, commit, and push to `origin/main`.

---

## File Structure

### New pure modules

- `src/lib/tara-canvas-search.ts` — System index construction, deterministic fuzzy ranking, result grouping metadata, reveal requirements, and target framing.
- `src/lib/tara-canvas-navigation.ts` — bounded local back/forward history for transient presentation states.
- `src/lib/tara-canvas-minimap.ts` — world-to-minimap transforms, viewport rectangle projection, click/drag/keyboard pan calculations.

### New UI modules

- `src/components/canvas/CanvasSearchDialog.tsx` — local System search using the shared accessible listbox.
- `src/components/canvas/CanvasMinimap.tsx` — simplified geometry, viewport rectangle, pointer drag, and focused keyboard navigation.
- `src/components/canvas/CanvasSavedViewsPanel.tsx` — saved-view lifecycle and explicit update semantics.
- `src/components/canvas/CanvasSavedViewSelector.tsx` — compact command-bar apply selector.

### Existing files changed

- `src/lib/types.ts` and `src/lib/tara-canvas-workspace.ts` — saved-view and layer sanitation helpers from the Phase 2A schema.
- `src/lib/tara-canvas.ts` — preference parsing for layer visibility and minimap state.
- `src/lib/store.tsx` — narrow saved-view persistence and undo/redo preservation.
- `src/lib/canvas-viewport.ts` — controlled framing helpers shared by search/saved views.
- `src/components/ArchitectureCanvas.tsx` — controlled viewport option, layer visibility, minimap composition, and presentation callbacks.
- `src/components/canvas/CanvasCommandBar.tsx`, `CanvasRail.tsx`, `CanvasStatusBar.tsx`, `TaraCanvasWorkspace.tsx`, and `index.ts` — Phase 2B surfaces.
- `src/views/Architecture.tsx` — presentation controller, capture-phase canvas search shortcut, reveal/jump, navigation history, layers, minimap, and saved views.
- `src/lib/shortcuts.ts` — Phase 2B discoverability.
- `src/styles/tara-canvas.css`, `src/styles/views.css`, and `src/styles/responsive.css` — search, minimap, layers, saved views, navigation controls, and responsive layout.

---

### Task 1: Build the System-only search index and framing contract

**Files:**
- Create: `src/lib/tara-canvas-search.ts`
- Create: `src/lib/tara-canvas-search.test.ts`
- Modify: `src/lib/canvas-viewport.ts`
- Modify: `src/lib/canvas-viewport.test.ts`
- Modify: `src/lib/tara-canvas-projection.ts`

**Interfaces:**
- Consumes: `projectSystemLens`, `validateArchitecture`, preferred workspace geometry, resolved groups, `fuzzyRank`, and viewport bounds.
- Produces: `CanvasSearchHit`, `collectSystemCanvasHits`, `rankSystemCanvasHits`, `revealForCanvasHit`, `frameCanvasRect`.

- [ ] **Step 1: Write failing index, rank, reveal, and framing tests**

Cover elements, flows, trust zones, name/id/kind/protocol/security text, warning severity, hidden-layer results, collapsed-member reveal, label-before-context ranking, stable empty-query order, and world-bounded framing:

```ts
it("indexes hidden System records but never emits another lens", () => {
  const hits = collectSystemCanvasHits(searchProject(), validateArchitecture(searchProject().architecture!));
  expect(hits.map(({ ref }) => ref.kind)).toEqual(expect.arrayContaining(["architectureElement", "dataFlow", "trustBoundary"]));
  expect(new Set(hits.map(({ lens }) => lens))).toEqual(new Set(["system"]));
});

it("reveals a hidden layer and expands a containing visual group", () => {
  const reveal = revealForCanvasHit(elementHit("gateway"), {
    layers: { ...DEFAULT_CANVAS_LAYERS, elements: false },
    containingGroupId: "powertrain",
  });
  expect(reveal).toEqual({ layer: "elements", expandGroupIds: ["powertrain"] });
});

it("frames a target with padding inside the bounded world", () => {
  expect(frameCanvasRect({ x: 1000, y: 600, width: 156, height: 76 }, { width: 900, height: 600 }))
    .toEqual(expect.objectContaining({ k: expect.any(Number) }));
});
```

- [ ] **Step 2: Run focused tests and verify RED**

Run: `npm run test:run -- src/lib/tara-canvas-search.test.ts src/lib/canvas-viewport.test.ts`

Expected: FAIL because the System search module and framing helper do not exist.

- [ ] **Step 3: Define the search contract**

```ts
export type CanvasSearchKind = "architectureElement" | "dataFlow" | "trustBoundary";

export interface CanvasSearchHit {
  ref: CanvasObjectRef;
  lens: "system";
  kind: CanvasSearchKind;
  label: string;
  context: string;
  searchText: string;
  validation: "none" | "info" | "warning" | "error";
  rect: { x: number; y: number; width: number; height: number };
}
```

Use the projection's stable object references. Element `searchText` includes id, kind label, description, linked asset id, boundary names, and true security-profile keys. Flow text includes id, endpoints, protocol, description, boundary/authentication state, and true security-profile keys. Boundary text includes id and name.

- [ ] **Step 4: Implement deterministic collection and two-tier ranking**

Follow existing `rankSearchHits`: label matches first, then remaining `label + context + searchText` matches. Preserve projection order for an empty query and never traverse non-System domain trees.

```ts
export function rankSystemCanvasHits(hits: CanvasSearchHit[], query: string): CanvasSearchHit[] {
  const byLabel = fuzzyRank(query, hits, (hit) => hit.label);
  const seen = new Set(byLabel);
  return [...byLabel, ...fuzzyRank(query, hits, (hit) => `${hit.label} ${hit.context} ${hit.searchText}`).filter((hit) => !seen.has(hit))];
}
```

- [ ] **Step 5: Implement reveal and framing helpers**

`revealForCanvasHit` returns the required layer plus the containing collapsed group id, if any. `frameCanvasRect` delegates to existing bounded fit/zoom math with `48px` screen padding, never exceeds `MAX_SCALE`, and returns a `Viewport` without mutating current state.

```ts
export function revealForCanvasHit(hit: CanvasSearchHit, context: CanvasRevealContext): CanvasReveal {
  const layer = hit.kind === "architectureElement" ? "elements" : hit.kind === "dataFlow" ? "flows" : "trustBoundaries";
  return { layer, expandGroupIds: context.containingGroupId ? [context.containingGroupId] : [] };
}

export const frameCanvasRect = (rect: Rect, frame: { width: number; height: number }): Viewport =>
  fitViewport(rect, frame.width, frame.height, 48);
```

- [ ] **Step 6: Run focused tests and verify GREEN**

Run: `npm run test:run -- src/lib/tara-canvas-search.test.ts src/lib/canvas-viewport.test.ts src/lib/tara-canvas-projection.test.ts`

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/lib/tara-canvas-search.ts src/lib/tara-canvas-search.test.ts src/lib/canvas-viewport.ts src/lib/canvas-viewport.test.ts src/lib/tara-canvas-projection.ts
git commit -m "feat: index and frame System canvas objects"
```

---

### Task 2: Add accessible local canvas search

**Files:**
- Create: `src/components/canvas/CanvasSearchDialog.tsx`
- Create: `src/components/canvas/CanvasSearchDialog.test.tsx`
- Modify: `src/components/canvas/index.ts`
- Modify: `src/styles/tara-canvas.css`
- Modify: `src/styles/responsive.css`

**Interfaces:**
- Consumes: pre-collected `CanvasSearchHit[]`, `rankSystemCanvasHits`, `Modal`, and `OverlayListbox`.
- Produces: `CanvasSearchDialog({ open, hits, onSelect, onClose })` with no project/store access.

- [ ] **Step 1: Write failing markup and selection tests**

```tsx
it("groups results by System object kind and identifies the lens", () => {
  const markup = renderToStaticMarkup(<CanvasSearchDialog open hits={searchHits()} onSelect={noop} onClose={noop} />);
  expect(markup).toContain('role="dialog"');
  expect(markup).toContain('aria-labelledby=');
  expect(markup).toContain("Search or jump in System canvas");
  expect(markup).toContain('aria-label="Architecture elements"');
  expect(markup).toContain('aria-label="Data flows"');
  expect(markup).toContain("System");
});

it("renders an always-mounted result-count live region", () => {
  const markup = renderToStaticMarkup(<CanvasSearchDialog open hits={[]} onSelect={noop} onClose={noop} />);
  expect(markup).toContain('role="status"');
  expect(markup).toContain("No matching System objects");
});
```

- [ ] **Step 2: Run the focused component test and verify RED**

Run: `npm run test:run -- src/components/canvas/CanvasSearchDialog.test.tsx`

Expected: FAIL because the component does not exist.

- [ ] **Step 3: Implement the dialog with shared listbox semantics**

Memoize ranking on `hits` and `query`, use stable option ids derived from `canvasObjectKey(hit.ref)`, group with these labels: **Architecture elements**, **Data flows**, **Trust boundaries**, and render label/context plus a validation badge when severity is not `none`.

```tsx
<Modal open={open} title="Search or jump in System canvas" onClose={onClose} width={720}>
  <OverlayListbox items={ranked} query={query} onQueryChange={setQuery} placeholder="Search name, id, protocol, security, warning…" listboxId="canvas-search-results" listboxLabel="System canvas search results" emptyMessage="No matching System objects" idOf={(hit) => `canvas-search-${canvasObjectKey(hit.ref)}`} groupOf={(hit) => ({ key: hit.kind, label: SEARCH_KIND_LABELS[hit.kind] })} onSelect={onSelect} onClose={onClose} optionClassName={() => "tara-canvas-search-option"} renderOption={renderCanvasSearchHit} />
</Modal>
```

- [ ] **Step 4: Add contained responsive styling**

Keep the dialog within the native window, allow result scrolling, retain visible focus/active states, and use only existing tokens/status colors.

```css
.tara-canvas-search-option { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--space-2); }
.tara-canvas-search-option .context { overflow: hidden; color: var(--text-tertiary); text-overflow: ellipsis; white-space: nowrap; }
```

- [ ] **Step 5: Run component/shared accessibility tests and verify GREEN**

Run: `npm run test:run -- src/components/canvas/CanvasSearchDialog.test.tsx src/components/overlay/listbox.test.tsx src/components/ui/modal.test.tsx`

Run: `npm run lint:styles`

Expected: PASS and `Styles OK.`

- [ ] **Step 6: Commit**

```bash
git add src/components/canvas/CanvasSearchDialog.tsx src/components/canvas/CanvasSearchDialog.test.tsx src/components/canvas/index.ts src/styles/tara-canvas.css src/styles/responsive.css
git commit -m "feat: add System canvas search dialog"
```

---

### Task 3: Add bounded canvas navigation history and controlled framing

**Files:**
- Create: `src/lib/tara-canvas-navigation.ts`
- Create: `src/lib/tara-canvas-navigation.test.ts`
- Modify: `src/components/ArchitectureCanvas.tsx`
- Modify: `src/components/ArchitectureCanvas.test.tsx`
- Modify: `src/lib/tara-canvas.ts`
- Modify: `src/lib/tara-canvas.test.ts`

**Interfaces:**
- Consumes: `Viewport`, `CanvasLayerVisibility`, overlay state, collapsed override, and canvas selection.
- Produces: `CanvasPresentationState`, `createCanvasNavigationHistory(limit?)`, controlled `viewport` support, and frame-size reporting.

- [ ] **Step 1: Write failing history tests**

```ts
it("moves backward and forward without altering analytical state", () => {
  const history = createCanvasNavigationHistory(3);
  history.push(presentation("a"));
  history.push(presentation("b"));
  expect(history.back(presentation("c"))?.selection?.id).toBe("b");
  expect(history.forward(presentation("b"))?.selection?.id).toBe("c");
});

it("deduplicates identical consecutive presentation states", () => {
  const history = createCanvasNavigationHistory();
  history.push(presentation("a"));
  history.push(structuredClone(presentation("a")));
  expect(history.size()).toBe(1);
});
```

- [ ] **Step 2: Write failing controlled-viewport canvas tests**

Render `ArchitectureCanvas` with `viewport={{ x: 80, y: 40, k: 1.2 }}` and an inconsistent `initialViewport`; assert the controlled viewport wins. Source-level wiring must show pan/zoom routes through `onViewportChange` and does not mutate uncontrolled state when `viewport` is supplied.

- [ ] **Step 3: Run focused tests and verify RED**

Run: `npm run test:run -- src/lib/tara-canvas-navigation.test.ts src/components/ArchitectureCanvas.test.tsx src/lib/tara-canvas.test.ts`

Expected: FAIL because navigation history and controlled viewport are absent.

- [ ] **Step 4: Implement the presentation snapshot and history API**

```ts
export interface CanvasPresentationState {
  lens: TaraCanvasLens;
  viewport: Viewport;
  layers: CanvasLayerVisibility;
  overlay: OverlayMode;
  overlayLens: OverlayLens;
  collapsedGroupIds: string[];
  selection: CanvasCommandSelection;
}

export interface CanvasNavigationHistory {
  push(state: CanvasPresentationState): void;
  back(current: CanvasPresentationState): CanvasPresentationState | undefined;
  forward(current: CanvasPresentationState): CanvasPresentationState | undefined;
  canBack(): boolean;
  canForward(): boolean;
  clear(): void;
  size(): number;
}
```

Clone on push/return, clear forward on new push, bound both stacks, and compare canonical JSON with sorted collapsed ids.

- [ ] **Step 5: Add controlled/uncontrolled viewport support**

Add optional `viewport?: Viewport` and `onFrameSizeChange?: ({ width, height }) => void`. Use `effectiveViewport = viewport ?? internalViewport`; every viewport action calls one `commitViewport(next)` that updates internal state only when uncontrolled and always calls `onViewportChange?.(next)`.

```ts
const controlled = viewport !== undefined;
const effectiveViewport = viewport ?? internalViewport;
const commitViewport = useCallback((next: Viewport) => {
  if (!controlled) setInternalViewport(next);
  onViewportChange?.(next);
}, [controlled, onViewportChange]);
```

- [ ] **Step 6: Extend local preference parsing defensively**

Add `layers` and `minimapOpen` to `CanvasWorkspacePreferences`, default all layers to true and minimap open, and accept old stored JSON by filling missing new fields rather than rejecting the whole preference object.

```ts
const DEFAULT_LAYERS: CanvasLayerVisibility = { elements: true, flows: true, trustBoundaries: true, analystGroups: true, labels: true, warnings: true };
return { ...legacyFields, layers: parseLayers(value.layers) ?? { ...DEFAULT_LAYERS }, minimapOpen: typeof value.minimapOpen === "boolean" ? value.minimapOpen : true };
```

- [ ] **Step 7: Run focused tests and verify GREEN**

Run: `npm run test:run -- src/lib/tara-canvas-navigation.test.ts src/components/ArchitectureCanvas.test.tsx src/lib/tara-canvas.test.ts`

Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add src/lib/tara-canvas-navigation.ts src/lib/tara-canvas-navigation.test.ts src/components/ArchitectureCanvas.tsx src/components/ArchitectureCanvas.test.tsx src/lib/tara-canvas.ts src/lib/tara-canvas.test.ts
git commit -m "feat: add canvas navigation history"
```

---

### Task 4: Add the simplified, keyboard-accessible minimap

**Files:**
- Create: `src/lib/tara-canvas-minimap.ts`
- Create: `src/lib/tara-canvas-minimap.test.ts`
- Create: `src/components/canvas/CanvasMinimap.tsx`
- Create: `src/components/canvas/CanvasMinimap.test.tsx`
- Modify: `src/components/ArchitectureCanvas.tsx`
- Modify: `src/components/ArchitectureCanvas.test.tsx`
- Modify: `src/components/canvas/index.ts`
- Modify: `src/styles/tara-canvas.css`
- Modify: `src/styles/responsive.css`

**Interfaces:**
- Consumes: visible projection geometry, world size, frame size, current viewport, and collapsed proxies.
- Produces: `MinimapGeometry`, `projectMinimap`, `viewportFromMinimapPoint`, `panViewportFromMinimapKey`, and `CanvasMinimap`.

- [ ] **Step 1: Write failing minimap math tests**

Cover aspect-preserving scale, world-to-map rects, viewport rectangle, clamped click/drag navigation, Arrow keys, Shift+Arrow acceleration, and Home fit intent:

```ts
it("projects the visible world and viewport into minimap coordinates", () => {
  const geometry = projectMinimap(minimapFixture());
  expect(geometry.nodes[0]).toEqual(expect.objectContaining({ x: expect.any(Number), width: expect.any(Number) }));
  expect(geometry.viewport.width).toBeGreaterThan(0);
  expect(geometry.viewport.x).toBeGreaterThanOrEqual(0);
});

expect(minimapKeyEffect("ArrowRight", false)).toEqual({ kind: "pan", dx: 48, dy: 0 });
expect(minimapKeyEffect("ArrowRight", true)).toEqual({ kind: "pan", dx: 160, dy: 0 });
expect(minimapKeyEffect("Home", false)).toEqual({ kind: "fit" });
```

- [ ] **Step 2: Write failing component markup tests**

Assert one focusable minimap group, an accessible name/instructions, simplified div geometry rather than duplicated canvas buttons, current viewport text for assistive technology, and hidden-layer omission.

- [ ] **Step 3: Run focused tests and verify RED**

Run: `npm run test:run -- src/lib/tara-canvas-minimap.test.ts src/components/canvas/CanvasMinimap.test.tsx src/components/ArchitectureCanvas.test.tsx`

Expected: FAIL because minimap modules are missing.

- [ ] **Step 4: Implement pure transforms**

Use a fixed logical map size of `176 × 112`, `8px` inner padding, one uniform scale, and centered letterboxing. The viewport rectangle derives world coordinates from `screenToWorld`; clamp it to the map bounds. Do not read DOM from the pure module.

```ts
const scale = Math.min((176 - 16) / world.width, (112 - 16) / world.height);
const offsetX = (176 - world.width * scale) / 2;
const offsetY = (112 - world.height * scale) / 2;
const mapRect = (rect: Rect): Rect => ({ x: offsetX + rect.x * scale, y: offsetY + rect.y * scale, width: rect.width * scale, height: rect.height * scale });
```

- [ ] **Step 5: Implement `CanvasMinimap`**

Render simplified rectangles/lines/group proxies from data. Pointer down on the viewport begins drag; pointer down elsewhere jumps once. Focused Arrow keys pan and Home calls `onFit`. Emit `onNavigate(viewport, "minimap")` only after clamping through viewport helpers.

```tsx
<div className="tara-canvas-minimap" role="group" aria-label="Canvas minimap" aria-describedby={instructionsId} tabIndex={0} onKeyDown={onMinimapKeyDown} onPointerDown={onMinimapPointerDown}>
  <span id={instructionsId} className="sr-only">Use arrow keys to pan the canvas. Press Home to fit the model.</span>
  {geometry.nodes.map((node) => <span key={node.key} className="tara-canvas-minimap-node" style={rectStyle(node.rect)} aria-hidden />)}
  <span className="tara-canvas-minimap-viewport" style={rectStyle(geometry.viewport)} aria-hidden />
</div>
```

- [ ] **Step 6: Compose the minimap inside `ArchitectureCanvas`**

Pass the canvas's already-computed positions, visible flows, resolved groups, world, frame size, and effective viewport. Do not query or clone `.architecture-world`. Respect `showMinimap` and layer visibility.

```tsx
{showMinimap ? <CanvasMinimap geometry={minimapGeometry} viewport={effectiveViewport} onNavigate={commitViewport} onFit={fitModel} /> : null}
```

- [ ] **Step 7: Run focused tests and verify GREEN**

Run: `npm run test:run -- src/lib/tara-canvas-minimap.test.ts src/components/canvas/CanvasMinimap.test.tsx src/components/ArchitectureCanvas.test.tsx`

Run: `npm run lint:styles`

Expected: PASS and `Styles OK.`

- [ ] **Step 8: Commit**

```bash
git add src/lib/tara-canvas-minimap.ts src/lib/tara-canvas-minimap.test.ts src/components/canvas/CanvasMinimap.tsx src/components/canvas/CanvasMinimap.test.tsx src/components/ArchitectureCanvas.tsx src/components/ArchitectureCanvas.test.tsx src/components/canvas/index.ts src/styles/tara-canvas.css src/styles/responsive.css
git commit -m "feat: add TARA Canvas minimap navigation"
```

---

### Task 5: Add narrow saved-view persistence that survives analytical undo/redo

**Files:**
- Modify: `src/lib/tara-canvas-workspace.ts`
- Modify: `src/lib/tara-canvas-workspace.test.ts`
- Modify: `src/lib/store.tsx:286-390,408-430,1220-1270,1388-1405`
- Modify: `src/lib/store.test.ts`

**Interfaces:**
- Consumes: `CanvasSavedView`, workspace sanitation, `currentRef`, `applyCurrent`, and `scheduleSave`.
- Produces: `sanitizeCanvasSavedViews`, `commitCanvasSavedViewsVia`, and `AppCtx.updateCanvasSavedViews(transform)`.

- [ ] **Step 1: Write failing sanitation and narrow-mutation tests**

Cover invalid viewport/name/id removal, duplicate-id removal, missing selected refs/group ids, preservation of valid future-lens views, no `updatedAt` change, no history/save-label change, one durable save, protected state identity preservation, and inability to modify non-view workspace fields.

```ts
it("persists only saved views without changing analytical updatedAt", () => {
  const previous = projectWithWorkspace();
  const applied: Project[] = [];
  const saved: Project[] = [];
  commitCanvasSavedViewsVia({
    currentRef: { current: previous },
    applyCurrent: (next) => applied.push(next),
    scheduleSave: (next) => saved.push(next),
  }, () => [savedView("review")]);
  expect(applied[0].updatedAt).toBe(previous.updatedAt);
  expect(applied[0].canvasWorkspace?.groups).toEqual(previous.canvasWorkspace?.groups);
  expect(saved).toHaveLength(1);
});
```

- [ ] **Step 2: Write failing undo/redo preservation tests**

Sequence: analytical edit → saved-view update → undo → redo. Assert the latest saved-view list survives both analytical operations unchanged while layout/domain state moves backward/forward.

- [ ] **Step 3: Run focused tests and verify RED**

Run: `npm run test:run -- src/lib/tara-canvas-workspace.test.ts src/lib/store.test.ts`

Expected: FAIL because saved-view commit and history preservation are absent.

- [ ] **Step 4: Implement the narrow saved-view commit**

```ts
export function commitCanvasSavedViewsVia(
  ports: Pick<ProjectMutationPorts, "currentRef" | "applyCurrent" | "scheduleSave">,
  transform: (views: CanvasSavedView[]) => CanvasSavedView[],
): void {
  const previous = ports.currentRef.current;
  if (!previous) return;
  const next = structuredClone(previous);
  const workspace = ensureCanvasWorkspace(next);
  workspace.savedViews = sanitizeCanvasSavedViews(next, transform(structuredClone(workspace.savedViews)));
  next.updatedAt = previous.updatedAt;
  if (previous.governance) next.governance = previous.governance;
  if (previous.continuousAssurance) next.continuousAssurance = previous.continuousAssurance;
  ports.applyCurrent(next);
  ports.scheduleSave(next);
}
```

The transform receives only saved views; it cannot modify layout, groups, collapsed defaults, locks, domain records, or notes.

- [ ] **Step 5: Preserve current saved views through analytical history**

In `analysisSnapshot`, clear only `snapshot.canvasWorkspace.savedViews`. In `restoreWithProtectedState`, copy the current project's saved-view list into the restored workspace after restoring analytical state. Preserve an empty current list as empty; never fall back to the snapshot's old list.

```ts
function analysisSnapshot(project: Project): Project {
  const snapshot = structuredClone(project);
  delete snapshot.governance;
  delete snapshot.continuousAssurance;
  if (snapshot.canvasWorkspace) snapshot.canvasWorkspace.savedViews = [];
  return snapshot;
}

function preserveSavedViews(restored: Project, current: Project | null): Project {
  const views = structuredClone(current?.canvasWorkspace?.savedViews ?? []);
  if (views.length || restored.canvasWorkspace) ensureCanvasWorkspace(restored).savedViews = views;
  return restored;
}
```

- [ ] **Step 6: Expose the stable provider callback**

Add `updateCanvasSavedViews` to `AppCtx`, implement it with `commitCanvasSavedViewsVia({ currentRef, applyCurrent, scheduleSave }, transform)`, and include it in the provider value. Do not call `syncHistoryFlags`.

```ts
const updateCanvasSavedViews = useCallback(
  (transform: (views: CanvasSavedView[]) => CanvasSavedView[]) => commitCanvasSavedViewsVia({ currentRef, applyCurrent, scheduleSave }, transform),
  [applyCurrent, scheduleSave],
);
```

- [ ] **Step 7: Run focused tests and verify GREEN**

Run: `npm run test:run -- src/lib/tara-canvas-workspace.test.ts src/lib/store.test.ts src/lib/history.test.ts`

Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add src/lib/tara-canvas-workspace.ts src/lib/tara-canvas-workspace.test.ts src/lib/store.tsx src/lib/store.test.ts
git commit -m "feat: persist canvas saved views separately"
```

---

### Task 6: Build saved-view and layer-control surfaces

**Files:**
- Create: `src/components/canvas/CanvasSavedViewsPanel.tsx`
- Create: `src/components/canvas/CanvasSavedViewsPanel.test.tsx`
- Create: `src/components/canvas/CanvasSavedViewSelector.tsx`
- Create: `src/components/canvas/CanvasSavedViewSelector.test.tsx`
- Modify: `src/components/canvas/CanvasCommandBar.tsx`
- Modify: `src/components/canvas/CanvasRail.tsx`
- Modify: `src/components/canvas/TaraCanvasWorkspace.test.tsx`
- Modify: `src/components/canvas/index.ts`
- Modify: `src/styles/tara-canvas.css`
- Modify: `src/styles/responsive.css`

**Interfaces:**
- Consumes: sanitized `CanvasSavedView[]`, current presentation, and callbacks supplied by the route.
- Produces: lifecycle UI with explicit create/apply/update/rename/duplicate/remove semantics.

- [ ] **Step 1: Write failing saved-view lifecycle markup tests**

Assert empty state, named rows, current selection, apply, explicit update, rename, duplicate, remove separation, confirmation for remove, valid dialog names, and command-bar selector keyboard access:

```tsx
it("separates applying a view from updating its stored presentation", () => {
  const markup = renderToStaticMarkup(<CanvasSavedViewsPanel {...panelProps([savedView("Security review")])} />);
  expect(markup).toContain("Apply view");
  expect(markup).toContain("Update saved view");
});

it("shows Saved views as an available Phase 2B rail tab", () => {
  const markup = renderWorkspace({ availableTabs: new Set(["add", "outline", "layers", "savedViews"]) });
  expect(markup).toContain('aria-label="Saved canvas views"');
  expect(markup).not.toContain('aria-label="Saved canvas views" aria-disabled="true"');
});
```

- [ ] **Step 2: Run component tests and verify RED**

Run: `npm run test:run -- src/components/canvas/CanvasSavedViewsPanel.test.tsx src/components/canvas/CanvasSavedViewSelector.test.tsx src/components/canvas/TaraCanvasWorkspace.test.tsx`

Expected: FAIL because the saved-view surfaces are missing/unavailable.

- [ ] **Step 3: Implement the saved-view panel**

Keep name drafts local until confirm. Disable create/update when the normalized name is empty. Duplicate uses a collision-free `“<name> copy”`, `“<name> copy 2”` sequence. Remove uses a small `Modal` confirmation and never changes analytical selection itself.

Render only views whose lens is available in the current command deck. Retain valid future-lens views in persistence so opening a Phase 3-capable build does not lose them.

```ts
export function copyName(name: string, existing: readonly string[]): string {
  const used = new Set(existing.map((entry) => entry.toLocaleLowerCase()));
  let candidate = `${name} copy`;
  for (let index = 2; used.has(candidate.toLocaleLowerCase()); index += 1) candidate = `${name} copy ${index}`;
  return candidate;
}
```

- [ ] **Step 4: Implement the command-bar selector**

Use a native labeled select for compact keyboard reliability. The first option is **Saved views**; choosing an id calls `onApply(id)` and then resets the control to the placeholder so reapplying the same view remains possible.

```tsx
<label className="tara-canvas-saved-view-selector"><span className="sr-only">Apply saved canvas view</span><select value="" onChange={(event) => { if (event.target.value) onApply(event.target.value); }}><option value="">Saved views</option>{views.map((view) => <option key={view.id} value={view.id}>{view.name}</option>)}</select></label>
```

- [ ] **Step 5: Add layer controls to the Layers rail**

Render token-based `Toggle` controls for elements, flows, trust boundaries, analyst groups, labels, and warnings. These update transient/local presentation state only. Hide an object visually without removing it from search indexing.

```tsx
{LAYER_ROWS.map((row) => <Toggle key={row.key} checked={layers[row.key]} label={row.label} onChange={(checked) => onLayers({ ...layers, [row.key]: checked })} />)}
```

- [ ] **Step 6: Run focused tests and verify GREEN**

Run: `npm run test:run -- src/components/canvas/CanvasSavedViewsPanel.test.tsx src/components/canvas/CanvasSavedViewSelector.test.tsx src/components/canvas/TaraCanvasWorkspace.test.tsx src/components/ui/modal.test.tsx src/components/ui/toggle.test.tsx`

Run: `npm run lint:styles`

Expected: PASS and `Styles OK.`

- [ ] **Step 7: Commit**

```bash
git add src/components/canvas src/styles/tara-canvas.css src/styles/responsive.css
git commit -m "feat: add TARA Canvas saved view controls"
```

---

### Task 7: Integrate search, reveal, minimap, navigation history, layers, and saved views

**Files:**
- Modify: `src/views/Architecture.tsx:447-1000`
- Modify: `src/views/Architecture.test.tsx`
- Modify: `src/components/ArchitectureCanvas.tsx`
- Modify: `src/components/ArchitectureCanvas.test.tsx`
- Modify: `src/components/canvas/CanvasCommandBar.tsx`
- Modify: `src/components/canvas/CanvasStatusBar.tsx`
- Modify: `src/components/canvas/TaraCanvasWorkspace.tsx`
- Modify: `src/components/canvas/TaraCanvasWorkspace.test.tsx`
- Modify: `src/lib/shortcuts.ts`
- Modify: `src/lib/shortcuts.test.ts`
- Modify: `src/styles/tara-canvas.css`
- Modify: `src/styles/views.css`
- Modify: `src/styles/responsive.css`

**Interfaces:**
- Consumes: every Phase 2B pure/UI contract and the verified Phase 2A route.
- Produces: the complete integrated Phase 2 analyst workflow.

- [ ] **Step 1: Write failing route-state and source-wiring tests**

Add exported pure helpers for saved-view capture/application and canvas search shortcut detection. Assert the route opens local search instead of global project search, records navigation before jumps, reveals hidden layers/groups, uses a controlled viewport, enables Saved views, renders the minimap, and calls only `app.updateCanvasSavedViews` for view mutations.

```ts
expect(canvasSearchShortcut({ key: "f", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false }, "mac"))
  .toBe(true);
expect(architectureSource).toContain("CanvasSearchDialog");
expect(architectureSource).toContain("createCanvasNavigationHistory");
expect(architectureSource).toContain("app.updateCanvasSavedViews");
expect(architectureSource).not.toContain('onSearch={() => app.openOverlay("search")}');
```

- [ ] **Step 2: Run the integration-focused tests and verify RED**

Run: `npm run test:run -- src/views/Architecture.test.tsx src/components/ArchitectureCanvas.test.tsx src/components/canvas/TaraCanvasWorkspace.test.tsx src/lib/shortcuts.test.ts`

Expected: FAIL because Phase 2B is not integrated.

- [ ] **Step 3: Centralize current presentation capture/application**

Create `currentPresentation()` from lens, controlled viewport, layers, overlay, overlay lens, transient collapsed ids, and selection. `navigateTo(next, source)` pushes the current snapshot unless source is back/forward, then applies fields together. When `next.selection` is non-null, open the inspector without storing inspector state in the navigation entry. Clear navigation history when project id changes.

```ts
const currentPresentation = (): CanvasPresentationState => ({ lens: canvasPreferences.lens, viewport: canvasPreferences.viewport, layers: canvasPreferences.layers, overlay, overlayLens: lens, collapsedGroupIds: effectiveCollapsedGroupIds, selection: commandSelection(selection, multi) });
const navigateTo = (next: CanvasPresentationState, source: CanvasNavigationSource) => {
  if (source !== "back" && source !== "forward") navigationRef.current.push(currentPresentation());
  setCanvasPreferences((current) => ({ ...current, lens: next.lens, viewport: next.viewport, layers: next.layers }));
  setOverlay(next.overlay);
  setLens(next.overlayLens);
  setCollapsedOverride(next.collapsedGroupIds);
  applyCanvasCommandSelection(next.selection, setSelection, setMulti);
  if (next.selection) setCanvasPreferences((current) => ({ ...current, inspectorOpen: true }));
};
```

- [ ] **Step 4: Wire local search and capture-phase `Cmd/Ctrl+F`**

The command-bar search button opens `CanvasSearchDialog`. While Architecture is mounted, register one capture-phase document listener for platform-correct mod+F. It calls `preventDefault()` and `stopImmediatePropagation()` before Shell's bubble listener, except when another modal/overlay is already active. Remove it on unmount.

On select: capture navigation, reveal the required layer, transiently expand the containing group, set selection, switch to Design mode, open inspector, compute the target frame from the measured canvas size, and apply the viewport.

```ts
useEffect(() => {
  const onKeyDown = (event: KeyboardEvent) => {
    if (!canvasSearchShortcut(event, platform) || app.overlay || event.target instanceof Element && event.target.closest('[role="dialog"]')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    setCanvasSearchOpen(true);
  };
  document.addEventListener("keydown", onKeyDown, true);
  return () => document.removeEventListener("keydown", onKeyDown, true);
}, [app.overlay, platform]);
```

- [ ] **Step 5: Wire back/forward and minimap navigation**

Add labeled Back/Forward controls to command-bar actions, disabled from `history.canBack/canForward`. Search, fit, saved-view apply, and minimap click/jump push history once at operation start. Continuous minimap dragging coalesces into one entry by recording only on pointer-down and applying subsequent drag frames without new pushes.

```ts
const goBack = () => { const previous = navigationRef.current.back(currentPresentation()); if (previous) navigateTo(previous, "back"); };
const goForward = () => { const next = navigationRef.current.forward(currentPresentation()); if (next) navigateTo(next, "forward"); };
const beginMinimapNavigation = () => navigationRef.current.push(currentPresentation());
```

- [ ] **Step 6: Wire layers and controlled canvas presentation**

Pass `viewport`, `layers`, `showMinimap`, and transient collapsed ids to `ArchitectureCanvas`. Layer toggles update `canvasPreferences.layers`; warning visibility controls both canvas markers/messages. Search reveal changes required toggles before framing.

```tsx
<ArchitectureCanvas viewport={canvasPreferences.viewport} onViewportChange={handleViewportChange} layers={canvasPreferences.layers} showMinimap={canvasPreferences.minimapOpen} collapsedGroupIds={effectiveCollapsedGroupIds} onMinimapNavigationStart={beginMinimapNavigation} {...phase2AProps} />
```

- [ ] **Step 7: Wire saved-view lifecycle through the narrow store path**

Create/capture uses the current presentation and `uid("view")`. Apply installs transient values and optional selection without persisting defaults. Update replaces only the chosen view. Rename changes only name. Duplicate creates a new id/name. Remove deletes one view. Every write calls `app.updateCanvasSavedViews` exactly once.

```ts
const createSavedView = (name: string) => app.updateCanvasSavedViews((views) => [...views, savedViewFromPresentation(uid("view"), name, currentPresentation())]);
const updateSavedView = (id: string) => app.updateCanvasSavedViews((views) => views.map((view) => view.id === id ? savedViewFromPresentation(id, view.name, currentPresentation()) : view));
const removeSavedView = (id: string) => app.updateCanvasSavedViews((views) => views.filter((view) => view.id !== id));
```

- [ ] **Step 8: Extend status and shortcut discoverability**

Status states active saved-view name, zoom, selection, validation, and save state accurately. Add the display-only row `⌘F / Ctrl+F — Search or jump in TARA Canvas`, plus minimap Arrow/Home and canvas navigation Back/Forward entries. Do not add a second global matcher for Cmd/Ctrl+F.

```ts
{ id: "canvas-search", keys: "⌘F", label: "Search or jump in TARA Canvas", group: "Architecture canvas" },
{ id: "canvas-minimap", keys: "Arrow keys / Home", label: "Pan or fit from the focused minimap", group: "Architecture canvas" },
{ id: "canvas-nav-history", keys: "Canvas Back / Forward", label: "Return to the previous or next canvas location", group: "Architecture canvas" },
```

- [ ] **Step 9: Run the integrated Phase 2 focused suite and verify GREEN**

Run: `npm run test:run -- src/views/Architecture.test.tsx src/components/ArchitectureCanvas.test.tsx src/components/canvas/TaraCanvasWorkspace.test.tsx src/components/canvas/CanvasSearchDialog.test.tsx src/components/canvas/CanvasMinimap.test.tsx src/components/canvas/CanvasSavedViewsPanel.test.tsx src/components/canvas/CanvasSavedViewSelector.test.tsx src/lib/tara-canvas-search.test.ts src/lib/tara-canvas-navigation.test.ts src/lib/tara-canvas-minimap.test.ts src/lib/tara-canvas-workspace.test.ts src/lib/store.test.ts src/lib/shortcuts.test.ts`

Run: `npm run lint:styles`

Expected: PASS and `Styles OK.`

- [ ] **Step 10: Commit**

```bash
git add src/views/Architecture.tsx src/views/Architecture.test.tsx src/components/ArchitectureCanvas.tsx src/components/ArchitectureCanvas.test.tsx src/components/canvas src/lib/shortcuts.ts src/lib/shortcuts.test.ts src/styles/tara-canvas.css src/styles/views.css src/styles/responsive.css
git commit -m "feat: complete TARA Canvas navigation power"
```

---

### Task 8: Verify, package, visually inspect, commit, and push Phase 2B and final Phase 2

**Files:**
- Modify: `design-qa.md`
- Create: `docs/superpowers/qa/2026-08-26-canvas-phase-2b/*`
- Modify only if a verification failure requires a scoped fix: Phase 2 implementation/test/style files

**Interfaces:**
- Consumes: integrated Phase 2A + Phase 2B implementation.
- Produces: final verified Phase 2 native application on `origin/main`.

- [ ] **Step 1: Run the complete JavaScript suite**

Run: `npm run test:run`

Expected: every test file and test passes; record final counts.

- [ ] **Step 2: Run style and frontend build gates**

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

- [ ] **Step 5: Perform Phase 2B manual and accessibility QA**

Verify search by every indexed field; hidden-layer/collapsed-group reveal; inspector opening; no-result stability; local search shortcut precedence; navigation back/forward; minimap click/drag/Arrow/Shift+Arrow/Home; layer toggles; saved-view create/apply/update/rename/duplicate/remove; transient collapse behavior; persistence across restart; saved views surviving analytical undo/redo; focus restoration; screen-reader names/status; focus mode; compact/native window sizes.

- [ ] **Step 6: Re-run the complete Phase 2A interaction regression**

Verify add, place, connect, remove/impact, copy/paste/duplicate, groups, locks, context actions, keyboard parity, undo/redo, autosave, System Analyze mode, overlays, boundary editing, and the full-viewport grid.

- [ ] **Step 7: Perform combined visual QA**

Capture the selected Analyst Command Deck reference and the same native implementation viewport/state in one side-by-side comparison input. Inspect command-bar density, search and saved-view hierarchy, minimap scale/placement, layer panel, context surfaces, group/proxy rendering, inspector balance, status strip, clipping, focus rings, and responsive/native-window behavior. Fix discrepancies and repeat the combined comparison.

Store evidence under `docs/superpowers/qa/2026-08-26-canvas-phase-2b/`. Replace project-root `design-qa.md` with the Phase 2 final comparison record; its final line must be exactly:

```text
final result: passed
```

- [ ] **Step 8: Re-run every automated gate after the last QA fix**

Repeat Steps 1-4 after any code/style change. Do not claim completion from pre-fix results.

- [ ] **Step 9: Commit the verified Phase 2B/final Phase 2 checkpoint**

```bash
git add design-qa.md docs/superpowers/qa/2026-08-26-canvas-phase-2b src
git commit -m "test: verify TARA Canvas Phase 2"
```

If `git status --short` shows no remaining changes, do not create an empty commit.

- [ ] **Step 10: Push and prove synchronization**

Run: `git push origin main`

Run: `git status --short --branch`

Run: `git rev-parse HEAD`

Run: `git rev-parse origin/main`

Expected: clean `main...origin/main` with identical commit hashes. Report Phase 2 complete only after this check passes.
