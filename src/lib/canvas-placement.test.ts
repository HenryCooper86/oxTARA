// Keyboard stencil placement. vitest's "node" environment has no DOM, so the
// palette button and the focus hand-off are covered through the pure pieces
// they are built from: the click-detail test that distinguishes Enter/Space
// from a pointer click, and the position/announcement planners.
import { describe, expect, it } from "vitest";
import { membershipFor, resolveRegions } from "./canvas-boundaries";
import { NODE_HEIGHT, NODE_WIDTH, positionsFor } from "./canvas-geometry";
import {
  PLACEMENT_GAP,
  findFreePlacement,
  isKeyboardActivation,
  planKeyboardStencilPlacement,
  stencilPlacedAnnouncement,
  viewportCentre,
} from "./canvas-placement";
import { CANVAS_WORLD_MAX, rectsIntersect } from "./canvas-viewport";
import type { Architecture, ArchElement } from "./types";

function el(id: string, x: number, y: number): ArchElement {
  return { id, name: id, kind: "process", description: "", boundaries: [], position: { x, y } };
}

function model(elements: ArchElement[], boundaries: Architecture["boundaries"] = []): Architecture {
  return { diagramName: "t", elements, flows: [], boundaries } as unknown as Architecture;
}

const rectAt = (p: { x: number; y: number }) => ({ x: p.x, y: p.y, width: NODE_WIDTH, height: NODE_HEIGHT });

describe("isKeyboardActivation", () => {
  it("treats a zero-detail click (Enter, Space, AT activation) as keyboard and a pointer click as not", () => {
    expect(isKeyboardActivation(0)).toBe(true);
    expect(isKeyboardActivation(1)).toBe(false);
    expect(isKeyboardActivation(2)).toBe(false);
  });
});

describe("viewportCentre", () => {
  it("maps the frame centre through the viewport", () => {
    expect(viewportCentre({ x: 100, y: 50, k: 2 }, { width: 800, height: 400 })).toEqual({ x: 150, y: 75 });
  });
  it("falls back to a default frame before the canvas is measured", () => {
    const centre = viewportCentre({ x: 0, y: 0, k: 1 }, { width: 0, height: 0 });
    expect(centre.x).toBeGreaterThan(0);
    expect(centre.y).toBeGreaterThan(0);
  });
});

describe("findFreePlacement", () => {
  it("centres the node on the requested point, on the grid, when nothing is there", () => {
    const position = findFreePlacement(model([]), { x: 500, y: 300 });
    expect(position).toEqual({ x: 416, y: 264 });
  });

  it("nudges off an element occupying the centre, leaving a gap", () => {
    const architecture = model([el("a", 416, 264)]);
    const position = findFreePlacement(architecture, { x: 500, y: 300 });
    expect(rectsIntersect(rectAt(position), rectAt({ x: 416, y: 264 }))).toBe(false);
    const gapX = Math.max(position.x - (416 + NODE_WIDTH), 416 - (position.x + NODE_WIDTH));
    const gapY = Math.max(position.y - (264 + NODE_HEIGHT), 264 - (position.y + NODE_HEIGHT));
    expect(Math.max(gapX, gapY)).toBeGreaterThanOrEqual(PLACEMENT_GAP);
  });

  it("never overlaps any element when several placements stack at the same centre", () => {
    let architecture = model([]);
    for (let index = 0; index < 8; index += 1) {
      const position = findFreePlacement(architecture, { x: 500, y: 300 });
      for (const existing of architecture.elements) {
        expect(rectsIntersect(rectAt(position), rectAt(existing.position!))).toBe(false);
      }
      architecture = model([...architecture.elements, el(`n${index}`, position.x, position.y)]);
    }
  });

  it("stays inside the world bounds", () => {
    const low = findFreePlacement(model([]), { x: -500, y: -500 });
    expect(low.x).toBeGreaterThanOrEqual(0);
    expect(low.y).toBeGreaterThanOrEqual(0);
    const high = findFreePlacement(model([]), { x: CANVAS_WORLD_MAX * 2, y: CANVAS_WORLD_MAX * 2 });
    expect(high.x + NODE_WIDTH).toBeLessThanOrEqual(CANVAS_WORLD_MAX);
    expect(high.y + NODE_HEIGHT).toBeLessThanOrEqual(CANVAS_WORLD_MAX);
  });

  it("keeps the trust zone the centre spot would be in when a free spot in that zone exists", () => {
    const zone = { id: "z", name: "Zone", x: 0, y: 0, width: 900, height: 500 };
    const architecture = model([el("a", 416, 264)], [zone]);
    const position = findFreePlacement(architecture, { x: 500, y: 300 });
    const regions = resolveRegions(architecture.boundaries, architecture.elements, positionsFor(architecture), NODE_WIDTH, NODE_HEIGHT);
    expect(membershipFor(regions, rectAt(position))).toEqual(["Zone"]);
  });

  it("falls back to the nearest free spot outside a zone that is completely full", () => {
    const zone = { id: "z", name: "Tiny", x: 400, y: 250, width: 200, height: 110 };
    const architecture = model([el("a", 416, 264)], [zone]);
    const position = findFreePlacement(architecture, { x: 500, y: 300 });
    expect(rectsIntersect(rectAt(position), rectAt({ x: 416, y: 264 }))).toBe(false);
  });
});

describe("planKeyboardStencilPlacement", () => {
  it("places at the centre of the panned and zoomed view", () => {
    const viewport = { x: -1000, y: -400, k: 1 };
    const frame = { width: 800, height: 600 };
    const position = planKeyboardStencilPlacement(model([]), viewport, frame);
    // World centre is (1400, 700); the node is centred there on the 8px grid.
    expect(position).toEqual({ x: 1312, y: 664 });
  });
});

describe("stencilPlacedAnnouncement", () => {
  it("names the element and the move keys", () => {
    expect(stencilPlacedAnnouncement("Gateway ECU")).toBe("Added Gateway ECU. Use Alt plus arrow keys to move it, or Delete to remove it.");
  });
});
