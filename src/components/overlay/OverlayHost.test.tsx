// OverlayHost mounts whichever of CommandPalette, GlobalSearch or ShortcutSheet is
// active behind an `overlay === "<id>"` conditional (see OverlayHost.tsx's own header).
// Actually reaching any of those branches means rendering with a live `app.overlay`
// state -- OverlayHost reads `useApp()`, and nothing in this repo's test suite renders
// it inside a provider with that state pre-set (CommandPalette/GlobalSearch/ShortcutSheet
// are each tested directly, never through OverlayHost's own wiring). So deleting any one
// of the three `{overlay === "..." && <... />}` lines leaves every test in this repo
// green: ⌘K, ⌘F or `?` would open an empty dialog with nothing in it. This pins all
// three in source text instead, the same technique store.test.ts's "applyCurrent
// invariant" and Shell.test.tsx's "global keydown listener" guards use.
//
// The regexes below are deliberately whitespace-tolerant rather than exact string
// matches: an exact match on rendered source breaks on a reformat that changes no
// behaviour at all, which is a false failure, not a caught regression.
import { describe, expect, it, vi } from "vitest";
// The literal text of OverlayHost.tsx -- Vite's `?raw` suffix imports a module's file
// content as a plain string (typed via vite/client, referenced from src/vite-env.d.ts).
import overlayHostSource from "./OverlayHost.tsx?raw";
import { OVERLAY_TITLES, overlayEscape } from "./overlay-host-helpers";

describe("OverlayHost.tsx source — overlay mounts", () => {
  it("imports real source text, not an empty stub", () => {
    // Sanity check for the `?raw` import itself: Vitest stubs every `*.css` import to an
    // empty module by default (see vitest.config.ts's `css.include` comment) -- nothing
    // guards `.tsx?raw` the same way, so this is the second, independent line of
    // defense against the checks below passing vacuously on an empty string, not the
    // only one.
    expect(overlayHostSource.length).toBeGreaterThan(1000);
  });

  it("imports CommandPalette and mounts it when overlay is \"palette\"", () => {
    expect(overlayHostSource).toMatch(/import \{ CommandPalette \} from "\.\/CommandPalette";/);
    expect(overlayHostSource).toMatch(
      /\{\s*overlay === "palette"\s*&&\s*<CommandPalette\b[\s\S]{0,200}?\/>\s*\}/,
    );
  });

  it("imports GlobalSearch and mounts it when overlay is \"search\"", () => {
    expect(overlayHostSource).toMatch(/import \{ GlobalSearch \} from "\.\/GlobalSearch";/);
    expect(overlayHostSource).toMatch(/\{\s*overlay === "search"\s*&&\s*\(/);
    expect(overlayHostSource).toMatch(/<GlobalSearch\b/);
  });

  it("imports ShortcutSheet and mounts it when overlay is \"shortcuts\"", () => {
    expect(overlayHostSource).toMatch(/import \{ ShortcutSheet \} from "\.\/ShortcutSheet";/);
    expect(overlayHostSource).toMatch(
      /\{\s*overlay === "shortcuts"\s*&&\s*<ShortcutSheet\b[\s\S]{0,120}?\/>\s*\}/,
    );
  });

  // C1: the Esc listener has to be registered in the CAPTURE phase (the third
  // argument), not the bubble phase. A capture-phase listener on `document` runs before
  // every bubble-phase listener on that same node whatever order they were added in,
  // which is what makes "one Esc closes exactly one layer, the topmost" structurally
  // true rather than mount-order-dependent. Dropping the `true` reinstates the
  // draft-destroying bug (Esc closes the palette AND the Modal behind it) with the
  // whole suite still green, since there is no DOM here to dispatch a real Esc against.
  it("registers its Esc listener in the capture phase, and removes it from the same phase", () => {
    expect(overlayHostSource).toMatch(/document\.addEventListener\(\s*"keydown",\s*onKeyDown,\s*true\s*\)/);
    expect(overlayHostSource).toMatch(/document\.removeEventListener\(\s*"keydown",\s*onKeyDown,\s*true\s*\)/);
  });

  it("routes that listener through overlayEscape rather than reimplementing it inline", () => {
    expect(overlayHostSource).toMatch(/overlayEscape\(\s*event,\s*overlay,\s*closeOverlay\s*\)/);
  });
});

// The whole point of extracting this from the effect's inline closure: with vitest's
// `node` environment there is no `document` to dispatch a real keydown against, so an
// inline handler is literally unreachable from a test and every line inside it -- the
// stopImmediatePropagation call above all -- is unpinnable.
describe("overlayEscape", () => {
  function fakeEvent(key: string) {
    return { key, preventDefault: vi.fn(), stopImmediatePropagation: vi.fn() };
  }

  it("closes the open overlay on Escape", () => {
    const closeOverlay = vi.fn();
    overlayEscape(fakeEvent("Escape"), "palette", closeOverlay);
    expect(closeOverlay).toHaveBeenCalledTimes(1);
  });

  // The fix for C1, asserted as its own fact. `preventDefault` alone does NOT stop
  // sibling listeners, and `stopPropagation` would not either -- Modal's Esc listener,
  // Shell's and menu.tsx's are all on `document` too, and stopPropagation only stops
  // OTHER nodes. Deleting this one call is what let a single Esc close the palette and
  // the flow editor behind it, wiping the user's whole draft.
  it("stops the event reaching every other document-level Esc listener", () => {
    const event = fakeEvent("Escape");
    overlayEscape(event, "palette", () => {});
    expect(event.stopImmediatePropagation).toHaveBeenCalledTimes(1);
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
  });

  // The other half of the contract: with nothing open this listener must leave the
  // event completely untouched, so a Modal's own Esc (bubble phase) behaves exactly as
  // it would if this listener did not exist at all.
  it("leaves the event entirely alone when no overlay is open", () => {
    const event = fakeEvent("Escape");
    const closeOverlay = vi.fn();
    overlayEscape(event, null, closeOverlay);
    expect(closeOverlay).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(event.stopImmediatePropagation).not.toHaveBeenCalled();
  });

  it("leaves every other key alone, even with an overlay open", () => {
    const event = fakeEvent("Enter");
    const closeOverlay = vi.fn();
    overlayEscape(event, "search", closeOverlay);
    expect(closeOverlay).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(event.stopImmediatePropagation).not.toHaveBeenCalled();
  });
});

// I5: App.tsx's OverlayShell boundary names the failed region from this map, so a crash
// in GlobalSearch says "Search this project" rather than the hardcoded "Command palette"
// it used to say for all three -- on screen AND in ErrorBoundary's console.error, which
// is currently the only record of the failure that exists anywhere.
describe("OVERLAY_TITLES", () => {
  it("names every overlay id distinctly", () => {
    expect(OVERLAY_TITLES.palette).toBe("Command palette");
    expect(OVERLAY_TITLES.search).toBe("Search this project");
    expect(OVERLAY_TITLES.shortcuts).toBe("Keyboard shortcuts");
    expect(new Set(Object.values(OVERLAY_TITLES)).size).toBe(3);
  });
});
