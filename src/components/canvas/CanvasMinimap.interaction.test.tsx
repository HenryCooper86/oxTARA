import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  outerSize: undefined as { width: number; height: number } | undefined,
  root: null as {
    getBoundingClientRect: () => { left: number; top: number; width: number; height: number };
    clientWidth: number;
    clientHeight: number;
    clientLeft: number;
    clientTop: number;
  } | null,
  refCalls: 0,
}));

vi.mock("react", () => ({
  useId: () => "minimap-id",
  useLayoutEffect: (effect: () => void | (() => void)) => { effect(); },
  useMemo: <T,>(factory: () => T) => factory(),
  useRef: <T,>(value: T) => ({ current: harness.refCalls++ % 2 === 0 ? harness.root : value }),
  useState: <T,>(initial: T | (() => T)) => [
    (harness.outerSize ?? (typeof initial === "function" ? (initial as () => T)() : initial)) as T,
    (next: T | ((current: T) => T)) => {
      const current = (harness.outerSize ?? (typeof initial === "function" ? (initial as () => T)() : initial)) as T;
      harness.outerSize = (typeof next === "function" ? (next as (current: T) => T)(current) : next) as { width: number; height: number };
    },
  ],
}));

import { CanvasMinimap } from "./CanvasMinimap";
import {
  minimapContentBox,
  minimapPointFromClient,
  minimapSurfaceMetrics,
} from "./canvas-minimap-helpers";
import { projectMinimap } from "../../lib/tara-canvas-minimap";

const input = {
  world: { width: 1000, height: 500 },
  frame: { width: 400, height: 240 },
  viewport: { x: -80, y: -40, k: 1 },
  nodes: [{ key: "gateway", rect: { x: 100, y: 50, width: 200, height: 100 } }],
  lines: [],
  regions: [],
};

type MinimapRootProps = {
  onPointerDown: (event: Record<string, unknown>) => void;
  onPointerMove: (event: Record<string, unknown>) => void;
  onPointerUp: (event: Record<string, unknown>) => void;
  onKeyDown: (event: Record<string, unknown>) => void;
  children: unknown;
};

function rendered(props: Partial<Parameters<typeof CanvasMinimap>[0]> = {}) {
  harness.refCalls = 0;
  return CanvasMinimap({ input, onNavigate: vi.fn(), onFit: vi.fn(), onNavigationStart: vi.fn(), ...props }) as ReactElement<MinimapRootProps>;
}

const compactRect = { left: 10, top: 20, width: 144, height: 92 };
const compactRoot = {
  getBoundingClientRect: () => compactRect,
  clientWidth: 142,
  clientHeight: 90,
  clientLeft: 1,
  clientTop: 1,
};
const compactContentBox = { left: 11, top: 21, width: 142, height: 90 };

function clientPointForMap(point: { x: number; y: number }) {
  const metrics = minimapSurfaceMetrics(compactContentBox);
  return {
    clientX: compactContentBox.left + metrics.offsetX + point.x * metrics.scale,
    clientY: compactContentBox.top + metrics.offsetY + point.y * metrics.scale,
  };
}

