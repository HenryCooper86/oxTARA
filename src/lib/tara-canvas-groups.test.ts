import { describe, expect, it } from "vitest";
import type { DataFlow, Project } from "./types";
import {
  groupMoveCommand,
  groupRect,
  lockedSystemKeys,
  projectFlowThroughGroups,
  resolveCanvasGroups,
} from "./tara-canvas-groups";
import { executeSystemCanvasCommand, prepareSystemCanvasCommand } from "./tara-canvas-commands";

function flowFixture(over: Partial<DataFlow> = {}): DataFlow {
  return {
    id: "crossing",
    name: "Crossing",
    sourceId: "a",
    targetId: "outside",
    protocol: "CAN",
    crossesBoundary: true,
    authenticated: true,
    description: "",
    ...over,
  };
}

function groupProject(): Project {
  return {
    id: "project",
    name: "Grouped project",
    description: "",
    vehicleType: "Vehicle",
    version: "1.0",
    standard: "ISO/SAE 21434",
    createdAt: "2026-08-26T00:00:00.000Z",
    updatedAt: "2026-08-26T00:00:00.000Z",
    items: [],
    controls: [],
    architecture: {
      elements: [
        { id: "a", name: "A", kind: "process", description: "", boundaries: ["Vehicle"], position: { x: 100, y: 200 } },
        { id: "b", name: "B", kind: "dataStore", description: "", boundaries: ["Vehicle"], position: { x: 300, y: 220 } },
        { id: "outside", name: "Outside", kind: "externalInteractor", description: "", boundaries: [], position: { x: 800, y: 200 } },
      ],
      flows: [
        flowFixture({ id: "internal", targetId: "b" }),
        flowFixture(),
      ],
      boundaries: [{ id: "vehicle", name: "Vehicle", x: 40, y: 80, width: 620, height: 420 }],
    },
    canvasWorkspace: {
      schemaVersion: 1,
      layouts: { system: { "architectureElement:b": { x: 400, y: 260 } } },
      groups: [{
        id: "powertrain",
        lens: "system",
        name: "Powertrain",
        memberKeys: ["architectureElement:a", "architectureElement:b", "architectureElement:missing"],
      }],
      collapsedGroupIds: ["powertrain"],
      lockedObjectKeys: ["architectureElement:a", "trustBoundary:vehicle", "architectureElement:missing", "dataFlow:crossing"],
      savedViews: [],
    },
  };
}

