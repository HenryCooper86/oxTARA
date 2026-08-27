# Task 9 report — Integrate the command deck and remove route-local System mutations

Date: 2026-08-26

Status: COMPLETE

## Starting state

- Main checkout: `/Users/admin/oxTara/tara-agent`
- Starting HEAD: `ac65a34844174fa044a532a405bee671b0beeefd`
- Starting worktree: clean
- Branch: `main`
- Push: not performed

## Implemented behavior

- Added one route-level `runCanvasCommand` boundary backed by `app.executeCanvasCommand`. Confirmation, refreshed/stale confirmation, rejection, and applied handling now share that boundary. Applied results update coherent typed selection once and toast once; rejected and confirmation outcomes preserve selection and transient state.
- Removed the legacy Phase 1 mutation callbacks from the live Design canvas and wired the full Task 8 contract: typed commands, closed UI requests, narrow shortcut actions, typed select-all, resolved groups, locks, compatible connection targets, warning counts, and shortcut suspension. Analyze remains read-only.
- Added a focused route helper module for typed mixed-selection normalization, System-ref conversion, all-selected capability checks, command routing, deterministic warning counts, shortcut suspension, placement cancellation, and command-result handling. Visual groups remain presentation objects and never become a canonical `CanvasObjectRef` kind.
- Converted element, flow, placement, move, layout, boundary, inspector removal, grouping, collapse, and locking paths to typed commands. The only remaining `app.mutateProject` calls in `Architecture.tsx` are the two explicitly exempt threat-insertion paths.
- Wired click-to-place and HTML stencil drag data, canvas placement, compatible connect picker, prefilled flow editing, real context menus for pointer and `Shift+F10`, disabled-action reasons, rejection-preserving menu behavior, and focus restoration through `CanvasContextMenu`.
- Routed deletion through one `selection.remove` path for System refs and `group.remove` for a presentation group. Immediate leaf deletion, impact confirmation, accepted-key re-entry, and stale-plan replacement all use the same store dispatcher.
- Added a versioned clipboard session with in-memory fallback, denied/unavailable native clipboard tolerance, native canvas MIME/text reads, external JSON/text preview-only behavior, and one-time id materialization for atomic paste/duplicate commands.
- Completed group/outline/inspector/context/status integration, lock counts, and deterministic member/incident-flow warning counts. Search and saved-view tabs remain unavailable for Phase 2B.
- Added the complete display-only Phase 2A shortcut sheet rows and behavior checks proving canvas-owned bare keys remain outside the global shortcut dispatcher.
- Resolved the two deferred command-core amendments: exhaustive trust-synchronization classification and System-only group membership exclusivity. Paste now synchronizes trust membership and correctly selects/announces flow-only payloads.

## Files changed

- `src/views/Architecture.tsx`
- `src/views/Architecture.test.tsx`
- `src/lib/tara-canvas-route.ts` (new)
- `src/components/canvas/CanvasContextMenu.tsx`
- `src/components/canvas/CanvasContextMenu.test.tsx`
- `src/components/canvas/CanvasStatusBar.tsx`
- `src/components/canvas/TaraCanvasWorkspace.test.tsx`
- `src/lib/shortcuts.ts`
- `src/lib/shortcuts.test.ts`
- `src/lib/tara-canvas-clipboard.ts`
- `src/lib/tara-canvas-clipboard.test.ts`
- `src/lib/tara-canvas-commands.ts`
- `src/lib/tara-canvas-commands.test.ts`
- `src/styles/tara-canvas.css`
- `src/styles/responsive.css`

## TDD RED evidence

1. Initial route orchestration and shortcut discoverability:

   `npm run test:run -- src/views/Architecture.test.tsx src/lib/shortcuts.test.ts src/components/canvas/TaraCanvasWorkspace.test.tsx`

   Exit 1: 2 files failed, 1 passed; Architecture could not resolve the not-yet-created route helper, both new shortcut expectations failed, and 38 tests passed.

2. Dispatcher, clipboard fallback, exhaustive classifier, group exclusivity, selection, and warning helpers:

   `npm run test:run -- src/views/Architecture.test.tsx src/lib/tara-canvas-clipboard.test.ts src/lib/tara-canvas-commands.test.ts`

   Exit 1: 3 files failed; 7 tests failed and 80 passed.

3. Status integration:

   `npm run test:run -- src/components/canvas/TaraCanvasWorkspace.test.tsx`

   Exit 1: 1 failed and 5 passed because group status was absent.

