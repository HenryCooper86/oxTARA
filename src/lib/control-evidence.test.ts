import { describe, expect, it } from "vitest";
import { controlEvidenceAdvisories, controlEvidenceSummary, evidenceForControl, evidenceLabel, reportEvidenceLabel, evidenceTone } from "./control-evidence";
import { makeControl, makeProject, sealTestEvidence } from "./__fixtures__/project";
import type { Project, TestEvidenceRecord } from "./types";
import { reportReadiness } from "./reporting";
import { buildProjectReview } from "./project-review";

function evidence(over: Partial<TestEvidenceRecord> & Pick<TestEvidenceRecord, "id" | "executedAt">): TestEvidenceRecord {
  return sealTestEvidence({
    title: `Evidence ${over.id}`, type: "integration", outcome: "passed", recordedAt: over.executedAt, recordedBy: "owner",
    componentIds: [], vulnerabilityIds: [], threatIds: [], controlIds: ["c1"], recordDigest: "digest", ...over,
  });
}

function projectWith(records: TestEvidenceRecord[], controls = [makeControl({ id: "c1", title: "Signed firmware", status: "implemented" })]): Project {
  const project = makeProject({ controls });
  project.continuousAssurance = { ...(project.continuousAssurance ?? ({} as never)), testEvidence: records } as Project["continuousAssurance"];
  return project;
}

describe("evidenceForControl", () => {
  it("orders execution instants across timezone offsets rather than timestamp text", () => {
    const project = projectWith([
      evidence({ id: "older-pass", executedAt: "2026-10-13T10:00:00+08:00" }),
      evidence({ id: "newer-fail", executedAt: "2026-10-13T03:00:00Z", outcome: "failed" }),
    ]);
    expect(evidenceForControl(project, "c1").map((record) => record.id)).toEqual(["newer-fail", "older-pass"]);
    expect(controlEvidenceAdvisories(project)).toMatchObject([{ controlId: "c1", kind: "failing" }]);
  });

  it("uses recorded time when differently formatted execution timestamps name the same instant", () => {
    const project = projectWith([
      evidence({ id: "first", executedAt: "2026-10-13T10:00:00+08:00", recordedAt: "2026-10-13T11:00:00+08:00" }),
      evidence({ id: "second", executedAt: "2026-10-13T02:00:00.000Z", recordedAt: "2026-10-13T04:00:00Z", outcome: "failed" }),
    ]);
    expect(evidenceForControl(project, "c1").map((record) => record.id)).toEqual(["second", "first"]);
  });

  it("returns the control's records newest executedAt first, then newest recordedAt", () => {
    const project = projectWith([
      evidence({ id: "e1", executedAt: "2026-09-01T00:00:00.000Z" }),
      evidence({ id: "e2", executedAt: "2026-09-03T00:00:00.000Z", recordedAt: "2026-09-03T01:00:00.000Z" }),
      evidence({ id: "e3", executedAt: "2026-09-03T00:00:00.000Z", recordedAt: "2026-09-03T02:00:00.000Z" }),
      evidence({ id: "e0", executedAt: "2026-08-01T00:00:00.000Z", recordedAt: "2026-09-30T00:00:00.000Z" }),
      evidence({ id: "other", executedAt: "2026-09-09T00:00:00.000Z", controlIds: ["c2"] }),
      evidence({ id: "legacy", executedAt: "2026-09-09T00:00:00.000Z", controlIds: undefined }),
    ]);
    // e0's recordedAt is the latest of all, but its executedAt is the earliest — it must
    // still sort last, proving the order is by executedAt first, not by recordedAt alone.
    expect(evidenceForControl(project, "c1").map((r) => r.id)).toEqual(["e3", "e2", "e1", "e0"]);
    expect(evidenceForControl(project, "c9")).toEqual([]);
  });

  it("still counts a record naming a control merged away into the survivor", () => {
    const survivor = makeControl({ id: "c1", title: "Signed firmware", status: "implemented", mergedIds: ["c0"] });
    const project = projectWith([evidence({ id: "e1", executedAt: "2026-09-01T00:00:00.000Z", controlIds: ["c0"], outcome: "passed" })], [survivor]);
    expect(evidenceForControl(project, "c1").map((r) => r.id)).toEqual(["e1"]);
    const summary = controlEvidenceSummary(project, "c1");
    expect(summary).toMatchObject({ count: 1, passed: 1 });
    expect(evidenceLabel(summary)).toBe("1 · Passed");
    expect(controlEvidenceAdvisories(project)).toEqual([]);
  });

  it("matches on the plain id when the project carries no registry entry for it", () => {
    const project: Project = { ...makeProject({ controls: undefined }), continuousAssurance: { testEvidence: [evidence({ id: "e1", executedAt: "2026-09-01T00:00:00.000Z" })] } as never };
    expect(evidenceForControl(project, "c1").map((r) => r.id)).toEqual(["e1"]);
  });
});

