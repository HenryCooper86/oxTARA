// The canvas viewport's arithmetic. This file carries more weight than a
// typical unit test file: vitest runs a "node" environment with no DOM, so
// the pointer, wheel and drag handlers in ArchitectureCanvas.tsx cannot be
// exercised at all. Everything those handlers decide is one of the pure
// functions below, and this is the only place any of it is checked.
import { describe, expect, it } from "vitest";
import {
  alignmentGuides,
  clampRectToWorld,
  clampScale,
  canvasFitBounds,
  commitFittedViewport,
  contentBounds,
  fitViewportIfPossible,
  fitViewport,
  GRID,
  IDENTITY,
  layeredLayout,
  MAX_SCALE,
  MIN_SCALE,
  panBy,
  rectFromCorners,
  rectsIntersect,
  screenToWorld,
  snapTo,
  worldToScreen,
  zoomAround,
  type Rect,
  type Viewport,
} from "./canvas-viewport";

describe("coordinate mapping", () => {
  it("round-trips a point through screen and back", () => {
    const v: Viewport = { x: -120, y: 43, k: 1.75 };
    const world = { x: 317, y: -58 };
    const back = screenToWorld(v, worldToScreen(v, world));
    expect(back.x).toBeCloseTo(world.x, 10);
    expect(back.y).toBeCloseTo(world.y, 10);
  });

  it("pans without touching scale", () => {
    const panned = panBy({ x: 10, y: 20, k: 1.4 }, -5, 7);
    expect(panned).toEqual({ x: 5, y: 27, k: 1.4 });
  });
});

describe("clampScale", () => {
  it("holds the scale inside its limits", () => {
    expect(clampScale(99)).toBe(MAX_SCALE);
    expect(clampScale(0.0001)).toBe(MIN_SCALE);
    expect(clampScale(1.3)).toBe(1.3);
  });

  // A non-finite scale would propagate into every transform on the page and
  // blank the diagram with nothing in the UI to explain why. Both kinds are
  // reachable from a container measured before layout: 0/0 gives NaN, n/0
  // gives Infinity. Both resolve to 1 rather than to a limit -- clamping
  // Infinity to MAX_SCALE would answer a measurement failure by slamming the
  // diagram to maximum zoom, which looks deliberate and is not.
  it("falls back to 1 on a non-finite scale", () => {
    expect(clampScale(Number.NaN)).toBe(1);
    expect(clampScale(Number.POSITIVE_INFINITY)).toBe(1);
    expect(clampScale(Number.NEGATIVE_INFINITY)).toBe(1);
  });
});

describe("zoomAround", () => {
  // The defining property of a diagram zoom: whatever sits under the cursor
  // stays under the cursor. Without this, zooming walks the diagram out of
  // view and the user chases it with the scrollbars.
  it("pins the world point under the pivot", () => {
    const v: Viewport = { x: 30, y: -12, k: 0.8 };
    const pivot = { x: 420, y: 260 };
    const before = screenToWorld(v, pivot);
    const after = screenToWorld(zoomAround(v, 1.6, pivot), pivot);
    expect(after.x).toBeCloseTo(before.x, 10);
    expect(after.y).toBeCloseTo(before.y, 10);
  });

  it("pins the pivot when zooming out too", () => {
    const v: Viewport = { x: 0, y: 0, k: 2 };
    const pivot = { x: 100, y: 500 };
    const before = screenToWorld(v, pivot);
    const after = screenToWorld(zoomAround(v, 0.5, pivot), pivot);
    expect(after.x).toBeCloseTo(before.x, 10);
    expect(after.y).toBeCloseTo(before.y, 10);
  });

  // Clamping the scale but still solving the translation for the *unclamped*
  // scale would slide the diagram sideways on every further wheel tick at the
  // limit -- zoom appears stuck while the content drifts away.
  it("does not drift once the scale is clamped", () => {
    const atMax: Viewport = { x: 17, y: -40, k: MAX_SCALE };
    expect(zoomAround(atMax, 1.5, { x: 300, y: 200 })).toEqual(atMax);
    const atMin: Viewport = { x: 5, y: 9, k: MIN_SCALE };
    expect(zoomAround(atMin, 0.5, { x: 120, y: 80 })).toEqual(atMin);
  });
});

