// Risk attribution for the canvas overlays. Worth testing carefully: getting
// this subtly wrong paints the wrong box red on a diagram an engineer is using
// to decide what to fix, and no screenshot would reveal it.
import { describe, expect, it } from "vitest";
import {
  buildThreatIndex,
  coverageGaps,
  DEFAULT_LENS,
  factsFor,
  flowCoverageGaps,
  overlaySummary,
  riskBand,
  type OverlayLens,
} from "./canvas-overlays";
import { attackPathRisk } from "./engine";
import { FEAS, IMPACT, LENIENT_RISK_MODEL, makeAsset, makeAttackPath, makeDamage, makeItem, makeProject, makeThreat, STRICT_RISK_MODEL } from "./__fixtures__/project";
import type { Architecture, ArchElement, StrideCat, ThreatScenario } from "./types";

const METHOD = "average" as const;

function sourced(over: Partial<ThreatScenario>, elementIds: string[], flowId?: string): ThreatScenario {
  return makeThreat({
    stride: "spoofing",
    architectureSource: {
      generatedThreatId: "g1", ruleId: "r1", rulePackId: "p1", rulePackVersion: "1.0.0",
      flowId, elementIds,
    },
    ...over,
  });
}

/** A threat whose risk lands high: max feasibility against a severe damage. */
function highRisk(elementIds: string[], flowId?: string, over: Partial<ThreatScenario> = {}) {
  return sourced({
    attackPaths: [makeAttackPath({ feasibility: FEAS(5), damageScenarioId: "d1" })],
    ...over,
  }, elementIds, flowId);
}

/** A threat whose risk lands at the bottom of the ramp. */
function lowRisk(elementIds: string[], flowId?: string, over: Partial<ThreatScenario> = {}) {
  return sourced({
    attackPaths: [makeAttackPath({ feasibility: FEAS(1), damageScenarioId: "d0" })],
    ...over,
  }, elementIds, flowId);
}

function projectWith(threats: ThreatScenario[]) {
  return makeProject({
    items: [makeItem({
      assets: [makeAsset({
        damageScenarios: [
          makeDamage({ id: "d1", impact: IMPACT(3) }),
          makeDamage({ id: "d0", impact: IMPACT(0) }),
        ],
        threatScenarios: threats,
      })],
    })],
  });
}

describe("buildThreatIndex", () => {
  it("attributes a threat to every element it names and to its flow", () => {
    const index = buildThreatIndex(projectWith([highRisk(["e1", "e2"], "f1")]), METHOD);
    expect(index.elements.get("e1")?.threatCount).toBe(1);
    expect(index.elements.get("e2")?.threatCount).toBe(1);
    expect(index.flows.get("f1")?.threatCount).toBe(1);
  });

  // A hand-written threat has no diagram object; inferring one from the asset
  // would paint risk onto a box nobody linked it to.
  it("ignores threats with no architecture source", () => {
    const index = buildThreatIndex(projectWith([makeThreat({ title: "hand written" })]), METHOD);
    expect(index.total).toBe(0);
    expect(index.elements.size).toBe(0);
  });

  // Worst-wins, pinned by comparing the three populations rather than by
  // hardcoding where the fixture happens to land on the ramp -- a test that
  // asserts "critical" breaks when the risk matrix is retuned, for a reason
  // that has nothing to do with attribution.
  it("keeps the worst risk when several threats land on one element", () => {
    const onlyLow = buildThreatIndex(projectWith([lowRisk(["e1"])]), METHOD).elements.get("e1")!;
    const onlyHigh = buildThreatIndex(projectWith([highRisk(["e1"])]), METHOD).elements.get("e1")!;
    const both = buildThreatIndex(projectWith([lowRisk(["e1"]), highRisk(["e1"])]), METHOD).elements.get("e1")!;

    expect(onlyHigh.maxRisk!).toBeGreaterThan(onlyLow.maxRisk!);
    expect(both.threatCount).toBe(2);
    expect(both.maxRisk).toBe(onlyHigh.maxRisk);
    expect(riskBand(both)).toBe(riskBand(onlyHigh));
  });

  it("counts only open threats as unmitigated", () => {
    const index = buildThreatIndex(projectWith([
      highRisk(["e1"], undefined, { status: "mitigated" }),
      highRisk(["e1"], undefined, { status: "needsInvestigation" }),
      highRisk(["e1"], undefined, { status: "notApplicable" }),
    ]), METHOD);
    const facts = index.elements.get("e1")!;
    expect(facts.threatCount).toBe(3);
    expect(facts.unmitigated).toBe(1);
  });

  it("collects the distinct STRIDE categories on an object", () => {
    const index = buildThreatIndex(projectWith([
      highRisk(["e1"], undefined, { stride: "spoofing" }),
      highRisk(["e1"], undefined, { stride: "tampering" }),
      highRisk(["e1"], undefined, { stride: "spoofing" }),
    ]), METHOD);
    expect(index.elements.get("e1")!.strides.sort()).toEqual(["spoofing", "tampering"]);
  });

  it("reports totals across the whole project", () => {
    const index = buildThreatIndex(projectWith([highRisk(["e1"]), lowRisk(["e2"])]), METHOD);
    expect(index.total).toBe(2);
    expect(index.matched).toBe(2);
  });
});

