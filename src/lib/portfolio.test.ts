import { describe, expect, it } from "vitest";
import { newProject, projectMeta } from "./engine";
import { populateGatewayTraining } from "./training-example";
import type { ProjectMeta } from "./types";
import { filterPortfolio, portfolioSummary, countLabel, projectStatus, type AttentionReason } from "./portfolio";

const complete = (overrides: Partial<ProjectMeta> = {}): ProjectMeta => ({
  id: "real", name: "Gateway", description: "Diagnostic routing", vehicleType: "Passenger car",
  updatedAt: "2026-11-17", itemCount: 1, assetCount: 2, threatCount: 3, attackPathCount: 4,
  highRiskCount: 0, criticalRiskCount: 0, pendingDecisionCount: 0,
  incompleteDamageCount: 0, unassessedThreatCount: 0, aboveThresholdPathCount: 0, residualAboveThresholdCount: 0, unresolvedResidualCount: 0, ...overrides,
});

describe("Portfolio clarity", () => {
  it("carries the training marker and excludes synthetic risks from assessment totals", () => {
    const training = projectMeta(populateGatewayTraining(newProject({ name: "Example" })), "max");
    expect(training.trainingExample).toEqual({ id: "gateway", version: 1 });
    const result = portfolioSummary([complete(), training]);
    expect(result.assessments).toBe(1);
    expect(result.training).toBe(1);
    expect(countLabel(result.priority)).toBe("0");
    expect(countLabel(result.assets)).toBe("2");
    expect(portfolioSummary([training]).assessments).toBe(0);
    expect(countLabel(portfolioSummary([]).priority)).toBe("0");
  });

  it("distinguishes unavailable counts, known subtotals and actual zeros", () => {
    const unknown = complete({ assetCount: undefined, criticalRiskCount: undefined });
    const summary = portfolioSummary([unknown]);
    expect(countLabel(summary.assets)).toBe("Not calculated");
    expect(countLabel(summary.priority)).toBe("At least 0");
    expect(countLabel(portfolioSummary([complete(), unknown]).assets)).toBe("At least 2");
    expect(countLabel(portfolioSummary([complete()]).priority)).toBe("0");
    expect(summary.incomplete).toBe(1);
    expect(projectStatus(unknown).label).toBe("Open to review");
    expect(projectStatus(complete({ threatCount: undefined })).label).toBe("Open to review");
    for (const invalid of [NaN, Infinity, -1, 1.5]) {
      expect(countLabel(portfolioSummary([complete({ assetCount: invalid })]).assets)).toBe("Not calculated");
    }
  });

  it("includes unassessed work and unknown summaries in attention without including practice", () => {
    const unassessed = complete({ id: "unassessed", unassessedThreatCount: 2 });
    const unknown = complete({ id: "unknown", pendingDecisionCount: undefined });
    const practice = complete({ id: "practice", highRiskCount: 9, trainingExample: { id: "gateway", version: 1 } });
    const all = [complete(), unassessed, unknown, practice];
    expect(countLabel(portfolioSummary(all).unassessed)).toBe("2");
    expect(filterPortfolio(all, "", "attention").map(p => p.id)).toEqual(["unassessed", "unknown"]);
    expect(projectStatus(complete()).label).toBe("Within threshold");
  });

  it("keeps incomplete damage in the attention list and excludes practice damage from totals", () => {
    const partial = complete({ id: "partial", incompleteDamageCount: 2 });
    const practice = complete({ id: "practice", incompleteDamageCount: 4, trainingExample: { id: "gateway", version: 1 } });
    const unknown = complete({ id: "unknown", incompleteDamageCount: undefined });
    const projects = [complete(), partial, practice, unknown];
    expect(filterPortfolio(projects, "", "attention").map(p => p.id)).toEqual(["partial", "unknown"]);
    expect(countLabel(portfolioSummary(projects).impacts)).toBe("At least 2");
    expect(projectStatus(unknown).label).toBe("Open to review");
  });

  it("combines case-insensitive search and type filters without mutating or reordering records", () => {
    const training = complete({ id: "practice", trainingExample: { id: "gateway", version: 1 } });
    const all = [complete(), training];
    const before = structuredClone(all);
    expect(filterPortfolio(all, "  DIAGNOSTIC ", "assessments").map(p => p.id)).toEqual(["real"]);
    expect(filterPortfolio(all, "passenger", "training").map(p => p.id)).toEqual(["practice"]);
    expect(filterPortfolio(all, "gateway", "all")).toHaveLength(2);
    expect(filterPortfolio(all, "missing", "all")).toEqual([]);
    expect(all).toEqual(before);
  });

  it("matches the specific reason for review across assessments and excludes practice counts", () => {
    const reasons: [AttentionReason, Partial<ProjectMeta>][] = [
      ["priority", { highRiskCount: 1 }], ["priority", { criticalRiskCount: 1 }],
      ["initial", { aboveThresholdPathCount: 1 }], ["treatment", { pendingDecisionCount: 1 }],
      ["residual", { residualAboveThresholdCount: 1 }], ["residual-review", { unresolvedResidualCount: 1 }], ["unassessed", { unassessedThreatCount: 1 }],
      ["impacts", { incompleteDamageCount: 1 }], ["incomplete", { incompleteDamageCount: undefined }],
    ];
    for (const [reason, counts] of reasons) {
      const match = complete({ id: "gateway", ...counts });
      const different = complete({ id: "other", name: "Display", ...counts });
      const training = { ...match, id: "practice", trainingExample: { id: "gateway" as const, version: 1 as const } };
      const projects = [complete(), match, different, training];
      expect(filterPortfolio(projects, "Gateway", reason)).toEqual([match]);
      expect(filterPortfolio(projects, "", reason)).toEqual([match, different]);
      const total = portfolioSummary(projects)[reason];
      expect(typeof total === "number" ? total : total.value).toBe(2);
    }
  });
});
