# Icons and Responsive Canvas Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every oxTARA workspace and known automotive architecture element an appropriate icon, and keep the TARA Canvas command bar usable at medium and small desktop widths.

**Architecture:** Add small pure resolvers for navigation and architecture icon identities, then render the corresponding Phosphor components from the existing shared icon module. Reuse the architecture renderer everywhere an element appears. Split the canvas command bar into a lens row and a control row so CSS can switch from one horizontal row to two intentional rows without changing DOM order or behavior.

**Tech Stack:** React 19, TypeScript 5.8, Phosphor Icons, Vitest, CSS media queries, Vite/Tauri.

**Spec:** `artifacts/design-audit-2026-08-28-icons-responsive/README.md`

## Global Constraints

- Reuse `@phosphor-icons/react`; do not draw replacement SVGs.
- Keep icons decorative because every navigation and architecture object retains a visible or programmatic text label.
- Do not add an icon field to the persisted project schema.
- Preserve command-bar DOM order and keyboard behavior.
- Do not hide primary canvas actions merely to make the toolbar fit.
- Implement each behavior test-first and observe the expected failure before editing production code.

---

### Task 1: Semantic sidebar navigation icons

**Files:**
- Modify: `src/components/icons.tsx`
- Modify: `src/components/Shell.tsx`
- Test: `src/components/Shell.test.tsx`
- Modify: `src/styles/layout.css`

**Interfaces:**
- Consumes: `View` from `src/lib/store.ts` and Phosphor components re-exported by `src/components/icons.tsx`.
- Produces: `navIconId(view: View): NavIconId` and the sidebar's rendered semantic icon for each destination.

- [ ] **Step 1: Write the failing semantic mapping test**

Add a table-driven test to `Shell.test.tsx` with hand-checked literals:

```tsx
expect([
  "dashboard", "tara", "architecture", "safety", "assurance",
  "governance", "continuousAssurance", "library", "reports", "settings",
].map((view) => navIconId(view as View))).toEqual([
  "home", "analysis", "canvas", "safety", "assurance",
  "governance", "product-assurance", "guidance", "reports", "settings",
]);
```

This catches a destination regressing to an unrelated or generic icon.

- [ ] **Step 2: Run the focused test and verify RED**

Run: `npm run test:run -- src/components/Shell.test.tsx`

Expected: FAIL because `navIconId` does not exist.

- [ ] **Step 3: Implement the minimal navigation resolver and renderer**

Export the needed Phosphor icons from `icons.tsx`. In `Shell.tsx`, replace the static car/file/refresh mapping with `navIconId` plus a component mapping using Home, ChartPie, ShareNetwork, ShieldWarning, SealCheck, Scales, Pulse, BookOpenText, FileText, and GearSix. Render icons at 21px with a clear regular inactive weight and stronger active weight; retain visible labels and existing button semantics.

- [ ] **Step 4: Run the focused test and verify GREEN**

Run: `npm run test:run -- src/components/Shell.test.tsx`

Expected: PASS.

- [ ] **Step 5: Refine sidebar optical alignment**

Update `layout.css` so `.nav-item-icon` uses a 22px square and the icon remains centered in expanded and collapsed navigation without reducing the existing 42px target.

- [ ] **Step 6: Run shell tests and style lint**

Run: `npm run test:run -- src/components/Shell.test.tsx && npm run lint:styles`

Expected: PASS with no style-lint errors.

### Task 2: Semantic automotive architecture icons

**Files:**
- Create: `src/components/ArchitectureElementIcon.tsx`
- Create: `src/components/ArchitectureElementIcon.test.tsx`
- Modify: `src/components/icons.tsx`
- Modify: `src/views/Architecture.tsx`
- Modify: `src/components/ArchitectureCanvas.tsx`

**Interfaces:**
- Consumes: `{ name: string; kind: ElementKind }` and shared Phosphor icon exports.
- Produces: `architectureElementIconId(name: string, kind: ElementKind): ArchitectureElementIconId` and `<ArchitectureElementIcon name kind size />`.

- [ ] **Step 1: Write the failing element mapping tests**

Add literal, table-driven expectations covering Camera, Braking ECU, Steering ECU, Radar, LiDAR, Battery Management, Keyless Entry, OBD-II, HMI/Cluster, firmware/map/telemetry stores, cloud/mobile/charging external actors, another vehicle, and all four unknown-name kind fallbacks.

Example contract:

```tsx
expect(architectureElementIconId("Camera", "process")).toBe("camera");
expect(architectureElementIconId("Braking ECU", "process")).toBe("brakes");
expect(architectureElementIconId("Custom ECU", "process")).toBe("process");
expect(architectureElementIconId("Custom store", "dataStore")).toBe("data-store");
```

These tests catch returning the old car fallback for named automotive components and catch missing custom-element fallbacks.

- [ ] **Step 2: Run the new test and verify RED**

Run: `npm run test:run -- src/components/ArchitectureElementIcon.test.tsx`

Expected: FAIL because the module does not exist.

- [ ] **Step 3: Implement the minimal resolver and icon renderer**

