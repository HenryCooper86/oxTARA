import { describe, expect, it } from "vitest";
import { materializeArchitectureThreat, refreshArchitectureThreat, syncArchitectureThreat } from "./architecture-threats";
import type { GeneratedThreat } from "./dfd";
import { FEAS, makeAsset, makeAttackPath, makeItem, makeMitigation, makeProject } from "./__fixtures__/project";
import { mitigationsFromTitles } from "./mitigations";

const GENERATED: GeneratedThreat = {
  id: "1.1.0:AUTO-T-001:flow:fl_1",
  ruleId: "AUTO-T-001",
  rulePackId: "tara-automotive-dfd",
  rulePackVersion: "1.1.0",
  stride: "tampering",
  title: "Tampering with CAN in transit to Gateway",
  description: "Current generated description",
  priority: "high",
  attackMethod: "Inject modified CAN frames",
  recommendation: "Protect message integrity and freshness.",
  feasibility: FEAS(4),
  interaction: { sourceId: "el_ext", targetId: "el_gateway", flowId: "fl_1", label: "Tool → Gateway · CAN" },
};

describe("materializeArchitectureThreat", () => {
  it("stamps current deterministic provenance on the editable threat", () => {
    const threat = materializeArchitectureThreat(GENERATED);
    expect(threat.architectureSource).toEqual({
      generatedThreatId: GENERATED.id,
      ruleId: GENERATED.ruleId,
      rulePackId: GENERATED.rulePackId,
      rulePackVersion: GENERATED.rulePackVersion,
      flowId: GENERATED.interaction.flowId,
      elementIds: ["el_ext", "el_gateway"],
    });
    expect(threat.attackPaths[0].feasibility).toEqual(FEAS(4));
  });
});

describe("refreshArchitectureThreat", () => {
  it("updates generated fields while preserving engineer decisions and record identity", () => {
    const existing = materializeArchitectureThreat({ ...GENERATED, rulePackVersion: "1.0.0", id: "1.0.0:AUTO-T-001:flow:fl_1", title: "Old title", feasibility: FEAS(1) });
    existing.status = "mitigated";
    existing.justification = "Reviewed by the gateway owner.";
    existing.mitigations = mitigationsFromTitles(["Engineer-authored gateway control"]);
    existing.attackPaths[0] = {
      ...existing.attackPaths[0],
      damageScenarioId: "dmg_1",
      treatment: { option: "retain", rationale: "Accepted by the security board." },
    };
    const originalId = existing.id;
    const originalPathId = existing.attackPaths[0].id;

    const refreshed = refreshArchitectureThreat(existing, [], GENERATED);

    expect(refreshed.id).toBe(originalId);
    expect(refreshed.status).toBe("mitigated");
    expect(refreshed.justification).toBe("Reviewed by the gateway owner.");
    expect(refreshed.title).toBe(GENERATED.title);
    expect(refreshed.description).toBe(GENERATED.description);
    expect(refreshed.architectureSource?.rulePackVersion).toBe("1.1.0");
    expect(refreshed.architectureSource?.generatedThreatId).toBe(GENERATED.id);
    expect(refreshed.attackPaths[0].id).toBe(originalPathId);
    expect(refreshed.attackPaths[0].damageScenarioId).toBe("dmg_1");
    expect(refreshed.attackPaths[0].treatment).toEqual({ option: "retain", rationale: "Accepted by the security board." });
    expect(refreshed.attackPaths[0].feasibility).toEqual(FEAS(4));
    expect(refreshed.mitigations.map((m) => m.title)).toEqual(["Engineer-authored gateway control", GENERATED.recommendation]);
  });

  it("merges duplicate evidence and preserves a conflicting treatment as an extra path", () => {
    const primary = materializeArchitectureThreat({ ...GENERATED, rulePackVersion: "1.0.0", id: "1.0.0:AUTO-T-001:flow:fl_1" });
    primary.justification = "Primary review note";
    primary.mitigations = mitigationsFromTitles(["Primary mitigation"]);
    primary.attackPaths[0].treatment = { option: "retain", rationale: "Primary decision" };

    const duplicate = materializeArchitectureThreat(GENERATED);
    duplicate.justification = "Duplicate review note";
    duplicate.mitigations = mitigationsFromTitles(["Duplicate mitigation"]);
    duplicate.attackPaths[0].treatment = { option: "reduce", rationale: "Conflicting decision" };
    duplicate.attackPaths.push(makeAttackPath({ title: "Engineer-added validation path" }));

    const refreshed = refreshArchitectureThreat(primary, [duplicate], GENERATED);

    expect(refreshed.justification).toBe("Primary review note\n\nDuplicate review note");
    expect(refreshed.mitigations.map((m) => m.title)).toEqual(["Primary mitigation", "Duplicate mitigation", GENERATED.recommendation]);
    expect(refreshed.attackPaths.map((path) => path.id)).toEqual([
      primary.attackPaths[0].id,
      duplicate.attackPaths[1].id,
      duplicate.attackPaths[0].id,
    ]);
    expect(refreshed.attackPaths[2].treatment?.option).toBe("reduce");
  });

  // Consolidation keeps one canonical path and drops the duplicates' equivalent ones, but
  // it keeps every duplicate's mitigations -- so a merged record could carry a link to a
  // path that no longer exists on the threat it now belongs to.
  it("drops mitigation links to attack paths the consolidation removed", () => {
    const primary = materializeArchitectureThreat({ ...GENERATED, rulePackVersion: "1.0.0", id: "1.0.0:AUTO-T-001:flow:fl_1" });
    primary.mitigations = [makeMitigation({ id: "mit-primary", title: "Primary mitigation", attackPathIds: [primary.attackPaths[0].id] })];
    const duplicate = materializeArchitectureThreat(GENERATED);
    duplicate.mitigations = [makeMitigation({ id: "mit-duplicate", title: "Duplicate mitigation", attackPathIds: [duplicate.attackPaths[0].id] })];

    const refreshed = refreshArchitectureThreat(primary, [duplicate], GENERATED);

    expect(refreshed.attackPaths.map((path) => path.id)).toEqual([primary.attackPaths[0].id]);
    expect(refreshed.mitigations.find((m) => m.id === "mit-primary")?.attackPathIds).toEqual([primary.attackPaths[0].id]);
    expect(refreshed.mitigations.find((m) => m.id === "mit-duplicate")?.attackPathIds).toBeUndefined();
  });
});

