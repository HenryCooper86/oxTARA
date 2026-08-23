// The Architecture canvas keyboard path (Task 9, Spec §4.5): a documented
// focus order across elements and flows, a single roving tab stop, and an
// aria-live announcement of the current selection.
//
// `ArchitectureCanvas` itself takes plain props (no `useApp()`), so it
// renders directly under `renderToStaticMarkup` -- this repo's vitest
// config runs a "node" environment with no real DOM (see store.test.ts's
// harness() comment), so arrow-key-driven focus movement itself (the
// keydown handler calling `itemRefs.current[next]?.focus()`) cannot be
// exercised here. What CAN be pinned, and is below: the pure ordering,
// index-stepping and key->effect functions the keydown handler calls into
// (`focusOrder`, `nextCanvasFocusIndex`, `canvasKeyEffect`), the markup's
// static tabindex assignment (exactly one stop, on the right item, and
// still exactly one even with a broken flow selected -- Task 9 review C1),
// and the live region's exact present-and-empty markup. The actual DOM
// focus transfer was verified visually instead (screenshots, driven by
// real CDP key events) -- see task-9-report.md.
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ArchitectureCanvas,
  canvasKeyEffect,
  focusOrder,
  nextCanvasFocusIndex,
  resolveRovingIndex,
  selectionAnnouncement,
  SelectionAnnouncer,
} from "./ArchitectureCanvas";
import type { Architecture, ArchElement, CanvasPosition, DataFlow } from "../lib/types";

function el(id: string, name: string, position?: CanvasPosition): ArchElement {
  return { id, name, kind: "process", description: "", boundaries: [], position };
}

function flow(id: string, sourceId: string, targetId: string): DataFlow {
  return { id, name: "", sourceId, targetId, protocol: "CAN", crossesBoundary: false, authenticated: false, description: "" };
}

// Positions deliberately out of array order: the array reads bottom, then
// top-left, then top-right -- reading order (top-to-bottom, then
// left-to-right) reads top-left, top-right, then bottom. A function that
// merely returned its input array unchanged would report the array order
// instead and fail every assertion below.
function outOfOrderArchitecture(): Architecture {
  return {
    elements: [
      el("bottom", "Bottom", { x: 200, y: 400 }),
      el("top-left", "Top left", { x: 50, y: 100 }),
      el("top-right", "Top right", { x: 500, y: 100 }),
    ],
    flows: [flow("f1", "bottom", "top-left")],
  };
}

describe("focusOrder", () => {
  it("orders elements in reading order -- top-to-bottom, then left-to-right -- not array order", () => {
    const order = focusOrder(outOfOrderArchitecture());
    expect(order.map((item) => item.id)).toEqual(["top-left", "top-right", "bottom", "f1"]);
  });

  it("places every flow after every element, regardless of the flows' own array order or the elements they connect", () => {
    const architecture: Architecture = {
      elements: [el("a", "A", { x: 0, y: 0 }), el("b", "B", { x: 100, y: 0 })],
      flows: [flow("f2", "b", "a"), flow("f1", "a", "b")],
    };
    const order = focusOrder(architecture);
    expect(order.map((item) => item.kind)).toEqual(["element", "element", "flow", "flow"]);
    // Flow order itself is untouched -- f2 stays before f1, as given.
    expect(order.slice(2).map((item) => item.id)).toEqual(["f2", "f1"]);
  });

  it("breaks ties on the element's original array index when two elements share a position", () => {
    const architecture: Architecture = {
      elements: [
        el("second", "Second", { x: 10, y: 10 }),
        el("first", "First", { x: 10, y: 10 }),
      ],
      flows: [],
    };
    // Identical x/y: "second" was earlier in the array, so it stays first.
    expect(focusOrder(architecture).map((item) => item.id)).toEqual(["second", "first"]);
  });

  // M1 (Task 9 review): this used to leave both elements unpositioned, which
  // can't actually distinguish `defaultPosition` from a stub fallback like a
  // constant `{x:0,y:0}` -- with *every* element unpositioned, defaultPosition
  // is row-major monotonic in index, so the reading order equals array order
  // no matter what the fallback returns; the assertion could never bite, even
  // though its own text claimed it was pinning the fallback's real layout.
  // Mixing one explicit position with one fallback makes it bite: "explicit"
  // sits at {x:10,y:100} (well above y:205, the row every all-default layout
  // this small uses); "unpositioned" falls back to defaultPosition(1,2) =
  // {x:794,y:205}. Real defaultPosition places "explicit" first (y:100 <
  // y:205); a constant {0,0} fallback would place "unpositioned" first
  // instead (y:0 < y:100), inverting the order and reddening this test.
  it("uses the canvas's own defaultPosition for an unpositioned element, not a stand-in fallback", () => {
    const architecture: Architecture = {
      elements: [el("explicit", "Explicit", { x: 10, y: 100 }), el("unpositioned", "Unpositioned")],
      flows: [],
    };
    expect(focusOrder(architecture).map((item) => item.id)).toEqual(["explicit", "unpositioned"]);
  });

  // C1 (Task 9 review): validateArchitecture's "Broken data flow" message
  // (dfd.ts) models a flow whose sourceId/targetId no longer resolves to an
  // element -- reachable in one click from ModelMessages. The render skips
  // such a flow entirely (`if (!source || !target) return null`), so
  // `focusOrder` must skip it too, or `order` lists more stops than the
  // canvas renders: an index with no button behind it, which strands the
  // tab stop the moment it's selected (see the markup-level regression test
  // below) and dead-ends arrow navigation the moment focus reaches it.
  it("excludes a flow whose endpoints no longer resolve to an element", () => {
    const architecture: Architecture = {
      elements: [el("a", "A", { x: 0, y: 0 }), el("b", "B", { x: 200, y: 0 })],
      flows: [flow("ok", "a", "b"), flow("ghost", "a", "missing")],
    };
    expect(focusOrder(architecture).map((item) => item.id)).toEqual(["a", "b", "ok"]);
  });
});

