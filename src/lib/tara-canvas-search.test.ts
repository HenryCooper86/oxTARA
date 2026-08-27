import { describe, expect, it } from "vitest";
import { NODE_HEIGHT, NODE_WIDTH } from "./canvas-geometry";
import { validateArchitecture, type ModelMessage } from "./dfd";
import {
  DEFAULT_CANVAS_LAYERS,
  collectSystemCanvasHits,
  frameCanvasRect,
  rankSystemCanvasHits,
  revealForCanvasHit,
} from "./tara-canvas-search";
import { resolveCanvasGroups } from "./tara-canvas-groups";
import type { ElementSecurityProfile } from "./types";
import { makeProject } from "./__fixtures__/project";

function searchProject() {
  return makeProject({
    architecture: {
      elements: [
        {
          id: "cloud", name: "Connected cloud", kind: "externalInteractor", description: "Remote platform",
          assetId: "asset-cloud", boundaries: [], position: { x: 40, y: 120 },
          security: { authenticated: true, auditLogging: true },
        },
        {
          id: "gateway", name: "Gateway", kind: "process", description: "Routes vehicle traffic",
          boundaries: ["Vehicle perimeter"], position: { x: 1000, y: 600 },
          security: { secureBoot: true, safetyCritical: true },
        },
        {
          id: "powertrain", name: "Powertrain ECU", kind: "process", description: "Controls torque",
          boundaries: ["Vehicle perimeter"], position: { x: 1300, y: 600 },
        },
      ],
      flows: [{
        id: "remote-command", name: "Remote command", sourceId: "cloud", targetId: "gateway", protocol: "mTLS",
        crossesBoundary: true, authenticated: false, description: "Command channel",
        security: { integrityProtected: true, replayProtected: true },
      }],
      boundaries: [{ id: "vehicle", name: "Vehicle perimeter", x: 900, y: 500, width: 800, height: 300 }],
    },
    canvasWorkspace: {
      schemaVersion: 1,
      layouts: { system: { "architectureElement:gateway": { x: 1000, y: 600 } } },
      groups: [{ id: "powertrain", lens: "system", name: "Powertrain", memberKeys: ["architectureElement:gateway"] }],
      collapsedGroupIds: ["powertrain"], lockedObjectKeys: [], savedViews: [],
    },
  });
}

function hits() {
  const project = searchProject();
  return collectSystemCanvasHits(project, validateArchitecture(project.architecture!));
}

function elementHit(id: string) {
  const hit = hits().find((candidate) => candidate.ref.kind === "architectureElement" && candidate.ref.id === id);
  if (!hit) throw new Error(`Missing architecture element hit ${id}`);
  return hit;
}

describe("collectSystemCanvasHits", () => {
  it("indexes hidden System records but never emits another lens", () => {
    const results = hits();

    expect(results.map(({ ref }) => ref.kind)).toEqual(expect.arrayContaining([
      "architectureElement", "dataFlow", "trustBoundary",
    ]));
    expect(new Set(results.map(({ lens }) => lens))).toEqual(new Set(["system"]));
  });

  it("indexes model identifiers, labels, protocols, and only model security-profile fields", () => {
    const gateway = elementHit("gateway");
    const cloud = elementHit("cloud");
    const flow = hits().find((hit) => hit.ref.kind === "dataFlow");

    expect(gateway.searchText).toContain("gateway");
    expect(gateway.searchText).toContain("Process / ECU");
    expect(cloud.searchText).toContain("asset-cloud");
    expect(gateway.searchText).toContain("Vehicle perimeter");
    expect(gateway.searchText).toContain("secureBoot: true");
    expect(gateway.searchText).not.toContain("Secure boot");
    expect(flow?.searchText).toContain("mTLS");
    expect(flow?.searchText).toContain("crossesBoundary: true");
    expect(flow?.searchText).toContain("integrityProtected: true");
  });

  it("uses preferred workspace geometry and validation severity", () => {
    expect(elementHit("gateway")).toEqual(expect.objectContaining({
      rect: { x: 1000, y: 600, width: NODE_WIDTH, height: NODE_HEIGHT },
    }));
    expect(hits().find((hit) => hit.ref.kind === "dataFlow")?.validation).toBe("warning");
  });

  it("does not index non-model security display fields from legacy data", () => {
    const project = searchProject();
    project.architecture!.elements[0].security = {
      secureBoot: true,
      displayLabel: "Secure boot enabled",
    } as unknown as ElementSecurityProfile;

    const cloud = collectSystemCanvasHits(project, validateArchitecture(project.architecture!))
      .find((hit) => hit.ref.id === "cloud");
    expect(cloud?.searchText).toContain("secureBoot: true");
    expect(cloud?.searchText).not.toContain("displayLabel");
  });
});

