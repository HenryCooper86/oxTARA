import { describe, expect, it } from "vitest";
import { isNativeUndoTarget, isTextEntryTarget, matchShortcut, SHORTCUTS, type ShortcutId } from "./shortcuts";
// commands.ts's `shouldSkipForTextEntry` is exercised from here, not from
// commands.test.ts, because the behaviour under test is which of this
// module's two predicates it consumes -- see the I1 block near the bottom.
import { shouldSkipForTextEntry } from "./commands";
import { NAV } from "./nav";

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

  // No binding uses Alt; holding it alongside the mod key must not still
  // match the mod-only combo, or Alt+Cmd+K would silently open the palette.
  it("ignores the mod key when Alt is also held", () => {
    expect(matchShortcut(key({ key: "k", metaKey: true, altKey: true }), "mac")).toBeUndefined();
  });

  it("distinguishes redo from undo by shift", () => {
    expect(matchShortcut(key({ key: "z", metaKey: true }), "mac")).toBe("undo");
    expect(matchShortcut(key({ key: "z", metaKey: true, shiftKey: true }), "mac")).toBe("redo");
  });

  it("maps the number row to workspace switching", () => {
    expect(matchShortcut(key({ key: "1", metaKey: true }), "mac")).toBe("view1");
    expect(matchShortcut(key({ key: "8", metaKey: true }), "mac")).toBe("view8");
    expect(matchShortcut(key({ key: "9", metaKey: true }), "mac")).toBe("view9");
    expect(matchShortcut(key({ key: "0", metaKey: true }), "mac")).toBe("view0");
  });

  it("treats ? as unmodified", () => {
    expect(matchShortcut(key({ key: "?" }), "mac")).toBe("shortcuts");
  });

  // Task 9 review, C2: the Architecture canvas's own bindings (plain Arrow
  // keys, Enter, Alt+Arrow) are listed in SHORTCUTS purely for
  // discoverability -- they must stay unreachable through matchShortcut,
  // which reads only DEFS, never SHORTCUTS' display-only rows. A bare Enter
  // or a bare arrow key matching something here would be a real regression:
  // every text field and button on every other view relies on those keys
  // doing nothing at the document level.
  it("never matches a canvas display-only row's bare key through the global dispatcher", () => {
    expect(matchShortcut(key({ key: "ArrowRight" }), "mac")).toBeUndefined();
    expect(matchShortcut(key({ key: "ArrowLeft" }), "mac")).toBeUndefined();
    expect(matchShortcut(key({ key: "Enter" }), "mac")).toBeUndefined();
    expect(matchShortcut(key({ key: "ArrowRight", altKey: true }), "mac")).toBeUndefined();
    expect(matchShortcut(key({ key: "a" }), "mac")).toBeUndefined();
    expect(matchShortcut(key({ key: "Backspace" }), "mac")).toBeUndefined();
    expect(matchShortcut(key({ key: "Delete" }), "mac")).toBeUndefined();
    expect(matchShortcut(key({ key: "f" }), "mac")).toBeUndefined();
    expect(matchShortcut(key({ key: "f", shiftKey: true }), "mac")).toBeUndefined();
    expect(matchShortcut(key({ key: "l" }), "mac")).toBeUndefined();
    expect(matchShortcut(key({ key: "F10", shiftKey: true }), "mac")).toBeUndefined();
    expect(matchShortcut(key({ key: "Escape" }), "mac")).toBeUndefined();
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

  it("documents every workspace-switch id too", () => {
    const documented = new Set(SHORTCUTS.map((s) => s.id));
    for (const id of ["view1", "view2", "view3", "view4", "view5", "view6", "view7", "view8", "view9", "view0"] as ShortcutId[]) expect(documented.has(id)).toBe(true);
  });

  it("lists no duplicate key combinations", () => {
    const keys = SHORTCUTS.map((s) => s.keys);
    expect(new Set(keys).size).toBe(keys.length);
  });

  // I3 (Task 7 review): the sheet must not teach a workspace name that
  // disagrees with NAV -- the same list Shell.tsx's sidebar and commands.ts's
  // "Go to ..." palette commands render. Before this, five of eight
  // workspace labels were a hand-written third copy that had already
  // drifted ("Go to Reports" here vs. "Risk evidence" everywhere else), and
  // typing "Reports" into the palette matched nothing (fuzzyRank is a strict
  // subsequence matcher). This pins every workspace label to NAV's own, by
  // position, so a future edit to either can't silently re-diverge.
  it("names every workspace shortcut after NAV's own label, in NAV's order", () => {
    const workspace = SHORTCUTS.filter((s) => s.group === "Workspace");
    expect(workspace.map((s) => s.id)).toEqual(
      ["view1", "view2", "view3", "view4", "view5", "view6", "view7", "view8", "view9", "view0"],
    );
    expect(workspace).toHaveLength(NAV.length);
    workspace.forEach((shortcut, index) => {
      expect(shortcut.label).toBe(`Go to ${NAV[index].label}`);
    });
  });

  it("documents the complete Phase 2A canvas keyboard surface in its own group", () => {
    const canvasGroup = SHORTCUTS.filter((s) => s.group === "Architecture canvas");
    expect(canvasGroup).toEqual([
      { id: "canvas-focus", keys: "Arrow keys", label: "Move focus between canvas objects", group: "Architecture canvas" },
      { id: "canvas-select", keys: "Enter", label: "Select the focused canvas object", group: "Architecture canvas" },
      { id: "canvas-nudge", keys: "Alt+Arrow", label: "Move the focused object in Design mode (hold Shift for a larger step)", group: "Architecture canvas" },
      { id: "canvas-add", keys: "A", label: "Add an object", group: "Architecture canvas" },
      { id: "canvas-remove", keys: "Delete / Backspace", label: "Remove the selection", group: "Architecture canvas" },
      { id: "canvas-copy", keys: "⌘C", label: "Copy the selection", group: "Architecture canvas" },
      { id: "canvas-paste", keys: "⌘V", label: "Paste canvas objects", group: "Architecture canvas" },
      { id: "canvas-duplicate", keys: "⌘D", label: "Duplicate the selection", group: "Architecture canvas" },
      { id: "canvas-select-all", keys: "⌘A", label: "Select all visible canvas objects", group: "Architecture canvas" },
      { id: "canvas-fit-selection", keys: "F", label: "Fit the selection", group: "Architecture canvas" },
      { id: "canvas-fit-model", keys: "Shift+F", label: "Fit the model", group: "Architecture canvas" },
      { id: "canvas-group", keys: "⌘G", label: "Group selected elements", group: "Architecture canvas" },
      { id: "canvas-ungroup", keys: "⌘⇧G", label: "Ungroup the selected group", group: "Architecture canvas" },
      { id: "canvas-lock", keys: "L", label: "Toggle position lock", group: "Architecture canvas" },
      { id: "canvas-context", keys: "Shift+F10", label: "Open context actions", group: "Architecture canvas" },
      { id: "canvas-cancel", keys: "Escape", label: "Cancel the active operation", group: "Architecture canvas" },
      { id: "canvas-search", keys: "⌘F / Ctrl+F", label: "Search or jump in TARA Canvas", group: "Architecture canvas" },
      { id: "canvas-minimap", keys: "Arrow keys / Home", label: "Pan or fit from the focused minimap", group: "Architecture canvas" },
      { id: "canvas-nav-history", keys: "Canvas Back / Forward", label: "Return to the previous or next canvas location", group: "Architecture canvas" },
    ]);
    expect(canvasGroup.some((s) => /Alt\+Arrow/.test(s.keys) && /focused object/.test(s.label))).toBe(true);
  });

  it("keeps Phase 2B canvas discovery rows display-only", () => {
    expect(matchShortcut(key({ key: "Home" }), "mac")).toBeUndefined();
    expect(matchShortcut(key({ key: "f", metaKey: true }), "mac")).toBe("search");
    expect(SHORTCUTS.find(({ id }) => id === "canvas-search")).toEqual({
      id: "canvas-search",
      keys: "⌘F / Ctrl+F",
      label: "Search or jump in TARA Canvas",
      group: "Architecture canvas",
    });
  });

  // M7 (Phase 4 review): this row used to read "Move the selected element",
  // and the assertion above used to pin that wording -- so the sheet taught,
  // and the suite enforced, something the canvas does not do.
  // ArchitectureCanvas's `onCanvasKeyDown` nudges whichever button the
  // keydown fired on (its own `nudgeTarget`), and `onFocus` moves the roving
  // stop without ever calling `onSelect` -- so arrowing to a node and
  // pressing Alt+Arrow moves *that* node while the inspector and the
  // selection live region still name a different one. The same row is also
  // the only place two further facts are documented at all: the nudge is
  // Design-mode-only (`canMove` is false for the read-only Analyze canvas,
  // where Alt+Arrow does nothing), and Shift swaps the 8px step for 20px.
  it("describes Alt+Arrow as moving the focused object, and says it is Design-mode-only with a Shift step", () => {
    const nudge = SHORTCUTS.find((s) => s.keys === "Alt+Arrow");
    expect(nudge).toBeDefined();
    expect(nudge?.label).toContain("focused object");
    expect(nudge?.label).not.toContain("selected element");
    expect(nudge?.label).toContain("Design mode");
    expect(nudge?.label).toContain("Shift");
  });
});

