import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  MINIMAP_HEIGHT,
  MINIMAP_WIDTH,
  minimapKeyEffect,
  panViewportFromMinimapKey,
  projectMinimap,
  viewportFromMinimapPoint,
  type MinimapInput,
} from "../../lib/tara-canvas-minimap";
import type { Point, Rect, Viewport } from "../../lib/canvas-viewport";
import {
  minimapContentBox,
  minimapPointFromClient,
  minimapSurfaceMetrics,
  runMinimapFitNavigation,
} from "./canvas-minimap-helpers";

export interface CanvasMinimapProps {
  input: MinimapInput;
  onNavigate: (viewport: Viewport, source: "minimap") => void;
  onFit: () => Viewport | undefined;
  /** Called once when a pointer or key operation begins, so route history can coalesce drags. */
  onNavigationStart?: () => void;
}

function rectStyle(rect: Rect) {
  return { left: rect.x, top: rect.y, width: rect.width, height: rect.height };
}

function lineStyle(source: Point, target: Point) {
  const dx = target.x - source.x;
  const dy = target.y - source.y;
  return {
    left: source.x,
    top: source.y,
    width: Math.hypot(dx, dy),
    transform: `rotate(${Math.atan2(dy, dx)}rad)`,
  };
}

function viewportStatus(viewport: Rect): string {
  return `Current viewport: x ${Math.round(viewport.x)}, y ${Math.round(viewport.y)}, width ${Math.round(viewport.width)}, height ${Math.round(viewport.height)}.`;
}

function sameViewport(left: Viewport, right: Viewport): boolean {
  const epsilon = 1e-6;
  return Math.abs(left.x - right.x) <= epsilon
    && Math.abs(left.y - right.y) <= epsilon
    && Math.abs(left.k - right.k) <= epsilon;
}

/**
 * A data-only companion to the architecture canvas. It uses its own supplied
 * projection primitives and never reads or copies the canvas DOM.
 */
export function CanvasMinimap({ input, onNavigate, onFit, onNavigationStart }: CanvasMinimapProps) {
  const geometry = useMemo(() => projectMinimap(input), [input]);
  const instructionsId = useId();
  const viewportId = useId();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [contentSize, setContentSize] = useState({ width: MINIMAP_WIDTH, height: MINIMAP_HEIGHT });
  const drag = useRef<{
    pointerId: number;
    offset: Point;
    viewport: Viewport;
    historyStarted: boolean;
  } | null>(null);
  const metrics = minimapSurfaceMetrics(contentSize);
  const toMapPoint = (event: { clientX: number; clientY: number; currentTarget: HTMLElement }): Point =>
    minimapPointFromClient({ x: event.clientX, y: event.clientY }, minimapContentBox(event.currentTarget));

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    // Absolute children position from the root's inner containing block, not
    // its border box. Pointer conversion uses this same box and origin.
    const updateContentSize = () => {
      const box = minimapContentBox(root);
      setContentSize({ width: box.width, height: box.height });
    };
    updateContentSize();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateContentSize);
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      className="tara-canvas-minimap"
      role="group"
      aria-label="Canvas minimap"
      aria-describedby={`${instructionsId} ${viewportId}`}
      tabIndex={0}
      ref={rootRef}
      onKeyDown={(event) => {
        const effect = minimapKeyEffect(event.key, event.shiftKey);
        if (effect.kind === "none") return;
        event.preventDefault();
        event.stopPropagation();
        if (effect.kind === "fit") {
          runMinimapFitNavigation(onFit, onNavigationStart, (next) => onNavigate(next, "minimap"));
        } else {
          const next = panViewportFromMinimapKey(input, effect);
          if (sameViewport(input.viewport, next)) return;
          onNavigationStart?.();
          onNavigate(next, "minimap");
        }
      }}
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary) return;
        event.preventDefault();
        const point = toMapPoint(event);
        if ((event.target as HTMLElement).dataset.minimapViewport === "true") {
          drag.current = {
            pointerId: event.pointerId,
            offset: { x: point.x - geometry.viewport.x, y: point.y - geometry.viewport.y },
            viewport: input.viewport,
            historyStarted: false,
          };
          event.currentTarget.setPointerCapture(event.pointerId);
          return;
        }
        const next = viewportFromMinimapPoint(input, point);
        if (sameViewport(input.viewport, next)) return;
        onNavigationStart?.();
        onNavigate(next, "minimap");
      }}
      onPointerMove={(event) => {
        const active = drag.current;
        if (!active || active.pointerId !== event.pointerId) return;
        const point = toMapPoint(event);
        const next = viewportFromMinimapPoint(input, {
          x: point.x - active.offset.x + geometry.viewport.width / 2,
          y: point.y - active.offset.y + geometry.viewport.height / 2,
        });
        if (sameViewport(active.viewport, next)) return;
        if (!active.historyStarted) onNavigationStart?.();
        active.historyStarted = true;
        active.viewport = next;
        onNavigate(next, "minimap");
      }}
      onPointerUp={(event) => {
        if (drag.current?.pointerId === event.pointerId) drag.current = null;
      }}
      onPointerCancel={(event) => {
        if (drag.current?.pointerId === event.pointerId) drag.current = null;
      }}
      onLostPointerCapture={() => { drag.current = null; }}
    >
      <span id={instructionsId} className="sr-only">Use arrow keys to pan the canvas. Press Home to fit the model.</span>
      <span id={viewportId} className="sr-only" aria-live="polite">{viewportStatus(geometry.viewport)}</span>
      <span
        className="tara-canvas-minimap-surface"
        style={{
          left: metrics.offsetX,
          top: metrics.offsetY,
          transform: `scale(${metrics.scale})`,
        }}
      >
        {geometry.regions.map((region) => (
          <span key={region.key} className="tara-canvas-minimap-region" style={rectStyle(region.rect)} aria-hidden />
        ))}
        {geometry.lines.map((line) => (
          <span key={line.key} className="tara-canvas-minimap-line" style={lineStyle(line.source, line.target)} aria-hidden />
        ))}
        {geometry.nodes.map((node) => (
          <span key={node.key} className="tara-canvas-minimap-node" style={rectStyle(node.rect)} aria-hidden />
        ))}
        {geometry.proxies.map((proxy) => (
          <span key={proxy.key} className="tara-canvas-minimap-proxy" style={rectStyle(proxy.rect)} aria-hidden />
        ))}
        <span
          className="tara-canvas-minimap-viewport"
          data-minimap-viewport="true"
          style={rectStyle(geometry.viewport)}
          aria-hidden
        />
      </span>
    </div>
  );
}
