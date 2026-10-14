// Trust-boundary geometry. As with canvas-viewport.test.ts, this is the only
// place any of it is checked: vitest's "node" environment has no DOM, so the
// resize grips and boundary drags cannot be exercised through the component.
import { describe, expect, it } from "vitest";
import {
  coverage,
  deriveRegions,
  materializeRegions,
  membershipFor,
  MEMBERSHIP_COVERAGE,
  MIN_BOUNDARY_SIZE,
  nestingDepth,
  normalizeRegion,
  resizeRegion,
  resolveRegions,
  type BoundaryRect,
} from "./canvas-boundaries";
import type { ArchElement, CanvasPosition, TrustBoundaryRegion } from "./types";

const NODE_W = 172;
const NODE_H = 76;

function el(id: string, boundaries: string[] = [], kind: ArchElement["kind"] = "process"): ArchElement {
  return { id, name: id, kind, description: "", boundaries };
}

function region(id: string, name: string, rect: BoundaryRect): TrustBoundaryRegion {
  return { id, name, ...rect };
}

describe("deriveRegions", () => {
  const positions = new Map<string, CanvasPosition>([
    ["a", { x: 100, y: 100 }],
    ["b", { x: 400, y: 200 }],
  ]);

  it("wraps every element sharing a tag", () => {
    const regions = deriveRegions([el("a", ["Perimeter"]), el("b", ["Perimeter"])], positions, NODE_W, NODE_H);
    expect(regions).toHaveLength(1);
    const [perimeter] = regions;
    expect(perimeter.name).toBe("Perimeter");
    // Spans from a's left edge to b's right edge, plus padding.
    expect(perimeter.x).toBe(100 - 24);
    expect(perimeter.x + perimeter.width).toBe(400 + NODE_W + 24);
  });

  it("gives a region a stable id derived from its name", () => {
    const once = deriveRegions([el("a", ["Perimeter"])], positions, NODE_W, NODE_H);
    const again = deriveRegions([el("a", ["Perimeter"])], positions, NODE_W, NODE_H);
    expect(once[0].id).toBe(again[0].id);
  });

  // A trustBoundary-kind element is the boundary, not a member of one.
  it("skips trustBoundary elements", () => {
    const regions = deriveRegions([el("a", ["Perimeter"], "trustBoundary")], positions, NODE_W, NODE_H);
    expect(regions).toHaveLength(0);
  });

  it("ignores a tagged element with no position", () => {
    const regions = deriveRegions([el("ghost", ["Perimeter"])], new Map(), NODE_W, NODE_H);
    expect(regions).toHaveLength(0);
  });

  it("produces one region per distinct tag", () => {
    const regions = deriveRegions(
      [el("a", ["Perimeter", "Safety"]), el("b", ["Safety"])],
      positions, NODE_W, NODE_H,
    );
    expect(regions.map((r) => r.name).sort()).toEqual(["Perimeter", "Safety"]);
  });
});

describe("resolveRegions", () => {
  const positions = new Map<string, CanvasPosition>([["a", { x: 100, y: 100 }]]);
  const elements = [el("a", ["Perimeter"])];

  // The whole point of the lazy scheme: a project saved before boundaries had
  // geometry opens looking exactly as it did, with nothing rewritten on load.
  it("derives geometry when a project has none stored", () => {
    const regions = resolveRegions(undefined, elements, positions, NODE_W, NODE_H);
    expect(regions).toHaveLength(1);
    expect(regions[0].name).toBe("Perimeter");
  });

  it("prefers stored geometry once it exists", () => {
    const stored = [region("b1", "Perimeter", { x: 0, y: 0, width: 500, height: 400 })];
    const regions = resolveRegions(stored, elements, positions, NODE_W, NODE_H);
    expect(regions).toEqual(stored);
  });

  // Stored geometry must not follow elements around: that is the difference
  // between a first-class region and the derived box it replaces.
  it("does not move stored geometry when its members move", () => {
    const stored = [region("b1", "Perimeter", { x: 0, y: 0, width: 500, height: 400 })];
    const moved = new Map<string, CanvasPosition>([["a", { x: 2000, y: 2000 }]]);
    expect(resolveRegions(stored, elements, moved, NODE_W, NODE_H)).toEqual(stored);
  });

  it("falls back to derived when stored is present but empty", () => {
    const regions = resolveRegions([], elements, positions, NODE_W, NODE_H);
    expect(regions).toHaveLength(1);
  });
});

describe("materializeRegions", () => {
  it("copies rather than aliasing, so editing one does not mutate the source", () => {
    const source = [region("b1", "Perimeter", { x: 0, y: 0, width: 300, height: 300 })];
    const frozen = materializeRegions(source);
    frozen[0].x = 999;
    expect(source[0].x).toBe(0);
  });
});

describe("normalizeRegion", () => {
  it("rounds and enforces the minimum size", () => {
    expect(normalizeRegion({ x: 1.4, y: 2.6, width: 10, height: 10 })).toEqual({
      x: 1, y: 3, width: MIN_BOUNDARY_SIZE, height: MIN_BOUNDARY_SIZE,
    });
  });
});

