// oxTARA — canvas viewport math: pan, zoom, fit, snapping, alignment and
// auto-layout for the architecture diagram.
//
// Every function here is pure. That is deliberate and structural, not stylistic:
// this repo's vitest config runs a "node" environment with no DOM (see
// vitest.config.ts), so a viewport implemented as component state and pointer
// handlers alone would be untestable — exactly the position ArchitectureCanvas
// was in before, where the drag arithmetic could only ever be checked by eye.
// The component keeps the state and the event wiring; every decision it makes
// is one of these functions, and each one is pinned below in
// canvas-viewport.test.ts.

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The canvas viewport: a translate-then-scale transform from world coordinates
 * (the diagram's own px space, which the model stores) to screen coordinates
 * (px within the canvas element).
 *
 *     screen = world * k + (x, y)
 *
 * This replaces the previous percentage-of-container positioning, where a node
 * at world x=500 rendered at `left: 50%`. That mapping stretched the whole
 * diagram with the container's aspect ratio — nodes got wider on a wide window
 * without their text getting wider, flows sheared, and a "circle" was never
 * round. A single uniform scale cannot do that.
 */
export interface Viewport {
  x: number;
  y: number;
  k: number;
}

export const MIN_SCALE = 0.2;
export const MAX_SCALE = 2.5;
/** The finite positive world shared by the canvas geometry and spatial commands. */
export const CANVAS_WORLD_MAX = 12_000;

/** The 8px grid the Alt+Arrow nudge already steps on, reused for drag snapping. */
export const GRID = 8;

export const IDENTITY: Viewport = { x: 0, y: 0, k: 1 };

export function clampScale(k: number): number {
  if (!Number.isFinite(k)) return 1;
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, k));
}

export function worldToScreen(v: Viewport, p: Point): Point {
  return { x: p.x * v.k + v.x, y: p.y * v.k + v.y };
}

export function screenToWorld(v: Viewport, p: Point): Point {
  return { x: (p.x - v.x) / v.k, y: (p.y - v.y) / v.k };
}

export function panBy(v: Viewport, dx: number, dy: number): Viewport {
  return { ...v, x: v.x + dx, y: v.y + dy };
}

/**
 * Zoom by `factor`, keeping the world point currently under `pivot` pinned to
 * that same screen position.
 *
 * The pivot is what separates a diagram viewport from a naive scale slider:
 * zooming toward the cursor (or toward the centre, for a button) keeps the
 * thing you were looking at under your eye. Solving for the new translation is
 * what enforces that — before scaling, `pivot` maps to some world point w;
 * after, we need `w * k' + (x', y') == pivot`, hence the subtraction below.
 *
 * The scale is clamped first, so a wheel gesture that runs past a limit stops
 * zooming instead of drifting the diagram sideways: at a clamped scale the
 * effective factor is 1, and the translation must not move at all.
 */
export function zoomAround(v: Viewport, factor: number, pivot: Point): Viewport {
  const k = clampScale(v.k * factor);
  const world = screenToWorld(v, pivot);
  return { k, x: pivot.x - world.x * k, y: pivot.y - world.y * k };
}

