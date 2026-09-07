import { describe, expect, it } from "vitest";
import {
  createEvidenceEntityRef, evidenceCounts, evidenceFingerprint,
  evidenceReviewStatus, updateEvidenceDecision,
} from "./evidence";
import { makeAsset, makeControl, makeControlLink, makeItem, makeProject, makeThreat } from "./__fixtures__/project";
import { controlEvidenceEntity } from "./controls";
import type { AiEvidenceRecord, Project } from "./types";

describe("evidenceFingerprint", () => {
  it("is deterministic for the same value", () => {
    expect(evidenceFingerprint({ a: 1, b: "x" })).toBe(evidenceFingerprint({ a: 1, b: "x" }));
  });

  it("ignores key order — the JSON is canonicalized", () => {
    expect(evidenceFingerprint({ a: 1, b: 2 })).toBe(evidenceFingerprint({ b: 2, a: 1 }));
  });

  it("changes when any value changes", () => {
    expect(evidenceFingerprint({ a: 1 })).not.toBe(evidenceFingerprint({ a: 2 }));
  });

  it("distinguishes a number from its string form", () => {
    expect(evidenceFingerprint({ a: 1 })).not.toBe(evidenceFingerprint({ a: "1" }));
  });

  it("carries the fp1 prefix and a fixed-width hex body", () => {
    expect(evidenceFingerprint({})).toMatch(/^fp1-[0-9a-f]{16}$/);
  });
});

/** Builds a project with one accepted evidence record linked to its asset. */
function projectWithAcceptedEvidence(): { project: Project; record: AiEvidenceRecord } {
  const asset = makeAsset({ name: "Telematics control unit" });
  const project = makeProject({ items: [makeItem({ assets: [asset] })] });
  const record: AiEvidenceRecord = {
    id: "evi-test-1",
    createdAt: "2026-01-01T00:00:00.000Z",
    generationKind: "assets",
    actionLabel: "Draft assets",
    source: "built-in",
    provider: {
      providerId: "builtin",
      providerName: "oxTARA built-in intelligence",
      model: "offline",
      protocol: "offline",
      routingMode: "manual",
      attemptedProviders: [],
      fallbackUsed: false,
    },
    context: {
      projectId: project.id,
      summary: "Project-level generation",
      fingerprint: evidenceFingerprint({ kind: "assets" }),
    },
    promptVersion: "tara-structured-v2",
    output: [],
    outputFingerprint: evidenceFingerprint([]),
    assurance: { confidence: "medium", assumptions: [], notChecked: [], evidence: [] },
    durationMs: 10,
    decision: { status: "accepted", decidedAt: "2026-01-01T00:01:00.000Z" },
    linkedEntities: [createEvidenceEntityRef("asset", asset, asset.name, asset.id)],
  };
  project.aiEvidence = [record];
  return { project, record };
}

describe("evidenceReviewStatus", () => {
  it("returns the raw decision status while pending", () => {
    const { project, record } = projectWithAcceptedEvidence();
    record.decision = { status: "pending" };
    expect(evidenceReviewStatus(project, record)).toBe("pending");
  });

  it("returns rejected for a rejected record without checking drift", () => {
    const { project, record } = projectWithAcceptedEvidence();
    record.decision = { status: "rejected" };
    expect(evidenceReviewStatus(project, record)).toBe("rejected");
  });

  it("returns accepted while the linked entity is unchanged", () => {
    const { project, record } = projectWithAcceptedEvidence();
    expect(evidenceReviewStatus(project, record)).toBe("accepted");
  });

  it("detects drift when accepted content is later edited", () => {
    const { project, record } = projectWithAcceptedEvidence();
    project.items[0].assets[0].name = "Renamed after acceptance";
    expect(evidenceReviewStatus(project, record)).toBe("edited");
  });

  it("detects drift when accepted content is later removed", () => {
    const { project, record } = projectWithAcceptedEvidence();
    project.items[0].assets = [];
    expect(evidenceReviewStatus(project, record)).toBe("edited");
  });
});

describe("updateEvidenceDecision", () => {
  it("records the decision status on the matching record", () => {
    const { project, record } = projectWithAcceptedEvidence();
    updateEvidenceDecision(project, record.id, "rejected", [], "Not applicable to this item.");
    expect(project.aiEvidence?.[0].decision.status).toBe("rejected");
    expect(project.aiEvidence?.[0].decision.note).toBe("Not applicable to this item.");
  });

  it("is a no-op for an unknown record id", () => {
    const { project } = projectWithAcceptedEvidence();
    updateEvidenceDecision(project, "evi-does-not-exist", "rejected");
    expect(project.aiEvidence?.[0].decision.status).toBe("accepted");
  });

  it("is a no-op for an undefined record id", () => {
    const { project } = projectWithAcceptedEvidence();
    updateEvidenceDecision(project, undefined, "rejected");
    expect(project.aiEvidence?.[0].decision.status).toBe("accepted");
  });
});

describe("evidenceCounts", () => {
  it("returns all zeroes for a project with no evidence", () => {
    expect(evidenceCounts(makeProject())).toEqual({ pending: 0, accepted: 0, edited: 0, rejected: 0 });
  });

  it("counts an edited record under edited, not accepted", () => {
    const { project } = projectWithAcceptedEvidence();
    project.items[0].assets[0].name = "Renamed after acceptance";
    expect(evidenceCounts(project)).toMatchObject({ accepted: 0, edited: 1 });
  });
});

describe("control evidence links", () => {
  it("stays accepted when only status or owner change, and reports edited when the title changes", () => {
    const control = makeControl({ id: "c1", title: "Secure boot" });
    const threat = makeThreat({ id: "t1", controlLinks: [makeControlLink({ controlId: "c1" })] });
    const project = makeProject({ controls: [control], items: [makeItem({ assets: [makeAsset({ threatScenarios: [threat] })] })] });
    const ref = createEvidenceEntityRef("mitigation", controlEvidenceEntity(control), control.title, control.id, threat.id);
    const record = { ...projectWithAcceptedEvidence().record, linkedEntities: [ref] }; // reuse this file's existing builder
    expect(evidenceReviewStatus(project, record)).toBe("accepted");
    control.status = "implemented"; control.owner = "H.";
    expect(evidenceReviewStatus(project, record)).toBe("accepted");
    control.title = "Secure boot with measured boot";
    expect(evidenceReviewStatus(project, record)).toBe("edited");
  });

  it("keeps resolving legacy refs without an id by title, through the threat's links", () => {
    const control = makeControl({ id: "c1", title: "Secure boot" });
    const threat = makeThreat({ id: "thr-1", controlLinks: [makeControlLink({ controlId: "c1" })] });
    const project = makeProject({ controls: [control], items: [makeItem({ assets: [makeAsset({ threatScenarios: [threat] })] })] });
    const legacy = createEvidenceEntityRef("mitigation", "Secure boot", "Secure boot", undefined, "thr-1");
    const record = { ...projectWithAcceptedEvidence().record, linkedEntities: [legacy] };
    expect(evidenceReviewStatus(project, record)).toBe("accepted");
    threat.controlLinks = [];
    expect(evidenceReviewStatus(project, record)).toBe("edited");
  });
});
