import { describe, expect, it } from "vitest";
import type { DataFlow, Project } from "./types";
import {
  groupRect,
  lockedSystemKeys,
  projectFlowThroughGroups,
  resolveCanvasGroups,
} from "./tara-canvas-groups";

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

  it("returns only existing System geometry locks", () => {
    expect(lockedSystemKeys(groupProject())).toEqual(new Set([
      "architectureElement:a",
      "trustBoundary:vehicle",
    ]));
  });
});
