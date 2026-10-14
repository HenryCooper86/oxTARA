// oxTARA — trust-boundary geometry for the architecture canvas.
//
// A trust boundary is where ISO/SAE 21434 work actually happens: the flows that
// cross one are the ones that generate threats, so being able to draw, move,
// resize and nest boundaries is not diagram decoration. This module holds the
// geometry; like canvas-viewport.ts it is pure, because vitest runs a DOM-less
// "node" environment here and pointer-driven resize handles cannot be
// exercised any other way.
//
// ---------------------------------------------------------------------------
// Derived vs stored, and why there is no migration script
// ---------------------------------------------------------------------------
// Boundaries used to exist only as name tags on elements (`ArchElement
// .boundaries: string[]`), with the canvas drawing a bounding box around
// whichever elements shared a tag. Every saved project on disk is in that
// shape, and this app's storage layer versions the file envelope, not
// individual fields -- there is no per-field migration pass to hook into.
//
// So the geometry is resolved lazily instead. `resolveRegions` returns the
// stored regions when a project has them and synthesizes the old bounding
// boxes when it does not, which means an existing project opens looking
// exactly as it did. The first edit to any boundary materializes all of them
// (see `materializeRegions`), and from then on they are explicit objects that
// stay where they are put. Nothing is rewritten on load, so a project that is
// only ever viewed is never modified, and one saved by an older build still
// opens.
import type { ArchElement, CanvasPosition, TrustBoundaryRegion } from "./types";

export interface BoundaryRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Smallest boundary a drag or resize may produce, in world px. */
export const MIN_BOUNDARY_SIZE = 120;

/** Padding a synthesized region leaves around the elements it wraps. */
const DERIVE_PAD_X = 24;
const DERIVE_PAD_TOP = 38;
const DERIVE_PAD_BOTTOM = 28;

/**
 * The regions implied by elements' `boundaries` name tags — the pre-geometry
 * behaviour, preserved exactly so an unmigrated project looks unchanged.
 *
 * Deterministic in tag order of first appearance rather than in Map insertion
 * order by accident: the index picks each region's colour, so an unstable order
 * would repaint boundaries differently between renders of the same diagram.
 */
export function deriveRegions(
  elements: ArchElement[],
  positions: Map<string, CanvasPosition>,
  nodeWidth: number,
  nodeHeight: number,
): TrustBoundaryRegion[] {
  const groups = new Map<string, CanvasPosition[]>();
  for (const element of elements) {
    if (element.kind === "trustBoundary") continue;
    const position = positions.get(element.id);
    if (!position) continue;
    for (const name of element.boundaries ?? []) {
      const current = groups.get(name) ?? [];
      current.push(position);
      groups.set(name, current);
    }
  }
  return [...groups.entries()].map(([name, members]) => {
    const left = Math.max(8, Math.min(...members.map((p) => p.x)) - DERIVE_PAD_X);
    const top = Math.max(30, Math.min(...members.map((p) => p.y)) - DERIVE_PAD_TOP);
    const right = Math.max(...members.map((p) => p.x + nodeWidth)) + DERIVE_PAD_X;
    const bottom = Math.max(...members.map((p) => p.y + nodeHeight)) + DERIVE_PAD_BOTTOM;
    return {
      // Name-derived id: stable across renders, and stable across the
      // materialize step, so a region keeps its identity (and colour) when it
      // stops being derived and becomes stored.
      id: `derived:${name}`,
      name,
      x: left,
      y: top,
      width: right - left,
      height: bottom - top,
    };
  });
}

/** Stored geometry when the project has it, derived boxes when it does not. */
export function resolveRegions(
  stored: TrustBoundaryRegion[] | undefined,
  elements: ArchElement[],
  positions: Map<string, CanvasPosition>,
  nodeWidth: number,
  nodeHeight: number,
): TrustBoundaryRegion[] {
  if (stored && stored.length > 0) return stored;
  return deriveRegions(elements, positions, nodeWidth, nodeHeight);
}

/**
 * Freeze the currently-visible regions into storable objects.
 *
 * Called on the first boundary edit. It materializes *all* regions, not just
 * the one being edited: a half-stored diagram would have one boundary that
 * stays where it is put next to others that still snap back around their
 * members on every node move, which is two different behaviours on one canvas
 * with nothing on screen to distinguish them.
 */
export function materializeRegions(regions: TrustBoundaryRegion[]): TrustBoundaryRegion[] {
  return regions.map((region) => ({ ...region }));
}