describe("rankSystemCanvasHits", () => {
  it("keeps label matches ahead of context and security text matches", () => {
    const [gateway, flow] = [elementHit("gateway"), hits().find((hit) => hit.ref.kind === "dataFlow")!];
    const contextOnly = { ...flow, label: "Remote command", context: "Gateway" };

    expect(rankSystemCanvasHits([contextOnly, gateway], "gateway").map((hit) => hit.ref.id)).toEqual([
      "gateway", "remote-command",
    ]);
  });

  it("preserves projection order for an empty query", () => {
    const results = hits();
    expect(rankSystemCanvasHits(results, "")).toEqual(results);
  });

  it.each([
    ["architecture element", "cloud"],
    ["data flow", "remote-command"],
    ["trust boundary", "vehicle"],
  ])("finds the human object-kind term %s without replacing a named object's label", (query, id) => {
    expect(rankSystemCanvasHits(hits(), query).map((hit) => hit.ref.id)).toContain(id);
  });

  it("finds info, warning, and error validation severities but does not index none as a positive state", () => {
    const project = makeProject({
      architecture: {
        elements: [
          { id: "a", name: "Alpha", kind: "process", description: "", boundaries: [], position: { x: 0, y: 0 } },
          { id: "b", name: "Beta", kind: "process", description: "", boundaries: [], position: { x: 200, y: 0 } },
          { id: "c", name: "Gamma", kind: "process", description: "", boundaries: [], position: { x: 400, y: 0 } },
          { id: "d", name: "Delta", kind: "process", description: "", boundaries: [], position: { x: 600, y: 0 } },
        ],
        flows: [],
      },
    });
    const messages: ModelMessage[] = [
      { id: "info-a", severity: "info", title: "Info", detail: "", entity: { kind: "element", id: "a" } },
      { id: "warning-b", severity: "warning", title: "Warning", detail: "", entity: { kind: "element", id: "b" } },
      { id: "error-c", severity: "error", title: "Error", detail: "", entity: { kind: "element", id: "c" } },
    ];
    const results = collectSystemCanvasHits(project, messages);

    expect(rankSystemCanvasHits(results, "info").map((hit) => hit.ref.id)).toEqual(["a"]);
    expect(rankSystemCanvasHits(results, "warning").map((hit) => hit.ref.id)).toEqual(["b"]);
    expect(rankSystemCanvasHits(results, "error").map((hit) => hit.ref.id)).toEqual(["c"]);
    expect(rankSystemCanvasHits(results, "none")).toEqual([]);
  });
});

describe("revealForCanvasHit", () => {
  it("reveals a hidden layer and expands a containing visual group", () => {
    const reveal = revealForCanvasHit(elementHit("gateway"), {
      layers: { ...DEFAULT_CANVAS_LAYERS, elements: false },
      containingGroupId: "powertrain",
    });

    expect(reveal).toEqual({ layer: "elements", expandGroupIds: ["powertrain"] });
  });

  it("derives a collapsed containing group from resolved System groups", () => {
    const reveal = revealForCanvasHit(elementHit("gateway"), {
      layers: DEFAULT_CANVAS_LAYERS,
      resolvedGroups: resolveCanvasGroups(searchProject()),
    });

    expect(reveal).toEqual({ layer: "elements", expandGroupIds: ["powertrain"] });
  });
});

describe("frameCanvasRect", () => {
  it("frames a target with padding inside the bounded world", () => {
    const viewport = frameCanvasRect({ x: 11_950, y: 11_940, width: 156, height: 76 }, { width: 900, height: 600 });

    expect(viewport).toEqual(expect.objectContaining({ k: expect.any(Number) }));
    expect(viewport.k).toBeLessThanOrEqual(2.5);
    expect(viewport.k).toBeGreaterThan(0);
  });
});