describe("lenses", () => {
  const project = projectWith([
    highRisk(["e1"], undefined, { stride: "spoofing", status: "needsInvestigation" }),
    lowRisk(["e2"], undefined, { stride: "tampering", status: "mitigated" }),
  ]);

  it("filters by STRIDE category", () => {
    const lens: OverlayLens = { ...DEFAULT_LENS, stride: "tampering" as StrideCat };
    const index = buildThreatIndex(project, METHOD, lens);
    expect(index.matched).toBe(1);
    expect(index.elements.has("e1")).toBe(false);
    expect(index.elements.has("e2")).toBe(true);
  });

  it("keeps only unacceptable risk under the unacceptable focus", () => {
    const index = buildThreatIndex(project, METHOD, { ...DEFAULT_LENS, focus: "unacceptable" });
    expect(index.elements.has("e1")).toBe(true);
    expect(index.elements.has("e2")).toBe(false);
  });

  it("uses the project's risk model, not the default, for the unacceptable focus", () => {
    // AF 1 (FEAS(1)), impact 5 (IMPACT(4)) -> risk 2 (acceptable) by default, risk 5 under STRICT_RISK_MODEL.
    const marginal = makeProject({
      items: [makeItem({
        assets: [makeAsset({
          damageScenarios: [makeDamage({ id: "d4", impact: IMPACT(4) })],
          threatScenarios: [sourced({ attackPaths: [makeAttackPath({ feasibility: FEAS(1), damageScenarioId: "d4" })] }, ["e1"])],
        })],
      })],
    });
    const lens: OverlayLens = { ...DEFAULT_LENS, focus: "unacceptable" };
    expect(buildThreatIndex(marginal, METHOD, lens).elements.has("e1")).toBe(false);
    expect(buildThreatIndex({ ...marginal, riskModel: STRICT_RISK_MODEL }, METHOD, lens).elements.has("e1")).toBe(true);
  });

  // Pins `isRiskAcceptable(risk, model)` at this module's own call site
  // (canvas-overlays.ts): dropping the `model` argument there would silently keep judging
  // against the default's threshold of 2, and the straddling case above only ever raises the
  // threshold (STRICT_RISK_MODEL lowers it to 1) -- this one lowers the population instead,
  // the direction a dropped argument would get backwards.
  it("excludes a lenient project's own acceptable risk 4 from the unacceptable focus, includes it by default", () => {
    // AF 4 (FEAS(4)), impact 5 (IMPACT(4)) -> risk 4 under the default matrix, above the
    // default's acceptableMax of 2 but exactly LENIENT_RISK_MODEL's acceptableMax of 4.
    const marginal = makeProject({
      items: [makeItem({
        assets: [makeAsset({
          damageScenarios: [makeDamage({ id: "d4", impact: IMPACT(4) })],
          threatScenarios: [sourced({ attackPaths: [makeAttackPath({ feasibility: FEAS(4), damageScenarioId: "d4" })] }, ["e1"])],
        })],
      })],
    });
    const asset = marginal.items[0].assets[0];
    const path = asset.threatScenarios[0].attackPaths[0];
    expect(attackPathRisk(asset, path, METHOD)).toBe(4);
    const lens: OverlayLens = { ...DEFAULT_LENS, focus: "unacceptable" };
    expect(buildThreatIndex(marginal, METHOD, lens).elements.has("e1")).toBe(true);
    expect(buildThreatIndex({ ...marginal, riskModel: LENIENT_RISK_MODEL }, METHOD, lens).elements.has("e1")).toBe(false);
  });

  it("keeps only open threats under the unmitigated focus", () => {
    const index = buildThreatIndex(project, METHOD, { ...DEFAULT_LENS, focus: "unmitigated" });
    expect(index.elements.has("e1")).toBe(true);
    expect(index.elements.has("e2")).toBe(false);
  });

  // `total` must stay the full population so the legend can say "3 of 12"
  // rather than "3 of 3", which would make every lens look complete.
  it("counts the whole population in total, not just matches", () => {
    const index = buildThreatIndex(project, METHOD, { ...DEFAULT_LENS, focus: "unacceptable" });
    expect(index.total).toBe(2);
    expect(index.matched).toBe(1);
  });
});

