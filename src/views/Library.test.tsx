// Platform-packs tab of the threat library: the match pill / empty-state
// accounting and the per-pack uniqueness of TemplateGrid's DOM ids.
//
// This repo's vitest config runs in `environment: "node"` — no DOM — so the
// renders go through `renderToStaticMarkup` (same harness as Assurance.test.tsx).
// The search input can't be *typed into* without a DOM; instead the mocked
// `useState` below pre-seeds the platforms tab and the query, which exercises
// the same render path a keystroke would produce. `useState` call order inside
// `Library` is fixed (tab, query, expanded, targetItem) and the tab call's
// "assets" initial value marks each render boundary.
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Library } from "./Library";
import { PLATFORM_PACKS } from "../lib/platform-catalog";

const harness = vi.hoisted(() => ({
  tab: null as string | null,
  query: null as string | null,
}));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  let call = 0; // useState index within the current Library render
  return {
    ...actual,
    useState: (initial: unknown) => {
      if (initial === "assets") { // Library's first useState — render boundary
        call = 1;
        return [harness.tab ?? initial, () => {}];
      }
      const index = call++;
      if (index === 1 && harness.query != null) return [harness.query, () => {}];
      return actual.useState(initial);
    },
  };
});

vi.mock("../lib/store-context", () => ({
  useApp: () => ({
    current: null,
    controlLibrary: [],
    feasibilityMethod: "max" as const,
    toast: () => {},
    setView: () => {},
    mutateProject: () => {},
    commitContinuousAssurance: () => {},
    removeControlFromLibrary: () => {},
  }),
}));

function renderLibrary(tab: string, query: string | null = null): string {
  harness.tab = tab;
  harness.query = query;
  try {
    return renderToStaticMarkup(<Library />);
  } finally {
    harness.tab = null;
    harness.query = null;
  }
}

describe("Library platform packs tab", () => {
  it("shows matching architecture starters without the empty state when only an architecture matches", () => {
    // "domain controller" matches the Journey-class ADAS domain controller
    // architecture starter's name but no platform template — this previously
    // rendered the red "No matching platform templates" status box alongside
    // the starter card, with the pill reading "0 templates".
    const markup = renderLibrary("platforms", "domain controller");
    expect(markup).not.toContain('role="status"');
    expect(markup).toContain("Journey-class ADAS domain controller");
    expect(markup).toContain(">1 match</span>");
  });

  it("counts templates and architecture starters in the match pill", () => {
    const expected = PLATFORM_PACKS.reduce((sum, pack) => sum + pack.templates.length + pack.architectures.length, 0);
    const markup = renderLibrary("platforms");
    expect(markup).toContain(`>${expected} matches</span>`);
  });

  it("keeps every rendered id unique across packs, with aria-controls resolving inside the same pack", () => {
    // Every platform pack used to render its grid with the same
    // "platform-template" prefix, duplicating `platform-template-0` etc.
    expect(PLATFORM_PACKS.filter((pack) => pack.templates.length > 0).length).toBeGreaterThanOrEqual(2);
    const markup = renderLibrary("platforms");
    const ids = [...markup.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    for (const pack of PLATFORM_PACKS) {
      const controls = [...markup.matchAll(new RegExp(`aria-controls="(platform-template-${pack.id}-\\d+)"`, "g"))].map((m) => m[1]);
      for (const id of controls) expect(ids).toContain(id);
    }
  });
});
