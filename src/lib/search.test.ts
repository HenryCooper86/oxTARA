import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { collectSearchHits, searchProject, type SearchHit, type SearchKind } from "./search";
import {
  FEAS, IMPACT, makeAsset, makeAttackPath, makeDamage, makeItem, makeProject, makeThreat,
} from "./__fixtures__/project";
import { newGoal, newClaim } from "./assurance";
import prePhase3Fixture from "./__fixtures__/pre-phase-3-project.json";
import type { Project } from "./types";
import {
  activeHit, GlobalSearch, nextActiveId, optionId, rankedGroups,
} from "../components/overlay/GlobalSearch";

/** Returns a fresh deep clone every call so no test can leak a mutation into another —
 *  same convention as assurance.test.ts/reporting.test.ts/treatment.test.ts's own
 *  loadPrePhase3Fixture, kept local rather than imported since none of those files
 *  export it and this file is not in this task's scope to add that export to. */
function loadPrePhase3Fixture(): Project {
  return JSON.parse(JSON.stringify(prePhase3Fixture)) as Project;
}

const ALL_KINDS: SearchKind[] = [
  "item", "asset", "damage", "threat", "attackPath", "mitigation",
  "element", "flow", "hazardousEvent", "goal", "claim",
];

/** A project with at least one real record of every one of the eleven kinds
 *  spec §4.3 requires, each with a distinctive label so a query can target
 *  it specifically. Built by hand (not `makeProject`'s one-item-one-asset
 *  default) because architecture, functional safety and the assurance case
 *  aren't covered by that fixture's shape at all. */
