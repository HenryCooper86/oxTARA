import { describe, expect, it } from "vitest";
import { matchShortcut, SHORTCUTS, type ShortcutId } from "./shortcuts";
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
  });

  it("has no ninth workspace binding", () => {
    expect(matchShortcut(key({ key: "9", metaKey: true }), "mac")).toBeUndefined();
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
  it("never matches a canvas display-only row's key -- Arrow keys, Enter and Alt+Arrow stay unreachable", () => {
    expect(matchShortcut(key({ key: "ArrowRight" }), "mac")).toBeUndefined();
    expect(matchShortcut(key({ key: "ArrowLeft" }), "mac")).toBeUndefined();
    expect(matchShortcut(key({ key: "Enter" }), "mac")).toBeUndefined();
    expect(matchShortcut(key({ key: "ArrowRight", altKey: true }), "mac")).toBeUndefined();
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
    for (let i = 1; i <= 8; i++) {
      expect(documented.has(`view${i}` as ShortcutId)).toBe(true);
    }
  });

  it("lists no duplicate key combinations", () => {
    const keys = SHORTCUTS.map((s) => s.keys);
    expect(new Set(keys).size).toBe(keys.length);
  });

  // I3 (Task 7 review): the sheet must not teach a workspace name that
  // disagrees with NAV -- the same list Shell.tsx's sidebar and commands.ts's
  // "Go to ..." palette commands render. Before this, five of eight
  // view1..view8 labels were a hand-written third copy that had already
  // drifted ("Go to Reports" here vs. "Risk evidence" everywhere else), and
  // typing "Reports" into the palette matched nothing (fuzzyRank is a strict
  // subsequence matcher). This pins every workspace label to NAV's own, by
  // position, so a future edit to either can't silently re-diverge.
  it("names every workspace shortcut (view1..view8) after NAV's own label, in NAV's order", () => {
    const workspace = SHORTCUTS.filter((s) => s.group === "Workspace");
    expect(workspace.map((s) => s.id)).toEqual(
      ["view1", "view2", "view3", "view4", "view5", "view6", "view7", "view8"],
    );
    expect(workspace).toHaveLength(NAV.length);
    workspace.forEach((shortcut, index) => {
      expect(shortcut.label).toBe(`Go to ${NAV[index].label}`);
    });
  });

  // C2 (Task 9 review): the Architecture canvas's own keyboard path had no
  // discoverability surface anywhere in the product -- the sheet listed 15
  // global bindings and none of the canvas's, and Alt+Arrow in particular
  // existed only in a source comment and a commit message. This pins that
  // the sheet now carries all three, grouped together and separately from
  // every document-level binding above.
  it("documents the Architecture canvas's own bindings in their own group", () => {
    const canvasGroup = SHORTCUTS.filter((s) => s.group === "Architecture canvas");
    expect(canvasGroup.map((s) => s.keys)).toEqual(["Arrow keys", "Enter", "Alt+Arrow"]);
    expect(canvasGroup.some((s) => /Alt\+Arrow/.test(s.keys) && /selected element/.test(s.label))).toBe(true);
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
