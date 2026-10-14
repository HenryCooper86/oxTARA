// Reports' export re-entrancy guard, exercised through the direct-call harness this repo
// uses for interaction tests in the node environment (see
// components/canvas/CanvasMinimap.interaction.test.tsx): react is mocked down to hook
// slots, `Reports` is invoked as a plain function, and the ReportExportDialog element's
// `onExport` prop is exactly what its format buttons call. Two back-to-back calls on the
// SAME render's prop reproduce the same-tick double-click the stale `exporting` state
// used to let through — the ref guard in Reports.tsx is what stops the second one.
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeProject } from "../lib/__fixtures__/project";
import { DEFAULT_AI_SETTINGS } from "../lib/providers";
import type { Project } from "../lib/types";

const harness = vi.hoisted(() => ({
  project: null as Project | null,
  slots: [] as unknown[],
  cursor: 0,
  saveTextFile: vi.fn(async (_filename: string, _content: string, _kind: string, _filter: string) => true),
  saveBinaryFile: vi.fn(async (_filename: string, _bytes: Uint8Array, _kind: string, _filter: string) => true),
}));

vi.mock("react", () => ({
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
  useEffect: () => {},
}));

vi.mock("../lib/store", () => ({
  useApp: () => ({
    current: harness.project,
    feasibilityMethod: "max",
    settings: DEFAULT_AI_SETTINGS,
    mutateProject: () => {},
    setView: () => {},
    toast: () => {},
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
function renderReports(): ReactElement {
  harness.cursor = 0;
  return Reports() as ReactElement;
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
  harness.cursor = 0;
  harness.saveTextFile.mockClear();
  harness.saveBinaryFile.mockClear();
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
