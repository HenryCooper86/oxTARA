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
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AppProvider } from "../lib/store";
import { type View } from "../lib/store-context";
import { NAV } from "../lib/nav";
import { Shell, SidebarNav, SaveIndicator, WorkspaceStatusBar } from "./Shell";
import { dispatchShellShortcut, navIconId, nextNavIndex } from "./shell-helpers";
import type { AppContext } from "../lib/commands";
// The literal text of Shell.tsx, for the source-level keydown-listener guard
// below -- Vite's `?raw` suffix imports a module's file content as a plain
// string (typed via vite/client, referenced from src/vite-env.d.ts). Same
// technique as store.test.ts's "applyCurrent invariant" describe block.
import shellSource from "./Shell.tsx?raw";

describe("Workspace status bar", () => {
  it("makes density and provider settings directly actionable", () => {
    const onToggleDensity = vi.fn();
    const onOpenSettings = vi.fn();
    const footer = WorkspaceStatusBar({ saveState: "idle", providerLabel: "Local provider", density: "compact", onToggleDensity, onOpenSettings });
    const [, densityButton, providerButton] = footer.props.children;
    expect(densityButton.props["aria-label"]).toContain("Switch to comfortable density");
    densityButton.props.onClick();
    providerButton.props.onClick();
    expect(onToggleDensity).toHaveBeenCalledOnce();
    expect(onOpenSettings).toHaveBeenCalledOnce();
  });

  it("keeps save failures visible with one assertive announcement and the provider label", () => {
    const html = renderToStaticMarkup(<WorkspaceStatusBar saveState="error" providerLabel="AI not configured" density="comfortable" onToggleDensity={() => {}} onOpenSettings={() => {}} />);
    expect(html).toContain('aria-label="Workspace status"');
    expect(html).toContain('class="save-ind save-error"');
    expect(html).toContain("Save failed");
    expect(html.match(/aria-live="assertive"/g)).toHaveLength(1);
    expect(html).toContain("AI not configured");
  });

  it("mounts the shared status footer after the workspace", () => {
    const html = renderShell();
    expect(html.indexOf('aria-label="Workspace status"')).toBeGreaterThan(html.indexOf("</main>"));
    expect(html.match(/aria-live="assertive"/g)).toHaveLength(1);
  });
});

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
    const nav = markup.slice(markup.indexOf('<nav'), markup.indexOf('</nav>'));
    expect(nav.match(/tabindex="0"/g) ?? []).toHaveLength(1);
  });

  // I2 (Phase 4 review), part 1 of 3: before this, `grep -rn "aria-current"
  // src` returned zero hits in the whole codebase -- which of the eight
  // workspaces is current was conveyed by a CSS class and nothing else.
  it("marks exactly one nav item as the current page for assistive tech", () => {
    const markup = renderShell();
    expect(markup.match(/aria-current="page"/g) ?? []).toHaveLength(1);
    // A freshly-mounted AppProvider opens on "dashboard" -- Home in the sidebar.
    const currentAt = markup.indexOf('aria-current="page"');
    expect(markup.slice(currentAt, markup.indexOf("</button>", currentAt))).toContain("Home");
  });

  it("progressively discloses specialist workspaces between primary navigation and Settings", () => {
    const markup = renderShell();
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).toContain('aria-controls="advanced-workspaces"');
    expect(markup).toContain("Advanced");
    expect(markup).not.toContain(">TARA Canvas</span>");
    expect(markup.indexOf(">Home</span>")).toBeLessThan(markup.indexOf(">Advanced</span>"));
    expect(markup.indexOf(">Advanced</span>")).toBeLessThan(markup.indexOf(">Settings</span>"));
  });

  // I2, part 2 of 3: a workspace switch announced nothing at all, while a
  // ⌘-digit that *failed* did (runShortcut toasts, and ToastHost is a
  // correct polite region). The visible title is itself the live region, so
  // it is present from first paint (a region and its first content arriving
  // together announces nothing) and the workspace name is not duplicated
  // into a second, sr-only copy beside it.
  it("makes the topbar view title a polite live region, present from first paint", () => {
    const markup = renderShell();
    expect(markup).toContain('<span class="topbar-title" aria-live="polite" aria-atomic="true">Home</span>');
  });

  it("exposes an accessible control for collapsing the application sidebar", () => {
    const markup = renderShell();
    expect(markup).toContain('id="app-sidebar"');
    expect(markup).toContain('aria-label="Collapse sidebar"');
    expect(markup).toContain('aria-controls="app-sidebar"');
    expect(markup).toContain('aria-expanded="true"');
  });

  it("keeps the sidebar toggle in the topbar so compact navigation does not shift vertically", () => {
    const markup = renderShell();
    const sidebarEnd = markup.indexOf("</aside>");
    const toggle = markup.indexOf('aria-label="Collapse sidebar"');
    expect(sidebarEnd).toBeGreaterThan(-1);
    expect(toggle).toBeGreaterThan(sidebarEnd);
  });

  it("renders the compact topbar theme cycle with its current and next mode", () => {
    const markup = renderShell();
    expect(markup).toContain('aria-label="System theme. Switch to dark theme"');
    expect(markup).not.toContain('>Light</button>');
    expect(markup).not.toContain('>Dark</button>');
    expect(markup).not.toContain('>System</button>');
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

describe("Shell global shortcut dispatch", () => {
  const app = (openOverlay: (overlay: "palette" | "search" | "shortcuts") => void) => ({
    openOverlay,
    loadProject: async () => null,
    importProject: async () => null,
  } as unknown as AppContext);

  it("keeps editable Mod+F native without opening Shell search", () => {
    for (const target of [
      { tagName: "INPUT" },
      { tagName: "TEXTAREA" },
      { tagName: "SELECT" },
      { tagName: "DIV", isContentEditable: true },
      { tagName: "DIV", role: "textbox" },
      { tagName: "DIV", role: "combobox" },
    ]) {
      const openOverlay = vi.fn();
      const preventDefault = vi.fn();
      const id = dispatchShellShortcut({
        key: "f", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false,
        target, preventDefault,
      } as unknown as KeyboardEvent, "mac", app(openOverlay));
      expect(id).toBeUndefined();
      expect(preventDefault).not.toHaveBeenCalled();
      expect(openOverlay).not.toHaveBeenCalled();
    }
  });

  it("claims non-editable Mod+F and invokes the real Shell openOverlay port", () => {
    const openOverlay = vi.fn();
    const preventDefault = vi.fn();
    expect(dispatchShellShortcut({
      key: "f", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false,
      target: { tagName: "DIV" }, preventDefault,
    } as unknown as KeyboardEvent, "mac", app(openOverlay))).toBe("search");
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(openOverlay).toHaveBeenCalledWith("search");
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
    pendingAssurance: 0,
    advancedExpanded: false,
    onToggleAdvanced: () => {},
  };

  it("assigns a distinct semantic icon identity to every workspace", () => {
    const views: View[] = [
      "dashboard",
      "tara",
      "architecture",
      "safety",
      "assurance",
      "governance",
      "continuousAssurance",
      "library",
      "reports",
      "settings",
    ];

    expect(views.map(navIconId)).toEqual([
      "home",
      "analysis",
      "canvas",
      "safety",
      "assurance",
      "governance",
      "product-assurance",
      "guidance",
      "reports",
      "settings",
    ]);
  });

  it("collapses Advanced by default while keeping primary and utility destinations visible", () => {
    const markup = renderToStaticMarkup(<SidebarNav {...baseProps} activeView="dashboard" />);
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).toContain('aria-controls="advanced-workspaces"');
    expect(markup).toContain(">Home</span>");
    expect(markup).toContain(">Analysis</span>");
    expect(markup).toContain(">Guidance</span>");
    expect(markup).toContain(">Reports</span>");
    expect(markup).toContain(">Settings</span>");
    expect(markup).not.toContain(">TARA Canvas</span>");
  });

  it("renders all Advanced destinations in professional workflow order when expanded", () => {
    const markup = renderToStaticMarkup(<SidebarNav {...baseProps} advancedExpanded activeView="dashboard" />);
    expect(markup).toContain('aria-expanded="true"');
    const labels = ["TARA Canvas", "Functional safety", "Assurance case", "Governance", "Product assurance"];
    const positions = labels.map((label) => markup.indexOf(`>${label}</span>`));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it("forces the active Advanced destination visible even when the saved preference is collapsed", () => {
    const markup = renderToStaticMarkup(<SidebarNav {...baseProps} activeView="architecture" />);
    expect(markup).toContain('aria-expanded="true"');
    expect(markup).toContain(">TARA Canvas</span>");
    expect(markup).toContain('class="nav-item active" aria-current="page"');
  });

  it("renders exactly one tabIndex=0, on the active item, when nothing has been focused yet", () => {
    const markup = renderToStaticMarkup(<SidebarNav {...baseProps} activeView="architecture" />);
    expect(markup.match(/tabindex="0"/g) ?? []).toHaveLength(1);
    // Confirms it's specifically the *active* item's button that carries it,
    // not merely that exactly one exists somewhere.
    const architectureButtonStart = markup.indexOf('class="nav-item active"');
    const nextTabindex = markup.indexOf("tabindex=", architectureButtonStart);
    expect(markup.slice(nextTabindex, nextTabindex + 12)).toBe('tabindex="0"');
  });

  it("puts aria-current=page on the active item, and on no other", () => {
    const markup = renderToStaticMarkup(<SidebarNav {...baseProps} activeView="architecture" />);
    expect(markup.match(/aria-current="page"/g) ?? []).toHaveLength(1);
    // Specifically on the *active* button, not merely somewhere in the nav.
    expect(markup).toContain('class="nav-item active" aria-current="page"');
    const currentAt = markup.indexOf('aria-current="page"');
    expect(markup.slice(currentAt, markup.indexOf("</button>", currentAt))).toContain("TARA Canvas");
  });

  it("marks project-required items disabled, and non-disabled items enabled, when no project is open", () => {
    const markup = renderToStaticMarkup(<SidebarNav {...baseProps} hasProject={false} activeView="dashboard" />);
    const buttonFor = (label: string) => {
      const labelIdx = markup.indexOf(label);
      const buttonStart = markup.lastIndexOf("<button", labelIdx);
      return markup.slice(buttonStart, labelIdx);
    };
    // "dashboard" (projectRequired: false) stays enabled...
    expect(buttonFor("Home")).not.toContain("disabled");
    // ...while "tara" (projectRequired: true) is disabled.
    expect(buttonFor("Analysis")).toContain("disabled");
  });

  it("surfaces unresolved monitor findings on Product Assurance", () => {
    const markup = renderToStaticMarkup(<SidebarNav {...baseProps} advancedExpanded pendingAssurance={3} activeView="dashboard" />);
    const assuranceLabel = markup.indexOf("Product assurance");
    const buttonStart = markup.lastIndexOf("<button", assuranceLabel);
    const buttonEnd = markup.indexOf("</button>", assuranceLabel);
    const assuranceButton = markup.slice(buttonStart, buttonEnd);
    expect(assuranceButton).toContain('title="3 continuous assurance findings unresolved"');
    expect(assuranceButton).toContain(">3</span>");
  });

  it("keeps collapsed navigation labels accessible and exposes hover titles", () => {
    const markup = renderToStaticMarkup(<SidebarNav {...baseProps} collapsed activeView="architecture" />);
    expect(markup).toContain('title="TARA Canvas"');
    expect(markup).toContain('<span class="sr-only">TARA Canvas</span>');
    expect(markup).toContain('title="Advanced"');
    expect(markup).toContain('<span class="sr-only">Advanced</span>');
    expect(markup).toContain('title="Home"');
    expect(markup).toContain('<span class="sr-only">Home</span>');
  });

  it("keeps one roving tab stop across the visible primary, Advanced, and utility destinations", () => {
    const markup = renderToStaticMarkup(<SidebarNav {...baseProps} advancedExpanded activeView="governance" />);
    expect(markup.match(/tabindex="0"/g) ?? []).toHaveLength(1);
    const governanceAt = markup.indexOf(">Governance</span>");
    const governanceButton = markup.slice(markup.lastIndexOf("<button", governanceAt), governanceAt);
    expect(governanceButton).toContain('tabindex="0"');
    expect(markup.indexOf(">Reports</span>")).toBeLessThan(markup.indexOf(">TARA Canvas</span>"));
    expect(markup.indexOf(">Product assurance</span>")).toBeLessThan(markup.indexOf(">Settings</span>"));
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

  it("tears the listener down on unmount", () => {
    expect(shellSource).toContain('document.removeEventListener("keydown", onKeyDown)');
  });

  // I2 (Phase 4 review), part 3 of 3: a ⌘-digit that lands on a different
  // workspace unmounts whatever held focus, dropping it to <body> so the
  // next Tab restarts at the skip link. The arming condition is as much of
  // the fix as the focus call: armed unconditionally, a later *click* on a
  // nav item would yank focus off the button the user just clicked.
  it("arms a focus move only for a shortcut that resolves a workspace other than the current one", () => {
    const onKeyDown = extractOnKeyDown(shellSource);
    expect(onKeyDown).toContain("navTargetForShortcut(id, !!project)");
    expect(onKeyDown).toContain("if (navTarget && navTarget !== view) focusMainOnViewChangeRef.current = true;");
  });

  /** The effect that consumes the flag armed above, isolated so the
   *  `mainRef.current?.focus()` assertion below can't be satisfied by the
   *  skip link's own call to the same method. Throws rather than matching
   *  nothing, for the same reason extractOnKeyDown does. */
  function extractViewFocusEffect(source: string): string {
    const match = source.match(
      /useEffect\(\(\) => \{\s*if \(!focusMainOnViewChangeRef\.current\) return;[\s\S]*?\}, \[app\.view\]\);/,
    );
    if (!match) throw new Error("Shell.tsx: no [app.view] effect consuming focusMainOnViewChangeRef found");
    return match[0];
  }

  it("moves focus into <main> once the switched-to view has rendered, and disarms the flag", () => {
    const effect = extractViewFocusEffect(shellSource);
    expect(effect).toContain("mainRef.current?.focus()");
    // Disarming matters as much: a flag left set would fire on the next
    // unrelated view change, whenever that happened to be.
    expect(effect).toContain("focusMainOnViewChangeRef.current = false;");
    expect(effect.indexOf("focusMainOnViewChangeRef.current = false;"))
      .toBeLessThan(effect.indexOf("mainRef.current?.focus()"));
  });

  /** The skip link element, isolated for the same reason: `mainRef.current?.focus()`
   *  now appears twice in this file, and each occurrence needs its own pin. */
  function extractSkipLink(source: string): string {
    const match = source.match(/<a\s+href="#main-content"[\s\S]*?<\/a>/);
    if (!match) throw new Error('Shell.tsx: no <a href="#main-content"> skip link found');
    return match[0];
  }

  // Three tests above pin the skip link's markup -- that it is first in the
  // DOM, that it has an accessible name, and that #main-content is
  // programmatically focusable. None pinned that activating it actually
  // moves focus, which is the link's entire purpose: `href="#main-content"`
  // alone would, at best, only scroll.
  it("moves focus itself when the skip link is activated, rather than relying on the href", () => {
    const skipLink = extractSkipLink(shellSource);
    expect(skipLink).toContain("event.preventDefault();");
    expect(skipLink).toContain("mainRef.current?.focus();");
  });

  // Click-then-Tab focus tracking: without this, clicking the fifth nav item
  // and tabbing away and back returns to whichever item last held the stop,
  // not the one just clicked.
  it("moves the sidebar's roving tab stop to whichever item receives DOM focus", () => {
    expect(shellSource).toContain("onFocus={() => setRovingIndex(index)}");
  });

  // M9 (Phase 4 review): the stop seeded from `activeView` and then never
  // resynced, so ⌘1-8 and the palette's "Go to ..." commands moved the
  // active item without moving the stop -- Tab into the sidebar after ⌘3
  // landed on Command center while Architecture was on screen.
  it("keeps that stop following the active workspace when the view changes from elsewhere", () => {
    // `visibleItems` is the memo over [items, effectiveAdvancedExpanded], so
    // keying the effect on it covers the same re-sync triggers as before.
    expect(shellSource).toMatch(
      /useEffect\(\(\) => \{[\s\S]*?setRovingIndex\(activeIndex\);[\s\S]*?\}, \[visibleItems, activeView\]\);/,
    );
  });

  it("keeps TARA Canvas in the shared workspace-name registry", () => {
    expect(NAV.find((item) => item.id === "architecture")?.label).toBe("TARA Canvas");
  });
});
