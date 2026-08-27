import { screenToWorld, type Point, type Rect, type Viewport } from "./canvas-viewport";

export const MINIMAP_WIDTH = 176;
export const MINIMAP_HEIGHT = 112;
export const MINIMAP_PADDING = 8;

export interface MinimapRectPrimitive {
  key: string;
  rect: Rect;
}

export interface MinimapLinePrimitive {
  key: string;
  source: Point;
  target: Point;
}

export interface MinimapInput {
  world: { width: number; height: number };
  frame: { width: number; height: number };
  viewport: Viewport;
  nodes: readonly MinimapRectPrimitive[];
  lines: readonly MinimapLinePrimitive[];
  regions: readonly MinimapRectPrimitive[];
  proxies?: readonly MinimapRectPrimitive[];
}

export interface MinimapGeometry {
  width: number;
  height: number;
  scale: number;
  offsetX: number;
  offsetY: number;
  nodes: MinimapRectPrimitive[];
  lines: MinimapLinePrimitive[];
  regions: MinimapRectPrimitive[];
  proxies: MinimapRectPrimitive[];
  viewport: Rect;
}

export type MinimapKeyEffect =
  | { kind: "pan"; dx: number; dy: number }
  | { kind: "fit" }
  | { kind: "none" };

function positive(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 1;
}

function finite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalizedWorld(input: MinimapInput) {
  return { width: positive(input.world.width), height: positive(input.world.height) };
}

function normalizedViewport(viewport: Viewport): Viewport {
  return {
    x: Number.isFinite(viewport.x) ? viewport.x : 0,
    y: Number.isFinite(viewport.y) ? viewport.y : 0,
    k: positive(viewport.k),
  };
}

function normalizedFrame(input: MinimapInput): { width: number; height: number } {
  return {
    width: Math.max(0, finite(input.frame.width)),
    height: Math.max(0, finite(input.frame.height)),
  };
}

function normalizedRect(rect: Rect): Rect {
  return {
    x: finite(rect.x),
    y: finite(rect.y),
    width: Math.max(0, finite(rect.width)),
    height: Math.max(0, finite(rect.height)),
  };
}

function clampWorldPoint(point: Point, world: { width: number; height: number }): Point {
  return {
    x: clamp(finite(point.x), 0, world.width),
    y: clamp(finite(point.y), 0, world.height),
  };
}

function mapParameters(input: MinimapInput) {
  const world = normalizedWorld(input);
  const scale = Math.min(
    (MINIMAP_WIDTH - MINIMAP_PADDING * 2) / world.width,
    (MINIMAP_HEIGHT - MINIMAP_PADDING * 2) / world.height,
  );
  return {
    world,
    scale,
    offsetX: (MINIMAP_WIDTH - world.width * scale) / 2,
    offsetY: (MINIMAP_HEIGHT - world.height * scale) / 2,
  };
}

function clampWorldRect(rect: Rect, world: { width: number; height: number }): Rect {
  const normalized = normalizedRect(rect);
  const width = Math.min(world.width, normalized.width);
  const height = Math.min(world.height, normalized.height);
  return {
    x: clamp(normalized.x, 0, world.width - width),
    y: clamp(normalized.y, 0, world.height - height),
    width,
    height,
  };
}

function mapRect(rect: Rect, scale: number, offsetX: number, offsetY: number): Rect {
  return {
    x: offsetX + rect.x * scale,
    y: offsetY + rect.y * scale,
    width: rect.width * scale,
    height: rect.height * scale,
  };
}

function mapPoint(point: Point, scale: number, offsetX: number, offsetY: number): Point {
  return { x: offsetX + point.x * scale, y: offsetY + point.y * scale };
}