describe("TARA Canvas visual groups", () => {
  it("derives expanded and collapsed rectangles from preferred member positions", () => {
    const positions = new Map([
      ["a", { x: 100, y: 200 }],
      ["b", { x: 400, y: 260 }],
    ]);

    expect(groupRect(["a", "b"], positions, false)).toEqual({ x: 76, y: 176, width: 520, height: 184 });
    expect(groupRect(["a", "b"], positions, true)).toEqual({ x: 76, y: 176, width: 172, height: 76 });
  });

  it("prunes stale and nested members without mutating the project", () => {
    const project = groupProject();
    project.canvasWorkspace!.groups[0].memberKeys.push("group:other");
    const before = structuredClone(project);

    const resolved = resolveCanvasGroups(project);

    expect(resolved.groups[0]).toEqual(expect.objectContaining({
      id: "powertrain",
      memberKeys: ["architectureElement:a", "architectureElement:b"],
      memberIds: ["a", "b"],
      expandedRect: { x: 76, y: 176, width: 520, height: 184 },
      rect: { x: 76, y: 176, width: 172, height: 76 },
      collapsed: true,
    }));
    expect(project).toEqual(before);
  });

  it("resolves malformed overlapping memberships exclusively in stable group order", () => {
    const project = groupProject();
    project.canvasWorkspace!.groups.push({
      id: "secondary",
      lens: "system",
      name: "Secondary",
      memberKeys: ["architectureElement:b", "architectureElement:outside"],
    });

    const resolved = resolveCanvasGroups(project);

    expect(resolved.groups.map(({ id, memberIds }) => ({ id, memberIds }))).toEqual([
      { id: "powertrain", memberIds: ["a", "b"] },
      { id: "secondary", memberIds: ["outside"] },
    ]);
    expect(resolved.groupByElementId.get("b")?.id).toBe("powertrain");
  });

  it("omits zero-member groups and retains one-member groups after stale pruning", () => {
    const project = groupProject();
    project.canvasWorkspace!.groups = [
      { id: "empty", lens: "system", name: "Empty", memberKeys: ["architectureElement:missing"] },
      { id: "single", lens: "system", name: "Single", memberKeys: ["architectureElement:a", "architectureElement:missing"] },
    ];
    project.canvasWorkspace!.collapsedGroupIds = ["empty", "single"];

    const resolved = resolveCanvasGroups(project);

    expect(resolved.groups.map(({ id, memberIds, rect }) => ({ id, memberIds, rect }))).toEqual([{
      id: "single",
      memberIds: ["a"],
      rect: { x: 76, y: 176, width: 172, height: 76 },
    }]);
    expect(resolved.groupById.has("empty")).toBe(false);
  });

  it("uses deterministic default positions when grouped members have no stored positions", () => {
    const project = groupProject();
    project.architecture!.elements.forEach((element) => { delete element.position; });
    project.canvasWorkspace!.layouts = {};

    const resolved = resolveCanvasGroups(project);

    expect(resolved.groups[0]).toEqual(expect.objectContaining({
      expandedRect: { x: 10, y: 181, width: 600, height: 124 },
      rect: { x: 10, y: 181, width: 172, height: 76 },
    }));
  });

  it("excludes non-System groups from System resolution without mutating persistence", () => {
    const project = groupProject();
    project.canvasWorkspace!.groups.unshift({
      id: "asset-cluster",
      lens: "assetsHarm",
      name: "Assets",
      memberKeys: ["architectureElement:outside"],
    });
    const before = structuredClone(project.canvasWorkspace);

    expect(resolveCanvasGroups(project).groups.map(({ id }) => id)).toEqual(["powertrain"]);
    expect(project.canvasWorkspace).toEqual(before);
  });

  it("hides internal flows and redirects crossing endpoints through a collapsed proxy", () => {
    const project = groupProject();
    const before = structuredClone(project);
    const resolved = resolveCanvasGroups(project);

    expect(resolved.hiddenElementIds).toEqual(new Set(["a", "b"]));
    expect(resolved.hiddenFlowIds).toEqual(new Set(["internal"]));
    expect(projectFlowThroughGroups(flowFixture(), resolved)).toEqual(expect.objectContaining({
      sourceId: "a",
      targetId: "outside",
      sourceGroupId: "powertrain",
      sourcePosition: { x: 162, y: 214 },
    }));
    expect(project).toEqual(before);
  });

  it("projects both endpoints between two distinct collapsed groups without changing canonical ids", () => {
    const project = groupProject();
    project.architecture!.elements.push({
      id: "remote",
      name: "Remote",
      kind: "externalInteractor",
      description: "",
      boundaries: [],
      position: { x: 1100, y: 260 },
    });
    project.canvasWorkspace!.groups.push({
      id: "external",
      lens: "system",
      name: "External",
      memberKeys: ["architectureElement:outside", "architectureElement:remote"],
    });
    project.canvasWorkspace!.collapsedGroupIds.push("external");

    expect(projectFlowThroughGroups(flowFixture(), resolveCanvasGroups(project))).toEqual(expect.objectContaining({
      sourceId: "a",
      targetId: "outside",
      sourceGroupId: "powertrain",
      targetGroupId: "external",
      sourcePosition: { x: 162, y: 214 },
      targetPosition: { x: 862, y: 214 },
    }));
  });

  it("derives one atomic elements.move command for every group member", () => {
    const project = groupProject();
    project.canvasWorkspace!.lockedObjectKeys = [];
    const before = structuredClone(project);
    const command = groupMoveCommand(project, "powertrain", { x: 50, y: -20 });

    expect(command).toEqual({
      kind: "elements.move",
      positions: {
        a: { x: 150, y: 180 },
        b: { x: 450, y: 240 },
      },
    });
    if (!command) return;
    const result = executeSystemCanvasCommand(project, command);
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(result.project.architecture?.elements.slice(0, 2).map(({ id, position }) => ({ id, position }))).toEqual([
      { id: "a", position: { x: 150, y: 180 } },
      { id: "b", position: { x: 450, y: 240 } },
    ]);
    expect(project).toEqual(before);
  });

  it("rejects the whole group-derived move when one member is locked", () => {
    const project = groupProject();
    project.canvasWorkspace!.lockedObjectKeys = ["architectureElement:b"];
    const command = groupMoveCommand(project, "powertrain", { x: 50, y: -20 });

    expect(command).toBeDefined();
    if (!command) return;
    expect(prepareSystemCanvasCommand(project, command)).toEqual(expect.objectContaining({
      status: "rejected",
      reason: "Unlock 1 position before moving this selection.",
    }));
    expect(project.architecture?.elements.slice(0, 2).map(({ id, position }) => ({ id, position }))).toEqual([
      { id: "a", position: { x: 100, y: 200 } },
      { id: "b", position: { x: 300, y: 220 } },
    ]);
  });

  it("returns only existing System geometry locks", () => {
    expect(lockedSystemKeys(groupProject())).toEqual(new Set([
      "architectureElement:a",
      "trustBoundary:vehicle",
    ]));
  });
});
