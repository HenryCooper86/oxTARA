// Static render of the dashboard with a mocked store — enough to pin the two file-exchange
// affordances (header Import, per-card Export) and their accessible names.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Dashboard } from "./Dashboard";
import { projectMeta } from "../lib/engine";
import { FEAS, IMPACT, makeAsset, makeAttackPath, makeControl, makeDamage, makeItem, makeProject, makeThreat } from "../lib/__fixtures__/project";
import { DEFAULT_RISK_MODEL } from "../lib/risk-model";
import type { ProjectMeta } from "../lib/types";

type Listing = "ready" | "partial" | "unavailable" | "loading";
const holder = vi.hoisted(() => ({ projects: [] as ProjectMeta[], status: "ready" as Listing, recoveries: [] as string[] }));
beforeEach(() => {
  holder.status = "ready";
  holder.recoveries = [];
  holder.projects = [{ id: "prj-1", name: "Gateway TARA", updatedAt: "2026-09-07T00:00:00Z", itemCount: 1, description: "", vehicleType: "Passenger car" }];
});

vi.mock("../lib/store-context", () => ({
  useApp: () => ({
    projects: holder.projects, projectListStatus: holder.status, projectListWarnings: [], projectRecoveries: holder.recoveries,
    current: null,
    feasibilityMethod: "max",
    createProject: async () => null,
    openProject: async () => {},
    deleteProject: async () => true,
    mutateProject: () => {},
    setView: () => {},
    toast: () => {},
    loadProject: async () => null,
    importProject: async () => null,
  }),
}));

describe("Dashboard file exchange controls", () => {
  it("renders the Import button and a labelled Export action on each project card", () => {
    const html = renderToStaticMarkup(<Dashboard />);
    expect(html).toContain("Import project…");
    expect(html).toContain('aria-label="Export Gateway TARA"');
    expect(html).toContain('aria-label="Move Gateway TARA to Trash"');
    expect(html).toContain('aria-label="Open Trash"');
  });
});

describe("Project portfolio", () => {
  it.each(["unavailable", "partial", "loading"] as const)("reserves first-use instructions for a confirmed empty portfolio (%s)", status => {
    holder.projects = [];
    holder.status = status;
    const html = renderToStaticMarkup(<Dashboard />);
    expect(html).not.toContain("Start your first analysis");
    expect(html).not.toContain("No matching analyses");
    if (status !== "loading") expect(html).toContain("Retry loading analyses");
  });

  it("keeps recovery details accessible beside the current portfolio", () => {
    holder.recoveries = ["Recovered Gateway TARA from its last valid backup."];
    const html = renderToStaticMarkup(<Dashboard />);
    expect(html).toContain(holder.recoveries[0]);
    expect(html).toContain("Mark recovery reviewed");
    expect(html).toContain('aria-label="Open Gateway TARA"');
  });

  it("offers record-level actions only for known outstanding work", () => {
    expect(renderToStaticMarkup(<Dashboard />)).not.toContain("Review next decision");
    Object.assign(holder.projects[0], { pendingDecisionCount: 2, unassessedThreatCount: 1 });
    const html = renderToStaticMarkup(<Dashboard />);
    expect(html).toContain('aria-label="Review next decision (2 pending) in Gateway TARA"');
    expect(html).toContain('aria-label="Review incomplete assessment (1 threat) in Gateway TARA"');
    Object.assign(holder.projects[0], { pendingDecisionCount: 0, unassessedThreatCount: 0 });
    const complete = renderToStaticMarkup(<Dashboard />);
    expect(complete).not.toContain("Review incomplete assessment");
    expect(complete).not.toContain("Review next decision");
  });
  it("presents named project list entries with independent open, export and delete actions", () => {
    const html = renderToStaticMarkup(<Dashboard />);
    expect(html).toContain('<ul class="project-list" aria-label="Your analyses">');
    expect(html).toContain('aria-labelledby="project-prj-1"');
    expect(html).toContain('aria-label="Open Gateway TARA"');
    expect(html).toContain('aria-label="Export Gateway TARA"');
    expect(html).toContain('aria-label="Move Gateway TARA to Trash"');
  });

  it("does not present missing readiness metadata as measured zero progress", () => {
    const html = renderToStaticMarkup(<Dashboard />);
    expect(html).toContain("Not calculated");
    expect(html).not.toContain('aria-valuenow="0"');
    expect(html).toContain("Some counts are not calculated");
    expect(html).toContain('aria-label="Search analyses"');
    expect(html).toContain('aria-label="Show analyses"');
  });

  it("labels training rows and explains that portfolio totals exclude them", () => {
    holder.projects = [{ ...projectMeta(coveredProject(), "max"), trainingExample: { id: "gateway", version: 1 } }];
    const html = renderToStaticMarkup(<Dashboard />);
    expect(html).toContain("Training example · Synthetic data");
    expect(html).toContain("Training examples are excluded from these totals");
    expect(html).not.toContain('aria-label="Needs attention"');
  });

  it("surfaces pending decisions above the portfolio without claiming risk acceptance", () => {
    holder.projects = [projectMeta(coveredProject(), "max")];
    const html = renderToStaticMarkup(<Dashboard />);
    expect(html).toContain('aria-label="Needs attention"');
    expect(html).toContain("6 treatment decisions remaining");
    expect(html.indexOf('aria-label="Needs attention"')).toBeLessThan(html.indexOf('aria-label="Your analyses"'));
    expect(html).not.toContain("Within threshold");
  });
});

