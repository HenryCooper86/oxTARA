import { describe, expect, it } from "vitest";
import {
  AUTOMOTIVE_RULE_PACK, elementKindFor, flowSecurityCoverage,
  generateThreatsFromArchitecture, protocolClasses, validateArchitecture,
} from "./dfd";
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

describe("AUTOMOTIVE_RULE_PACK", () => {
  it("declares an id and a version", () => {
    expect(AUTOMOTIVE_RULE_PACK.manifest.id).toBeTruthy();
    expect(AUTOMOTIVE_RULE_PACK.manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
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
