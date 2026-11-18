import { describe, expect, it } from "vitest";
import { GSN_QUALIFIER, buildAssuranceArgument, gsnMarkdown } from "./gsn";
import {
  FEAS, IMPACT, makeAttackPath, makeAsset, makeControl, makeControlLink, makeDamage, makeItem, makeProject, makeThreat,
} from "./__fixtures__/project";
import { canonicalJson, sha256 } from "./governance";
import { ensureProjectContinuousAssurance } from "./continuous-assurance";
import type { GsnNode } from "./gsn";
import type { Project, TestEvidenceRecord } from "./types";

function priorityProject(treatment?: { option: "reduce" | "retain"; rationale: string }): { project: Project; threat: ReturnType<typeof makeThreat> } {
  const damage = makeDamage({ impact: IMPACT(4) });
  const path = makeAttackPath({ feasibility: FEAS(4), damageScenarioId: damage.id });
  if (treatment) path.treatment = { option: treatment.option, rationale: treatment.rationale };
  const threat = makeThreat({ title: "Forged update installed", attackPaths: [path] });
  const project = makeProject({
    name: "Argument fixture",
    description: "Fixture.",
    items: [makeItem({ name: "Platform", assets: [makeAsset({ name: "Gateway", damageScenarios: [damage], threatScenarios: [threat] })] })],
  });
  return { project, threat };
}

const flatten = (node: GsnNode): GsnNode[] => [node, ...node.children.flatMap(flatten)];
const textsOf = (root: GsnNode, kind: GsnNode["kind"]) => flatten(root).filter((node) => node.kind === kind).map((node) => node.text);
const hasText = (root: GsnNode, kind: GsnNode["kind"], needle: string) =>
  textsOf(root, kind).some((text) => text.includes(needle));