function fullProject(): Project {
  const attackPath = makeAttackPath({ title: "Rogue diagnostic session hijack", feasibility: FEAS(3) });
  const threat = makeThreat({
    title: "Spoofed UDS diagnostic session",
    attackPaths: [attackPath],
    mitigations: ["Mutual TLS on the diagnostic channel"],
  });
  const damage = makeDamage({ title: "Unauthorized ECU reflash", impact: IMPACT(2) });
  const asset = makeAsset({
    name: "Gateway ECU Firmware",
    damageScenarios: [damage],
    threatScenarios: [threat],
  });
  const item = makeItem({ name: "Central Gateway", assets: [asset] });

  const project = makeProject({
    items: [item],
    architecture: {
      elements: [
        { id: "el_1", name: "Telematics Processor", kind: "process", description: "Runs the V2X stack", boundaries: [] },
        { id: "el_2", name: "Backend Fleet Server", kind: "externalInteractor", description: "", boundaries: [] },
      ],
      flows: [
        {
          id: "flw_1", name: "OTA Update Channel", sourceId: "el_2", targetId: "el_1",
          protocol: "HTTPS", crossesBoundary: true, authenticated: true, description: "",
        },
      ],
    },
    functionalSafety: {
      standardVersion: "2018",
      status: "draft",
      revision: 1,
      hazardousEvents: [
        {
          id: "haz_1", itemId: item.id, title: "Loss of braking torque request",
          malfunctioningBehavior: "", operationalSituation: "", hazard: "", harm: "", affectedPersons: "",
          linkedDamageScenarioIds: [],
          classification: {
            severity: 2, exposure: 2, controllability: 2,
            severityRationale: "", exposureRationale: "", controllabilityRationale: "",
            calculatedAsil: "B", source: "engineer", decision: { status: "pending" },
          },
          createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
    },
    assurance: {
      goals: [newGoal({ id: "goal_1", statement: "Reject unsigned firmware images", threatScenarioIds: [threat.id] })],
      claims: [newClaim({ id: "claim_1", statement: "Pen test found no signature bypass", goalId: "goal_1", rationale: "See report R-114." })],
    },
  });

  return project;
}

describe("searchProject", () => {
  it("reaches every one of the eleven record kinds spec §4.3 requires", () => {
    // Matching only `results.length > 0` here would pass even if ten of
    // eleven kinds were silently missing from the traversal — asserting the
    // *set* of kinds present is what actually pins all eleven.
    const kinds = new Set(searchProject(fullProject(), "").map((hit) => hit.kind));
    expect(kinds).toEqual(new Set(ALL_KINDS));
  });

  it.each(ALL_KINDS)("kind %s is reachable by a query that targets only it", (kind) => {
    const queryByKind: Record<SearchKind, string> = {
      item: "Central Gateway",
      asset: "Gateway ECU Firmware",
      damage: "Unauthorized ECU reflash",
      threat: "Spoofed UDS diagnostic session",
      attackPath: "Rogue diagnostic session hijack",
      mitigation: "Mutual TLS on the diagnostic channel",
      element: "Telematics Processor",
      flow: "OTA Update Channel",
      hazardousEvent: "Loss of braking torque request",
      goal: "Reject unsigned firmware images",
      claim: "Pen test found no signature bypass",
    };
    const hits = searchProject(fullProject(), queryByKind[kind]);
    expect(hits.some((hit) => hit.kind === kind)).toBe(true);
  });

  it("returns [] for a query that matches nothing", () => {
    expect(searchProject(fullProject(), "zzzznonexistentquery")).toEqual([]);
  });

  it("carries the view each hit's record actually lives in", () => {
    const byKind = new Map(searchProject(fullProject(), "").map((hit) => [hit.kind, hit] as const));
    expect(byKind.get("item")?.view).toBe("tara");
    expect(byKind.get("asset")?.view).toBe("tara");
    expect(byKind.get("damage")?.view).toBe("tara");
    expect(byKind.get("threat")?.view).toBe("tara");
    expect(byKind.get("attackPath")?.view).toBe("tara");
    expect(byKind.get("mitigation")?.view).toBe("tara");
    expect(byKind.get("element")?.view).toBe("architecture");
    expect(byKind.get("flow")?.view).toBe("architecture");
    expect(byKind.get("hazardousEvent")?.view).toBe("safety");
    expect(byKind.get("goal")?.view).toBe("assurance");
    expect(byKind.get("claim")?.view).toBe("assurance");
  });

  it("does not throw on a project with no assurance case, and surfaces no goal/claim hits", () => {
    const fixture = loadPrePhase3Fixture();
    expect(fixture.assurance).toBeUndefined();
    let hits: SearchHit[] = [];
    expect(() => { hits = searchProject(fixture, ""); }).not.toThrow();
    expect(hits.some((hit) => hit.kind === "goal" || hit.kind === "claim")).toBe(false);
    // The fixture is non-trivial elsewhere — proves the empty assurance case
    // isn't hiding a traversal that silently short-circuited on every kind.
    expect(hits.some((hit) => hit.kind === "item")).toBe(true);
    expect(hits.some((hit) => hit.kind === "hazardousEvent")).toBe(true);
  });

  it("an empty query returns every hit unranked, in fuzzyRank's documented order", () => {
    // fuzzyRank("") returns every item unchanged and in order (fuzzy.ts) — asserted
    // here against collectSearchHits' own output directly, not just a length check,
    // so a version of searchProject that quietly re-sorted or dropped hits on an
    // empty query would fail this rather than passing by coincidence.
    const project = fullProject();
    expect(searchProject(project, "")).toEqual(collectSearchHits(project));
  });

  it("ranks a hit whose label matches best above one that only fuzzy-matches loosely", () => {
    const hits = searchProject(fullProject(), "spoofed uds");
    expect(hits[0]?.label).toBe("Spoofed UDS diagnostic session");
  });

  it("does not match a query found only in a hit's context, not its label", () => {
    // "Central Gateway" is the *item* name and appears in several hits' context
    // (breadcrumbs) but not in, e.g., the asset's own label — matching against
    // context too would surface it there; this pins that only `label` is searched.
    const hits = searchProject(fullProject(), "central gateway");
    expect(hits.map((hit) => hit.kind)).toEqual(["item"]);
  });

  it("builds a breadcrumb context through the item/asset/threat ancestry for an attack path", () => {
    const hit = searchProject(fullProject(), "Rogue diagnostic session hijack")[0];
    expect(hit?.context).toBe("Central Gateway › Gateway ECU Firmware › Spoofed UDS diagnostic session");
  });
});

// GlobalSearch.tsx's own pure helpers + a render-to-static-markup pass over
// the component -- same split commands.test.ts uses for CommandPalette
// (both live in one test file alongside the registry/traversal they
// render, rather than a separate *.test.tsx for the component): the
// describe block above pins searchProject/collectSearchHits, the traversal
// spec §4.3 cares about; this one pins the panel's query -> visible-groups
// pipeline and keyboard-navigation arithmetic, the part that can't be
// exercised through search.ts alone. JSX needs a .tsx file (this file is
// pinned to .test.ts, matching commands.test.ts), so the element is built
// by hand with createElement -- identical output, renderToStaticMarkup
// can't tell the difference.
describe("GlobalSearch", () => {
  function makeHit(over: Partial<SearchHit>): SearchHit {
    return { kind: "item", id: "x", label: "X", context: "", view: "tara", ...over };
  }

  function renderSearch(project: Project): string {
    return renderToStaticMarkup(createElement(GlobalSearch, { project, onSelect: () => {}, onClose: () => {} }));
  }

  it("renders the input as a combobox wired to the listbox, and one option per hit", () => {
    const project = makeProject({
      items: [makeItem({ name: "Telematics Control Unit", assets: [makeAsset({ name: "V2X Module" })] })],
    });
    const markup = renderSearch(project);
    expect(markup).toContain('role="combobox"');
    expect(markup).toContain('role="listbox"');
    expect(markup).toContain('role="option"');
    expect(markup).toContain("Telematics Control Unit");
    expect(markup).toContain("V2X Module");
  });

  it("groups options under their kind's label", () => {
    const project = makeProject({
      items: [makeItem({ name: "Telematics Control Unit", assets: [makeAsset({ name: "V2X Module" })] })],
    });
    const markup = renderSearch(project);
    expect(markup).toContain("Items");
    expect(markup).toContain("Assets");
  });

  it("renders an empty-results message when there is nothing to show", () => {
    const empty = makeProject({ items: [] });
    const markup = renderSearch(empty);
    expect(markup).toContain("No matching results");
  });

  it("points aria-activedescendant at the first result's id, which is a real option element in the markup", () => {
    const project = makeProject({ items: [makeItem({ name: "Only Item", assets: [] })] });
    const markup = renderSearch(project);
    const match = markup.match(/aria-activedescendant="([^"]+)"/);
    expect(match).not.toBeNull();
    const activeId = match![1];
    expect(activeId).toContain("item");
    expect(markup).toContain(`id="${activeId}"`);
  });

  describe("rankedGroups", () => {
    // The regression this guards against, same shape as CommandPalette.tsx's
    // rankedGroups test: a version that dropped the searchProject/fuzzyRank
    // call and returned every hit unranked/unfiltered would still make both
    // group labels appear as static text -- so this asserts the OTHER
    // kind's hit is genuinely absent, not just that this kind's label
    // string is present.
    it("drops a kind whose hits don't match the query entirely, not just fails to add the other one", () => {
      const project = makeProject({
        items: [makeItem({
          name: "Central Gateway",
          assets: [makeAsset({ name: "Firmware Asset", threatScenarios: [makeThreat({ title: "Spoofed CAN frame" })] })],
        })],
      });
      const groups = rankedGroups("central gateway", project);
      expect(groups.map((g) => g.kind)).toEqual(["item"]);
      expect(groups.some((g) => g.kind === "threat")).toBe(false);
    });

    it("reproduces collectSearchHits' own traversal order for an empty query, per fuzzyRank's documented empty-query behaviour", () => {
      const project = makeProject({
        items: [makeItem({
          name: "Central Gateway",
          assets: [makeAsset({ name: "Firmware Asset", threatScenarios: [makeThreat({ title: "Spoofed CAN frame" })] })],
        })],
      });
      const groups = rankedGroups("", project);
      expect(groups.map((g) => g.kind)).toEqual(["item", "asset", "threat"]);
    });
  });

  describe("nextActiveId", () => {
    it("steps forward and backward through hits in order", () => {
      const a = makeHit({ id: "a" });
      const b = makeHit({ id: "b" });
      const c = makeHit({ id: "c" });
      const nav = [a, b, c];
      expect(nextActiveId(nav, optionId(a), 1)).toBe(optionId(b));
      expect(nextActiveId(nav, optionId(b), 1)).toBe(optionId(c));
      expect(nextActiveId(nav, optionId(c), -1)).toBe(optionId(b));
    });

    // Pins the `+ navigable.length` wrap term directly -- see
    // CommandPalette.tsx's `nextActiveId` test of the same name for the
    // mutation this guards (dropping the term passes the suite unless
    // wraparound at either end is actually exercised).
    it("wraps from the last hit to the first going forward, and from the first to the last going backward", () => {
      const a = makeHit({ id: "a" });
      const b = makeHit({ id: "b" });
      const c = makeHit({ id: "c" });
      const nav = [a, b, c];
      expect(nextActiveId(nav, optionId(c), 1)).toBe(optionId(a));
      expect(nextActiveId(nav, optionId(a), -1)).toBe(optionId(c));
    });

    it("returns null when there is nothing to move to", () => {
      expect(nextActiveId([], null, 1)).toBeNull();
      expect(nextActiveId([], "global-search-option-item-a", -1)).toBeNull();
    });
  });

  describe("activeHit", () => {
    it("finds the hit whose option id matches activeId", () => {
      const a = makeHit({ id: "a" });
      const b = makeHit({ id: "b" });
      expect(activeHit([a, b], optionId(b))).toBe(b);
    });

    it("returns undefined when activeId is null or matches nothing", () => {
      const a = makeHit({ id: "a" });
      expect(activeHit([a], null)).toBeUndefined();
      expect(activeHit([a], "global-search-option-item-does-not-exist")).toBeUndefined();
    });
  });

  describe("optionId", () => {
    // Pins the kind-namespacing directly: a mitigation's id is derived from
    // its parent threat's id (see search.ts), so two hits of different
    // kinds sharing the same underlying id must still get distinct option
    // ids, or aria-activedescendant could point at either one.
    it("namespaces by kind, so two different-kind hits sharing an id don't collide", () => {
      const asMitigation = makeHit({ kind: "mitigation", id: "thr_1::mitigation-0" });
      const asThreat = makeHit({ kind: "threat", id: "thr_1::mitigation-0" });
      expect(optionId(asMitigation)).not.toBe(optionId(asThreat));
    });
  });
});
