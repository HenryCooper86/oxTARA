import { describe, expect, it } from "vitest";
import { FEAS, IMPACT, makeAsset, makeAttackPath, makeControl, makeControlLink, makeDamage, makeItem, makeProject, makeThreat } from "./__fixtures__/project";
import { generateReportDocx } from "./report-docx";
import { readZipParts } from "./ooxml-test-utils";
import { attackPathRisk, summarizeProject, threatRisk } from "./engine";
import { riskModelOf } from "./risk-model";
import { reportFingerprint, reportStudioState, treatmentDecisionRows } from "./reporting";
import type { Project } from "./types";

function documentOf(project: Project): string {
  return readZipParts(generateReportDocx(project, "max")).get("word/document.xml")!;
}

/** A project with one item, one asset, two threats (one with two paths, one unassessed). */
function richProject(): Project {
  const damage = makeDamage({ title: "Collision & injury", impactRationale: "Safety dominates — see HARA.", impact: IMPACT(4) });
  const path = makeAttackPath({
    title: "Spoof <CAN> frames",
    vector: "physical",
    feasibility: FEAS(4),
    damageScenarioId: damage.id,
    feasibilityRationale: "Public tooling exists.",
  });
  const acceptablePath = makeAttackPath({ title: "Read flash", vector: "local", feasibility: FEAS(1), damageScenarioId: damage.id });
  const control = makeControl({ title: "Signed firmware", status: "implemented", owner: "Ada" });
  const threat = makeThreat({
    title: "Firmware tamper",
    stride: "tampering",
    attackPaths: [path, acceptablePath],
    description: "Attacker reprograms the gateway.",
    controlLinks: [makeControlLink({ controlId: control.id })],
  });
  const bareThreat = makeThreat({ title: "Unassessed threat", attackPaths: [] });
  const asset = makeAsset({ name: "Gateway ECU", damageScenarios: [damage], threatScenarios: [threat, bareThreat] });
  return makeProject({
    name: "Zonal & Gateway",
    items: [makeItem({ name: "Central compute", assets: [asset] })],
    controls: [control],
  });
}

describe("generateReportDocx", () => {
  it("prints draft instead of an old approval when the report baseline changes", () => {
    const project = richProject();
    project.reportStudio = { ...reportStudioState(project), status: "approved", baselineFingerprint: reportFingerprint(project, "max") };
    expect(documentOf(project)).toContain('<w:t xml:space="preserve">approved</w:t>');
    project.items[0].description = "Changed after approval";
    const document = documentOf(project);
    expect(document).toContain('<w:t xml:space="preserve">draft</w:t>');
    expect(document).not.toContain('<w:t xml:space="preserve">approved</w:t>');
    expect(project.reportStudio.status).toBe("approved");
  });

  const project = richProject();
  const document = documentOf(project);

  it("renders every numbered section heading in order", () => {
    for (const heading of [
      "1. Executive summary",
      "2. Risk overview",
      "3. Item analysis",
      "3.1 Item: Central compute",
      "4. Risk treatment",
      "5. Cybersecurity assurance case (ISO/SAE 21434 clauses 9.4–9.5)",
      "6. Functional safety HARA and cybersecurity interface (ISO 26262)",
      "7. AI evidence ledger",
      "8. Methodology",
    ]) {
      expect(document).toContain(`<w:t xml:space="preserve">${heading.replace(/&/g, "&amp;")}</w:t>`);
    }
  });

  it("carries the project name in the title and core properties", () => {
    expect(document).toContain("TARA Report — Zonal &amp; Gateway");
    const core = readZipParts(generateReportDocx(project, "max")).get("docProps/core.xml")!;
    expect(core).toContain("<dc:title>TARA Report — Zonal &amp; Gateway</dc:title>");
  });

  it("escapes XML-special characters in user-authored titles", () => {
    expect(document).toContain("Collision &amp; injury");
    expect(document).toContain("Spoof &lt;CAN&gt; frames");
  });

  it("lists every threat scenario in the risk overview, mirroring threatRisk", () => {
    const summary = summarizeProject(project, "max");
    expect(summary.threatCount).toBe(2);
    expect((document.match(/Gateway ECU/g) ?? []).length).toBeGreaterThanOrEqual(summary.threatCount);
    expect(document).toContain("Needs assessment");
  });

  it("prints one treatment-decision row per path above the threshold, mirroring treatmentDecisionRows", () => {
    const rows = treatmentDecisionRows(project, "max");
    expect(rows.length).toBe(1);
    expect(document).toContain("Firmware tamper / Spoof &lt;CAN&gt; frames");
    expect(document).toContain("Signed firmware — Implemented · Ada");
  });

  it("prints the empty-HARA and empty-ledger wording the Markdown report prints", () => {
    expect(document).toContain("No formal HARA hazardous events are recorded.");
    expect(document).toContain("No structured AI-assisted generation has been recorded for this project.");
  });

  it("prints the risk matrix and the CAL table with the Annex E qualifier", () => {
    const model = riskModelOf(project);
    expect(document).toContain("AF \\ Impact");
    expect(document).toContain("Impact band \\ Attack vector");
    expect(document).toContain("verified against the standard text on 2026-09-08");
    // The default matrix's top-right cell.
    expect(document).toContain(`<w:t xml:space="preserve">${model.matrix[4][4]}</w:t>`);
  });

  it("computes the same risk numbers the engine computes", () => {
    const model = riskModelOf(project);
    const asset = project.items[0].assets[0];
    const threat = asset.threatScenarios[0];
    const risk = threatRisk(asset, threat, "max", model);
    const pathRisk = attackPathRisk(asset, threat.attackPaths[0], "max", model);
    expect(risk).not.toBeNull();
    expect(document).toContain("risk value </w:t>");
    expect(document).toContain(`<w:t xml:space="preserve">${risk}</w:t>`);
    expect(document).toContain(`<w:t xml:space="preserve">${pathRisk}</w:t>`);
  });
});

describe("generateReportDocx standards coverage", () => {
  it("renders section 9 with the qualifier and every matrix row", () => {
    const document = documentOf(richProject());
    expect(document).toContain("9. Standards coverage");
    expect(document).toContain("not a compliance determination");
    expect(document).toContain("Item definition and project scope");
    expect(document).toContain("Out of scope");
  });

  it("renders the Annex 5 mapping subsection and the GB rows", () => {
    const document = documentOf(richProject());
    expect(document).toContain("UN R155 Annex 5 mapping");
    expect(document).toContain("Backend servers for remote services");
    expect(document).toContain("GB 44495-2024");
    expect(document).toContain("GB 44496-2024");
  });
});
