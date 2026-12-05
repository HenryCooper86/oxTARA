// Pure geometry and navigation helpers for CanvasMinimap
import { commitFittedViewport, type Point, type Viewport } from "../../lib/canvas-viewport";
import { MINIMAP_HEIGHT, MINIMAP_WIDTH } from "../../lib/tara-canvas-minimap";

export interface MinimapOuterRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface MinimapContentRoot {
  clientWidth: number;
  clientHeight: number;
  clientLeft: number;
  clientTop: number;
  getBoundingClientRect(): MinimapOuterRect;
}

function finite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

/** The absolute child's containing block and pointer origin: root's inner box. */
export function minimapContentBox(root: MinimapContentRoot): MinimapOuterRect {
  const rect = root.getBoundingClientRect();
  return {
    left: finite(rect.left) + Math.max(0, finite(root.clientLeft)),
    top: finite(rect.top) + Math.max(0, finite(root.clientTop)),
    width: Math.max(0, finite(root.clientWidth)),
    height: Math.max(0, finite(root.clientHeight)),
  };
}

export function minimapSurfaceMetrics(size: Pick<MinimapOuterRect, "width" | "height">) {
  const width = Number.isFinite(size.width) && size.width > 0 ? size.width : MINIMAP_WIDTH;
  const height = Number.isFinite(size.height) && size.height > 0 ? size.height : MINIMAP_HEIGHT;
  const scale = Math.min(width / MINIMAP_WIDTH, height / MINIMAP_HEIGHT);
  return {
    scale,
    offsetX: (width - MINIMAP_WIDTH * scale) / 2,
    offsetY: (height - MINIMAP_HEIGHT * scale) / 2,
  };
}

export function minimapPointFromClient(point: Point, rect: MinimapOuterRect): Point {
  const metrics = minimapSurfaceMetrics(rect);
  return {
    x: (point.x - rect.left - metrics.offsetX) / metrics.scale,
    y: (point.y - rect.top - metrics.offsetY) / metrics.scale,
  };
}

export function runMinimapFitNavigation(
  fit: () => Viewport | undefined,
  onNavigationStart: (() => void) | undefined,
  onNavigate: (viewport: Viewport) => void,
): boolean {
  return commitFittedViewport(fit(), onNavigationStart, onNavigate);
}
