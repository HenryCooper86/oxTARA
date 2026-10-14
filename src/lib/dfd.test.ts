import { describe, expect, it } from "vitest";
import {
  AUTOMOTIVE_RULE_PACK, ARCH_ELEMENT_SUGGESTIONS, architectureThreatIdentity, elementKindFor, flowSecurityCoverage,
  GENERATED_FEASIBILITY, generatedThreatIdentity, generateThreatsFromArchitecture,
  protocolClasses, validateArchitecture,
} from "./dfd";
import { attackFeasibility, isRiskAcceptable, riskValue, threatRisk } from "./engine";
import { evidenceFingerprint } from "./evidence";
import { IMPACT, makeAsset, makeAttackPath, makeDamage, makeThreat } from "./__fixtures__/project";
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

/**
 * Workshop diagnostic tool -> a safety-critical process, over an unauthenticated flow that
 * crosses the vehicle perimeter.
 *
 * `critical` is only reachable when the TARGET of a flow is safety-critical -- it is what
 * AUTO-S-001, AUTO-T-001 and AUTO-E-001 escalate to. No other fixture in the repo has a
 * safety-critical element, so without this one the highest-consequence priority in the pack is
 * never actually produced by any test and `GENERATED_FEASIBILITY.critical` -- the value that
 * lands on braking, steering and airbag findings -- goes unexercised end to end.
 *
 * `safetyCritical` in dfd.ts reads `element.security.safetyCritical` when it is set and otherwise
 * falls back to a keyword match on the element name. "Vehicle motion controller" deliberately
 * matches none of those keywords, so the explicit flag is the thing under test here; the keyword
 * fallback gets its own test below.
 */
function safetyCriticalArchitecture(): Architecture {
  return {
    elements: [
      { id: "el_tester", name: "Workshop diagnostic tool", kind: "externalInteractor", description: "", boundaries: [] },
      {
        id: "el_motion", name: "Vehicle motion controller", kind: "process", description: "",
        boundaries: ["Vehicle perimeter"], security: { safetyCritical: true },
      },
    ],
    flows: [
      {
        id: "fl_diag", name: "Diagnostic session", sourceId: "el_tester", targetId: "el_motion",
        protocol: "UDS / DoIP", crossesBoundary: true, authenticated: false, description: "",
      },
    ],
  };
}

function priorityHistogram(threats: { priority: TmtPriority }[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const threat of threats) counts[threat.priority] = (counts[threat.priority] ?? 0) + 1;
  return counts;
}

/**
 * The priorities AUTOMOTIVE_RULE_PACK can actually emit. `informational` is absent -- no rule
 * declares it -- and the tests below pin that rather than iterating it vacuously.
 */
const REACHABLE: TmtPriority[] = ["critical", "high", "medium", "low"];

/** Both fixtures together: crossBoundary gives high/medium/low, safetyCritical adds critical. */
const allGenerated = () => [
  ...generateThreatsFromArchitecture(crossBoundaryArchitecture()),
  ...generateThreatsFromArchitecture(safetyCriticalArchitecture()),
];

const declaredPriorities = () =>
  AUTOMOTIVE_RULE_PACK.rules.flatMap((rule) => [rule.priority.default, rule.priority.safetyCritical]);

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

describe("generated threat import identity", () => {
  it("does not change when only the rule-pack version changes", () => {
    const generated = generateThreatsFromArchitecture(crossBoundaryArchitecture())[0];
    const importedIdentity = architectureThreatIdentity({
      generatedThreatId: `1.0.0:${generated.ruleId}:flow:${generated.interaction.flowId}`,
      ruleId: generated.ruleId,
      rulePackId: generated.rulePackId,
      rulePackVersion: "1.0.0",
      flowId: generated.interaction.flowId,
      elementIds: [generated.interaction.sourceId, generated.interaction.targetId!],
    });
    expect(importedIdentity).toBe(generatedThreatIdentity(generated));
    expect(generated.id).not.toBe(`1.0.0:${generated.ruleId}:flow:${generated.interaction.flowId}`);
  });

  it("uses sorted element identity when a finding is not tied to a flow", () => {
    const source = {
      generatedThreatId: "1.0.0:AUTO-I-002:element:el_store",
      ruleId: "AUTO-I-002",
      rulePackId: AUTOMOTIVE_RULE_PACK.manifest.id,
      rulePackVersion: "1.0.0",
      elementIds: ["el_store", "el_store"],
    };
    expect(architectureThreatIdentity(source)).toBe(`${AUTOMOTIVE_RULE_PACK.manifest.id}:AUTO-I-002:element:el_store`);
  });

  it("returns null for malformed provenance with no architecture entity", () => {
    expect(architectureThreatIdentity({
      generatedThreatId: "legacy",
      ruleId: "AUTO-I-002",
      rulePackId: AUTOMOTIVE_RULE_PACK.manifest.id,
      rulePackVersion: "1.0.0",
      elementIds: [],
    })).toBeNull();
  });
});

