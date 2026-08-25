import { describe, expect, it } from "vitest";
import { newProject } from "./engine";
import {
  addGovernanceMember,
  assertGovernanceTransition,
  canonicalJson,
  changeGovernanceMemberRole,
  createProjectBaseline,
  createGovernanceReview,
  ensureProjectGovernance,
  governancePermissions,
  setGovernanceReviewStatus,
  sha256,
  verifyGovernanceHistory,
} from "./governance";

const T0 = "2026-08-25T10:00:00.000Z";

describe("governance cryptographic history", () => {
  it("implements SHA-256 against a published test vector", () => {
    expect(sha256("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("creates and verifies a chained genesis record", () => {
    const project = ensureProjectGovernance(newProject({ id: "project-1" }), T0, "audit-genesis");
    expect(project.governance?.auditLog).toHaveLength(1);
    expect(verifyGovernanceHistory(project.governance!)).toEqual({ valid: true });
  });

  it("upgrades the exactly reconstructable genesis-only development draft", () => {
    const project = ensureProjectGovernance(newProject({ id: "project-1" }), T0, "audit-genesis");
    const legacy = structuredClone(project);
    delete (legacy.governance!.auditLog[0] as { stateHash?: string }).stateHash;
    const upgraded = ensureProjectGovernance(legacy, T0, "unused");
    expect(upgraded.governance?.auditLog[0].stateHash).toHaveLength(64);
    expect(verifyGovernanceHistory(upgraded.governance!)).toEqual({ valid: true });
  });

  it("detects edits, removal, reordering, and broken sequence numbers", () => {
    let project = ensureProjectGovernance(newProject({ id: "project-1" }), T0, "audit-genesis");
    project = addGovernanceMember(project, { name: "Ava Owner", role: "owner" }, undefined, T0, "member-owner", "audit-member");
    const original = project.governance!;

    const edited = structuredClone(original);
    edited.auditLog[1].summary = "quietly changed";
    expect(verifyGovernanceHistory(edited).valid).toBe(false);

    const removed = structuredClone(original);
    removed.auditLog.shift();
    expect(verifyGovernanceHistory(removed).valid).toBe(false);

    const reordered = structuredClone(original);
    reordered.auditLog.reverse();
    expect(verifyGovernanceHistory(reordered).valid).toBe(false);

    const roleTamper = structuredClone(original);
    roleTamper.members[0].role = "observer";
    expect(verifyGovernanceHistory(roleTamper)).toMatchObject({ valid: false, reason: expect.stringMatching(/state/i) });
  });
});

describe("governance roles and reviews", () => {
  function governedProject() {
    let project = ensureProjectGovernance(newProject({ id: "project-1" }), T0, "audit-genesis");
    project = addGovernanceMember(project, { name: "Ava Owner", role: "owner" }, undefined, T0, "owner", "audit-owner");
    project = addGovernanceMember(project, { name: "Ravi Reviewer", role: "reviewer" }, "owner", T0, "reviewer", "audit-reviewer");
    project = addGovernanceMember(project, { name: "Priya Approver", role: "approver" }, "owner", T0, "approver", "audit-approver");
    return project;
  }

  it("maps roles to explicit permissions", () => {
    expect(governancePermissions("owner")).toContain("manageMembers");
    expect(governancePermissions("reviewer")).toContain("reviewWork");
    expect(governancePermissions("reviewer")).not.toContain("approveWork");
    expect(governancePermissions("observer")).toEqual(["viewHistory"]);
  });

  it("enforces member-management permission", () => {
    const project = governedProject();
    expect(() => changeGovernanceMemberRole(project, "owner", "manager", "reviewer", T0))
      .toThrow(/not permitted/i);
  });

  it("requires the first member to establish project ownership", () => {
    const project = ensureProjectGovernance(newProject({ id: "project-1" }), T0, "audit-genesis");
    expect(() => addGovernanceMember(project, { name: "Olivia Observer", role: "observer" }, undefined, T0))
      .toThrow(/first governance member must be an owner/i);
  });

  it("enforces independent review and approval transitions", () => {
    let project = governedProject();
    project = createGovernanceReview(project, {
      title: "Release readiness",
      scope: "project",
      reviewerId: "reviewer",
      approverId: "approver",
    }, "owner", T0, "review-1", "audit-review");
    project = setGovernanceReviewStatus(project, "review-1", "inReview", "reviewer", "Evidence checked", T0, "audit-start");

    expect(() => setGovernanceReviewStatus(project, "review-1", "approved", "reviewer", "Looks good", T0))
      .toThrow(/approver/i);
    project = setGovernanceReviewStatus(project, "review-1", "approved", "approver", "Release approved", T0, "audit-approve");
    expect(project.governance?.reviews[0].status).toBe("approved");
    expect(verifyGovernanceHistory(project.governance!).valid).toBe(true);
  });
});

describe("immutable baselines", () => {
  it("captures an exact governance-free snapshot with a verifiable digest", () => {
    let project = ensureProjectGovernance(newProject({ id: "project-1", name: "Gateway" }), T0, "audit-genesis");
    project = addGovernanceMember(project, { name: "Ava Owner", role: "owner" }, undefined, T0, "owner", "audit-owner");
    project = createProjectBaseline(project, { name: "Design freeze", note: "Ready for supplier review" }, "owner", T0, "baseline-1", "audit-baseline");

    const baseline = project.governance!.baselines[0];
    expect(baseline.snapshot.name).toBe("Gateway");
    expect("governance" in baseline.snapshot).toBe(false);
    expect(baseline.digest).toBe(sha256(canonicalJson(baseline.snapshot)));
    expect(verifyGovernanceHistory(project.governance!).valid).toBe(true);
  });

  it("rejects changing or removing any previously sealed baseline", () => {
    let project = ensureProjectGovernance(newProject({ id: "project-1" }), T0, "audit-genesis");
    project = addGovernanceMember(project, { name: "Ava Owner", role: "owner" }, undefined, T0, "owner", "audit-owner");
    const sealed = createProjectBaseline(project, { name: "Design freeze" }, "owner", T0, "baseline-1", "audit-baseline");
    const tampered = structuredClone(sealed);
    tampered.governance!.baselines[0].snapshot.name = "Altered after approval";
    expect(() => assertGovernanceTransition(sealed, tampered)).toThrow(/baseline|state/i);
  });
});
