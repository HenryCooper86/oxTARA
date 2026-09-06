import { describe, expect, it } from "vitest";
import { compareAssessmentBaseline } from "./assessment-changes";
import { canonicalJson, sha256 } from "./governance";
import { FEAS, IMPACT, makeAsset, makeAttackPath, makeDamage, makeItem, makeProject, makeThreat } from "./__fixtures__/project";
import type { ProjectBaseline } from "./types";

function fixture() {
  const path = makeAttackPath({ id: "path-1", feasibility: FEAS(5), treatment: { option: "reduce", rationale: "Isolate diagnostics" } });
  const asset = makeAsset({ damageScenarios: [makeDamage({ id: "damage-1", impact: IMPACT(4) })], threatScenarios: [makeThreat({ attackPaths: [path] })] });
  const project = makeProject({ items: [makeItem({ assets: [asset] })] });
  const snapshot = structuredClone(project);
  const baseline: ProjectBaseline = { id: "baseline-1", name: "Reviewed gateway", createdBy: "owner", createdAt: "2026-09-01T00:00:00Z", snapshot, digest: sha256(canonicalJson(snapshot)) };
  return { project, baseline, path, asset };
}

describe("assessment changes since a sealed baseline", () => {
  it("ignores save timestamps and report workflow edits without mutating either input", () => {
    const { project, baseline } = fixture();
    project.updatedAt = "2026-09-07T00:00:00Z";
    project.reportStudio = { audience: "engineering", status: "draft", revision: 4, templateId: "report", templateVersion: "1" };
    const before = JSON.stringify({ project, baseline });
    expect(compareAssessmentBaseline(project, baseline).changes).toEqual([]);
    expect(JSON.stringify({ project, baseline })).toBe(before);
  });

  it("flags an unchanged decision after its feasibility evidence changes and preserves the exact navigation target", () => {
    const { project, baseline, path, asset } = fixture();
    path.feasibility.equipment = 1;
    expect(compareAssessmentBaseline(project, baseline).changes).toMatchObject([{ state: "changed", fields: ["Attack path"], decisionNeedsReview: true, target: { id: "path-1", kind: "attackPath", itemId: project.items[0].id, assetId: asset.id, threatId: asset.threatScenarios[0].id } }]);
  });

  it("tracks additions and removals without offering a live target for deleted evidence", () => {
    const { project, baseline, asset } = fixture();
    asset.threatScenarios[0].attackPaths = [makeAttackPath({ id: "path-new", title: "New route" })];
    const changes = compareAssessmentBaseline(project, baseline).changes;
    expect(changes.find((change) => change.state === "added")).toMatchObject({ target: { id: "path-new" }, decisionNeedsReview: false });
    expect(changes.find((change) => change.state === "removed")).toMatchObject({ target: null, label: baseline.snapshot.items[0].assets[0].threatScenarios[0].attackPaths[0].title });
  });

  it("propagates linked damage changes but ignores unrelated damage when a path has an explicit link", () => {
    const { project, baseline, asset, path } = fixture();
    path.damageScenarioId = "damage-1";
    baseline.snapshot.items[0].assets[0].threatScenarios[0].attackPaths[0].damageScenarioId = "damage-1";
    baseline.digest = sha256(canonicalJson(baseline.snapshot));
    asset.damageScenarios.push(makeDamage({ impact: IMPACT(0) }));
    expect(compareAssessmentBaseline(project, baseline).changes).toEqual([]);
    asset.damageScenarios[0].impact.safety = 2;
    expect(compareAssessmentBaseline(project, baseline).changes[0]).toMatchObject({ fields: ["Damage evidence"], decisionNeedsReview: true });
  });

  it("distinguishes a changed decision from an unchanged decision affected by changed evidence", () => {
    const { project, baseline, path } = fixture();
    path.treatment!.rationale = "Updated after bench review";
    expect(compareAssessmentBaseline(project, baseline).changes[0]).toMatchObject({ fields: ["Treatment decision"], decisionNeedsReview: false });
  });

  it("detects changes to attributed architecture without flagging unrelated diagram objects", () => {
    const { project, baseline, asset } = fixture();
    const source = { generatedThreatId: "generated", ruleId: "rule", rulePackId: "pack", rulePackVersion: "1", elementIds: ["ecu"] };
    asset.threatScenarios[0].architectureSource = source;
    project.architecture = { elements: [{ id: "ecu", name: "Gateway", kind: "process", description: "Gateway", boundaries: [], security: {} }], flows: [] };
    baseline.snapshot = structuredClone(project);
    baseline.digest = sha256(canonicalJson(baseline.snapshot));
    project.architecture.elements[0].position = { x: 400, y: 200 };
    project.architecture.elements.push({ id: "unrelated", name: "Another ECU", kind: "process", description: "Elsewhere", boundaries: [], security: { authenticated: true } });
    expect(compareAssessmentBaseline(project, baseline).changes).toEqual([]);
    project.architecture.elements[0].security!.authenticated = true;
    expect(compareAssessmentBaseline(project, baseline).changes[0]).toMatchObject({ fields: ["Architecture evidence"], decisionNeedsReview: true });
  });

  it("does not label a retained threat as new when its last path is removed", () => {
    const { project, baseline, asset } = fixture();
    const threat = asset.threatScenarios[0];
    threat.attackPaths = [];
    const changes = compareAssessmentBaseline(project, baseline).changes;
    expect(changes.find((change) => change.target?.id === threat.id)).toMatchObject({ state: "changed", fields: ["Attack-path coverage"] });
    expect(changes.filter((change) => change.state === "added")).toEqual([]);
  });

  it("includes newly scoped assets before they have threat scenarios", () => {
    const { project, baseline } = fixture();
    const asset = makeAsset({ name: "New sensor" });
    project.items[0].assets.push(asset);
    expect(compareAssessmentBaseline(project, baseline).changes).toMatchObject([{ state: "added", target: { kind: "asset", id: asset.id } }]);
  });

  it("refuses a corrupted or foreign baseline instead of presenting trusted comparison results", () => {
    const { project, baseline } = fixture();
    baseline.snapshot.name = "Tampered";
    expect(compareAssessmentBaseline(project, baseline)).toMatchObject({ valid: false, changes: [] });
    baseline.digest = sha256(canonicalJson(baseline.snapshot));
    baseline.snapshot.id = "another-project";
    baseline.digest = sha256(canonicalJson(baseline.snapshot));
    expect(compareAssessmentBaseline(project, baseline)).toMatchObject({ valid: false, changes: [] });
  });
});
