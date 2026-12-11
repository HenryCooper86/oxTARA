// oxTARA — where a stencil lands when it is placed without a pointer.
//
// Pointer placement is "wherever the user dropped or clicked". Keyboard and
// switch users have no such coordinate, so the stencil goes to the centre of
// what the canvas is currently showing -- and, because two Enter presses in a
// row would otherwise stack two nodes on the same pixel, is nudged to the
// nearest spot that does not overlap an existing element. The result is only a
// *position*; the caller feeds it through the same `element.upsert` command a
// drop uses, so model rules, trust-zone membership (derived from geometry) and
// undo behave identically.
import { resolveRegions, membershipFor } from "./canvas-boundaries";
import { NODE_HEIGHT, NODE_WIDTH, positionsFor } from "./canvas-geometry";
import {
  CANVAS_WORLD_MAX,
  GRID,
  rectsIntersect,
  screenToWorld,
  snapTo,
  type Rect,
  type Viewport,
} from "./canvas-viewport";
import type { Architecture, CanvasPosition } from "./types";

/** Clear space kept between a placed node and its neighbours, in world px. */
export const PLACEMENT_GAP = 16;

/** Frame size assumed before the canvas has been measured (first paint, tests). */
export const FALLBACK_FRAME = { width: 960, height: 600 };

const SEARCH_STEP = GRID * 2;
// Rings searched outward from the ideal spot before giving up on the nudge.
const MAX_RINGS = 80;

function clampToWorld(position: CanvasPosition): CanvasPosition {
  return {
    x: Math.min(Math.max(position.x, 0), CANVAS_WORLD_MAX - NODE_WIDTH),
    y: Math.min(Math.max(position.y, 0), CANVAS_WORLD_MAX - NODE_HEIGHT),
  };
}

function nodeRect(position: CanvasPosition): Rect {
  return { x: position.x, y: position.y, width: NODE_WIDTH, height: NODE_HEIGHT };
}

function sameZones(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((name, index) => name === b[index]);
}

/** The centre of the visible canvas in world coordinates. */
export function viewportCentre(viewport: Viewport, frame: { width: number; height: number }): CanvasPosition {
  const measured = frame.width > 0 && frame.height > 0 ? frame : FALLBACK_FRAME;
  return screenToWorld(viewport, { x: measured.width / 2, y: measured.height / 2 });
}

/**
 * Top-left position for a new node centred on `centre`, moved to the nearest
 * grid spot clear of every existing element.
 *
 * Trust zones are not a hard constraint on the canvas (membership is derived
 * from geometry, and a node may sit anywhere), so "stays inside the zone" means
 * keeping the zone membership the centre spot would have had: a candidate that
 * would drop the node out of -- or into -- a different zone is only used when
 * no zone-preserving spot exists nearby.
 */
export function findFreePlacement(architecture: Architecture, centre: CanvasPosition): CanvasPosition {
  const ideal = clampToWorld({
    x: snapTo(centre.x - NODE_WIDTH / 2),
    y: snapTo(centre.y - NODE_HEIGHT / 2),
  });
  const positions = positionsFor(architecture);
  const occupied = architecture.elements
    .filter((element) => element.kind !== "trustBoundary")
    .map((element) => positions.get(element.id))
    .filter((position): position is CanvasPosition => Boolean(position))
    .map((position) => ({
      x: position.x - PLACEMENT_GAP,
      y: position.y - PLACEMENT_GAP,
      width: NODE_WIDTH + PLACEMENT_GAP * 2,
      height: NODE_HEIGHT + PLACEMENT_GAP * 2,
    }));
  const regions = resolveRegions(architecture.boundaries, architecture.elements, positions, NODE_WIDTH, NODE_HEIGHT);
  const idealZones = membershipFor(regions, nodeRect(ideal));
  const isFree = (position: CanvasPosition) => !occupied.some((rect) => rectsIntersect(rect, nodeRect(position)));
  if (isFree(ideal)) return ideal;

  let nearestFree: CanvasPosition | undefined;
  for (let ring = 1; ring <= MAX_RINGS; ring += 1) {
    const reach = ring * SEARCH_STEP;
    const ringCandidates: CanvasPosition[] = [];
    for (let dx = -reach; dx <= reach; dx += SEARCH_STEP) {
      for (let dy = -reach; dy <= reach; dy += SEARCH_STEP) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== reach) continue;
        const candidate = clampToWorld({ x: ideal.x + dx, y: ideal.y + dy });
        if (isFree(candidate)) ringCandidates.push(candidate);
      }
    }
    // Nearest within the ring (Euclidean), so a diagonal does not beat an edge.
    ringCandidates.sort((a, b) => (
      Math.hypot(a.x - ideal.x, a.y - ideal.y) - Math.hypot(b.x - ideal.x, b.y - ideal.y)
    ));
    const preserving = ringCandidates.find((candidate) => sameZones(membershipFor(regions, nodeRect(candidate)), idealZones));
    if (preserving) return preserving;
    nearestFree ??= ringCandidates[0];
    // A zone-preserving spot a few rings further out still beats a closer one
    // in the wrong zone, but not indefinitely: stop widening once the zone has
    // plainly run out of room.
    if (nearestFree && ring >= 12) return nearestFree;
  }
  return nearestFree ?? ideal;
}

/** Position for a stencil activated from the keyboard, given what the canvas shows. */
export function planKeyboardStencilPlacement(
  architecture: Architecture,
  viewport: Viewport,
  frame: { width: number; height: number },
): CanvasPosition {
  return findFreePlacement(architecture, viewportCentre(viewport, frame));
}

/**
 * A button `click` with `detail === 0` was not a pointer press: it came from
 * Enter/Space or an assistive-technology activation. Those place immediately;
 * a real pointer click keeps the existing "now click the canvas" mode.
 */
export function isKeyboardActivation(clickDetail: number): boolean {
  return clickDetail === 0;
}

export function stencilPlacedAnnouncement(name: string): string {
  return `Added ${name}. Use Alt plus arrow keys to move it, or Delete to remove it.`;
}
