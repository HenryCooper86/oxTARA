import { describe, expect, it } from "vitest";
import { newProject } from "./engine";
import {
  addBomComponent,
  updateBomComponent,
  addVulnerability,
  assertContinuousAssuranceTransition,
  continuousAssuranceSummary,
  createChangeImpactAssessment,
  ensureProjectContinuousAssurance,
  latestVexStatement,
  recordTestEvidence,
  recordVexStatement,
  setChangeImpactStatus,
  verifyContinuousAssuranceHistory,
  verifyTestEvidence,
} from "./continuous-assurance";
import {
  GovernanceAuthorizationError,
  addGovernanceMember,
  canonicalJson,
  createProjectBaseline,
  ensureProjectGovernance,
  sha256,
} from "./governance";
import { makeControl, makeProject } from "./__fixtures__/project";
import type { Project, TestEvidenceRecord } from "./types";

const T0 = "2026-08-25T10:00:00.000Z";
const T1 = "2026-08-25T10:01:00.000Z";
const T2 = "2026-08-25T10:02:00.000Z";
const T3 = "2026-08-25T10:03:00.000Z";

function governedProject(): Project {
  let project = ensureProjectGovernance(newProject({ id: "project-1", name: "Gateway" }), T0, "gaudit-genesis");
  project = addGovernanceMember(project, { name: "Ava Owner", role: "owner" }, undefined, T0, "owner", "gaudit-owner");
  project = addGovernanceMember(project, { name: "Priya Approver", role: "approver" }, "owner", T0, "approver", "gaudit-approver");
  project = addGovernanceMember(project, { name: "Olivia Observer", role: "observer" }, "owner", T0, "observer", "gaudit-observer");
  return ensureProjectContinuousAssurance(project, T0, "caudit-genesis");
}

function governedWithControl(): Project {
  let project = ensureProjectGovernance(
    makeProject({ id: "project-1", name: "Gateway", controls: [makeControl({ id: "ctl-1", title: "Signed firmware" })] }),
    T0,
    "gaudit-genesis",
  );
  project = addGovernanceMember(project, { name: "Ava Owner", role: "owner" }, undefined, T0, "owner", "gaudit-owner");
  project = addGovernanceMember(project, { name: "Priya Approver", role: "approver" }, "owner", T0, "approver", "gaudit-approver");
  project = addGovernanceMember(project, { name: "Olivia Observer", role: "observer" }, "owner", T0, "observer", "gaudit-observer");
  return ensureProjectContinuousAssurance(project, T0, "caudit-genesis");
}

/**
 * `assuranceStateHash`'s exact field list, replicated here (it is not exported) so a test can
 * reseal an audit entry's `stateHash` after hand-editing the state it was sealed over, the same
 * way `continuous-assurance.ts` computes it internally.
 */
function assuranceStateHashOf(state: NonNullable<Project["continuousAssurance"]>): string {
  return sha256(canonicalJson({
    schemaVersion: state.schemaVersion,
    components: state.components,
    vulnerabilities: state.vulnerabilities,
    vexStatements: state.vexStatements,
    testEvidence: state.testEvidence,
    changeImpacts: state.changeImpacts,
    knowledgeRevisions: state.knowledgeRevisions,
    knowledgeApplications: state.knowledgeApplications,
    importRecords: state.importRecords,
    monitors: state.monitors,
    monitorRuns: state.monitorRuns,
    monitorFindings: state.monitorFindings,
    integrations: state.integrations,
    integrationSyncs: state.integrationSyncs,
  }));
}

function withComponent(project = governedProject()): Project {
  return addBomComponent(project, {
    name: "OpenSSL",
    version: "3.2.1",
    type: "library",
    bomRef: "pkg:openssl",
    purl: "pkg:generic/openssl@3.2.1",
    licenses: ["Apache-2.0"],
  }, "owner", T1, "component-openssl", "caudit-component");
}

function withVulnerability(project = withComponent()): Project {
  return addVulnerability(project, {
    cveId: "cve-2026-12345",
    summary: "Example memory-safety defect",
    severity: "high",
    cvssScore: 8.1,
    componentIds: ["component-openssl"],
    source: "Supplier advisory",
  }, "owner", T2, "vulnerability-cve", "caudit-vulnerability");
}