4. Real command surfaces:

   `npm run test:run -- src/views/Architecture.test.tsx`

   Exit 1: 1 failed and 10 passed because the real route command surfaces were not yet composed.

5. Rejected context action preservation and disabled reasons:

   `npm run test:run -- src/components/canvas/CanvasContextMenu.test.tsx`

   First RED: 1 failed and 18 passed because an action returning `false` still closed the menu. Later RED: 1 failed and 19 passed because a disabled action did not expose its reason.

6. Placement Escape behavior:

   `npm run test:run -- src/views/Architecture.test.tsx`

   Exit 1: 1 failed and 11 passed before the placement cancellation behavior existed.

7. Flow-only paste selection/announcement and pasted trust synchronization:

   `npm run test:run -- src/lib/tara-canvas-commands.test.ts`

   First RED: 1 failed and 58 passed because a flow-only paste returned an empty element selection. Later RED: 2 failed and 58 passed because paste was not classified/synchronized for trust membership.

8. Whole mixed-selection remove/lock routing:

   `npm run test:run -- src/views/Architecture.test.tsx`

   Exit 1: 1 failed and 12 passed because `routeSelectionCommand` did not yet exist.

9. Shortcut suspension under every transient owner:

   `npm run test:run -- src/views/Architecture.test.tsx`

   Exit 1: 1 failed and 13 passed because `canvasRouteShortcutsEnabled` did not yet exist.

Each RED was followed by a focused GREEN before proceeding.

## Final GREEN evidence

Required focused command:

`npm run test:run -- src/views/Architecture.test.tsx src/components/ArchitectureCanvas.test.tsx src/components/canvas/TaraCanvasWorkspace.test.tsx src/lib/tara-canvas-commands.test.ts src/lib/tara-canvas-impact.test.ts src/lib/tara-canvas-clipboard.test.ts src/lib/tara-canvas-groups.test.ts src/lib/store.test.ts src/lib/shortcuts.test.ts`

- 9 test files passed
- 331 tests passed
- 0 failed

Full command:

`npm run test:run`

- 69 test files passed
- 1,465 tests passed
- 0 failed

Other gates:

- `npm run lint:styles` — PASS, `Styles OK.`
- `npx tsc --noEmit` — PASS
- `npm run build` — PASS, 4,678 modules transformed
- `git diff --check` — PASS

## Self-review

- Confirmed `Architecture.tsx` contains no `mutateArchitecture`; the only two `mutateProject` matches are the explicitly excluded threat-insertion functions.
- Confirmed the live Design canvas has no `onMove`, `onLayout`, `onBoundaries`, or `onMoveMany` mutation props and does have every Task 8 typed port. Analyze retains its read-only canvas contract.
- Confirmed no source-string/raw-file assertions were introduced in the route tests.
- Confirmed all System refs are `architectureElement`, `dataFlow`, or `trustBoundary`; group commands/keys stay presentation-only.
- Confirmed mixed primary + multi + typed select-all refs are retained and all-selected validity governs removal, grouping, copying, and locking. Any selected flow rejects position locking.
- Confirmed every modal, placement state, picker, context menu, impact preview, paste preview, and app overlay suspends canvas shortcuts.
- Confirmed native clipboard denial retains a deep-cloned in-memory payload and external JSON only reaches the paste preview.
- Applied the React best-practices checklist to the touched TSX files; no additional structural or hook issue remained in the scoped diff.
- No assets, dependencies, fonts, routes, gradients, SVGs, or canvas engines were added. Responsive changes remain in `responsive.css`.

## Commit

- Subject: `feat: complete TARA Canvas power editing`
- SHA: `ba5fe0cc76dc848aca60590a06bfe4a96e3d0715`

## Concerns / advisories

- No known functional blocker or unresolved Task 9 concern.
- The production build retains the documented pre-existing Vite advisories about mixed static/dynamic Tauri imports and a chunk larger than 500 kB. No new build error or warning class was introduced.

## Fix round 1 recovery

Date: 2026-08-27

### Recovery starting state

- Recovered the interrupted fix attempt directly on top of `ba5fe0cc76dc848aca60590a06bfe4a96e3d0715`; no reset, checkout, or wholesale replacement was performed.
- Starting dirty state contained seven modified tracked source/test files plus untracked `src/lib/tara-canvas-stencil.ts` and `src/lib/tara-canvas-stencil.test.ts`.
- Audited the complete dirty diff and both untracked files against all six Important findings, all three scoped minors, the Task 9 brief, and the binding Phase 2 design.

