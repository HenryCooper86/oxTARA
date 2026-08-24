import { describe, expect, it } from "vitest";
import {
  alignRects,
  distributeRects,
  marqueeHits,
  toggleSelected,
  type IdRect,
} from "./canvas-align";

const r = (id: string, x: number, y: number, width = 100, height = 50): IdRect => ({ id, x, y, width, height });

describe("alignRects", () => {
  const rects = [r("a", 0, 0), r("b", 40, 100), r("c", 90, 200)];

  it("aligns left edges to the leftmost", () => {
    const moves = alignRects(rects, "left");
    expect(moves.get("b")).toEqual({ x: 0, y: 100 });
    expect(moves.get("c")).toEqual({ x: 0, y: 200 });
  });

  it("aligns right edges to the rightmost", () => {
    const moves = alignRects(rects, "right");
    // Rightmost edge is c at 90 + 100 = 190.
    expect(moves.get("a")).toEqual({ x: 90, y: 0 });
  });

  it("centres horizontally on the selection's own centre", () => {
    // Bounds 0..190, centre 95; a 100-wide box centres at x=45.
    expect(alignRects(rects, "hcenter").get("a")).toEqual({ x: 45, y: 0 });
  });

  it("aligns tops and bottoms", () => {
    expect(alignRects(rects, "top").get("c")).toEqual({ x: 90, y: 0 });
    // Bottom edge is c at 200 + 50 = 250.
    expect(alignRects(rects, "bottom").get("a")).toEqual({ x: 0, y: 200 });
  });

  it("accounts for differing sizes when centring", () => {
    const mixed = [r("wide", 0, 0, 200, 50), r("narrow", 0, 100, 50, 50)];
    // Bounds 0..200, centre 100; the narrow box centres at 75.
    expect(alignRects(mixed, "hcenter").get("narrow")).toEqual({ x: 75, y: 100 });
  });

  // An undo entry that changes nothing is worse than no entry.
  it("reports nothing for an already-aligned selection", () => {
    expect(alignRects([r("a", 10, 0), r("b", 10, 80)], "left").size).toBe(0);
  });

  it("needs at least two rects", () => {
    expect(alignRects([r("a", 5, 5)], "left").size).toBe(0);
    expect(alignRects([], "left").size).toBe(0);
  });
});

describe("distributeRects", () => {
  it("spaces three rects evenly, leaving the ends put", () => {
    const rects = [r("a", 0, 0), r("b", 20, 0), r("c", 400, 0)];
    const moves = distributeRects(rects, "horizontal");
    expect(moves.has("a")).toBe(false);
    expect(moves.has("c")).toBe(false);
    // Span 0..500 = 500, occupied 300, so each gap is 100; b starts at 200.
    expect(moves.get("b")).toEqual({ x: 200, y: 0 });
  });

  // Equal gaps, not equal centre spacing: with mixed widths the eye reads the
  // whitespace, and equal centres leave it visibly uneven.
  it("equalises gaps rather than centres when sizes differ", () => {
    const rects = [r("a", 0, 0, 50, 50), r("b", 100, 0, 200, 50), r("c", 400, 0, 50, 50)];
    const moves = distributeRects(rects, "horizontal");
    const b = moves.get("b") ?? { x: 100, y: 0 };
    const gapBefore = b.x - 50;
    const gapAfter = 400 - (b.x + 200);
    expect(gapBefore).toBeCloseTo(gapAfter, 0);
  });

  it("distributes vertically too", () => {
    const rects = [r("a", 0, 0), r("b", 0, 10), r("c", 0, 300)];
    expect(distributeRects(rects, "vertical").get("b")).toEqual({ x: 0, y: 150 });
  });

  it("needs three rects to mean anything", () => {
    expect(distributeRects([r("a", 0, 0), r("b", 200, 0)], "horizontal").size).toBe(0);
  });

  // Sorted by position, so the result does not depend on click order.
  it("ignores the order the rects were given in", () => {
    const forward = distributeRects([r("a", 0, 0), r("b", 20, 0), r("c", 400, 0)], "horizontal");
    const shuffled = distributeRects([r("c", 400, 0), r("a", 0, 0), r("b", 20, 0)], "horizontal");
    expect(shuffled.get("b")).toEqual(forward.get("b"));
  });

  // Overlapping more than they span would otherwise produce a negative gap and
  // run the rects backwards past each other.
  it("does not produce a negative gap when rects overlap heavily", () => {
    const rects = [r("a", 0, 0, 300, 50), r("b", 10, 0, 300, 50), r("c", 20, 0, 300, 50)];
    const moves = distributeRects(rects, "horizontal");
    const xs = ["a", "b", "c"].map((id) => (moves.get(id) ?? rects.find((rect) => rect.id === id)!).x);
    expect(xs[1]).toBeGreaterThanOrEqual(xs[0]);
    expect(xs[2]).toBeGreaterThanOrEqual(xs[1]);
  });
});

describe("marqueeHits", () => {
  const rects = [r("a", 0, 0), r("b", 200, 0), r("c", 400, 0)];

  it("selects everything the marquee touches", () => {
    expect(marqueeHits({ x: -10, y: -10, width: 320, height: 100 }, rects)).toEqual(["a", "b"]);
  });

  it("selects a rect the marquee only clips", () => {
    expect(marqueeHits({ x: 150, y: 10, width: 100, height: 10 }, rects)).toEqual(["b"]);
  });

  it("selects nothing for a marquee in empty space", () => {
    expect(marqueeHits({ x: 0, y: 500, width: 100, height: 100 }, rects)).toEqual([]);
  });

  it("preserves the given order", () => {
    expect(marqueeHits({ x: -10, y: -10, width: 1000, height: 100 }, rects)).toEqual(["a", "b", "c"]);
  });
});

describe("toggleSelected", () => {
  it("adds and removes", () => {
    expect(toggleSelected(["a"], "b")).toEqual(["a", "b"]);
    expect(toggleSelected(["a", "b"], "a")).toEqual(["b"]);
  });

  // React state: a mutated array would not re-render the node whose
  // highlight just changed.
  it("never mutates its input", () => {
    const selected = ["a"];
    toggleSelected(selected, "b");
    expect(selected).toEqual(["a"]);
  });
});
