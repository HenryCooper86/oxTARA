// The wire between TARAView's own selection state and the props AssetEditor
// highlights from.
//
// This file exists because of a specific whole-branch review finding: changing
// `assetRecordSelection={assetRecordSelection}` to `assetRecordSelection={null}`
// at TARAView's AssetEditor call site left `tsc` clean and the entire suite
// green, while every one of the four record kinds silently stopped
// highlighting. AssetEditor.test.tsx renders AssetEditor *directly* and passes
// the prop itself, so it pins the four render sites and cannot see the wire
// feeding them. The same review found the identical shape one level up --
// deleting `<OverlayShell />` from App.tsx unmounted the whole overlay system
// with all four gates still green -- so an unpinned wire is a known class here,
// not a one-off.
//
// Reachable without a DOM because the selection is seeded by a *lazy state
// initializer* (`mountSelection`, TARAView.tsx), not only by the effect below
// it: initializers run during render, so `renderToStaticMarkup` sees the
// populated value on the first render. The effect owns every update after
// mount and is genuinely out of reach here -- that half was verified visually
// (see the Task 12 and fix-round captures).
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { Asset, AttackPath, DamageScenario, FeasibilityMetrics, Item, Project, ThreatScenario } from "../lib/types";
import type { SearchHit } from "../lib/search";
// The literal text of TARAView.tsx, for the one wire below that a static
// render genuinely cannot reach. Vite's `?raw` imports a module's file content
// as a plain string (typed via vite/client, referenced from src/vite-env.d.ts).
import taraViewSource from "./TARAView.tsx?raw";

// Mutable so each test can set the pending hit before rendering. Hoisted with
// the `vi.mock` factory below, which vitest lifts above the imports.
const holder = vi.hoisted(() => ({ pending: null as SearchHit | null, project: null as Project | null }));

// Only `useApp` is replaced. `resolveTaraSelectionOnEffect` and
// `resolveAssetRecordSelection` stay REAL: they are the functions that turn a
// hit into the ids and the record selection, so stubbing them would hollow out
// exactly what this file is meant to prove.
vi.mock("../lib/store-context", async (importActual) => {
  const actual = await importActual<typeof import("../lib/store-context")>();
  return {
    ...actual,
    useApp: () => ({
      current: holder.project,
      pendingSelection: holder.pending,
      consumePendingSelection: () => holder.pending,
      mutateProject: () => {},
      setView: () => {},
      toast: () => {},
      assistantOpen: false,
      feasibilityMethod: "max" as const,
    }),
  };
});

// Imported after the mock so the component picks it up.
const { TARAView } = await import("./TARAView");
const { recordDomId } = await import("../components/builder/asset-editor-helpers");

function metrics(): FeasibilityMetrics {
  return { elapsedTime: 3, specialistExpertise: 3, knowledge: 3, windowOfOpportunity: 3, equipment: 3 };
}

function attackPath(id: string, title: string): AttackPath {
  return { id, title, description: "", vector: "remote", feasibility: metrics() };
}

function damageScenario(id: string, title: string): DamageScenario {
  return { id, title, description: "", impact: { safety: 0, financial: 1, operational: 0, privacy: 0 } };
}

function threatScenario(id: string, over: Partial<ThreatScenario> = {}): ThreatScenario {
  return { id, title: `Threat ${id}`, description: "", stride: "tampering", attackPaths: [], controlLinks: [], ...over };
}

function fixtureAsset(): Asset {
  return {
    id: "ast-1",
    name: "Central Gateway",
    description: "",
    securityProperties: ["integrity"],
    damageScenarios: [damageScenario("dmg-1", "Loss of braking"), damageScenario("dmg-2", "Personal data exfiltration")],
    threatScenarios: [
      threatScenario("thr-1", {
        attackPaths: [attackPath("atk-1", "Stolen credentials replayed"), attackPath("atk-2", "CAN frame injection")],
      }),
      threatScenario("thr-2"),
    ],
  };
}

function fixtureItem(): Item {
  return { id: "itm-1", name: "Zonal E/E platform", description: "", components: [], assets: [fixtureAsset()] };
}

