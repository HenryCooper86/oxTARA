import { describe, expect, it } from "vitest";
import { makeProject } from "./__fixtures__/project";
import type { Architecture } from "./types";
import {
  emptyCanvasWorkspace,
  pruneCanvasWorkspace,
  readCanvasWorkspace,
  sanitizeCanvasSavedViews,
  systemCanvasArchitecture,
  writeSystemLayout,
} from "./tara-canvas-workspace";

function architectureFixture(): Architecture {
  return {
    elements: [{
      id: "gateway",
      name: "Central gateway",
      kind: "process" as const,
      description: "",
      boundaries: ["Vehicle"],
      position: { x: 120, y: 160 },
    }],
    flows: [],
    boundaries: [{ id: "vehicle", name: "Vehicle", x: 40, y: 80, width: 600, height: 400 }],
  };
}

describe("persisted TARA Canvas workspace", () => {
  it("reads an absent workspace without mutating a legacy project", () => {
    const project = makeProject({ architecture: architectureFixture() });
    const before = structuredClone(project);

    expect(readCanvasWorkspace(project)).toEqual(emptyCanvasWorkspace());
    expect(project).toEqual(before);
  });

  it("removes malformed persisted entries while preserving valid workspace state", () => {
    const project = makeProject({
      architecture: architectureFixture(),
      canvasWorkspace: {
        schemaVersion: 1,
        layouts: {
          system: {
            "architectureElement:gateway": { x: 640, y: 320 },
            "architectureElement:bad": { x: Number.NaN, y: 10 },
          },
          threats: { "threatScenario:bad": { x: 1, y: Infinity } },
        },
        groups: [
          { id: "vehicle-group", lens: "system", name: "Vehicle", memberKeys: ["architectureElement:gateway", "asset:engine", "architectureElement:gateway"] },
          { id: "vehicle-group", lens: "unknown" as "system", name: "Bad", memberKeys: [] },
        ],
        collapsedGroupIds: ["vehicle-group", "vehicle-group", "missing"],
        lockedObjectKeys: ["architectureElement:gateway", "architectureElement:gateway", "not-a-key"],
        savedViews: [{
          id: "overview",
          name: "Overview",
          lens: "system",
          viewport: { x: 20, y: -10, k: 99 },
          layers: { elements: true, flows: true, trustBoundaries: true, analystGroups: true, labels: true, warnings: true },
          overlay: "risk",
          overlayLens: { stride: "all", focus: "all" },
          collapsedGroupIds: ["vehicle-group", "vehicle-group"],
        }],
      },
    });

    expect(readCanvasWorkspace(project)).toEqual({
      schemaVersion: 1,
      layouts: { system: { "architectureElement:gateway": { x: 640, y: 320 } } },
      groups: [{ id: "vehicle-group", lens: "system", name: "Vehicle", memberKeys: ["architectureElement:gateway"] }],
      collapsedGroupIds: ["vehicle-group", "missing"],
      lockedObjectKeys: ["architectureElement:gateway"],
      savedViews: [{
        id: "overview",
        name: "Overview",
        lens: "system",
        viewport: { x: 20, y: -10, k: 2.5 },
        layers: { elements: true, flows: true, trustBoundaries: true, analystGroups: true, labels: true, warnings: true },
        overlay: "risk",
        overlayLens: { stride: "all", focus: "all" },
        collapsedGroupIds: ["vehicle-group"],
      }],
    });
  });

  it("sanitizes saved-view fields and stale System presentation references without discarding a valid future lens", () => {
    const project = makeProject({
      architecture: architectureFixture(),
      canvasWorkspace: {
        schemaVersion: 1,
        layouts: {},
        groups: [
          { id: "system-group", lens: "system", name: "System", memberKeys: ["architectureElement:gateway"] },
          { id: "asset-group", lens: "assetsHarm", name: "Assets", memberKeys: ["architectureElement:gateway"] },
        ],
        collapsedGroupIds: [],
        lockedObjectKeys: [],
        savedViews: [],
      },
    });

    expect(sanitizeCanvasSavedViews(project, [
      { id: "  ", name: "Discard id", lens: "system", viewport: { x: 0, y: 0, k: 1 }, layers: { elements: true, flows: true, trustBoundaries: true, analystGroups: true, labels: true, warnings: true }, overlay: "none", overlayLens: { stride: "all", focus: "all" }, collapsedGroupIds: [] },
      { id: "bad-name", name: "  ", lens: "system", viewport: { x: 0, y: 0, k: 1 }, layers: { elements: true, flows: true, trustBoundaries: true, analystGroups: true, labels: true, warnings: true }, overlay: "none", overlayLens: { stride: "all", focus: "all" }, collapsedGroupIds: [] },
      { id: "bad-viewport", name: "Discard viewport", lens: "system", viewport: { x: 0, y: Number.NaN, k: 1 }, layers: { elements: true, flows: true, trustBoundaries: true, analystGroups: true, labels: true, warnings: true }, overlay: "none", overlayLens: { stride: "all", focus: "all" }, collapsedGroupIds: [] },
      { id: " review ", name: " Review ", lens: "system", viewport: { x: 20, y: -10, k: 99 }, layers: { elements: true, flows: true, trustBoundaries: true, analystGroups: true, labels: true, warnings: true }, overlay: "none", overlayLens: { stride: "all", focus: "all" }, collapsedGroupIds: ["system-group", "missing", "system-group"], selected: { kind: "architectureElement", id: "missing" } },
      { id: "review", name: "Duplicate", lens: "system", viewport: { x: 0, y: 0, k: 1 }, layers: { elements: true, flows: true, trustBoundaries: true, analystGroups: true, labels: true, warnings: true }, overlay: "none", overlayLens: { stride: "all", focus: "all" }, collapsedGroupIds: [] },
      { id: " assets ", name: " Assets ", lens: "assetsHarm", viewport: { x: 8, y: 4, k: 1 }, layers: { elements: false, flows: true, trustBoundaries: true, analystGroups: true, labels: true, warnings: false }, overlay: "coverage", overlayLens: { stride: "tampering", focus: "unmitigated" }, collapsedGroupIds: ["asset-group", "system-group"], selected: { kind: "asset", id: project.items[0].assets[0].id } },
    ])).toEqual([
      {
        id: "review",
        name: "Review",
        lens: "system",
        viewport: { x: 20, y: -10, k: 2.5 },
        layers: { elements: true, flows: true, trustBoundaries: true, analystGroups: true, labels: true, warnings: true },
        overlay: "none",
        overlayLens: { stride: "all", focus: "all" },
        collapsedGroupIds: ["system-group"],
      },
      {
        id: "assets",
        name: "Assets",
        lens: "assetsHarm",
        viewport: { x: 8, y: 4, k: 1 },
        layers: { elements: false, flows: true, trustBoundaries: true, analystGroups: true, labels: true, warnings: false },
        overlay: "coverage",
        overlayLens: { stride: "tampering", focus: "unmitigated" },
        collapsedGroupIds: ["asset-group"],
        selected: { kind: "asset", id: project.items[0].assets[0].id },
      },
    ]);
  });

  it("sanitizes and prunes ordered saved-view selections without losing the next primary", () => {
    const project = makeProject({
      architecture: {
        ...architectureFixture(),
        elements: [
          architectureFixture().elements[0],
          { id: "sensor", name: "Sensor", kind: "externalInteractor", description: "", boundaries: [], position: { x: 400, y: 160 } },
        ],
      },
      canvasWorkspace: {
        schemaVersion: 1,
        layouts: {}, groups: [], collapsedGroupIds: [], lockedObjectKeys: [],
        savedViews: [{
          id: "review",
          name: "Review",
          lens: "system",
          viewport: { x: 0, y: 0, k: 1 },
          layers: { elements: true, flows: true, trustBoundaries: true, analystGroups: true, labels: true, warnings: true },
          overlay: "none",
          overlayLens: { stride: "all", focus: "all" },
          collapsedGroupIds: [],
          selected: { kind: "architectureElement", id: "sensor" },
          selection: [
            { kind: "architectureElement", id: "gateway" },
            { kind: "architectureElement", id: "sensor" },
            { kind: "architectureElement", id: "gateway" },
          ],
        }],
      },
    });

    expect(readCanvasWorkspace(project).savedViews[0]).toEqual(expect.objectContaining({
      selected: { kind: "architectureElement", id: "gateway" },
      selection: [
        { kind: "architectureElement", id: "gateway" },
        { kind: "architectureElement", id: "sensor" },
      ],
    }));

    pruneCanvasWorkspace(project, [{ kind: "architectureElement", id: "gateway" }]);

    expect(project.canvasWorkspace?.savedViews[0]).toEqual(expect.objectContaining({
      selected: { kind: "architectureElement", id: "sensor" },
    }));
    expect(project.canvasWorkspace?.savedViews[0].selection).toBeUndefined();
  });

  it("keeps System multi-selection only when every ordered ref is a valid architecture element", () => {
    const architecture = architectureFixture();
    architecture.elements.push({ id: "sensor", name: "Sensor", kind: "externalInteractor", description: "", boundaries: [], position: { x: 400, y: 160 } });
    architecture.flows.push({ id: "flow-1", name: "Telemetry", sourceId: "gateway", targetId: "sensor", protocol: "CAN", crossesBoundary: false, authenticated: false, description: "" });
    const project = makeProject({ architecture });
    const base = {
      name: "Selection", lens: "system" as const, viewport: { x: 0, y: 0, k: 1 },
      layers: { elements: true, flows: true, trustBoundaries: true, analystGroups: true, labels: true, warnings: true },
      overlay: "none", overlayLens: { stride: "all", focus: "all" }, collapsedGroupIds: [],
    };

    const [mixed, flows, elements] = sanitizeCanvasSavedViews(project, [
      { ...base, id: "mixed", selected: { kind: "dataFlow", id: "flow-1" }, selection: [{ kind: "architectureElement", id: "gateway" }, { kind: "dataFlow", id: "flow-1" }] },
      { ...base, id: "flows", selected: { kind: "trustBoundary", id: "vehicle" }, selection: [{ kind: "dataFlow", id: "flow-1" }, { kind: "trustBoundary", id: "vehicle" }] },
      { ...base, id: "elements", selected: { kind: "architectureElement", id: "sensor" }, selection: [{ kind: "architectureElement", id: "sensor" }, { kind: "architectureElement", id: "gateway" }] },
    ]);

    expect(mixed).toEqual(expect.objectContaining({ selected: { kind: "dataFlow", id: "flow-1" } }));
    expect(mixed.selection).toBeUndefined();
    expect(flows).toEqual(expect.objectContaining({ selected: { kind: "trustBoundary", id: "vehicle" } }));
    expect(flows.selection).toBeUndefined();
    expect(elements).toEqual(expect.objectContaining({
      selected: { kind: "architectureElement", id: "sensor" },
      selection: [{ kind: "architectureElement", id: "sensor" }, { kind: "architectureElement", id: "gateway" }],
    }));

    project.canvasWorkspace = {
      schemaVersion: 1, layouts: {}, groups: [], collapsedGroupIds: [], lockedObjectKeys: [], savedViews: [flows],
    };
    pruneCanvasWorkspace(project, [{ kind: "dataFlow", id: "flow-1" }]);
    expect(project.canvasWorkspace.savedViews[0]).toEqual(expect.objectContaining({
      selected: { kind: "trustBoundary", id: "vehicle" },
    }));
    expect(project.canvasWorkspace.savedViews[0].selection).toBeUndefined();
  });

  it("preserves structurally valid future-lens selection arrays without applying System existence rules", () => {
    const project = makeProject({ architecture: architectureFixture() });
    const [view] = sanitizeCanvasSavedViews(project, [{
      id: "future", name: "Future", lens: "assetsHarm", viewport: { x: 0, y: 0, k: 1 },
      layers: { elements: true, flows: true, trustBoundaries: true, analystGroups: true, labels: true, warnings: true },
      overlay: "none", overlayLens: { stride: "all", focus: "all" }, collapsedGroupIds: [],
      selection: [{ kind: "asset", id: "future-primary" }, { kind: "dataFlow", id: "future-flow" }],
    }]);
    expect(view.selection).toEqual([
      { kind: "asset", id: "future-primary" },
      { kind: "dataFlow", id: "future-flow" },
    ]);
    expect(view.selected).toEqual({ kind: "asset", id: "future-primary" });
  });

  it("preserves valid non-System groups for their owning lens", () => {
    const project = makeProject({
      canvasWorkspace: {
        schemaVersion: 1,
        layouts: {},
        groups: [{
          id: "asset-cluster",
          lens: "assetsHarm",
          name: "Assets",
          memberKeys: ["architectureElement:gateway"],
        }],
        collapsedGroupIds: [],
        lockedObjectKeys: [],
        savedViews: [],
      },
    });

    expect(readCanvasWorkspace(project).groups).toEqual([{
      id: "asset-cluster",
      lens: "assetsHarm",
      name: "Assets",
      memberKeys: ["architectureElement:gateway"],
    }]);
  });

  it("prefers valid System workspace geometry over legacy element positions", () => {
    const project = makeProject({
      architecture: architectureFixture(),
      canvasWorkspace: {
        schemaVersion: 1,
        layouts: { system: { "architectureElement:gateway": { x: 640, y: 320 } } },
        groups: [], collapsedGroupIds: [], lockedObjectKeys: [], savedViews: [],
      },
    });

    expect(systemCanvasArchitecture(project).elements[0].position).toEqual({ x: 640, y: 320 });
  });

  it("dual-writes a System move to workspace and legacy geometry", () => {
    const project = makeProject({ architecture: architectureFixture() });

    writeSystemLayout(project, { "architectureElement:gateway": { x: 720, y: 400 } });

    expect(project.canvasWorkspace?.layouts.system?.["architectureElement:gateway"]).toEqual({ x: 720, y: 400 });
    expect(project.architecture?.elements[0].position).toEqual({ x: 720, y: 400 });
  });

  it("seeds all legacy System geometry before the first single-object spatial write", () => {
    const project = makeProject({
      architecture: {
        elements: [
          { id: "gateway", name: "Gateway", kind: "process", description: "", boundaries: ["Vehicle"], position: { x: 120, y: 160 } },
          { id: "sensor", name: "Wheel sensor", kind: "externalInteractor", description: "", boundaries: ["Vehicle"], position: { x: 420, y: 280 } },
        ],
        flows: [],
        boundaries: [
          { id: "vehicle", name: "Vehicle", x: 40, y: 80, width: 600, height: 400 },
          { id: "powertrain", name: "Powertrain", x: 120, y: 140, width: 300, height: 220 },
        ],
      },
    });

    writeSystemLayout(project, { "architectureElement:gateway": { x: 720, y: 400 } });

    expect(project.canvasWorkspace?.layouts.system).toEqual({
      "architectureElement:gateway": { x: 720, y: 400 },
      "architectureElement:sensor": { x: 420, y: 280 },
      "trustBoundary:vehicle": { x: 40, y: 80, width: 600, height: 400 },
      "trustBoundary:powertrain": { x: 120, y: 140, width: 300, height: 220 },
    });
  });

  it("dual-writes trust-boundary rectangles by object key", () => {
    const project = makeProject({ architecture: architectureFixture() });

    writeSystemLayout(project, { "trustBoundary:vehicle": { x: 80, y: 120, width: 720, height: 480 } });

    expect(project.canvasWorkspace?.layouts.system?.["trustBoundary:vehicle"]).toEqual({ x: 80, y: 120, width: 720, height: 480 });
    expect(project.architecture?.boundaries?.[0]).toEqual({ id: "vehicle", name: "Vehicle", x: 80, y: 120, width: 720, height: 480 });
  });
});
