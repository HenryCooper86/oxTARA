// Shell's accessibility surface (Task 8, Spec §4.5): the skip link, the
// roving-tabindex sidebar nav, and the two save-status live regions.
//
// `Shell` itself reads `useApp()`, which needs `AppProvider` -- and unlike
// most of this repo's other component tests (which sidestep that by taking
// plain props instead), `AppProvider`'s own render phase turns out not to
// touch anything `renderToStaticMarkup` can't handle under this vitest
// config's "node" environment (no real DOM; see store.test.ts's harness()
// comment for the general limitation). So the first block below renders the
// real `<AppProvider><Shell>...</Shell></AppProvider>` tree to prove the
// actual wiring in Shell.tsx -- not just that the extracted pieces work in
// isolation -- and the rest exercises `SidebarNav`, `SaveIndicator` and
// `nextNavIndex` directly with plain props, which is what remains testable
// once real key/focus events (not just render output) are involved.
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AppProvider } from "../lib/store";
import { NAV } from "../lib/nav";
import { Shell, SidebarNav, SaveIndicator, nextNavIndex } from "./Shell";
// The literal text of Shell.tsx, for the source-level keydown-listener guard
// below -- Vite's `?raw` suffix imports a module's file content as a plain
// string (typed via vite/client, referenced from src/vite-env.d.ts). Same
// technique as store.test.ts's "applyCurrent invariant" describe block.
import shellSource from "./Shell.tsx?raw";

function renderShell() {
  return renderToStaticMarkup(
    <AppProvider>
      <Shell><div>routed view</div></Shell>
    </AppProvider>,
  );
}

describe("Shell (rendered inside AppProvider)", () => {
  it("puts the skip link first in the DOM, before the brand/nav/topbar", () => {
    const markup = renderShell();
    expect(markup.startsWith('<a href="#main-content"')).toBe(true);
  });

  it("gives the skip link a real accessible name and points it at #main-content", () => {
    const markup = renderShell();
    expect(markup).toContain('<a href="#main-content" class="skip-link sr-only">Skip to main content</a>');
  });

  it("makes #main-content a real, programmatically-focusable target for the skip link", () => {
    const markup = renderShell();
    expect(markup).toContain('<main id="main-content" tabindex="-1"');
  });

  it("renders exactly one tabIndex=0 nav item -- the sidebar nav is a single tab stop", () => {
    const markup = renderShell();
    expect(markup.match(/tabindex="0"/g) ?? []).toHaveLength(1);
  });

  it("renders two save-status live regions, polite and assertive, both empty while idle", () => {
    const markup = renderShell();
    // No project is open yet in a freshly-mounted AppProvider, so saveState
    // is "idle" -- both regions exist (present from the start, per the
    // aria-live subtlety in Task 8's brief) but carry no text yet.
    expect(markup).toContain('<span class="sr-only" aria-live="polite" aria-atomic="true"></span>');
    expect(markup).toContain('<span class="sr-only" aria-live="assertive" aria-atomic="true"></span>');
  });
});

describe("SidebarNav", () => {
  const baseProps = {
    items: NAV,
    hasProject: true,
    onSelect: () => {},
    priorityRisks: 0,
    pendingEvidence: 0,
    pendingSafety: 0,
  };

  it("renders exactly one tabIndex=0, on the active item, when nothing has been focused yet", () => {
    const markup = renderToStaticMarkup(<SidebarNav {...baseProps} activeView="architecture" />);
    expect(markup.match(/tabindex="0"/g) ?? []).toHaveLength(1);
    // Confirms it's specifically the *active* item's button that carries it,
    // not merely that exactly one exists somewhere.
    const architectureButtonStart = markup.indexOf('class="nav-item active"');
    const nextTabindex = markup.indexOf("tabindex=", architectureButtonStart);
    expect(markup.slice(nextTabindex, nextTabindex + 12)).toBe('tabindex="0"');
  });

  it("marks project-required items disabled, and non-disabled items enabled, when no project is open", () => {
    const markup = renderToStaticMarkup(<SidebarNav {...baseProps} hasProject={false} activeView="dashboard" />);
    const buttonFor = (label: string) => {
      const labelIdx = markup.indexOf(label);
      const buttonStart = markup.lastIndexOf("<button", labelIdx);
      return markup.slice(buttonStart, labelIdx);
    };
    // "dashboard" (projectRequired: false) stays enabled...
    expect(buttonFor("Command center")).not.toContain("disabled");
    // ...while "tara" (projectRequired: true) is disabled.
    expect(buttonFor("TARA workspace")).toContain("disabled");
  });
});

