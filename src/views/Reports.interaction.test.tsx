// Reports' export re-entrancy guard, exercised through the direct-call harness this repo
// uses for interaction tests in the node environment (see
// components/canvas/CanvasMinimap.interaction.test.tsx): react is mocked down to hook
// slots, `Reports` is invoked as a plain function, and the ReportExportDialog element's
// `onExport` prop is exactly what its format buttons call. Two back-to-back calls on the
// SAME render's prop reproduce the same-tick double-click the stale `exporting` state
// used to let through — the ref guard in Reports.tsx is what stops the second one.
import type { ReactElement } from "react";
import type * as ReactModule from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeAsset, makeAttackPath, makeItem, makeProject, makeThreat } from "../lib/__fixtures__/project";
import { newClaim, newGoal } from "../lib/assurance";
import { ReportClaimSources } from "../components/ReportClaimSources";
import { DEFAULT_AI_SETTINGS } from "../lib/providers";
import type { Project } from "../lib/types";
import type * as store from "../lib/store-context";

const harness = vi.hoisted(() => ({
  project: null as Project | null,
  slots: [] as unknown[],
  cursor: 0,
  setView: vi.fn(),
  setPendingSelection: vi.fn(),
  effects: [] as Array<() => void | (() => void)>,
  saveTextFile: vi.fn(async (_filename: string, _content: string, _kind: string, _filter: string) => true),
  saveBinaryFile: vi.fn(async (_filename: string, _bytes: Uint8Array, _kind: string, _filter: string) => true),
  toasts: [] as string[],
}));

vi.mock("react", async (importOriginal) => {
  // Keep every real export (createContext and the default included) so the real store
  // module — loaded by the importOriginal spread in the store mock below — finishes
  // importing; only the hooks this harness drives are overridden.
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
  useId: () => "report-panel-harness",
  useState: <T,>(initial: T | (() => T)) => {
    const slot = harness.cursor++;
    if (harness.slots.length <= slot) harness.slots.push(typeof initial === "function" ? (initial as () => T)() : initial);
    return [
      harness.slots[slot] as T,
      (next: T | ((current: T) => T)) => {
        harness.slots[slot] = typeof next === "function" ? (next as (current: T) => T)(harness.slots[slot] as T) : next;
      },
    ];
  },
  useRef: <T,>(initial: T) => {
    const slot = harness.cursor++;
    if (harness.slots.length <= slot) harness.slots.push({ current: initial });
    return harness.slots[slot] as { current: T };
  },
  useMemo: <T,>(factory: () => T) => factory(),
  useEffect: (effect: () => void | (() => void)) => { harness.effects.push(effect); },
  };
});

vi.mock("../lib/store-context", async (importOriginal) => ({
  // The real module keeps persistenceErrorMessage, so failure-path assertions below
  // exercise the actual bounded formatter, not a stand-in.
  ...(await importOriginal<typeof store>()),
  useApp: () => ({
    current: harness.project,
    feasibilityMethod: "max",
    settings: DEFAULT_AI_SETTINGS,
    mutateProject: () => {},
    setView: harness.setView,
    setPendingSelection: harness.setPendingSelection,
    toast: (message: string) => { harness.toasts.push(message); },
  }),
}));

vi.mock("../lib/file-exchange", () => ({
  saveTextFile: harness.saveTextFile,
  saveBinaryFile: harness.saveBinaryFile,
}));

import { Reports } from "./Reports";
import type { ReportExportFormat } from "../components/ReportExportDialog";

type AnyElement = { type: unknown; props: Record<string, unknown> };

function collect(node: unknown, out: AnyElement[] = []): AnyElement[] {
  if (Array.isArray(node)) {
    for (const child of node) collect(child, out);
  } else if (node !== null && typeof node === "object" && "props" in node) {
    const element = node as AnyElement;
    out.push(element);
    collect(element.props?.children, out);
  }
  return out;
}

/** One render pass: the hook-slot cursor resets, the slots (state and refs) persist. */
function renderReports(props?: Parameters<typeof Reports>[0]): ReactElement {
  harness.cursor = 0;
  harness.effects = [];
  return Reports(props) as ReactElement;
}

/** The prop ReportExportDialog's format buttons invoke — `exportSelected` itself. */
function exportSelectedProp(): (format: ReportExportFormat) => void {
  const dialog = collect(renderReports()).find((element) => typeof element.props?.onExport === "function");
  if (!dialog) throw new Error("ReportExportDialog not found in the Reports tree");
  return dialog.props.onExport as (format: ReportExportFormat) => void;
}

// Two macrotask turns let the async export run through its awaited save and finally
// block. (Executor form, not Promise.withResolvers: tsconfig's lib is ES2020, which
// predates the typing.)
const flushExport = () => Promise.resolve().then(() => new Promise((resolve) => setTimeout(resolve, 0)));

beforeEach(() => {
  harness.project = makeProject({ items: [] });
  harness.slots = [];
  harness.toasts = [];
  harness.cursor = 0;
  harness.saveTextFile.mockClear();
  harness.saveBinaryFile.mockClear();
  harness.setView.mockClear();
  harness.setPendingSelection.mockClear();
});

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("Reports native printing", () => {
  it("opens a collapsed preview for native Print and restores it afterward", () => {
    const events = new EventTarget();
    vi.stubGlobal("window", events);
    const preview = collect(renderReports()).find((element) => element.props.className === "report-preview")!;
    const node = { open: false };
    (preview.props.ref as { current: unknown }).current = node;
    const cleanups = harness.effects.map((effect) => effect());
    events.dispatchEvent(new Event("beforeprint"));
    expect(node.open).toBe(true);
    events.dispatchEvent(new Event("afterprint"));
    expect(node.open).toBe(false);
    node.open = true;
    events.dispatchEvent(new Event("beforeprint"));
    events.dispatchEvent(new Event("afterprint"));
    expect(node.open).toBe(true);
    cleanups.forEach((cleanup) => cleanup?.());
  });
});