describe("continuous-assurance integrity", () => {
  it("initializes old projects with a state-bound genesis entry", () => {
    const project = ensureProjectContinuousAssurance(newProject({ id: "project-1" }), T0, "caudit-genesis");
    expect(project.continuousAssurance?.auditLog).toHaveLength(1);
    expect(verifyContinuousAssuranceHistory(project.continuousAssurance!)).toEqual({ valid: true });
  });

  it("detects audit, state, VEX, and test-evidence tampering", () => {
    let project = withVulnerability();
    project = recordVexStatement(project, {
      vulnerabilityId: "vulnerability-cve",
      componentId: "component-openssl",
      status: "affected",
      impactStatement: "Reachable through the TLS parsing path",
      actionStatement: "Upgrade to 3.2.2",
    }, "owner", T3, "vex-1", "caudit-vex");
    project = recordTestEvidence(project, {
      title: "TLS regression suite",
      type: "integration",
      outcome: "passed",
      executedAt: T3,
      componentIds: ["component-openssl"],
      vulnerabilityIds: ["vulnerability-cve"],
      artifactHash: "sha256:artifact",
    }, "owner", T3, "evidence-1", "caudit-evidence");
    expect(verifyContinuousAssuranceHistory(project.continuousAssurance!).valid).toBe(true);
    expect(verifyTestEvidence(project.continuousAssurance!.testEvidence[0])).toBe(true);

    const auditTamper = structuredClone(project.continuousAssurance!);
    auditTamper.auditLog[1].summary = "Altered";
    expect(verifyContinuousAssuranceHistory(auditTamper).valid).toBe(false);

    const vexTamper = structuredClone(project.continuousAssurance!);
    vexTamper.vexStatements[0].status = "fixed";
    expect(verifyContinuousAssuranceHistory(vexTamper)).toMatchObject({ valid: false, reason: expect.stringMatching(/records|state/i) });

    const evidenceTamper = structuredClone(project.continuousAssurance!);
    evidenceTamper.testEvidence[0].outcome = "failed";
    expect(verifyTestEvidence(evidenceTamper.testEvidence[0])).toBe(false);
    expect(verifyContinuousAssuranceHistory(evidenceTamper).valid).toBe(false);
  });

  it("rejects protected-record rewrites even when presented as a transition", () => {
    let project = withVulnerability();
    project = recordVexStatement(project, {
      vulnerabilityId: "vulnerability-cve",
      componentId: "component-openssl",
      status: "fixed",
      impactStatement: "Patched build verified",
    }, "owner", T3, "vex-1", "caudit-vex");
    const tampered = structuredClone(project);
    tampered.continuousAssurance!.vexStatements[0].impactStatement = "Rewritten after the fact";
    expect(() => assertContinuousAssuranceTransition(project, tampered)).toThrow(/history|VEX|records/i);
  });
});

describe("BOM, CVE, and VEX lifecycle", () => {
  it("records normalized component and CVE identity with current VEX status", () => {
    let project = withVulnerability();
    expect(project.continuousAssurance?.components[0]).toMatchObject({
      bomRef: "pkg:openssl",
      version: "3.2.1",
      purl: "pkg:generic/openssl@3.2.1",
    });
    expect(project.continuousAssurance?.vulnerabilities[0].cveId).toBe("CVE-2026-12345");

    project = recordVexStatement(project, {
      vulnerabilityId: "vulnerability-cve",
      componentId: "component-openssl",
      status: "underInvestigation",
      impactStatement: "Reachability analysis is in progress",
      actionStatement: "Complete call-graph review",
    }, "owner", T3, "vex-investigate", "caudit-vex-investigate");
    expect(latestVexStatement(project.continuousAssurance!, "vulnerability-cve", "component-openssl")?.status)
      .toBe("underInvestigation");
    expect(continuousAssuranceSummary(project.continuousAssurance!).openVulnerabilities).toBe(1);
  });

  it("requires a justification for not-affected and an action while affected", () => {
    const project = withVulnerability();
    expect(() => recordVexStatement(project, {
      vulnerabilityId: "vulnerability-cve",
      componentId: "component-openssl",
      status: "notAffected",
      impactStatement: "Parser is not shipped",
    }, "owner", T3)).toThrow(/justification/i);
    expect(() => recordVexStatement(project, {
      vulnerabilityId: "vulnerability-cve",
      componentId: "component-openssl",
      status: "affected",
      impactStatement: "Reachable",
    }, "owner", T3)).toThrow(/action/i);
  });

  it("enforces Phase 4 permissions for inventory and vulnerability actions", () => {
    expect(() => addBomComponent(governedProject(), {
      name: "Kernel",
      version: "6.8",
      type: "operatingSystem",
    }, "observer", T1)).toThrow(GovernanceAuthorizationError);
  });
});