describe("SaveIndicator", () => {
  it("renders nothing visible, but both live regions present-and-empty, when idle", () => {
    const markup = renderToStaticMarkup(<SaveIndicator saveState="idle" />);
    expect(markup).toBe(
      '<span class="sr-only" aria-live="polite" aria-atomic="true"></span>'
      + '<span class="sr-only" aria-live="assertive" aria-atomic="true"></span>',
    );
  });

  it("announces \"Saving…\" through the polite region while saving, and leaves the assertive region empty", () => {
    const markup = renderToStaticMarkup(<SaveIndicator saveState="saving" />);
    expect(markup).toContain('<span class="sr-only" aria-live="polite" aria-atomic="true">Saving…</span>');
    expect(markup).toContain('<span class="sr-only" aria-live="assertive" aria-atomic="true"></span>');
    expect(markup).toContain('<span class="save-ind ">Saving…</span>');
  });

  it("announces \"Save failed\" through the assertive region on error, and leaves the polite region empty", () => {
    const markup = renderToStaticMarkup(<SaveIndicator saveState="error" />);
    expect(markup).toContain('<span class="sr-only" aria-live="polite" aria-atomic="true"></span>');
    expect(markup).toContain('<span class="sr-only" aria-live="assertive" aria-atomic="true">Save failed</span>');
    expect(markup).toContain('<span class="save-ind save-error">Save failed</span>');
  });
});

describe("nextNavIndex", () => {
  const none = [false, false, false, false];

  it("steps forward and backward through enabled items in order", () => {
    expect(nextNavIndex(none, 0, 1)).toBe(1);
    expect(nextNavIndex(none, 1, 1)).toBe(2);
    expect(nextNavIndex(none, 2, -1)).toBe(1);
  });

  // Pins the wrap decision directly: arrow-down from the last item goes to
  // the first, and arrow-up from the first goes to the last (Task 8: "get
  // the edges right ... pick one and say which" -- this codebase wraps,
  // matching the existing overlay listbox's nextActiveId).
  it("wraps from the last item to the first going forward, and from the first to the last going backward", () => {
    expect(nextNavIndex(none, 3, 1)).toBe(0);
    expect(nextNavIndex(none, 0, -1)).toBe(3);
  });

  it("skips disabled items in both directions", () => {
    // index 1 disabled: from 0, forward should land on 2, not 1.
    expect(nextNavIndex([false, true, false, false], 0, 1)).toBe(2);
    // index 3 disabled: from 0, backward should wrap to 2, not 3.
    expect(nextNavIndex([false, false, false, true], 0, -1)).toBe(2);
  });

  it("stays put when every item is disabled, rather than looping forever", () => {
    expect(nextNavIndex([true, true, true], 0, 1)).toBe(0);
  });

  it("returns the same (only enabled) index when it is the sole enabled item", () => {
    expect(nextNavIndex([true, false, true], 1, 1)).toBe(1);
    expect(nextNavIndex([true, false, true], 1, -1)).toBe(1);
  });
});

// Shell's global keydown listener (registered in a `useEffect`) is what makes every
// shortcut in SHORTCUTS actually do something -- but rendering under this vitest
// config's DOM-less "node" environment (see the file header) never runs a `useEffect`,
// so nothing above exercises it. Deleting the whole effect -- or just its
// `matchShortcut`/`runShortcut`/`preventDefault` calls -- leaves every test above green.
// This pins the effect's shape directly in source text instead, the same technique
// store.test.ts's "applyCurrent invariant" and base.test.ts's ".sr-only /
// .skip-link:focus" guards use.
describe("Shell.tsx source — global keydown listener", () => {
  it("imports real source text, not an empty stub", () => {
    // Sanity check for the `?raw` import itself: Vitest stubs every `*.css` import to an
    // empty module by default (see vitest.config.ts's `css.include` comment) -- nothing
    // guards `.tsx?raw` the same way, and an empty (or truncated) import here would
    // still make extractOnKeyDown below throw rather than silently pass, but this is
    // the second, independent line of defense the task brief calls for, not the only one.
    expect(shellSource.length).toBeGreaterThan(5000);
  });

  /** The body of Shell's `onKeyDown` handler, isolated so the `event.preventDefault()`
   * check below can't be satisfied by one of this file's *other* preventDefault calls
   * (the roving-tabindex sidebar nav has its own). Throws instead of matching nothing,
   * so a renamed or deleted handler fails this test loudly rather than leaving
   * `extractOnKeyDown` return "" and every `.toContain` below vacuously fail-into-pass.
   */
  function extractOnKeyDown(source: string): string {
    const match = source.match(
      /function onKeyDown\(event: KeyboardEvent\) \{[\s\S]*?document\.addEventListener\("keydown", onKeyDown\);/,
    );
    if (!match) {
      throw new Error('Shell.tsx: no onKeyDown handler found, registered via document.addEventListener("keydown", ...)');
    }
    return match[0];
  }

  it("registers a document keydown listener that matches, then runs, a shortcut after preventDefault", () => {
    const onKeyDown = extractOnKeyDown(shellSource);
    expect(onKeyDown).toContain("matchShortcut(event, platform)");
    expect(onKeyDown).toContain("event.preventDefault()");
    expect(onKeyDown).toContain("runShortcut(id, appRef.current)");
    // preventDefault must come before runShortcut, not after -- Shell claims the key
    // unconditionally the moment matchShortcut resolves an id (see runShortcut's own
    // doc comment for why), so the ordering itself is part of the contract this pins.
    expect(onKeyDown.indexOf("event.preventDefault()")).toBeLessThan(onKeyDown.indexOf("runShortcut(id, appRef.current)"));
  });

  it("tears the listener down on unmount", () => {
    expect(shellSource).toContain('document.removeEventListener("keydown", onKeyDown)');
  });
});