describe("CanvasMinimap interactions", () => {
  beforeEach(() => {
    harness.outerSize = undefined;
    harness.root = null;
    harness.refCalls = 0;
    vi.unstubAllGlobals();
  });

  it("maps compact inner coordinates to the full logical surface without clipping", () => {
    const metrics = minimapSurfaceMetrics(compactContentBox);
    expect(minimapContentBox(compactRoot)).toEqual(compactContentBox);
    expect(metrics.scale).toBeCloseTo(90 / 112);
    expect(metrics.offsetX).toBeCloseTo((142 - 176 * 90 / 112) / 2);
    expect(metrics.offsetY).toBe(0);
    const point = minimapPointFromClient({ x: 11 + metrics.offsetX + 176 * metrics.scale, y: 111 }, compactContentBox);
    expect(point.x).toBeCloseTo(176);
    expect(point.y).toBeCloseTo(112);
  });

  it("uses the observed inner box for compact surface and click/drag coordinate mapping", () => {
    harness.root = compactRoot;
    class Observer {
      constructor(private readonly callback: (entries: Array<{ contentRect: { width: number; height: number } }>) => void) {}
      observe() { this.callback([{ contentRect: { width: 142, height: 90 } }]); }
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", Observer);

    const onNavigate = vi.fn();
    rendered(); // Observer installs the measured state.
    const root = rendered({ onNavigate });
    const surface = (root.props.children as ReactElement[])[2] as ReactElement<{ style: { transform: string; left: number; top: number } }>;
    const style = surface.props.style;

    expect(style.transform).toBe(`scale(${90 / 112})`);
    expect(style.left).toBeCloseTo((142 - 176 * 90 / 112) / 2);
    expect(style.top).toBe(0);
    root.props.onPointerDown({
      button: 0, isPrimary: true, pointerId: 1, clientX: 91.64285714285714, clientY: 61.17857142857143,
      target: { dataset: {} },
      currentTarget: { ...compactRoot, setPointerCapture: vi.fn() },
      preventDefault: vi.fn(),
    });
    expect(onNavigate).toHaveBeenLastCalledWith({ x: -375, y: -92.5, k: 1 }, "minimap");

    const capture = vi.fn();
    root.props.onPointerDown({
      button: 0, isPrimary: true, pointerId: 2, clientX: 35.392857142857146, clientY: 45.10714285714286,
      target: { dataset: { minimapViewport: "true" } }, currentTarget: { ...compactRoot, setPointerCapture: capture }, preventDefault: vi.fn(),
    });
    root.props.onPointerMove({
      pointerId: 2, clientX: 67.53571428571429, clientY: 69.21428571428572,
      currentTarget: { ...compactRoot, setPointerCapture: capture },
    });
    expect(capture).toHaveBeenCalledWith(2);
    const [dragViewport, source] = onNavigate.mock.lastCall!;
    expect(dragViewport).toMatchObject({ x: -330, k: 1 });
    expect(dragViewport.y).toBeCloseTo(-227.5);
    expect(source).toBe("minimap");
  });

  it("measures the inner box immediately even when ResizeObserver is unavailable", () => {
    harness.root = compactRoot;

    rendered();
    const root = rendered();
    const surface = (root.props.children as ReactElement[])[2] as ReactElement<{ style: { transform: string; left: number; top: number } }>;

    expect(surface.props.style.transform).toBe(`scale(${90 / 112})`);
    expect(surface.props.style.left).toBeCloseTo((142 - 176 * 90 / 112) / 2);
  });

  it("jumps once on a compact-map click and starts navigation once", () => {
    const onNavigate = vi.fn();
    const onNavigationStart = vi.fn();
    const root = rendered({ onNavigate, onNavigationStart });
    const capture = vi.fn();

    root.props.onPointerDown({
      button: 0, isPrimary: true, pointerId: 1, clientX: 82, clientY: 66,
      target: { dataset: {} },
      currentTarget: { ...compactRoot, setPointerCapture: capture },
      preventDefault: vi.fn(),
    });

    expect(onNavigationStart).toHaveBeenCalledTimes(1);
    expect(capture).not.toHaveBeenCalled();
    expect(onNavigate).toHaveBeenCalledOnce();
    expect(onNavigate).toHaveBeenLastCalledWith({ x: -300, y: -130, k: 1 }, "minimap");
  });

  it("does not start history or navigate when clicking the current viewport center", () => {
    const onNavigate = vi.fn();
    const onNavigationStart = vi.fn();
    const root = rendered({ onNavigate, onNavigationStart });
    const viewport = projectMinimap(input).viewport;
    const point = clientPointForMap({
      x: viewport.x + viewport.width / 2,
      y: viewport.y + viewport.height / 2,
    });

    root.props.onPointerDown({
      button: 0,
      isPrimary: true,
      pointerId: 2,
      ...point,
      target: { dataset: {} },
      currentTarget: { ...compactRoot, setPointerCapture: vi.fn() },
      preventDefault: vi.fn(),
    });

    expect(onNavigationStart).not.toHaveBeenCalled();
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("captures a viewport drag without history when the pointer never moves", () => {
    const onNavigate = vi.fn();
    const onNavigationStart = vi.fn();
    const root = rendered({ onNavigate, onNavigationStart });
    const capture = vi.fn();
    const currentTarget = { ...compactRoot, setPointerCapture: capture };

    root.props.onPointerDown({
      button: 0, isPrimary: true, pointerId: 4, clientX: 32, clientY: 40,
      target: { dataset: { minimapViewport: "true" } }, currentTarget, preventDefault: vi.fn(),
    });
    root.props.onPointerUp({ pointerId: 4 });

    expect(capture).toHaveBeenCalledWith(4);
    expect(onNavigationStart).not.toHaveBeenCalled();
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("captures and releases viewport drags while emitting one gesture start", () => {
    const onNavigate = vi.fn();
    const onNavigationStart = vi.fn();
    const root = rendered({ onNavigate, onNavigationStart });
    const capture = vi.fn();
    const currentTarget = { ...compactRoot, setPointerCapture: capture };

    root.props.onPointerDown({
      button: 0, isPrimary: true, pointerId: 3, clientX: 32, clientY: 40,
      target: { dataset: { minimapViewport: "true" } }, currentTarget, preventDefault: vi.fn(),
    });
    expect(onNavigationStart).not.toHaveBeenCalled();
    root.props.onPointerMove({ pointerId: 3, clientX: 54, clientY: 48, currentTarget });
    root.props.onPointerUp({ pointerId: 3 });
    root.props.onPointerMove({ pointerId: 3, clientX: 70, clientY: 54, currentTarget });

    expect(capture).toHaveBeenCalledWith(3);
    expect(onNavigationStart).toHaveBeenCalledTimes(1);
    expect(onNavigate).toHaveBeenCalledTimes(1);
  });

  it("does not start history for an edge-clamped Arrow that cannot move the viewport", () => {
    const onNavigate = vi.fn();
    const onNavigationStart = vi.fn();
    const root = rendered({
      input: { ...input, viewport: { x: 0, y: 0, k: 1 } },
      onNavigate,
      onNavigationStart,
    });
    const event = { key: "ArrowRight", shiftKey: false, preventDefault: vi.fn(), stopPropagation: vi.fn() };

    root.props.onKeyDown(event);

    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(event.stopPropagation).toHaveBeenCalledOnce();
    expect(onNavigationStart).not.toHaveBeenCalled();
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("pans with Arrow and Shift+Arrow and fits on Home", () => {
    const onNavigate = vi.fn();
    const onFit = vi.fn(() => ({ x: 120, y: 60, k: 0.75 }));
    const onNavigationStart = vi.fn();
    const root = rendered({ onNavigate, onFit, onNavigationStart });
    const key = (value: string, shiftKey = false) => ({ key: value, shiftKey, preventDefault: vi.fn(), stopPropagation: vi.fn() });

    root.props.onKeyDown(key("ArrowRight"));
    root.props.onKeyDown(key("ArrowRight", true));
    root.props.onKeyDown(key("Home"));

    expect(onNavigate).toHaveBeenNthCalledWith(1, { x: -32, y: -40, k: 1 }, "minimap");
    expect(onNavigate).toHaveBeenNthCalledWith(2, { x: 0, y: -40, k: 1 }, "minimap");
    expect(onNavigate).toHaveBeenNthCalledWith(3, { x: 120, y: 60, k: 0.75 }, "minimap");
    expect(onFit).toHaveBeenCalledOnce();
    expect(onNavigationStart).toHaveBeenCalledTimes(3);
  });
});