/** The smallest rect containing every input rect, or null for no input. */
export function contentBounds(rects: Rect[]): Rect | null {
  if (rects.length === 0) return null;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const rect of rects) {
    left = Math.min(left, rect.x);
    top = Math.min(top, rect.y);
    right = Math.max(right, rect.x + rect.width);
    bottom = Math.max(bottom, rect.y + rect.height);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * Restrict a target rectangle to the canvas's finite world before framing it.
 * Search may still return malformed legacy geometry, but a jump must never pan
 * into an unbounded coordinate space because of it.
 */
export function clampRectToWorld(rect: Rect, worldMax = CANVAS_WORLD_MAX): Rect {
  const max = Number.isFinite(worldMax) && worldMax > 0 ? worldMax : CANVAS_WORLD_MAX;
  const width = Math.min(max, Math.max(1, Number.isFinite(rect.width) ? rect.width : 1));
  const height = Math.min(max, Math.max(1, Number.isFinite(rect.height) ? rect.height : 1));
  const x = Math.min(max - width, Math.max(0, Number.isFinite(rect.x) ? rect.x : 0));
  const y = Math.min(max - height, Math.max(0, Number.isFinite(rect.y) ? rect.y : 0));
  return { x, y, width, height };
}

/**
 * The viewport that centres `content` in a `viewW` x `viewH` canvas with
 * `padding` px of breathing room on every side.
 *
 * Never scales past 1: fitting four nodes on a wide screen should show them at
 * their true size in the middle, not blown up to fill the space. Zooming in
 * past 100% stays a deliberate act.
 */
export function fitViewport(
  content: Rect | null,
  viewW: number,
  viewH: number,
  padding = 56,
): Viewport {
  if (!content || content.width <= 0 || content.height <= 0 || viewW <= 0 || viewH <= 0) {
    return IDENTITY;
  }
  const usableW = Math.max(1, viewW - padding * 2);
  const usableH = Math.max(1, viewH - padding * 2);
  const k = clampScale(Math.min(1, usableW / content.width, usableH / content.height));
  return {
    k,
    x: (viewW - content.width * k) / 2 - content.x * k,
    y: (viewH - content.height * k) / 2 - content.y * k,
  };
}

export interface CanvasFitGeometry {
  nodes: readonly Rect[];
  flowEndpoints: readonly Rect[];
  boundaries: readonly Rect[];
  groups: readonly Rect[];
}

/** One content-bounds seam shared by every canvas Fit entry point. */
export function canvasFitBounds(geometry: CanvasFitGeometry): Rect | null {
  return contentBounds([
    ...geometry.nodes,
    ...geometry.flowEndpoints,
    ...geometry.boundaries,
    ...geometry.groups,
  ].filter((rect) => (
    Number.isFinite(rect.x)
    && Number.isFinite(rect.y)
    && Number.isFinite(rect.width)
    && Number.isFinite(rect.height)
    && rect.width > 0
    && rect.height > 0
  )));
}

/**
 * A validated Fit result. Unlike fitViewport's identity fallback, absence
 * cannot be mistaken for a real target and recorded in navigation history.
 */
export function fitViewportIfPossible(
  content: Rect | null,
  frame: { width: number; height: number },
  padding = 56,
  current?: Viewport,
): Viewport | undefined {
  if (!content
    || !Number.isFinite(content.x)
    || !Number.isFinite(content.y)
    || !Number.isFinite(content.width)
    || !Number.isFinite(content.height)
    || content.width <= 0
    || content.height <= 0
    || !Number.isFinite(frame.width)
    || !Number.isFinite(frame.height)
    || frame.width <= 0
    || frame.height <= 0) return undefined;
  const next = fitViewport(content, frame.width, frame.height, padding);
  return current && next.x === current.x && next.y === current.y && next.k === current.k
    ? undefined
    : next;
}

/** Commit a previously validated Fit without starting history for absence. */
export function commitFittedViewport(
  viewport: Viewport | undefined,
  onNavigationStart: (() => void) | undefined,
  commit: (viewport: Viewport) => void,
): boolean {
  if (!viewport) return false;
  onNavigationStart?.();
  commit(viewport);
  return true;
}

export function snapTo(value: number, step = GRID): number {
  if (step <= 0) return Math.round(value);
  return Math.round(value / step) * step;
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

/** The rect spanned by two corner points, in either drag direction. */
export function rectFromCorners(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}

export interface AlignmentResult {
  /** World x positions to draw a vertical guide at. */
  vertical: number[];
  /** World y positions to draw a horizontal guide at. */
  horizontal: number[];
  /** `moving`'s origin, pulled onto any guide within tolerance. */
  position: Point;
}

/**
 * Alignment guides for a rect being dragged against its neighbours.
 *
 * Compares three anchors per axis — leading edge, centre, trailing edge — so a
 * node lines up with another node's left edge, its centre line, or its right
 * edge, which is what "aligned" means to the eye. The returned `position` is
 * already snapped, so the caller applies one position rather than reconciling a
 * guide list with its own arithmetic.
 *
 * Only the single nearest candidate per axis is applied. Snapping to whichever
 * match was found first would make the result depend on neighbour array order,
 * so dragging between two equally-close nodes would jitter between them.
 */
export function alignmentGuides(
  moving: Rect,
  others: Rect[],
  tolerance = 6,
): AlignmentResult {
  const anchors = (rect: Rect) => ({
    x: [rect.x, rect.x + rect.width / 2, rect.x + rect.width],
    y: [rect.y, rect.y + rect.height / 2, rect.y + rect.height],
  });

  const movingAnchors = anchors(moving);
  const vertical: number[] = [];
  const horizontal: number[] = [];
  let bestX: { delta: number; guide: number } | null = null;
  let bestY: { delta: number; guide: number } | null = null;

  // Translating the origin by `delta` moves all three anchors by `delta`, so
  // the anchor that matched lands exactly on its guide whichever one it was —
  // the origin correction is the same number for edge and centre alike, and
  // needs no per-anchor adjustment.
  for (const other of others) {
    const otherAnchors = anchors(other);
    for (const value of movingAnchors.x) {
      for (const guide of otherAnchors.x) {
        const delta = guide - value;
        if (Math.abs(delta) > tolerance) continue;
        vertical.push(guide);
        if (!bestX || Math.abs(delta) < Math.abs(bestX.delta)) bestX = { delta, guide };
      }
    }
    for (const value of movingAnchors.y) {
      for (const guide of otherAnchors.y) {
        const delta = guide - value;
        if (Math.abs(delta) > tolerance) continue;
        horizontal.push(guide);
        if (!bestY || Math.abs(delta) < Math.abs(bestY.delta)) bestY = { delta, guide };
      }
    }
  }

  return {
    vertical: [...new Set(vertical)].sort((a, b) => a - b),
    horizontal: [...new Set(horizontal)].sort((a, b) => a - b),
    position: {
      x: moving.x + (bestX?.delta ?? 0),
      y: moving.y + (bestY?.delta ?? 0),
    },
  };
}

export interface LayoutNode {
  id: string;
  /** Elements with no incoming flow start at layer 0 regardless of this. */
  kind?: string;
}

export interface LayoutEdge {
  sourceId: string;
  targetId: string;
}

export interface LayoutOptions {
  nodeWidth: number;
  nodeHeight: number;
  /** Gap between layers, along the flow direction. */
  layerGap?: number;
  /** Gap between siblings within a layer. */
  siblingGap?: number;
  originX?: number;
  originY?: number;
}

/**
 * Layered left-to-right auto-layout: data flows read as columns, the way a DFD
 * is drawn by hand.
 *
 * Layer assignment is longest-path — a node sits one column right of its
 * furthest-left predecessor — which keeps every flow pointing forward and makes
 * trust-boundary crossings legible as vertical cuts.
 *
 * Cycles are the thing that breaks a naive longest-path pass, and a vehicle
 * architecture is full of them (a gateway talks to an ECU and the ECU answers).
 * An unguarded implementation either loops forever or silently drops the back
 * edge. This one iterates to a fixed point with a hard cap of `nodes.length`
 * passes: a DAG settles well before the cap, and a cycle stops advancing
 * instead of spinning, leaving its members in the layers their acyclic
 * predecessors implied. That is the standard "break ties by giving up" answer
 * and it degrades into a readable diagram rather than an exception.
 *
 * Isolated nodes (no flows at all) land in layer 0 with the other sources,
 * rather than in a layer of their own off to one side.
 */
export function layeredLayout(
  nodes: LayoutNode[],
  edges: LayoutEdge[],
  options: LayoutOptions,
): Map<string, Point> {
  const positions = new Map<string, Point>();
  if (nodes.length === 0) return positions;

  const layerGap = options.layerGap ?? 96;
  const siblingGap = options.siblingGap ?? 36;
  const originX = options.originX ?? 0;
  const originY = options.originY ?? 0;

  const ids = new Set(nodes.map((node) => node.id));
  // Edges to elements that no longer exist would otherwise push phantom layers.
  const live = edges.filter((edge) => ids.has(edge.sourceId) && ids.has(edge.targetId) && edge.sourceId !== edge.targetId);

  const layer = new Map<string, number>();
  for (const node of nodes) layer.set(node.id, 0);

  for (let pass = 0; pass < nodes.length; pass += 1) {
    let moved = false;
    for (const edge of live) {
      const next = (layer.get(edge.sourceId) ?? 0) + 1;
      if (next > (layer.get(edge.targetId) ?? 0)) {
        layer.set(edge.targetId, next);
        moved = true;
      }
    }
    if (!moved) break;
  }

  const columns = new Map<number, string[]>();
  for (const node of nodes) {
    const index = layer.get(node.id) ?? 0;
    const column = columns.get(index) ?? [];
    column.push(node.id);
    columns.set(index, column);
  }

  // Tallest column decides the centre line every other column centres against,
  // so the diagram reads as a band rather than a staircase.
  const tallest = Math.max(...[...columns.values()].map((column) => column.length));
  const columnHeight = (count: number) => count * options.nodeHeight + (count - 1) * siblingGap;
  const tallestHeight = columnHeight(tallest);

  for (const [index, column] of [...columns.entries()].sort((a, b) => a[0] - b[0])) {
    const height = columnHeight(column.length);
    const top = originY + (tallestHeight - height) / 2;
    column.forEach((id, row) => {
      positions.set(id, {
        x: originX + index * (options.nodeWidth + layerGap),
        y: top + row * (options.nodeHeight + siblingGap),
      });
    });
  }

  return positions;
}