### Findings addressed

1. **Full typed selection and mixed fit:** parent-authoritative `selectionRefs` now flow into the live Design canvas; selection activation retains typed members; fit-selection unions element, flow, trust-boundary, and group geometry; Delete, context, inspector, group-removal, and lock paths resolve the complete authoritative selection before dispatch. Group presentation refs are never converted into System domain refs.
2. **Async clipboard lifecycle:** copy/read operations use monotonically sequenced operation generations, project identity, mounted state, latest app ports, and the latest same-project object. Superseded, post-navigation, and post-unmount completions are ignored; accepted paste materialization uses the settled latest project.
3. **Trust-boundary connection sources:** source and target compatibility is checked at handle rendering, drag-draft validation, drop completion, live route request dispatch, context action availability, picker completion, modal options, modal save, and the command core boundary. The live route consumes the same validated request dispatcher and candidate helper covered by tests.
4. **Stencil MIME validation:** added one exact custom MIME contract and a strict parser that accepts only exact, non-empty, supported System stencil records. Drag-over/drop ignores wrong MIME, malformed JSON, legacy trust-boundary kinds, extra fields, and unrelated external drops; validated drops preserve the world coordinate.
5. **Hook order:** all route hooks and hook-backed derivations now execute before the no-project return, so empty and active project composition has a stable hook order.
6. **Route-composition coverage:** tests render the actual empty/active route, inspect the live Design port composition, prove Analyze remains read-only, and cover the shared live request dispatcher rather than source-string/import-name checks.
7. **Selection after position lock:** applied lock/unlock results with the command-core `null` selection retain the current inspector/typed selection while still clearing pending impact and announcing once.
8. **Keyboard-discoverable disabled reasons:** disabled context items use `aria-disabled`, remain reachable by roving Arrow/Home/End navigation, expose their reason in the accessible name/title, reject Enter/Space/click activation, and retain disabled visual styling without the native disabled focus barrier.
9. **Rename commit granularity:** boundary and visual-group inspector names use local drafts and dispatch one trimmed rename on blur, Enter, or the explicit Save action; composition, Escape, unchanged values, empty values, and the blur/click sequence do not create per-keystroke or duplicate history entries.

The recovery audit additionally found and fixed an uncovered inspector-removal gap: when the inspector target is a member of an authoritative mixed selection, it now acts on the whole selection exactly like Delete and the context menu. The RED regression failed with 1 failed / 24 passed before `routeActionObjects` existed, then passed after the live inspector and context paths shared it.

### Files in fix round 1

- `src/components/ArchitectureCanvas.tsx`
- `src/components/ArchitectureCanvas.test.tsx`
- `src/components/canvas/CanvasContextMenu.tsx`
- `src/components/canvas/CanvasContextMenu.test.tsx`
- `src/lib/tara-canvas-route.ts`
- `src/lib/tara-canvas-stencil.ts` (new)
- `src/lib/tara-canvas-stencil.test.ts` (new)
- `src/styles/tara-canvas.css`
- `src/views/Architecture.tsx`
- `src/views/Architecture.test.tsx`
- `.superpowers/sdd/2026-08-26-unified-tara-canvas-phase-2a-power-editing/task-9-report.md`

### Verification evidence

- Focused changed-production coverage:

  `npm run test:run -- src/views/Architecture.test.tsx src/components/ArchitectureCanvas.test.tsx src/components/canvas/CanvasContextMenu.test.tsx src/lib/tara-canvas-stencil.test.ts`

  PASS: 4 files, 139 tests, 0 failed.

- Full JavaScript suite:

  `npm run test:run`

  PASS: 70 files, 1,483 tests, 0 failed.

- TypeScript:

  `npx tsc --noEmit`

  PASS.

- Production frontend:

  `npm run build`

  PASS: TypeScript and Vite production build completed; 4,679 modules transformed.

- Styles:

  `npm run lint:styles`

  PASS: `Styles OK.`

- Patch hygiene:

  `git diff --check`

  PASS.

### Recovery self-review