describe("contentBounds", () => {
  it("spans every rect", () => {
    const bounds = contentBounds([
      { x: 100, y: 50, width: 172, height: 76 },
      { x: -40, y: 300, width: 172, height: 76 },
    ]);
    expect(bounds).toEqual({ x: -40, y: 50, width: 312, height: 326 });
  });

  it("is null with nothing to bound", () => {
    expect(contentBounds([])).toBeNull();
  });
});

describe("fitViewport", () => {
  it("centres the content in the viewport", () => {
    const content: Rect = { x: 0, y: 0, width: 400, height: 200 };
    const v = fitViewport(content, 1000, 600, 0);
    // At k=1 (see below) a 400x200 box in a 1000x600 canvas leaves 300 and 200
    // on each side.
    expect(v.k).toBe(1);
    expect(v.x).toBeCloseTo(300, 10);
    expect(v.y).toBeCloseTo(200, 10);
  });

  // Fitting four nodes on a 4K display should show them at true size, not
  // balloon them to fill the canvas.
  it("never scales past 1", () => {
    const v = fitViewport({ x: 0, y: 0, width: 50, height: 50 }, 2000, 1500);
    expect(v.k).toBe(1);
  });

  it("scales down to fit content larger than the viewport", () => {
    const v = fitViewport({ x: 0, y: 0, width: 4000, height: 500 }, 1000, 600, 0);
    expect(v.k).toBeCloseTo(0.25, 10);
  });

  it("accounts for content that does not start at the origin", () => {
    const v = fitViewport({ x: 900, y: 700, width: 200, height: 100 }, 600, 400, 0);
    // The content's own left edge must land at the centred offset.
    const left = worldToScreen(v, { x: 900, y: 700 });
    expect(left.x).toBeCloseTo((600 - 200 * v.k) / 2, 10);
    expect(left.y).toBeCloseTo((400 - 100 * v.k) / 2, 10);
  });

  // An empty diagram, and a container measured before layout, both reach here.
  it("returns identity for empty or degenerate input", () => {
    expect(fitViewport(null, 800, 600)).toEqual(IDENTITY);
    expect(fitViewport({ x: 0, y: 0, width: 0, height: 0 }, 800, 600)).toEqual(IDENTITY);
    expect(fitViewport({ x: 0, y: 0, width: 100, height: 100 }, 0, 0)).toEqual(IDENTITY);
  });
});

describe("fitViewportIfPossible", () => {
  const content = { x: 40, y: 80, width: 600, height: 400 };

  it("returns a fitted viewport only for finite positive content and frame geometry", () => {
    expect(fitViewportIfPossible(content, { width: 900, height: 600 })).toEqual(
      fitViewport(content, 900, 600),
    );
    expect(fitViewportIfPossible(content, { width: 900, height: 0 })).toBeUndefined();
    expect(fitViewportIfPossible(content, { width: Number.POSITIVE_INFINITY, height: 600 })).toBeUndefined();
    expect(fitViewportIfPossible({ ...content, height: 0 }, { width: 900, height: 600 })).toBeUndefined();
    const fitted = fitViewport(content, 900, 600);
    expect(fitViewportIfPossible(content, { width: 900, height: 600 }, 56, fitted)).toBeUndefined();
  });
});

describe("commitFittedViewport", () => {
  it("starts history only for a validated Fit and before committing it", () => {
    const order: string[] = [];
    expect(commitFittedViewport(undefined, () => order.push("start"), () => order.push("commit"))).toBe(false);
    expect(order).toEqual([]);
    expect(commitFittedViewport(
      { x: 10, y: 20, k: 0.8 },
      () => order.push("start"),
      (viewport) => order.push(`commit:${viewport.k}`),
    )).toBe(true);
    expect(order).toEqual(["start", "commit:0.8"]);
  });
});

describe("canvasFitBounds", () => {
  it("includes boundary-only and flow-endpoint geometry in the shared fit bounds", () => {
    expect(canvasFitBounds({
      nodes: [],
      flowEndpoints: [],
      groups: [],
      boundaries: [{ x: 40, y: 80, width: 600, height: 400 }],
    })).toEqual({ x: 40, y: 80, width: 600, height: 400 });

    expect(canvasFitBounds({
      nodes: [],
      flowEndpoints: [
        { x: 100, y: 100, width: 172, height: 76 },
        { x: 700, y: 400, width: 172, height: 76 },
      ],
      groups: [],
      boundaries: [],
    })).toEqual({ x: 100, y: 100, width: 772, height: 376 });
  });
});