// A fake DOM node shape -- there is no real DOM under vitest's "node"
// environment (vitest.config.ts), so these stand in for the tagName/type/
// isContentEditable duck-typing matchShortcut reads off `event.target`.
function target(init: { tagName: string; isContentEditable?: boolean; type?: string }): EventTarget {
  return init as unknown as EventTarget;
}

const textInput = target({ tagName: "INPUT" });
const textarea = target({ tagName: "TEXTAREA" });
const selectEl = target({ tagName: "SELECT" });
const editableDiv = target({ tagName: "DIV", isContentEditable: true });
const plainDiv = target({ tagName: "DIV", isContentEditable: false });
const checkbox = target({ tagName: "INPUT", type: "checkbox" });
const radio = target({ tagName: "INPUT", type: "radio" });

// The text-input rule cuts both ways: a bare key must not fire while the user
// is typing, but a modified shortcut must fire regardless -- a naive "ignore
// everything while typing" guard gets this second half wrong.
describe("matchShortcut and text-entry focus", () => {
  it("suppresses the bare ? shortcut while an input has focus", () => {
    expect(matchShortcut(key({ key: "?", target: textInput }), "mac")).toBeUndefined();
  });

  it("suppresses the bare ? shortcut while a textarea has focus", () => {
    expect(matchShortcut(key({ key: "?", target: textarea }), "mac")).toBeUndefined();
  });

  it("suppresses the bare ? shortcut while a select has focus", () => {
    expect(matchShortcut(key({ key: "?", target: selectEl }), "mac")).toBeUndefined();
  });

  it("suppresses the bare ? shortcut inside a contenteditable region", () => {
    expect(matchShortcut(key({ key: "?", target: editableDiv }), "mac")).toBeUndefined();
  });

  it("still fires ? outside any text-entry target", () => {
    expect(matchShortcut(key({ key: "?", target: plainDiv }), "mac")).toBe("shortcuts");
  });

  // A checkbox or radio is a click target, not a text field -- GoalsPanel.tsx
  // renders a checkbox and Settings.tsx renders radios, so a naive "any
  // <input> is text entry" rule would silently swallow ? there too.
  it("still fires ? while a checkbox has focus", () => {
    expect(matchShortcut(key({ key: "?", target: checkbox }), "mac")).toBe("shortcuts");
  });

  it("still fires ? while a radio button has focus", () => {
    expect(matchShortcut(key({ key: "?", target: radio }), "mac")).toBe("shortcuts");
  });

  // "?" is produced by Shift+/ on a US layout, so a real browser keydown for it
  // carries shiftKey: true even though nothing beyond the bare key was meant.
  // Keying the bare-key rule off Ctrl/Cmd (never shiftKey) is what keeps this
  // real-world event matching "shortcuts" instead of silently never firing.
  it("still fires ? outside a text field even with the shiftKey a real browser sets", () => {
    expect(matchShortcut(key({ key: "?", shiftKey: true, target: plainDiv }), "mac")).toBe("shortcuts");
  });

  it("still opens the palette (Cmd+K) while a text input has focus", () => {
    expect(matchShortcut(key({ key: "k", metaKey: true, target: textInput }), "mac")).toBe("palette");
  });

  it("still opens search (Cmd+F) while a textarea has focus", () => {
    expect(matchShortcut(key({ key: "f", metaKey: true, target: textarea }), "mac")).toBe("search");
  });

  it("still force-saves (Cmd+S) while a contenteditable region has focus", () => {
    expect(matchShortcut(key({ key: "s", metaKey: true, target: editableDiv }), "mac")).toBe("save");
  });

  it("still opens the palette (Ctrl+K) on other platforms while an input has focus", () => {
    expect(matchShortcut(key({ key: "k", ctrlKey: true, target: textInput }), "other")).toBe("palette");
  });
});