function viewportWorldRect(input: MinimapInput): Rect {
  const viewport = normalizedViewport(input.viewport);
  const frame = normalizedFrame(input);
  const topLeft = screenToWorld(viewport, { x: 0, y: 0 });
  const bottomRight = screenToWorld(viewport, { x: frame.width, y: frame.height });
  return clampWorldRect({
    x: Math.min(topLeft.x, bottomRight.x),
    y: Math.min(topLeft.y, bottomRight.y),
    width: Math.abs(bottomRight.x - topLeft.x),
    height: Math.abs(bottomRight.y - topLeft.y),
  }, normalizedWorld(input));
}

/** Projects only supplied data primitives; it deliberately has no DOM dependency. */
export function projectMinimap(input: MinimapInput): MinimapGeometry {
  const { world, scale, offsetX, offsetY } = mapParameters(input);
  const projectRects = (items: readonly MinimapRectPrimitive[]) => items.map((item) => ({
    key: item.key,
    rect: mapRect(clampWorldRect(item.rect, world), scale, offsetX, offsetY),
  }));
  return {
    width: MINIMAP_WIDTH,
    height: MINIMAP_HEIGHT,
    scale,
    offsetX,
    offsetY,
    nodes: projectRects(input.nodes),
    regions: projectRects(input.regions),
    proxies: projectRects(input.proxies ?? []),
    lines: input.lines.map((line) => ({
      key: line.key,
      source: mapPoint(clampWorldPoint(line.source, world), scale, offsetX, offsetY),
      target: mapPoint(clampWorldPoint(line.target, world), scale, offsetX, offsetY),
    })),
    viewport: mapRect(viewportWorldRect(input), scale, offsetX, offsetY),
  };
}

/** Keeps a viewport translation inside the finite canvas world. */
export function clampMinimapViewport(input: MinimapInput, viewport: Viewport): Viewport {
  const world = normalizedWorld(input);
  const frame = normalizedFrame(input);
  const next = normalizedViewport(viewport);
  const clampAxis = (translation: number, worldLength: number, frameLength: number) => {
    const contentLength = worldLength * next.k;
    if (contentLength <= frameLength) return (frameLength - contentLength) / 2;
    return clamp(translation, frameLength - contentLength, 0);
  };
  return {
    ...next,
    x: clampAxis(next.x, world.width, frame.width),
    y: clampAxis(next.y, world.height, frame.height),
  };
}

/** Centres the visible screen frame on a minimap point, then bounds the result. */
export function viewportFromMinimapPoint(input: MinimapInput, point: Point): Viewport {
  const { world, scale, offsetX, offsetY } = mapParameters(input);
  const frame = normalizedFrame(input);
  const mapX = clamp(finite(point.x), offsetX, offsetX + world.width * scale);
  const mapY = clamp(finite(point.y), offsetY, offsetY + world.height * scale);
  const worldPoint = { x: (mapX - offsetX) / scale, y: (mapY - offsetY) / scale };
  const viewport = normalizedViewport(input.viewport);
  return clampMinimapViewport(input, {
    ...viewport,
    x: frame.width / 2 - worldPoint.x * viewport.k,
    y: frame.height / 2 - worldPoint.y * viewport.k,
  });
}

export function minimapKeyEffect(key: string, shiftKey: boolean): MinimapKeyEffect {
  if (key === "Home") return { kind: "fit" };
  const step = shiftKey ? 160 : 48;
  if (key === "ArrowLeft") return { kind: "pan", dx: -step, dy: 0 };
  if (key === "ArrowRight") return { kind: "pan", dx: step, dy: 0 };
  if (key === "ArrowUp") return { kind: "pan", dx: 0, dy: -step };
  if (key === "ArrowDown") return { kind: "pan", dx: 0, dy: step };
  return { kind: "none" };
}

export function panViewportFromMinimapKey(
  input: MinimapInput,
  effect: Extract<MinimapKeyEffect, { kind: "pan" }>,
): Viewport {
  return clampMinimapViewport(input, {
    ...input.viewport,
    x: input.viewport.x + effect.dx,
    y: input.viewport.y + effect.dy,
  });
}
