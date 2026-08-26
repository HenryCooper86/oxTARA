import { describe, expect, it } from "vitest";
import { makeProject } from "./__fixtures__/project";
import { projectSystemLens } from "./tara-canvas-projection";

describe("projectSystemLens", () => {
  it("projects architecture objects with stable identities without mutating the project", () => {
    const project = makeProject({
      architecture: {
        elements: [
          { id: "cloud", name: "Connected cloud", kind: "externalInteractor", description: "", boundaries: [], position: { x: 40, y: 80 } },
          { id: "gateway", name: "Central gateway", kind: "process", description: "", boundaries: ["Vehicle perimeter"], position: { x: 360, y: 80 } },
        ],
        flows: [{
          id: "remote-command",
          name: "Remote command",
          sourceId: "cloud",
          targetId: "gateway",
          protocol: "mTLS",
          crossesBoundary: true,
          authenticated: true,
          description: "",
        }],
        boundaries: [{ id: "vehicle", name: "Vehicle perimeter", x: 300, y: 20, width: 420, height: 260 }],
      },
    });
    const before = structuredClone(project);

    const projection = projectSystemLens(project);

    expect(projection.lens).toBe("system");
    expect(projection.nodes.map((node) => node.key)).toEqual([
      "architectureElement:cloud",
      "architectureElement:gateway",
    ]);
    expect(projection.nodes[1]).toEqual(expect.objectContaining({
      label: "Central gateway",
      secondaryLabel: "Process / ECU",
      position: { x: 360, y: 80 },
    }));
    expect(projection.edges).toEqual([
      expect.objectContaining({
        key: "dataFlow:remote-command",
        sourceKey: "architectureElement:cloud",
        targetKey: "architectureElement:gateway",
        secondaryLabel: "mTLS",
      }),
    ]);
    expect(projection.groups[0]).toEqual(expect.objectContaining({
      key: "trustBoundary:vehicle",
      label: "Vehicle perimeter",
      rect: { x: 300, y: 20, width: 420, height: 260 },
    }));
    expect(projection.issues).toEqual([]);
    expect(project).toEqual(before);
  });

  it("excludes a broken flow and returns an advisory issue for it", () => {
    const project = makeProject({
      architecture: {
        elements: [{ id: "gateway", name: "Gateway", kind: "process", description: "", boundaries: [] }],
        flows: [{
          id: "broken",
          name: "Broken flow",
          sourceId: "gateway",
          targetId: "missing",
          protocol: "CAN",
          crossesBoundary: false,
          authenticated: false,
          description: "",
        }],
      },
    });

    const projection = projectSystemLens(project);

    expect(projection.edges).toEqual([]);
    expect(projection.issues).toEqual([{
      key: "projection:dataFlow:broken:missing-endpoint",
      summary: "Broken flow has a missing endpoint.",
      refs: [{ kind: "dataFlow", id: "broken" }],
    }]);
  });

  it("uses persisted System workspace geometry without mutating the project", () => {
    const project = makeProject({
      architecture: {
        elements: [{ id: "gateway", name: "Gateway", kind: "process", description: "", boundaries: [], position: { x: 120, y: 160 } }],
        flows: [],
      },
      canvasWorkspace: {
        schemaVersion: 1,
        layouts: { system: { "architectureElement:gateway": { x: 640, y: 320 } } },
        groups: [], collapsedGroupIds: [], lockedObjectKeys: [], savedViews: [],
      },
    });
    const before = structuredClone(project);

    const projection = projectSystemLens(project);

    expect(projection.nodes[0].position).toEqual({ x: 640, y: 320 });
    expect(project).toEqual(before);
  });
});