describe("a safety-critical target escalates findings to critical", () => {
  it("produces the expected priority mix, including critical", () => {
    // Pin the whole histogram, not just "critical is present": if a rule stops escalating, or the
    // fixture stops matching a rule, the count moves and this fails rather than quietly narrowing
    // what the tests below cover. AUTO-S-001, AUTO-T-001 and AUTO-E-001 escalate to critical;
    // AUTO-I-001 and AUTO-D-001 to high; AUTO-R-001 has no safetyCritical override and stays low.
    expect(priorityHistogram(generateThreatsFromArchitecture(safetyCriticalArchitecture())))
      .toEqual({ critical: 3, high: 2, low: 1 });
  });

  it("keys the escalation off the explicit safetyCritical flag", () => {
    const architecture = safetyCriticalArchitecture();
    architecture.elements[1].security = { safetyCritical: false };
    const priorities = new Set(generateThreatsFromArchitecture(architecture).map((threat) => threat.priority));
    expect(priorities.has("critical")).toBe(false);
  });

  it("also treats a safety keyword in the element name as safety-critical", () => {
    const architecture = safetyCriticalArchitecture();
    architecture.elements[1].name = "Brake actuator ECU";
    delete architecture.elements[1].security;
    const priorities = generateThreatsFromArchitecture(architecture).map((threat) => threat.priority);
    expect(priorities).toContain("critical");
  });

  // "braking".includes("brake") is false, so the gerund form used to slip past
  // the keyword list even though PROCESS_WORDS recognised the name.
  it("flags the gerund form of a safety keyword too", () => {
    const architecture = safetyCriticalArchitecture();
    architecture.elements[1].name = "Braking ECU";
    delete architecture.elements[1].security;
    const priorities = generateThreatsFromArchitecture(architecture).map((threat) => threat.priority);
    expect(priorities).toContain("critical");
  });

  it("gives a critical finding the critical feasibility metrics, all five of them", () => {
    // The `for ... if (priority !== "critical") continue` shape is exactly what made the
    // aggregation it.each below pass vacuously: with safetyCritical() forced false the filter is
    // empty, the body never runs, and the case goes green asserting nothing. Guard the count
    // before iterating, the same way every other filtered loop in this file now does.
    const criticals = generateThreatsFromArchitecture(safetyCriticalArchitecture())
      .filter((threat) => threat.priority === "critical");
    expect(criticals.length).toBeGreaterThan(0);
    for (const threat of criticals) {
      expect(threat.feasibility).toEqual({
        elapsedTime: GENERATED_FEASIBILITY.critical,
        specialistExpertise: GENERATED_FEASIBILITY.critical,
        knowledge: GENERATED_FEASIBILITY.critical,
        windowOfOpportunity: GENERATED_FEASIBILITY.critical,
        equipment: GENERATED_FEASIBILITY.critical,
      });
    }
  });

  // The end-to-end check. A critical finding on a safety-critical target has to come out of the
  // risk matrix as an unacceptable risk that demands a treatment decision. Before the feasibility
  // correction it aggregated to AF 1, which puts it in RISK_MATRIX's first row -- risk 2 at
  // impact 5, acceptable, off the treatment table entirely.
  it("carries through to an unacceptable risk against a severe damage scenario", () => {
    const critical = generateThreatsFromArchitecture(safetyCriticalArchitecture())
      .find((threat) => threat.priority === "critical");
    expect(critical).toBeDefined();

    expect(attackFeasibility(critical!.feasibility, "max")).toBe(5);
    expect(attackFeasibility(critical!.feasibility, "average")).toBe(5);

    // What Architecture.tsx's `toThreat` does: the generated feasibility becomes the attack path's.
    const asset = makeAsset({
      damageScenarios: [makeDamage({ impact: IMPACT(4) })], // impactValue 5
      threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: critical!.feasibility })] })],
    });
    const risk = threatRisk(asset, asset.threatScenarios[0], "max");
    expect(risk).toBe(5);
    expect(isRiskAcceptable(risk)).toBe(false);
  });

  it("ranks the critical finding above the low one on the very same flow", () => {
    const threats = generateThreatsFromArchitecture(safetyCriticalArchitecture());
    const riskOf = (priority: TmtPriority) => {
      const threat = threats.find((entry) => entry.priority === priority);
      expect(threat).toBeDefined();
      const asset = makeAsset({
        damageScenarios: [makeDamage({ impact: IMPACT(4) })],
        threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: threat!.feasibility })] })],
      });
      return threatRisk(asset, asset.threatScenarios[0], "max");
    };
    expect(riskOf("critical")).toBe(5);
    expect(riskOf("high")).toBe(4);
    expect(riskOf("low")).toBe(3);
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
  //
  // This loop used to run over all five priorities against a single fixture that produces only
  // three of them. For `critical` and `informational` the filter returned [], the loop body never
  // ran, and the case passed green asserting nothing. Iterate the priorities that are actually
  // reachable, assert the filtered set is non-empty inside every case, and pin reachability
  // separately so a priority that stops being produced fails loudly instead of going quiet.
  it("reaches exactly the priorities the cases below iterate", () => {
    const produced = [...new Set(allGenerated().map((threat) => threat.priority))].sort();
    expect(produced).toEqual([...REACHABLE].sort());
  });

  // `informational` is the one priority no rule in AUTOMOTIVE_RULE_PACK emits, so it cannot be
  // iterated above without going vacuous again. Pin that fact here: if a rule ever starts
  // emitting it, this fails and REACHABLE has to grow to match.
  it("emits no informational finding, because no rule declares that priority", () => {
    expect(declaredPriorities()).not.toContain("informational");
    expect(allGenerated().map((threat) => threat.priority)).not.toContain("informational");
  });

  it.each(REACHABLE)("gives %s the same value under max and average", (priority) => {
    const threats = allGenerated().filter((threat) => threat.priority === priority);
    expect(threats.length).toBeGreaterThan(0);
    for (const threat of threats) {
      expect(attackFeasibility(threat.feasibility, "max"))
        .toBe(attackFeasibility(threat.feasibility, "average"));
      expect(attackFeasibility(threat.feasibility, "max")).toBe(GENERATED_FEASIBILITY[priority]);
    }
  });

  it("orders generated threats by priority under both methods", () => {
    const threats = allGenerated();
    expect(threats.length).toBeGreaterThan(0);
    for (const method of ["max", "average"] as const) {
      for (const threat of threats) {
        expect(attackFeasibility(threat.feasibility, method))
          .toBe(GENERATED_FEASIBILITY[threat.priority]);
      }
    }
  });
});

