import { describe, expect, it } from "vitest";
import { FEAS, IMPACT, makeAsset, makeAttackPath, makeControl, makeControlLink, makeDamage, makeItem, makeProject, makeThreat } from "./__fixtures__/project";
import { generateReportDocx } from "./report-docx";
import { readZipParts } from "./ooxml-test-utils";
import { withRecordRefs } from "./record-refs";
import { attackPathRisk, generateReport, summarizeProject, threatRisk } from "./engine";
import { riskModelOf } from "./risk-model";
import { claimTraceRows, reportFingerprint, reportMarkdown, reportStudioState, treatmentDecisionRows } from "./reporting";
import { functionalSafetyState, newHazardousEvent, safetyFingerprint } from "./safety";
import type { Project } from "./types";

function documentOf(project: Project): string {
  return readZipParts(generateReportDocx(project, "max")).get("word/document.xml")!;
}

/** One table cell exactly as docx.ts serializes it: text left, numbers right-aligned. */
const cell = (value: string | number): string =>
  `<w:tc><w:tcPr></w:tcPr><w:p><w:pPr>${typeof value === "number" ? '<w:jc w:val="right"/>' : ""}<w:spacing w:after="40" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:t xml:space="preserve">${value}</w:t></w:r></w:p></w:tc>`;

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
  it("gives the missing residual count in the exported summary and identifies the decisions in the detail", () => {
    const project = withRecordRefs(richProject());
    const asset = project.items[0].assets[0];
    const paths = asset.threatScenarios[0].attackPaths;
    for (const path of paths) path.treatment = { option: "retain", rationale: "Follow up at bench review" };
    paths[0].feasibility.equipment = null;
    paths[0].treatment!.residualFeasibility = FEAS(1);
    for (const render of [documentOf, (p: Project) => generateReport(p, "max")]) {
      const output = render(project);
      expect(output.split("Risk overview")[0]).toContain("2 recorded treatment decisions have no residual risk result.");
      for (const detail of ["AP-001", "AP-002", "Initial assessment incomplete", "Not rated"]) expect(output).toContain(detail);
    }
  });
  it("hands off claim evidence and attribution and includes previous decisions in the assurance edition", () => {
    const project = makeProject({ assurance: { goals: [], claims: [{
      id: "display-review", statement: "Display timing confirmed", status: "accepted",
      rationale: "Current workshop observations", decidedBy: "Current reviewer", decidedAt: "2026-11-13T10:00:00Z",
      decisionHistory: [{ statement: "Earlier timing check", status: "rejected", rationale: "Earlier observations" }],
    }] } });
    for (const render of [documentOf, (p: Project) => generateReport(p, "max")]) {
      project.reportStudio = { ...reportStudioState(project), audience: "engineering" };
      const current = render(project);
      for (const value of ["display-review", "Current workshop observations", "Current reviewer", "2026-11-13T10:00:00Z"]) expect(current).toContain(value);
      expect(current).not.toContain("Earlier timing check");
      project.reportStudio.audience = "audit";
      const [active, previous] = render(project).split("Previous claim decisions");
      expect(active).not.toContain("Earlier observations");
      for (const value of ["display-review", "Earlier timing check", "Earlier observations", "Reviewer unrecorded", "Date unrecorded"]) expect(previous).toContain(value);
    }
  });

  it("prints draft instead of an old approval when the report baseline changes", () => {
    const project = richProject();
    project.reportStudio = { ...reportStudioState(project), status: "approved" };
    project.reportStudio.baselineFingerprint = reportFingerprint(project, "max");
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

  it("identifies the selected damage scenario when two have the same impact", () => {
    const draft = richProject();
    const asset = draft.items[0].assets[0];
    const second = makeDamage({ title: "Second consequence", impact: { ...asset.damageScenarios[0].impact } });
    asset.damageScenarios.push(second);
    for (const path of asset.threatScenarios[0].attackPaths) path.damageScenarioId = second.id;
    const numbered = withRecordRefs(draft);
    for (const report of [generateReport(numbered, "max"), documentOf(numbered)]) {
      expect(report).toContain("5 (DS-002)");
      expect(report).not.toContain("5 (DS-001)");
    }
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

// Claim IDs mark the report sheet in the studio; the exports carry the same IDs with
// their sources so a reader can trace a claim without the app.
describe("claim trace in exports", () => {
  it("lists every studio claim with its record-referenced sources", () => {
    const project = withRecordRefs(richProject());
    const rows = claimTraceRows(project, "max");
    expect(rows.map((row) => row.id)).toEqual(expect.arrayContaining(["C-001", "C-002", "C-009"]));
    expect(rows.flatMap((row) => row.sources).some((source) => /^[A-Z]+-\d+ · /.test(source))).toBe(true);
  });

  it("appends the claim trace to the Word export after the standards sections", () => {
    const project = withRecordRefs(richProject());
    const document = documentOf(project);
    expect(document).toContain("10. Claim trace");
    expect(document.indexOf("10. Claim trace")).toBeGreaterThan(document.indexOf("UN R155 Annex 5 mapping"));
    expect(document).toContain(cell("C-001"));
    expect(document).toContain(cell("C-009"));
  });

  it("appends the same claim trace to the Markdown export, before the footer", () => {
    const project = withRecordRefs(richProject());
    const markdown = reportMarkdown(project, "max");
    const trace = markdown.indexOf("## 10. Claim trace");
    expect(trace).toBeGreaterThan(markdown.indexOf("### UN R155 Annex 5 mapping"));
    expect(trace).toBeLessThan(markdown.lastIndexOf("_Generated by oxTARA"));
    for (const row of claimTraceRows(project, "max")) expect(markdown).toContain(`| ${row.id} | `);
    // The analysis body is unchanged: the trace is the only addition (the "Generated"
    // timestamp aside, which differs between the two calls).
    const stamp = (text: string) => text.replace(/\*\*Generated:\*\* \S+/, "**Generated:** T");
    expect(stamp(markdown.replace(/## 10\. Claim trace[\s\S]*?\n\n---/, "---"))).toBe(stamp(generateReport(project, "max")));
  });
});

describe("generateReportDocx handoff reliability", () => {
  it("prints the impact and feasibility of the controlling path, not the asset max or the first path", () => {
    // Same shape as the Markdown renderer's controlling-path test: path 1 is easy but
    // negligible (AF 5 x impact 1 -> 2), path 2 is harder but severe (AF 3 x impact 4 ->
    // 3, the threat's max), and the asset also carries an unlinked top damage scenario
    // (impact 5). The old row printed asset-max impact 5 and the FIRST path's AF next to
    // risk 3 — three values that never combine into the shown risk value.
    const negligible = makeDamage({ id: "d-negligible", impact: IMPACT(0) });
    const severe = makeDamage({ id: "d-severe", impact: IMPACT(3) });
    const top = makeDamage({ id: "d-top", impact: IMPACT(4) });
    const path1 = makeAttackPath({ title: "Easy but harmless", feasibility: FEAS(5), damageScenarioId: "d-negligible" });
    const path2 = makeAttackPath({ title: "Harder but severe", feasibility: FEAS(3), damageScenarioId: "d-severe" });
    const project = makeProject({
      items: [makeItem({ name: "Body domain", assets: [makeAsset({
        name: "Gateway",
        damageScenarios: [negligible, severe, top],
        threatScenarios: [makeThreat({ title: "Spoofed frames", attackPaths: [path1, path2] })],
      })] })],
    });
    const document = documentOf(project);
    expect(document).toContain(cell("Body domain") + cell("Gateway") + cell("Spoofed frames") + cell("4") + cell("3") + cell(3));
    expect(document).not.toContain(cell("Body domain") + cell("Gateway") + cell("Spoofed frames") + cell("5") + cell("5") + cell(3));
  });

  it("keeps impact and feasibility unresolved for an unassessed threat", () => {
    const project = makeProject({
      items: [makeItem({ name: "Body domain", assets: [makeAsset({
        name: "Gateway",
        damageScenarios: [makeDamage({ impact: IMPACT(4) })],
        threatScenarios: [makeThreat({ title: "Spoofed frames", attackPaths: [] })],
      })] })],
    });
    const document = documentOf(project);
    expect(document).toContain(cell("Body domain") + cell("Gateway") + cell("Spoofed frames") + cell("—") + cell("—") + cell("Needs assessment"));
  });

  it("hands over the treatment rationale and who decided, when", () => {
    // AF 4 x impact 5 -> risk 4, above the default threshold of 2: one decided path and
    // one undecided path both belong in the table, mirroring the Markdown renderer.
    const damage = makeDamage({ impact: IMPACT(4) });
    const decided = makeAttackPath({
      title: "Spoof CAN frames",
      feasibility: FEAS(4),
      damageScenarioId: damage.id,
      treatment: {
        option: "reduce",
        rationale: "Signed frames remove the spoofing path; the gateway drops unsigned traffic.",
        decidedBy: "Ada | Safety team\nAda Lovelace",
        decidedAt: "2026-10-01T09:30:00.000Z",
      },
    });
    const undecided = makeAttackPath({ title: "Read flash", feasibility: FEAS(4), damageScenarioId: damage.id });
    const asset = makeAsset({ damageScenarios: [damage], threatScenarios: [makeThreat({ title: "Firmware tamper", attackPaths: [decided, undecided] })] });
    const project = makeProject({ items: [makeItem({ assets: [asset] })] });
    const document = documentOf(project);
    expect(document).toContain("Decision rationale");
    expect(document).toContain("Decided by");
    expect(document).toContain("Decided at");
    // The decider's pipe survives (XML needs no escaping for it) but the newline is
    // flattened, same as titles and rationales.
    expect(document).toContain(cell("Firmware tamper / Spoof CAN frames") + cell(4) + cell("Reduce") + cell("Yes") + cell("Signed frames remove the spoofing path; the gateway drops unsigned traffic.") + cell("Ada | Safety team Ada Lovelace") + cell("2026-10-01T09:30:00.000Z") + cell("Not rated"));
    expect(document).toContain(cell("Firmware tamper / Read flash") + cell(4) + cell("Undecided") + cell("No") + cell("—") + cell("—") + cell("—") + cell("Not rated"));
  });

  it("always prints the effective status, even for a project that never opened Report Studio", () => {
    const project = richProject();
    expect(project.reportStudio).toBeUndefined();
    const document = documentOf(project);
    expect(document).toContain(cell("Status") + cell("draft"));
    expect(document).not.toContain("Report edition");
  });

  it("lets the project's stored feasibility method outrank the caller's device default", () => {
    // Metrics where max (5) and average (3) genuinely disagree, on an impact-5 damage
    // scenario: risk 5 under "max", 3 under "average". A device default of "average"
    // must not bend a project analysed with "max".
    const feasibility = { elapsedTime: 5, specialistExpertise: 5, knowledge: 1, windowOfOpportunity: 1, equipment: 1 };
    const damage = makeDamage({ impact: IMPACT(4) });
    const threat = makeThreat({ title: "Firmware tamper", attackPaths: [makeAttackPath({ feasibility, damageScenarioId: damage.id })] });
    const asset = makeAsset({ name: "Gateway", damageScenarios: [damage], threatScenarios: [threat] });
    const project = makeProject({ feasibilityMethod: "max", items: [makeItem({ name: "Body domain", assets: [asset] })] });
    expect(threatRisk(asset, threat, "average")).not.toBe(threatRisk(asset, threat, "max"));
    const document = readZipParts(generateReportDocx(project, "average")).get("word/document.xml")!;
    expect(document).toContain(cell("Body domain") + cell("Gateway") + cell("Firmware tamper") + cell("5") + cell("5") + cell(5));
    expect(document).toContain(cell("Attack feasibility method") + cell("max of the five metrics"));
  });

  it("exports the damage reference for the selected same-named source and identifies a deleted link", () => {
    const asset = makeAsset({ damageScenarios: ["one", "two"].map(id => makeDamage({ id, title: "Display timing" })) });
    const item = makeItem({ assets: [asset] });
    const project = withRecordRefs(makeProject({ items: [item] }));
    const event = newHazardousEvent({ title: "Service review", itemId: item.id, linkedDamageScenarioIds: ["two", "retired"] });
    project.functionalSafety = { ...functionalSafetyState(project), hazardousEvents: [event] };
    const labels = "DS-002 · Display timing, Missing damage scenario · retired";
    expect(documentOf(project)).toContain(cell("Assessment required") + cell(labels));
    expect(generateReport(project, "max")).toContain(`| Assessment required | ${labels} |`);
  });

  it("retains the exact safety goal for an unrated event and rejects a goal from another item", () => {
    const goal = { id: "sg-display", title: "Keep the service display legible", description: "", asil: "B" as const };
    const item = makeItem({ safetyGoals: [goal] });
    const other = makeItem({ safetyGoals: [{ ...goal, id: "sg-other-display" }] });
    const project = makeProject({ items: [item, other] });
    const event = newHazardousEvent({ itemId: item.id, safetyGoalId: goal.id });
    project.functionalSafety = { ...functionalSafetyState(project), hazardousEvents: [event] };
    const goalText = "Keep the service display legible · ASIL B · sg-display · Alignment pending";
    expect(documentOf(project)).toContain(cell("Not rated") + cell("pending") + cell(goalText));
    expect(generateReport(project, "max")).toContain(`| **Not rated** | pending | ${goalText} |`);
    Object.assign(event.classification, { severity: 0, exposure: 0, controllability: 0 });
    event.safetyGoalId = "sg-other-display";
    expect(documentOf(project)).toContain(cell("QM") + cell("pending") + cell("Goal missing from this item · sg-other-display"));
    expect(generateReport(project, "max")).toContain("| **QM** | pending | Goal missing from this item · sg-other-display |");
  });

  it("renders incomplete HARA classifications as not rated, never a placeholder QM verdict", () => {
    const project = richProject();
    const event = newHazardousEvent({ itemId: project.items[0].id, title: "Unintended braking" });
    expect(event.classification.severity).toBeNull();
    project.functionalSafety = { ...functionalSafetyState(project), hazardousEvents: [event] };
    let document = documentOf(project);
    expect(document).toContain(cell("Unintended braking") + cell("—") + cell("—") + cell("—") + cell("Not rated") + cell("pending") + cell("Assessment required") + cell("None linked"));
    expect(document).not.toContain("Snull");
    event.classification.severity = 2;
    document = documentOf(project);
    expect(document).toContain(cell("Unintended braking") + cell("S2") + cell("—") + cell("—") + cell("Not rated") + cell("pending") + cell("Assessment required") + cell("None linked"));
    expect(document).not.toContain("Snull");
    // Complete zero ratings are a real QM decision, not a placeholder.
    Object.assign(event.classification, { severity: 0, exposure: 0, controllability: 0 });
    document = documentOf(project);
    expect(document).toContain(cell("Unintended braking") + cell("S0") + cell("E0") + cell("C0") + cell("QM") + cell("pending") + cell("Not required") + cell("None linked"));
    // Complete non-QM ratings without a safety goal flag the missing goal.
    Object.assign(event.classification, { severity: 3, exposure: 4, controllability: 3, calculatedAsil: "D" });
    document = documentOf(project);
    expect(document).toContain(cell("Unintended braking") + cell("S3") + cell("E4") + cell("C3") + cell("ASIL D") + cell("pending") + cell("Missing") + cell("None linked"));
  });

  it("prints the HARA approval as draft once the safety baseline drifts", () => {
    const project = richProject();
    const event = newHazardousEvent({ itemId: project.items[0].id, title: "Unintended braking" });
    project.functionalSafety = {
      ...functionalSafetyState(project),
      status: "approved",
      baselineFingerprint: undefined,
      hazardousEvents: [event],
    };
    // Approved without any recorded baseline: currency cannot be proven, so the export
    // must not bless the safety content as approved.
    expect(documentOf(project)).toContain('<w:t xml:space="preserve">draft (safety baseline changed)</w:t>');
    project.functionalSafety!.baselineFingerprint = safetyFingerprint(project);
    expect(documentOf(project)).toContain('<w:t xml:space="preserve">approved</w:t>');
    event.title = "Unintended braking at speed";
    const document = documentOf(project);
    expect(document).toContain('<w:t xml:space="preserve">draft (safety baseline changed)</w:t>');
    expect(document).not.toContain('<w:t xml:space="preserve">approved</w:t>');
  });
});

describe("Annex G adaptation table in the Methodology section", () => {
  it("appears in both exports only for attackPotential analyses", () => {
    const base = richProject();
    const ap = { ...base, feasibilityMethod: "attackPotential" as const };
    const avg = { ...base, feasibilityMethod: "average" as const };
    expect(generateReport(ap, "max")).toContain("Attack-potential method (Annex G adaptation)");
    expect(generateReport(ap, "max")).toContain("not the standard's exact tables");
    expect(generateReport(avg, "max")).not.toContain("Annex G adaptation");
    expect(documentOf(ap)).toContain("Attack-potential method (Annex G adaptation)");
    expect(documentOf(avg)).not.toContain("Annex G adaptation");
  });
});