describe("syncArchitectureThreat", () => {
  it("inserts once and treats a second sync as already current", () => {
    const asset = makeAsset();
    const project = makeProject({ items: [makeItem({ id: "itm_1", assets: [asset] })] });
    expect(syncArchitectureThreat(project, GENERATED, { itemId: "itm_1", assetId: asset.id })).toEqual({ kind: "inserted", count: 1 });
    expect(syncArchitectureThreat(project, GENERATED, { itemId: "itm_1", assetId: asset.id })).toEqual({ kind: "current", count: 1 });
    expect(asset.threatScenarios).toHaveLength(1);
  });

  it("updates a stale import in place instead of appending a second threat", () => {
    const stale = materializeArchitectureThreat({ ...GENERATED, rulePackVersion: "1.0.0", id: "1.0.0:AUTO-T-001:flow:fl_1", feasibility: FEAS(1) });
    const asset = makeAsset({ threatScenarios: [stale] });
    const project = makeProject({ items: [makeItem({ assets: [asset] })] });
    const originalId = stale.id;

    expect(syncArchitectureThreat(project, GENERATED)).toEqual({ kind: "updated", count: 1 });
    expect(asset.threatScenarios).toHaveLength(1);
    expect(asset.threatScenarios[0].id).toBe(originalId);
    expect(asset.threatScenarios[0].architectureSource?.rulePackVersion).toBe("1.1.0");
    expect(asset.threatScenarios[0].attackPaths[0].feasibility).toEqual(FEAS(4));
  });

  it("collapses duplicate old/current imports to one threat record", () => {
    const stale = materializeArchitectureThreat({ ...GENERATED, rulePackVersion: "1.0.0", id: "1.0.0:AUTO-T-001:flow:fl_1" });
    const current = materializeArchitectureThreat(GENERATED);
    const staleAsset = makeAsset({ threatScenarios: [stale] });
    const currentAsset = makeAsset({ threatScenarios: [current] });
    const project = makeProject({ items: [makeItem({ assets: [staleAsset, currentAsset] })] });

    expect(syncArchitectureThreat(project, GENERATED)).toEqual({ kind: "consolidated", count: 2 });
    expect(project.items.flatMap((item) => item.assets.flatMap((asset) => asset.threatScenarios))).toHaveLength(1);
    expect(staleAsset.threatScenarios).toHaveLength(0);
    expect(currentAsset.threatScenarios).toHaveLength(1);
    expect(currentAsset.threatScenarios[0].architectureSource?.rulePackVersion).toBe("1.1.0");
  });

  it("keeps the most engineer-enriched duplicate as the surviving record", () => {
    const reviewedStale = materializeArchitectureThreat({ ...GENERATED, rulePackVersion: "1.0.0", id: "1.0.0:AUTO-T-001:flow:fl_1" });
    reviewedStale.status = "mitigated";
    reviewedStale.justification = "Reviewed and closed by the gateway owner.";
    reviewedStale.attackPaths[0].treatment = { option: "reduce", rationale: "Message authentication implemented." };
    const untouchedCurrent = materializeArchitectureThreat(GENERATED);
    const reviewedAsset = makeAsset({ threatScenarios: [reviewedStale] });
    const currentAsset = makeAsset({ threatScenarios: [untouchedCurrent] });
    const project = makeProject({ items: [makeItem({ assets: [reviewedAsset, currentAsset] })] });

    expect(syncArchitectureThreat(project, GENERATED)).toEqual({ kind: "consolidated", count: 2 });
    expect(reviewedAsset.threatScenarios).toHaveLength(1);
    expect(currentAsset.threatScenarios).toHaveLength(0);
    expect(reviewedAsset.threatScenarios[0].id).toBe(reviewedStale.id);
    expect(reviewedAsset.threatScenarios[0].status).toBe("mitigated");
    expect(reviewedAsset.threatScenarios[0].attackPaths[0].treatment?.option).toBe("reduce");
    expect(reviewedAsset.threatScenarios[0].architectureSource?.rulePackVersion).toBe("1.1.0");
  });
});