describe("canvasKeyEffect", () => {
  it("treats a plain ArrowRight/ArrowDown as roving-focus 'move' forward, regardless of canMove", () => {
    expect(canvasKeyEffect("ArrowRight", false, true)).toEqual({ kind: "move", delta: 1 });
    expect(canvasKeyEffect("ArrowDown", false, false)).toEqual({ kind: "move", delta: 1 });
  });

  it("treats a plain ArrowLeft/ArrowUp as roving-focus 'move' backward, regardless of canMove", () => {
    expect(canvasKeyEffect("ArrowLeft", false, true)).toEqual({ kind: "move", delta: -1 });
    expect(canvasKeyEffect("ArrowUp", false, false)).toEqual({ kind: "move", delta: -1 });
  });

  // I1 (Task 9 review): removing the Alt gate entirely -- treating Alt+Arrow
  // the same as a plain arrow -- left 683/683 tests green. Pinned directly:
  // the same key, with Alt held on a movable item, must produce a
  // *different* effect ("nudge") than without Alt ("move").
  it("nudges instead of moving the roving focus when Alt is held on a movable item", () => {
    expect(canvasKeyEffect("ArrowRight", true, true)).toEqual({ kind: "nudge", dx: 1, dy: 0 });
  });

  // I2 (Task 9 review): inverting the arrow->delta mapping (Right/Down
  // stepping backward) left 683/683 tests green. Pinned directly for all
  // four directions, both for the nudge dx/dy and the roving-focus delta.
  it("maps every arrow key to its own direction, not an inverted one", () => {
    expect(canvasKeyEffect("ArrowLeft", true, true)).toEqual({ kind: "nudge", dx: -1, dy: 0 });
    expect(canvasKeyEffect("ArrowRight", true, true)).toEqual({ kind: "nudge", dx: 1, dy: 0 });
    expect(canvasKeyEffect("ArrowUp", true, true)).toEqual({ kind: "nudge", dx: 0, dy: -1 });
    expect(canvasKeyEffect("ArrowDown", true, true)).toEqual({ kind: "nudge", dx: 0, dy: 1 });
    expect(canvasKeyEffect("ArrowLeft", false, true)).toEqual({ kind: "move", delta: -1 });
    expect(canvasKeyEffect("ArrowRight", false, true)).toEqual({ kind: "move", delta: 1 });
    expect(canvasKeyEffect("ArrowUp", false, true)).toEqual({ kind: "move", delta: -1 });
    expect(canvasKeyEffect("ArrowDown", false, true)).toEqual({ kind: "move", delta: 1 });
  });

  // I3 (Task 9 review): Alt+Arrow on an item that can't be nudged (a flow,
  // always; an element outside interactive Design mode) must never fall
  // through to roving navigation -- before this, a flow's Alt+Arrow
  // silently navigated focus, inconsistent with an element's Alt+Arrow,
  // which did nothing and leaked to the browser's Back/Forward. "blocked"
  // is what the caller keys its unconditional `preventDefault()` off of, so
  // the keystroke is consumed either way instead of reaching the webview.
  it("blocks Alt+Arrow rather than falling through to navigation when the item can't move", () => {
    expect(canvasKeyEffect("ArrowRight", true, false)).toEqual({ kind: "blocked" });
  });

  it("ignores a non-arrow key regardless of Alt", () => {
    expect(canvasKeyEffect("a", false, true)).toEqual({ kind: "none" });
    expect(canvasKeyEffect("Enter", true, true)).toEqual({ kind: "none" });
  });
});