describe("Reports actionable checks", () => {
  it("opens Analysis for missing assets instead of only selecting a report claim", () => {
    const panel = collect(renderReports()).find((element) => typeof element.props.onInspect === "function")!;
    (panel.props.onInspect as (check: unknown) => void)({ id: "assets", sourceRefs: [] });
    expect(harness.setView).toHaveBeenCalledWith("tara");
  });
  it("opens the chosen unfinished record even when another has the same title", () => {
    const first = makeThreat({ title: "Display timing", attackPaths: [] });
    const second = makeThreat({ title: "Display timing", attackPaths: [] });
    const asset = makeAsset({ threatScenarios: [first, second] });
    harness.project = makeProject({ items: [makeItem({ assets: [asset] })] });
    const panel = collect(renderReports()).find(element => typeof element.props.onInspect === "function")!;
    (panel.props.onOpenAssessment as (ref: unknown) => void)({ kind: "threat", id: second.id, label: second.title });
    expect(harness.setPendingSelection).toHaveBeenCalledWith(expect.objectContaining({
      id: second.id, assetId: asset.id, intent: "assessment",
    }));
    expect(harness.setView).toHaveBeenCalledWith("tara");
  });

  it.each(["treatment", "assessment"] as const)("remembers the exact report row when opening its %s", (intent) => {
    const paths = [makeAttackPath({ title: "Display check" }), makeAttackPath({ title: "Display check" })];
    const asset = makeAsset({ threatScenarios: [makeThreat({ attackPaths: paths })] });
    const project = makeProject({ items: [makeItem({ assets: [asset] })] });
    harness.project = project;
    const remember = vi.fn();
    const preview = collect(renderReports({ onTracePosition: remember })).find(element => typeof element.props.onOpenTreatment === "function")!;
    const open = preview.props.onOpenTreatment as (ref: { kind: string; id: string; label: string }, intent: string) => void;
    open({ kind: "attackPath", id: paths[1].id, label: paths[1].title }, intent);
    expect(harness.setPendingSelection).toHaveBeenCalledWith(expect.objectContaining({ id: paths[1].id, assetId: asset.id, intent }));
    expect(remember).toHaveBeenCalledWith({ projectId: project.id, treatmentPathId: paths[1].id });
    expect(harness.setView).toHaveBeenCalledWith("tara");
  });

  it("opens the exact assurance record cited by a report claim", () => {
    const goal = newGoal({ statement: "Display timing" });
    const claim = newClaim({ statement: "Display timing", goalId: goal.id });
    harness.project = makeProject({ assurance: { goals: [goal], claims: [claim], updatedAt: goal.createdAt } });
    const sources = collect(renderReports()).find(element => element.type === ReportClaimSources)!;
    const open = sources.props.onOpen as (ref: unknown) => void;
    open({ kind: "cybersecurityClaim", label: claim.statement, id: claim.id });
    expect(harness.setPendingSelection).toHaveBeenLastCalledWith(expect.objectContaining({ id: claim.id, kind: "claim", view: "assurance" }));
    open({ kind: "cybersecurityGoal", label: goal.statement, id: goal.id });
    expect(harness.setPendingSelection).toHaveBeenLastCalledWith(expect.objectContaining({ id: goal.id, kind: "goal", view: "assurance" }));
    expect(harness.setView).toHaveBeenCalledWith("assurance");
  });

  it("opens architecture evidence from its review check", () => {
    const panel = collect(renderReports()).find((element) => typeof element.props.onInspect === "function")!;
    (panel.props.onInspect as (check: unknown) => void)({ id: "architecture", sourceRefs: [] });
    expect(harness.setView).toHaveBeenCalledWith("architecture");
  });
});

describe("Reports export re-entrancy", () => {
  it("runs a Word export exactly once for two same-tick export requests, then releases the guard", async () => {
    const onExport = exportSelectedProp();
    onExport("docx");
    onExport("docx");
    await flushExport();
    expect(harness.saveBinaryFile).toHaveBeenCalledTimes(1);

    // The guard is re-entrancy protection, not a latch: once the first export settles,
    // the next request must go through.
    exportSelectedProp()("docx");
    await flushExport();
    expect(harness.saveBinaryFile).toHaveBeenCalledTimes(2);
  });

  it("runs a Markdown export exactly once for two same-tick export requests", async () => {
    const onExport = exportSelectedProp();
    onExport("markdown");
    onExport("markdown");
    await flushExport();
    expect(harness.saveTextFile).toHaveBeenCalledTimes(1);
  });
});

describe("Reports bounded export errors", () => {
  it("toasts the bounded, action-prefixed message when the Word write fails", async () => {
    harness.saveBinaryFile.mockRejectedValueOnce(new Error("disk full"));
    exportSelectedProp()("docx");
    await flushExport();
    expect(harness.toasts).toEqual(["Word export failed: disk full"]);
  });

  it("keeps the guard released after a failed Markdown export", async () => {
    harness.saveTextFile.mockRejectedValueOnce(new Error("permission denied"));
    exportSelectedProp()("markdown");
    await flushExport();
    expect(harness.toasts).toEqual(["Report export failed: permission denied"]);
    exportSelectedProp()("markdown");
    await flushExport();
    expect(harness.saveTextFile).toHaveBeenCalledTimes(2);
  });
});
