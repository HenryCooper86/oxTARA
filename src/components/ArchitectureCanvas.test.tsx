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
  nudgeAnnouncement,
  resolveRovingIndex,
  selectionAnnouncement,
  SelectionAnnouncer,
} from "./ArchitectureCanvas";
import type { Architecture, ArchElement, CanvasPosition, DataFlow } from "../lib/types";
// The literal text of ArchitectureCanvas.tsx, for the nudge-branch source
// pin at the bottom of this file -- see Shell.test.tsx for the technique.
import canvasSource from "./ArchitectureCanvas.tsx?raw";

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

  // M8 (Phase 4 review): the nudge announcement needs its own region, not a
  // share of the selection one -- so there are two, both mounted empty. A
  // region that only appears once it has something to say announces nothing
  // the first time (the subtlety SelectionAnnouncer's own tests document).
  it("embeds a second, separate polite region for nudge announcements, also present and empty", () => {
    const markup = renderCanvas();
    expect(markup.match(/aria-live="polite"/g) ?? []).toHaveLength(2);
    expect(markup.match(/<span class="sr-only" aria-live="polite" aria-atomic="true"><\/span>/g) ?? []).toHaveLength(2);
  });

  // I3 (Phase 4 review): the primary accessible name of every focusable
  // element on the canvas. Deleting it drops each node back to its subtree
  // text, which repeats the kind label already in the name.
  it("names every element button by its name and kind", () => {
    const markup = renderCanvas();
    expect(markup).toContain('aria-label="Top left, Process / ECU"');
    expect(markup).toContain('aria-label="Bottom, Process / ECU"');
  });

  // I3, the half that was missing entirely: flow buttons got the roving
  // tabindex, the keydown handler and the focus ring, but no name -- so an
  // unnamed CAN flow fell back to its subtree text and announced as
  // "CANCAN, toggle button, not pressed", identically to every other
  // unnamed CAN flow on the diagram. `title` does not fix that: it is a
  // description, not a name, and only some screen readers surface it.
  it("names an unnamed flow by its endpoints and protocol, not by its own repeated subtree text", () => {
    const markup = renderCanvas();
    expect(markup).toContain('aria-label="Data flow: Bottom to Top left, CAN"');
    expect(markup).not.toContain('aria-label="CANCAN"');
  });

  it("uses a flow's own name when it has one, still qualified by both endpoints", () => {
    const named: Architecture = {
      elements: [el("gw", "Central Gateway", { x: 0, y: 0 }), el("tcu", "Telematics unit", { x: 400, y: 0 })],
      flows: [{ ...flow("f1", "gw", "tcu"), name: "Diagnostic session", protocol: "UDS" }],
    };
    const markup = renderToStaticMarkup(
      <ArchitectureCanvas architecture={named} selected={null} onSelect={() => {}} />,
    );
    expect(markup).toContain('aria-label="Diagnostic session: Central Gateway to Telematics unit, UDS"');
  });

  // I4 (Phase 4 review): `aria-describedby` used to land on a role-less
  // <div> -- implicit `role="generic"`, never focused, a pass-through in
  // every screen reader's virtual buffer, and explicitly prohibited from
  // carrying a description by ARIA 1.3. The hint was announced by nothing,
  // at no point, while Architecture.tsx's own comment claimed the opposite.
  it("gives the canvas a container role and name that assistive tech actually exposes", () => {
    const markup = renderCanvas();
    expect(markup).toContain('role="group"');
    expect(markup).toContain('aria-label="Data-flow diagram"');
  });

  it("hangs aria-describedby off that same role=group element, not off a role-less div", () => {
    const markup = renderToStaticMarkup(
      <ArchitectureCanvas architecture={architecture} selected={null} onSelect={() => {}} describedById="hint-id" />,
    );
    const groupAt = markup.indexOf('role="group"');
    expect(groupAt).toBeGreaterThan(-1);
    // Same opening tag: no ">" between the role and the description.
    const openTagEnd = markup.indexOf(">", groupAt);
    expect(markup.slice(groupAt, openTagEnd)).toContain('aria-describedby="hint-id"');
  });

  it("still names the canvas when no description is supplied -- the read-only Analyze canvas passes none", () => {
    const markup = renderCanvas();
    expect(markup).toContain('aria-label="Data-flow diagram"');
    expect(markup).not.toContain("aria-describedby");
  });
});

describe("nudgeAnnouncement", () => {
  // M8: Alt+Arrow wrote a new position and announced nothing -- and the
  // shortcut sheet now teaches the binding, so the silence became newly
  // discoverable. SelectionAnnouncer cannot cover this: it reacts only to
  // `selected`, and a nudge deliberately never selects.
  it("names the moved element and reports where it landed", () => {
    expect(nudgeAnnouncement("Central Gateway", { x: 108, y: 200 })).toBe("Central Gateway moved to x 108, y 200");
  });

  it("reports the post-constrain position, so a clamped nudge repeats itself and correctly announces nothing new", () => {
    // Two presses against the canvas edge produce the same text; a live
    // region only announces *changes*, and nothing changed -- the node did
    // not move.
    expect(nudgeAnnouncement("Sensor", { x: 18, y: 48 })).toBe(nudgeAnnouncement("Sensor", { x: 18, y: 48 }));
  });
});