describe("clampRectToWorld", () => {
  it("shifts a positive off-world framing target inside the 12,000-unit canvas world", () => {
    expect(clampRectToWorld({ x: 11_950, y: 11_940, width: 156, height: 76 }))
      .toEqual({ x: 11_844, y: 11_924, width: 156, height: 76 });
  });

  it("shifts a negative off-world framing target inside the world without clipping it", () => {
    expect(clampRectToWorld({ x: -50, y: -20, width: 156, height: 76 }))
      .toEqual({ x: 0, y: 0, width: 156, height: 76 });
  });

  it("normalizes a zero-size target to a positive rect at the world edge", () => {
    expect(clampRectToWorld({ x: 12_000, y: 12_000, width: 0, height: 0 }))
      .toEqual({ x: 11_999, y: 11_999, width: 1, height: 1 });
  });

  it.each([
    {
      label: "negative dimensions and origins",
      rect: { x: -80, y: -40, width: -156, height: -76 },
      expected: { x: 0, y: 0, width: 1, height: 1 },
    },
    {
      label: "non-finite dimensions and origins",
      rect: { x: Number.NaN, y: Number.POSITIVE_INFINITY, width: Number.NEGATIVE_INFINITY, height: Number.NaN },
      expected: { x: 0, y: 0, width: 1, height: 1 },
    },
  ])("normalizes $label to a finite positive in-world rectangle", ({ rect, expected }) => {
    expect(clampRectToWorld(rect)).toEqual(expected);
  });
});

describe("snapTo", () => {
  it("snaps to the nearest step", () => {
    expect(snapTo(11, GRID)).toBe(8);
    expect(snapTo(13, GRID)).toBe(16);
    expect(snapTo(-3, GRID)).toBe(-0);
  });

  it("degrades to rounding on a zero step", () => {
    expect(snapTo(12.4, 0)).toBe(12);
  });
});

describe("marquee geometry", () => {
  it("builds the same rect dragging either way", () => {
    const forward = rectFromCorners({ x: 10, y: 20 }, { x: 110, y: 220 });
    const backward = rectFromCorners({ x: 110, y: 220 }, { x: 10, y: 20 });
    expect(forward).toEqual({ x: 10, y: 20, width: 100, height: 200 });
    expect(backward).toEqual(forward);
  });

  it("treats touching edges as not intersecting", () => {
    const a: Rect = { x: 0, y: 0, width: 100, height: 100 };
    expect(rectsIntersect(a, { x: 100, y: 0, width: 50, height: 50 })).toBe(false);
    expect(rectsIntersect(a, { x: 99, y: 0, width: 50, height: 50 })).toBe(true);
  });
});

describe("alignmentGuides", () => {
  const other: Rect = { x: 200, y: 200, width: 100, height: 50 };

  it("snaps a near-aligned leading edge onto the guide", () => {
    const moving: Rect = { x: 203, y: 400, width: 100, height: 50 };
    const result = alignmentGuides(moving, [other]);
    expect(result.position.x).toBe(200);
    expect(result.vertical).toContain(200);
  });

  it("aligns centre lines, not just edges", () => {
    // Moving centre 252 against other centre 250: a 2px pull.
    const moving: Rect = { x: 202, y: 400, width: 100, height: 50 };
    const result = alignmentGuides(moving, [other]);
    expect(result.position.x).toBe(200);
  });

  it("leaves a rect alone outside the tolerance", () => {
    const moving: Rect = { x: 260, y: 400, width: 100, height: 50 };
    const result = alignmentGuides(moving, [other], 6);
    expect(result.position).toEqual({ x: 260, y: 400 });
    expect(result.vertical).toEqual([]);
  });

  // Taking the first match inside tolerance would make the snap depend on
  // neighbour array order, so a node dragged between two close candidates
  // would jump to whichever happened to be earlier in the elements array --
  // visible as jitter that changes when an unrelated element is added.
  it("picks the nearest candidate regardless of neighbour order", () => {
    const near: Rect = { x: 104, y: 0, width: 100, height: 50 };
    const far: Rect = { x: 99, y: 0, width: 100, height: 50 };
    const moving: Rect = { x: 103, y: 300, width: 100, height: 50 };
    const forward = alignmentGuides(moving, [far, near], 6);
    const reversed = alignmentGuides(moving, [near, far], 6);
    expect(forward.position.x).toBe(104);
    expect(reversed.position.x).toBe(forward.position.x);
  });

  it("reports both axes independently", () => {
    const moving: Rect = { x: 203, y: 198, width: 100, height: 50 };
    const result = alignmentGuides(moving, [other]);
    expect(result.position).toEqual({ x: 200, y: 200 });
    expect(result.vertical.length).toBeGreaterThan(0);
    expect(result.horizontal.length).toBeGreaterThan(0);
  });
});

