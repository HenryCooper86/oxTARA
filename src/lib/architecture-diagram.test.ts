// The report figure's model. What matters here is not pixel values but the
// properties a printed diagram has to hold: it is framed around its content,
// it never draws a line into a deleted element, and it agrees with the canvas
// because it is built from the same geometry functions.
import { describe, expect, it } from "vitest";
import { buildArchitectureDiagram, renderArchitectureSvg } from "./architecture-diagram";
import { renderDiagramPng } from "./diagram-png";
import { NODE_HEIGHT, NODE_WIDTH } from "./canvas-geometry";
import type { Architecture, ArchElement, DataFlow, TrustBoundaryRegion } from "./types";

function el(id: string, x: number, y: number, boundaries: string[] = []): ArchElement {
  return { id, name: id, kind: "process", description: "", boundaries, position: { x, y } };
}

function flow(id: string, sourceId: string, targetId: string): DataFlow {
  return { id, name: id, sourceId, targetId, protocol: "CAN", crossesBoundary: false, authenticated: false, description: "" };
}

describe("buildArchitectureDiagram", () => {
  it("returns an empty model when there is no architecture", () => {
    const diagram = buildArchitectureDiagram(undefined);
    expect(diagram.nodes).toEqual([]);
    expect(diagram.width).toBe(0);
  });

  it("returns an empty model for an architecture with no elements", () => {
    expect(buildArchitectureDiagram({ elements: [], flows: [] }).nodes).toEqual([]);
  });

  // A diagram whose author dragged everything to x=4000 must still print as a
  // full-page figure, not a mostly-empty page with the system in one corner.
  it("frames the content wherever it sits in the world", () => {
    const near: Architecture = { elements: [el("a", 0, 0), el("b", 400, 200)], flows: [] };
    const far: Architecture = { elements: [el("a", 4000, 3000), el("b", 4400, 3200)], flows: [] };
    const nearDiagram = buildArchitectureDiagram(near);
    const farDiagram = buildArchitectureDiagram(far);
    expect(farDiagram.width).toBe(nearDiagram.width);
    expect(farDiagram.height).toBe(nearDiagram.height);
    // And the content lands at the same place inside the frame.
    expect(farDiagram.nodes[0].x).toBe(nearDiagram.nodes[0].x);
    expect(farDiagram.nodes[0].y).toBe(nearDiagram.nodes[0].y);
  });

  it("leaves padding around the content", () => {
    const diagram = buildArchitectureDiagram({ elements: [el("a", 0, 0)], flows: [] });
    expect(diagram.nodes[0].x).toBeGreaterThan(0);
    expect(diagram.width).toBeGreaterThan(NODE_WIDTH);
    expect(diagram.height).toBeGreaterThan(NODE_HEIGHT);
  });

  it("includes a zone wider than its members in the frame", () => {
    const architecture: Architecture = {
      elements: [el("a", 200, 200, ["Zone"])],
      flows: [],
      boundaries: [{ id: "z1", name: "Zone", x: 0, y: 0, width: 2000, height: 900 } as TrustBoundaryRegion],
    };
    const diagram = buildArchitectureDiagram(architecture);
    expect(diagram.width).toBeGreaterThanOrEqual(2000);
    expect(diagram.zones[0].x).toBeGreaterThan(0);
  });

  it("carries one node per element and one edge per resolvable flow", () => {
    const architecture: Architecture = {
      elements: [el("a", 0, 0), el("b", 400, 0)],
      flows: [flow("f1", "a", "b")],
    };
    const diagram = buildArchitectureDiagram(architecture);
    expect(diagram.nodes.map((node) => node.id)).toEqual(["a", "b"]);
    expect(diagram.edges).toHaveLength(1);
    expect(diagram.edges[0].path.startsWith("M ")).toBe(true);
  });

  // Same rule the canvas applies: a flow whose endpoint was deleted is skipped
  // rather than drawn into nothing.
  it("skips a flow whose endpoint no longer exists", () => {
    const architecture: Architecture = {
      elements: [el("a", 0, 0)],
      flows: [flow("ghost", "a", "missing")],
    };
    expect(buildArchitectureDiagram(architecture).edges).toEqual([]);
  });

  it("derives zones from name tags when the project stores no geometry", () => {
    const architecture: Architecture = {
      elements: [el("a", 100, 100, ["Vehicle perimeter"])],
      flows: [],
    };
    const diagram = buildArchitectureDiagram(architecture);
    expect(diagram.zones.map((zone) => zone.name)).toEqual(["Vehicle perimeter"]);
  });

  it("prefers stored zone geometry over derived boxes", () => {
    const architecture: Architecture = {
      elements: [el("a", 100, 100, ["Vehicle perimeter"])],
      flows: [],
      boundaries: [{ id: "z1", name: "Custom", x: 0, y: 0, width: 800, height: 400 }],
    };
    expect(buildArchitectureDiagram(architecture).zones.map((z) => z.name)).toEqual(["Custom"]);
  });

  it("reports nesting depth so the renderer can paint children over parents", () => {
    const architecture: Architecture = {
      elements: [el("a", 200, 200)],
      flows: [],
      boundaries: [
        { id: "outer", name: "Outer", x: 0, y: 0, width: 1000, height: 800 },
        { id: "inner", name: "Inner", x: 100, y: 100, width: 400, height: 300 },
      ],
    };
    const byId = new Map(buildArchitectureDiagram(architecture).zones.map((z) => [z.id, z.depth]));
    expect(byId.get("outer")).toBe(0);
    expect(byId.get("inner")).toBe(1);
  });

  it("labels a flow by name, falling back to protocol", () => {
    const named = { ...flow("f1", "a", "b"), name: "Chassis control" };
    const unnamed = { ...flow("f2", "a", "b"), name: "" };
    const architecture: Architecture = { elements: [el("a", 0, 0), el("b", 500, 0)], flows: [named, unnamed] };
    const labels = buildArchitectureDiagram(architecture).edges.map((edge) => edge.label);
    expect(labels).toEqual(["Chassis control", "CAN"]);
  });

  it("is deterministic", () => {
    const architecture: Architecture = {
      elements: [el("a", 0, 0), el("b", 400, 120)],
      flows: [flow("f1", "a", "b")],
    };
    expect(buildArchitectureDiagram(architecture)).toEqual(buildArchitectureDiagram(architecture));
  });

  it("places unpositioned elements rather than dropping them", () => {
    const architecture: Architecture = {
      elements: [{ id: "a", name: "A", kind: "process", description: "", boundaries: [] }],
      flows: [],
    };
    const diagram = buildArchitectureDiagram(architecture);
    expect(diagram.nodes).toHaveLength(1);
    expect(Number.isFinite(diagram.nodes[0].x)).toBe(true);
  });

  it("renders a self-contained XML-escaped SVG document and deterministic valid PNG fallback", () => {
    const architecture: Architecture = {
      elements: [
        { ...el("gw", 0, 0, ["Vehicle perimeter"]), name: "Central <Gateway> & TCU" },
        { ...el("bms", 420, 120, ["Vehicle perimeter"]), name: "BMS Controller" },
      ],
      flows: [{ ...flow("f1", "gw", "bms"), name: "CAN-FD & Auth" }],
    };
    const diagram = buildArchitectureDiagram(architecture);
    const svg = renderArchitectureSvg(diagram);
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain("Central &lt;Gateway&gt; &amp; TCU");
    expect(svg).toContain("CAN-FD &amp; Auth");
    expect(svg).toContain('data-zone=');
    expect(svg).toContain('data-edge="f1"');
    expect(renderArchitectureSvg(undefined)).toBe("");

    const { png, width, height } = renderDiagramPng(diagram);
    // Valid PNG magic header + IHDR + IDAT + IEND chunks
    expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    const text = new TextDecoder("latin1").decode(png);
    expect(text).toContain("IHDR");
    expect(text).toContain("IDAT");
    expect(text).toContain("IEND");
    expect(width).toBeGreaterThan(0);
    expect(height).toBeGreaterThan(0);
    // Deterministic across repeated calls
    expect([...renderDiagramPng(diagram).png]).toEqual([...png]);
  });
});
