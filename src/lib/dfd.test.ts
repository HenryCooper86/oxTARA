import { describe, expect, it } from "vitest";
import {
  AUTOMOTIVE_RULE_PACK, elementKindFor, flowSecurityCoverage, GENERATED_FEASIBILITY,
  generateThreatsFromArchitecture, protocolClasses, validateArchitecture,
} from "./dfd";
import { attackFeasibility } from "./engine";
import { evidenceFingerprint } from "./evidence";
import type { TmtPriority } from "./dfd";
import type { Architecture } from "./types";

/** Cloud -> TCU over mTLS, crossing the vehicle perimeter. */
function crossBoundaryArchitecture(): Architecture {
  return {
    elements: [
      { id: "el_cloud", name: "Connected services cloud", kind: "externalInteractor", description: "", boundaries: [] },
      { id: "el_tcu", name: "Telematics control unit", kind: "process", description: "", boundaries: ["Vehicle perimeter"] },
    ],
    flows: [
      {
        id: "fl_1", name: "Remote commands", sourceId: "el_cloud", targetId: "el_tcu",
        protocol: "mTLS / HTTPS", crossesBoundary: true, authenticated: false, description: "",
      },
    ],
  };
}

describe("generateThreatsFromArchitecture", () => {
  it("returns nothing for an empty architecture", () => {
    expect(generateThreatsFromArchitecture({ elements: [], flows: [] })).toEqual([]);
  });

  it("generates findings for a cross-boundary unauthenticated flow, at least one tied to the flow itself", () => {
    const threats = generateThreatsFromArchitecture(crossBoundaryArchitecture());
    // The unmodified fixture (unauthenticated flow crossing a boundary, from an
    // externalInteractor to a process) matches every one of the 6 flow-scoped
    // rules in the pack, and no element-scoped rule (neither element is a
    // dataStore). Pin the exact count so a fixture regression that silently
    // stops producing flow findings fails loudly here, rather than letting the
    // "out of scope" / "missing element" tests below pass vacuously.
    expect(threats).toHaveLength(6);
    expect(threats.some((threat) => threat.interaction.flowId === "fl_1")).toBe(true);
  });

  it("is deterministic — identical input yields identical output and order", () => {
    const architecture = crossBoundaryArchitecture();
    expect(generateThreatsFromArchitecture(architecture)).toEqual(generateThreatsFromArchitecture(architecture));
  });

  it("stamps the rule pack id and version on every finding", () => {
    for (const threat of generateThreatsFromArchitecture(crossBoundaryArchitecture())) {
      expect(threat.rulePackId).toBe(AUTOMOTIVE_RULE_PACK.manifest.id);
      expect(threat.rulePackVersion).toBe(AUTOMOTIVE_RULE_PACK.manifest.version);
      expect(threat.ruleId).toBeTruthy();
    }
  });

  it("gives every finding a unique id", () => {
    const ids = generateThreatsFromArchitecture(crossBoundaryArchitecture()).map((threat) => threat.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("links every finding to a real interaction", () => {
    const architecture = crossBoundaryArchitecture();
    const elementIds = new Set(architecture.elements.map((element) => element.id));
    for (const threat of generateThreatsFromArchitecture(architecture)) {
      expect(elementIds.has(threat.interaction.sourceId)).toBe(true);
      if (threat.interaction.targetId) expect(elementIds.has(threat.interaction.targetId)).toBe(true);
    }
  });

  it("skips flows whose source is out of scope", () => {
    const architecture = crossBoundaryArchitecture();
    architecture.elements[0].security = { outOfScope: true };
    const flowFindings = generateThreatsFromArchitecture(architecture).filter((threat) => threat.interaction.flowId);
    expect(flowFindings).toEqual([]);
  });

  it("skips flows whose target is out of scope", () => {
    const architecture = crossBoundaryArchitecture();
    architecture.elements[1].security = { outOfScope: true };
    const flowFindings = generateThreatsFromArchitecture(architecture).filter((threat) => threat.interaction.flowId);
    expect(flowFindings).toEqual([]);
  });

  it("ignores a flow referencing an element that does not exist", () => {
    const architecture = crossBoundaryArchitecture();
    architecture.flows[0].targetId = "el_missing";
    const flowFindings = generateThreatsFromArchitecture(architecture).filter((threat) => threat.interaction.flowId);
    expect(flowFindings).toEqual([]);
  });

  it("gives every finding a feasibility rating in range", () => {
    for (const threat of generateThreatsFromArchitecture(crossBoundaryArchitecture())) {
      for (const value of Object.values(threat.feasibility)) {
        expect(value).toBeGreaterThanOrEqual(1);
        expect(value).toBeLessThanOrEqual(5);
      }
    }
  });
});

describe("GENERATED_FEASIBILITY", () => {
  // A literal duplicate, in the same style as engine.test.ts's RISK_MATRIX/ASIL_TABLE tests and
  // treatment.test.ts's CAL table. Do not "fix" this by importing GENERATED_FEASIBILITY and
  // comparing it to itself -- the duplicate is the whole point: it forces a deliberate edit here
  // before a change to the generated ratings can pass.
  const EXPECTED: Record<string, number> = {
    critical: 5,
    high: 4,
    medium: 3,
    low: 2,
    informational: 1,
  };

  const PRIORITIES: TmtPriority[] = ["critical", "high", "medium", "low", "informational"];

  it.each(PRIORITIES)("maps %s to its expected feasibility value", (priority) => {
    expect(GENERATED_FEASIBILITY[priority]).toBe(EXPECTED[priority]);
  });

  it("covers every priority and adds none", () => {
    expect(Object.keys(GENERATED_FEASIBILITY).sort()).toEqual(
      ["critical", "high", "informational", "low", "medium"],
    );
  });

  // The bug this file exists to prevent: the table used to run the other way, so a critical
  // rule produced a LOWER feasibility -- and therefore a lower risk -- than an informational
  // one. Assert the direction explicitly rather than trusting the per-cell values above.
  it("rates a critical rule as more feasible than an informational one", () => {
    expect(GENERATED_FEASIBILITY.critical).toBeGreaterThan(GENERATED_FEASIBILITY.informational);
  });

  it("is strictly decreasing from critical down to informational", () => {
    const values = PRIORITIES.map((priority) => GENERATED_FEASIBILITY[priority]);
    for (let index = 1; index < values.length; index++) {
      expect(values[index]).toBeLessThan(values[index - 1]);
    }
  });
});

describe("generated feasibility survives the aggregation method", () => {
  // attackFeasibility aggregates by `max` or `average` depending on a Settings toggle. The old
  // table was not monotonic under `max` -- critical, high, low and informational all collapsed
  // to 4 while medium yielded 3, so an informational threat outranked a medium one. Uniform
  // metrics make both methods agree, which is what keeps the generated rating meaningful.
  const PRIORITIES: TmtPriority[] = ["critical", "high", "medium", "low", "informational"];

  it.each(PRIORITIES)("gives %s the same value under max and average", (priority) => {
    const threats = generateThreatsFromArchitecture(crossBoundaryArchitecture())
      .filter((threat) => threat.priority === priority);
    for (const threat of threats) {
      expect(attackFeasibility(threat.feasibility, "max"))
        .toBe(attackFeasibility(threat.feasibility, "average"));
      expect(attackFeasibility(threat.feasibility, "max")).toBe(GENERATED_FEASIBILITY[priority]);
    }
  });

  it("orders generated threats by priority under both methods", () => {
    const threats = generateThreatsFromArchitecture(crossBoundaryArchitecture());
    expect(threats.length).toBeGreaterThan(0);
    for (const method of ["max", "average"] as const) {
      for (const threat of threats) {
        expect(attackFeasibility(threat.feasibility, method))
          .toBe(GENERATED_FEASIBILITY[threat.priority]);
      }
    }
  });
});

describe("AUTOMOTIVE_RULE_PACK", () => {
  it("declares an id and a version", () => {
    expect(AUTOMOTIVE_RULE_PACK.manifest.id).toBeTruthy();
    expect(AUTOMOTIVE_RULE_PACK.manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  // The version is stamped onto every generated threat, persisted with the imported threat and
  // rendered as "Deterministic provenance". A shape check alone cannot catch the failure that
  // matters -- changing what a rule produces WITHOUT moving the version, which lets two projects
  // both stamped the same version hold contradictory ratings for the same rule on the same flow.
  //
  // So pin the version as a literal and pin a fingerprint of everything that decides what a
  // finding says: the rules and the feasibility table they draw from. Change either and this
  // test goes red until the version is bumped and both literals are updated in the same commit.
  // Bumping the version alone will not make it pass -- the fingerprint has to be re-pinned too,
  // which is the point at which someone has to look at what actually changed.
  it("pins the version to the behaviour of the rules it stamps", () => {
    expect(AUTOMOTIVE_RULE_PACK.manifest.version).toBe("1.1.0");
    expect(evidenceFingerprint({
      rules: AUTOMOTIVE_RULE_PACK.rules,
      feasibility: GENERATED_FEASIBILITY,
    })).toBe("fp1-f814231793769c14");
  });

  it("gives every rule a unique id", () => {
    const ids = AUTOMOTIVE_RULE_PACK.rules.map((rule) => rule.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("protocolClasses", () => {
  it("classifies a vehicle bus protocol", () => {
    expect(protocolClasses("CAN FD")).toContain("vehicleBus");
  });

  it("classifies an internet protocol", () => {
    expect(protocolClasses("HTTPS")).toContain("internet");
  });

  it("falls back to generic for an unknown protocol", () => {
    expect(protocolClasses("zzz-unknown-protocol")).toEqual(["generic"]);
  });

  it("is case-insensitive", () => {
    expect(protocolClasses("can fd")).toEqual(protocolClasses("CAN FD"));
  });
});

describe("elementKindFor", () => {
  it("returns a valid element kind for any name", () => {
    for (const name of ["Central gateway", "Telematics control unit", "zzz-unknown"]) {
      expect(["process", "dataStore", "externalInteractor", "trustBoundary"]).toContain(elementKindFor(name));
    }
  });

  it("defaults an unrecognized name to process", () => {
    expect(elementKindFor("zzz-unknown")).toBe("process");
  });
});

describe("flowSecurityCoverage", () => {
  it("reports zero of the 7 controls for a flow with no security profile", () => {
    const coverage = flowSecurityCoverage(crossBoundaryArchitecture().flows[0]);
    expect(coverage.protected).toBe(0);
    expect(coverage.total).toBe(7);
    expect(coverage.missing).toHaveLength(7);
  });

  it("counts each enabled control and drops it from missing", () => {
    const flow = { ...crossBoundaryArchitecture().flows[0], security: { sourceAuthenticated: true } };
    const coverage = flowSecurityCoverage(flow);
    expect(coverage.protected).toBe(1);
    expect(coverage.missing).toHaveLength(coverage.total - 1);
  });
});

describe("validateArchitecture", () => {
  it("returns no errors for a well-formed architecture", () => {
    const messages = validateArchitecture(crossBoundaryArchitecture());
    expect(messages.filter((message) => message.severity === "error")).toEqual([]);
  });

  it("gives every message an id, a severity and a title", () => {
    for (const message of validateArchitecture({ elements: [], flows: [] })) {
      expect(message.id).toBeTruthy();
      expect(["error", "warning", "info"]).toContain(message.severity);
      expect(message.title).toBeTruthy();
    }
  });
});
