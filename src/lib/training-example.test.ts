import { describe, expect, it } from "vitest";
import { newProject, generateReport } from "./engine";
import { populateGatewayTraining } from "./training-example";
import { projectPackage, parseProjectFile } from "./project-file";
import { treatmentDecisionRows, reportReadiness, reportFingerprint, reportStudioState } from "./reporting";
import { controlEvidenceSummary } from "./control-evidence";
import { validateImportedProject } from "./project-validate";
import { generateReportDocx } from "./report-docx";
import { readZipParts } from "./ooxml-test-utils";
import { verifyContinuousAssuranceHistory } from "./continuous-assurance";
import { eventReferencesComplete, classificationRatingsComplete } from "./safety";

const example = () => populateGatewayTraining(newProject({ name: "Training" }));
describe("Gateway training example", () => {
  it("hands the linked safety consequence to an unrated HARA draft without inventing an ASIL decision", () => {
    const project = example();
    const event = project.functionalSafety?.hazardousEvents[0];
    expect(event).toBeDefined();
    expect(eventReferencesComplete(project, event!)).toBe(true);
    expect(classificationRatingsComplete(event!.classification)).toBe(false);
    expect(event!.classification.decision.status).toBe("pending");
    expect(event!.linkedDamageScenarioIds).toEqual([project.items[0].assets[0].damageScenarios[0].id]);
    expect(project.functionalSafety?.status).toBe("draft");
    expect(reportReadiness(project, "max").checks.find((check) => check.id === "functional-safety")?.state).toBe("blocking");
  });
  it("creates a coherent explained chain with intact synthetic control evidence", () => {
    const project = example();
    expect(validateImportedProject(project)).toBeNull();
    const asset = project.items[0].assets[0];
    const path = asset.threatScenarios[0].attackPaths[0];
    expect(path.damageScenarioId).toBe(asset.damageScenarios[0].id);
    expect(path.feasibilityRationale).toContain("Elapsed time");
    expect(asset.damageScenarios[0].impactRationale).toContain("Safety");
    expect(path.treatment?.rationale).toContain("Synthetic");
    expect(project.continuousAssurance?.testEvidence[0].title).toContain("SYNTHETIC");
    expect(controlEvidenceSummary(project, project.controls[0].id)).toMatchObject({ passed: 1, count: 1 });
    expect(treatmentDecisionRows(project, "max")[0].residualRisk).toBeLessThanOrEqual(2);
    expect(reportReadiness(project, "max").checks.find((check) => check.id === "review-assignment")?.state).toBe("blocking");
  });
  it("ships a small example BOM and one high-severity vulnerability whose seals and history verify", () => {
    const project = example();
    const state = project.continuousAssurance!;
    expect(state.components.length).toBeGreaterThanOrEqual(3);
    expect(state.components.length).toBeLessThanOrEqual(5);
    expect(state.components.map(component => component.name)).toEqual(expect.arrayContaining(["Example RTOS", "Example TLS library", "Example CAN stack"]));
    expect(state.vulnerabilities).toHaveLength(1);
    const [vulnerability] = state.vulnerabilities;
    expect(vulnerability.severity).toBe("high");
    expect(vulnerability.summary).toContain("SYNTHETIC");
    expect(vulnerability.componentIds).toHaveLength(1);
    expect(state.components.find(component => component.id === vulnerability.componentIds[0])?.name).toBe("Example TLS library");
    expect(verifyContinuousAssuranceHistory(state).valid).toBe(true);
    expect(state.auditLog.some(entry => entry.action === "component.added")).toBe(true);
    expect(validateImportedProject(project)).toBeNull();
  });
  it("keeps training identity through package exchange and labels the exported report", () => {
    const project = example();
    const parsed = parseProjectFile(projectPackage(project, "max"));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.project.trainingExample).toEqual({ id: "gateway", version: 1 });
    expect(generateReport(project, "max")).toContain("TRAINING EXAMPLE v1");
    expect(readZipParts(generateReportDocx(project, "max")).get("word/document.xml")).toContain("TRAINING EXAMPLE v1");
    const original = reportFingerprint(project, "max");
    project.trainingExample!.version = 2;
    expect(reportFingerprint(project, "max")).not.toBe(original);
  });
  it.each(["engineering", "audit", "supplier", "executive"] as const)("preserves treatment references and evidence detail for the %s handoff", audience => {
    const project = example();
    project.reportStudio = { ...reportStudioState(project), audience };
    const threat = project.items[0].assets[0].threatScenarios[0];
    const path = threat.attackPaths[0];
    const pathRef = project.recordRefs!.byId[path.id];
    const evidence = project.continuousAssurance!.testEvidence[0];
    const markdown = generateReport(project, "max");
    const word = readZipParts(generateReportDocx(project, "max")).get("word/document.xml")!;
    for (const report of [markdown.replace(/\\_/g, "_"), word]) {
      expect(report).toContain("5 (DS-001)");
      const decisions = report.slice(report.indexOf("Risk treatment decisions"));
      expect(decisions).toContain(`[${pathRef}] ${threat.title} / ${path.title}`);
      if (audience === "engineering" || audience === "audit") {
        expect(report).toContain(evidence.title);
        expect(report).toContain(`Evidence ID ${evidence.id}`);
        expect(report).toContain(evidence.notes);
      } else {
        expect(report).not.toContain(`Evidence ID ${evidence.id}`);
        expect(report).not.toContain(evidence.notes);
      }
    }
  });
  it("rejects malformed training provenance at the import boundary", () => {
    expect(parseProjectFile(JSON.stringify({ ...example(), trainingExample: { id: "gateway", version: "1" } })).ok).toBe(false);
  });
  it("creates independent records and refuses to populate existing assessments", () => {
    const first = example(), second = example();
    expect(first.items[0].id).not.toBe(second.items[0].id);
    expect(first.controls[0].id).not.toBe(second.controls[0].id);
    expect(() => populateGatewayTraining(first)).toThrow("empty");
    second.items[0].assets[0].name = "Changed practice copy";
    expect(first.items[0].assets[0].name).not.toBe("Changed practice copy");
  });
});