describe("test evidence and change impact", () => {
  it("excludes evidence needing review from the displayed pass and fail totals", () => {
    const project = recordTestEvidence(governedWithControl(), {
      title: "Bench check", type: "integration", outcome: "passed", executedAt: T3,
    }, "owner", T3);
    const state = project.continuousAssurance!;
    expect(continuousAssuranceSummary(state)).toMatchObject({ evidence: 1, passingEvidence: 1, failedEvidence: 0 });
    state.testEvidence[0].notes = "Changed after sealing";
    expect(continuousAssuranceSummary(state)).toMatchObject({ evidence: 1, passingEvidence: 0, failedEvidence: 0, invalidEvidence: 1 });
  });
  it.each(["invalid-time", " "])("rejects an invalid evidence execution time: %j", (executedAt) => {
    expect(() => recordTestEvidence(governedWithControl(), {
      title: "Firmware signature check", type: "penetration", outcome: "passed", executedAt,
    }, "owner", T3)).toThrow(/execution time/i);
  });

  it("keeps the tested build with its sealed execution after an inventory edit", () => {
    let project = withComponent(governedWithControl());
    project = recordTestEvidence(project, {
      title: "Bench display run", type: "integration", outcome: "passed", executedAt: T2,
      componentIds: ["component-openssl"], testedBuild: "  P1 bench sample  ", controlIds: ["ctl-1"],
    }, "owner", T2);
    project = updateBomComponent(project, "component-openssl", { version: "R2" }, "owner", T3);
    const record = project.continuousAssurance!.testEvidence[0];
    expect(record.testedBuild).toBe("P1 bench sample");
    expect(verifyContinuousAssuranceHistory(project.continuousAssurance!).valid).toBe(true);
    expect(verifyTestEvidence({ ...record, testedBuild: "R2" })).toBe(false);
  });

  it("seals evidence metadata and includes the assurance chain in project baselines", () => {
    let project = withVulnerability();
    project = recordTestEvidence(project, {
      title: "CVE exploit regression",
      type: "penetration",
      outcome: "passed",
      executedAt: T3,
      componentIds: ["component-openssl"],
      vulnerabilityIds: ["vulnerability-cve"],
      notes: "Exploit no longer reproduces",
    }, "owner", T3, "evidence-1", "caudit-evidence");
    project = createProjectBaseline(project, { name: "Release R5" }, "owner", T3, "baseline-r5", "gaudit-baseline");
    const snapshot = project.governance!.baselines[0].snapshot;
    expect(snapshot.continuousAssurance?.testEvidence[0].id).toBe("evidence-1");
    expect(snapshot.continuousAssurance?.auditLog).toHaveLength(4);
  });

  it("seals the controls a test-evidence record verifies and rejects unknown controls", () => {
    let project = governedWithControl(); // the file's governed helper with controls: [makeControl({ id: "ctl-1" })]
    project = recordTestEvidence(project, {
      title: "Firmware signature check", type: "penetration", outcome: "passed", executedAt: T3, controlIds: [" ctl-1 ", "ctl-1"],
    }, "owner", T3, "evidence-ctl", "caudit-evidence-ctl");
    const testEvidence = project.continuousAssurance!.testEvidence;
    const record = testEvidence[testEvidence.length - 1];
    expect(record.controlIds).toEqual(["ctl-1"]);
    expect(verifyTestEvidence(record)).toBe(true);
    expect(verifyTestEvidence({ ...record, controlIds: [] })).toBe(false);
    expect(() => recordTestEvidence(project, { title: "Bad", type: "unit", outcome: "passed", executedAt: T3, controlIds: ["ctl-x"] }, "owner", T3, "evidence-bad", "caudit-bad"))
      .toThrow("Control ctl-x does not exist in this project.");
  });

  it("keeps verifying a record sealed before controlIds existed", () => {
    const project = recordTestEvidence(governedWithControl(), { title: "Old", type: "unit", outcome: "passed", executedAt: T3 }, "owner", T3, "evidence-old", "caudit-old");
    const { recordDigest: _d, ...unsigned } = project.continuousAssurance!.testEvidence[0];
    delete (unsigned as { controlIds?: string[] }).controlIds;
    const legacy = { ...unsigned, recordDigest: sha256(canonicalJson(unsigned)) } as TestEvidenceRecord;
    expect(legacy.controlIds).toBeUndefined();
    expect(verifyTestEvidence(legacy)).toBe(true);
  });

  it("keeps verifying continuous-assurance history when a genuinely legacy record (no controlIds key) sits behind a newly sealed one", () => {
    // Seal one record the normal way, then reshape it — and the audit entry that sealed it —
    // into what a pre-this-change record looked like: no `controlIds` key at all, with its
    // own digest and the chain's stateHash/hash recomputed over that exact shape. This is the
    // state a real project migrated from an earlier build would carry.
    const sealed = recordTestEvidence(governedWithControl(), { title: "Old", type: "unit", outcome: "passed", executedAt: T3 }, "owner", T3, "evidence-old", "caudit-old");
    const state = sealed.continuousAssurance!;
    const legacyRecord = { ...state.testEvidence[0] } as TestEvidenceRecord & { controlIds?: string[] };
    delete legacyRecord.controlIds;
    const { recordDigest: _oldRecordDigest, ...unsignedRecord } = legacyRecord;
    legacyRecord.recordDigest = sha256(canonicalJson(unsignedRecord));

    const legacyState: NonNullable<Project["continuousAssurance"]> = { ...state, testEvidence: [legacyRecord] };
    const sealingEntry = state.auditLog[state.auditLog.length - 1];
    const { hash: _oldEntryHash, ...unsignedEntry } = sealingEntry;
    const resealedEntry = { ...unsignedEntry, stateHash: assuranceStateHashOf(legacyState) };
    const legacyProject: Project = {
      ...sealed,
      continuousAssurance: {
        ...legacyState,
        auditLog: [...state.auditLog.slice(0, -1), { ...resealedEntry, hash: sha256(canonicalJson(resealedEntry)) }],
      },
    };
    expect(verifyContinuousAssuranceHistory(legacyProject.continuousAssurance!)).toEqual({ valid: true });

    const after = recordTestEvidence(legacyProject, {
      title: "New with a control", type: "integration", outcome: "passed", executedAt: T3, controlIds: ["ctl-1"],
    }, "owner", T3, "evidence-new", "caudit-new");
    expect(after.continuousAssurance!.testEvidence[0].controlIds).toBeUndefined();
    expect(after.continuousAssurance!.testEvidence[1].controlIds).toEqual(["ctl-1"]);
    expect(verifyContinuousAssuranceHistory(after.continuousAssurance!)).toEqual({ valid: true });
  });

  it("requires independent approval before a change can be implemented", () => {
    let project = withVulnerability();
    project = createChangeImpactAssessment(project, {
      title: "Upgrade OpenSSL",
      summary: "Moves the gateway to the patched supplier build",
      impact: "high",
      componentIds: ["component-openssl"],
      vulnerabilityIds: ["vulnerability-cve"],
      requiredActions: ["Run TLS regression suite"],
    }, "owner", T3, "change-1", "caudit-change");
    project = setChangeImpactStatus(project, "change-1", "inReview", "owner", undefined, T3, "caudit-review");
    expect(() => setChangeImpactStatus(project, "change-1", "approved", "owner", "Self approved", T3))
      .toThrow(/independent/i);
    project = setChangeImpactStatus(project, "change-1", "approved", "approver", "Supplier patch and tests accepted", T3, "caudit-approved");
    project = setChangeImpactStatus(project, "change-1", "implemented", "owner", undefined, T3, "caudit-implemented");
    expect(project.continuousAssurance?.changeImpacts[0]).toMatchObject({
      status: "implemented",
      approvedBy: "approver",
      approvalNote: "Supplier patch and tests accepted",
    });
    expect(verifyContinuousAssuranceHistory(project.continuousAssurance!).valid).toBe(true);
  });
});
