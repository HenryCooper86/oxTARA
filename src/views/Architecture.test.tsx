import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  canvasSelectionCapabilities,
  canvasRouteShortcutsEnabled,
  createCanvasCommandRunner,
  deriveGroupWarningCounts,
  routeObjectsToSystemRefs,
  routeSelectionCommand,
  selectedCanvasObjects,
  selectionStateForCommandResult,
  shouldCancelCanvasPlacement,
} from "../lib/tara-canvas-route";
import type { CanvasCommandExecution, SystemCanvasCommand } from "../lib/tara-canvas-commands";
import { ArchitectureCommandSurfaces, architectureSelectionCount, canvasValidationLabel } from "./Architecture";

describe("TARA Canvas route composition", () => {
  it("counts a single architecture selection once", () => {
    expect(architectureSelectionCount({ kind: "element", id: "ecu-1" }, [])).toBe(1);
    expect(architectureSelectionCount({ kind: "flow", id: "flow-1" }, [])).toBe(1);
    expect(architectureSelectionCount(null, [])).toBe(0);
  });

  it("deduplicates the selected element from a multi-selection", () => {
    expect(architectureSelectionCount({ kind: "element", id: "ecu-1" }, ["ecu-1", "ecu-2", "ecu-2"])).toBe(2);
    expect(architectureSelectionCount({ kind: "flow", id: "flow-1" }, ["ecu-1", "ecu-2"])).toBe(3);
    expect(architectureSelectionCount({ kind: "boundary", id: "zone-1" }, ["ecu-1"])).toBe(2);
  });

  it("does not report local selections whose model objects were removed by undo", () => {
    const exists = (candidate: { id: string }) => candidate.id === "ecu-1";
    expect(architectureSelectionCount({ kind: "element", id: "stale" }, ["ecu-1", "stale"], exists)).toBe(1);
  });

  it("summarizes validation severity with readable singular and plural labels", () => {
    expect(canvasValidationLabel(0, 0)).toBe("Model valid");
    expect(canvasValidationLabel(0, 1)).toBe("1 warning");
    expect(canvasValidationLabel(0, 2)).toBe("2 warnings");
    expect(canvasValidationLabel(1, 0)).toBe("1 error");
    expect(canvasValidationLabel(2, 3)).toBe("2 errors · 3 warnings");
  });

  it("preserves legitimate mixed route selection from primary, element multi, and typed select-all refs", () => {
    expect(selectedCanvasObjects({
      selection: { kind: "flow", id: "flow-1" },
      multi: ["ecu-1", "ecu-2", "ecu-1"],
      refs: [
        { kind: "flow", id: "flow-1" },
        { kind: "boundary", id: "zone-1" },
        { kind: "group", id: "group-1" },
      ],
    })).toEqual([
      { kind: "element", id: "ecu-1" },
      { kind: "element", id: "ecu-2" },
      { kind: "flow", id: "flow-1" },
      { kind: "boundary", id: "zone-1" },
      { kind: "group", id: "group-1" },
    ]);
  });

  it("maps applied command selection into one coherent route selection update", () => {
    expect(selectionStateForCommandResult({ kind: "elements", ids: ["ecu-2", "ecu-1", "ecu-2"] })).toEqual({
      selection: { kind: "element", id: "ecu-2" },
      multi: ["ecu-2", "ecu-1"],
      refs: [],
    });
    expect(selectionStateForCommandResult({ kind: "group", id: "group-1" })).toEqual({
      selection: { kind: "group", id: "group-1" },
      multi: [],
      refs: [],
    });
  });

  it("makes Escape a keyboard alternative for cancelling click-to-place", () => {
    expect(shouldCancelCanvasPlacement("Escape", true)).toBe(true);
    expect(shouldCancelCanvasPlacement("Escape", false)).toBe(false);
    expect(shouldCancelCanvasPlacement("Enter", true)).toBe(false);
  });

  it("suspends canvas shortcuts while any transient surface owns interaction", () => {
    const idle = {
      modal: false,
      placement: false,
      picker: false,
      menu: false,
      impact: false,
      paste: false,
      appOverlay: false,
    };
    expect(canvasRouteShortcutsEnabled(idle)).toBe(true);
    for (const surface of Object.keys(idle) as (keyof typeof idle)[]) {
      expect(canvasRouteShortcutsEnabled({ ...idle, [surface]: true }), surface).toBe(false);
    }
  });

  it("converts only canonical System objects and never invents a group domain ref", () => {
    expect(routeObjectsToSystemRefs([
      { kind: "element", id: "ecu-1" },
      { kind: "flow", id: "flow-1" },
      { kind: "boundary", id: "zone-1" },
      { kind: "group", id: "group-1" },
    ])).toEqual([
      { kind: "architectureElement", id: "ecu-1" },
      { kind: "dataFlow", id: "flow-1" },
      { kind: "trustBoundary", id: "zone-1" },
    ]);
  });

  it("admits an operation only when every selected object supports it", () => {
    expect(canvasSelectionCapabilities([
      { kind: "element", id: "ecu-1" },
      { kind: "element", id: "ecu-2" },
    ])).toEqual({ copy: true, remove: true, fit: true, group: true, lock: true });
    expect(canvasSelectionCapabilities([
      { kind: "element", id: "ecu-1" },
      { kind: "flow", id: "flow-1" },
    ])).toEqual({ copy: true, remove: true, fit: true, group: false, lock: false });
    expect(canvasSelectionCapabilities([
      { kind: "boundary", id: "zone-1" },
      { kind: "group", id: "group-1" },
    ])).toEqual({ copy: false, remove: false, fit: true, group: false, lock: true });
  });

  it("routes remove and lock across the whole mixed route selection", () => {
    const mixed = [
      { kind: "element" as const, id: "ecu-1" },
      { kind: "flow" as const, id: "flow-1" },
    ];
    expect(routeSelectionCommand(
      { kind: "selection.remove", refs: [{ kind: "architectureElement", id: "ecu-1" }] },
      mixed,
      ["architectureElement:ecu-1"],
      new Set(),
    )).toEqual({
      status: "command",
      command: {
        kind: "selection.remove",
        refs: [
          { kind: "architectureElement", id: "ecu-1" },
          { kind: "dataFlow", id: "flow-1" },
        ],
      },
    });
    expect(routeSelectionCommand(
      { kind: "position.lock", keys: ["architectureElement:ecu-1"], locked: true },
      mixed,
      ["architectureElement:ecu-1"],
      new Set(),
    )).toEqual({ status: "rejected", reason: "Position lock is unavailable while a data flow is selected." });

    expect(routeSelectionCommand(
      { kind: "position.lock", keys: ["architectureElement:ecu-1"], locked: true },
      [{ kind: "element", id: "ecu-1" }, { kind: "element", id: "ecu-2" }],
      ["architectureElement:ecu-1", "architectureElement:ecu-2"],
      new Set(["architectureElement:ecu-1", "architectureElement:ecu-2"]),
    )).toEqual({
      status: "command",
      command: {
        kind: "position.lock",
        keys: ["architectureElement:ecu-1", "architectureElement:ecu-2"],
        locked: false,
      },
    });
  });

  it("derives deterministic group warning counts from member and incident-flow validation", () => {
    const counts = deriveGroupWarningCounts(
      [{
        id: "group-1",
        lens: "system",
        name: "Gateway cluster",
        memberKeys: ["architectureElement:ecu-1", "architectureElement:ecu-2"],
        memberIds: ["ecu-1", "ecu-2"],
        collapsed: true,
        expandedRect: { x: 0, y: 0 },
        rect: { x: 0, y: 0 },
      }],
      [
        { id: "flow-in", sourceId: "outside", targetId: "ecu-1" },
        { id: "flow-out", sourceId: "outside", targetId: "outside-2" },
      ],
      [
        { id: "warn-element", severity: "warning", entity: { kind: "element", id: "ecu-2" } },
        { id: "warn-incident", severity: "warning", entity: { kind: "flow", id: "flow-in" } },
        { id: "error-incident", severity: "error", entity: { kind: "flow", id: "flow-in" } },
        { id: "warn-outside", severity: "warning", entity: { kind: "flow", id: "flow-out" } },
      ],
    );

    expect([...counts]).toEqual([["group-1", 2]]);
  });

  it("routes confirmation, stale refresh, rejection, and apply through one latest-project dispatcher", () => {
    const command: SystemCanvasCommand = {
      kind: "selection.remove",
      refs: [{ kind: "architectureElement", id: "ecu-1" }],
    };
    const confirmation = {
      status: "confirmation",
      command,
      affectedRefs: [{ kind: "architectureElement", id: "ecu-1" }],
      warnings: [],
      label: "Remove canvas object",
      nextSelection: null,
      impact: {
        roots: [{ kind: "architectureElement", id: "ecu-1" }],
        items: [{
          category: "architecture",
          consequence: "remove",
          ref: { kind: "architectureElement", id: "ecu-1" },
          label: "Gateway",
          detail: "The selected architecture element will be removed.",
        }],
      },
      impactKey: "impact-v1",
    } satisfies Extract<CanvasCommandExecution, { status: "confirmation" }>;
    const refreshed = { ...confirmation, impactKey: "impact-v2" };
    const applied = {
      status: "applied",
      project: { id: "project-1" },
      label: "Remove canvas object",
      nextSelection: null,
      announcement: "1 canvas object removed",
    } as CanvasCommandExecution;
    const rejected = {
      status: "rejected",
      command,
      affectedRefs: [],
      warnings: [],
      reason: "Canvas object no longer exists.",
    } satisfies Extract<CanvasCommandExecution, { status: "rejected" }>;
    const executeCanvasCommand = vi.fn()
      .mockReturnValueOnce(confirmation)
      .mockReturnValueOnce(refreshed)
      .mockReturnValueOnce(rejected)
      .mockReturnValueOnce(applied);
    const setPendingImpact = vi.fn();
    const setSelectionState = vi.fn();
    const toast = vi.fn();
    const runCanvasCommand = createCanvasCommandRunner({
      executeCanvasCommand,
      setPendingImpact,
      setSelectionState,
      toast,
    });

    runCanvasCommand(command);
    runCanvasCommand(command, "impact-v1");
    runCanvasCommand(command, "impact-v2");
    runCanvasCommand(command, "impact-v2");

    expect(executeCanvasCommand.mock.calls).toEqual([
      [command, undefined],
      [command, "impact-v1"],
      [command, "impact-v2"],
      [command, "impact-v2"],
    ]);
    expect(setPendingImpact.mock.calls).toEqual([[confirmation], [refreshed], [null]]);
    expect(setSelectionState).toHaveBeenCalledTimes(1);
    expect(setSelectionState).toHaveBeenCalledWith(selectionStateForCommandResult(null));
    expect(toast.mock.calls).toEqual([
      ["Canvas object no longer exists.", "error"],
      ["1 canvas object removed", "success"],
    ]);
  });

  it("renders the real context, picker, impact, and external-paste command surfaces", () => {
    const command: SystemCanvasCommand = {
      kind: "selection.remove",
      refs: [{ kind: "architectureElement", id: "ecu-1" }],
    };
    const impact = {
      status: "confirmation" as const,
      command,
      affectedRefs: command.refs,
      warnings: [],
      label: "Remove canvas object",
      nextSelection: null,
      impact: {
        roots: command.refs,
        items: [{
          category: "architecture" as const,
          consequence: "remove" as const,
          ref: command.refs[0],
          label: "Gateway",
          detail: "The selected architecture element will be removed.",
        }],
      },
      impactKey: "impact-v1",
    };
    const markup = renderToStaticMarkup(
      <ArchitectureCommandSurfaces
        contextMenu={{ kind: "context", selection: { kind: "element", id: "ecu-1" }, screen: { x: 20, y: 30 }, world: { x: 200, y: 300 } }}
        contextMenuItems={[{ id: "remove", label: "Remove", onSelect: vi.fn() }]}
        onCloseContext={vi.fn()}
        connectOpen
        compatibleTargets={[{ ref: { kind: "architectureElement", id: "ecu-2" }, label: "Brake ECU", kindLabel: "Process / ECU" }]}
        onConnectTarget={vi.fn()}
        onCloseConnect={vi.fn()}
        pendingImpact={impact}
        onCancelImpact={vi.fn()}
        onConfirmImpact={vi.fn()}
        externalPaste={{ kind: "external", format: "json", text: '{"name":"external"}' }}
        onCloseExternalPaste={vi.fn()}
      />,
    );

    expect(markup).toContain('role="menu"');
    expect(markup).toContain("Compatible connection targets");
    expect(markup).toContain("Removal impact");
    expect(markup).toContain("External JSON detected");
  });
});