describe("controlEvidenceSummary and evidenceLabel", () => {
  it("surfaces changed evidence instead of presenting it as a passing result", () => {
    const record = evidence({ id: "tampered", executedAt: "2026-10-13T03:00:00Z", outcome: "failed" });
    record.outcome = "passed";
    const project = projectWith([record]);
    const summary = controlEvidenceSummary(project, "c1");
    expect(summary.passed).toBe(0);
    expect(reportEvidenceLabel(summary)).toBe("1 · Evidence needs review");
    expect(evidenceLabel(summary)).toMatch(/needs review/i);
    expect(controlEvidenceAdvisories(project)).toMatchObject([{ controlId: "c1", kind: "invalid" }]);
    expect(reportReadiness(project, "max").checks.find((check) => check.id === "control-evidence")).toMatchObject({ state: "blocking" });
    expect(buildProjectReview(project, "max").findings.find((finding) => finding.kind === "controlEvidence")?.detail).toMatch(/integrity|timestamp/i);
  });

  it("surfaces an unparseable execution time even if another passing record exists", () => {
    const project = projectWith([
      evidence({ id: "pass", executedAt: "2026-10-13T03:00:00Z" }),
      evidence({ id: "unknown", executedAt: "invalid-time", outcome: "failed" }),
    ]);
    expect(evidenceLabel(controlEvidenceSummary(project, "c1"))).toMatch(/needs review/i);
  });
  it("counts outcomes and names the latest record", () => {
    const project = projectWith([
      evidence({ id: "e1", executedAt: "2026-09-01T00:00:00.000Z", outcome: "failed" }),
      evidence({ id: "e2", executedAt: "2026-09-02T00:00:00.000Z", outcome: "passed", title: "Pen test" }),
    ]);
    const summary = controlEvidenceSummary(project, "c1");
    expect(summary).toEqual({ count: 2, passed: 1, failed: 1, latest: { id: "e2", title: "Pen test", outcome: "passed", executedAt: "2026-09-02T00:00:00.000Z" } });
    expect(evidenceLabel(summary)).toBe("2 · Passed");
    expect(evidenceLabel(controlEvidenceSummary(project, "none"))).toBe("—");
    expect(evidenceLabel({ count: 1, passed: 0, failed: 0, latest: { id: "x", title: "x", outcome: "blocked", executedAt: "2026-09-02T00:00:00.000Z" } })).toBe("1 · Blocked");
  });
  it("maps outcomes to tones", () => {
    expect(evidenceTone("passed")).toBe("success");
    expect(evidenceTone("failed")).toBe("danger");
    expect(evidenceTone("blocked")).toBe("warn");
    expect(evidenceTone("notRun")).toBe("default");
  });
});

describe("controlEvidenceAdvisories", () => {
  it.each(["blocked", "notRun"] as const)("keeps a control unresolved after a newer %s result", (outcome) => {
    const project = projectWith([
      evidence({ id: "passed", executedAt: "2026-09-01T00:00:00Z" }),
      evidence({ id: "latest", executedAt: "2026-09-02T00:00:00Z", outcome }),
    ]);
    expect(controlEvidenceAdvisories(project)).toMatchObject([{ controlId: "c1", kind: "unverified" }]);
  });
  it("flags implemented or verified controls without passing evidence, and controls whose latest evidence failed", () => {
    const controls = [
      makeControl({ id: "c1", title: "No evidence yet", status: "implemented" }),
      makeControl({ id: "c2", title: "Verified with a pass", status: "verified" }),
      makeControl({ id: "c3", title: "Latest failed", status: "planned" }),
      makeControl({ id: "c4", title: "Proposed, nothing", status: "proposed" }),
      makeControl({ id: "c5", title: "Passed then failed", status: "implemented" }),
      makeControl({ id: "c6", title: "Implemented, only a fail", status: "implemented" }),
    ];
    const project = projectWith([
      evidence({ id: "e2", executedAt: "2026-09-02T00:00:00.000Z", controlIds: ["c2"] }),
      evidence({ id: "e3", executedAt: "2026-09-02T00:00:00.000Z", controlIds: ["c3"], outcome: "failed" }),
      evidence({ id: "e5a", executedAt: "2026-09-01T00:00:00.000Z", controlIds: ["c5"], outcome: "passed" }),
      evidence({ id: "e5b", executedAt: "2026-09-02T00:00:00.000Z", controlIds: ["c5"], outcome: "failed" }),
      evidence({ id: "e6", executedAt: "2026-09-02T00:00:00.000Z", controlIds: ["c6"], outcome: "failed" }),
    ], controls);
    // c6 is both "implemented with no passing record" and "latest record failed" — both
    // advisory conditions are true at once, and only the branch order decides which one
    // wins. It must be reported once, as failing.
    expect(controlEvidenceAdvisories(project).map((a) => [a.controlId, a.kind])).toEqual([["c1", "unverified"], ["c3", "failing"], ["c5", "failing"], ["c6", "failing"]]);
    expect(controlEvidenceAdvisories(project)[0]).toMatchObject({ title: "No evidence yet", ref: undefined });
  });
});