function fixtureProject(): Project {
  return {
    id: "prj-1",
    name: "Zonal Gateway Reference TARA",
    description: "",
    vehicleType: "passenger",
    version: "1.0.0",
    standard: "ISO/SAE 21434",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    items: [fixtureItem()],
    controls: [],
  };
}

function emptyProject(): Project {
  return { ...fixtureProject(), items: [] };
}

function hit(over: Partial<SearchHit> & Pick<SearchHit, "kind" | "id">): SearchHit {
  return { label: "", context: "", view: "tara", itemId: "itm-1", assetId: "ast-1", ...over };
}

function renderWith(pending: SearchHit | null, project: Project = fixtureProject()): string {
  holder.pending = pending;
  holder.project = project;
  return renderToStaticMarkup(<TARAView />);
}

/**
 * The `class` of the one element carrying `domId`. Keyed by each row's own id
 * rather than by scanning for a class anywhere in the document, and throws
 * when the row is absent so a row that stops rendering fails loudly instead of
 * comparing two empty strings. Same shape, and the same reasoning, as
 * AssetEditor.test.tsx's helper.
 */
function classOf(markup: string, domId: string): string {
  const escaped = domId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const tag = markup.match(new RegExp(`<[a-z]+[^>]*\\sid="${escaped}"[^>]*>`));
  if (!tag) throw new Error(`no element with id="${domId}" in the rendered markup`);
  return tag[0].match(/\sclass="([^"]*)"/)?.[1] ?? "";
}

describe("TARAView selection wiring", () => {
  it("offers the next pending decision once the focused decision has a saved rationale", () => {
    const project = fixtureProject();
    const asset = project.items[0].assets[0];
    asset.damageScenarios[0].impact.operational = 4;
    const path = asset.threatScenarios[0].attackPaths[0];
    const target = hit({ kind: "attackPath", id: path.id, threatId: "thr-1", intent: "treatment" });
    expect(renderWith(target, project)).not.toContain("Next decision ·");
    path.treatment = { option: "reduce", rationale: "Record the bench result before reassessment." };
    expect(renderWith(target, project)).toContain(`Next decision · ${asset.threatScenarios[0].attackPaths[1].title}`);
  });
  it("shows an actionable next task for the unfinished boundary", () => {
    const markup = renderWith(null);
    expect(markup).toContain("Describe this boundary");
    expect(markup).toContain("Describe the boundary and operating context for Zonal E/E platform.");
  });

  it("relays a damage hit down to AssetEditor, lighting that row and not its sibling", () => {
    const markup = renderWith(hit({ kind: "damage", id: "dmg-2" }));
    // Exact `toBe`, both directions: `toContain("is-selected")` would pass on
    // a markup blob that happened to carry the class on some other element.
    expect(classOf(markup, recordDomId("damage", "dmg-2"))).toBe("path-row is-selected");
    expect(classOf(markup, recordDomId("damage", "dmg-1"))).toBe("path-row");
  });

  it("relays an attack-path hit, which also proves the parent threat was expanded", () => {
    // An attack-path row only exists in the DOM once its parent threat card is
    // open, so finding the row at all is the expansion assertion -- `classOf`
    // throws if it is absent.
    const markup = renderWith(hit({ kind: "attackPath", id: "atk-2", threatId: "thr-1" }));
    expect(classOf(markup, recordDomId("attackPath", "atk-2"))).toBe("path-row is-selected");
    expect(classOf(markup, recordDomId("attackPath", "atk-1"))).toBe("path-row");
  });

  it("an asset hit opens the editor with no record row selected", () => {
    // The control case, and it has to be an *asset* hit rather than a null
    // one: with nothing pending, `resolveTaraSelectionOnEffect` selects the
    // first item but no asset, so AssetEditor never renders and there are no
    // record rows to assert about. An asset hit routes to the same editor
    // while `resolveAssetRecordSelection` returns null for it (only the four
    // record kinds map to a selection), which is exactly the state that
    // distinguishes "the wire carries a real selection" from "`is-selected`
    // is hardcoded on that row" -- without it, hardcoding the class into the
    // damage row would pass the first test.
    const markup = renderWith(hit({ kind: "asset", id: "ast-1" }));
    expect(classOf(markup, recordDomId("damage", "dmg-1"))).toBe("path-row");
    expect(classOf(markup, recordDomId("damage", "dmg-2"))).toBe("path-row");
  });
});