describe("every emittable priority can still demand a treatment decision", () => {
  // RISK_MATRIX's first row is [1, 1, 1, 2, 2] -- every cell <= 2, so isRiskAcceptable is true at
  // every impact. A priority mapped to feasibility 1 therefore produces a finding that can never
  // require a treatment decision, not even against a damage scenario at impact 5. That is fine
  // for a priority that means "this is a note, not a risk"; it is a silent blind spot for any
  // priority a rule actually emits.
  //
  // The matrix itself is locked by characterization tests and is correct: a genuinely infeasible
  // attack against a severe impact IS a low risk. So the guard belongs here, on the mapping.
  const IMPACTS = [1, 2, 3, 4, 5];
  const alwaysAcceptable = (feasibility: number) =>
    IMPACTS.every((impact) => isRiskAcceptable(riskValue(feasibility, impact)));

  it.each(REACHABLE)("lets a %s finding reach an unacceptable risk at some impact", (priority) => {
    expect(alwaysAcceptable(GENERATED_FEASIBILITY[priority])).toBe(false);
  });

  // `informational` is the one mapping that lands in the all-acceptable row, and the decision was
  // to keep it at 1 rather than bump it to 2 or drop the key:
  //   - Dropping it is not free. TmtPriority includes "informational" and GENERATED_FEASIBILITY is
  //     a Record over it, so removing the key means feasibilityFor returns undefined and writes
  //     NaN into all five metrics -- a worse failure than an over-permissive one.
  //   - Bumping it to 2 collides with `low`. The two priorities would become indistinguishable in
  //     the generated rating, and the "strictly decreasing" invariant above -- a deliberate guard
  //     against the inversion this file exists to catch -- would have to be relaxed to
  //     non-increasing. That is a real property traded away for an unreachable case.
  //   - Keeping 1 is also just correct on its own terms: a priority that means "informational"
  //     SHOULD map to very low feasibility, and very low feasibility SHOULD be acceptable at
  //     every impact. The problem was never the value, it was that nothing said so.
  // So: pin it, and pin that it stays unreachable. If a rule ever declares `informational`, this
  // test and the reachability pin above both fail, and whoever adds that rule has to decide.
  it("keeps informational -- the one all-acceptable mapping -- out of the rule pack", () => {
    expect(alwaysAcceptable(GENERATED_FEASIBILITY.informational)).toBe(true);
    expect(declaredPriorities()).not.toContain("informational");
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

  // The stencil drag path ships a kind with every suggestion; the type-a-name
  // path infers one. Substring word matching used to disagree with the
  // stencil ("Keyless Entry Module" contains "key"), and the wrong kind
  // changes which threat rules fire, so the two paths must agree on every
  // suggestion, not just the ones that once broke.
  it("agrees with the declared kind of every architecture element suggestion", () => {
    for (const suggestion of ARCH_ELEMENT_SUGGESTIONS) {
      expect(elementKindFor(suggestion.name), suggestion.name).toBe(suggestion.kind);
    }
  });

  it("does not let the letters of a short word inside a longer one change the kind", () => {
    expect(elementKindFor("Keyless Entry Module")).toBe("process");
    expect(elementKindFor("OTA / Firmware Update Server")).toBe("externalInteractor");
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
