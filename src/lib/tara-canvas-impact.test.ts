import { describe, expect, it } from "vitest";
import { mergeControls, newControl } from "./controls";
import type { AiEvidenceRecord, DataFlow, Project } from "./types";
import {
  applySafeRemoval,
  impactKey,
  removalImpact,
} from "./tara-canvas-impact";

function flowFixture(over: Partial<DataFlow> = {}): DataFlow {
  return {
    id: "diag",
    name: "Diagnostics",
    sourceId: "gateway",
    targetId: "cloud",
    protocol: "HTTPS",
    crossesBoundary: true,
    authenticated: true,
    description: "Diagnostic upload",
    ...over,
  };
}

function projectWithArchitectureThreat(): Project {
  const project: Project = {
    id: "project",
    name: "Impact project",
    description: "",
    vehicleType: "Connected vehicle",
    version: "1.0",
    standard: "ISO/SAE 21434",
    createdAt: "2026-08-26T00:00:00.000Z",
    updatedAt: "2026-08-26T00:00:00.000Z",
    controls: [],
    items: [{
      id: "vehicle",
      name: "Vehicle",
      description: "",
      components: [],
      assets: [{
        id: "communications",
        name: "Communications",
        description: "",
        securityProperties: ["integrity"],
        damageScenarios: [],
        threatScenarios: [{
          id: "spoof-diagnostics",
          title: "Spoof diagnostic traffic",
          description: "",
          stride: "spoofing",
          controlLinks: [],
          attackPaths: [{
            id: "remote-diag",
            title: "Remote diagnostics",
            description: "",
            vector: "remote",
            feasibility: {
              elapsedTime: 3,
              specialistExpertise: 3,
              knowledge: 3,
              windowOfOpportunity: 3,
              equipment: 3,
            },
            treatment: { option: "reduce", rationale: "Authenticate clients" },
          }],
          architectureSource: {
            generatedThreatId: "generated-spoof",
            ruleId: "rule-spoof",
            rulePackId: "builtin",
            rulePackVersion: "1.0.0",
            flowId: "diag",
            elementIds: ["gateway", "cloud"],
          },
        }],
      }],
    }],
    architecture: {
      elements: [
        { id: "gateway", name: "Gateway", kind: "process", description: "", assetId: "communications", boundaries: ["Vehicle"], position: { x: 100, y: 120 } },
        { id: "cloud", name: "Cloud", kind: "externalInteractor", description: "", boundaries: [], position: { x: 700, y: 120 } },
      ],
      flows: [flowFixture(), flowFixture({ id: "cloud-loop", name: "Cloud loop", sourceId: "cloud", targetId: "cloud" })],
      boundaries: [{ id: "vehicle-boundary", name: "Vehicle", x: 20, y: 40, width: 500, height: 400 }],
    },
    canvasWorkspace: {
      schemaVersion: 1,
      layouts: {
        system: {
          "architectureElement:gateway": { x: 100, y: 120 },
          "architectureElement:cloud": { x: 700, y: 120 },
          "dataFlow:diag": { x: 300, y: 120 },
        },
      },
      groups: [
        { id: "working-set", lens: "system", name: "Working set", memberKeys: ["architectureElement:gateway", "architectureElement:cloud"] },
        { id: "gateway-only", lens: "system", name: "Gateway only", memberKeys: ["architectureElement:gateway"] },
      ],
      collapsedGroupIds: ["working-set", "gateway-only"],
      lockedObjectKeys: ["architectureElement:gateway", "architectureElement:cloud"],
      savedViews: [{
        id: "diagnostics-view",
        name: "Diagnostics",
        lens: "system",
        viewport: { x: 0, y: 0, k: 1 },
        layers: { elements: true, flows: true, trustBoundaries: true, analystGroups: true, labels: true, warnings: true },
        overlay: "none",
        overlayLens: { stride: "all", focus: "all" },
        collapsedGroupIds: ["working-set", "gateway-only"],
        selected: { kind: "dataFlow", id: "diag" },
      }],
    },
  };

  const baselineSnapshot = structuredClone(project);
  project.governance = {
    schemaVersion: 1,
    members: [],
    reviews: [],
    baselines: [{
      id: "release-1",
      name: "Release 1",
      createdBy: "owner",
      createdAt: "2026-08-26T00:00:00.000Z",
      digest: "sealed",
      snapshot: baselineSnapshot,
    }],
    auditLog: [],
  };
  project.continuousAssurance = {
    schemaVersion: 2,
    components: [],
    vulnerabilities: [],
    vexStatements: [],
    testEvidence: [{
      id: "penetration-test",
      title: "Diagnostic penetration test",
      type: "penetration",
      outcome: "passed",
      executedAt: "2026-08-25T00:00:00.000Z",
      recordedAt: "2026-08-26T00:00:00.000Z",
      recordedBy: "owner",
      componentIds: [],
      vulnerabilityIds: [],
      threatIds: ["spoof-diagnostics"],
      recordDigest: "sealed",
    }],
    changeImpacts: [{
      id: "change-impact",
      title: "Gateway update",
      summary: "Update gateway firmware",
      impact: "medium",
      status: "draft",
      componentIds: [],
      vulnerabilityIds: [],
      evidenceIds: ["penetration-test"],
      threatIds: ["spoof-diagnostics"],
      requiredActions: [],
      createdBy: "owner",
      createdAt: "2026-08-26T00:00:00.000Z",
      updatedAt: "2026-08-26T00:00:00.000Z",
    }],
    knowledgeRevisions: [],
    knowledgeApplications: [{
      id: "knowledge-application",
      knowledgeId: "knowledge",
      revisionId: "revision",
      threatId: "spoof-diagnostics",
      appliedAttackSteps: [],
      appliedMitigations: [],
      appliedBy: "owner",
      appliedAt: "2026-08-26T00:00:00.000Z",
      recordDigest: "sealed",
    }],
    importRecords: [],
    monitors: [],
    monitorRuns: [],
    monitorFindings: [],
    integrations: [],
    integrationSyncs: [],
    auditLog: [],
  };
  return project;
}