// I1 (Phase 4 review). Two rules, deliberately two predicates:
//
//   isTextEntryTarget  -> "would this target consume a printable key?"
//                         (the bare-`?` rule; <select> DOES, via type-ahead)
//   isNativeUndoTarget -> "does this target own a native undo stack?"
//                         (the ⌘Z/⌘⇧Z rule; a <select> does NOT, in any engine)
//
// They were one predicate, and the conflation made ⌘Z/⌘⇧Z dead while a
// <select> had focus: shouldSkipForTextEntry returned true, Shell.tsx's
// listener returned early without preventDefault and without app.undo(),
// and the browser had no per-field undo to fall back on either -- the
// keystroke was swallowed by nobody, at exactly the moment (a rating
// dropdown just changed, focus still on it) a user reaches for undo. The
// pair below is what keeps them from being re-merged: any single predicate
// serving both rules fails one of these two describe blocks.
describe("isNativeUndoTarget (the ⌘Z/⌘⇧Z predicate)", () => {
  it("is FALSE for a <select> -- no engine gives one an undo stack to defer to", () => {
    expect(isNativeUndoTarget(selectEl)).toBe(false);
  });

  it("is true for a text input, a textarea and a contenteditable region", () => {
    expect(isNativeUndoTarget(textInput)).toBe(true);
    expect(isNativeUndoTarget(textarea)).toBe(true);
    expect(isNativeUndoTarget(editableDiv)).toBe(true);
  });

  it("is false for click-target inputs and for ordinary elements", () => {
    expect(isNativeUndoTarget(checkbox)).toBe(false);
    expect(isNativeUndoTarget(radio)).toBe(false);
    expect(isNativeUndoTarget(plainDiv)).toBe(false);
    expect(isNativeUndoTarget(null)).toBe(false);
  });

  // The one line the two predicates differ by, asserted as a difference
  // rather than as two independent facts: everything else must agree, so a
  // future edit to NON_TEXT_INPUT_TYPES (which both read) can't move one
  // without the other.
  it("agrees with isTextEntryTarget on every target except <select>", () => {
    for (const target of [textInput, textarea, editableDiv, checkbox, radio, plainDiv, null]) {
      expect(isNativeUndoTarget(target)).toBe(isTextEntryTarget(target));
    }
    expect(isTextEntryTarget(selectEl)).toBe(true);
    expect(isNativeUndoTarget(selectEl)).toBe(false);
  });
});

// The wiring, not just the predicate: `shouldSkipForTextEntry` lives in
// commands.ts, and pinning `isNativeUndoTarget` alone would not catch it
// being pointed back at `isTextEntryTarget`. (commands.test.ts owns that
// function's other cases -- text input, checkbox, non-undo ids -- and none
// of them involves a <select>, which is why the regression could live there
// undetected.)
describe("shouldSkipForTextEntry over a <select>", () => {
  it("does NOT skip undo while a <select> has focus -- app undo is the only undo there is", () => {
    expect(shouldSkipForTextEntry("undo", selectEl)).toBe(false);
  });

  it("does NOT skip redo while a <select> has focus either", () => {
    expect(shouldSkipForTextEntry("redo", selectEl)).toBe(false);
  });

  it("still skips undo/redo for a real text field, which does own its own history", () => {
    expect(shouldSkipForTextEntry("undo", textInput)).toBe(true);
    expect(shouldSkipForTextEntry("redo", textarea)).toBe(true);
    expect(shouldSkipForTextEntry("undo", editableDiv)).toBe(true);
  });
});