describe("buildAssuranceArgument", () => {
  it("argues every threat above the threshold and marks missing support as undeveloped", () => {
    const { project } = priorityProject(); // unacceptable risk, no decision recorded
    const { root, stats } = buildAssuranceArgument(project, "max");
    expect(textsOf(root, "goal")[0]).toContain("adequately managed");
    expect(textsOf(root, "strategy")[0]).toContain("1 threat scenario above the acceptable threshold");
    expect(hasText(root, "undeveloped", "No treatment decision recorded for this risk")).toBe(true);
    expect(stats.goals).toBeGreaterThanOrEqual(2); // root + threat goal
  });

  it("decomposes reduce decisions into control goals supported only by sealed evidence", () => {
    const { project, threat } = priorityProject({ option: "reduce", rationale: "Signed images." });
    const control = makeControl({ title: "Signed update verification" });
    project.controls = [control];
    threat.controlLinks = [makeControlLink({ controlId: control.id })];
    let root = buildAssuranceArgument(project, "max").root;
    expect(hasText(root, "context", "Decision: risk reduced — Signed images.")).toBe(true);
    expect(hasText(root, "goal", "Control “Signed update verification” is implemented and effective")).toBe(true);
    expect(hasText(root, "undeveloped", "No sealed evidence recorded for this control yet")).toBe(true);

    // A failed sealed record remains visible, but cannot support control effectiveness.
    const unsigned = {
      id: "ev-1", title: "Signature bypass test", type: "penetration" as const, outcome: "failed" as const,
      executedAt: "2026-09-25T10:00:00.000Z", recordedAt: "2026-09-25T10:05:00.000Z", recordedBy: "Ava",
      componentIds: [] as string[], vulnerabilityIds: [] as string[], threatIds: [] as string[], controlIds: [control.id],
    };
    const sealed: TestEvidenceRecord = { ...unsigned, recordDigest: sha256(canonicalJson(unsigned)) };
    project.continuousAssurance = {
      schemaVersion: 2, components: [], vulnerabilities: [], vexStatements: [],
      testEvidence: [sealed],
      changeImpacts: [], knowledgeRevisions: [], knowledgeApplications: [], importRecords: [],
      monitors: [], monitorRuns: [], monitorFindings: [], integrations: [], integrationSyncs: [], auditLog: [],
    };
    root = buildAssuranceArgument(project, "max").root;
    const solutions = textsOf(root, "solution");
    expect(solutions).toHaveLength(0);
    expect(hasText(root, "context", "Signature bypass test")).toBe(true);
    expect(hasText(root, "context", "failed, recorded by Ava")).toBe(true);
    expect(hasText(root, "undeveloped", "Latest evidence")).toBe(true);
  });

  it("argues retained risks as explicit decisions, never as mitigations", () => {
    const { project } = priorityProject({ option: "retain", rationale: "Below appetite once fleet context considered." });
    const { root } = buildAssuranceArgument(project, "max");
    expect(hasText(root, "context", "Decision: risk retained — Below appetite once fleet context considered.")).toBe(true);
    expect(textsOf(root, "goal").some((text) => text.includes("reduced to acceptable or explicitly retained"))).toBe(true);
    expect(flatten(root).some((node) => node.text.includes("implemented and effective"))).toBe(false);
  });

  it("carries the recorded cybersecurity goals and separates accepted from draft claims", () => {
    const { project } = priorityProject({ option: "reduce", rationale: "Signed images." });
    project.assurance = {
      goals: [{ id: "goal-1", statement: "Update integrity is enforced", securityProperties: ["integrity"], threatScenarioIds: [], createdAt: "2026-09-25T09:00:00.000Z" }],
      claims: [
        { id: "claim-1", statement: "All updates verify before install", goalId: "goal-1", rationale: "Tested", status: "accepted", decidedBy: "Ava", decidedAt: "2026-09-25T09:30:00.000Z" },
        { id: "claim-2", statement: "Rollback is prevented", goalId: "goal-1", rationale: "TBD", status: "draft" },
      ],
      updatedAt: "2026-09-25T09:30:00.000Z",
    };
    const { root } = buildAssuranceArgument(project, "max");
    expect(hasText(root, "goal", "Cybersecurity goal: Update integrity is enforced")).toBe(true);
    expect(hasText(root, "context", "Claim accepted by Ava")).toBe(true);
    expect(hasText(root, "undeveloped", "Draft claim not yet accepted")).toBe(true);
  });

  it("identifies live and missing scenario links and keeps a rejected claim visible as rejected", () => {
    const { project, threat } = priorityProject();
    project.assurance = { goals: [{ id: "g", statement: "Maintain timing", securityProperties: [],
      threatScenarioIds: [threat.id, "retired-scenario"], createdAt: "2026-11-18" }],
      claims: [{ id: "c", goalId: "g", statement: "Earlier timing claim", rationale: "Workshop notes", status: "rejected" }] };
    const { root } = buildAssuranceArgument(project, "max");
    const goal = flatten(root).find(n => n.text === "Cybersecurity goal: Maintain timing")!;
    expect(hasText(goal, "context", threat.id)).toBe(true);
    expect(hasText(goal, "undeveloped", "Missing scenario · retired-scenario")).toBe(true);
    expect(hasText(goal, "undeveloped", "Rejected claim — Earlier timing claim")).toBe(true);
  });

  it("states plainly when all recorded threats are assessed within the threshold", () => {
    const { project, threat } = priorityProject();
    threat.attackPaths[0].feasibility = FEAS(1);
    const { root } = buildAssuranceArgument(project, "max");
    expect(hasText(root, "context", "No threat scenario exceeds the project's acceptable risk threshold")).toBe(true);
  });

  it.each([
    makeProject({ items: [] }),
    makeProject({ items: [makeItem({ assets: [] })] }),
    makeProject(),
  ])("keeps an unstarted assessment undeveloped", (project) => {
    const { root, stats } = buildAssuranceArgument(project, "max");
    expect(stats.undeveloped).toBeGreaterThan(0);
    expect(hasText(root, "context", "no risk-treatment argument is required")).toBe(false);
  });

  it("keeps a threat with no paths visible as unassessed", () => {
    const { project, threat } = priorityProject();
    threat.attackPaths = [];
    const { root } = buildAssuranceArgument(project, "max");
    expect(hasText(root, "undeveloped", threat.title)).toBe(true);
    expect(hasText(root, "context", "no risk-treatment argument is required")).toBe(false);
  });

  it("keeps both a broken damage link and the valid priority path actionable", () => {
    const { project, threat } = priorityProject();
    threat.attackPaths[0].title = "Known high risk";
    threat.attackPaths.push(makeAttackPath({ title: "Broken link", damageScenarioId: "deleted" }));
    const { root } = buildAssuranceArgument(project, "max");
    expect(hasText(root, "undeveloped", "Broken link")).toBe(true);
    expect(hasText(root, "undeveloped", "Known high risk")).toBe(true);
    expect(hasText(root, "context", "no risk-treatment argument is required")).toBe(false);
  });

  it("does not let one recorded decision hide another undecided priority path", () => {
    const { project, threat } = priorityProject({ option: "retain", rationale: "Fleet restriction." });
    threat.attackPaths.push(makeAttackPath({ title: "Unreviewed diagnostic route", feasibility: FEAS(5) }));
    const { root } = buildAssuranceArgument(project, "max");
    expect(hasText(root, "undeveloped", "Unreviewed diagnostic route")).toBe(true);
  });

  it("keeps a decision without a rationale undeveloped", () => {
    const { project, threat } = priorityProject({ option: "retain", rationale: "   " });
    const { root, stats } = buildAssuranceArgument(project, "max");
    expect(stats.undeveloped).toBeGreaterThan(0);
    expect(hasText(root, "undeveloped", threat.attackPaths[0].title)).toBe(true);
  });

  it.each([undefined, FEAS(5)])("requires recorded acceptable residual risk for a reduce argument", (residualFeasibility) => {
    const { project, threat } = priorityProject({ option: "reduce", rationale: "Signed images." });
    threat.attackPaths[0].treatment!.residualFeasibility = residualFeasibility;
    const { root } = buildAssuranceArgument(project, "max");
    expect(textsOf(root, "undeveloped").some((text) => /residual risk/i.test(text))).toBe(true);
  });

  it("does not use a control limited to a different path as support", () => {
    const { project, threat } = priorityProject({ option: "reduce", rationale: "Signed images." });
    const otherPath = makeAttackPath({ title: "Other path", feasibility: FEAS(1) });
    threat.attackPaths.push(otherPath);
    const control = makeControl({ title: "Other path's control", status: "verified" });
    project.controls = [control];
    threat.controlLinks = [makeControlLink({ controlId: control.id, attackPathIds: [otherPath.id] })];
    const { root } = buildAssuranceArgument(project, "max");
    expect(hasText(root, "goal", control.title)).toBe(false);
    expect(hasText(root, "undeveloped", "no control")).toBe(true);
  });

  it.each(["proposed", "implemented", "verified"] as const)("checks evidence and implementation for a %s control", (status) => {
    const { project, threat } = priorityProject({ option: "reduce", rationale: "Signed images." });
    threat.attackPaths[0].treatment!.residualFeasibility = FEAS(1);
    const control = makeControl({ status });
    project.controls = [control];
    threat.controlLinks = [makeControlLink({ controlId: control.id })];
    const unsigned = {
      id: "passing-evidence", title: "Signature check", type: "integration" as const, outcome: "passed" as const,
      executedAt: "2026-10-13T00:00:00.000Z", recordedAt: "2026-10-13T01:00:00.000Z", recordedBy: "Ava",
      componentIds: [], vulnerabilityIds: [], threatIds: [threat.id], controlIds: [control.id],
    };
    project.continuousAssurance = {
      ...ensureProjectContinuousAssurance(project).continuousAssurance!,
      testEvidence: [{ ...unsigned, recordDigest: sha256(canonicalJson(unsigned)) }],
    };
    const argument = buildAssuranceArgument(project, "max");
    expect(argument.stats.solutions).toBe(1);
    expect(argument.stats.undeveloped).toBe(status === "proposed" ? 1 : 0);

    project.continuousAssurance!.testEvidence[0].title = "Edited after sealing";
    const changed = buildAssuranceArgument(project, "max");
    expect(changed.stats.solutions).toBe(0);
    expect(hasText(changed.root, "undeveloped", "integrity")).toBe(true);
  });
});

describe("gsnMarkdown", () => {
  it("renders the qualifier, ids and indentation", () => {
    const { project } = priorityProject();
    const markdown = gsnMarkdown(buildAssuranceArgument(project, "max"));
    expect(markdown.split("\n")[0]).toBe(`_${GSN_QUALIFIER}_`);
    expect(markdown).toMatch(/^G1 The cybersecurity risks/m);
    expect(markdown).toMatch(/^ {2}(S1|C1|U1) /m);
  });
});
