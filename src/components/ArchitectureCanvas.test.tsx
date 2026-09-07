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
  type ArchitectureObjectRef,
  type ArchitectureSelection,
  canvasActivatedPlacementRequest,
  canvasArrangementValidity,
  canvasBackgroundRequest,
  canvasBoundaryCommand,
  canvasContextRequest,
  canvasDraftRoute,
  canvasDraftCancellationAnnouncement,
  canvasDraftTargetIsValid,
  canvasEditingKeyEffect,
  canvasEffectiveSelectionRefs,
  canvasEffectiveShortcutSelection,
  canvasGroupMoveCommand,
  canvasGroupKeyboardNudge,
  canvasGroupPreviewRect,
  canvasMoveCommand,
  canvasObjectKeyEffect,
  canvasPointerDraftEffect,
  canvasRootKeyDecision,
  canvasSelectionBounds,
  canvasStencilDrop,
  canvasSelectionActivation,
  canvasKeyEffect,
  canvasLockKeysForSelection,
  canStartGeometryDrag,
  isCompatibleConnectionTarget,
  isCompatibleConnectionSource,
  isPrimaryCanvasPointer,
  focusOrder,
  nextCanvasFocusIndex,
  nudgeAnnouncement,
  resolveRovingIndex,
  selectionAnnouncement,
  SelectionAnnouncer,
  shouldCommitPointerDraft,
  visibleSelectableElementIds,
  visibleSelectableRefs,
  commitCanvasViewport,
  reportCanvasFrameSize,
} from "./ArchitectureCanvas";
import type { Architecture, ArchElement, CanvasLayerVisibility, CanvasPosition, DataFlow, Project } from "../lib/types";
import type { ResolvedCanvasGroups } from "../lib/tara-canvas-groups";
import { prepareSystemCanvasCommand } from "../lib/tara-canvas-commands";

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