describe("nextCanvasFocusIndex", () => {
  it("steps forward and backward", () => {
    expect(nextCanvasFocusIndex(4, 0, 1)).toBe(1);
    expect(nextCanvasFocusIndex(4, 1, -1)).toBe(0);
  });

  it("wraps from the last item to the first going forward, and from the first to the last going backward", () => {
    expect(nextCanvasFocusIndex(4, 3, 1)).toBe(0);
    expect(nextCanvasFocusIndex(4, 0, -1)).toBe(3);
  });

  it("stays put rather than dividing by zero when there is nothing to move between", () => {
    expect(nextCanvasFocusIndex(0, 0, 1)).toBe(0);
  });
});

// Task 9 review's logged-not-fixed observation, now fixed: the roving tab
// stop is keyed by item identity (a `kind:id` string), not by its numeric
// position in `order`, so a nudge (Alt+Arrow) that re-sorts `order` can't
// strip tabindex="0" off the item still literally DOM-focused. This is a
// render-time property of the derivation itself -- `resolveRovingIndex` is
// exactly what the component calls, every render, to turn the held key back
// into the index the markup's tabIndex comparison uses -- so it's fully
// testable without a DOM, unlike the actual focus transfer a live nudge
// drives (see the file header comment).
describe("resolveRovingIndex", () => {
  // The regression this reproduces: before identity-keying, the roving stop
  // was a raw array index. Nudging "top-left" down past "top-right" and
  // "bottom" moves it from index 0 to index 2 in the freshly-recomputed
  // `order` -- a stale index of 0 would now point at "top-right" (whatever
  // slot 0 happens to hold after the reorder), not at "top-left", even
  // though "top-left" is still what's DOM-focused. The existing
  // outOfOrderArchitecture() fixture supplies the "before"; only the
  // position change ("after") is new.
  it("resolves the roving key to wherever its item now sits after a reorder, not its old numeric position", () => {
    const orderBefore = focusOrder(outOfOrderArchitecture());
    expect(orderBefore[0].id).toBe("top-left");
    const rovingKey = "element:top-left";

    const after: Architecture = {
      elements: [
        el("bottom", "Bottom", { x: 200, y: 400 }),
        el("top-left", "Top left", { x: 50, y: 450 }),
        el("top-right", "Top right", { x: 500, y: 100 }),
      ],
      flows: [flow("f1", "bottom", "top-left")],
    };
    const orderAfter = focusOrder(after);
    // Confirm the reorder actually happened -- "top-left" is now last among
    // the elements in reading order, not first (the flow still trails every
    // element, per focusOrder's own contract).
    expect(orderAfter.map((item) => item.id)).toEqual(["top-right", "bottom", "top-left", "f1"]);

    // The same identity key still finds "top-left" at its NEW index (2) --
    // not the index it used to occupy (0), and not "top-right" (whatever
    // now occupies that old slot).
    expect(resolveRovingIndex(orderAfter, rovingKey)).toBe(2);
  });

  it("falls back to the first item in reading order when the key names an item no longer in `order`", () => {
    const order = focusOrder(outOfOrderArchitecture());
    expect(resolveRovingIndex(order, "element:deleted")).toBe(0);
  });

  it("falls back to 0 when `order` itself is empty", () => {
    expect(resolveRovingIndex([], "element:anything")).toBe(0);
  });
});

describe("selectionAnnouncement", () => {
  const architecture: Architecture = {
    elements: [el("e1", "Central Gateway"), el("e2", "Telematics unit")],
    flows: [flow("f1", "e1", "e2")],
  };

  it("is empty when nothing is selected", () => {
    expect(selectionAnnouncement(architecture, null)).toBe("");
  });

  it("names the selected element", () => {
    expect(selectionAnnouncement(architecture, { kind: "element", id: "e1" })).toBe("Selected element: Central Gateway");
  });

  it("names a selected flow by its endpoints, source to target -- not the flow's own id or name", () => {
    expect(selectionAnnouncement(architecture, { kind: "flow", id: "f1" })).toBe("Selected flow: Central Gateway to Telematics unit");
  });

  it("is empty for a selection pointing at an id that no longer exists", () => {
    expect(selectionAnnouncement(architecture, { kind: "element", id: "gone" })).toBe("");
  });
});

