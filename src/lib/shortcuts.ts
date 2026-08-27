// oxTARA — keyboard shortcut matching: platform-aware, pure, and text-input safe.
//
// `matchShortcut` is the single place that turns a raw `keydown` into a
// `ShortcutId`. It is deliberately a pure function (no DOM writes, no
// `preventDefault`) so it stays trivially unit-testable — the caller (a
// `document`-level listener, e.g. `OverlayHost`) decides what to do with the
// result. `SHORTCUTS` is the discoverability surface (the shortcut sheet,
// Task 7): most of it is generated from the same `DEFS` table `matchShortcut`
// reads, so those rows can never drift from what actually fires. It also
// carries a handful of display-only rows (`CANVAS_DISPLAY_ONLY`, Task 9
// review C2) for bindings that live entirely inside a component's own
// keydown handler rather than through `matchShortcut` -- the Architecture
// canvas's roving-focus arrows, Enter and Alt+Arrow nudge. Those rows are
// hand-authored, not generated, so unlike the DEFS-backed ones they carry
// no structural guarantee against drifting from ArchitectureCanvas.tsx's
// actual behavior; keeping them in sync is a discipline, not a mechanism.
import { NAV } from "./nav";

export type ShortcutId =
  | "palette"
  | "search"
  | "save"
  | "undo"
  | "redo"
  | "assistant"
  | "shortcuts"
  | "view1"
  | "view2"
  | "view3"
  | "view4"
  | "view5"
  | "view6"
  | "view7"
  | "view8"
  | "view9"
  | "view0";

export type Platform = "mac" | "other";

// `undo`/`redo` need to tell "the mod key alone" from "mod + shift" apart;
// `shortcuts` (bare `?`) needs no mod key held at all. Nothing here needs a
// bare-shift-only binding, so those are the only three shapes.
type ModSpec = "mod" | "mod-shift" | "none";

interface ShortcutDef {
  id: ShortcutId;
  /** `KeyboardEvent.key`, lowercase, matched with `event.key.toLowerCase()`. */
  key: string;
  mods: ModSpec;
  /** Display form. "⌘" stands for the platform mod key (Cmd on mac, Ctrl elsewhere) —
   *  consuming UI (the shortcut sheet, Task 7) substitutes per-platform for display. */
  keys: string;
  label: string;
  group: string;
}

// view1..view9, then view0, map to store.tsx's `View` union in NAV order
// order (dashboard, tara, architecture, safety, assurance, library, reports,
// settings) — Task 7 wires these to workspace navigation in that order, and
// commands.ts's `navTargetForShortcut` indexes into NAV the same way, so the
// id/key/digit mapping below and the target it resolves to can't drift onto
// different orders independently.
//
// Labels for the workspace entries are NOT hand-written here (Task 7
// review, I3): they read `NAV[i].label` -- the exact same string Shell.tsx's
// sidebar and commands.ts's "Go to ..." palette commands already render --
// rather than a third, independent copy of workspace names. A hand-written
// copy is exactly the failure nav.ts's own header comment documents: five of
// eight once disagreed with NAV ("Go to Reports" here, "Risk evidence"
// everywhere else), so the sheet taught a name the palette's own fuzzy
// matcher (a strict subsequence matcher) couldn't find a workspace by.
const DEFS: ShortcutDef[] = [
  { id: "palette", key: "k", mods: "mod", keys: "⌘K", label: "Open command palette", group: "General" },
  { id: "search", key: "f", mods: "mod", keys: "⌘F", label: "Search this project", group: "General" },
  { id: "shortcuts", key: "?", mods: "none", keys: "?", label: "Show keyboard shortcuts", group: "General" },
  { id: "assistant", key: "\\", mods: "mod", keys: "⌘\\", label: "Toggle the AI assistant", group: "General" },
  { id: "save", key: "s", mods: "mod", keys: "⌘S", label: "Save now", group: "Edit" },
  { id: "undo", key: "z", mods: "mod", keys: "⌘Z", label: "Undo", group: "Edit" },
  { id: "redo", key: "z", mods: "mod-shift", keys: "⌘⇧Z", label: "Redo", group: "Edit" },
  { id: "view1", key: "1", mods: "mod", keys: "⌘1", label: `Go to ${NAV[0].label}`, group: "Workspace" },
  { id: "view2", key: "2", mods: "mod", keys: "⌘2", label: `Go to ${NAV[1].label}`, group: "Workspace" },
  { id: "view3", key: "3", mods: "mod", keys: "⌘3", label: `Go to ${NAV[2].label}`, group: "Workspace" },
  { id: "view4", key: "4", mods: "mod", keys: "⌘4", label: `Go to ${NAV[3].label}`, group: "Workspace" },
  { id: "view5", key: "5", mods: "mod", keys: "⌘5", label: `Go to ${NAV[4].label}`, group: "Workspace" },
  { id: "view6", key: "6", mods: "mod", keys: "⌘6", label: `Go to ${NAV[5].label}`, group: "Workspace" },
  { id: "view7", key: "7", mods: "mod", keys: "⌘7", label: `Go to ${NAV[6].label}`, group: "Workspace" },
  { id: "view8", key: "8", mods: "mod", keys: "⌘8", label: `Go to ${NAV[7].label}`, group: "Workspace" },
  { id: "view9", key: "9", mods: "mod", keys: "⌘9", label: `Go to ${NAV[8].label}`, group: "Workspace" },
  { id: "view0", key: "0", mods: "mod", keys: "⌘0", label: `Go to ${NAV[9].label}`, group: "Workspace" },
];