describe("Phase 2A canvas editing decisions", () => {
  const key = (
    value: string,
    over: Partial<Pick<KeyboardEvent, "metaKey" | "ctrlKey" | "shiftKey" | "altKey">> = {},
  ) => ({ key: value, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...over });
  const movableGroup = {
    id: "network", lens: "system" as const, name: "Network",
    memberKeys: ["architectureElement:a", "architectureElement:b"], memberIds: ["a", "b"],
    collapsed: true, expandedRect: { x: 76, y: 76, width: 420, height: 124 },
    rect: { x: 76, y: 76, width: 172, height: 76 },
  };
  const memberPositions = () => new Map([
    ["a", { x: 100, y: 100 }],
    ["b", { x: 300, y: 100 }],
  ]);

  it("validates Align and Distribute against every authoritative selected object and lock", () => {
    expect(canvasArrangementValidity([
      { kind: "element", id: "a" },
      { kind: "element", id: "b" },
    ], new Set())).toEqual({ status: "ready", elementIds: ["a", "b"] });
    expect(canvasArrangementValidity([
      { kind: "element", id: "a" },
      { kind: "element", id: "b" },
      { kind: "element", id: "c" },
    ], new Set(["architectureElement:b"]))).toEqual({
      status: "rejected",
      elementIds: ["a", "b", "c"],
      reason: "Unlock 1 position before aligning or distributing this selection.",
    });
    expect(canvasArrangementValidity([
      { kind: "element", id: "a" },
      { kind: "element", id: "b" },
      { kind: "flow", id: "flow-1" },
    ], new Set())).toEqual({
      status: "rejected",
      elementIds: ["a", "b"],
      reason: "Align and Distribute require an element-only selection.",
    });
  });

  it("uses authoritative typed refs for fit and preserves the selected-plus-multi fallback", () => {
    expect(canvasEffectiveSelectionRefs(
      { kind: "flow", id: "flow-1" },
      ["ecu-1"],
    )).toEqual([
      { kind: "element", id: "ecu-1" },
      { kind: "flow", id: "flow-1" },
    ]);
    expect(canvasEffectiveSelectionRefs(
      { kind: "group", id: "group-1" },
      ["ecu-1"],
    )).toEqual([{ kind: "group", id: "group-1" }]);
    expect(canvasEffectiveSelectionRefs(
      { kind: "element", id: "stale-primary" },
      ["stale-primary"],
      [{ kind: "boundary", id: "zone-1" }, { kind: "flow", id: "flow-1" }],
    )).toEqual([{ kind: "boundary", id: "zone-1" }, { kind: "flow", id: "flow-1" }]);
  });

  it("unions visible element, flow, boundary, and group geometry for fit-selection", () => {
    expect(canvasSelectionBounds(
      [
        { kind: "element", id: "ecu-1" },
        { kind: "flow", id: "flow-1" },
        { kind: "boundary", id: "zone-1" },
        { kind: "group", id: "group-1" },
      ],
      {
        nodes: [{ id: "ecu-1", x: 0, y: 0, width: 172, height: 76 }],
        flows: [{ id: "flow-1", source: { x: 0, y: 0 }, target: { x: 300, y: 100 } }],
        boundaries: [{ id: "zone-1", x: -20, y: -10, width: 600, height: 300 }],
        groups: [{ id: "group-1", x: 500, y: 400, width: 172, height: 76 }],
      },
    )).toEqual({ x: -20, y: -10, width: 692, height: 486 });
  });

  it("offers Fit for boundary-only visible geometry", () => {
    const markup = renderToStaticMarkup(
      <ArchitectureCanvas
        architecture={{
          elements: [],
          flows: [],
          boundaries: [{ id: "zone", name: "Zone", x: 40, y: 80, width: 600, height: 400 }],
        }}
        selected={null}
        onSelect={() => {}}
      />,
    );
    const fitAt = markup.indexOf('aria-label="Fit diagram to view"');
    const fitTag = markup.slice(markup.lastIndexOf("<button", fitAt), markup.indexOf(">", fitAt));
    expect(fitAt).toBeGreaterThan(0);
    expect(fitTag).not.toContain("disabled");
  });

  it("maps removal, selection, fitting, and lock shortcuts without conflating a lockable selection with general editing", () => {
    expect(canvasEditingKeyEffect(key("Delete"), false)).toEqual({ kind: "remove" });
    expect(canvasEditingKeyEffect(key("Backspace"), false)).toEqual({ kind: "remove" });
    expect(canvasEditingKeyEffect(key("l"), true)).toEqual({ kind: "toggle-lock" });
    expect(canvasEditingKeyEffect(key("l"), false)).toEqual({ kind: "none" });
    expect(canvasEditingKeyEffect(key("a", { metaKey: true }), true)).toEqual({ kind: "select-all" });
    expect(canvasEditingKeyEffect(key("f"), true)).toEqual({ kind: "fit-selection" });
    expect(canvasEditingKeyEffect(key("f", { shiftKey: true }), true)).toEqual({ kind: "fit-model" });
  });

  it("maps add, clipboard, grouping, context, and cancellation with exact modifiers", () => {
    expect(canvasEditingKeyEffect(key("a"), false)).toEqual({ kind: "add" });
    expect(canvasEditingKeyEffect(key("c", { ctrlKey: true }), false)).toEqual({ kind: "copy" });
    expect(canvasEditingKeyEffect(key("v", { metaKey: true }), false)).toEqual({ kind: "paste" });
    expect(canvasEditingKeyEffect(key("d", { metaKey: true }), false)).toEqual({ kind: "duplicate" });
    expect(canvasEditingKeyEffect(key("g", { metaKey: true }), false)).toEqual({ kind: "group" });
    expect(canvasEditingKeyEffect(key("g", { metaKey: true, shiftKey: true }), false)).toEqual({ kind: "ungroup" });
    expect(canvasEditingKeyEffect(key("F10", { shiftKey: true }), false)).toEqual({ kind: "context" });
    expect(canvasEditingKeyEffect(key("Escape"), false)).toEqual({ kind: "cancel" });
    expect(canvasEditingKeyEffect(key("a", { altKey: true }), false)).toEqual({ kind: "none" });
  });

  it("converts background and context screen points to the same world coordinates", () => {
    const screen = { x: 250, y: 180 };
    const frameOrigin = { x: 50, y: 20 };
    const viewport = { x: 20, y: -10, k: 2 };

    expect(canvasBackgroundRequest(screen, frameOrigin, viewport)).toEqual({
      kind: "add-at",
      position: { x: 90, y: 85 },
    });
    expect(canvasContextRequest({ kind: "element", id: "gateway" }, screen, frameOrigin, viewport)).toEqual({
      kind: "context",
      selection: { kind: "element", id: "gateway" },
      screen,
      world: { x: 90, y: 85 },
    });
  });

  it("places an activated stencil from an unmoved native background press", () => {
    const screen = { x: 250, y: 180 };
    const frameOrigin = { x: 50, y: 20 };
    const viewport = { x: 20, y: -10, k: 2 };

    expect(canvasActivatedPlacementRequest(true, { kind: "pan", moved: false }, screen, frameOrigin, viewport)).toEqual({
      kind: "add-at",
      position: { x: 90, y: 85 },
    });
    expect(canvasActivatedPlacementRequest(false, { kind: "pan", moved: false }, screen, frameOrigin, viewport)).toBeUndefined();
    expect(canvasActivatedPlacementRequest(true, { kind: "pan", moved: true }, screen, frameOrigin, viewport)).toBeUndefined();
    expect(canvasActivatedPlacementRequest(true, { kind: "node" }, screen, frameOrigin, viewport)).toBeUndefined();
  });

  it("delivers the validated dragged stencil at the drop's world coordinate", () => {
    expect(canvasStencilDrop(
      {
        types: ["application/x-oxtara-system-stencil+json"],
        getData: () => '{"name":"Radar","kind":"process"}',
      },
      { x: 260, y: 170 },
      { x: 60, y: 20 },
      { x: 20, y: 10, k: 2 },
    )).toEqual({
      stencil: { name: "Radar", kind: "process" },
      position: { x: 90, y: 70 },
    });
    expect(canvasStencilDrop(
      { types: ["text/plain"], getData: () => "Radar" },
      { x: 260, y: 170 },
      { x: 60, y: 20 },
      { x: 20, y: 10, k: 2 },
    )).toBeUndefined();
  });

  it("allows a connection drop only for a supplied compatible target other than its source", () => {
    const compatible = new Set(["gateway", "cloud"]);
    expect(isCompatibleConnectionTarget("gateway", "cloud", compatible)).toBe(true);
    expect(isCompatibleConnectionTarget("gateway", "gateway", compatible)).toBe(false);
    expect(isCompatibleConnectionTarget("gateway", "sensor", compatible)).toBe(false);
  });

  it("never exposes a connection source handle for a legacy trust-boundary element", () => {
    const sourceIds = new Set(["gateway"]);
    expect(isCompatibleConnectionSource(
      { ...el("gateway", "Gateway"), kind: "process" },
      sourceIds,
    )).toBe(true);
    expect(isCompatibleConnectionSource({
      ...el("legacy-zone", "Legacy zone"),
      kind: "trustBoundary",
    }, sourceIds)).toBe(false);

    const markup = renderToStaticMarkup(
      <ArchitectureCanvas
        architecture={{
          elements: [
            { ...el("gateway", "Gateway"), kind: "process" },
            { ...el("legacy-zone", "Legacy zone"), kind: "trustBoundary" },
          ],
          flows: [],
        }}
        selected={{ kind: "element", id: "legacy-zone" }}
        interactive
        onSelect={() => {}}
        onRequest={() => {}}
        compatibleSourceIds={sourceIds}
      />,
    );
    expect(markup).toContain('aria-label="Connect from Gateway"');
    expect(markup).not.toContain('aria-label="Connect from Legacy zone"');
    expect(markup.match(/architecture-connect-handle/g) ?? []).toHaveLength(1);
  });

  it("never starts a geometry draft when the canvas lacks a commit port or any target is locked", () => {
    const locked = new Set(["architectureElement:gateway"]);
    expect(canStartGeometryDrag(true, true, ["architectureElement:cloud"], locked)).toBe(true);
    expect(canStartGeometryDrag(true, true, ["architectureElement:gateway"], locked)).toBe(false);
    expect(canStartGeometryDrag(true, false, ["architectureElement:cloud"], locked)).toBe(false);
    expect(canStartGeometryDrag(false, true, ["architectureElement:cloud"], locked)).toBe(false);
  });

  it("materializes spatial maps and full boundary lists at the typed command port", () => {
    expect(canvasMoveCommand(new Map([
      ["gateway", { x: 120, y: 240 }],
      ["cloud", { x: 600, y: 80 }],
    ]))).toEqual({
      kind: "elements.move",
      positions: { gateway: { x: 120, y: 240 }, cloud: { x: 600, y: 80 } },
    });
    const boundaries = [{ id: "vehicle", name: "Vehicle", x: 20, y: 30, width: 800, height: 500 }];
    expect(canvasBoundaryCommand(boundaries)).toEqual({ kind: "boundary.replace-all", boundaries });
  });

  it("prepares a full canvas boundary command when its locked sibling is unchanged", () => {
    const vehicle = { id: "vehicle", name: "Vehicle", x: 20, y: 30, width: 800, height: 500 };
    const backend = { id: "backend", name: "Backend", x: 860, y: 30, width: 300, height: 500 };
    const project: Project = {
      id: "project", name: "Canvas", description: "", vehicleType: "Vehicle", version: "1.0",
      standard: "ISO/SAE 21434", createdAt: "2026-08-26T00:00:00.000Z", updatedAt: "2026-08-26T00:00:00.000Z",
      items: [], controls: [], architecture: { elements: [], flows: [], boundaries: [vehicle, backend] },
      canvasWorkspace: {
        schemaVersion: 1, layouts: {}, groups: [], collapsedGroupIds: [], savedViews: [],
        lockedObjectKeys: ["trustBoundary:vehicle"],
      },
    };
    const command = canvasBoundaryCommand([vehicle, { ...backend, x: 880 }]);

    expect(prepareSystemCanvasCommand(project, command)).toEqual(expect.objectContaining({
      status: "ready",
      command,
    }));
  });

  it("commits a pointer draft only after a changed pointer-up, never on cancellation or a click without movement", () => {
    const origin = { x: 100, y: 200 };
    expect(shouldCommitPointerDraft("pointerup", origin, { x: 108, y: 200 })).toBe(true);
    expect(shouldCommitPointerDraft("pointerup", origin, { x: 100, y: 200 })).toBe(false);
    expect(shouldCommitPointerDraft("pointercancel", origin, { x: 108, y: 200 })).toBe(false);
  });

  it("reserves geometry drafts for the primary contact's primary button", () => {
    expect(isPrimaryCanvasPointer({ button: 0, isPrimary: true })).toBe(true);
    expect(isPrimaryCanvasPointer({ button: 0, isPrimary: false })).toBe(false);
    expect(isPrimaryCanvasPointer({ button: 1, isPrimary: true })).toBe(false);
    expect(isPrimaryCanvasPointer({ button: 2, isPrimary: true })).toBe(false);
  });

  it("ignores cross-pointer preview, commit, and cancellation while the initiating pointer owns the draft", () => {
    expect(canvasPointerDraftEffect(7, 8, "pointermove")).toEqual({ kind: "ignore" });
    expect(canvasPointerDraftEffect(7, 8, "pointerup")).toEqual({ kind: "ignore" });
    expect(canvasPointerDraftEffect(7, 8, "pointercancel")).toEqual({ kind: "ignore" });
    expect(canvasPointerDraftEffect(7, 7, "pointermove")).toEqual({ kind: "preview" });
    expect(canvasPointerDraftEffect(7, 7, "pointerup")).toEqual({ kind: "commit" });
    expect(canvasPointerDraftEffect(7, 7, "pointercancel")).toEqual({ kind: "cancel" });
  });

  it("admits exactly one pointer draft owner across mixed surfaces and releases it only for that pointer", () => {
    let owner = canvasDraftRoute(null, {
      type: "start", kind: "group", pointerId: 7, button: 0, isPrimary: true,
    }).owner;
    expect(owner).toEqual({ kind: "group", pointerId: 7 });

    const secondStart = canvasDraftRoute(owner, {
      type: "start", kind: "node", pointerId: 8, button: 0, isPrimary: true,
    });
    expect(secondStart).toEqual({ owner, effect: "ignore" });
    expect(canvasDraftRoute(owner, { type: "pointermove", pointerId: 8 })).toEqual({ owner, effect: "ignore" });
    expect(canvasDraftRoute(owner, { type: "pointerup", pointerId: 8 })).toEqual({ owner, effect: "ignore" });

    expect(canvasDraftRoute(owner, { type: "pointermove", pointerId: 7 })).toEqual({ owner, effect: "preview" });
    const completion = canvasDraftRoute(owner, { type: "pointerup", pointerId: 7 });
    expect(completion).toEqual({ owner: null, effect: "commit" });
    owner = completion.owner;
    expect(canvasDraftRoute(owner, {
      type: "start", kind: "connect", pointerId: 8, button: 0, isPrimary: true,
    })).toEqual({ owner: { kind: "connect", pointerId: 8 }, effect: "start" });
  });

  it("rejects non-primary starts and makes cross-pointer cancellation a total no-op", () => {
    expect(canvasDraftRoute(null, {
      type: "start", kind: "pan", pointerId: 3, button: 0, isPrimary: false,
    })).toEqual({ owner: null, effect: "ignore" });
    const owner = { kind: "boundary" as const, pointerId: 4 };
    expect(canvasDraftRoute(owner, { type: "pointercancel", pointerId: 5 })).toEqual({ owner, effect: "ignore" });
    expect(canvasDraftRoute(owner, { type: "pointercancel", pointerId: 4 })).toEqual({ owner: null, effect: "cancel" });
  });

  it("cancels every representative draft kind on Escape without producing a commit effect", () => {
    for (const kind of ["node", "group", "boundary", "pan", "connect"] as const) {
      expect(canvasDraftRoute({ kind, pointerId: 21 }, { type: "escape" }))
        .toEqual({ owner: null, effect: "cancel" });
    }
  });

  it("routes Escape to every active draft before interactive and shortcut admission gates", () => {
    const escape = key("Escape");
    const actions: string[] = [];
    for (const kind of ["node", "group", "boundary", "marquee", "pan", "connect"] as const) {
      const decision = canvasRootKeyDecision(escape, kind, false, false, false);
      expect(decision).toEqual({ kind: "cancel-draft" });
      if (decision.kind === "admit-editing") actions.push("editing");
    }
    expect(actions).toEqual([]);
    expect(canvasRootKeyDecision(escape, null, false, false, false)).toEqual({ kind: "none" });
    expect(canvasRootKeyDecision(key("Delete"), "node", false, false, false)).toEqual({ kind: "none" });
  });

  it("uses one cancellation announcement decision for connection loss, Escape, and pointer cancellation", () => {
    expect(canvasDraftCancellationAnnouncement("connect")).toBe("Connection cancelled.");
    expect(canvasDraftCancellationAnnouncement("pan", "escape")).toBe("Canvas action cancelled.");
    for (const kind of ["node", "group", "boundary", "marquee", "pan"] as const) {
      expect(canvasDraftCancellationAnnouncement(kind)).toBe("");
    }
  });

  it("cancels only matching lost capture and permits a clean pointer-id reuse after stale terminals are ignored", () => {
    const owner = { kind: "group" as const, pointerId: 31 };
    expect(canvasDraftRoute(owner, { type: "lostpointercapture", pointerId: 32 }))
      .toEqual({ owner, effect: "ignore" });
    const lost = canvasDraftRoute(owner, { type: "lostpointercapture", pointerId: 31 });
    expect(lost).toEqual({ owner: null, effect: "cancel" });
    expect(canvasDraftRoute(lost.owner, { type: "pointerup", pointerId: 31 }))
      .toEqual({ owner: null, effect: "ignore" });
    expect(canvasDraftRoute(lost.owner, {
      type: "start", kind: "node", pointerId: 31, button: 0, isPrimary: true,
    })).toEqual({ owner: { kind: "node", pointerId: 31 }, effect: "start" });
  });

  it("invalidates geometry drafts when targets, projection identity, interaction, ports, or locks change", () => {
    const available = {
      geometryEnabled: true,
      multiEnabled: true,
      connectionEnabled: true,
      elementIds: new Set(["a", "b"]),
      boundaryIds: new Set(["vehicle"]),
      groups: new Map([["network", { collapsed: false, memberIds: ["a", "b"] }]]),
      lockedObjectKeys: new Set<string>(),
    };
    const nodeDraft = {
      kind: "node" as const,
      id: "a",
      memberIds: ["a", "b"],
      objectKeys: ["architectureElement:a", "architectureElement:b"],
    };
    const groupDraft = {
      kind: "group" as const,
      id: "network",
      memberIds: ["a", "b"],
      objectKeys: ["architectureElement:a", "architectureElement:b"],
      collapsed: false,
    };
    const boundaryDraft = {
      kind: "boundary" as const,
      id: "vehicle",
      objectKeys: ["trustBoundary:vehicle"],
    };

    expect(canvasDraftTargetIsValid(nodeDraft, available)).toBe(true);
    expect(canvasDraftTargetIsValid(nodeDraft, { ...available, elementIds: new Set(["a"]) })).toBe(false);
    expect(canvasDraftTargetIsValid(nodeDraft, {
      ...available,
      visibleElementIds: new Set(["a"]),
    })).toBe(false);
    expect(canvasDraftTargetIsValid(groupDraft, {
      ...available,
      groups: new Map([["network", { collapsed: true, memberIds: ["a", "b"] }]]),
    })).toBe(false);
    expect(canvasDraftTargetIsValid(groupDraft, {
      ...available,
      groups: new Map([["network", { collapsed: false, memberIds: ["a"] }]]),
    })).toBe(false);
    expect(canvasDraftTargetIsValid(boundaryDraft, { ...available, geometryEnabled: false })).toBe(false);
    expect(canvasDraftTargetIsValid(boundaryDraft, {
      ...available,
      lockedObjectKeys: new Set(["trustBoundary:vehicle"]),
    })).toBe(false);
  });

  it("invalidates connection and marquee ownership with their ports while pan remains locally valid", () => {
    const unavailable = {
      geometryEnabled: false,
      multiEnabled: false,
      connectionEnabled: false,
      elementIds: new Set(["a"]),
      boundaryIds: new Set<string>(),
      groups: new Map(),
      lockedObjectKeys: new Set<string>(),
    };
    expect(canvasDraftTargetIsValid({ kind: "connect", sourceId: "a" }, unavailable)).toBe(false);
    expect(canvasDraftTargetIsValid({ kind: "marquee" }, unavailable)).toBe(false);
    expect(canvasDraftTargetIsValid({ kind: "pan" }, unavailable)).toBe(true);
    expect(canvasDraftTargetIsValid(
      { kind: "connect", sourceId: "missing" },
      { ...unavailable, connectionEnabled: true },
    )).toBe(false);
    expect(canvasDraftTargetIsValid(
      { kind: "connect", sourceId: "a", targetId: "removed-target" },
      { ...unavailable, connectionEnabled: true },
    )).toBe(false);
  });

  it("routes an expanded group pointer sequence to one command and none for mixed, cancelled, or no-op terminals", () => {
    const expandedGroup = { ...movableGroup, collapsed: false, rect: movableGroup.expandedRect };
    const commands: ReturnType<typeof canvasGroupMoveCommand>[] = [];
    let owner = canvasDraftRoute(null, {
      type: "start", kind: "group", pointerId: 11, button: 0, isPrimary: true,
    }).owner;

    expect(canvasDraftRoute(owner, { type: "pointermove", pointerId: 12 }).effect).toBe("ignore");
    expect(canvasDraftRoute(owner, { type: "pointerup", pointerId: 12 }).effect).toBe("ignore");
    expect(canvasDraftRoute(owner, { type: "pointermove", pointerId: 11 }).effect).toBe("preview");
    const terminal = canvasDraftRoute(owner, { type: "pointerup", pointerId: 11 });
    if (terminal.effect === "commit") {
      commands.push(canvasGroupMoveCommand(expandedGroup, memberPositions(), { x: 16, y: 8 }, new Set(), "pointerup"));
    }
    owner = terminal.owner;
    expect(commands).toEqual([{
      kind: "elements.move",
      positions: { a: { x: 116, y: 108 }, b: { x: 316, y: 108 } },
    }]);
    expect(owner).toBeNull();
    expect(canvasDraftRoute(owner, { type: "pointerup", pointerId: 11 }).effect).toBe("ignore");

    const cancelled = canvasDraftRoute({ kind: "group", pointerId: 13 }, { type: "pointercancel", pointerId: 13 });
    expect(cancelled).toEqual({ owner: null, effect: "cancel" });
    expect(canvasGroupMoveCommand(expandedGroup, memberPositions(), { x: 0, y: 0 }, new Set(), "pointerup")).toBeUndefined();
    expect(canvasGroupMoveCommand(expandedGroup, memberPositions(), { x: 16, y: 8 }, new Set(), "pointercancel")).toBeUndefined();
    expect(commands).toHaveLength(1);
  });

  it("moves every unlocked collapsed-group member in one pointer-up command", () => {
    expect(canvasGroupMoveCommand(
      movableGroup,
      memberPositions(),
      { x: 16, y: -8 },
      new Set(),
      "pointerup",
    )).toEqual({
      kind: "elements.move",
      positions: { a: { x: 116, y: 92 }, b: { x: 316, y: 92 } },
    });
  });

  it("previews only the active collapsed proxy without mutating its resolved rectangle", () => {
    expect(canvasGroupPreviewRect(movableGroup, "network", { x: 124, y: 92 })).toEqual({
      x: 124, y: 92, width: 172, height: 76,
    });
    expect(canvasGroupPreviewRect(movableGroup, "other", { x: 124, y: 92 })).toEqual({
      x: 76, y: 76, width: 172, height: 76,
    });
    expect(movableGroup.rect).toEqual({ x: 76, y: 76, width: 172, height: 76 });
  });

  it("refuses the whole expanded-group move when any member is locked", () => {
    expect(canvasGroupMoveCommand(
      { ...movableGroup, collapsed: false, rect: movableGroup.expandedRect },
      memberPositions(),
      { x: 16, y: 0 },
      new Set(["architectureElement:b"]),
      "pointerup",
    )).toBeUndefined();
  });

  it("emits no expanded-group command for pointer no-op or cancellation", () => {
    const expandedGroup = { ...movableGroup, collapsed: false, rect: movableGroup.expandedRect };
    expect(canvasGroupMoveCommand(expandedGroup, memberPositions(), { x: 0, y: 0 }, new Set(), "pointerup")).toBeUndefined();
    expect(canvasGroupMoveCommand(expandedGroup, memberPositions(), { x: 16, y: 0 }, new Set(), "pointercancel")).toBeUndefined();
  });

  it("materializes an Alt+Arrow expanded-group nudge as one atomic member command", () => {
    const effect = canvasObjectKeyEffect("ArrowDown", true, true, true);
    expect(effect).toEqual({ kind: "nudge", dx: 0, dy: 1 });
    if (effect.kind !== "nudge") return;
    expect(canvasGroupMoveCommand(
      { ...movableGroup, collapsed: false, rect: movableGroup.expandedRect },
      memberPositions(),
      { x: effect.dx * 8, y: effect.dy * 8 },
      new Set(),
      "keyboard",
    )).toEqual({
      kind: "elements.move",
      positions: { a: { x: 100, y: 108 }, b: { x: 300, y: 108 } },
    });
  });

  it("keeps outward expanded-group keyboard nudges pinned at every world edge instead of reversing direction", () => {
    const minGroup = {
      ...movableGroup,
      collapsed: false,
      rect: { x: -6, y: 0, width: 420, height: 124 },
    };
    const minPositions = new Map([
      ["a", { x: 18, y: 24 }],
      ["b", { x: 218, y: 124 }],
    ]);
    const maxGroup = {
      ...movableGroup,
      collapsed: false,
      rect: { x: 11576, y: 11676, width: 420, height: 124 },
    };
    const maxPositions = new Map([
      ["a", { x: 11600, y: 11700 }],
      ["b", { x: 11828, y: 11924 }],
    ]);

    for (const [keyName, group, groupPositions] of [
      ["ArrowLeft", minGroup, minPositions],
      ["ArrowUp", minGroup, minPositions],
      ["ArrowRight", maxGroup, maxPositions],
      ["ArrowDown", maxGroup, maxPositions],
    ] as const) {
      const effect = canvasObjectKeyEffect(keyName, true, true, true);
      expect(effect.kind).toBe("nudge");
      if (effect.kind === "nudge") {
        expect(canvasGroupKeyboardNudge(group, groupPositions, effect, false, new Set())).toBeUndefined();
      }
    }
  });

  it("moves an edge-pinned expanded group inward with one raw shared keyboard delta", () => {
    const group = {
      ...movableGroup,
      collapsed: false,
      rect: { x: -6, y: 0, width: 420, height: 124 },
    };
    const effect = canvasObjectKeyEffect("ArrowRight", true, true, true);
    expect(effect.kind).toBe("nudge");
    if (effect.kind !== "nudge") return;

    expect(canvasGroupKeyboardNudge(
      group,
      new Map([["a", { x: 18, y: 24 }], ["b", { x: 218, y: 124 }]]),
      effect,
      false,
      new Set(),
    )).toEqual({
      command: {
        kind: "elements.move",
        positions: { a: { x: 26, y: 24 }, b: { x: 226, y: 124 } },
      },
      position: { x: 2, y: 0 },
    });
  });

  it("clears stale element multi-selection before an expanded group L shortcut targets its members", () => {
    const expandedGroup = { ...movableGroup, collapsed: false, rect: movableGroup.expandedRect };
    const groups: ResolvedCanvasGroups = {
      groups: [expandedGroup],
      groupById: new Map([[expandedGroup.id, expandedGroup]]),
      groupByElementId: new Map([["a", expandedGroup], ["b", expandedGroup]]),
      hiddenElementIds: new Set(),
      hiddenFlowIds: new Set(),
    };
    const activated = canvasSelectionActivation({ kind: "group", id: "network" }, ["old-a", "old-b"]);
    const lockKeys = canvasLockKeysForSelection(activated.selection, activated.multi, groups);

    expect(activated).toEqual({ selection: { kind: "group", id: "network" }, multi: [] });
    expect(canvasEditingKeyEffect(key("l"), lockKeys.length > 0)).toEqual({ kind: "toggle-lock" });
    expect({ kind: "position.lock", keys: lockKeys, locked: true }).toEqual({
      kind: "position.lock",
      keys: ["architectureElement:a", "architectureElement:b"],
      locked: true,
    });
    expect(lockKeys).not.toContain("architectureElement:old-a");
  });

  it("preserves authoritative mixed refs when pointer or keyboard context activates one typed member", () => {
    const refs = [
      { kind: "group" as const, id: "safety" },
      { kind: "element" as const, id: "c" },
      { kind: "flow" as const, id: "crossing" },
    ];
    expect(canvasSelectionActivation({ kind: "group", id: "safety" }, ["c"], refs)).toEqual({
      selection: { kind: "group", id: "safety" },
      multi: ["c"],
    });
    expect(canvasSelectionActivation({ kind: "group", id: "outside" }, ["c"], refs)).toEqual({
      selection: { kind: "group", id: "outside" },
      multi: [],
    });
  });

  it("applies the same stale-multi clearing and group identity to collapsed selection and context", () => {
    const groups: ResolvedCanvasGroups = {
      groups: [movableGroup],
      groupById: new Map([[movableGroup.id, movableGroup]]),
      groupByElementId: new Map([["a", movableGroup], ["b", movableGroup]]),
      hiddenElementIds: new Set(["a", "b"]),
      hiddenFlowIds: new Set(),
    };
    const activated = canvasSelectionActivation({ kind: "group", id: "network" }, ["old-a"]);
    expect(activated.multi).toEqual([]);
    expect(canvasLockKeysForSelection(activated.selection, ["old-a"], groups)).toEqual([
      "architectureElement:a", "architectureElement:b",
    ]);
    expect(canvasContextRequest(
      activated.selection,
      { x: 120, y: 80 },
      { x: 20, y: 20 },
      { x: 0, y: 0, k: 1 },
    )).toEqual({
      kind: "context",
      selection: { kind: "group", id: "network" },
      screen: { x: 120, y: 80 },
      world: { x: 100, y: 60 },
    });
  });

  it("keeps ordinary selection-scoped shortcuts on controlled selection when roving focus differs", () => {
    const effectInputs = [
      key("Delete"),
      key("f"),
      key("c", { ctrlKey: true }),
      key("d", { metaKey: true }),
      key("g", { metaKey: true }),
      key("g", { metaKey: true, shiftKey: true }),
      key("l"),
    ];
    const controlled = { kind: "element" as const, id: "a" };
    for (const input of effectInputs) {
      const effect = canvasEditingKeyEffect(input, true);
      expect(canvasEffectiveShortcutSelection(
        effect,
        { kind: "element", id: "b" },
        controlled,
        ["a", "c"],
      )).toEqual({ selection: controlled, multi: ["a", "c"], activate: false });
    }
    expect(canvasLockKeysForSelection(controlled, ["a", "c"])).toEqual([
      "architectureElement:a", "architectureElement:c",
    ]);
  });

  it("keeps stale group-era element ids out of ordinary shortcut targets regardless of focused object", () => {
    const groups: ResolvedCanvasGroups = {
      groups: [movableGroup],
      groupById: new Map([[movableGroup.id, movableGroup]]),
      groupByElementId: new Map([["a", movableGroup], ["b", movableGroup]]),
      hiddenElementIds: new Set(["a", "b"]),
      hiddenFlowIds: new Set(),
    };
    const controlled = { kind: "group" as const, id: "network" };
    const effectInputs = [
      key("Delete"),
      key("f"),
      key("c", { ctrlKey: true }),
      key("d", { metaKey: true }),
      key("g", { metaKey: true }),
      key("g", { metaKey: true, shiftKey: true }),
      key("l"),
    ];
    for (const focused of [{ kind: "element" as const, id: "e" }, { kind: "flow" as const, id: "flow" }]) {
      for (const input of effectInputs) {
        const target = canvasEffectiveShortcutSelection(
          canvasEditingKeyEffect(input, true),
          focused,
          controlled,
          ["old-a", "old-b"],
        );
        expect(target).toEqual({ selection: controlled, multi: [], activate: false });
        expect(target.multi).not.toContain("e");
      }
    }
    expect(canvasLockKeysForSelection(controlled, [], groups)).toEqual([
      "architectureElement:a", "architectureElement:b",
    ]);
  });

  it("lets only Shift+F10 context override controlled selection and sanitizes its target", () => {
    const context = canvasEditingKeyEffect(key("F10", { shiftKey: true }), true);
    expect(canvasEffectiveShortcutSelection(
      context,
      { kind: "element", id: "b" },
      { kind: "element", id: "a" },
      ["a", "c"],
    )).toEqual({ selection: { kind: "element", id: "b" }, multi: ["a", "c"], activate: true });
    expect(canvasEffectiveShortcutSelection(
      context,
      { kind: "group", id: "focused-group" },
      { kind: "element", id: "a" },
      ["a", "c"],
    )).toEqual({ selection: { kind: "group", id: "focused-group" }, multi: [], activate: true });

    for (const focused of [{ kind: "element" as const, id: "e" }, { kind: "flow" as const, id: "flow" }]) {
      expect(canvasEffectiveShortcutSelection(
        context,
        focused,
        { kind: "group", id: "network" },
        ["old-a", "old-b"],
      )).toEqual({ selection: focused, multi: [], activate: true });
    }
    const target = canvasEffectiveShortcutSelection(
      context,
      { kind: "element", id: "b" },
      null,
      [],
    );
    expect(canvasContextRequest(target.selection, { x: 120, y: 80 }, { x: 20, y: 20 }, { x: 0, y: 0, k: 1 })).toEqual({
      kind: "context",
      selection: { kind: "element", id: "b" },
      screen: { x: 120, y: 80 },
      world: { x: 100, y: 60 },
    });
  });

  it("does not promote roving focus when ordinary shortcuts have no controlled selection", () => {
    for (const input of [
      key("Delete"),
      key("f"),
      key("c", { ctrlKey: true }),
      key("d", { metaKey: true }),
      key("g", { metaKey: true }),
      key("l"),
    ]) {
      expect(canvasEffectiveShortcutSelection(
        canvasEditingKeyEffect(input, true),
        { kind: "element", id: "b" },
        null,
        [],
      )).toEqual({ selection: null, multi: [], activate: false });
    }
  });

  it("keeps global shortcuts free of focused-group selection side effects", () => {
    const controlledSelection = { kind: "element" as const, id: "old-a" };
    const controlledMulti = ["old-a", "old-b"];
    for (const input of [
      key("a", { metaKey: true }),
      key("a"),
      key("v", { metaKey: true }),
      key("f", { shiftKey: true }),
      key("Escape"),
    ]) {
      const effect = canvasEditingKeyEffect(input, true);
      expect(canvasEffectiveShortcutSelection(
        effect,
        { kind: "group", id: "focused" },
        controlledSelection,
        controlledMulti,
      )).toEqual({ selection: controlledSelection, multi: controlledMulti, activate: false });
    }
    expect(canvasSelectionActivation({ kind: "element", id: "a" }, ["a", "b"]).multi).toEqual(["a", "b"]);
  });

  it("clamps one shared group delta at the minimum corner without deforming member offsets", () => {
    expect(canvasGroupMoveCommand(
      movableGroup,
      new Map([["a", { x: 30, y: 40 }], ["b", { x: 230, y: 140 }]]),
      { x: -20, y: -30 },
      new Set(),
      "pointerup",
    )).toEqual({
      kind: "elements.move",
      positions: { a: { x: 18, y: 24 }, b: { x: 218, y: 124 } },
    });
  });

  it("clamps one shared group delta at the maximum corner without deforming member offsets", () => {
    expect(canvasGroupMoveCommand(
      movableGroup,
      new Map([["a", { x: 11600, y: 11700 }], ["b", { x: 11820, y: 11920 }]]),
      { x: 20, y: 20 },
      new Set(),
      "pointerup",
    )).toEqual({
      kind: "elements.move",
      positions: { a: { x: 11608, y: 11704 }, b: { x: 11828, y: 11924 } },
    });
  });

  it("treats an outward group move as a no-op when a member already pins each requested edge", () => {
    expect(canvasGroupMoveCommand(
      movableGroup,
      new Map([["a", { x: 100, y: 100 }], ["b", { x: 11828, y: 11924 }]]),
      { x: 20, y: 20 },
      new Set(),
      "pointerup",
    )).toBeUndefined();
  });
});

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
  it("suspends roving and nudge decisions while a parent transient surface owns shortcuts", () => {
    expect(canvasObjectKeyEffect("ArrowRight", false, true, false)).toEqual({ kind: "none" });
    expect(canvasObjectKeyEffect("ArrowRight", true, true, false)).toEqual({ kind: "none" });
    expect(canvasObjectKeyEffect("ArrowRight", false, true, true)).toEqual({ kind: "move", delta: 1 });
    expect(canvasObjectKeyEffect("ArrowRight", true, true, true)).toEqual({ kind: "nudge", dx: 1, dy: 0 });
  });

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

  it("retains one accessible tab stop while parent-owned surfaces suspend object shortcuts", () => {
    const markup = renderToStaticMarkup(
      <ArchitectureCanvas
        architecture={outOfOrderArchitecture()}
        selected={null}
        interactive
        shortcutsEnabled={false}
        onSelect={() => {}}
        onCommand={() => {}}
      />,
    );
    expect(markup.match(/tabindex="0"/g) ?? []).toHaveLength(1);
  });
});