describe("riskBand", () => {
  // "analysed, came out negligible" and "never analysed" are opposite facts.
  // One colour for both would hide the gap a TARA review exists to find.
  it("separates unassessed from a genuine 'none'", () => {
    expect(riskBand({ threatCount: 0, maxRisk: null, unmitigated: 0, strides: [] })).toBe("unassessed");
    expect(riskBand({ threatCount: 1, maxRisk: 1, unmitigated: 0, strides: [] })).toBe("none");
  });

  it("maps the ramp", () => {
    expect(riskBand({ threatCount: 1, maxRisk: 3, unmitigated: 0, strides: [] })).toBe("medium");
    expect(riskBand({ threatCount: 1, maxRisk: 5, unmitigated: 0, strides: [] })).toBe("critical");
  });
});

describe("factsFor", () => {
  it("returns empty facts for an unknown object, and for no index at all", () => {
    expect(factsFor(null, "element", "nope").threatCount).toBe(0);
    const index = buildThreatIndex(projectWith([highRisk(["e1"])]), METHOD);
    expect(factsFor(index, "element", "other").maxRisk).toBeNull();
    expect(factsFor(index, "flow", "e1").threatCount).toBe(0);
  });
});

describe("coverageGaps", () => {
  const element = (id: string, kind: ArchElement["kind"] = "process"): ArchElement =>
    ({ id, name: id, kind, description: "", boundaries: [] });

  it("lists elements with no threat attributed", () => {
    const architecture: Architecture = { elements: [element("e1"), element("e2")], flows: [] };
    const index = buildThreatIndex(projectWith([highRisk(["e1"])]), METHOD);
    expect([...coverageGaps(architecture, index)]).toEqual(["e2"]);
  });

  // Boundaries are containers; the rule pack writes threats about the flows
  // crossing them, so listing them would be permanent noise.
  it("does not count trust boundaries as gaps", () => {
    const architecture: Architecture = { elements: [element("z1", "trustBoundary")], flows: [] };
    expect(coverageGaps(architecture, buildThreatIndex(projectWith([]), METHOD)).size).toBe(0);
  });

  it("treats every element as a gap when nothing has been analysed", () => {
    const architecture: Architecture = { elements: [element("e1"), element("e2")], flows: [] };
    expect(coverageGaps(architecture, null).size).toBe(2);
  });
});

describe("flowCoverageGaps", () => {
  const element = (id: string): ArchElement =>
    ({ id, name: id, kind: "process", description: "", boundaries: [] });
  const flow = (id: string): Architecture["flows"][number] => ({
    id, name: id, sourceId: "e1", targetId: "e2", protocol: "CAN",
    authenticated: false, crossesBoundary: false, description: "",
  });

  // A flow no threat names is unanalysed; painting it "covered" would claim
  // the opposite of what the threat index says.
  it("lists flows with no threat attributed", () => {
    const architecture: Architecture = { elements: [element("e1"), element("e2")], flows: [flow("f1"), flow("f2")] };
    const index = buildThreatIndex(projectWith([highRisk(["e1", "e2"], "f1")]), METHOD);
    expect([...flowCoverageGaps(architecture, index)]).toEqual(["f2"]);
  });

  it("treats every flow as a gap when nothing has been analysed", () => {
    const architecture: Architecture = { elements: [element("e1"), element("e2")], flows: [flow("f1")] };
    expect(flowCoverageGaps(architecture, null).size).toBe(1);
  });
});

describe("overlaySummary", () => {
  const index = buildThreatIndex(projectWith([highRisk(["e1"]), lowRisk(["e2"])]), METHOD);

  it("says nothing when the overlay is off", () => {
    expect(overlaySummary("none", index, 0)).toBe("");
  });

  it("reports matches against the full population when a lens is narrowing", () => {
    const narrowed = buildThreatIndex(projectWith([highRisk(["e1"]), lowRisk(["e2"])]), METHOD, { ...DEFAULT_LENS, focus: "unacceptable" });
    expect(overlaySummary("risk", narrowed, 0)).toContain("of 2");
  });

  it("points at Analyze when nothing has been generated yet", () => {
    expect(overlaySummary("risk", buildThreatIndex(projectWith([]), METHOD), 0)).toContain("Analyze");
  });

  it("reports coverage gaps, and their absence", () => {
    expect(overlaySummary("coverage", index, 3)).toContain("3 elements");
    expect(overlaySummary("coverage", index, 0)).toContain("Every element");
  });
});