// The Architecture canvas's own keyboard path (Spec §4.5, Task 9 review C2):
// plain Arrow keys move the roving focus stop between elements and flows,
// Enter selects the focused one, and Alt+Arrow repositions a selected
// element. None of this goes through `matchShortcut` -- it's read directly
// off native keydown events inside ArchitectureCanvas.tsx's own buttons, the
// same way a text input's own arrow-key caret movement is never a global
// shortcut either -- so before this it had no discoverability surface
// anywhere in the product; Alt+Arrow in particular existed only in a source
// comment and a commit message, which turned it into a silently rebound key
// (a keyboard-only user's old "arrow nudges the focused node" muscle memory
// now does nothing, or moves focus instead, with zero explanation reachable
// in the app). Listed here, in DEFS' own row shape, purely so the sheet
// (ShortcutSheet.tsx) renders them alongside every other binding --
// deliberately a SEPARATE array from DEFS, never merged into it, so
// `matchShortcut`'s loop (which reads only DEFS, shortcuts.ts:157) can never
// treat one of these as an event to match. A parallel `matchable: false`
// flag on DEFS itself was the other option; a separate array makes "this
// can never fire" a structural fact instead of a flag every future DEFS
// entry has to remember to check.
const CANVAS_DISPLAY_ONLY: { id: string; keys: string; label: string; group: string }[] = [
  { id: "canvas-focus", keys: "Arrow keys", label: "Move focus between canvas objects", group: "Architecture canvas" },
  { id: "canvas-select", keys: "Enter", label: "Select the focused canvas object", group: "Architecture canvas" },
  // "focused", not "selected" (Phase 4 review, M7): `onCanvasKeyDown` nudges
  // whichever button the keydown fired on (its `nudgeTarget`), and `onFocus`
  // moves the roving stop without ever selecting -- so arrowing to a node
  // and pressing Alt+Arrow moves *that* node while the inspector and the
  // live region still name a different one. The two qualifiers are the other
  // half of the same accuracy fix: `canMove` is false for the read-only
  // Analyze-mode canvas (Alt+Arrow there does nothing at all), and holding
  // Shift swaps the 8px step for 20px.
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
];

export const SHORTCUTS: { id: string; keys: string; label: string; group: string }[] = [
  ...DEFS.map(({ id, keys, label, group }) => ({ id, keys, label, group })),
  ...CANVAS_DISPLAY_ONLY,
];

// <input> types that take no keyboard text -- a checkbox or radio (e.g.
// GoalsPanel.tsx's checkbox, Settings.tsx's radios) is a click target, not a
// text field, so a bare-key shortcut must fire normally while one has focus.
const NON_TEXT_INPUT_TYPES = new Set([
  "checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "image", "hidden",
]);

// The uppercased tag name of a duck-typed event target, or "" when the
// target isn't element-shaped at all. Reads duck-typed fields rather than
// `instanceof HTMLElement` so the test suite's plain-object event targets
// (there is no DOM under vitest's "node" environment) exercise the exact
// same code path production events do.
function tagNameOf(target: EventTarget | null): string {
  if (target === null || typeof target !== "object") return "";
  const tag = (target as { tagName?: unknown }).tagName;
  return typeof tag === "string" ? tag.toUpperCase() : "";
}

