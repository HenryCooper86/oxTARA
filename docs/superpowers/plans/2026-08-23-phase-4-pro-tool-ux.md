# Phase 4: Pro-tool UX — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Tara feel like a tool a professional lives in all day — command palette, undo, search, keyboard control and accessibility — and clear the safety and correctness backlog that phases 1–3 deliberately deferred.

**Architecture:** Everything new is additive and leaf-shaped. Undo hooks the single existing mutation choke point (`updateProject` in `store.tsx`) so no call site changes. The command palette and global search are both built on one shortcut/overlay layer so `Esc` ordering and focus restoration are defined once. The fuzzy scorer is a dependency-free pure function with its own tests.

**Tech Stack:** Tauri v2 + Rust, React 19 + TypeScript (strict) + Vite, Vitest 3. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-08-23-tara-workbench-elevation-design.md` (§4.1–4.5)

## Global Constraints

- **No new dependencies.** The fuzzy scorer, focus trap and shortcut layer are all hand-rolled. This is an offline-first tool; every added package is a supply-chain and bundle cost.
- **Do not change any value in `RISK_MATRIX` or `ASIL_TABLE` (`src/lib/engine.ts:65-71`, `:106-110`), or in `CAL_TABLE` (`src/lib/treatment.ts`) or `GENERATED_FEASIBILITY` (`src/lib/dfd.ts`).** All four are locked by literal-duplicate characterization tests. A correction to any of them is a deliberate, separately-reviewed change.
- **`src/lib/treatment.test.ts`'s CAL value-comparison loop must keep comparing against the hand-typed `EXPECTED_CAL` literal, never against `CAL_TABLE`.** Same for `dfd.test.ts`'s `EXPECTED` versus `GENERATED_FEASIBILITY`. Those duplicates are the only thing stopping an unreviewed change to transcribed or generated ratings from passing silently.
- **`src/styles/responsive.css` is imported last in `src/styles.css` and must stay last.** Every `@media` block belongs in `responsive.css`. A media query written into `views.css` or any earlier layer is silently overridden — this cost a full fix round in Phase 2. Do not reorder the `@import` lines.
- **The style lint gate is STRICT and fails the build.** Every colour, size and radius in CSS must reference a design token. `npm run lint:styles` must exit 0. The gate does **not** scan inline `style={{...}}` props in `.tsx` — hold to the same rule there by hand.
- **The report sheet stays light in both app themes.** Inside `.report-document`, use only the `--report-*` namespace and the `--text-print-*` scale. A `var(--surface-*)` or `var(--text-*)` there makes the sheet follow the app theme and destroys the print deliverable.
- **All mutations go through `app.mutateProject` / `app.updateProject`.** No parallel persistence path, and **never mutate during render** — the app autosaves on a 700 ms debounce (`store.tsx:274`), so a render-path write causes a loop.
- **React StrictMode is on** (`src/main.tsx:7`). Any function passed to `setCurrent`/`setState` runs **twice** in development. Side effects inside a state updater are therefore executed twice — see Task 2, where this is load-bearing.
- All currently-passing tests must keep passing. A pre-existing test needing edits is a finding to report, not to fix silently.
- Conventional commit prefixes (`feat:`, `fix:`, `test:`, `refactor:`).

## Verification (run all four before every commit)

```bash
npx tsc --noEmit && npm run test:run && npm run build && npm run lint:styles
```

## A note on how the tests are specified

Earlier phases of this project shipped tests that passed while asserting nothing — an assertion like `expect(x).toBeLessThanOrEqual(Math.max(initial, x))` is tautological, and a range check like `expect(v).toBeGreaterThanOrEqual(1)` passes whichever direction a scale runs in. Both happened here and both reached `main`.

So: for every assertion you write, ask *what single-character change to the source would make this fail?* If you cannot name one, the assertion is vacuous — rewrite it. Where a task says "prove it bites", that means temporarily break the source, confirm the specific test goes red, restore it, and confirm with `git diff` that the source is byte-for-byte back before you `git add`.

## Visual verification

The `claude-in-chrome` tool cannot reach the dev server (it refuses `localhost`). Use headless Chrome + CDP; working driver scripts to crib from live in the session scratchpad (`capture.mjs`, `cdp.mjs`, `cdp-shot-print.mjs`). Node 22 has a global `WebSocket`, so no dependency is needed.

Capture at **1440×900**, in **both themes**, and **look at the PNGs with the Read tool** — it renders images visually. A capture nobody looked at proves nothing. A prior phase captured everything at 1920×936, above every responsive breakpoint on a product that ships at 1440 with a 1080 floor, and missed a defect that broke half the responsive layer.

---

## File Structure

**New:**

| File | Responsibility |
|---|---|
| `src/components/ErrorBoundary.tsx` | Class component; catches render errors so one bad record cannot blank the app |
| `src/lib/fuzzy.ts` | Pure subsequence scorer, no React, no dependencies |
| `src/lib/fuzzy.test.ts` | Its tests |
| `src/lib/history.ts` | Pure undo/redo ring buffer over `Project` snapshots |
| `src/lib/history.test.ts` | Its tests |
| `src/lib/commands.ts` | Command registry type + the base command set |
| `src/lib/commands.test.ts` | Its tests |
| `src/lib/search.ts` | Project-wide record search, pure |
| `src/lib/search.test.ts` | Its tests |
| `src/lib/shortcuts.ts` | Key-event → shortcut-id matching, platform-aware, pure |
| `src/lib/shortcuts.test.ts` | Its tests |
| `src/components/overlay/OverlayHost.tsx` | Overlay stack: what `Esc` closes, and focus restore |
| `src/components/overlay/CommandPalette.tsx` | ⌘K UI |
| `src/components/overlay/GlobalSearch.tsx` | ⌘F UI |
| `src/components/overlay/ShortcutSheet.tsx` | `?` reference overlay |
| `src/styles/overlay.css` | Styles for the three overlays |

**Modified:** `src/lib/store.tsx` (history capture, undo/redo API, overlay state), `src/components/Shell.tsx` (skip link, roving tabindex, shortcut wiring), `src/components/ui/modal.tsx` (focus trap + restore + Esc), `src/lib/markdown.tsx` (link scheme validation), `src/components/ArchitectureCanvas.tsx` (keyboard path), `src/App.tsx` (ErrorBoundary, OverlayHost), `src/styles.css` (one new `@import`, before `responsive.css`).

---

## Task 1: Safety backlog — error boundary and markdown link scheme

**Files:**
- Create: `src/components/ErrorBoundary.tsx`, `src/components/ErrorBoundary.test.tsx`
- Modify: `src/lib/markdown.tsx:62`, `src/App.tsx`
- Test: `src/lib/markdown.test.tsx` (create if absent)

**Interfaces:**
- Produces: `<ErrorBoundary fallbackLabel={string}>{children}</ErrorBoundary>`; `safeLinkHref(href: string): string | undefined`

These two are unrelated to each other and to the rest of Phase 4, but both are logged safety defects and both are small. They go first so they are not squeezed out at the end.

### 1a — Markdown link scheme validation

`src/lib/markdown.tsx:62` renders links from **AI-generated** markdown into a `window.open` call with no scheme check. A model that returns `[click me](javascript:fetch('...'))` produces a link that executes when clicked. This is pre-existing and was verified byte-identical to the Phase 1 merge base, but it is a live sink for untrusted model output.

- [ ] **Step 1: Write the failing test**

Create `src/lib/markdown.test.tsx`:

```tsx
import { describe, expect, it } from "vitest";
import { safeLinkHref } from "./markdown";

