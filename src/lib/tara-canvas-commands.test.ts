import { describe, expect, it } from "vitest";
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

  it.each([
    [{ kind: "selection.remove", refs: [{ kind: "architectureElement", id: "gateway" }] }, "Selection removal is not available yet."],
    [{ kind: "selection.paste", payload: { elements: [], flows: [], positions: {} } }, "Canvas paste is not available yet."],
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
});
