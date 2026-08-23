// OverlayHost mounts whichever of CommandPalette, GlobalSearch or ShortcutSheet is
// active behind an `overlay === "<id>"` conditional (see OverlayHost.tsx's own header).
// Actually reaching the "shortcuts" branch means rendering with a live `app.overlay`
// state of "shortcuts" -- OverlayHost reads `useApp()`, and nothing in this repo's test
// suite renders it inside a provider with that state pre-set (ShortcutSheet.test.tsx
// tests ShortcutSheet directly, never through OverlayHost's own wiring). So deleting
// just the `{overlay === "shortcuts" && <ShortcutSheet .../>}` line leaves every test in
// this repo green. This pins its presence directly in source text instead, the same
// technique store.test.ts's "applyCurrent invariant" and Shell.test.tsx's "global
// keydown listener" guards use.
import { describe, expect, it } from "vitest";
// The literal text of OverlayHost.tsx -- Vite's `?raw` suffix imports a module's file
// content as a plain string (typed via vite/client, referenced from src/vite-env.d.ts).
import overlayHostSource from "./OverlayHost.tsx?raw";

describe("OverlayHost.tsx source — ShortcutSheet mount", () => {
  it("imports real source text, not an empty stub", () => {
    // Sanity check for the `?raw` import itself: Vitest stubs every `*.css` import to an
    // empty module by default (see vitest.config.ts's `css.include` comment) -- nothing
    // guards `.tsx?raw` the same way, so this is the second, independent line of
    // defense against the two `toContain` checks below passing vacuously on an empty
    // string, not the only one.
    expect(overlayHostSource.length).toBeGreaterThan(1000);
  });

  it("imports ShortcutSheet and mounts it when overlay is \"shortcuts\"", () => {
    expect(overlayHostSource).toContain('import { ShortcutSheet } from "./ShortcutSheet";');
    expect(overlayHostSource).toContain('{overlay === "shortcuts" && <ShortcutSheet platform={platform} />}');
  });
});
