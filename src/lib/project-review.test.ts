import { describe, expect, it } from "vitest";
import { FEAS, IMPACT, makeAsset, makeAttackPath, makeControl, makeControlLink, makeDamage, makeItem, makeProject, makeThreat } from "./__fixtures__/project";
import { buildProjectReview, deterministicReviewNarrative, REVIEW_KIND_LABELS } from "./project-review";
import { withRecordRefs } from "./record-refs";
import { addGovernanceMember, createProjectBaseline, ensureProjectGovernance } from "./governance";
import type { Project } from "./types";

const T0 = "2026-09-01T08:00:00Z";
const T1 = "2026-09-10T08:00:00Z";

function reviewProject(): Project {
  // One fully assessed, decided, rationale-carrying path (no findings) and one undecided
  // high-risk path without rationale; one bare threat (unassessed).
  const damage = makeDamage({ impact: IMPACT(4), impactRationale: "Safety dominates." });
  const decided = makeAttackPath({ title: "Decided path", feasibility: FEAS(4), damageScenarioId: damage.id, feasibilityRationale: "Tooling exists." });
  decided.treatment = { option: "reduce", rationale: "Isolate the gateway." };
  const open = makeAttackPath({ title: "Undecided path", feasibility: FEAS(4), damageScenarioId: damage.id });
  const threat = makeThreat({ title: "Mixed threat", attackPaths: [decided, open] });
  const asset = makeAsset({ name: "Gateway", damageScenarios: [damage], threatScenarios: [threat, makeThreat({ title: "Bare threat", attackPaths: [] })] });
  return withRecordRefs(makeProject({ items: [makeItem({ name: "Platform", assets: [asset] })] }));
}

describe("buildProjectReview", () => {
  it("collects undecided treatments, unassessed threats and missing rationale — and nothing else", () => {
    const review = buildProjectReview(reviewProject(), "max");
    const kinds = review.findings.map((finding) => finding.kind);
    expect(kinds.filter((kind) => kind === "undecidedTreatment")).toHaveLength(1);
    expect(kinds.filter((kind) => kind === "unassessedThreat")).toHaveLength(1);
    expect(kinds.filter((kind) => kind === "missingRationale")).toHaveLength(1);
    expect(review.findings).toHaveLength(3);
    expect(review.counts).toEqual({ high: 2, medium: 0, low: 1 });
  });

  it("opens the shared damage record once for a missing impact explanation when both paths have feasibility rationale", () => {
    const project = reviewProject();
    const item = project.items[0];
    const asset = item.assets[0];
    const damage = asset.damageScenarios[0];
    damage.impactRationale = " ";
    for (const path of asset.threatScenarios[0].attackPaths) path.feasibilityRationale = "Field notes";
    const gaps = () => buildProjectReview(project, "max").findings.filter((finding) => finding.kind === "missingRationale");
    expect(gaps()).toHaveLength(1);
    expect(gaps()[0].target).toMatchObject({ kind: "damage", itemId: item.id, assetId: asset.id, id: damage.id, ref: "DS-001" });
    damage.impactRationale = "Reviewed with the asset owner";
    expect(gaps()).toHaveLength(0);
  });

  it("orders by severity, then initial risk", () => {
    const review = buildProjectReview(reviewProject(), "max");
    expect(review.findings[0].severity).toBe("high");
    expect(review.findings[review.findings.length - 1].severity).toBe("low");
  });

  it("carries jump targets with the threat and path ids", () => {
    const project = reviewProject();
    const review = buildProjectReview(project, "max");
    const undecided = review.findings.find((finding) => finding.kind === "undecidedTreatment")!;
    const threat = project.items[0].assets[0].threatScenarios[0];
    expect(undecided.target).toMatchObject({ kind: "attackPath", threatId: threat.id, itemId: project.items[0].id, assetId: project.items[0].assets[0].id, view: "tara" });
  });

  it("flags an implemented control without passing evidence as a medium advisory", () => {
    const project = reviewProject();
    const control = makeControl({ title: "Signed firmware", status: "implemented" });
    project.controls = [control];
    project.items[0].assets[0].threatScenarios[0].controlLinks = [makeControlLink({ controlId: control.id })];
    const review = buildProjectReview(project, "max");
    const advisory = review.findings.find((finding) => finding.kind === "controlEvidence");
    expect(advisory?.severity).toBe("medium");
    expect(advisory?.detail).toContain("without a passing evidence record");
  });

  it("flags a stale decision only when the assessment changed under it since the baseline", () => {
    let project = reviewProject();
    project = ensureProjectGovernance(project, T0, "gaudit-genesis");
    project = addGovernanceMember(project, { name: "Ava Owner", role: "owner" }, undefined, T0, "owner", "gaudit-owner");
    // Baseline seals the current state; no changes yet → no stale findings.
    project = createProjectBaseline(project, { name: "R1" }, "owner", T1, "baseline-1", "gaudit-baseline");
    expect(buildProjectReview(project, "max").findings.filter((finding) => finding.kind === "staleDecision")).toHaveLength(0);
    // Change the undecided path's feasibility after sealing: its (absent) decision is not
    // stale, but change the DECIDED path's ratings — the recorded decision is now stale.
    const decided = project.items[0].assets[0].threatScenarios[0].attackPaths[0];
    decided.feasibility = FEAS(5);
    const stale = buildProjectReview(project, "max").findings.filter((finding) => finding.kind === "staleDecision");
    expect(stale.length).toBeGreaterThanOrEqual(1);
    expect(stale[0].detail).toContain("R1");
    expect(buildProjectReview(project, "max").staleBaselineName).toBe("R1");
  });

  it("finds nothing on a fully decided, rationale-carrying project", () => {
    const damage = makeDamage({ impact: IMPACT(1), impactRationale: "Negligible." });
    const path = makeAttackPath({ title: "Low path", feasibility: FEAS(1), damageScenarioId: damage.id, feasibilityRationale: "Hard to reach." });
    const asset = makeAsset({ damageScenarios: [damage], threatScenarios: [makeThreat({ title: "Covered", attackPaths: [path] })] });
    const review = buildProjectReview(withRecordRefs(makeProject({ items: [makeItem({ assets: [asset] })] })), "max");
    expect(review.findings).toHaveLength(0);
    expect(REVIEW_KIND_LABELS.undecidedTreatment).toBe("Undecided treatment");
  });
});

describe("deterministicReviewNarrative", () => {
  it("summarizes counts, names the top priorities and labels itself deterministic", () => {
    const project = reviewProject();
    const review = buildProjectReview(project, "max");
    const narrative = deterministicReviewNarrative(review, project.name);
    expect(narrative).toContain("1 undecided treatment");
    expect(narrative).toContain("1 unassessed threat");
    expect(narrative).toContain("Deterministic findings");
    expect(narrative).toContain("Start with");
  });
});
