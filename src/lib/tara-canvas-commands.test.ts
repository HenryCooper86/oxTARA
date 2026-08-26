import { describe, expect, it, vi } from "vitest";
import type {
  ArchElement,
  DataFlow,
  Project,
  TrustBoundaryRegion,
} from "./types";
import {
  executeSystemCanvasCommand,
  prepareSystemCanvasCommand,
  type SystemCanvasCommand,
} from "./tara-canvas-commands";

function elementFixture(over: Partial<ArchElement> = {}): ArchElement {
  return {
    id: "gateway",
    name: "Central gateway",
    kind: "process",
    description: "Vehicle gateway",
    boundaries: ["Vehicle"],
    position: { x: 120, y: 160 },
    ...over,
  };
}

function flowFixture(over: Partial<DataFlow> = {}): DataFlow {
  return {
    id: "diagnostics",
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

function boundaryFixture(over: Partial<TrustBoundaryRegion> = {}): TrustBoundaryRegion {
  return {
    id: "vehicle",
    name: "Vehicle",
    x: 40,
    y: 80,
    width: 600,
    height: 400,
    ...over,
  };
}

function commandProject(): Project {
  return {
    id: "project",
    name: "Command project",
    description: "",
    vehicleType: "Connected vehicle",
    version: "1.0",
    standard: "ISO/SAE 21434",
    createdAt: "2026-08-26T00:00:00.000Z",
    updatedAt: "2026-08-26T00:00:00.000Z",
    items: [],
    architecture: {
      elements: [
        elementFixture(),
        elementFixture({ id: "cloud", name: "Cloud", kind: "externalInteractor", boundaries: [], position: { x: 880, y: 160 } }),
        elementFixture({ id: "legacy-boundary", name: "Legacy boundary node", kind: "trustBoundary", boundaries: [], position: { x: 20, y: 20 } }),
      ],
      flows: [flowFixture()],
      boundaries: [boundaryFixture()],
    },
  };
}

describe("System canvas command lifecycle", () => {
  it("applies a move to a clone with one deterministic label", () => {
    const project = commandProject();
    const result = executeSystemCanvasCommand(project, {
      kind: "elements.move",
      positions: { gateway: { x: 640, y: 320 } },
    });

    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(result.label).toBe("Move architecture element");
    expect(result.project).not.toBe(project);
    expect(result.project.architecture?.elements[0].position).toEqual({ x: 640, y: 320 });
    expect(result.project.canvasWorkspace?.layouts.system?.["architectureElement:gateway"]).toEqual({ x: 640, y: 320 });
    expect(result.nextSelection).toEqual({ kind: "element", id: "gateway" });
    expect(result.announcement).toBe("Architecture element moved");
    expect(project).toEqual(commandProject());
  });

  it("applies a bulk layout atomically with a plural deterministic label", () => {
    const project = commandProject();
    const result = executeSystemCanvasCommand(project, {
      kind: "elements.move",
      positions: {
        gateway: { x: 200, y: 240 },
        cloud: { x: 640, y: 240 },
      },
    });

    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(result.label).toBe("Move architecture elements");
    expect(result.nextSelection).toEqual({ kind: "elements", ids: ["cloud", "gateway"] });
    expect(result.project.architecture?.elements.slice(0, 2).map(({ position }) => position)).toEqual([
      { x: 200, y: 240 },
      { x: 640, y: 240 },
    ]);
    expect(result.project.canvasWorkspace?.layouts.system).toEqual(expect.objectContaining({
      "architectureElement:gateway": { x: 200, y: 240 },
      "architectureElement:cloud": { x: 640, y: 240 },
    }));
    expect(project).toEqual(commandProject());
  });

  it("prepares moves with sorted affected references and no warnings", () => {
    const plan = prepareSystemCanvasCommand(commandProject(), {
      kind: "elements.move",
      positions: { gateway: { x: 10, y: 20 }, cloud: { x: 30, y: 40 } },
    });

    expect(plan).toEqual(expect.objectContaining({
      status: "ready",
      label: "Move architecture elements",
      affectedRefs: [
        { kind: "architectureElement", id: "cloud" },
        { kind: "architectureElement", id: "gateway" },
      ],
      warnings: [],
    }));
  });

  it("rejects an empty move before cloning", () => {
    expect(prepareSystemCanvasCommand(commandProject(), { kind: "elements.move", positions: {} })).toEqual(expect.objectContaining({
      status: "rejected",
      reason: "Select at least one architecture element to move.",
      affectedRefs: [],
      warnings: [],
    }));
  });

  it("rejects a move when any referenced element is stale", () => {
    expect(prepareSystemCanvasCommand(commandProject(), {
      kind: "elements.move",
      positions: { missing: { x: 10, y: 20 } },
    })).toEqual(expect.objectContaining({
      status: "rejected",
      reason: "Architecture element no longer exists.",
    }));
  });

  it("rejects non-finite move geometry", () => {
    expect(prepareSystemCanvasCommand(commandProject(), {
      kind: "elements.move",
      positions: { gateway: { x: Number.NaN, y: 20 } },
    })).toEqual(expect.objectContaining({
      status: "rejected",
      reason: "Architecture element position must use finite coordinates.",
    }));
  });

  it("adds an architecture element and selects it", () => {
    const element = elementFixture({ id: "sensor", name: "Wheel sensor", kind: "externalInteractor", position: { x: 300, y: 300 } });
    const result = executeSystemCanvasCommand(commandProject(), { kind: "element.upsert", element });

    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(result.label).toBe("Add architecture element");
    expect(result.nextSelection).toEqual({ kind: "element", id: "sensor" });
    expect(result.project.architecture?.elements.find(({ id }) => id === "sensor")).toEqual(element);
    expect(result.project.canvasWorkspace?.layouts.system?.["architectureElement:sensor"]).toEqual({ x: 300, y: 300 });
  });

  it("edits an architecture element without adding a duplicate", () => {
    const result = executeSystemCanvasCommand(commandProject(), {
      kind: "element.upsert",
      element: elementFixture({ name: "Updated gateway" }),
    });

    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(result.label).toBe("Edit architecture element");
    expect(result.project.architecture?.elements.filter(({ id }) => id === "gateway")).toHaveLength(1);
    expect(result.project.architecture?.elements[0].name).toBe("Updated gateway");
  });

  it("rejects an element upsert with non-finite optional geometry", () => {
    expect(prepareSystemCanvasCommand(commandProject(), {
      kind: "element.upsert",
      element: elementFixture({ position: { x: 10, y: Number.POSITIVE_INFINITY } }),
    })).toEqual(expect.objectContaining({
      status: "rejected",
      reason: "Architecture element position must use finite coordinates.",
    }));
  });

  it("adds and edits flows with deterministic labels", () => {
    const added = executeSystemCanvasCommand(commandProject(), {
      kind: "flow.upsert",
      flow: flowFixture({ id: "telemetry", name: "Telemetry" }),
    });
    expect(added.status).toBe("applied");
    if (added.status !== "applied") return;
    expect(added.label).toBe("Add data flow");
    expect(added.nextSelection).toEqual({ kind: "flow", id: "telemetry" });
    expect(added.project.architecture?.flows).toHaveLength(2);

    const edited = executeSystemCanvasCommand(commandProject(), {
      kind: "flow.upsert",
      flow: flowFixture({ name: "Updated diagnostics" }),
    });
    expect(edited.status).toBe("applied");
    if (edited.status !== "applied") return;
    expect(edited.label).toBe("Edit data flow");
    expect(edited.project.architecture?.flows).toHaveLength(1);
    expect(edited.project.architecture?.flows[0].name).toBe("Updated diagnostics");
  });

  it("rejects a flow whose source is missing without returning a project", () => {
    const result = prepareSystemCanvasCommand(commandProject(), {
      kind: "flow.upsert",
      flow: flowFixture({ sourceId: "missing" }),
    });

    expect(result).toEqual(expect.objectContaining({ status: "rejected", reason: "Source element no longer exists." }));
    expect(result).not.toHaveProperty("project");
  });

  it("rejects a flow whose target is missing without returning a project", () => {
    const result = prepareSystemCanvasCommand(commandProject(), {
      kind: "flow.upsert",
      flow: flowFixture({ targetId: "missing" }),
    });

    expect(result).toEqual(expect.objectContaining({ status: "rejected", reason: "Target element no longer exists." }));
    expect(result).not.toHaveProperty("project");
  });

  it("rejects self connections", () => {
    expect(prepareSystemCanvasCommand(commandProject(), {
      kind: "flow.upsert",
      flow: flowFixture({ targetId: "gateway" }),
    })).toEqual(expect.objectContaining({
      status: "rejected",
      reason: "A data flow cannot connect an architecture element to itself.",
    }));
  });

  it.each([
    ["source", { sourceId: "legacy-boundary", targetId: "cloud" }],
    ["target", { sourceId: "gateway", targetId: "legacy-boundary" }],
  ])("rejects an incompatible trust-boundary %s endpoint", (_side, endpoints) => {
    expect(prepareSystemCanvasCommand(commandProject(), {
      kind: "flow.upsert",
      flow: flowFixture(endpoints),
    })).toEqual(expect.objectContaining({
      status: "rejected",
      reason: "Trust boundaries cannot be data-flow endpoints.",
    }));
  });

  it("adds a finite trust boundary and writes its workspace geometry", () => {
    const boundary = boundaryFixture({ id: "backend", name: "Backend", x: 700, y: 80, width: 400, height: 300 });
    const result = executeSystemCanvasCommand(commandProject(), { kind: "boundary.add", boundary });

    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(result.label).toBe("Add trust boundary");
    expect(result.nextSelection).toEqual({ kind: "boundary", id: "backend" });
    expect(result.project.architecture?.boundaries?.slice(-1)[0]).toEqual(boundary);
    expect(result.project.canvasWorkspace?.layouts.system?.["trustBoundary:backend"]).toEqual({ x: 700, y: 80, width: 400, height: 300 });
  });

  it("rejects a duplicate or non-finite trust boundary", () => {
    expect(prepareSystemCanvasCommand(commandProject(), {
      kind: "boundary.add",
      boundary: boundaryFixture(),
    })).toEqual(expect.objectContaining({ status: "rejected", reason: "Trust boundary already exists." }));

    expect(prepareSystemCanvasCommand(commandProject(), {
      kind: "boundary.add",
      boundary: boundaryFixture({ id: "bad", width: Number.NaN }),
    })).toEqual(expect.objectContaining({ status: "rejected", reason: "Trust boundary geometry must use finite values." }));
  });

  it("renames an existing boundary and synchronizes element membership", () => {
    const result = executeSystemCanvasCommand(commandProject(), {
      kind: "boundary.rename",
      id: "vehicle",
      name: "Vehicle perimeter",
    });

    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(result.label).toBe("Rename trust boundary");
    expect(result.project.architecture?.boundaries?.[0].name).toBe("Vehicle perimeter");
    expect(result.project.architecture?.elements[0].boundaries).toEqual(["Vehicle perimeter"]);
  });

  it("rejects a stale boundary rename", () => {
    expect(prepareSystemCanvasCommand(commandProject(), {
      kind: "boundary.rename",
      id: "missing",
      name: "Missing",
    })).toEqual(expect.objectContaining({ status: "rejected", reason: "Trust boundary no longer exists." }));
  });

  it("replaces all boundary geometry atomically and writes every rectangle", () => {
    const boundaries = [
      boundaryFixture({ x: 20, y: 40, width: 700, height: 500 }),
      boundaryFixture({ id: "backend", name: "Backend", x: 760, y: 40, width: 420, height: 500 }),
    ];
    const project = commandProject();
    const result = executeSystemCanvasCommand(project, { kind: "boundary.replace-all", boundaries });

    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(result.label).toBe("Edit trust boundary");
    expect(result.nextSelection).toBeNull();
    expect(result.project.architecture?.boundaries).toEqual(boundaries);
    expect(result.project.canvasWorkspace?.layouts.system).toEqual(expect.objectContaining({
      "trustBoundary:vehicle": { x: 20, y: 40, width: 700, height: 500 },
      "trustBoundary:backend": { x: 760, y: 40, width: 420, height: 500 },
    }));
    expect(project).toEqual(commandProject());
  });

  it("reports both removed and incoming boundaries as affected by replacement", () => {
    const plan = prepareSystemCanvasCommand(commandProject(), {
      kind: "boundary.replace-all",
      boundaries: [boundaryFixture({ id: "backend", name: "Backend" })],
    });

    expect(plan).toEqual(expect.objectContaining({
      status: "ready",
      affectedRefs: [
        { kind: "trustBoundary", id: "backend" },
        { kind: "trustBoundary", id: "vehicle" },
      ],
    }));
  });

  it("clears canonical element membership when all boundaries are replaced with none", () => {
    const result = executeSystemCanvasCommand(commandProject(), {
      kind: "boundary.replace-all",
      boundaries: [],
    });

    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(result.project.architecture?.boundaries).toEqual([]);
    expect(result.project.architecture?.elements[0].boundaries).toEqual([]);
  });

  it("rejects duplicate ids and non-finite geometry in boundary replacement", () => {
    expect(prepareSystemCanvasCommand(commandProject(), {
      kind: "boundary.replace-all",
      boundaries: [boundaryFixture(), boundaryFixture({ name: "Duplicate" })],
    })).toEqual(expect.objectContaining({ status: "rejected", reason: "Trust boundary ids must be unique." }));

    expect(prepareSystemCanvasCommand(commandProject(), {
      kind: "boundary.replace-all",
      boundaries: [boundaryFixture({ height: Number.POSITIVE_INFINITY })],
    })).toEqual(expect.objectContaining({ status: "rejected", reason: "Trust boundary geometry must use finite values." }));
  });

  it("removes an unreferenced leaf immediately from one clone", () => {
    const project = commandProject();
    const clone = vi.spyOn(globalThis, "structuredClone");
    try {
      const result = executeSystemCanvasCommand(project, {
        kind: "selection.remove",
        refs: [{ kind: "dataFlow", id: "diagnostics" }],
      });

      expect(result.status).toBe("applied");
      if (result.status !== "applied") return;
      expect(result.label).toBe("Remove canvas object");
      expect(result.announcement).toBe("1 canvas object removed");
      expect(result.nextSelection).toBeNull();
      expect(result.project.architecture?.flows).toEqual([]);
      expect(project.architecture?.flows).toHaveLength(1);
      expect(clone).toHaveBeenCalledTimes(1);
    } finally {
      clone.mockRestore();
    }
  });

  it("normalizes duplicate removal roots before labeling and announcing", () => {
    const result = executeSystemCanvasCommand(commandProject(), {
      kind: "selection.remove",
      refs: [{ kind: "dataFlow", id: "diagnostics" }, { kind: "dataFlow", id: "diagnostics" }],
    });

    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(result.label).toBe("Remove canvas object");
    expect(result.announcement).toBe("1 canvas object removed");
  });

  it("previews consequential removal with complete deterministic affected refs", () => {
    const plan = prepareSystemCanvasCommand(commandProject(), {
      kind: "selection.remove",
      refs: [{ kind: "architectureElement", id: "gateway" }],
    });

    expect(plan).toEqual(expect.objectContaining({
      status: "confirmation",
      label: "Remove canvas object",
      nextSelection: null,
      affectedRefs: [
        { kind: "architectureElement", id: "gateway" },
        { kind: "dataFlow", id: "diagnostics" },
      ],
      warnings: [],
    }));
    expect(plan).toHaveProperty("impactKey");
  });

  it("keeps hierarchical affected refs distinct when local threat ids are reused", () => {
    const project = commandProject();
    const threat = {
      id: "duplicate-threat",
      title: "Duplicate local threat",
      description: "",
      stride: "spoofing" as const,
      mitigations: [],
      attackPaths: [{
        id: "duplicate-path",
        title: "Duplicate local path",
        description: "",
        vector: "remote",
        feasibility: {
          elapsedTime: 3,
          specialistExpertise: 3,
          knowledge: 3,
          windowOfOpportunity: 3,
          equipment: 3,
        },
        treatment: { option: "reduce" as const, rationale: "Reduce" },
      }],
      architectureSource: {
        generatedThreatId: "generated",
        ruleId: "rule",
        rulePackId: "pack",
        rulePackVersion: "1",
        elementIds: ["gateway"],
      },
    };
    project.items = [{
      id: "vehicle",
      name: "Vehicle",
      description: "",
      components: [],
      assets: [
        { id: "asset-a", name: "Asset A", description: "", securityProperties: [], damageScenarios: [], threatScenarios: [structuredClone(threat)] },
        { id: "asset-b", name: "Asset B", description: "", securityProperties: [], damageScenarios: [], threatScenarios: [structuredClone(threat)] },
      ],
    }];

    const plan = prepareSystemCanvasCommand(project, {
      kind: "selection.remove",
      refs: [{ kind: "architectureElement", id: "gateway" }],
    });

    expect(plan.status).toBe("confirmation");
    expect(plan.affectedRefs.filter((ref) => ref.kind === "threatScenario")).toEqual([
      { kind: "threatScenario", id: "duplicate-threat", parentIds: ["vehicle", "asset-a"] },
      { kind: "threatScenario", id: "duplicate-threat", parentIds: ["vehicle", "asset-b"] },
    ]);
    expect(plan.affectedRefs.filter((ref) => ref.kind === "attackPath")).toEqual([
      { kind: "attackPath", id: "duplicate-path", parentIds: ["vehicle", "asset-a", "duplicate-threat"] },
      { kind: "attackPath", id: "duplicate-path", parentIds: ["vehicle", "asset-b", "duplicate-threat"] },
    ]);
    expect(plan.affectedRefs.filter((ref) => ref.kind === "riskDecision")).toEqual([
      { kind: "riskDecision", id: "duplicate-path", parentIds: ["vehicle", "asset-a", "duplicate-threat", "duplicate-path"] },
      { kind: "riskDecision", id: "duplicate-path", parentIds: ["vehicle", "asset-b", "duplicate-threat", "duplicate-path"] },
    ]);
  });

  it("does not clone or apply a consequential removal without accepted confirmation", () => {
    const project = commandProject();
    const clone = vi.spyOn(globalThis, "structuredClone");
    try {
      const result = executeSystemCanvasCommand(project, {
        kind: "selection.remove",
        refs: [{ kind: "architectureElement", id: "gateway" }],
      });

      expect(result.status).toBe("confirmation");
      expect(result).not.toHaveProperty("project");
      expect(project).toEqual(commandProject());
      expect(clone).not.toHaveBeenCalled();
    } finally {
      clone.mockRestore();
    }
  });

  it("applies an accepted consequential removal in one atomic clone", () => {
    const project = commandProject();
    const command = { kind: "selection.remove" as const, refs: [{ kind: "architectureElement" as const, id: "gateway" }] };
    const preview = prepareSystemCanvasCommand(project, command);
    expect(preview.status).toBe("confirmation");
    if (preview.status !== "confirmation") return;
    const clone = vi.spyOn(globalThis, "structuredClone");
    try {
      const result = executeSystemCanvasCommand(project, command, preview.impactKey);

      expect(result.status).toBe("applied");
      if (result.status !== "applied") return;
      expect(result.project.architecture?.elements.map(({ id }) => id)).toEqual(["cloud", "legacy-boundary"]);
      expect(result.project.architecture?.flows).toEqual([]);
      expect(result.label).toBe("Remove canvas object");
      expect(clone).toHaveBeenCalledTimes(1);
    } finally {
      clone.mockRestore();
    }
  });

  it("returns a fresh confirmation when dependencies changed after preview", () => {
    const project = commandProject();
    const command = { kind: "selection.remove" as const, refs: [{ kind: "architectureElement" as const, id: "gateway" }] };
    const preview = prepareSystemCanvasCommand(project, command);
    expect(preview.status).toBe("confirmation");
    if (preview.status !== "confirmation") return;
    project.architecture!.flows.push(flowFixture({ id: "telemetry", name: "Telemetry" }));

    const result = executeSystemCanvasCommand(project, command, preview.impactKey);

    expect(result.status).toBe("confirmation");
    if (result.status !== "confirmation") return;
    expect(result.impactKey).not.toBe(preview.impactKey);
    expect(result.affectedRefs).toEqual([
      { kind: "architectureElement", id: "gateway" },
      { kind: "dataFlow", id: "diagnostics" },
      { kind: "dataFlow", id: "telemetry" },
    ]);
    expect(project.architecture?.elements.some(({ id }) => id === "gateway")).toBe(true);
  });

  it("requires confirmation for a multi-removal even when every root is a leaf", () => {
    const project = commandProject();
    project.architecture!.flows.push(flowFixture({ id: "telemetry", name: "Telemetry" }));

    expect(prepareSystemCanvasCommand(project, {
      kind: "selection.remove",
      refs: [{ kind: "dataFlow", id: "telemetry" }, { kind: "dataFlow", id: "diagnostics" }],
    })).toEqual(expect.objectContaining({ status: "confirmation", label: "Remove canvas objects" }));
  });

  it.each([
    [{ kind: "selection.remove", refs: [] }, "Select at least one canvas object to remove."],
    [{ kind: "selection.remove", refs: [{ kind: "architectureElement", id: "missing" }] }, "Canvas object no longer exists."],
    [{ kind: "selection.remove", refs: [{ kind: "asset", id: "asset" }] }, "Only System architecture objects can be removed."],
  ] as const)("rejects invalid removal %#", (command, reason) => {
    expect(prepareSystemCanvasCommand(commandProject(), command as unknown as SystemCanvasCommand)).toEqual(expect.objectContaining({
      status: "rejected",
      reason,
      warnings: [],
    }));
  });

  it.each([
    [{ kind: "group.create", group: { id: "g", lens: "system", name: "Group", memberKeys: [] } }, "Canvas groups are not available yet."],
    [{ kind: "group.rename", id: "g", name: "Group" }, "Canvas groups are not available yet."],
    [{ kind: "group.remove", id: "g" }, "Canvas groups are not available yet."],
    [{ kind: "group.collapse", id: "g", collapsed: true }, "Canvas groups are not available yet."],
    [{ kind: "position.lock", keys: ["architectureElement:gateway"], locked: true }, "Position locks are not available yet."],
  ] as const)("returns a targeted rejection for staged command %#", (command, reason) => {
    const result = prepareSystemCanvasCommand(commandProject(), command as SystemCanvasCommand);
    expect(result).toEqual(expect.objectContaining({ status: "rejected", reason, warnings: [] }));
    expect(result).not.toHaveProperty("project");
  });

  it("rejects an empty paste before cloning", () => {
    const project = commandProject();
    const clone = vi.spyOn(globalThis, "structuredClone");
    try {
      const result = executeSystemCanvasCommand(project, {
        kind: "selection.paste",
        payload: { elements: [], flows: [], positions: {} },
      });

      expect(result).toEqual(expect.objectContaining({
        status: "rejected",
        reason: "Paste contains no insertable canvas objects.",
      }));
      expect(result).not.toHaveProperty("project");
      expect(clone).not.toHaveBeenCalled();
    } finally {
      clone.mockRestore();
    }
  });

  it("inserts a normalized paste atomically with one label and multi-selection", () => {
    const project = commandProject();
    const pastedElements = [
      elementFixture({ id: "copy-gateway", name: "Gateway copy", position: { x: 320, y: 360 } }),
      elementFixture({ id: "copy-cloud", name: "Cloud copy", kind: "externalInteractor", boundaries: [], position: { x: 720, y: 360 } }),
    ];
    const pastedFlow = flowFixture({
      id: "copy-diagnostics",
      sourceId: "copy-gateway",
      targetId: "copy-cloud",
    });
    const command = {
      kind: "selection.paste" as const,
      payload: {
        elements: pastedElements,
        flows: [pastedFlow],
        positions: {
          "copy-gateway": { x: 320, y: 360 },
          "copy-cloud": { x: 720, y: 360 },
        },
      },
    };
    const clone = vi.spyOn(globalThis, "structuredClone");
    try {
      const result = executeSystemCanvasCommand(project, command);

      expect(result.status).toBe("applied");
      if (result.status !== "applied") return;
      expect(result.label).toBe("Paste canvas objects");
      expect(result.announcement).toBe("2 canvas objects pasted");
      expect(result.nextSelection).toEqual({ kind: "elements", ids: ["copy-gateway", "copy-cloud"] });
      expect(result.project.architecture?.elements.slice(-2)).toEqual(pastedElements);
      expect(result.project.architecture?.flows.slice(-1)).toEqual([pastedFlow]);
      expect(result.project.canvasWorkspace?.layouts.system).toEqual(expect.objectContaining({
        "architectureElement:copy-gateway": { x: 320, y: 360 },
        "architectureElement:copy-cloud": { x: 720, y: 360 },
      }));
      expect(project).toEqual(commandProject());
      expect(command.payload).toEqual({
        elements: pastedElements,
        flows: [pastedFlow],
        positions: {
          "copy-gateway": { x: 320, y: 360 },
          "copy-cloud": { x: 720, y: 360 },
        },
      });
      expect(clone).toHaveBeenCalledTimes(1);
    } finally {
      clone.mockRestore();
    }
  });

  it("writes pasted geometry to canonical keys when the System layout already exists", () => {
    const project = commandProject();
    project.canvasWorkspace = {
      schemaVersion: 1,
      layouts: { system: { "architectureElement:gateway": { x: 120, y: 160 } } },
      groups: [],
      collapsedGroupIds: [],
      lockedObjectKeys: [],
      savedViews: [],
    };
    const before = structuredClone(project);

    const result = executeSystemCanvasCommand(project, {
      kind: "selection.paste",
      payload: {
        elements: [elementFixture({ id: "copy-gateway", position: { x: 320, y: 360 } })],
        flows: [],
        positions: { "copy-gateway": { x: 320, y: 360 } },
      },
    });

    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(result.project.canvasWorkspace?.layouts.system).toEqual({
      "architectureElement:gateway": { x: 120, y: 160 },
      "architectureElement:copy-gateway": { x: 320, y: 360 },
    });
    expect(result.project.architecture?.elements.slice(-1)[0]?.position).toEqual({ x: 320, y: 360 });
    expect(result.nextSelection).toEqual({ kind: "elements", ids: ["copy-gateway"] });
    expect(project).toEqual(before);
  });

  it("rejects a paste with colliding ids or unresolved endpoints", () => {
    expect(prepareSystemCanvasCommand(commandProject(), {
      kind: "selection.paste",
      payload: {
        elements: [elementFixture({ id: "gateway" })],
        flows: [],
        positions: { gateway: { x: 20, y: 20 } },
      },
    })).toEqual(expect.objectContaining({ status: "rejected", reason: "Pasted canvas object id already exists." }));

    expect(prepareSystemCanvasCommand(commandProject(), {
      kind: "selection.paste",
      payload: {
        elements: [],
        flows: [flowFixture({ id: "copy-flow", targetId: "missing" })],
        positions: {},
      },
    })).toEqual(expect.objectContaining({ status: "rejected", reason: "Pasted data flow endpoint no longer exists." }));
  });
});
