import { describe, expect, it } from "vitest";
import {
  minimapKeyEffect,
  panViewportFromMinimapKey,
  projectMinimap,
  viewportFromMinimapPoint,
} from "./tara-canvas-minimap";

const input = () => ({
  world: { width: 1000, height: 500 },
  frame: { width: 400, height: 240 },
  viewport: { x: -80, y: -40, k: 1 },
  nodes: [{ key: "gateway", rect: { x: 100, y: 50, width: 200, height: 100 } }],
  lines: [{ key: "telemetry", source: { x: 200, y: 100 }, target: { x: 700, y: 300 } }],
  regions: [{ key: "vehicle", rect: { x: 20, y: 20, width: 760, height: 380 } }],
});

describe("TARA Canvas minimap transforms", () => {
  it("projects world geometry and the screen-derived viewport with a uniform letterboxed scale", () => {
    const geometry = projectMinimap(input());

    expect(geometry).toMatchObject({ width: 176, height: 112, scale: 0.16, offsetX: 8, offsetY: 16 });
    expect(geometry.nodes).toEqual([{ key: "gateway", rect: { x: 24, y: 24, width: 32, height: 16 } }]);
    expect(geometry.lines).toEqual([{ key: "telemetry", source: { x: 40, y: 32 }, target: { x: 120, y: 64 } }]);
    expect(geometry.viewport).toEqual({ x: 20.8, y: 22.4, width: 64, height: 38.4 });
  });

  it("clamps minimap jumps and viewport drags to the finite world", () => {
    const next = viewportFromMinimapPoint(input(), { x: 300, y: -10 });

    expect(next).toEqual({ x: -600, y: 0, k: 1 });
  });

  it("uses compact and accelerated arrow pans while Home retains fit intent", () => {
    expect(minimapKeyEffect("ArrowRight", false)).toEqual({ kind: "pan", dx: 48, dy: 0 });
    expect(minimapKeyEffect("ArrowRight", true)).toEqual({ kind: "pan", dx: 160, dy: 0 });
    expect(minimapKeyEffect("Home", false)).toEqual({ kind: "fit" });
    expect(panViewportFromMinimapKey(input(), { kind: "pan", dx: 48, dy: 0 })).toEqual({ x: -32, y: -40, k: 1 });
  });

  it("normalizes malformed frame, viewport, and primitive geometry before projection or navigation", () => {
    const geometry = projectMinimap({
      world: { width: Infinity, height: -1 },
      frame: { width: NaN, height: Infinity },
      viewport: { x: NaN, y: Infinity, k: -Infinity },
      nodes: [{ key: "bad-node", rect: { x: Infinity, y: NaN, width: -2, height: Infinity } }],
      lines: [{ key: "bad-line", source: { x: NaN, y: Infinity }, target: { x: -Infinity, y: -1 } }],
      regions: [{ key: "bad-region", rect: { x: -Infinity, y: 4, width: NaN, height: -1 } }],
    });

    const coordinates = [
      geometry.viewport.x, geometry.viewport.y, geometry.viewport.width, geometry.viewport.height,
      ...geometry.nodes.flatMap(({ rect }) => [rect.x, rect.y, rect.width, rect.height]),
      ...geometry.regions.flatMap(({ rect }) => [rect.x, rect.y, rect.width, rect.height]),
      ...geometry.lines.flatMap(({ source, target }) => [source.x, source.y, target.x, target.y]),
    ];
    expect(coordinates.every((coordinate) => Number.isFinite(coordinate) && coordinate >= 0)).toBe(true);
    expect(viewportFromMinimapPoint({
      world: { width: Infinity, height: -1 }, frame: { width: NaN, height: Infinity },
      viewport: { x: NaN, y: Infinity, k: -Infinity }, nodes: [], lines: [], regions: [],
    }, { x: Infinity, y: NaN })).toEqual({ x: 0, y: 0, k: 1 });
  });
});