describe("safeLinkHref", () => {
  it.each(["https://example.com/a", "http://example.com", "mailto:a@b.c"])(
    "allows %s",
    (href) => { expect(safeLinkHref(href)).toBe(href); },
  );

  // The sink is AI output. These are the shapes a model can emit that execute on click.
  it.each([
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    "  javascript:alert(1)",
    "java\tscript:alert(1)",
    "data:text/html;base64,PHNjcmlwdD4=",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
  ])("refuses %s", (href) => { expect(safeLinkHref(href)).toBeUndefined(); });

  it("refuses a scheme-relative URL, which inherits the page scheme", () => {
    expect(safeLinkHref("//evil.example.com")).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run it and see RED**

`npx vitest run src/lib/markdown.test.tsx` — expect "safeLinkHref is not exported".

- [ ] **Step 3: Implement**

In `src/lib/markdown.tsx`, above the component:

```tsx
/**
 * Markdown rendered here comes from a model, so a link href is untrusted input. Allow only
 * schemes that cannot execute: anything else returns undefined and the caller renders plain
 * text instead of a link. Control characters are stripped before matching because browsers
 * ignore them in schemes -- "java\tscript:" navigates just fine.
 */
const SAFE_LINK_SCHEME = /^(https?|mailto):/i;

export function safeLinkHref(href: string): string | undefined {
  // Strip whitespace and C0 controls before matching. Browsers ignore them inside a
  // scheme, so " javascript:" and "java\tscript:" both navigate; matching the raw string
  // would let either through. Write the range as an escape, never as a literal control
  // byte -- a raw NUL here turns this very plan file into binary and breaks grep on it.
  const cleaned = href.replace(/[\u0000-\u0020]/g, "");
  if (cleaned.startsWith("//")) return undefined;
  return SAFE_LINK_SCHEME.test(cleaned) ? href : undefined;
}
```

Then at the link render site (currently line 62), route through it: when `safeLinkHref` returns `undefined`, render the link **text** in a `<span>` rather than an anchor, so the reader still sees the content but nothing is clickable.

- [ ] **Step 4: Run and see GREEN**, then prove it bites: change `SAFE_LINK_SCHEME` to `/./` and confirm the seven refusal cases go red. Restore, and confirm with `git diff`.

### 1b — Error boundary

An uncaught render error currently unmounts the whole tree and leaves a blank window with unsaved work in memory.

- [ ] **Step 5: Write the failing test**

**How this is tested, and why it is not tested the obvious way.** `@testing-library/react` is not a dependency and Global Constraints forbid adding one; vitest runs `environment: "node"` (`vitest.config.ts:5`), so there is no DOM. `renderToStaticMarkup` does **not** rescue this either — server rendering does not invoke error boundaries, it rethrows — so a "child throws" test written that way would never reach the fallback.

Test the boundary as a **pure unit** instead: `getDerivedStateFromError` is a static method, so call it directly, and render the fallback element on its own by constructing it with error state already set.

```tsx
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ErrorBoundary } from "./ErrorBoundary";

describe("ErrorBoundary", () => {
  it("moves into the error state when a child throws", () => {
    expect(ErrorBoundary.getDerivedStateFromError(new Error("boom"))).toEqual({ failed: true });
  });

  it("renders its children while nothing has thrown", () => {
    const markup = renderToStaticMarkup(
      <ErrorBoundary fallbackLabel="Workspace"><p>fine</p></ErrorBoundary>,
    );
    expect(markup).toContain("fine");
    expect(markup).not.toContain("role=\"alert\"");
  });

  it("names the failed region in the fallback so the user knows what broke", () => {
    const boundary = new ErrorBoundary({ fallbackLabel: "Assurance workspace", children: null });
    boundary.state = { failed: true };
    const markup = renderToStaticMarkup(boundary.render() as React.ReactElement);
    expect(markup).toContain("role=\"alert\"");
    expect(markup).toContain("Assurance workspace");
  });

  // The fallback must not imply the work is gone -- it is still in memory, unsaved.
  it("tells the user their unsaved work may still be recoverable", () => {
    const boundary = new ErrorBoundary({ fallbackLabel: "Workspace", children: null });
    boundary.state = { failed: true };
    expect(renderToStaticMarkup(boundary.render() as React.ReactElement)).toContain("unsaved");
  });
});
```

This leaves the boundary's integration with React's own error plumbing unverified by test — an accepted, recorded gap. The capture step in Task 5 exercises the real app, where a render failure is immediately visible.

- [ ] **Step 6: See RED, implement, see GREEN**

`ErrorBoundary` is a class component (React has no hook equivalent). Its fallback must name the region that failed, offer a "Try again" button that resets the boundary state, and state plainly that unsaved work may remain — never silently swallow.

- [ ] **Step 7: Wrap the app**

In `src/App.tsx`, wrap the routed view in `<ErrorBoundary fallbackLabel={...}>` keyed on the current view so switching views clears a failed boundary. Wrap the `Assistant` separately — a model response should never take down the workspace.

- [ ] **Step 8: Verify and commit**

```bash
npx tsc --noEmit && npm run test:run && npm run build && npm run lint:styles
git add src/components/ErrorBoundary.tsx src/components/ErrorBoundary.test.tsx src/lib/markdown.tsx src/lib/markdown.test.tsx src/App.tsx
git commit -m "fix: validate markdown link schemes and contain render errors"
```

---

## Task 2: Undo and redo

**Files:**
- Create: `src/lib/history.ts`, `src/lib/history.test.ts`
- Modify: `src/lib/store.tsx`

**Interfaces:**
- Produces: `createHistory(limit?: number): History`; `History` with `push(snapshot: Project, label: string, at: number): void`, `undo(): HistoryEntry | undefined`, `redo(): HistoryEntry | undefined`, `canUndo(): boolean`, `canRedo(): boolean`, `clear(): void`, `size(): number`. `HistoryEntry = { snapshot: Project; label: string }`.
- Produces on the store context: `undo(): void`, `redo(): void`, `canUndo: boolean`, `canRedo: boolean`.

**Read `src/lib/store.tsx:267-292` before starting.** `updateProject` is the single choke point and `mutateProject` delegates to it, so history needs no call-site changes anywhere.

### The StrictMode trap — this is the whole difficulty of this task

`updateProject` captures history from inside `setCurrent((prev) => ...)`. **React StrictMode is on** (`src/main.tsx:7`) and deliberately invokes state updaters **twice** in development. Pushing to a history stack inside that updater therefore records every change twice in dev and once in prod — a bug that only appears in one environment, which is the worst kind.

Capture history **outside** the updater. `updateProject` already closes over what it needs; read the current project from a ref (`currentRef` already exists at `store.tsx:~150`) and push before calling `setCurrent`. The history object itself lives in a `useRef`, not `useState`, so pushing does not re-render.

- [ ] **Step 1: Write the failing tests for the pure ring buffer**

```ts
import { describe, expect, it } from "vitest";
import { createHistory } from "./history";
import type { Project } from "./types";

function project(name: string): Project {
  return { id: "p1", name } as Project;
}

describe("createHistory", () => {
  it("is empty to start", () => {
    const history = createHistory();
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(false);
    expect(history.undo()).toBeUndefined();
  });

  it("returns the snapshot pushed before the change being undone", () => {
    const history = createHistory();
    history.push(project("before"), "Rename asset", 1_000);
    expect(history.canUndo()).toBe(true);
    expect(history.undo()?.snapshot.name).toBe("before");
  });

  it("carries the label back so a toast can name what was undone", () => {
    const history = createHistory();
    history.push(project("a"), "Delete threat scenario", 1_000);
    expect(history.undo()?.label).toBe("Delete threat scenario");
  });

  // Coalescing: typing a name one character at a time must not fill the stack.
  it("coalesces pushes inside the 500ms window into one entry", () => {
    const history = createHistory();
    history.push(project("a"), "Edit", 1_000);
    history.push(project("ab"), "Edit", 1_200);
    history.push(project("abc"), "Edit", 1_400);
    expect(history.size()).toBe(1);
    // The FIRST snapshot is kept -- undo must return to before the whole burst.
    expect(history.undo()?.snapshot.name).toBe("a");
  });

  it("starts a new entry once the window has passed", () => {
    const history = createHistory();
    history.push(project("a"), "Edit", 1_000);
    history.push(project("b"), "Edit", 1_600);
    expect(history.size()).toBe(2);
  });

  it("does not coalesce across different labels even inside the window", () => {
    const history = createHistory();
    history.push(project("a"), "Edit name", 1_000);
    history.push(project("b"), "Delete asset", 1_100);
    expect(history.size()).toBe(2);
  });

  it("bounds the buffer at its limit, discarding the oldest", () => {
    const history = createHistory(3);
    for (let index = 0; index < 5; index++) history.push(project(`p${index}`), `Edit ${index}`, index * 1_000);
    expect(history.size()).toBe(3);
    // p0 and p1 fell off the back; the oldest reachable is p2.
    history.undo(); history.undo();
    expect(history.undo()?.snapshot.name).toBe("p2");
  });

  it("redoes what was undone", () => {
    const history = createHistory();
    history.push(project("a"), "Edit", 1_000);
    history.push(project("b"), "Edit", 2_000);
    history.undo();
    expect(history.canRedo()).toBe(true);
    expect(history.redo()?.snapshot.name).toBe("b");
  });

  it("drops the redo stack once a new change is pushed", () => {
    const history = createHistory();
    history.push(project("a"), "Edit", 1_000);
    history.push(project("b"), "Edit", 2_000);
    history.undo();
    history.push(project("c"), "Edit", 3_000);
    expect(history.canRedo()).toBe(false);
  });

  it("clears both stacks", () => {
    const history = createHistory();
    history.push(project("a"), "Edit", 1_000);
    history.undo();
    history.clear();
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(false);
  });
});
```

Note the timestamps are **passed in**, never read from the clock. That keeps the coalescing tests deterministic and the module pure.

- [ ] **Step 2: Run and see RED.** `npx vitest run src/lib/history.test.ts`

- [ ] **Step 3: Implement `src/lib/history.ts`**

A ring buffer of at most `limit` (default 50) entries plus a redo stack. `push` compares `at` against the previous push's timestamp and its label; within 500 ms **and** the same label, it keeps the existing entry (the older snapshot) and only updates the timestamp. Snapshots are stored as given — the caller decides whether to clone.

- [ ] **Step 4: Run and see GREEN.**

- [ ] **Step 5: Wire it into the store**

In `store.tsx`: a `useRef` holding `createHistory()`; `undo`/`redo` callbacks that pop an entry and `setCurrent` it directly (bypassing `updateProject` so the restore is not itself recorded, but still scheduling the save); `canUndo`/`canRedo` in `useState` so consumers re-render; `history.current.clear()` in `openProject` and `closeProject`.

`updateProject` gains a `label` parameter with a default, and pushes `structuredClone(currentRef.current)` **before** `setCurrent`.

- [ ] **Step 6: Write the store-level tests**

Test through `updateProject`/`mutateProject` directly, not through the UI. At minimum: a mutation then undo restores the prior value; undo then redo returns to the mutated value; opening a different project clears the stack; and — the StrictMode guard — **calling the updater function twice records only one history entry.**

- [ ] **Step 7: Prove the StrictMode guard bites**

Move the `history.push` call inside the `setCurrent` updater, run the suite, and confirm the "records only one entry" test goes red. Restore it and confirm with `git diff`. **Report this result** — it is the reason this task is shaped the way it is.

- [ ] **Step 8: Verify and commit**

```bash
npx tsc --noEmit && npm run test:run && npm run build && npm run lint:styles
git add src/lib/history.ts src/lib/history.test.ts src/lib/store.tsx
git commit -m "feat: undo and redo over the project mutation choke point"
```

---

## Task 3: The fuzzy scorer

**Files:**
- Create: `src/lib/fuzzy.ts`, `src/lib/fuzzy.test.ts`

**Interfaces:**
- Produces: `fuzzyScore(query: string, target: string): number` — `0` means no match; higher is better. `fuzzyRank<T>(query: string, items: T[], key: (item: T) => string): T[]` — filters out non-matches and sorts best-first, **stable** for equal scores.

A leaf module with no imports. Both the palette and global search depend on it, so it lands before either.

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from "vitest";
import { fuzzyRank, fuzzyScore } from "./fuzzy";

describe("fuzzyScore", () => {
  it("returns 0 when the query is not a subsequence of the target", () => {
    expect(fuzzyScore("zzz", "Assurance case")).toBe(0);
  });

  it("matches a subsequence that is not contiguous", () => {
    expect(fuzzyScore("asc", "Assurance case")).toBeGreaterThan(0);
  });

  it("is case-insensitive", () => {
    expect(fuzzyScore("ASC", "Assurance case")).toBeGreaterThan(0);
  });

  it("returns 0 for an empty query so callers can show their default list", () => {
    expect(fuzzyScore("", "anything")).toBe(0);
  });

  // Ranking properties -- these are what make the palette feel right, so pin them.
  it("scores a contiguous run above the same letters scattered", () => {
    expect(fuzzyScore("cas", "case file")).toBeGreaterThan(fuzzyScore("cas", "c a s"));
  });

  it("scores a word-boundary match above a mid-word one", () => {
    expect(fuzzyScore("ac", "assurance case")).toBeGreaterThan(fuzzyScore("ac", "black cat trap"));
  });

  it("scores a prefix match above a later match", () => {
    expect(fuzzyScore("rep", "Reports")).toBeGreaterThan(fuzzyScore("rep", "Threat report"));
  });

  it("does not overflow on a long target", () => {
    expect(Number.isFinite(fuzzyScore("a", "a".repeat(5_000)))).toBe(true);
  });
});

describe("fuzzyRank", () => {
  it("drops non-matches", () => {
    expect(fuzzyRank("rep", ["Reports", "Settings"], (s) => s)).toEqual(["Reports"]);
  });

  it("orders best first", () => {
    const ranked = fuzzyRank("cas", ["Threat case notes", "Case"], (s) => s);
    expect(ranked[0]).toBe("Case");
  });

  it("is stable for equal scores, so an unrelated edit cannot reshuffle the list", () => {
    const items = ["alpha", "alpaca"];
    const ranked = fuzzyRank("alp", items, (s) => s);
    const rankedAgain = fuzzyRank("alp", items, (s) => s);
    expect(ranked).toEqual(rankedAgain);
  });

  it("returns everything unchanged for an empty query", () => {
    const items = ["b", "a"];
    expect(fuzzyRank("", items, (s) => s)).toEqual(items);
  });
});
```

- [ ] **Step 2: Run and see RED.**

- [ ] **Step 3: Implement.** A single left-to-right pass: walk the target, advance the query pointer on a match, and accumulate a score that rewards consecutive matches, matches at index 0, and matches right after a space or punctuation. Return 0 unless every query character was consumed. Keep it under 40 lines.

**One trap worth naming, because the obvious implementation fails a stated test.** `fuzzyScore("", x)` is `0` — there is nothing to match, so there is nothing to score — but `fuzzyRank("", items)` must return **every** item, because the palette shows its full list before you type. If `fuzzyRank` simply filters on `score > 0` those two disagree and the empty-query rank test fails. Special-case the empty query in `fuzzyRank` explicitly.

- [ ] **Step 4: Run and see GREEN.**

- [ ] **Step 5: Verify and commit**

```bash
npx tsc --noEmit && npm run test:run && npm run build && npm run lint:styles
git add src/lib/fuzzy.ts src/lib/fuzzy.test.ts
git commit -m "feat: add a dependency-free fuzzy subsequence scorer"
```

---

## Task 4: Shortcut matching and the overlay stack

**Files:**
- Create: `src/lib/shortcuts.ts`, `src/lib/shortcuts.test.ts`, `src/components/overlay/OverlayHost.tsx`, `src/styles/overlay.css`
- Modify: `src/lib/store.tsx`, `src/styles.css`, `src/components/ui/modal.tsx`

**Interfaces:**
- Produces: `type ShortcutId = "palette" | "search" | "save" | "undo" | "redo" | "assistant" | "shortcuts" | "view1" ... "view8"`; `matchShortcut(event: KeyboardEvent, platform: "mac" | "other"): ShortcutId | undefined`; `SHORTCUTS: { id: ShortcutId; keys: string; label: string; group: string }[]`.
- Produces on the store context: `overlay: OverlayId | null`, `openOverlay(id: OverlayId): void`, `closeOverlay(): void`, where `OverlayId = "palette" | "search" | "shortcuts"`.

This task defines `Esc` ordering and focus restoration **once**, so the palette, search and shortcut sheet all inherit it rather than each inventing their own.

- [ ] **Step 1: Write the failing tests for matching**

```ts
import { describe, expect, it } from "vitest";
import { matchShortcut, SHORTCUTS } from "./shortcuts";

function key(init: Partial<KeyboardEvent> & { key: string }): KeyboardEvent {
  return { metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...init } as KeyboardEvent;
}

describe("matchShortcut", () => {
  it("uses Cmd on mac", () => {
    expect(matchShortcut(key({ key: "k", metaKey: true }), "mac")).toBe("palette");
  });

  it("uses Ctrl elsewhere", () => {
    expect(matchShortcut(key({ key: "k", ctrlKey: true }), "other")).toBe("palette");
  });

  // The cross-platform trap: Ctrl+K on a mac is a real terminal/emacs binding and must not
  // steal the palette, and Cmd+K on Windows does not exist.
  it("ignores Ctrl+K on mac", () => {
    expect(matchShortcut(key({ key: "k", ctrlKey: true }), "mac")).toBeUndefined();
  });

  it("ignores a bare key with no modifier", () => {
    expect(matchShortcut(key({ key: "k" }), "mac")).toBeUndefined();
  });

  it("distinguishes redo from undo by shift", () => {
    expect(matchShortcut(key({ key: "z", metaKey: true }), "mac")).toBe("undo");
    expect(matchShortcut(key({ key: "z", metaKey: true, shiftKey: true }), "mac")).toBe("redo");
  });

  it("maps the number row to workspace switching", () => {
    expect(matchShortcut(key({ key: "1", metaKey: true }), "mac")).toBe("view1");
    expect(matchShortcut(key({ key: "8", metaKey: true }), "mac")).toBe("view8");
  });

  it("has no ninth workspace binding", () => {
    expect(matchShortcut(key({ key: "9", metaKey: true }), "mac")).toBeUndefined();
  });

  it("treats ? as unmodified", () => {
    expect(matchShortcut(key({ key: "?" }), "mac")).toBe("shortcuts");
  });
});

describe("SHORTCUTS", () => {
  it("documents every id matchShortcut can return", () => {
    // The sheet is the discoverability surface; a binding missing from it is invisible.
    const documented = new Set(SHORTCUTS.map((s) => s.id));
    for (const id of ["palette", "search", "save", "undo", "redo", "assistant", "shortcuts"]) {
      expect(documented.has(id as never)).toBe(true);
    }
  });

  it("lists no duplicate key combinations", () => {
    const keys = SHORTCUTS.map((s) => s.keys);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
```

- [ ] **Step 2: See RED, implement `shortcuts.ts`, see GREEN.**

`matchShortcut` must return `undefined` when the event target is a text input **and** the shortcut is a bare key like `?` — a question mark typed into a field must not open the sheet. Either read `event.target` inside the function or add a **third** parameter for it (`platform` is already the second); whichever you choose, test both the typing-in-a-field case and the same key pressed outside one.

Note this cuts the other way for the modified shortcuts: `⌘K` and `⌘F` must still work while a text field has focus, or the palette becomes unreachable exactly when a user is mid-edit. Test that too — it is the case a naive "ignore everything while typing" guard breaks.

- [ ] **Step 3: Add overlay state to the store**

`overlay`, `openOverlay`, `closeOverlay`. Only one overlay is open at a time — opening one replaces the other. `closeOverlay` restores focus to whatever was focused when the overlay opened; store that element in a ref.

- [ ] **Step 4: Build `OverlayHost`**

Renders the active overlay. Owns the single `keydown` listener on `document`. `Esc` closes the topmost overlay and nothing else; when no overlay is open, `Esc` is left alone so modals keep their own behaviour.

- [ ] **Step 5: Give `Modal` a focus trap, focus restore and Esc**

`src/components/ui/modal.tsx` currently has none (read it — it is 24 lines). On open: remember `document.activeElement`, move focus to the first focusable element in the modal. While open: `Tab` and `Shift+Tab` cycle within the modal. On close: restore focus. `Esc` calls `onClose`.

- [ ] **Step 6: Style and wire**

`src/styles/overlay.css`, imported in `src/styles.css` **before** `responsive.css`. Every colour, size and radius via a token. Any `@media` block goes in `responsive.css`, not here.

- [ ] **Step 7: Verify and commit**

```bash
npx tsc --noEmit && npm run test:run && npm run build && npm run lint:styles
git add src/lib/shortcuts.ts src/lib/shortcuts.test.ts src/components/overlay src/styles/overlay.css src/styles.css src/lib/store.tsx src/components/ui/modal.tsx
git commit -m "feat: add shortcut matching, an overlay stack and a modal focus trap"
```

---

## Task 5: The command palette

**Files:**
- Create: `src/lib/commands.ts`, `src/lib/commands.test.ts`, `src/components/overlay/CommandPalette.tsx`
- Modify: `src/components/overlay/OverlayHost.tsx`, `src/styles/overlay.css`

**Interfaces:**
- Consumes: `fuzzyRank` (Task 3), `openOverlay`/`closeOverlay` (Task 4).
- Produces: `interface Command { id: string; label: string; group: string; run(): void; enabled?(): boolean }`; `baseCommands(app: AppContext): Command[]`.

Spec §4.1's base set: navigate to each workspace; create, open (fuzzy over project names) and close a project; add asset, damage scenario, threat scenario, attack path; toggle theme; toggle density; toggle the assistant; export JSON and Markdown; print the report; open settings.

- [ ] **Step 1: Write the failing tests**

Test `baseCommands` against a stub context — that every command has a unique `id`, a non-empty `label` and a `group`; that project-scoped commands report `enabled() === false` with no open project (a palette that offers "Add asset" with nothing open is a bug); and that a navigation command exists for every view.

**On that last one — a TypeScript union does not exist at runtime, so you cannot iterate `View`.** Getting the property we actually want ("adding a ninth view breaks something loudly") needs a runtime array with a compile-time guard. Add this next to the `View` union in `src/lib/store.tsx`:

```ts
export const VIEWS = [
  "dashboard", "tara", "architecture", "safety",
  "assurance", "library", "reports", "settings",
] as const satisfies readonly View[];

// A new View member that is missing from VIEWS is a type error here, not a silent gap.
type AllViewsListed = Exclude<View, typeof VIEWS[number]> extends never ? true : never;
const _allViewsListed: AllViewsListed = true;
void _allViewsListed;
```

Then iterate `VIEWS` in the test. If `Shell.tsx`'s `NAV` array can cheaply derive its order from `VIEWS` too, do that; if it cannot without churn, leave `NAV` alone and say so.

- [ ] **Step 2: See RED, implement, see GREEN.**

- [ ] **Step 3: Build the palette UI**

Per spec §4.1: results grouped by category, keyboard-navigable, `aria-activedescendant` on the input with the list as a `role="listbox"` and options as `role="option"`. `Enter` runs the highlighted command and closes; `Esc` closes via the overlay host. Disabled commands render but are not selectable.

- [ ] **Step 4: Capture it and look at it** — both themes, 1440×900. Read the PNGs.

- [ ] **Step 5: Verify and commit**

```bash
npx tsc --noEmit && npm run test:run && npm run build && npm run lint:styles
git add src/lib/commands.ts src/lib/commands.test.ts src/components/overlay src/styles/overlay.css
git commit -m "feat: add the command palette"
```

---

## Task 6: Global search

**Files:**
- Create: `src/lib/search.ts`, `src/lib/search.test.ts`, `src/components/overlay/GlobalSearch.tsx`
- Modify: `src/components/overlay/OverlayHost.tsx`, `src/styles/overlay.css`

**Interfaces:**
- Consumes: `fuzzyRank` (Task 3).
- Produces: `type SearchHit = { kind: SearchKind; id: string; label: string; context: string; view: View };` `searchProject(project: Project, query: string): SearchHit[]`.

Spec §4.3: across items, assets, damage scenarios, threat scenarios, attack paths, mitigations, architecture elements, flows, hazardous events, **goals and claims**. Results grouped by type; selecting one navigates to the record with it selected.

- [ ] **Step 1: Write the failing tests**

Use the fixture builders in `src/lib/__fixtures__/project.ts` (read it first — the `make*` helpers spread their `over` argument **after** the factory call, which is load-bearing because `newAttackPath` does not copy `damageScenarioId`).

Cover: every one of the eleven record kinds is reachable; a query matching nothing returns `[]`; each hit carries the `view` that record lives in; and — the case worth pinning — **a project with no assurance case does not throw**, using `src/lib/__fixtures__/pre-phase-3-project.json`, which exists for exactly this.

Do not write a test that asserts only `results.length > 0` on a fixture where every kind matches — that passes if ten of the eleven kinds are missing. Assert the set of `kind` values present.

- [ ] **Step 2: See RED, implement, see GREEN.**

- [ ] **Step 3: Build the search UI**, grouped by kind, same listbox semantics as the palette.

- [ ] **Step 4: Capture and look**, both themes.

- [ ] **Step 5: Verify and commit**

```bash
npx tsc --noEmit && npm run test:run && npm run build && npm run lint:styles
git add src/lib/search.ts src/lib/search.test.ts src/components/overlay src/styles/overlay.css
git commit -m "feat: add project-wide global search"
```

---

## Task 7: Remaining bindings and the shortcut sheet

**Files:**
- Create: `src/components/overlay/ShortcutSheet.tsx`
- Modify: `src/components/Shell.tsx`, `src/components/overlay/OverlayHost.tsx`, `src/lib/commands.ts`, `src/styles/overlay.css`

Wire the bindings Task 4 defined but nothing yet consumes: `⌘S` force save (`app.saveNow`), `⌘Z`/`⌘⇧Z` (Task 2's `undo`/`redo`), `⌘1`–`⌘8` workspace switching, `⌘\` assistant, `?` sheet.

**The text-input rule from spec §4.2 is the fiddly part.** When focus is inside a text input, the browser's native undo handles the first step and app-level undo takes over only once the field's own history is exhausted. Implement by **not** calling `preventDefault` until the input reports no further native undo. If you cannot detect that reliably across browsers, say so in your report and implement the honest fallback — let the input own `⌘Z` entirely while focused — rather than shipping something that silently loses a keystroke.

- [ ] **Step 1** Write tests for the sheet's content: it lists every entry in `SHORTCUTS`, grouped, with no duplicate key strings.
- [ ] **Step 2** See RED, implement the sheet, see GREEN.
- [ ] **Step 3** Wire the bindings in `Shell.tsx` through `matchShortcut`. Add a "Keyboard shortcuts" command to the palette and a link in Settings.
- [ ] **Step 4** Add a toast on undo/redo naming the action, per spec §4.2.
- [ ] **Step 5** Capture and look, both themes.
- [ ] **Step 6** Verify and commit: `git commit -m "feat: wire the full keyboard shortcut set and reference sheet"`

---

## Task 8: Accessibility pass

**Files:**
- Modify: `src/components/Shell.tsx`, `src/components/Assistant.tsx`, `src/components/ui/toast.tsx`, `src/styles/base.css`, and the icon-only controls found in Step 1.

Spec §4.5, minus the canvas (Task 9):

- `aria-live="polite"` on the assistant's streaming region, the save indicator and the toast host; `aria-live="assertive"` on save errors.
- Focus trap and restore in `Modal` — **already done in Task 4**; verify it, do not redo it.
- Roving tabindex on the sidebar nav.
- A skip link to main content.
- Every icon-only control carries an `aria-label`; several currently rely on `title` alone.

- [ ] **Step 1: Inventory** — grep for `IconBtn` uses and any `<button>` whose only child is an icon; list every one missing `aria-label`. Put the list in your report.
- [ ] **Step 2** Write tests asserting the live regions exist with the right politeness, and that the skip link is the first focusable element in the DOM.
- [ ] **Step 3** See RED, implement, see GREEN.
- [ ] **Step 4** Capture with focus visible on the skip link and on the nav, both themes, and confirm the focus rings meet contrast against both surfaces.
- [ ] **Step 5** Verify and commit: `git commit -m "feat: add live regions, a skip link and roving nav focus"`

---

## Task 9: Architecture canvas keyboard path

**Files:**
- Modify: `src/components/ArchitectureCanvas.tsx`, `src/styles/views.css`

Spec §4.5: elements and flows are reachable in a documented order, selectable with `Enter`, and the selected interaction is announced.

The canvas is currently mouse-only. Order elements by their `initialPosition` reading order (top-to-bottom, left-to-right) and flows after them, so tab order matches what the eye does. Announce the selection through an `aria-live="polite"` region naming the element or the flow's source → target.

- [ ] **Step 1** Write tests for the ordering function — a pure helper that takes the architecture and returns the focus order. Pin the reading order explicitly with a fixture whose positions are deliberately out of array order, so a test that merely returned the input array would fail.
- [ ] **Step 2** See RED, implement, see GREEN.
- [ ] **Step 3** Wire keyboard focus and `Enter` selection into the canvas.
- [ ] **Step 4** Capture with a flow selected via keyboard, both themes.
- [ ] **Step 5** Verify and commit: `git commit -m "feat: make the architecture canvas keyboard reachable"`

---

## Task 10: Clear the deferred backlog

**Files:** several small edits, listed below.

Every item here was found and logged during phases 1–3 and deliberately deferred. They are batched because each is a small independent edit; review them as one diff.

- [ ] **Step 1: Apply each**

1. `src/components/assurance/GoalsPanel.tsx:50-52` — the doc comment on `threatImpactValue` says "(1 when it has none)" but the code returns `assetMaxImpact(asset)`. **The code is right; correct the comment.**
2. `CAL_QUALIFIER` is declared twice, byte-identically — exported at `src/lib/reporting.ts:50` and re-declared locally at `src/components/assurance/GoalsPanel.tsx:34`. Import the exported one and delete the local copy.
3. `AttackVector` label drift for the same enum value: "Adjacent network" (`GoalsPanel.tsx:29`) versus "Adjacent" (`ReportDocument.tsx:25`, `engine.ts:677`). Pick one, put it in a single exported constant, use it in all three.
4. `src/lib/engine.ts:677` — `push("| Impact band \ Attack vector | …")`. `\<space>` is an identity escape in a JS string, so the backslash is dropped and the header renders "Impact band  Attack vector". Escape it (`\\`). The same pattern exists at `engine.ts:665`; fix both.
5. `src/views/Assurance.tsx:43` — `"Needs attention"` is unreachable, because every check in `assuranceReadiness` resolves to `passed` or `blocking`, never `warning`. Either remove the branch or give some check a `warning` state; **decide which and say why** — do not leave dead code with a comment.
6. `reportExport`'s `treatmentDecisions[].residualRisk` is populated even when `hasDecision` is false. The JSDoc tells renderers not to show it, but the JSON export ships it to consumers who never read the JSDoc. Omit the field when `hasDecision` is false.
7. Claim status renders raw and lowercase in both report surfaces (`ReportDocument.tsx:353`, `engine.ts:593`) where the app uses `STATUS_LABELS`. Use the labels.
8. `formatDate` is duplicated three times (`EvidenceLedger.tsx:25`, `TreatmentPanel.tsx:57`, `ClaimsPanel.tsx:37`) — all byte-identical. Hoist to one shared module and import it.
9. `TreatmentPanel`'s `draftStore` is never pruned: entries are removed only on Save, Clear or Discard, so a draft abandoned by navigating away — or one whose attack path was deleted — persists for the life of the process. Add a sweep that drops drafts whose `pathId` no longer exists in the project.
10. `TreatmentPanel.tsx:373` — `{existing?.decidedAt &&<span` is missing a space after `&&`.
11. `ReportDocument.test.tsx:133` — the test named "still renders every claim row when no goal is deleted" runs on a fixture that **does** contain a deleted goal. The assertions are right; rename it.

- [ ] **Step 2: Add the two missing regression guards**

Phase 3's fix round left two changes with no test coverage, both verified by the reviewer as "correct as written, simply unguarded":
- `TreatmentPanel.tsx`'s `attackFeasibility(..., "max")` — reverting it to `app.feasibilityMethod` currently leaves the suite green.
- `draftStore`'s per-project keying — dropping `projectId` from `draftKey` currently leaves the suite green, and that is the cross-project draft leak.

Write a test for each. Prove both bite by making exactly those reversions and confirming red.

- [ ] **Step 3: Verify and commit**

```bash
npx tsc --noEmit && npm run test:run && npm run build && npm run lint:styles
git commit -m "fix: clear the deferred correctness and consistency backlog"
```

---

---

## Task 11: Record-level selection for search results

**Added during execution.** Spec §4.3 requires that selecting a search result "navigates directly to the record **with it selected**". Task 6 delivered workspace-level navigation only, because this plan's file list for that task did not include the store or any view — a defect in the plan, not in the task.

A review costed the remaining work and found the kinds split into tiers that do **not** line up with traffic. That matters: the obvious "do the highest-traffic kinds first" is wrong here, because the highest-traffic kinds are precisely the expensive ones. This task is the tier that has a selection concept today; Task 12 is the tier that does not.

**Files:**
- Modify: `src/lib/store.tsx`, `src/components/overlay/OverlayHost.tsx`, `src/views/Architecture.tsx`, `src/views/FunctionalSafety.tsx`, `src/views/Assurance.tsx`, `src/components/assurance/GoalsPanel.tsx`, `src/components/assurance/ClaimsPanel.tsx`, `src/views/TARAView.tsx`
- Test: `src/lib/store.test.ts`

**Prerequisite, already delivered:** `SearchHit` now carries ancestor ids (`itemId`, `assetId`, `threatId` where they apply). Before that, every consumer had to re-traverse the project to re-derive what `collectSearchHits` already had in scope and discarded.

**Interfaces:**
- Produces on the store: `pendingSelection: SearchHit | null`, `setPendingSelection(hit: SearchHit | null): void`, `consumePendingSelection(): SearchHit | null`

- [ ] **Step 1: Add `pendingSelection` to the store**

One field carrying the whole enriched hit, not `{kind, id}` — the ancestry is what the consumers need.

- [ ] **Step 2: Set it at the call site**

`OverlayHost.tsx` already calls `app.setView(hit.view)` on select; set the pending selection alongside it. Views unmount on switch (`App.tsx` is a chain of `app.view === "x" && <View />`), so `setView` and `setPendingSelection` batch into one render and the target view mounts with the value already present.

- [ ] **Step 3: Consume it in each Tier-1 view**

**Read-and-clear in an effect, never in the render body** — the app autosaves on a 700 ms debounce and a render-path write causes a loop.

```tsx
useEffect(() => {
  const pending = app.consumePendingSelection();
  if (!pending) return;
  // apply per-view selection from pending
}, [app]);
```

Per view:
- `Architecture.tsx` — `selection: {kind: "element" | "flow"; id} | null`. `hit.kind` maps 1:1 onto the existing discriminant. Also `setMode("design")` so the inspector is visible.
- `FunctionalSafety.tsx` — `selectedEventId` plus `tab`. The exact pair is already set together elsewhere in that file. Its reconcile effect only fires when the id is *missing*, so it will not clobber a valid pending id.
- `Assurance.tsx` + `GoalsPanel.tsx` / `ClaimsPanel.tsx` — set the tab, then the panel's own selection. Both panels call `useApp()` themselves, so they read the store directly; no prop drilling.
- `TARAView.tsx` — **the one place a single store field is awkward.** It already resets `selectedItemId` to `project.items[0]` on mount. A separate pending effect declared after it wins in the same commit, but that is a fragile ordering dependency. **Fold the pending read into that existing effect** (`setSelectedItemId(pending?.itemId ?? firstItem?.id ?? null)`) rather than racing it.

- [ ] **Step 4: Test what is testable without a DOM**

The store field and `consumePendingSelection`'s read-and-clear semantics are pure and belong in `store.test.ts` — including that a second call returns `null`. The per-view effects are not reachable under `environment: "node"`; say so rather than implying coverage.

- [ ] **Step 5: Capture**

Drive search, select a hit of each Tier-1 kind, and confirm the record is actually selected on arrival. 1440×900, both themes. This is the step that proves the feature, because the unit tests cannot.

- [ ] **Step 6: Verify and commit**

```bash
npx tsc --noEmit && npm run test:run && npm run build && npm run lint:styles
git commit -m "feat: select the record a search result points at, not just its workspace"
```

---

## Task 12: A selection affordance for records inside the asset editor

**Added during execution, and deliberately separate from Task 11.**

Four of search's eleven kinds — damage scenarios, threat scenarios, attack paths and mitigations — have **no selection concept anywhere in the app today**. They render as rows inside `AssetEditor`, whose only per-record state is `expandedThreats: Set<string>`. `TARAView`'s `selectedThreatId` looks like it might serve, but it is dead: only ever set to `null`, and only read to build the Assistant's context.

So this is not wiring; it is inventing a highlight-a-record affordance that does not exist, plus auto-expanding the parent threat for attack paths and mitigations. It needs its own visual design pass and its own review, which is why it is not folded into Task 11.

In any real TARA these four are the **most numerous records by an order of magnitude**, so this is where search's value is concentrated — but it is also the largest piece of work, and shipping Task 11 without it is still a clear improvement over workspace-only navigation.

**Files:**
- Modify: `src/components/builder/AssetEditor.tsx`, `src/views/TARAView.tsx`, `src/styles/views.css`

- [ ] **Step 1: Design the affordance**

A highlighted row plus scroll-into-view, consistent with how selection reads elsewhere in the app. For an attack path or a mitigation, the parent threat must auto-expand first — a highlight inside a collapsed section is invisible.

- [ ] **Step 2: Decide what happens to `selectedThreatId`**

It is currently dead code with a live reader (the Assistant context). Either make it the real selection state this task needs, or remove it and introduce something honest. Do not leave a third state that looks like selection and is not.

- [ ] **Step 3: Consume `pendingSelection` for the four kinds**

Same read-and-clear-in-an-effect discipline as Task 11.

- [ ] **Step 4: Capture**

Select a damage scenario, a threat, an attack path and a mitigation from search, and show each arriving highlighted with its ancestors expanded. Both themes, 1440×900.

- [ ] **Step 5: Verify and commit**

```bash
npx tsc --noEmit && npm run test:run && npm run build && npm run lint:styles
git commit -m "feat: highlight the damage scenario, threat, attack path or mitigation a search result names"
```

## Not in this plan — and why

**The feasibility-method desync.** Settings offers `max | average`, but `attackPathRisk` (`engine.ts:193`) and `residualRisk` (`treatment.ts:30`) hardcode `"max"` while parts of the report use the chosen method. Two resolutions exist and they are not equivalent: making risk follow the setting changes the ratings of **already-signed** projects — a migration event — while making the display use `max` everywhere removes a feature. That is a product decision for the user, not an implementation choice, and it is recorded here so it is not silently dropped.

**Verifying the CAL table.** `CAL_TABLE`'s 16 cell values are transcribed in the style of ISO/SAE 21434 Annex D and have **not** been checked against the standard text. Confirming them requires a copy of ISO/SAE 21434:2021, which no amount of engineering substitutes for.

---

## Phase 4 Definition of Done

- [ ] `npm run test:run` passes; new tests cover the fuzzy scorer, the command registry, undo coalescing and history bounds, shortcut matching and project search
- [ ] The store's history behaviour is tested through `updateProject`/`mutateProject` directly, not through the UI
- [ ] Undo records **one** entry per user action under StrictMode's double-invoked updaters, proved by mutation
- [ ] `RISK_MATRIX`, `ASIL_TABLE`, `CAL_TABLE` and `GENERATED_FEASIBILITY` are unchanged, and their literal-duplicate tests still compare against their own literals
- [ ] `npm run lint:styles` exits 0; no hardcoded colour or size in any new CSS **or inline `style={{...}}` prop**
- [ ] Every overlay traps focus, restores it on close, and closes on `Esc`
- [ ] Every icon-only control has an `aria-label`
- [ ] The report sheet is still light in dark theme, and the print PDF still paginates without overflow
- [ ] Captures exist at 1440×900 in both themes for the palette, search, the shortcut sheet and the canvas keyboard path, and each was actually looked at