- Re-read the binding Task 9 brief and complete Phase 2 design after implementation, then mapped every review finding to live production entry paths and an automated regression.
- Confirmed the route still has only the two explicitly exempt generated-threat `app.mutateProject` calls; live System editing continues through `executeCanvasCommand`.
- Confirmed no raw/source-string route tests, invented group domain kind, new dependency, asset, route, or unrelated Architecture/Canvas behavior was introduced.
- Applied the React best-practices checklist to the touched TSX files: hooks are unconditional, interaction work stays in event handlers, transient async state uses refs without extra renders, extracted components are module-level, and disabled/menu semantics remain accessible.
- Confirmed the full dirty diff contains only Task 9 fix-round files and this report.

### Recovery concerns / advisories

- No known functional blocker or unresolved review finding.
- The production build still reports the pre-existing Vite advisories for mixed static/dynamic Tauri imports and the existing chunk over 500 kB; this recovery introduced no new warning class.
- No push was performed.

## Fix round 2

Date: 2026-08-27

Starting HEAD: `a056503f021001e4896127d528808370246713c5`

### Findings addressed

1. **Boundary/group inspector actions now honor the authoritative mixed selection.** Trust-boundary deletion enters `handleCanvasCommand` as a typed `selection.remove`, so the route replaces the single target with the complete compatible authoritative selection or rejects the operation when any selected presentation ref is incompatible. The group inspector now sends ungroup and position-lock commands through the same handler; a select-all selection containing a visual group blocks removal, and one containing a data flow blocks position locking before the store dispatcher is called. Group rename/collapse continue through the handler's normal command-result path.
2. **Live route-to-store composition is covered.** The amended route suite instantiates the actual `ArchitectureRoute`, follows its `TaraCanvasWorkspace` Design composition to the real `ArchitectureCanvas` command port, invokes an `elements.move` interaction, and asserts the exact `executeCanvasCommand(command, undefined)` store call plus absence of `mutateProject`. The same route harness invokes the real boundary/group inspector controls against authoritative selection fixtures. It uses a restored test-only React hook dispatcher, adding no runtime prop, dependency, or source-string assertion.

### TDD and mutation evidence

- Inspector RED:

  `npm run test:run -- src/views/Architecture.test.tsx`

  FAIL: 1 file; 2 failed and 26 passed. Boundary deletion dispatched only `trustBoundary:zone-1`, and group ungroup reached `executeCanvasCommand` instead of rejecting the incompatible mixed selection.

- Route-binding mutation check: after the covering test existed, temporarily replacing the live Design `onCommand` with a no-op and running the same command produced 1 failed / 27 passed because `executeCanvasCommand` received zero calls. The real binding was restored immediately.

- Focused GREEN:

  `npm run test:run -- src/views/Architecture.test.tsx`

  PASS: 1 file, 29 tests, 0 failed.

### Complete verification

- `npm run test:run` — PASS: 70 files, 1,487 tests, 0 failed.
- `npx tsc --noEmit` — PASS.
- `npm run build` — PASS: TypeScript and Vite production build completed; 4,679 modules transformed.
- `npm run lint:styles` — PASS: `Styles OK.`
- `git diff --check` — PASS.

### Covering test files

- `src/views/Architecture.test.tsx`

No additional component test file was amended; all changed production behavior is route-owned and is exercised through the live route composition.

### Files changed

- `src/views/Architecture.tsx`
- `src/views/Architecture.test.tsx`
- `.superpowers/sdd/2026-08-26-unified-tara-canvas-phase-2a-power-editing/task-9-report.md`

### Self-review

- Confirmed element, flow, boundary, and group inspector destructive/lock entry paths now converge on the authoritative selection router where required; no inspector can directly bypass universal mixed-selection validity for these actions.
- Confirmed compatible boundary+flow deletion dispatches both canonical refs exactly once, while boundary/group select-all removal, group select-all ungroup, and group select-all lock with a flow are rejected before `executeCanvasCommand`.
- Confirmed the new composition test asserts the live `ArchitectureRoute` store spy and demonstrably fails under a wrong action-port mutation; it does not call `ArchitectureDesignCanvas` with test-supplied action spies.
- Confirmed no raw source tests, new dependency, production test seam, direct nested System mutation, or unrelated Canvas/Architecture behavior was added.
- Re-applied the React checklist: hook order is unchanged, the test dispatcher is restored in `finally`, and production event handlers retain one typed command-result path.

### Concerns / advisories

- No known functional blocker or open round-2 finding.
- The production build retains the pre-existing Vite advisories for mixed static/dynamic Tauri imports and the existing chunk over 500 kB; no new warning class was introduced.
- No push was performed.
