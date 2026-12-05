// App.tsx's MOUNT SITE, pinned in source text.
//
// I6 (Phase 4 whole-branch review): a reviewer mutation-tested this file against
// the full gate -- tsc, 772 tests, `vite build` and `npm run lint:styles`. Every
// one of these passed clean:
//
//   * deleting `<OverlayShell />` entirely -- ⌘K, ⌘F and `?` all dead, the whole
//     overlay system unmounted, and not one test noticed;
//   * deleting `presentation="overlay"` -- reinstates a recorded Critical, where
//     the fallback lands at `top: 100vh`, is clipped in full by
//     `body { overflow: hidden }`, and the user sees nothing at all;
//   * deleting `key={app.overlay ?? "none"}` -- reinstates the recorded
//     unrecoverable-boundary defect, where a crashed overlay can never clear.
//
// ErrorBoundary.test.tsx pins the component thoroughly and its call site not at
// all, which is exactly where the recorded defect lived. Nothing here can be
// asserted by rendering: App mounts AppProvider, which reads persisted state, and
// this repo's vitest environment is `node` with no DOM to mount into. So this
// uses the `?raw` source-assertion technique the repo already applies to the same
// class of gap in OverlayHost.test.tsx, base.test.ts, store.test.ts and
// Shell.test.tsx.
//
// The regexes are whitespace-tolerant on purpose: an exact string match on source
// breaks on a reformat that changes no behaviour, which is a false failure rather
// than a caught regression.
import { describe, expect, it } from "vitest";
import appSource from "./App.tsx?raw";

/** The body of a top-level function declaration, from its `function <name>(`
 *  through to the next one (or end of file). Isolating each function is what
 *  lets these assertions say "in OverlayShell" rather than "somewhere in the
 *  file" -- the difference between pinning the wiring and pinning that the
 *  characters exist. */
function functionBody(name: string): string {
  const start = appSource.indexOf(`function ${name}(`);
  expect(start, `App.tsx should declare ${name}`).toBeGreaterThan(-1);
  const next = appSource.indexOf("\nfunction ", start + 1);
  const nextExported = appSource.indexOf("\nexport default function ", start + 1);
  const ends = [next, nextExported].filter((index) => index > start);
  return appSource.slice(start, ends.length > 0 ? Math.min(...ends) : appSource.length);
}

describe("App.tsx source — overlay mount site", () => {
  it("imports real source text, not an empty stub", () => {
    // Sanity check on the `?raw` import itself, so nothing below can pass
    // vacuously against an empty string.
    expect(appSource.length).toBeGreaterThan(1000);
  });

  // Deleting this line unmounts the entire overlay system with every gate green.
  it("mounts OverlayShell inside the provider, so ⌘K / ⌘F / ? reach a live overlay host", () => {
    const app = functionBody("App");
    expect(app).toMatch(/<AppProvider>[\s\S]*<OverlayShell \/>[\s\S]*<\/AppProvider>/);
  });

  it("wraps OverlayHost -- and nothing else -- in OverlayShell's boundary", () => {
    expect(functionBody("OverlayShell")).toMatch(/<ErrorBoundary[\s\S]*?>\s*<OverlayHost \/>\s*<\/ErrorBoundary>/);
  });

  // Without the key, a caught throw's fallback replaces OverlayHost permanently:
  // `app.overlay` stays "palette", and there is no way back to a working overlay
  // short of reloading the whole app.
  it("keys that boundary on the open overlay, so dismissing it remounts clean", () => {
    expect(functionBody("OverlayShell")).toMatch(/key=\{\s*app\.overlay \?\? "none"\s*\}/);
  });

  // OverlayHost renders nothing in normal flow while healthy, so the default
  // "inline" fallback ends up entirely off-screen -- a crash the user cannot see.
  it("gives that boundary the overlay presentation, not the in-flow default", () => {
    expect(functionBody("OverlayShell")).toMatch(/presentation="overlay"/);
  });

  // I5: the label used to be the hardcoded "Command palette" for all three
  // overlays, so a crash in GlobalSearch or ShortcutSheet named the wrong region
  // -- on screen AND in ErrorBoundary's console.error, currently the only record
  // of the failure that exists anywhere.
  it("names the failed region from the overlay that is actually open", () => {
    const shell = functionBody("OverlayShell");
    expect(shell).toMatch(/fallbackLabel=\{[^}]*OVERLAY_TITLES\[app\.overlay\][^}]*\}/);
    expect(appSource).toMatch(/import \{[^}]*OVERLAY_TITLES[^}]*\} from "\.\/components\/overlay\/overlay-host-helpers";/);
  });

  // I5: "Try again" cannot clear THIS boundary -- resetting `failed` re-renders
  // the same children from the same unchanged `app.overlay` straight back into
  // the same throw. closeOverlay changes `app.overlay`, which changes the key
  // above, which remounts the boundary. It is the one action that works.
  it("gives the fallback a dismiss action that actually changes app.overlay", () => {
    expect(functionBody("OverlayShell")).toMatch(/onDismiss=\{\s*app\.closeOverlay\s*\}/);
  });

  // The routed boundary is a different case and must NOT pick up the overlay
  // presentation or a dismiss action: it sits inside an in-flow, scrollable
  // <main>, and switching views genuinely does remount it.
  it("leaves the routed view boundary on the in-flow default, keyed on the view", () => {
    const router = functionBody("Router");
    expect(router).toMatch(/<ErrorBoundary key=\{app\.view\} fallbackLabel=\{VIEW_LABEL\[app\.view\]\}>/);
    expect(router).not.toContain("presentation=");
    expect(router).not.toContain("onDismiss=");
  });
});