function coveredProject() {
  return makeProject({
    controls: [makeControl({ id: "control", status: "proposed" })],
    items: [makeItem({ description: "Vehicle gateway", assets: [makeAsset({
      damageScenarios: [makeDamage({ impact: IMPACT(3) })],
      threatScenarios: [makeThreat({ controlLinks: [{ controlId: "control" }],
        attackPaths: Array.from({ length: 6 }, (_, i) => makeAttackPath({ id: `path-${i}`, feasibility: FEAS(3) })),
      })],
    })] })],
  });
}

describe("Dashboard risk status", () => {
  it("shows a saved decision without a residual result when initial risk is within threshold", () => {
    const project = coveredProject();
    project.riskModel = { ...DEFAULT_RISK_MODEL, acceptableMax: 3 };
    project.items[0].assets[0].threatScenarios[0].attackPaths[0].treatment = { option: "retain", rationale: "Review after bench validation" };
    holder.projects = [projectMeta(project, "max")];
    const html = renderToStaticMarkup(<Dashboard />);
    expect(html).toContain("1 recorded decision without a residual risk result");
    expect(html).not.toContain("Within threshold");
    expect(holder.projects[0].pendingDecisionCount).toBe(0);
  });
  it("surfaces incomplete damage even when every path has a rated source", () => {
    const project = coveredProject();
    const asset = project.items[0].assets[0];
    asset.damageScenarios[0].impact = IMPACT(0);
    for (const path of asset.threatScenarios[0].attackPaths) path.damageScenarioId = asset.damageScenarios[0].id;
    asset.damageScenarios.push(makeDamage({ impact: { ...IMPACT(0), privacy: null, financial: null } }));
    const meta = projectMeta(project, "max");
    expect(meta).toMatchObject({ incompleteDamageCount: 1, unassessedThreatCount: 0, pendingDecisionCount: 0 });
    holder.projects = [meta];
    const html = renderToStaticMarkup(<Dashboard />);
    expect(html).toContain("1 damage scenario with incomplete impact ratings");
    expect(html).toContain("Review impact ratings (1 scenario)");
    expect(html).not.toContain("Within threshold");
  });

  it("shows six decisions needed even when every medium risk has a proposed control", () => {
    const meta = projectMeta(coveredProject(), "max");
    expect(meta).toMatchObject({ openTreatmentCount: 0, pendingDecisionCount: 6, aboveThresholdPathCount: 6 });
    holder.projects = [meta];
    const html = renderToStaticMarkup(<Dashboard />);
    expect(html).toContain("6 decisions needed");
    expect(html).not.toContain("Within threshold");
  });

  it("does not equate recorded decisions with initial risks falling below threshold", () => {
    const project = coveredProject();
    for (const path of project.items[0].assets[0].threatScenarios[0].attackPaths) {
      path.treatment = { option: "reduce", rationale: "Implement gateway controls" };
    }
    holder.projects = [projectMeta(project, "max")];
    expect(holder.projects[0]).toMatchObject({ pendingDecisionCount: 0, aboveThresholdPathCount: 6 });
    const html = renderToStaticMarkup(<Dashboard />);
    expect(html).toContain("6 above threshold");
    expect(html).not.toContain("Within threshold");
  });

  it("uses the project's acceptance threshold rather than treating all medium risks as open", () => {
    const project = coveredProject();
    project.riskModel = { ...DEFAULT_RISK_MODEL, acceptableMax: 3 };
    holder.projects = [projectMeta(project, "max")];
    expect(holder.projects[0]).toMatchObject({ pendingDecisionCount: 0, aboveThresholdPathCount: 0 });
    expect(renderToStaticMarkup(<Dashboard />)).toContain("Within threshold");
  });

  it("never gives an all-clear when metadata is missing", () => {
    holder.projects[0].threatCount = 1;
    expect(renderToStaticMarkup(<Dashboard />)).not.toContain("Within threshold");
  });
});

describe("First-use choices", () => {
  it("offers practice and a real assessment before asking users to interpret the workflow", () => {
    holder.projects = [];
    const html = renderToStaticMarkup(<Dashboard />);
    expect(html).toContain("Learn with an example");
    expect(html).toContain("Start my own assessment");
    expect(html.indexOf("Learn with an example")).toBeLessThan(html.indexOf('class="workspace-steps"'));
    expect(html.match(/Learn with an example/g)).toHaveLength(1);
  });
});