/**
 * A registry-control search hit carries no itemId/assetId (a control is project-wide --
 * see search.ts's collectSearchHits) and so cannot route through the item tree at all; it
 * opens the risk register straight on the Controls tab with the hit row highlighted instead.
 *
 * Reachable on the mount path for the same reason every other case above is: `showRegister`
 * and `registerFocus` are seeded by lazy state initializers reading the unconsumed pending
 * hit directly (TARAView.tsx), which run during render and so are visible to
 * `renderToStaticMarkup` -- the effect that handles a hit arriving while already mounted
 * is not (`useEffect` never runs under SSR), same limitation as every other case here.
 */
describe("TARAView registry-control search navigation", () => {
  function projectWithControl(): Project {
    return { ...fixtureProject(), controls: [{ id: "ctl-1", title: "Secure boot", status: "proposed" }] };
  }

  it("opens the register on the Controls tab with the hit control's row selected", () => {
    const markup = renderWith(hit({ kind: "control", id: "ctl-1" }), projectWithControl());
    expect(markup).toContain('aria-label="Controls register"');
    expect(classOf(markup, "control-row-ctl-1")).toBe("is-selected");
  });
});

describe("TARAView guided journey wiring", () => {
  it("renders the guided first-run checklist without the duplicate pulse for a zero-item analysis", () => {
    const markup = renderWith(null, emptyProject());
    expect(markup).toContain("first-run-checklist");
    expect(markup).toContain("What are you assessing?");
    expect(markup).toContain("What needs protection?");
    expect(markup).toContain("What harm could occur?");
    expect(markup).toContain("Define system boundary");
    expect(markup).toContain("No system boundaries yet.");
    expect(markup).not.toContain("analysis-pulse-card");
    expect(markup).not.toContain("guided-stage-banner");
    expect(markup).not.toContain("Define the first system boundary");
    expect(markup).not.toContain("Add first item");
  });

  it("adds the stage banner above the unchanged item editor once a boundary exists", () => {
    const markup = renderWith(null, fixtureProject());
    expect(markup).toContain("guided-stage-banner");
    expect(markup).toContain("analysis-pulse-card");
    expect(markup).toContain("Zonal E/E platform");
    expect(markup).toContain("Assets (1)");
    expect(markup).not.toContain("first-run-checklist");
  });
});

/**
 * The second wire into AssetEditor, which the render tests above cannot see.
 *
 * `onSelectRecord` is what makes clicking a threat card *retarget* the record
 * selection, and that selection is a write target: the Copilot's "Attack
 * paths", "Mitigations" and "Feasibility" actions push generated records into
 * exactly that threat and stamp an aiEvidence entry naming it. Severing it
 * does not break the highlight, so nothing visible fails -- the target simply
 * goes back to being pinned to whatever a search last selected, silently
 * reverting the fix that made it follow the engineer's focus.
 *
 * Verified unpinnable by a static render before resorting to source text:
 * deleting the prop leaves all 955 behavioural tests green, because it is only
 * ever invoked from a click handler and `renderToStaticMarkup` throws every
 * handler away. This is the repo's established fallback for that exact case
 * (store.test.ts, OverlayHost.test.tsx, Shell.test.tsx, base.test.ts,
 * App.test.tsx all use it), not a shortcut taken instead of a real assertion.
 */
describe("TARAView.tsx source — the handler wire a static render cannot reach", () => {
  it("imports real source text, not an empty stub", () => {
    // Guards the check below against passing vacuously on an empty string:
    // Vitest stubs every `*.css` import to an empty module by default and
    // nothing guards `.tsx?raw` the same way.
    expect(taraViewSource.length).toBeGreaterThan(1000);
  });

  it("hands AssetEditor a way to retarget the record selection", () => {
    expect(taraViewSource).toMatch(/onSelectRecord=\{setAssetRecordSelection\}/);
  });
});