describe("ArchitectureCanvas Phase 2A markup", () => {
  const architecture: Architecture = {
    elements: [
      el("a", "Gateway A", { x: 100, y: 100 }),
      el("b", "Gateway B", { x: 300, y: 100 }),
      el("outside", "Cloud", { x: 700, y: 100 }),
      el("c", "Brake ECU", { x: 140, y: 360 }),
      el("d", "Steering ECU", { x: 360, y: 360 }),
    ],
    flows: [
      { ...flow("internal", "a", "b"), name: "Internal" },
      { ...flow("crossing", "a", "outside"), name: "Crossing" },
      { ...flow("expanded-flow", "c", "outside"), name: "Expanded crossing" },
    ],
    boundaries: [{ id: "vehicle", name: "Vehicle", x: 40, y: 40, width: 580, height: 500 }],
  };

  const collapsed = {
    id: "powertrain",
    lens: "system" as const,
    name: "Powertrain",
    memberKeys: ["architectureElement:a", "architectureElement:b"],
    memberIds: ["a", "b"],
    collapsed: true,
    expandedRect: { x: 76, y: 76, width: 420, height: 124 },
    rect: { x: 76, y: 76, width: 172, height: 76 },
  };
  const expanded = {
    id: "safety",
    lens: "system" as const,
    name: "Safety domain",
    memberKeys: ["architectureElement:c", "architectureElement:d"],
    memberIds: ["c", "d"],
    collapsed: false,
    expandedRect: { x: 116, y: 336, width: 440, height: 124 },
    rect: { x: 116, y: 336, width: 440, height: 124 },
  };
  const resolvedGroups: ResolvedCanvasGroups = {
    groups: [collapsed, expanded],
    groupById: new Map([[collapsed.id, collapsed], [expanded.id, expanded]]),
    groupByElementId: new Map([
      ["a", collapsed], ["b", collapsed], ["c", expanded], ["d", expanded],
    ]),
    hiddenElementIds: new Set(["a", "b"]),
    hiddenFlowIds: new Set(["internal"]),
  };

  function renderedSelectionAnnouncement({
    selected,
    selectionRefs,
    layers,
  }: {
    selected: Exclude<ArchitectureSelection, null>;
    selectionRefs: ArchitectureObjectRef[];
    layers?: Partial<CanvasLayerVisibility>;
  }): string {
    const markup = renderToStaticMarkup(
      <ArchitectureCanvas
        architecture={architecture}
        selected={selected}
        selectionRefs={selectionRefs}
        onSelect={() => {}}
        resolvedGroups={resolvedGroups}
        layers={{
          elements: true,
          flows: true,
          trustBoundaries: true,
          analystGroups: true,
          labels: true,
          warnings: true,
          ...layers,
        }}
      />,
    );
    return markup.match(/<span class="sr-only" aria-live="polite" aria-atomic="true">([^<]*)<\/span>/)?.[1] ?? "";
  }

  it.each([
    [{ kind: "element", id: "outside" } as const, { elements: false }],
    [{ kind: "flow", id: "crossing" } as const, { flows: false }],
    [{ kind: "boundary", id: "vehicle" } as const, { trustBoundaries: false }],
    [{ kind: "group", id: "safety" } as const, { analystGroups: false }],
  ])("announces one hidden selected %s when its effective layer is off", (ref, layers) => {
    expect(renderedSelectionAnnouncement({ selected: ref, selectionRefs: [ref], layers }))
      .toBe("1 object selected. 1 selected object hidden.");
  });

  it("counts selected members and internal flows hidden by a collapsed group", () => {
    expect(renderedSelectionAnnouncement({
      selected: { kind: "element", id: "a" },
      selectionRefs: [{ kind: "element", id: "a" }],
    })).toBe("1 object selected. 1 selected object hidden.");
    expect(renderedSelectionAnnouncement({
      selected: { kind: "flow", id: "internal" },
      selectionRefs: [{ kind: "flow", id: "internal" }],
    })).toBe("1 object selected. 1 selected object hidden.");
  });

  it("deduplicates authoritative mixed refs and announces visibility transitions without a selection change", () => {
    const selectionRefs: ArchitectureObjectRef[] = [
      { kind: "element", id: "outside" },
      { kind: "flow", id: "crossing" },
      { kind: "flow", id: "crossing" },
      { kind: "boundary", id: "vehicle" },
    ];
    const selected = { kind: "element", id: "outside" } as const;

    expect(renderedSelectionAnnouncement({ selected, selectionRefs }))
      .toBe("3 objects selected.");
    expect(renderedSelectionAnnouncement({
      selected,
      selectionRefs,
      layers: { flows: false, trustBoundaries: false },
    })).toBe("3 objects selected. 2 selected objects hidden.");
  });

  it("disables every Align and Distribute control with an actionable locked mixed-selection reason", () => {
    const markup = renderToStaticMarkup(
      <ArchitectureCanvas
        architecture={{ elements: architecture.elements.slice(0, 3), flows: [] }}
        selected={{ kind: "element", id: "a" }}
        multi={["a", "b", "outside"]}
        selectionRefs={[
          { kind: "element", id: "a" },
          { kind: "element", id: "b" },
          { kind: "element", id: "outside" },
        ]}
        interactive
        onSelect={() => {}}
        onCommand={() => {}}
        lockedObjectKeys={new Set(["architectureElement:b"])}
      />,
    );
    const reason = "Unlock 1 position before aligning or distributing this selection.";
    expect(markup).toContain(reason);
    expect(markup.match(/<button[^>]*disabled=""[^>]*aria-describedby="architecture-arrangement-reason"/g) ?? []).toHaveLength(8);
  });

  it("uses typed selectionRefs to disable arrangement when a flow is also selected", () => {
    const markup = renderToStaticMarkup(
      <ArchitectureCanvas
        architecture={architecture}
        selected={{ kind: "element", id: "a" }}
        multi={["a", "b"]}
        selectionRefs={[
          { kind: "element", id: "a" },
          { kind: "element", id: "b" },
          { kind: "flow", id: "crossing" },
        ]}
        interactive
        onSelect={() => {}}
        onCommand={() => {}}
      />,
    );
    expect(markup).toContain("Align and Distribute require an element-only selection.");
    expect(markup.match(/<button[^>]*disabled=""[^>]*aria-describedby="architecture-arrangement-reason"/g) ?? []).toHaveLength(6);
  });

  it("replaces collapsed members with one selectable proxy and removes hidden nodes and internal flows from the focus order", () => {
    expect(focusOrder(architecture, resolvedGroups).map(({ kind, id }) => `${kind}:${id}`)).toEqual([
      "group:powertrain",
      "element:outside",
      "group:safety",
      "element:c",
      "element:d",
      "flow:crossing",
      "flow:expanded-flow",
      "boundary:vehicle",
    ]);

    const markup = renderToStaticMarkup(
      <ArchitectureCanvas
        architecture={architecture}
        selected={null}
        onSelect={() => {}}
        resolvedGroups={resolvedGroups}
      />,
    );
    expect(markup).toContain('data-testid="architecture-group-powertrain"');
    expect(markup).toContain('aria-label="Powertrain, collapsed group, 2 elements"');
    expect(markup).not.toContain('data-testid="architecture-node-a"');
    expect(markup).not.toContain('data-testid="architecture-node-b"');
    expect(markup).not.toContain("Internal:");
    expect(markup).toContain("Crossing: Powertrain to Cloud, CAN");
    expect(markup.match(/class="architecture-flow-path/g) ?? []).toHaveLength(2);
    expect(markup.match(/tabindex="0"/g) ?? []).toHaveLength(1);
  });

  it("renders an expanded analyst boundary behind its visible member nodes", () => {
    const markup = renderToStaticMarkup(
      <ArchitectureCanvas architecture={architecture} selected={null} onSelect={() => {}} resolvedGroups={resolvedGroups} />,
    );
    const groupAt = markup.indexOf('class="architecture-analyst-group"');
    const groupTag = markup.slice(groupAt, markup.indexOf(">", groupAt));
    const boundaryAt = markup.indexOf('class="architecture-boundary ');
    const boundaryTag = markup.slice(boundaryAt, markup.indexOf(">", boundaryAt));
    const memberAt = markup.indexOf('data-testid="architecture-node-c"');
    expect(groupAt).toBeGreaterThan(-1);
    expect(memberAt).toBeGreaterThan(groupAt);
    expect(boundaryTag).toContain("z-index:-2");
    expect(groupTag).toContain("z-index:-1");
    expect(markup).toContain("Safety domain");
  });

  it("exposes an expanded group as the same selectable roving group object while retaining its inert backplate", () => {
    const markup = renderToStaticMarkup(
      <ArchitectureCanvas
        architecture={architecture}
        selected={{ kind: "group", id: "safety" }}
        interactive
        onSelect={() => {}}
        onCommand={() => {}}
        onRequest={() => {}}
        resolvedGroups={resolvedGroups}
      />,
    );
    const backplateAt = markup.indexOf('class="architecture-analyst-group');
    const backplateTag = markup.slice(backplateAt, markup.indexOf(">", backplateAt));
    const surfaceAt = markup.indexOf('data-testid="architecture-group-safety"');
    const surfaceTag = markup.slice(surfaceAt, markup.indexOf(">", surfaceAt));
    const flowAt = markup.indexOf('class="architecture-flow-layer"');
    const memberAt = markup.indexOf('data-testid="architecture-node-c"');

    expect(backplateTag).toContain('aria-hidden="true"');
    expect(backplateTag).toContain("z-index:-1");
    expect(surfaceAt).toBeGreaterThan(backplateAt);
    expect(surfaceAt).toBeLessThan(flowAt);
    expect(memberAt).toBeGreaterThan(flowAt);
    expect(surfaceTag).toContain('data-canvas-selection-kind="group"');
    expect(surfaceTag).toContain('data-canvas-selection-id="safety"');
    expect(surfaceTag).toContain('aria-label="Safety domain, expanded group, 2 elements"');
    expect(surfaceTag).toContain('aria-pressed="true"');
    expect(surfaceTag).toContain("tabindex=");
    expect(selectionAnnouncement(architecture, { kind: "group", id: "safety" }, resolvedGroups))
      .toBe("Selected group: Safety domain");
    expect(canvasContextRequest(
      { kind: "group", id: "safety" },
      { x: 260, y: 180 },
      { x: 20, y: 20 },
      { x: 0, y: 0, k: 2 },
    )).toEqual({
      kind: "context",
      selection: { kind: "group", id: "safety" },
      screen: { x: 260, y: 180 },
      world: { x: 120, y: 80 },
    });
  });

  it("keeps a locked expanded group selectable and editable but removes its movement affordance", () => {
    const markup = renderToStaticMarkup(
      <ArchitectureCanvas
        architecture={architecture}
        selected={{ kind: "group", id: "safety" }}
        interactive
        onSelect={() => {}}
        onCommand={() => {}}
        onRequest={() => {}}
        resolvedGroups={resolvedGroups}
        lockedObjectKeys={new Set(["architectureElement:d"])}
      />,
    );
    const surfaceAt = markup.indexOf('data-testid="architecture-group-safety"');
    const surfaceTag = markup.slice(surfaceAt, markup.indexOf(">", surfaceAt));
    expect(surfaceTag).toContain("is-locked");
    expect(surfaceTag).not.toContain("is-movable");
    expect(surfaceTag).toContain('aria-label="Safety domain, expanded group, 2 elements, position locked"');
    expect(surfaceTag).toContain('data-canvas-selection-kind="group"');
    expect(markup).toContain("Properties and relationships remain editable.");
  });

  it("suppresses stale controlled element multi-selection while a group is the effective selection", () => {
    const markup = renderToStaticMarkup(
      <ArchitectureCanvas
        architecture={architecture}
        selected={{ kind: "group", id: "safety" }}
        multi={["c", "d"]}
        interactive
        onSelect={() => {}}
        onCommand={() => {}}
        resolvedGroups={resolvedGroups}
      />,
    );

    expect(markup).not.toContain("is-multi");
    expect(markup).not.toContain('aria-label="Align selected elements"');
    expect(markup).not.toContain("2 selected");
    expect(canvasEffectiveShortcutSelection(
      canvasEditingKeyEffect({ key: "l", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false }, true),
      { kind: "group", id: "safety" },
      { kind: "group", id: "safety" },
      ["c", "d"],
    )).toEqual({ selection: { kind: "group", id: "safety" }, multi: [], activate: false });
  });

  it("select-all returns every visible System ref including locks, crossings, boundaries, and the collapsed proxy", () => {
    const locked = new Set(["architectureElement:outside", "trustBoundary:vehicle"]);
    expect(visibleSelectableRefs(architecture, resolvedGroups, locked)).toEqual([
      { kind: "group", id: "powertrain" },
      { kind: "element", id: "outside" },
      { kind: "group", id: "safety" },
      { kind: "element", id: "c" },
      { kind: "element", id: "d" },
      { kind: "flow", id: "crossing" },
      { kind: "flow", id: "expanded-flow" },
      { kind: "boundary", id: "vehicle" },
    ]);
    expect(visibleSelectableElementIds(
      architecture,
      resolvedGroups,
      locked,
    )).toEqual(["outside", "c", "d"]);
  });

  it("renders a real accessible connect button and a lock description without hiding analytical actions", () => {
    const markup = renderToStaticMarkup(
      <ArchitectureCanvas
        architecture={{ elements: architecture.elements.slice(0, 3), flows: [] }}
        selected={{ kind: "element", id: "a" }}
        interactive
        onSelect={() => {}}
        onCommand={() => {}}
        onRequest={() => {}}
        lockedObjectKeys={new Set(["architectureElement:a"])}
        compatibleTargetIds={new Set(["outside"])}
      />,
    );
    expect(markup).toContain('aria-label="Connect from Gateway A"');
    const handleAt = markup.indexOf('aria-label="Connect from Gateway A"');
    expect(markup.slice(handleAt, handleAt + 400)).toContain("<svg");
    expect(markup).toContain('aria-describedby="architecture-lock-element-a"');
    expect(markup).toContain('id="architecture-lock-element-a"');
    expect(markup).toContain("Gateway A position is locked. Properties and relationships remain editable.");
    expect(markup).toContain("is-locked");
  });

  it("keeps inactive connection handles mounted but removes them from focus and accessibility until hover, focus, or selection exposes them", () => {
    const markup = renderToStaticMarkup(
      <ArchitectureCanvas
        architecture={{ elements: architecture.elements.slice(0, 3), flows: [] }}
        selected={null}
        interactive
        onSelect={() => {}}
        onRequest={() => {}}
      />,
    );
    expect(markup.match(/class="architecture-connect-handle"/g) ?? []).toHaveLength(3);
    expect(markup.match(/class="architecture-connect-handle"[^>]*aria-hidden="true"/g) ?? []).toHaveLength(3);
    expect(markup.match(/class="architecture-connect-handle"[^>]*tabindex="-1"/g) ?? []).toHaveLength(3);
  });

  it("shows and names zero and nonzero warning counts on collapsed group proxies", () => {
    const withWarnings = renderToStaticMarkup(
      <ArchitectureCanvas
        architecture={architecture}
        selected={null}
        onSelect={() => {}}
        resolvedGroups={resolvedGroups}
        groupWarningCounts={new Map([["powertrain", 3]])}
      />,
    );
    expect(withWarnings).toContain('aria-label="Powertrain, collapsed group, 2 elements, 3 warnings"');
    expect(withWarnings).toContain('class="architecture-group-warning">3 warnings</span>');

    const withoutWarnings = renderToStaticMarkup(
      <ArchitectureCanvas
        architecture={architecture}
        selected={null}
        onSelect={() => {}}
        resolvedGroups={resolvedGroups}
        groupWarningCounts={new Map()}
      />,
    );
    expect(withoutWarnings).toContain('aria-label="Powertrain, collapsed group, 2 elements, 0 warnings"');
    expect(withoutWarnings).toContain('class="architecture-group-warning">0 warnings</span>');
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
  it("renders the controlled viewport instead of an inconsistent initial viewport", () => {
    const markup = renderToStaticMarkup(
      <ArchitectureCanvas
        architecture={outOfOrderArchitecture()}
        selected={null}
        onSelect={() => {}}
        initialViewport={{ x: -20, y: -10, k: 0.7 }}
        viewport={{ x: 80, y: 40, k: 1.2 }}
      />,
    );

    expect(markup).toContain("translate(80px, 40px) scale(1.2)");
    expect(markup).not.toContain("translate(-20px, -10px) scale(0.7)");
  });

  it("commits viewport actions through the callback without mutating controlled internal state", () => {
    const changed: Array<{ x: number; y: number; k: number }> = [];
    const internal: Array<{ x: number; y: number; k: number }> = [];
    const next = { x: 80, y: 40, k: 1.2 };

    commitCanvasViewport({
      controlled: true,
      next,
      setInternalViewport: (viewport) => internal.push(viewport),
      onViewportChange: (viewport) => changed.push(viewport),
    });

    expect(internal).toEqual([]);
    expect(changed).toEqual([next]);
  });

  it("updates uncontrolled state and reports measured frame dimensions through their callbacks", () => {
    const internal: Array<{ x: number; y: number; k: number }> = [];
    const changed: Array<{ x: number; y: number; k: number }> = [];
    const sizes: Array<{ width: number; height: number }> = [];
    const next = { x: 16, y: -8, k: 0.9 };

    commitCanvasViewport({
      controlled: false,
      next,
      setInternalViewport: (viewport) => internal.push(viewport),
      onViewportChange: (viewport) => changed.push(viewport),
    });
    reportCanvasFrameSize({ width: 900, height: 600 }, (size) => sizes.push(size));

    expect(internal).toEqual([next]);
    expect(changed).toEqual([next]);
    expect(sizes).toEqual([{ width: 900, height: 600 }]);
  });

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

  it("composes the simplified minimap from visible canvas geometry only when enabled", () => {
    const props = {
      architecture: outOfOrderArchitecture(),
      selected: null,
      onSelect: () => {},
      initialViewport: { x: 0, y: 0, k: 1 },
    };

    const visible = renderToStaticMarkup(<ArchitectureCanvas {...props} showMinimap />);
    const hiddenLayers = renderToStaticMarkup(
      <ArchitectureCanvas
        {...props}
        showMinimap
        layers={{ elements: false, flows: false, trustBoundaries: false, analystGroups: false, labels: false, warnings: false }}
      />,
    );

    expect(visible).toContain('aria-label="Canvas minimap"');
    expect(visible).toContain("tara-canvas-minimap-node");
    expect(hiddenLayers).toContain('aria-label="Canvas minimap"');
    expect(hiddenLayers).not.toContain("tara-canvas-minimap-node");
    expect(hiddenLayers).not.toContain("tara-canvas-minimap-line");
    expect(hiddenLayers).not.toContain("tara-canvas-minimap-region");
    expect(renderToStaticMarkup(<ArchitectureCanvas {...props} showMinimap={false} />)).not.toContain('aria-label="Canvas minimap"');
  });

  it("applies layer visibility to the real canvas while retaining accessible hidden-label objects", () => {
    const architecture = {
      ...outOfOrderArchitecture(),
      boundaries: [{ id: "zone", name: "Vehicle zone", x: 10, y: 20, width: 700, height: 560 }],
    };
    const hiddenObjects = renderToStaticMarkup(
      <ArchitectureCanvas
        architecture={architecture}
        selected={null}
        onSelect={() => {}}
        layers={{ elements: false, flows: false, trustBoundaries: false, analystGroups: true, labels: true, warnings: true }}
      />,
    );
    expect(hiddenObjects).not.toContain("architecture-node architecture-node-");
    expect(hiddenObjects).not.toContain("architecture-flow-path");
    expect(hiddenObjects).not.toContain("architecture-flow-label");
    expect(hiddenObjects).not.toContain("architecture-boundary architecture-boundary-");

    const hiddenLabels = renderToStaticMarkup(
      <ArchitectureCanvas
        architecture={architecture}
        selected={null}
        onSelect={() => {}}
        layers={{ elements: true, flows: true, trustBoundaries: true, analystGroups: true, labels: false, warnings: true }}
      />,
    );
    expect(hiddenLabels).toContain("are-labels-hidden");
    expect(hiddenLabels).toContain('aria-label="Top left, Process / ECU"');
    expect(hiddenLabels).toContain('aria-label="Data flow: Bottom to Top left, CAN"');

    const tracedHiddenLabels = renderToStaticMarkup(
      <ArchitectureCanvas
        architecture={architecture}
        selected={null}
        onSelect={() => {}}
        layers={{ elements: true, flows: true, trustBoundaries: true, analystGroups: true, labels: false, warnings: true }}
        trace={{
          targetId: "top-left",
          steps: [{ elementId: "bottom" }, { elementId: "top-left", viaFlowId: "f1" }],
          elementIds: new Set(["bottom", "top-left"]),
          flowIds: new Set(["f1"]),
          entryId: "bottom",
          derived: true,
        }}
      />,
    );
    expect(tracedHiddenLabels).toMatch(/class="architecture-flow-label is-traced"[^>]*style="[^"]*color:transparent/);
  });
});
