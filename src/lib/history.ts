// TARA Agent — undo/redo history: a bounded, timestamp-coalescing stack of
// project snapshots. Pure and deterministic: timestamps are always passed in
// by the caller (see `push`'s `at` parameter), never read from the clock in
// here, so the 500ms coalescing window is exactly reproducible in tests.
// Wired into the app at the single project-mutation choke point in
// store.tsx (updateProject) — see the comment on createProjectMutators there
// for why the push happens outside the setCurrent updater.
import type { Project } from "./types";

const DEFAULT_LIMIT = 50;
const COALESCE_WINDOW_MS = 500;

export interface HistoryEntry {
  snapshot: Project;
  label: string;
}

export interface History {
  push(snapshot: Project, label: string, at: number): void;
  undo(): HistoryEntry | undefined;
  redo(): HistoryEntry | undefined;
  canUndo(): boolean;
  canRedo(): boolean;
  clear(): void;
  size(): number;
}

export function createHistory(limit: number = DEFAULT_LIMIT): History {
  let undoStack: HistoryEntry[] = [];
  let redoStack: HistoryEntry[] = [];
  // Tracks the most recent *non-coalesced* push, so a burst of same-label
  // pushes inside the window all collapse onto the one entry that opened the
  // burst. Reset to null on undo/redo/clear so a push right after one of
  // those never coalesces into whatever now happens to sit on top of the
  // stack.
  let lastPushAt: number | null = null;
  let lastPushLabel: string | null = null;

  function push(snapshot: Project, label: string, at: number): void {
    // Any new change invalidates whatever could have been redone.
    redoStack = [];

    const top = undoStack[undoStack.length - 1];
    const coalesces =
      top !== undefined &&
      lastPushAt !== null &&
      lastPushLabel === label &&
      at - lastPushAt <= COALESCE_WINDOW_MS;

    if (coalesces) {
      // Keep the entry that opened the burst — its snapshot is what undo
      // must return to — only the timestamp used for the *next* coalescing
      // check moves forward.
      lastPushAt = at;
      return;
    }

    undoStack.push({ snapshot, label });
    if (undoStack.length > limit) undoStack.shift();
    lastPushAt = at;
    lastPushLabel = label;
  }

  function undo(): HistoryEntry | undefined {
    const entry = undoStack.pop();
    lastPushAt = null;
    lastPushLabel = null;
    if (!entry) return undefined;
    redoStack.push(entry);
    return entry;
  }

  function redo(): HistoryEntry | undefined {
    const entry = redoStack.pop();
    lastPushAt = null;
    lastPushLabel = null;
    if (!entry) return undefined;
    undoStack.push(entry);
    return entry;
  }

  function canUndo(): boolean {
    return undoStack.length > 0;
  }

  function canRedo(): boolean {
    return redoStack.length > 0;
  }

  function clear(): void {
    undoStack = [];
    redoStack = [];
    lastPushAt = null;
    lastPushLabel = null;
  }

  function size(): number {
    return undoStack.length;
  }

  return { push, undo, redo, canUndo, canRedo, clear, size };
}
