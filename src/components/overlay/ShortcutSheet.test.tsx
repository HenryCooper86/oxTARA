// Task 7's own testability note: "The sheet's content is testable without a
// DOM: it lists every entry in SHORTCUTS, grouped, with no duplicate key
// strings." This file pins exactly that -- both the pure `groupShortcuts`/
// `displayKeys` functions directly, and the rendered markup via
// `renderToStaticMarkup` (safe post-Task-4, see the brief: "renderToStaticMarkup
// works on components containing an open Modal").
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ShortcutSheet } from "./ShortcutSheet";
import { displayKeys, groupShortcuts } from "./shortcut-sheet-helpers";
import { SHORTCUTS } from "../../lib/shortcuts";

describe("groupShortcuts", () => {
  it("includes every entry from the input exactly once, in the same total count", () => {
    const groups = groupShortcuts(SHORTCUTS);
    const flattened = groups.flatMap((g) => g.shortcuts);
    expect(flattened).toHaveLength(SHORTCUTS.length);
    expect(new Set(flattened.map((s) => s.id)).size).toBe(SHORTCUTS.length);
  });

  it("groups General, Edit and Workspace shortcuts separately, and drops none of them", () => {
    const groups = groupShortcuts(SHORTCUTS);
    const byName = new Map(groups.map((g) => [g.name, g.shortcuts]));
    expect(byName.get("General")?.map((s) => s.id)).toEqual(
      ["palette", "search", "shortcuts", "assistant"],
    );
    expect(byName.get("Edit")?.map((s) => s.id)).toEqual(["save", "undo", "redo"]);
    expect(byName.get("Workspace")?.map((s) => s.id)).toEqual(
      ["view1", "view2", "view3", "view4", "view5", "view6", "view7", "view8", "view9", "view0"],
    );
  });

  // Task 7 review (I2): "reuses the same group object for a repeated key"
  // used to be pinned directly here (a fictional-group fixture, since
  // SHORTCUTS' own groups are already contiguous) because groupShortcuts was
  // its own, independent implementation. Now that it delegates to
  // listbox.tsx's `groupItems`, that exact property is already pinned once,
  // directly against `groupItems` itself, in listbox.test.tsx ("reuses the
  // same group for every item sharing a key, rather than creating one group
  // per item") -- reasserting it here against groupShortcuts would only be
  // testing that a two-line field-renaming wrapper still calls through to
  // the function it wraps, not any real behavior of this file's own.

  it("returns nothing for an empty input", () => {
    expect(groupShortcuts([])).toEqual([]);
  });
});

describe("displayKeys", () => {
  it("leaves mac-style keys unchanged on mac", () => {
    expect(displayKeys("⌘K", "mac")).toBe("⌘K");
    expect(displayKeys("⌘⇧Z", "mac")).toBe("⌘⇧Z");
  });

  it("substitutes Ctrl for the mod key on other platforms", () => {
    expect(displayKeys("⌘K", "other")).toBe("Ctrl+K");
    expect(displayKeys("⌘1", "other")).toBe("Ctrl+1");
  });

  it("substitutes Ctrl+Shift for the mod-shift combo on other platforms", () => {
    expect(displayKeys("⌘⇧Z", "other")).toBe("Ctrl+Shift+Z");
  });

  it("leaves a bare key (no mod prefix) unchanged on every platform", () => {
    expect(displayKeys("?", "mac")).toBe("?");
    expect(displayKeys("?", "other")).toBe("?");
  });
});

describe("SHORTCUTS fixture itself (guards the sheet's source data)", () => {
  it("has no duplicate key combinations to display", () => {
    const keys = SHORTCUTS.map((s) => s.keys);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("has no duplicate labels either", () => {
    const labels = SHORTCUTS.map((s) => s.label);
    expect(new Set(labels).size).toBe(labels.length);
  });
});

describe("ShortcutSheet", () => {
  function render(platform: "mac" | "other" = "mac"): string {
    return renderToStaticMarkup(createElement(ShortcutSheet, { platform }));
  }

  // I1 (Task 7 review): the trap's entry focus needs to land on the real
  // scroll container, not on .overlay-panel (overflow: hidden, a mere
  // ancestor of this element) -- otherwise arrows/PageDown have nothing
  // scrollable to act on. FOCUSABLE_SELECTOR (modal.tsx) only matches
  // `[tabindex]:not([tabindex="-1"])`, so tabIndex={0} specifically (not
  // any other value) is what makes this element reachable at all.
  it("is itself focusable, so useFocusTrap's entry focus lands on the actual scroll container", () => {
    const markup = render("mac");
    expect(markup).toContain('<div class="shortcut-sheet" tabindex="0">');
  });

  it("renders the label and mac-style keys for every entry in SHORTCUTS", () => {
    const markup = render("mac");
    for (const shortcut of SHORTCUTS) {
      expect(markup).toContain(shortcut.label);
      expect(markup).toContain(`>${shortcut.keys}</kbd>`);
    }
  });

  it("renders Ctrl-style keys instead of ⌘ on other platforms, without dropping any entry", () => {
    const markup = render("other");
    expect(markup).not.toContain("⌘");
    for (const shortcut of SHORTCUTS) {
      expect(markup).toContain(shortcut.label);
    }
    // Spot-check one exact translated combo rather than only the negative
    // "no ⌘ anywhere" check above, which would also pass a version that
    // dropped the modifier text entirely instead of substituting Ctrl.
    expect(markup).toContain(">Ctrl+K</kbd>");
    expect(markup).toContain(">Ctrl+Shift+Z</kbd>");
  });

  it("renders each group name as its own heading, once", () => {
    const markup = render("mac");
    for (const name of ["General", "Edit", "Workspace"]) {
      const occurrences = markup.split(`<h3 class="shortcut-sheet-group-label">${name}</h3>`).length - 1;
      expect(occurrences).toBe(1);
    }
  });

  it("nests each group's own entries under that group's heading, not a sibling group's", () => {
    const markup = render("mac");
    const editStart = markup.indexOf('<h3 class="shortcut-sheet-group-label">Edit</h3>');
    const workspaceStart = markup.indexOf('<h3 class="shortcut-sheet-group-label">Workspace</h3>');
    expect(editStart).toBeGreaterThan(-1);
    expect(workspaceStart).toBeGreaterThan(editStart);
    const editSegment = markup.slice(editStart, workspaceStart);
    expect(editSegment).toContain("Undo");
    expect(editSegment).not.toContain("Go to Command center"); // view1's label (NAV[0]), post-I3
  });
});
