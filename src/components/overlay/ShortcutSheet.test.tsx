// Task 7's own testability note: "The sheet's content is testable without a
// DOM: it lists every entry in SHORTCUTS, grouped, with no duplicate key
// strings." This file pins exactly that -- both the pure `groupShortcuts`/
// `displayKeys` functions directly, and the rendered markup via
// `renderToStaticMarkup` (safe post-Task-4, see the brief: "renderToStaticMarkup
// works on components containing an open Modal").
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { displayKeys, groupShortcuts, ShortcutSheet } from "./ShortcutSheet";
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
      ["view1", "view2", "view3", "view4", "view5", "view6", "view7", "view8"],
    );
  });

  // Pins "reuses the same group object for a repeated key" directly, since
  // SHORTCUTS itself never exercises this path (its own groups are already
  // contiguous) -- a version of groupShortcuts that opened a fresh group
  // per differently-adjacent run would still pass every test built only
  // from SHORTCUTS as input.
  it("reuses one group for two entries sharing a group name even when a different group's entry sits between them", () => {
    // Real ShortcutIds (relabeled into fictional groups "X"/"Y"), not
    // SHORTCUTS itself -- SHORTCUTS' own groups are already contiguous, so
    // this is the only way to exercise the "same key seen again after a
    // different group interrupts it" path at all.
    const fixture = [
      { id: "save" as const, keys: "⌘S", label: "S", group: "X" },
      { id: "undo" as const, keys: "⌘Z", label: "U", group: "Y" },
      { id: "redo" as const, keys: "⌘⇧Z", label: "R", group: "X" },
    ];
    const groups = groupShortcuts(fixture);
    expect(groups).toHaveLength(2);
    expect(groups[0].name).toBe("X");
    expect(groups[0].shortcuts.map((s) => s.id)).toEqual(["save", "redo"]);
    expect(groups[1].name).toBe("Y");
    expect(groups[1].shortcuts.map((s) => s.id)).toEqual(["undo"]);
  });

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
    expect(editSegment).not.toContain("Go to Dashboard");
  });
});
