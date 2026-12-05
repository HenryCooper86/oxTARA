// Attack-route derivation. The routes this produces get shown to an engineer
// deciding what to harden, so an overstated route -- one that claims an
// attacker can reach a brake ECU through a link that only reports out of it --
// is worse than no route at all. These tests exist mostly to pin that.
import { describe, expect, it } from "vitest";
import { authoredAttackTrace, effectiveAttackTrace, entryPoints, traceHops, traceSummary, traceToElement } from "./attack-trace";
import type { Architecture, ArchElement, AttackPath, DataFlow, ElementKind } from "./types";

const el = (id: string, kind: ElementKind = "process"): ArchElement =>
  ({ id, name: id.toUpperCase(), kind, description: "", boundaries: [] });

const fl = (id: string, sourceId: string, targetId: string): DataFlow =>
  ({ id, name: id, sourceId, targetId, protocol: "CAN", crossesBoundary: false, authenticated: false, description: "" });

describe("entryPoints", () => {
  it("prefers external interactors", () => {
    const architecture: Architecture = {
      elements: [el("cloud", "externalInteractor"), el("ecu"), el("store", "dataStore")],
      flows: [],
    };
    expect(entryPoints(architecture).map((e) => e.id)).toEqual(["cloud"]);
  });

  // While a model is half-drawn there may be no external interactor yet;
  // something outside the diagram must still be driving an unfed element.
  it("falls back to elements with no inbound flow", () => {
    const architecture: Architecture = {
      elements: [el("a"), el("b"), el("c")],
      flows: [fl("f1", "a", "b"), fl("f2", "b", "c")],
    };
    expect(entryPoints(architecture).map((e) => e.id)).toEqual(["a"]);
  });

  it("never treats a trust boundary as an entry point", () => {
    const architecture: Architecture = { elements: [el("z", "trustBoundary")], flows: [] };
    expect(entryPoints(architecture)).toEqual([]);
  });
});