// True for a target that owns a real, engine-provided undo stack of its
// own: an <input> whose type takes keyboard text (including the default,
// untyped <input>, which is type="text"), a <textarea>, or a contenteditable
// region. This is the ⌘Z/⌘⇧Z rule's predicate (commands.ts's
// `shouldSkipForTextEntry`), and it is deliberately NARROWER than
// `isTextEntryTarget` below.
//
// The two rules are NOT the same rule and must never be re-merged (Phase 4
// review, I1). `isTextEntryTarget` includes <select>, which is right for the
// bare-`?` rule — a <select> does character type-ahead, so a literal "?"
// keystroke belongs to it. It is wrong for undo/redo: **a <select> has no
// native undo stack in any engine**, so deferring ⌘Z to it hands the
// keystroke to nobody at all — the app skips its own undo and the browser
// does nothing either, silently swallowing the one shortcut a user reaching
// for it while a rating dropdown has focus most wants (30 `<Select>` call
// sites, concentrated in exactly the impact/feasibility ratings work).
//
// The "a second copy will drift" argument that originally justified sharing
// one predicate is exactly what conflated them. Sharing is preserved where
// it is real — both read the same `NON_TEXT_INPUT_TYPES` set and the same
// duck-typing, because `isTextEntryTarget` is literally defined as this
// function plus <select> — so the ONE place the two rules differ is the one
// visible line below, not a second copy that can drift on input types.
export function isNativeUndoTarget(target: EventTarget | null): boolean {
  if (target === null || typeof target !== "object") return false;
  const el = target as { isContentEditable?: unknown; type?: unknown };
  if (el.isContentEditable === true) return true;
  const tag = tagNameOf(target);
  if (tag === "TEXTAREA") return true;
  if (tag !== "INPUT") return false;
  const type = typeof el.type === "string" ? el.type.toLowerCase() : "text";
  return !NON_TEXT_INPUT_TYPES.has(type);
}

// True for every target a *bare-key* shortcut must not steal a keystroke
// from: everything `isNativeUndoTarget` covers, plus <select>, whose
// character type-ahead consumes printable keys (including "?") even though
// it has no undo history to defer ⌘Z to. Used only by `matchShortcut`'s
// `mods: "none"` branch below.
export function isTextEntryTarget(target: EventTarget | null): boolean {
  return isNativeUndoTarget(target) || tagNameOf(target) === "SELECT";
}

/** Editing controls where global Mod+F belongs to the browser or editor. */
export function isShortcutEditingTarget(target: EventTarget | null): boolean {
  if (target === null || typeof target !== "object") return false;
  const element = target as {
    isContentEditable?: unknown;
    role?: unknown;
    getAttribute?: (name: string) => string | null;
    closest?: (selector: string) => unknown;
  };
  const tag = tagNameOf(target);
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || element.isContentEditable === true) return true;
  const role = typeof element.role === "string" ? element.role : element.getAttribute?.("role");
  if (role === "textbox" || role === "combobox") return true;
  if (typeof element.closest !== "function") return false;
  try {
    return Boolean(element.closest(
      'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"]',
    ));
  } catch {
    return false;
  }
}

function modsMatch(event: KeyboardEvent, platform: Platform, mods: ModSpec): boolean {
  // Alt is not part of any binding below; excluding it whenever it's held
  // keeps every combo exact rather than a subset match.
  if (event.altKey) return false;
  const metaOnly = event.metaKey && !event.ctrlKey;
  const ctrlOnly = event.ctrlKey && !event.metaKey;
  // The platform-correct mod key -- Cmd on mac, Ctrl elsewhere -- and never
  // the other platform's, so Ctrl+K on mac (a real terminal/emacs binding)
  // and Cmd+K on Windows (which doesn't exist) both fall through untouched.
  const mod = platform === "mac" ? metaOnly : ctrlOnly;
  switch (mods) {
    case "mod":
      return mod && !event.shiftKey;
    case "mod-shift":
      return mod && event.shiftKey;
    case "none":
      // Deliberately does not check `shiftKey`: "?" is produced by Shift+/ on
      // a US layout, so a real browser event for it carries `shiftKey: true`
      // even though nothing beyond the bare key was intended. Keying off
      // Ctrl/Cmd instead of Shift is what makes that real event still count
      // as "no modifier" the way `event.key === "?"` already implies.
      return !event.metaKey && !event.ctrlKey;
  }
}

/**
 * Matches a `keydown` event to a `ShortcutId`, or `undefined` if it isn't
 * one of ours. Pure: never calls `preventDefault`, never touches the DOM
 * beyond reading `event.target`'s shape.
 *
 * The text-input rule cuts both ways. A bare-key shortcut (`mods: "none"` —
 * currently only `?`) is suppressed while focus is on a text-entry target,
 * so typing a literal "?" into a field never opens the shortcut sheet. A
 * modified shortcut (`⌘K`, `⌘F`, ...) is exempt from that check and fires
 * regardless of focus — otherwise the palette becomes unreachable exactly
 * when the user is mid-edit, which is the one case a naive "ignore
 * everything while typing" guard gets wrong.
 */
export function matchShortcut(event: KeyboardEvent, platform: Platform): ShortcutId | undefined {
  const key = event.key.toLowerCase();
  for (const def of DEFS) {
    if (def.key !== key) continue;
    if (!modsMatch(event, platform, def.mods)) continue;
    if (def.mods === "none" && isTextEntryTarget(event.target)) return undefined;
    return def.id;
  }
  return undefined;
}
