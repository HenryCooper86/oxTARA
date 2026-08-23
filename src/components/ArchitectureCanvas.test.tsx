// The Architecture canvas keyboard path (Task 9, Spec §4.5): a documented
// focus order across elements and flows, a single roving tab stop, and an
// aria-live announcement of the current selection.
//
// `ArchitectureCanvas` itself takes plain props (no `useApp()`), so it
// renders directly under `renderToStaticMarkup` -- this repo's vitest
// config runs a "node" environment with no real DOM (see store.test.ts's
// harness() comment), so arrow-key-driven focus movement itself (the
// keydown handler calling `itemRefs.current[next]?.focus()`) cannot be
// exercised here. What CAN be pinned, and is below: the pure ordering and
// index-stepping functions the keydown handler calls into, the markup's
// static tabindex assignment (exactly one stop, on the right item), and
// the live region's exact present-and-empty markup. The actual DOM focus
// transfer was verified visually instead (screenshots, driven by real CDP
// key events) -- see task-9-report.md.
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ArchitectureCanvas,
  focusOrder,
  nextCanvasFocusIndex,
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

  it("falls back to the same default layout the canvas renders with, for elements with no explicit position", () => {
    // Both left unpositioned: defaultPosition places every element on one
    // row for a total this small, ordered by column -- so array order
    // (a, b) is preserved by the fallback's own x placement, not by
    // focusOrder leaving them unsorted.
    const architecture: Architecture = {
      elements: [el("a", "A"), el("b", "B")],
      flows: [],
    };
    expect(focusOrder(architecture).map((item) => item.id)).toEqual(["a", "b"]);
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