export function normalizeRegion(rect: BoundaryRect): BoundaryRect {
  // x/y are floored at the world origin here, the one place every boundary
  // geometry funnels through: the canvas clips at overflow:hidden and the
  // minimap clamps, so a negative origin would persist off-world geometry the
  // views disagree about. resizeRegion only clamps edges against each other,
  // so without this a nw/w/n grip dragged past the origin escaped.
  return {
    x: Math.max(0, Math.round(rect.x)),
    y: Math.max(0, Math.round(rect.y)),
    width: Math.max(MIN_BOUNDARY_SIZE, Math.round(rect.width)),
    height: Math.max(MIN_BOUNDARY_SIZE, Math.round(rect.height)),
  };
}

/** The eight resize grips, named by compass point. */
export type ResizeHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

export const RESIZE_HANDLES: ResizeHandle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

/**
 * Apply a resize drag to a rect.
 *
 * Edges are clamped against each other rather than letting width go negative:
 * dragging the west grip past the east edge pins the rect at MIN_BOUNDARY_SIZE
 * instead of inverting it, so a boundary can never turn inside out and leave
 * its label detached from the box it names.
 */
export function resizeRegion(rect: BoundaryRect, handle: ResizeHandle, dx: number, dy: number): BoundaryRect {
  let { x, y, width, height } = rect;
  const right = x + width;
  const bottom = y + height;

  if (handle.includes("w")) {
    // The west edge pins at the world origin rather than dragging the rect
    // off-world; the east edge stays put instead of drifting out with it.
    x = Math.max(0, Math.min(x + dx, right - MIN_BOUNDARY_SIZE));
    width = right - x;
  }
  if (handle.includes("e")) {
    width = Math.max(MIN_BOUNDARY_SIZE, width + dx);
  }
  if (handle.includes("n")) {
    y = Math.max(0, Math.min(y + dy, bottom - MIN_BOUNDARY_SIZE));
    height = bottom - y;
  }
  if (handle.includes("s")) {
    height = Math.max(MIN_BOUNDARY_SIZE, height + dy);
  }
  return normalizeRegion({ x, y, width, height });
}

function area(rect: BoundaryRect): number {
  return Math.max(0, rect.width) * Math.max(0, rect.height);
}

function contains(outer: BoundaryRect, inner: BoundaryRect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

/**
 * Fraction of `inner` that lies inside `outer`. Membership uses coverage
 * rather than strict containment so a node nudged one pixel over a boundary's
 * edge does not silently leave the trust zone it is plainly drawn inside --
 * which would change which flows count as boundary-crossing, and therefore
 * which threats the rule pack generates.
 */
export function coverage(outer: BoundaryRect, inner: BoundaryRect): number {
  const overlapW = Math.min(outer.x + outer.width, inner.x + inner.width) - Math.max(outer.x, inner.x);
  const overlapH = Math.min(outer.y + outer.height, inner.y + inner.height) - Math.max(outer.y, inner.y);
  if (overlapW <= 0 || overlapH <= 0) return 0;
  const innerArea = area(inner);
  if (innerArea === 0) return 0;
  return (overlapW * overlapH) / innerArea;
}

/** An element belongs to a region once this much of it is inside. */
export const MEMBERSHIP_COVERAGE = 0.6;

/**
 * Which regions an element sits in, outermost first.
 *
 * Ordering is by area descending, so a nested pair reads "Vehicle perimeter,
 * Safety domain" -- the containing zone before the contained one -- which is
 * the order an engineer says them in and the order the inspector lists them.
 */
export function membershipFor(regions: TrustBoundaryRegion[], element: BoundaryRect): string[] {
  return regions
    .filter((region) => coverage(region, element) >= MEMBERSHIP_COVERAGE)
    .sort((a, b) => area(b) - area(a))
    .map((region) => region.name);
}

/**
 * Nesting depth per region: 0 for a top-level zone, 1 for one drawn inside it,
 * and so on. Depth drives both the z-order (a child must paint above its
 * parent or it is invisible) and the label inset (so two labels do not stack).
 *
 * Derived from containment rather than stored as a parent id. A stored parent
 * would have to be maintained on every drag and resize, and could disagree with
 * what is on screen; geometry cannot.
 */
export function nestingDepth(regions: TrustBoundaryRegion[]): Map<string, number> {
  const depth = new Map<string, number>();
  for (const region of regions) {
    let level = 0;
    for (const other of regions) {
      if (other.id === region.id) continue;
      // Strictly larger, to break the tie between two identical rects rather
      // than have each count the other as its parent and both sink a level.
      if (contains(other, region) && area(other) > area(region)) level += 1;
    }
    depth.set(region.id, level);
  }
  return depth;
}