Normalize names to lowercase and match specific known terms before falling back by `ElementKind`. Render real Phosphor icons such as Camera, Disc, SteeringWheel, Broadcast, Scan, BatteryCharging, Key, Plug, Gauge, HardDrive, MapTrifold, Database, Cloud, DeviceMobile, ChargingStation, User, Tree, and CarProfile. Mark the SVG decorative and pass through `size`.

- [ ] **Step 4: Run the new test and verify GREEN**

Run: `npm run test:run -- src/components/ArchitectureElementIcon.test.tsx`

Expected: PASS.

- [ ] **Step 5: Replace type-only icon rendering everywhere**

Remove both local `kindIcon` functions. Use `<ArchitectureElementIcon>` in the stencil palette, element inspector, canvas outline, and placed canvas nodes, always passing the element or suggestion name as well as kind.

- [ ] **Step 6: Run focused architecture tests**

Run: `npm run test:run -- src/components/ArchitectureElementIcon.test.tsx src/components/ArchitectureCanvas.test.tsx src/views/Architecture.test.tsx`

Expected: PASS.

### Task 3: Stable medium-width TARA Canvas command bar

**Files:**
- Modify: `src/components/canvas/CanvasCommandBar.tsx`
- Modify: `src/components/canvas/TaraCanvasWorkspace.test.tsx`
- Modify: `src/styles/tara-canvas.css`
- Modify: `src/styles/responsive.css`
- Modify: `src/styles/responsive.test.ts`

**Interfaces:**
- Consumes: existing `CanvasCommandBarProps`; no prop or behavior changes.
- Produces: `.tara-canvas-commandbar-lens-row` and `.tara-canvas-commandbar-control-row` groups whose DOM order is lenses, search, saved views, then actions.

- [ ] **Step 1: Write the failing command-bar grouping test**

Render the real `CanvasCommandBar`, then assert both group classes exist and the lens group precedes the control group. Continue asserting search precedes saved views and actions inside the control group. This catches a regression back to one undifferentiated row or a keyboard-order change.

- [ ] **Step 2: Run the focused component test and verify RED**

Run: `npm run test:run -- src/components/canvas/TaraCanvasWorkspace.test.tsx`

Expected: FAIL because the two group classes are absent.

- [ ] **Step 3: Add the minimal semantic row structure**

Wrap the existing lens tablist in `.tara-canvas-commandbar-lens-row`, and wrap search, optional saved views, and `.tara-canvas-command-actions` in `.tara-canvas-commandbar-control-row`. Do not change control labels, callbacks, disabled state, or DOM order.

- [ ] **Step 4: Run the component test and verify GREEN**

Run: `npm run test:run -- src/components/canvas/TaraCanvasWorkspace.test.tsx src/components/canvas/CanvasSavedViewSelector.test.tsx`

Expected: PASS.

- [ ] **Step 5: Write the failing responsive contract test**

Extend `responsive.test.ts` to assert that the medium desktop stylesheet has a `max-width: 1600px` command-bar mode, the command bar becomes a column, lenses scroll horizontally, and the workspace command row is allowed to grow automatically.

- [ ] **Step 6: Run the responsive test and verify RED**

Run: `npm run test:run -- src/styles/responsive.test.ts`

Expected: FAIL because the medium desktop command-bar rules do not exist.

- [ ] **Step 7: Implement the responsive two-row layout**

Keep the base command bar horizontal. At `max-width: 1600px`, set the workspace's command-bar grid track to `auto`, stack the command bar's two groups, allow lens tabs to scroll, and keep the control row on one stable line. Preserve the existing `1180px` icon-only search/validation compaction and `900px` search hiding/mode-label compaction, adjusting those selectors to target the new control row.

- [ ] **Step 8: Run responsive and style checks**

Run: `npm run test:run -- src/styles/responsive.test.ts src/components/canvas/TaraCanvasWorkspace.test.tsx src/components/canvas/CanvasSavedViewSelector.test.tsx && npm run lint:styles`

Expected: PASS.

### Task 4: Integrated verification and build

**Files:**
- Verify all changed files above.

**Interfaces:**
- Consumes: completed Tasks 1–3.
- Produces: a tested production build suitable for Tauri recompilation.

- [ ] **Step 1: Run focused regression tests**

Run: `npm run test:run -- src/components/Shell.test.tsx src/components/ArchitectureElementIcon.test.tsx src/components/ArchitectureCanvas.test.tsx src/views/Architecture.test.tsx src/components/canvas/TaraCanvasWorkspace.test.tsx src/components/canvas/CanvasSavedViewSelector.test.tsx src/styles/responsive.test.ts`

Expected: PASS.

- [ ] **Step 2: Run the complete verification suite**

Run: `npm run test:run && npm run build && npm run lint:styles`

Expected: all Vitest files pass, TypeScript and Vite build cleanly, and style lint reports no violations.

- [ ] **Step 3: Review the final diff**

Run: `git diff --check && git diff --stat && git status --short`

Expected: no whitespace errors and only the approved icon, responsive, test, audit, and plan files are changed.

- [ ] **Step 4: Recompile the desktop application**

Run: `npm run tauri build`

Expected: the macOS app and DMG complete successfully under `src-tauri/target/release/bundle/`.