describe("layeredLayout", () => {
  const opts = { nodeWidth: 172, nodeHeight: 76, layerGap: 100, siblingGap: 40, originX: 0, originY: 0 };
  const node = (id: string) => ({ id });

  it("puts a chain in successive columns", () => {
    const positions = layeredLayout(
      [node("a"), node("b"), node("c")],
      [{ sourceId: "a", targetId: "b" }, { sourceId: "b", targetId: "c" }],
      opts,
    );
    expect(positions.get("a")!.x).toBe(0);
    expect(positions.get("b")!.x).toBe(272);
    expect(positions.get("c")!.x).toBe(544);
  });

  // Longest path, not first-seen: a node fed by both a source and a longer
  // branch belongs to the right of the longer branch, or its incoming flow
  // points backwards.
  it("places a node right of its furthest predecessor", () => {
    const positions = layeredLayout(
      [node("a"), node("b"), node("c"), node("d")],
      [
        { sourceId: "a", targetId: "d" },
        { sourceId: "a", targetId: "b" },
        { sourceId: "b", targetId: "c" },
        { sourceId: "c", targetId: "d" },
      ],
      opts,
    );
    expect(positions.get("d")!.x).toBeGreaterThan(positions.get("c")!.x);
  });

  // A gateway that talks to an ECU which answers back is an ordinary vehicle
  // architecture, and an unguarded longest-path pass never terminates on it.
  it("terminates on a cycle", () => {
    const positions = layeredLayout(
      [node("a"), node("b"), node("c")],
      [
        { sourceId: "a", targetId: "b" },
        { sourceId: "b", targetId: "c" },
        { sourceId: "c", targetId: "a" },
      ],
      opts,
    );
    expect(positions.size).toBe(3);
    for (const id of ["a", "b", "c"]) {
      expect(Number.isFinite(positions.get(id)!.x)).toBe(true);
    }
  });

  it("terminates on a two-node cycle", () => {
    const positions = layeredLayout(
      [node("a"), node("b")],
      [{ sourceId: "a", targetId: "b" }, { sourceId: "b", targetId: "a" }],
      opts,
    );
    expect(positions.size).toBe(2);
  });

  it("leaves isolated nodes in the first column", () => {
    const positions = layeredLayout(
      [node("a"), node("b"), node("lonely")],
      [{ sourceId: "a", targetId: "b" }],
      opts,
    );
    expect(positions.get("lonely")!.x).toBe(0);
  });

  // A flow whose endpoint was deleted would otherwise push a phantom layer and
  // leave a visible gap in the diagram.
  it("ignores edges pointing at missing nodes", () => {
    const positions = layeredLayout(
      [node("a"), node("b")],
      [{ sourceId: "a", targetId: "ghost" }, { sourceId: "ghost", targetId: "b" }],
      opts,
    );
    expect(positions.get("b")!.x).toBe(0);
    expect(positions.has("ghost")).toBe(false);
  });

  it("ignores a self-edge", () => {
    const positions = layeredLayout([node("a")], [{ sourceId: "a", targetId: "a" }], opts);
    expect(positions.get("a")).toEqual({ x: 0, y: 0 });
  });

  it("centres shorter columns against the tallest", () => {
    const positions = layeredLayout(
      [node("a"), node("b"), node("c")],
      [{ sourceId: "a", targetId: "b" }, { sourceId: "a", targetId: "c" }],
      opts,
    );
    // Column 1 holds b and c (2*76 + 40 = 192 tall); column 0 holds only a,
    // so a sits centred against that: (192 - 76) / 2 = 58.
    expect(positions.get("a")!.y).toBeCloseTo(58, 10);
  });

  it("returns nothing for an empty diagram", () => {
    expect(layeredLayout([], [], opts).size).toBe(0);
  });
});