describe("resizeRegion", () => {
  const base: BoundaryRect = { x: 100, y: 100, width: 400, height: 300 };

  it("grows from the east edge", () => {
    expect(resizeRegion(base, "e", 50, 0)).toEqual({ x: 100, y: 100, width: 450, height: 300 });
  });

  it("moves the origin when dragging the west edge", () => {
    expect(resizeRegion(base, "w", -50, 0)).toEqual({ x: 50, y: 100, width: 450, height: 300 });
  });

  it("resizes both axes from a corner", () => {
    expect(resizeRegion(base, "se", 40, 60)).toEqual({ x: 100, y: 100, width: 440, height: 360 });
  });

  // Letting width go negative would flip the rect inside out, detaching its
  // label from the box it names.
  it("pins at the minimum rather than inverting", () => {
    const squashed = resizeRegion(base, "w", 10_000, 0);
    expect(squashed.width).toBe(MIN_BOUNDARY_SIZE);
    expect(squashed.x).toBe(base.x + base.width - MIN_BOUNDARY_SIZE);
    const flattened = resizeRegion(base, "n", 10_000, 10_000);
    expect(flattened.height).toBe(MIN_BOUNDARY_SIZE);
  });

  it("leaves the untouched axis alone", () => {
    const resized = resizeRegion(base, "n", 999, -40);
    expect(resized.x).toBe(base.x);
    expect(resized.width).toBe(base.width);
  });

  // The canvas clips at overflow:hidden and the minimap clamps, so a negative
  // origin would persist geometry the views disagree about. normalizeRegion
  // floors x/y at the world origin for every path, resize included.
  it("never lets a north/west grip drag the origin off the world", () => {
    const dragged = resizeRegion(base, "nw", -10_000, -10_000);
    expect(dragged.x).toBe(0);
    expect(dragged.y).toBe(0);
    expect(dragged.width).toBeGreaterThanOrEqual(MIN_BOUNDARY_SIZE);
    expect(dragged.height).toBeGreaterThanOrEqual(MIN_BOUNDARY_SIZE);
    // Edges stay consistent: the west/north edges pin at the origin and the
    // far edges keep covering exactly what they covered before the drag.
    expect(dragged.x + dragged.width).toBe(base.x + base.width);
    expect(dragged.y + dragged.height).toBe(base.y + base.height);
  });
});

describe("coverage and membership", () => {
  const perimeter = region("b1", "Perimeter", { x: 0, y: 0, width: 1000, height: 600 });
  const inside: BoundaryRect = { x: 100, y: 100, width: NODE_W, height: NODE_H };

  it("reports full coverage for a contained rect", () => {
    expect(coverage(perimeter, inside)).toBe(1);
  });

  it("reports zero for a disjoint rect", () => {
    expect(coverage(perimeter, { x: 5000, y: 5000, width: NODE_W, height: NODE_H })).toBe(0);
  });

  it("reports the overlapping fraction for a straddling rect", () => {
    // Half the node hangs off the left edge.
    const straddling = { x: -NODE_W / 2, y: 100, width: NODE_W, height: NODE_H };
    expect(coverage(perimeter, straddling)).toBeCloseTo(0.5, 10);
  });

  // Strict containment would drop a node out of its trust zone the moment a
  // drag nudged one pixel over the line -- silently changing which flows count
  // as boundary-crossing, and so which threats the rule pack generates.
  it("keeps a mostly-inside element in the zone", () => {
    const nudged = { x: -4, y: 100, width: NODE_W, height: NODE_H };
    expect(coverage(perimeter, nudged)).toBeGreaterThan(MEMBERSHIP_COVERAGE);
    expect(membershipFor([perimeter], nudged)).toEqual(["Perimeter"]);
  });

  it("drops an element that is mostly outside", () => {
    const mostlyOut = { x: -140, y: 100, width: NODE_W, height: NODE_H };
    expect(membershipFor([perimeter], mostlyOut)).toEqual([]);
  });

  it("lists nested zones outermost first", () => {
    const safety = region("b2", "Safety", { x: 50, y: 50, width: 400, height: 300 });
    expect(membershipFor([safety, perimeter], inside)).toEqual(["Perimeter", "Safety"]);
  });
});

describe("nestingDepth", () => {
  const outer = region("o", "Outer", { x: 0, y: 0, width: 1000, height: 800 });
  const middle = region("m", "Middle", { x: 100, y: 100, width: 600, height: 500 });
  const inner = region("i", "Inner", { x: 200, y: 200, width: 200, height: 200 });

  it("counts containing regions", () => {
    const depth = nestingDepth([outer, middle, inner]);
    expect(depth.get("o")).toBe(0);
    expect(depth.get("m")).toBe(1);
    expect(depth.get("i")).toBe(2);
  });

  it("gives siblings the same depth", () => {
    const a = region("a", "A", { x: 100, y: 100, width: 200, height: 200 });
    const b = region("b", "B", { x: 500, y: 100, width: 200, height: 200 });
    const depth = nestingDepth([outer, a, b]);
    expect(depth.get("a")).toBe(1);
    expect(depth.get("b")).toBe(1);
  });

  // Two identical rects each contain the other. Without the strict area
  // tie-break both would count the other as a parent and sink a level, so
  // neither would render at top level.
  it("does not let identical rects nest inside each other", () => {
    const twin = region("t", "Twin", { x: 0, y: 0, width: 1000, height: 800 });
    const depth = nestingDepth([outer, twin]);
    expect(depth.get("o")).toBe(0);
    expect(depth.get("t")).toBe(0);
  });

  it("handles a single region", () => {
    expect(nestingDepth([outer]).get("o")).toBe(0);
  });
});