describe("SelectionAnnouncer", () => {
  const architecture: Architecture = {
    elements: [el("e1", "Central Gateway"), el("e2", "Telematics unit")],
    flows: [flow("f1", "e1", "e2")],
  };

  // The regression this pins: a live region only announces *changes* to
  // content already in the DOM. If this span were only mounted once a
  // selection existed, the region and its first announcement would land in
  // the same commit, and most screen readers announce nothing for it. The
  // span must exist, empty, before anything is ever selected.
  it("renders the aria-live span even with nothing selected", () => {
    const markup = renderToStaticMarkup(<SelectionAnnouncer architecture={architecture} selected={null} />);
    expect(markup).toBe('<span class="sr-only" aria-live="polite" aria-atomic="true"></span>');
  });

  it("announces the selected element's name through the live region", () => {
    const markup = renderToStaticMarkup(<SelectionAnnouncer architecture={architecture} selected={{ kind: "element", id: "e1" }} />);
    expect(markup).toBe('<span class="sr-only" aria-live="polite" aria-atomic="true">Selected element: Central Gateway</span>');
  });

  it("announces a selected flow's source to target through the live region", () => {
    const markup = renderToStaticMarkup(<SelectionAnnouncer architecture={architecture} selected={{ kind: "flow", id: "f1" }} />);
    expect(markup).toBe('<span class="sr-only" aria-live="polite" aria-atomic="true">Selected flow: Central Gateway to Telematics unit</span>');
  });
});

describe("ArchitectureCanvas (rendered markup)", () => {
  const architecture = outOfOrderArchitecture();

  function renderCanvas() {
    return renderToStaticMarkup(
      <ArchitectureCanvas architecture={architecture} selected={null} onSelect={() => {}} />,
    );
  }

  it("renders exactly one tabindex=0 across every element and flow -- one tab stop, not one per item", () => {
    const markup = renderCanvas();
    expect(markup.match(/tabindex="0"/g) ?? []).toHaveLength(1);
  });

  it("puts the tabindex=0 stop on the first item in reading order, not the first in array order", () => {
    const markup = renderCanvas();
    // "top-left" is first in reading order (see focusOrder's own test
    // above) even though "bottom" is first in the architecture's element
    // array -- confirms the roving stop is seeded from focusOrder, not
    // from architecture.elements[0].
    const nodeStart = markup.indexOf('data-testid="architecture-node-top-left"');
    const tabindexAt = markup.indexOf("tabindex=", nodeStart);
    expect(markup.slice(tabindexAt, tabindexAt + 12)).toBe('tabindex="0"');
    // And the array-first element does NOT carry it.
    const bottomStart = markup.indexOf('data-testid="architecture-node-bottom"');
    const bottomTabindexAt = markup.indexOf("tabindex=", bottomStart);
    expect(markup.slice(bottomTabindexAt, bottomTabindexAt + 13)).toBe('tabindex="-1"');
  });

  it("embeds the selection live region unconditionally -- present and empty with nothing selected", () => {
    const markup = renderCanvas();
    expect(markup).toContain('<span class="sr-only" aria-live="polite" aria-atomic="true"></span>');
  });
});

// C1 (Task 9 review), reproduced at the markup level exactly as the review
// proved it: a broken flow (endpoints that no longer resolve) is skipped by
// the render but was still counted by `focusOrder`, so `order` outran the
// buttons actually on the page. Selecting that flow seeded `rovingIndex` at
// an index with no button behind it, and with every OTHER index also
// failing `orderPos === effectiveRovingIndex`, not one button on the whole
// canvas carried tabindex="0" -- Tab could no longer enter the canvas at
// all, a strict regression from before this task (when every node had no
// tabIndex and was a natural tab stop regardless of model state).
describe("ArchitectureCanvas (rendered markup) -- broken data flow", () => {
  const architecture: Architecture = {
    elements: [el("a", "A", { x: 0, y: 0 }), el("b", "B", { x: 200, y: 0 })],
    flows: [flow("ok", "a", "b"), flow("ghost", "a", "missing")],
  };

  it("still renders exactly one tabindex=0 stop when `selected` points at the broken flow", () => {
    const markup = renderToStaticMarkup(
      <ArchitectureCanvas architecture={architecture} selected={{ kind: "flow", id: "ghost" }} onSelect={() => {}} />,
    );
    expect(markup.match(/tabindex="0"/g) ?? []).toHaveLength(1);
  });

  it("renders no button at all for the broken flow -- only the two elements and the one resolvable flow", () => {
    const markup = renderToStaticMarkup(
      <ArchitectureCanvas architecture={architecture} selected={null} onSelect={() => {}} />,
    );
    expect(markup.match(/<button/g) ?? []).toHaveLength(3);
  });
});