describe("traceToElement", () => {
  const chain: Architecture = {
    elements: [el("cloud", "externalInteractor"), el("tcu"), el("gw"), el("brake")],
    flows: [fl("f1", "cloud", "tcu"), fl("f2", "tcu", "gw"), fl("f3", "gw", "brake")],
  };

  it("walks the chain from the entry point to the target, in order", () => {
    const trace = traceToElement(chain, "brake");
    expect(trace.steps.map((s) => s.elementId)).toEqual(["cloud", "tcu", "gw", "brake"]);
    expect(trace.entryId).toBe("cloud");
    expect(traceHops(trace)).toBe(3);
  });

  it("records the flow traversed into each step but not into the entry", () => {
    const trace = traceToElement(chain, "brake");
    expect(trace.steps[0].viaFlowId).toBeUndefined();
    expect(trace.steps.slice(1).map((s) => s.viaFlowId)).toEqual(["f1", "f2", "f3"]);
    expect([...trace.flowIds].sort()).toEqual(["f1", "f2", "f3"]);
  });

  // The core correctness property. Treating flows as undirected would
  // manufacture a route backwards up a one-way telemetry feed.
  it("does not travel against the direction of a flow", () => {
    const outbound: Architecture = {
      elements: [el("cloud", "externalInteractor"), el("sensor")],
      // The sensor reports OUT to the cloud; nothing flows in.
      flows: [fl("f1", "sensor", "cloud")],
    };
    const trace = traceToElement(outbound, "sensor");
    expect(trace.steps).toEqual([]);
    expect(trace.reason).toContain("No modelled flow reaches");
  });

  it("takes the shortest route when several exist", () => {
    const architecture: Architecture = {
      elements: [el("cloud", "externalInteractor"), el("a"), el("b"), el("target")],
      flows: [
        fl("long1", "cloud", "a"),
        fl("long2", "a", "b"),
        fl("long3", "b", "target"),
        fl("short", "cloud", "target"),
      ],
    };
    const trace = traceToElement(architecture, "target");
    expect(traceHops(trace)).toBe(1);
    expect(trace.steps.map((s) => s.elementId)).toEqual(["cloud", "target"]);
  });

  it("reports the target itself when it is an entry point", () => {
    const trace = traceToElement(chain, "cloud");
    expect(trace.steps).toEqual([{ elementId: "cloud" }]);
    expect(traceHops(trace)).toBe(0);
    expect(traceSummary(chain, trace)).toContain("itself an entry point");
  });

  // A cycle is ordinary in a vehicle architecture (a gateway talks to an ECU
  // and the ECU answers). The search must terminate.
  it("terminates on a cycle", () => {
    const architecture: Architecture = {
      elements: [el("cloud", "externalInteractor"), el("a"), el("b")],
      flows: [fl("f1", "cloud", "a"), fl("f2", "a", "b"), fl("f3", "b", "a")],
    };
    const trace = traceToElement(architecture, "b");
    expect(trace.steps.map((s) => s.elementId)).toEqual(["cloud", "a", "b"]);
  });

  it("explains an unreachable target instead of returning nothing", () => {
    const architecture: Architecture = {
      elements: [el("cloud", "externalInteractor"), el("island")],
      flows: [],
    };
    const trace = traceToElement(architecture, "island");
    expect(trace.steps).toEqual([]);
    expect(trace.reason).toBeTruthy();
    expect(traceSummary(architecture, trace)).toBe(trace.reason);
  });

  it("explains a diagram with nowhere to start", () => {
    const architecture: Architecture = {
      elements: [el("a"), el("b")],
      flows: [fl("f1", "a", "b"), fl("f2", "b", "a")],
    };
    expect(traceToElement(architecture, "a").reason).toContain("No external interactor");
  });

  it("handles a target that no longer exists", () => {
    expect(traceToElement(chain, "deleted").reason).toContain("no longer on the diagram");
  });

  it("ignores flows whose endpoints are missing, and self-flows", () => {
    const architecture: Architecture = {
      elements: [el("cloud", "externalInteractor"), el("t")],
      flows: [fl("ghost", "cloud", "gone"), fl("self", "t", "t"), fl("real", "cloud", "t")],
    };
    const trace = traceToElement(architecture, "t");
    expect([...trace.flowIds]).toEqual(["real"]);
  });

  it("marks every route as derived, never as authored", () => {
    expect(traceToElement(chain, "brake").derived).toBe(true);
    expect(traceToElement(chain, "deleted").derived).toBe(true);
  });

  it("is deterministic across identical diagrams", () => {
    const a = traceToElement(chain, "brake");
    const b = traceToElement(chain, "brake");
    expect(a.steps).toEqual(b.steps);
  });
});

describe("traceSummary", () => {
  const architecture: Architecture = {
    elements: [el("cloud", "externalInteractor"), el("ecu")],
    flows: [fl("f1", "cloud", "ecu")],
  };

  it("names the entry point and the hop count", () => {
    const summary = traceSummary(architecture, traceToElement(architecture, "ecu"));
    expect(summary).toContain("1 hop");
    expect(summary).toContain("CLOUD");
  });

  it("distinguishes authored multi-step routes (derived: false) from derived graph routes", () => {
    const path: AttackPath = {
      id: "ap1",
      title: "Cloud to ECU chain",
      description: "",
      vector: "remote",
      feasibility: { elapsedTime: 4, specialistExpertise: 3, knowledge: 4, windowOfOpportunity: 5, equipment: 4 },
      steps: [
        { id: "s1", title: "Compromise cloud API", elementId: "cloud", gate: "AND" },
        { id: "s2", title: "Send forged command", elementId: "ecu", flowId: "f1", gate: "AND" },
      ],
    };
    const authored = authoredAttackTrace(architecture, path)!;
    expect(authored.derived).toBe(false);
    expect(authored.steps).toEqual([
      { elementId: "cloud" },
      { elementId: "ecu", viaFlowId: "f1" },
    ]);
    expect(traceSummary(architecture, authored)).toContain("(authored)");
    expect(effectiveAttackTrace(architecture, "ecu", path).derived).toBe(false);
    expect(effectiveAttackTrace(architecture, "ecu", { ...path, steps: [] }).derived).toBe(true);
  });
});