function aiEvidenceFixture(): AiEvidenceRecord {
  return {
    id: "ai-threat-review",
    createdAt: "2026-08-26T00:00:00.000Z",
    generationKind: "attackPaths",
    actionLabel: "Review diagnostic threat",
    source: "built-in",
    provider: {
      providerId: "builtin",
      providerName: "Built in",
      model: "offline",
      protocol: "offline",
      routingMode: "manual",
      attemptedProviders: [],
      fallbackUsed: false,
    },
    context: {
      projectId: "project",
      itemId: "vehicle",
      assetId: "communications",
      threatId: "spoof-diagnostics",
      summary: "Diagnostic threat review",
      fingerprint: "context-fingerprint",
    },
    promptVersion: "v1",
    output: [],
    outputFingerprint: "output-fingerprint",
    assurance: { confidence: "medium", assumptions: [], notChecked: [], evidence: [] },
    durationMs: 1,
    decision: { status: "accepted" },
    linkedEntities: [
      { kind: "threat", id: "spoof-diagnostics", label: "Threat label", snapshotFingerprint: "threat-fingerprint" },
      { kind: "attackPath", id: "remote-diag", parentId: "spoof-diagnostics", label: "Path label", snapshotFingerprint: "path-fingerprint" },
    ],
  };
}