// The nudge's own wiring. `onCanvasKeyDown` runs off a real keydown against
// a real button, which this repo's DOM-less "node" test environment has no
// way to produce (see the file header) -- so the decision it acts on is
// unit-tested through `canvasKeyEffect` above, the text it announces through
// `nudgeAnnouncement` above, and the one line joining them is pinned here in
// source text, the same technique Shell.test.tsx and store.test.ts use.
// Without this, deleting the announcement while keeping the move leaves
// every test in this file green.
describe("ArchitectureCanvas.tsx source -- the nudge branch", () => {
  it("imports real source text, not an empty stub", () => {
    expect(canvasSource.length).toBeGreaterThan(5000);
  });

  // Two nudge branches now: an element's, and a trust boundary's. Each has to
  // announce from the branch that performs its own move -- matching only the
  // first branch found would let the second one lose its announcement
  // silently, which is the exact regression this describe block exists to
  // catch. Splitting on the marker rather than matching one branch also fails
  // loudly if a third is added without a matching assertion here.
  const nudgeBranches = () => canvasSource.split('if (effect.kind === "nudge"').slice(1).map((part) => part.slice(0, 800));

  it("has exactly the two nudge branches this file knows how to check", () => {
    expect(nudgeBranches()).toHaveLength(2);
  });

  it("announces an element nudge from the same branch that performs it, using the same constrained position", () => {
    const branch = nudgeBranches().find((part) => part.startsWith(" && nudgeTarget"));
    if (!branch) throw new Error("ArchitectureCanvas.tsx: no element nudge branch found");
    expect(branch).toContain("onMove(nudgeTarget.element.id, next);");
    expect(branch).toContain("setNudgeText(nudgeAnnouncement(nudgeTarget.element.name, next));");
  });

  it("announces a boundary nudge from the same branch that performs it", () => {
    const branch = nudgeBranches().find((part) => part.startsWith(" && boundaryTarget"));
    if (!branch) throw new Error("ArchitectureCanvas.tsx: no boundary nudge branch found");
    expect(branch).toContain("commitBoundary(next);");
    expect(branch).toContain("setNudgeText(nudgeAnnouncement(boundaryTarget.name,");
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

  // Counts diagram items by their own classes rather than counting every
  // `<button` in the markup. A raw button count stopped meaning "items on the
  // canvas" once the viewport controls (zoom, fit, arrange) landed in the same
  // subtree -- it would now read 7 here, and would drift again with any future
  // canvas chrome. Asserting the two kinds separately also says what the test
  // is actually about: two elements, one resolvable flow, and nothing for the
  // broken one.
  it("renders no button at all for the broken flow -- only the two elements and the one resolvable flow", () => {
    const markup = renderToStaticMarkup(
      <ArchitectureCanvas architecture={architecture} selected={null} onSelect={() => {}} />,
    );
    expect(markup.match(/class="architecture-node /g) ?? []).toHaveLength(2);
    expect(markup.match(/class="architecture-flow-label/g) ?? []).toHaveLength(1);
  });
});

describe("ArchitectureCanvas viewport restoration", () => {
  it("uses a supplied initial viewport for the first rendered transform", () => {
    const markup = renderToStaticMarkup(
      <ArchitectureCanvas
        architecture={outOfOrderArchitecture()}
        selected={null}
        onSelect={() => {}}
        initialViewport={{ x: 24, y: -16, k: 0.8 }}
      />,
    );
    expect(markup).toContain("translate(24px, -16px) scale(0.8)");
  });

  it("notifies the workspace of viewport changes without persisting inside the canvas", () => {
    expect(canvasSource).toContain("onViewportChange?.(viewport)");
    expect(canvasSource).toContain("const suppliedInitialViewport = initialViewport !== undefined");
    expect(canvasSource).toContain("useRef(suppliedInitialViewport)");
  });

  it("keeps the grid on the full viewport while its origin and pitch follow pan and zoom", () => {
    const markup = renderToStaticMarkup(
      <ArchitectureCanvas
        architecture={outOfOrderArchitecture()}
        selected={null}
        onSelect={() => {}}
        initialViewport={{ x: 24, y: -16, k: 0.8 }}
      />,
    );
    const gridAt = markup.indexOf('class="architecture-canvas-grid"');
    const worldAt = markup.indexOf('class="architecture-world"');
    expect(gridAt).toBeGreaterThan(-1);
    expect(gridAt).toBeLessThan(worldAt);
    const gridTag = markup.slice(gridAt, markup.indexOf(">", gridAt));
    expect(gridTag).toContain("background-position:24px -16px,24px -16px,24px -16px,24px -16px");
    expect(gridTag).toContain("background-size:64px 64px,64px 64px,12.8px 12.8px,12.8px 12.8px");
  });
});
