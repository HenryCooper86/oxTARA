import { describe, expect, it } from "vitest";
import { architectureProvenanceLabel, architectureProvenanceTarget, materializeArchitectureThreat, refreshArchitectureThreat, syncArchitectureThreat } from "./architecture-threats";
import type { GeneratedThreat } from "./dfd";
import { FEAS, makeAsset, makeAttackPath, makeItem, makeProject } from "./__fixtures__/project";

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
    expect(threat.pendingControlTitles).toEqual([GENERATED.recommendation]);
    expect(threat.controlLinks).toEqual([]);
  });
});

describe("refreshArchitectureThreat", () => {
  it("updates generated fields while preserving engineer decisions and record identity", () => {
    const existing = materializeArchitectureThreat({ ...GENERATED, rulePackVersion: "1.0.0", id: "1.0.0:AUTO-T-001:flow:fl_1", title: "Old title", feasibility: FEAS(1) });
    existing.status = "mitigated";
    existing.justification = "Reviewed by the gateway owner.";
    existing.controlLinks = [{ controlId: "ctl-engineer" }];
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
    // The engineer's own link survives the refresh, and the current recommendation is staged
    // (not linked directly -- refreshArchitectureThreat doesn't hold the project registry).
    expect(refreshed.controlLinks).toEqual([{ controlId: "ctl-engineer" }]);
    expect(refreshed.pendingControlTitles).toEqual([GENERATED.recommendation]);
  });

  // The CURRENT recommendation is staged, not whatever an older run already staged -- a
  // rule-pack update that reworded its recommendation must not leave the stale wording as
  // the only thing offered for linking.
  it("stages the current recommendation even when it differs from what was previously staged", () => {
    const existing = materializeArchitectureThreat({ ...GENERATED, rulePackVersion: "1.0.0", id: "1.0.0:AUTO-T-001:flow:fl_1" });
    existing.pendingControlTitles = ["An old, now-superseded recommendation"];
    const updatedGenerated: GeneratedThreat = { ...GENERATED, recommendation: "Updated recommendation text." };

    const refreshed = refreshArchitectureThreat(existing, [], updatedGenerated);

    expect(refreshed.pendingControlTitles).toEqual(["An old, now-superseded recommendation", "Updated recommendation text."]);
  });

  it("merges duplicate evidence and preserves a conflicting treatment as an extra path", () => {
    const primary = materializeArchitectureThreat({ ...GENERATED, rulePackVersion: "1.0.0", id: "1.0.0:AUTO-T-001:flow:fl_1" });
    primary.justification = "Primary review note";
    primary.controlLinks = [{ controlId: "ctl-primary" }];
    primary.attackPaths[0].treatment = { option: "retain", rationale: "Primary decision" };

    const duplicate = materializeArchitectureThreat(GENERATED);
    duplicate.justification = "Duplicate review note";
    duplicate.controlLinks = [{ controlId: "ctl-duplicate" }];
    duplicate.attackPaths[0].treatment = { option: "reduce", rationale: "Conflicting decision" };
    duplicate.attackPaths.push(makeAttackPath({ title: "Engineer-added validation path" }));

    const refreshed = refreshArchitectureThreat(primary, [duplicate], GENERATED);

    expect(refreshed.justification).toBe("Primary review note\n\nDuplicate review note");
    // First link per control, in threat order (primary's list, then each duplicate's).
    expect(refreshed.controlLinks).toEqual([{ controlId: "ctl-primary" }, { controlId: "ctl-duplicate" }]);
    expect(refreshed.pendingControlTitles).toEqual([GENERATED.recommendation]);
    expect(refreshed.attackPaths.map((path) => path.id)).toEqual([
      primary.attackPaths[0].id,
      duplicate.attackPaths[1].id,
      duplicate.attackPaths[0].id,
    ]);
    expect(refreshed.attackPaths[2].treatment?.option).toBe("reduce");
  });

  it("carries scoped controls from equivalent paths onto the surviving path", () => {
    const primary = materializeArchitectureThreat({ ...GENERATED, rulePackVersion: "1.0.0", id: "1.0.0:AUTO-T-001:flow:fl_1" });
    primary.controlLinks = [{ controlId: "ctl-primary", attackPathIds: [primary.attackPaths[0].id] }];
    const duplicate = materializeArchitectureThreat(GENERATED);
    const retained = makeAttackPath({ id: "reviewed-path" });
    duplicate.attackPaths.push(retained);
    duplicate.controlLinks = [{ controlId: "ctl-duplicate", attackPathIds: [duplicate.attackPaths[0].id] },
      { controlId: "ctl-primary", attackPathIds: [retained.id] }];

    const refreshed = refreshArchitectureThreat(primary, [duplicate], GENERATED);

    expect(refreshed.attackPaths.map((path) => path.id)).toEqual([primary.attackPaths[0].id, retained.id]);
    expect(refreshed.controlLinks).toEqual([
      { controlId: "ctl-primary", attackPathIds: [primary.attackPaths[0].id, retained.id] },
      { controlId: "ctl-duplicate", attackPathIds: [primary.attackPaths[0].id] },
    ]);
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

  // preservationScore's own extraControls term, isolated: both duplicates are otherwise
  // identical (same status, no justification, no treatment, one path each, same rule-pack
  // version), so only the control-link count can decide which one survives. The
  // fewer-links copy is placed first in document order deliberately -- primary only
  // switches to the second candidate on a STRICT score improvement, so a preservationScore
  // that dropped the extraControls term entirely would leave the first (fewer-links) copy
  // as primary instead, a result this test would catch.
  it("keeps the duplicate with more control links as the more engineer-enriched copy", () => {
    const fewerLinks = materializeArchitectureThreat(GENERATED);
    fewerLinks.controlLinks = [{ controlId: "ctl-x" }];
    const moreLinks = materializeArchitectureThreat(GENERATED);
    moreLinks.controlLinks = [{ controlId: "ctl-a" }, { controlId: "ctl-b" }, { controlId: "ctl-c" }];
    const fewerLinksAsset = makeAsset({ threatScenarios: [fewerLinks] });
    const moreLinksAsset = makeAsset({ threatScenarios: [moreLinks] });
    const project = makeProject({ items: [makeItem({ assets: [fewerLinksAsset, moreLinksAsset] })] });

    expect(syncArchitectureThreat(project, GENERATED)).toEqual({ kind: "consolidated", count: 2 });
    expect(fewerLinksAsset.threatScenarios).toHaveLength(0);
    expect(moreLinksAsset.threatScenarios).toHaveLength(1);
  });
});

describe("architecture provenance chip", () => {
  const source = { generatedThreatId: "g", ruleId: "AUTO-T-001", rulePackId: "tara-automotive-dfd", rulePackVersion: "1.1.0", flowId: "f1", elementIds: ["e1", "e2"] };
  it("names the rule, pack and stored version", () => {
    expect(architectureProvenanceLabel(source)).toBe("From canvas rule AUTO-T-001 · oxTARA Automotive DFD v1.1.0");
  });
  it("falls back to the raw pack id and omits a missing version", () => {
    expect(architectureProvenanceLabel({ ...source, rulePackId: "custom-pack", rulePackVersion: "" })).toBe("From canvas rule AUTO-T-001 · custom-pack");
  });
  it("targets the flow, else the first element, else nothing", () => {
    expect(architectureProvenanceTarget(source)).toEqual({ kind: "flow", id: "f1" });
    expect(architectureProvenanceTarget({ ...source, flowId: undefined })).toEqual({ kind: "element", id: "e1" });
    expect(architectureProvenanceTarget({ ...source, flowId: undefined, elementIds: [] })).toBeNull();
  });
});