describe("TARA Canvas removal impact", () => {
  it("classifies compatible deletion, presentation pruning, and retained records", () => {
    const impact = removalImpact(projectWithArchitectureThreat(), [{ kind: "architectureElement", id: "gateway" }]);

    expect(impact.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ category: "architecture", ref: { kind: "architectureElement", id: "gateway" }, consequence: "remove" }),
      expect.objectContaining({ category: "architecture", ref: { kind: "dataFlow", id: "diag" }, consequence: "remove" }),
      expect.objectContaining({ category: "assets", ref: { kind: "asset", id: "communications", parentIds: ["vehicle"] }, consequence: "unlink" }),
      expect.objectContaining({ category: "threats", ref: { kind: "threatScenario", id: "spoof-diagnostics", parentIds: ["vehicle", "communications"] }, consequence: "retain-unresolved" }),
      expect.objectContaining({ category: "attackPaths", ref: { kind: "attackPath", id: "remote-diag", parentIds: ["vehicle", "communications", "spoof-diagnostics"] }, consequence: "retain-unresolved" }),
      expect.objectContaining({ category: "treatment", ref: { kind: "riskDecision", id: "remote-diag", parentIds: ["vehicle", "communications", "spoof-diagnostics", "remote-diag"] }, consequence: "retain-unresolved" }),
      expect.objectContaining({ category: "evidence", ref: { kind: "testEvidence", id: "penetration-test" }, consequence: "retain-protected" }),
      expect.objectContaining({ category: "savedViews", ref: { kind: "architectureElement", id: "gateway" }, consequence: "prune-presentation" }),
      expect.objectContaining({ category: "savedViews", ref: { kind: "savedView", id: "diagnostics-view" }, consequence: "prune-presentation" }),
      expect.objectContaining({ category: "protectedHistory", ref: { kind: "baseline", id: "release-1" }, consequence: "retain-protected" }),
      expect.objectContaining({ category: "protectedHistory", ref: { kind: "threatScenario", id: "spoof-diagnostics", parentIds: ["vehicle", "communications"] }, consequence: "retain-protected" }),
    ]));
  });

  it("retains evidence linked to an affected threat only through a control, and drops evidence linked to an unused control", () => {
    const project = projectWithArchitectureThreat();
    project.items[0].assets[0].threatScenarios[0].controlLinks = [{ controlId: "c1" }];
    project.continuousAssurance!.testEvidence.push(
      {
        id: "control-linked-evidence",
        title: "Control-linked evidence",
        type: "integration",
        outcome: "passed",
        executedAt: "2026-08-25T00:00:00.000Z",
        recordedAt: "2026-08-26T00:00:00.000Z",
        recordedBy: "owner",
        componentIds: [],
        vulnerabilityIds: [],
        threatIds: [],
        controlIds: ["c1"],
        recordDigest: "sealed",
      },
      {
        id: "unrelated-control-evidence",
        title: "Unrelated control evidence",
        type: "integration",
        outcome: "passed",
        executedAt: "2026-08-25T00:00:00.000Z",
        recordedAt: "2026-08-26T00:00:00.000Z",
        recordedBy: "owner",
        componentIds: [],
        vulnerabilityIds: [],
        threatIds: [],
        controlIds: ["c-unused"],
        recordDigest: "sealed",
      },
    );

    const impact = removalImpact(project, [{ kind: "architectureElement", id: "gateway" }]);

    expect(impact.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ category: "evidence", ref: { kind: "testEvidence", id: "control-linked-evidence" }, consequence: "retain-protected" }),
    ]));
    expect(impact.items.some((item) => item.category === "evidence" && item.ref.kind === "testEvidence" && item.ref.id === "unrelated-control-evidence")).toBe(false);

    const protectedHistoryEntry = impact.items.find((item) => item.category === "protectedHistory" && item.ref.kind === "threatScenario");
    expect(protectedHistoryEntry?.detail).toContain("testEvidence:control-linked-evidence");

    project.controls = [newControl({ id: "c1" }), newControl({ id: "survivor" })];
    mergeControls(project, "c1", "survivor");
    const afterMerge = removalImpact(project, [{ kind: "architectureElement", id: "gateway" }]);
    expect(afterMerge.items.filter(item => item.ref.kind === "testEvidence")).toEqual(
      impact.items.filter(item => item.ref.kind === "testEvidence"));
  });

  it("reports boundary membership as unlinking without removing members", () => {
    const impact = removalImpact(projectWithArchitectureThreat(), [{ kind: "trustBoundary", id: "vehicle-boundary" }]);

    expect(impact.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ category: "architecture", ref: { kind: "trustBoundary", id: "vehicle-boundary" }, consequence: "remove" }),
      expect.objectContaining({ category: "architecture", ref: { kind: "architectureElement", id: "gateway" }, consequence: "unlink" }),
    ]));
  });

  it("deduplicates roots and sorts roots and items deterministically", () => {
    const impact = removalImpact(projectWithArchitectureThreat(), [
      { kind: "dataFlow", id: "diag" },
      { kind: "architectureElement", id: "gateway" },
      { kind: "dataFlow", id: "diag" },
    ]);

    expect(impact.roots).toEqual([
      { kind: "architectureElement", id: "gateway" },
      { kind: "dataFlow", id: "diag" },
    ]);
    expect(impact.items.map((item) => `${item.category}:${item.consequence}:${item.ref.kind}:${item.ref.id}`)).toEqual([
      "architecture:remove:architectureElement:gateway",
      "architecture:remove:dataFlow:diag",
      "assets:unlink:asset:communications",
      "threats:retain-unresolved:threatScenario:spoof-diagnostics",
      "attackPaths:retain-unresolved:attackPath:remote-diag",
      "treatment:retain-unresolved:riskDecision:remote-diag",
      "evidence:retain-protected:testEvidence:penetration-test",
      "savedViews:prune-presentation:architectureElement:gateway",
      "savedViews:prune-presentation:savedView:diagnostics-view",
      "protectedHistory:retain-protected:baseline:release-1",
      "protectedHistory:retain-protected:threatScenario:spoof-diagnostics",
    ]);
  });

  it("changes the confirmation key when dependencies change but not when labels change", () => {
    const project = projectWithArchitectureThreat();
    const before = removalImpact(project, [{ kind: "architectureElement", id: "gateway" }]);
    const changed = projectWithArchitectureThreat();
    changed.architecture!.flows.push(flowFixture({ id: "new-flow", name: "New flow" }));
    const renamed = projectWithArchitectureThreat();
    renamed.architecture!.elements[0].name = "Renamed gateway";
    renamed.items[0].assets[0].name = "Renamed asset";
    renamed.items[0].assets[0].threatScenarios[0].title = "Renamed threat";
    renamed.items[0].assets[0].threatScenarios[0].attackPaths[0].title = "Renamed path";
    renamed.governance!.baselines[0].name = "Renamed baseline";
    renamed.continuousAssurance!.testEvidence[0].title = "Renamed evidence";

    expect(impactKey(removalImpact(changed, [{ kind: "architectureElement", id: "gateway" }]))).not.toBe(impactKey(before));
    expect(impactKey(removalImpact(renamed, [{ kind: "architectureElement", id: "gateway" }]))).toBe(impactKey(before));
  });

  it("fingerprints an equivalent impact independently of caller ordering", () => {
    const impact = removalImpact(projectWithArchitectureThreat(), [
      { kind: "architectureElement", id: "gateway" },
      { kind: "dataFlow", id: "diag" },
    ]);

    expect(impactKey({ roots: [...impact.roots].reverse(), items: [...impact.items].reverse() })).toBe(impactKey(impact));
  });

  it("fingerprints stable group ids and emptied collapsed-group consequences", () => {
    const project = projectWithArchitectureThreat();
    const before = removalImpact(project, [{ kind: "architectureElement", id: "gateway" }]);
    const groupItem = before.items.find((item) => item.category === "savedViews" && item.ref.kind === "architectureElement");
    const renamed = projectWithArchitectureThreat();
    renamed.canvasWorkspace!.groups[0].name = "Renamed working set";
    renamed.canvasWorkspace!.groups[1].name = "Renamed gateway group";
    const changed = projectWithArchitectureThreat();
    changed.canvasWorkspace!.groups.push({
      id: "late-group",
      lens: "system",
      name: "Late analyst label",
      memberKeys: ["architectureElement:gateway"],
    });
    changed.canvasWorkspace!.collapsedGroupIds.push("late-group");
    changed.canvasWorkspace!.savedViews[0].collapsedGroupIds.push("late-group");

    expect(groupItem?.detail).toContain("group:gateway-only");
    expect(groupItem?.detail).toContain("group:working-set");
    expect(groupItem?.detail).toContain("emptied group:gateway-only");
    expect(groupItem?.detail).toContain("savedView:diagnostics-view");
    expect(groupItem?.detail).not.toContain("Gateway only");
    expect(impactKey(removalImpact(renamed, [{ kind: "architectureElement", id: "gateway" }]))).toBe(impactKey(before));
    expect(impactKey(removalImpact(changed, [{ kind: "architectureElement", id: "gateway" }]))).not.toBe(impactKey(before));
  });

  it("keeps reused local ids distinct through canonical parent hierarchies", () => {
    const project = projectWithArchitectureThreat();
    const duplicateAsset = structuredClone(project.items[0].assets[0]);
    duplicateAsset.id = "secondary-communications";
    duplicateAsset.name = "Secondary communications";
    project.items[0].assets.push(duplicateAsset);

    const impact = removalImpact(project, [{ kind: "architectureElement", id: "gateway" }]);

    expect(impact.items.filter((item) => item.category === "threats").map(({ ref }) => ref)).toEqual([
      { kind: "threatScenario", id: "spoof-diagnostics", parentIds: ["vehicle", "communications"] },
      { kind: "threatScenario", id: "spoof-diagnostics", parentIds: ["vehicle", "secondary-communications"] },
    ]);
    expect(impact.items.filter((item) => item.category === "attackPaths").map(({ ref }) => ref)).toEqual([
      { kind: "attackPath", id: "remote-diag", parentIds: ["vehicle", "communications", "spoof-diagnostics"] },
      { kind: "attackPath", id: "remote-diag", parentIds: ["vehicle", "secondary-communications", "spoof-diagnostics"] },
    ]);
    expect(impact.items.filter((item) => item.category === "treatment").map(({ ref }) => ref)).toEqual([
      { kind: "riskDecision", id: "remote-diag", parentIds: ["vehicle", "communications", "spoof-diagnostics", "remote-diag"] },
      { kind: "riskDecision", id: "remote-diag", parentIds: ["vehicle", "secondary-communications", "spoof-diagnostics", "remote-diag"] },
    ]);
  });

  it("reports and fingerprints retained AI evidence without mutating it during removal", () => {
    const project = projectWithArchitectureThreat();
    const beforeEvidence = structuredClone(aiEvidenceFixture());
    const withoutEvidenceKey = impactKey(removalImpact(project, [{ kind: "architectureElement", id: "gateway" }]));
    project.aiEvidence = [structuredClone(beforeEvidence)];

    const withEvidence = removalImpact(project, [{ kind: "architectureElement", id: "gateway" }]);
    const aiItems = withEvidence.items.filter((item) => item.category === "evidence" && item.detail.includes("aiEvidence:ai-threat-review"));

    expect(aiItems.map(({ ref, consequence }) => ({ ref, consequence }))).toEqual([
      {
        ref: { kind: "attackPath", id: "remote-diag", parentIds: ["vehicle", "communications", "spoof-diagnostics"] },
        consequence: "retain-protected",
      },
      {
        ref: { kind: "threatScenario", id: "spoof-diagnostics", parentIds: ["vehicle", "communications"] },
        consequence: "retain-protected",
      },
    ]);
    expect(impactKey(withEvidence)).not.toBe(withoutEvidenceKey);

    applySafeRemoval(project, [{ kind: "architectureElement", id: "gateway" }]);
    expect(project.aiEvidence).toEqual([beforeEvidence]);
  });

  it("reports only removed records that are actually present in a protected baseline", () => {
    const project = projectWithArchitectureThreat();
    project.architecture!.flows.push(flowFixture({ id: "post-baseline", name: "Post-baseline flow" }));

    const baselineItem = removalImpact(project, [{ kind: "architectureElement", id: "gateway" }]).items
      .find((item) => item.ref.kind === "baseline" && item.ref.id === "release-1");

    expect(baselineItem?.detail).toContain("architectureElement:gateway, dataFlow:diag");
    expect(baselineItem?.detail).not.toContain("post-baseline");
  });

  it("identifies a data flow with no downstream consequence as a leaf", () => {
    const project = projectWithArchitectureThreat();
    project.governance = undefined;
    const impact = removalImpact(project, [{ kind: "dataFlow", id: "cloud-loop" }]);

    expect(impact.items).toEqual([
      expect.objectContaining({ category: "architecture", ref: { kind: "dataFlow", id: "cloud-loop" }, consequence: "remove" }),
    ]);
  });
});

