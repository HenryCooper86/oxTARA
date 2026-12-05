import { describe, expect, it } from "vitest";
import { generateJiraCsvExport, generateReqIfExport } from "./alm-export";
import { parseCsv } from "./csv";
import { newProject } from "./engine";
import { populateGatewayTraining } from "./training-example";

const sampleProject = () => populateGatewayTraining(newProject({ name: "Gateway Sample" }));

describe("ALM exports (ReqIF 1.2 & Jira CSV)", () => {
  it("generates a well-formed ReqIF 1.2 XML document with goals, controls, threats and traceability relations", () => {
    const project = sampleProject();
    const xml = generateReqIfExport(project, "average", "2026-12-05T10:00:00Z");
    expect(xml).toContain('xmlns="http://www.omg.org/spec/ReqIF/20110401/reqif.xsd"');
    expect(xml).toContain("<REQ-IF-TOOL-ID>oxTARA</REQ-IF-TOOL-ID>");
    expect(xml).toContain("ThreatScenario");
    expect(xml).toContain("CybersecurityControl");
    expect(xml).toContain('LONG-NAME="mitigated-by"');
    expect(xml).toContain("<SPEC-OBJECTS>");
    expect(xml).toContain("<SPEC-RELATIONS>");
    expect(xml).toContain("<SPEC-HIERARCHY");
  });

  it("generates a Jira-importable CSV with formula-injection neutralization and open priority items", () => {
    const project = sampleProject();
    project.controls = [
      { id: "ctl_evil", title: "=CMD('calc')", status: "proposed", owner: "+attacker" },
      { id: "ctl_done", title: "Already verified", status: "verified", owner: "qa" },
    ];
    const csv = generateJiraCsvExport(project, "average");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const rows = parseCsv(csv);
    expect(rows[0]).toEqual(["External ID", "Issue Type", "Summary", "Priority", "Labels", "Component", "Assignee", "Description"]);
    // Verified controls are omitted from actionable Jira tasks
    expect(rows.some((r) => r[2].includes("Already verified"))).toBe(false);
    // Formula-prefixed cells are neutralized with a leading apostrophe
    const controlRow = rows.find((r) => r[2].includes("=CMD('calc')"));
    expect(controlRow).toBeDefined();
    expect(controlRow![6]).toBe("'+attacker");
    // Priority risk rows are emitted with Jira priorities
    expect(rows.some((r) => r[1] === "Risk")).toBe(true);
  });
});
