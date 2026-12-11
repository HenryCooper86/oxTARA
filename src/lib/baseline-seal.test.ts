import { describe, expect, it } from "vitest";
import { newProject } from "./engine";
import { addGovernanceMember, assertGovernanceTransition, ensureProjectGovernance, selectGovernanceActor, verifyGovernanceHistory, verifyProjectBaseline } from "./governance";
import { baselineSealAccess, defaultBaselineName, sealBaselineFromChanges } from "./baseline-seal";

const T0 = "2026-08-25T10:00:00.000Z";
const T1 = "2026-08-25T11:00:00.000Z";

describe("seal a baseline from the Changes tab", () => {
  it("creates the genesis, the local owner and the baseline when no roster exists", () => {
    // Opened projects already carry the genesis-only ledger; the helper must keep it as the prefix.
    const project = ensureProjectGovernance(newProject({ id: "project-1" }), T0, "a0");
    expect(baselineSealAccess(project)).toEqual({ kind: "needsOwner" });
    const sealed = sealBaselineFromChanges(project, { name: "Baseline 1", ownerName: " Ava " }, T0);
    const governance = sealed.governance!;
    expect(governance.members).toMatchObject([{ name: "Ava", role: "owner" }]);
    expect(governance.baselines).toHaveLength(1);
    expect(governance.baselines[0]).toMatchObject({ name: "Baseline 1", createdBy: governance.members[0].id });
    expect(verifyProjectBaseline(governance.baselines[0])).toBe(true);
    expect(verifyGovernanceHistory(governance)).toEqual({ valid: true });
    expect(governance.auditLog.map((entry) => entry.action)).toEqual(["governance.initialized", "member.added", "baseline.created"]);
    expect(() => assertGovernanceTransition(project, sealed)).not.toThrow();
  });

  it("requires an owner name when the roster is empty", () => {
    expect(() => sealBaselineFromChanges(newProject({ id: "p" }), { name: "B", ownerName: "  " }, T0)).toThrow(/name is required/i);
  });

  it("seals with the active member when a roster exists and does not add another owner", () => {
    let project = ensureProjectGovernance(newProject({ id: "p" }), T0, "a0");
    project = addGovernanceMember(project, { name: "Ava", role: "owner" }, undefined, T0, "owner", "a1");
    expect(baselineSealAccess(project)).toEqual({ kind: "ready" });
    const sealed = sealBaselineFromChanges(project, { name: "Baseline 1", ownerName: "Ignored" }, T1);
    expect(sealed.governance!.members).toHaveLength(1);
    expect(sealed.governance!.baselines[0].createdBy).toBe("owner");
  });

  it("refuses with a reason when the active role cannot seal", () => {
    let project = ensureProjectGovernance(newProject({ id: "p" }), T0, "a0");
    project = addGovernanceMember(project, { name: "Ava", role: "owner" }, undefined, T0, "owner", "a1");
    project = addGovernanceMember(project, { name: "Rae", role: "reviewer" }, "owner", T0, "rev", "a2");
    project = selectGovernanceActor(project, "rev");
    const access = baselineSealAccess(project);
    expect(access.kind).toBe("denied");
    expect(access.kind === "denied" && access.reason).toContain("Rae");
    expect(() => sealBaselineFromChanges(project, { name: "B" }, T1)).toThrow(/not permitted/i);
  });

  it("names baselines by count and date", () => {
    expect(defaultBaselineName(2, new Date(2026, 7, 25))).toMatch(/^Baseline 3 · .*2026/);
  });
});
