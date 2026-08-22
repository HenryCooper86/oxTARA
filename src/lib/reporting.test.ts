import { describe, expect, it } from "vitest";
import {
  deterministicNarrative, priorityRisks, reportClaims, reportFingerprint,
  reportReadiness, reportStudioState,
} from "./reporting";
import { FEAS, IMPACT, makeAsset, makeAttackPath, makeDamage, makeItem, makeProject, makeThreat } from "./__fixtures__/project";

/** A project that should clear the basic publication gates. */
function completeProject() {
  return makeProject({
    items: [makeItem({
      assets: [makeAsset({
        name: "Central Gateway",
        damageScenarios: [makeDamage({ impact: IMPACT(4) })],
        threatScenarios: [makeThreat({
          title: "Firmware tampering",
          attackPaths: [makeAttackPath({ feasibility: FEAS(5) })],
          mitigations: ["Secure boot with rollback protection"],
        })],
      })],
    })],
  });
}

describe("reportStudioState", () => {
  it("initializes lazily and starts in draft", () => {
    expect(reportStudioState(makeProject()).status).toBe("draft");
  });

  it("does not mutate a project that has no reportStudio field", () => {
    const project = makeProject();
    reportStudioState(project);
    expect(project.reportStudio).toBeUndefined();
  });
});

describe("reportFingerprint", () => {
  it("is stable across repeated calls", () => {
    const project = completeProject();
    expect(reportFingerprint(project, "max")).toBe(reportFingerprint(project, "max"));
  });

  it("changes when the analysis content changes", () => {
    const project = completeProject();
    const before = reportFingerprint(project, "max");
    project.items[0].assets[0].name = "Renamed gateway";
    expect(reportFingerprint(project, "max")).not.toBe(before);
  });

  it("is unaffected by the updatedAt timestamp", () => {
    const project = completeProject();
    const before = reportFingerprint(project, "max");
    project.updatedAt = new Date(Date.now() + 60_000).toISOString();
    expect(reportFingerprint(project, "max")).toBe(before);
  });
});

describe("reportReadiness", () => {
  it("blocks scope when the project has no items", () => {
    const checks = reportReadiness(makeProject({ items: [] })).checks;
    expect(checks.find((check) => check.id === "scope")?.state).toBe("blocking");
  });

  it("blocks scope when the project has no description", () => {
    const project = completeProject();
    project.description = "";
    expect(reportReadiness(project).checks.find((check) => check.id === "scope")?.state).toBe("blocking");
  });

  it("passes asset coverage once an asset exists", () => {
    expect(reportReadiness(completeProject()).checks.find((check) => check.id === "assets")?.state).toBe("passed");
  });

  it("blocks asset coverage for a project with no assets", () => {
    const project = makeProject({ items: [makeItem({ assets: [] })] });
    expect(reportReadiness(project).checks.find((check) => check.id === "assets")?.state).toBe("blocking");
  });

  it("gives every check a stable id, a label and a valid state", () => {
    for (const check of reportReadiness(completeProject()).checks) {
      expect(check.id).toBeTruthy();
      expect(check.label).toBeTruthy();
      // Correction 2: the check-state vocabulary is "passed" | "warning" | "blocking" — no "advisory".
      expect(["passed", "warning", "blocking"]).toContain(check.state);
    }
  });

  it("attaches source references to each check so claims stay traceable", () => {
    const scope = reportReadiness(completeProject()).checks.find((check) => check.id === "scope");
    expect(scope?.sourceRefs.length).toBeGreaterThan(0);
  });
});

// Correction 1: priorityRisks emits one row per threat scenario across the whole
// project and encodes priority in `treatmentState`, rather than filtering by risk
// level. These tests replace the brief's "is empty when every threat is acceptable"
// / "surfaces high and critical threats" pair, which would fail against the real
// behavior (a low-risk project still yields one "acceptable" row, not []).
describe("priorityRisks", () => {
  it("returns a row per threat and marks a low-risk one acceptable", () => {
    const project = makeProject({
      items: [makeItem({
        assets: [makeAsset({
          damageScenarios: [makeDamage({ impact: IMPACT(0) })],
          threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(1) })] })],
        })],
      })],
    });
    const rows = priorityRisks(project);
    expect(rows).toHaveLength(1);
    expect(rows[0].treatmentState).toBe("acceptable");
    expect(rows.filter((row) => row.risk >= 4)).toEqual([]);
  });

  it("marks an unmitigated high risk as a treatment gap", () => {
    const project = completeProject();
    project.items[0].assets[0].threatScenarios[0].mitigations = [];
    const gap = priorityRisks(project).find((row) => row.risk >= 4);
    expect(gap?.treatmentState).toBe("gap");
  });

  it("marks a mitigated high risk as covered", () => {
    const covered = priorityRisks(completeProject()).find((row) => row.risk >= 4);
    expect(covered?.treatmentState).toBe("covered");
    expect(covered?.threatTitle).toBe("Firmware tampering");
  });
});

describe("reportClaims", () => {
  it("returns claims with unique ids", () => {
    const ids = reportClaims(completeProject()).map((claim) => claim.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("gives every claim a non-empty statement", () => {
    for (const claim of reportClaims(completeProject())) {
      expect(claim.statement.trim().length).toBeGreaterThan(0);
    }
  });

  it("is deterministic for the same project", () => {
    const project = completeProject();
    expect(reportClaims(project)).toEqual(reportClaims(project));
  });
});

describe("deterministicNarrative", () => {
  it("produces a non-empty narrative for every audience", () => {
    const project = completeProject();
    for (const audience of ["executive", "engineering", "audit", "supplier"] as const) {
      expect(deterministicNarrative(project, audience).trim().length).toBeGreaterThan(0);
    }
  });

  it("is deterministic — the same project yields identical text", () => {
    const project = completeProject();
    expect(deterministicNarrative(project, "engineering")).toBe(deterministicNarrative(project, "engineering"));
  });

  it("differentiates audiences", () => {
    const project = completeProject();
    expect(deterministicNarrative(project, "executive")).not.toBe(deterministicNarrative(project, "engineering"));
  });
});
