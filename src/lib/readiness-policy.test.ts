import { describe, expect, it } from "vitest";
import {
  DEFAULT_READINESS_POLICY, isDefaultReadinessPolicy, isTreated, readinessPolicyOf, readinessPolicySummary, treatingControls, treatmentPolicyHint,
} from "./readiness-policy";
import { makeControl, makeControlLink, makeProject, makeThreat } from "./__fixtures__/project";
import type { Project, TestEvidenceRecord } from "./types";

function evidence(controlId: string, outcome: TestEvidenceRecord["outcome"], executedAt: string): TestEvidenceRecord {
  return {
    id: `${controlId}-${executedAt}`, title: "Test", type: "integration", outcome, executedAt, recordedAt: executedAt, recordedBy: "owner",
    componentIds: [], vulnerabilityIds: [], threatIds: [], controlIds: [controlId], recordDigest: "digest",
  };
}

function projectWith(records: TestEvidenceRecord[], controls: Project["controls"]): Project {
  const project = makeProject({ controls });
  project.continuousAssurance = { ...(project.continuousAssurance ?? ({} as never)), testEvidence: records } as Project["continuousAssurance"];
  return project;
}

const VERIFIED = { treatment: "verified" as const };

describe("readinessPolicyOf", () => {
  it("returns the frozen default when the field is absent or invalid", () => {
    expect(readinessPolicyOf(makeProject())).toBe(DEFAULT_READINESS_POLICY);
    expect(readinessPolicyOf({ readinessPolicy: { treatment: "strict" as never } })).toBe(DEFAULT_READINESS_POLICY);
    expect(readinessPolicyOf(null)).toBe(DEFAULT_READINESS_POLICY);
    expect(Object.isFrozen(DEFAULT_READINESS_POLICY)).toBe(true);
    expect(isDefaultReadinessPolicy({ treatment: "active" })).toBe(true);
    expect(isDefaultReadinessPolicy(VERIFIED)).toBe(false);
  });
  it("returns the stored policy when valid", () => {
    expect(readinessPolicyOf({ readinessPolicy: VERIFIED })).toEqual(VERIFIED);
  });
});

describe("treatingControls / isTreated", () => {
  const link = (id: string) => makeControlLink({ controlId: id });
  it("under the default policy any non-rejected control treats", () => {
    const project = projectWith([], [makeControl({ id: "p", status: "proposed" }), makeControl({ id: "r", status: "rejected" })]);
    expect(treatingControls(project, makeThreat({ controlLinks: [link("p"), link("r")] })).map((r) => r.control.id)).toEqual(["p"]);
    expect(isTreated(project, makeThreat({ controlLinks: [link("r")] }))).toBe(false);
  });
  it("under the verified policy only a verified control whose latest evidence passed treats", () => {
    const controls = [
      makeControl({ id: "v-pass", status: "verified" }),
      makeControl({ id: "v-fail", status: "verified" }),
      makeControl({ id: "v-blocked", status: "verified" }),
      makeControl({ id: "v-none", status: "verified" }),
      makeControl({ id: "i-pass", status: "implemented" }),
      makeControl({ id: "rej-pass", status: "rejected" }),
    ];
    const project = projectWith([
      evidence("v-pass", "passed", "2026-09-02T00:00:00.000Z"),
      evidence("v-fail", "passed", "2026-09-01T00:00:00.000Z"), evidence("v-fail", "failed", "2026-09-02T00:00:00.000Z"),
      evidence("v-blocked", "blocked", "2026-09-02T00:00:00.000Z"),
      evidence("i-pass", "passed", "2026-09-02T00:00:00.000Z"),
      evidence("rej-pass", "passed", "2026-09-02T00:00:00.000Z"),
    ], controls);
    const all = makeThreat({ controlLinks: controls.map((c) => link(c.id)) });
    expect(treatingControls(project, all, VERIFIED).map((r) => r.control.id)).toEqual(["v-pass"]);
    for (const id of ["v-fail", "v-blocked", "v-none", "i-pass", "rej-pass"]) {
      expect(isTreated(project, makeThreat({ controlLinks: [link(id)] }), VERIFIED)).toBe(false);
    }
    expect(isTreated(project, makeThreat({ controlLinks: [link("i-pass")] }))).toBe(true); // default policy still counts it
  });
});

describe("labels", () => {
  it("summarises and hints per policy", () => {
    expect(readinessPolicySummary(DEFAULT_READINESS_POLICY)).toBe("Any active control");
    expect(readinessPolicySummary(VERIFIED)).toBe("A verified control with passing evidence");
    expect(treatmentPolicyHint(DEFAULT_READINESS_POLICY)).toBe("Add controls for every risk requiring treatment.");
    expect(treatmentPolicyHint(VERIFIED)).toBe("Verify a control with passing evidence for every risk requiring treatment.");
  });
});