describe("safe TARA Canvas removal", () => {
  it("removes only compatible architecture records and prunes removed presentation references", () => {
    const project = projectWithArchitectureThreat();
    const threatSource = structuredClone(project.items[0].assets[0].threatScenarios[0].architectureSource);
    const governance = structuredClone(project.governance);
    const continuousAssurance = structuredClone(project.continuousAssurance);

    applySafeRemoval(project, [{ kind: "architectureElement", id: "gateway" }]);

    expect(project.architecture?.elements.map(({ id }) => id)).toEqual(["cloud"]);
    expect(project.architecture?.flows.map(({ id }) => id)).toEqual(["cloud-loop"]);
    expect(project.items[0].assets[0].threatScenarios[0].architectureSource).toEqual(threatSource);
    expect(project.governance).toEqual(governance);
    expect(project.continuousAssurance).toEqual(continuousAssurance);
    expect(project.canvasWorkspace?.layouts.system).toEqual({ "architectureElement:cloud": { x: 700, y: 120 } });
    expect(project.canvasWorkspace?.groups).toEqual([
      { id: "working-set", lens: "system", name: "Working set", memberKeys: ["architectureElement:cloud"] },
    ]);
    expect(project.canvasWorkspace?.lockedObjectKeys).toEqual(["architectureElement:cloud"]);
    expect(project.canvasWorkspace?.collapsedGroupIds).toEqual(["working-set"]);
    expect(project.canvasWorkspace?.savedViews[0].collapsedGroupIds).toEqual(["working-set"]);
    expect(project.canvasWorkspace?.savedViews[0]).not.toHaveProperty("selected");
  });

  it("removes boundary geometry and strips only its canonical membership name", () => {
    const project = projectWithArchitectureThreat();
    project.architecture!.elements[0].boundaries.push("Powertrain");

    applySafeRemoval(project, [{ kind: "trustBoundary", id: "vehicle-boundary" }]);

    expect(project.architecture?.boundaries).toEqual([]);
    expect(project.architecture?.elements[0].boundaries).toEqual(["Powertrain"]);
    expect(project.architecture?.elements.map(({ id }) => id)).toEqual(["gateway", "cloud"]);
  });
});
