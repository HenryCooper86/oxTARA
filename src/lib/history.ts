// oxTARA — undo/redo history: a bounded, timestamp-coalescing stack of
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
  /** Unique per kept entry; lets a caller tell "my change is still on top" from "same label, other change". */
  id: number;
}

export interface History {
  /**
   * `takeSnapshot` is a *thunk*, not a snapshot: it is invoked synchronously
   * inside this call, and only on the branch that actually keeps an entry.
   * A coalescing push (the normal case while typing — see below) returns
   * without ever calling it, so the caller's `structuredClone(project)`
   * never runs for a snapshot that would have been discarded. That clone is
   * the single most expensive thing on the per-keystroke path: measured at
   * 0.5ms for a small project, 4.7ms at 12 items x 8 assets x 10 threats and
   * 20.8ms at 25 x 10 x 12, on every character typed into any field routed
   * through store.tsx's mutateProject. Evaluating it eagerly at the call
   * site (`push(structuredClone(prev), ...)`, which is what this took
   * before) paid that cost twice per keystroke and threw one of the two
   * copies away.
   *
   * The thunk is never stored and never called later: laziness here means
   * "not called on the coalescing branch", not "deferred past the return",
   * so the snapshot is still taken at exactly the moment the caller called
   * push — before its own mutation runs — and history stays as
   * deterministic as it was.
   */
  push(takeSnapshot: () => Project, label: string, at: number): void;
  /** Id of the entry undo() would restore, or undefined when there is none. */
  topId(): number | undefined;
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
  let nextId = 1;
  // Tracks the most recent push of *any* kind — coalesced or not (see the
  // `lastPushAt = at` inside the coalescing branch below). That makes the
  // 500ms window a *sliding* one, deliberately: a burst of same-label pushes
  // with no 500ms gap anywhere in it all collapses onto the one entry that
  // opened the burst, however long the burst runs. Typing a 40-character
  // description at any human speed is one undo entry, not one per pause —
  // which is what an undo stack for a text field should do. (This comment
  // used to claim the opposite — "the most recent *non-coalesced* push",
  // i.e. a fixed window anchored at the entry — while the code did the
  // sliding thing; history.test.ts's coalescing case used timestamps both
  // readings satisfy, so nothing caught the contradiction. It now uses a
  // third push that only the sliding reading coalesces.)
  //
  // Reset to null on undo/redo/clear so a push right after one of those
  // never coalesces into whatever now happens to sit on top of the stack.
  let lastPushAt: number | null = null;
  let lastPushLabel: string | null = null;

  function push(takeSnapshot: () => Project, label: string, at: number): void {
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
      // check moves forward. `takeSnapshot` is deliberately NOT called on
      // this branch: whatever it would produce is exactly what this branch
      // discards, so calling it would buy a full deep clone of the project
      // per keystroke and immediately throw it away. See the doc on
      // `History.push` above.
      lastPushAt = at;
      return;
    }

    undoStack.push({ snapshot: takeSnapshot(), label, id: nextId++ });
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

  function topId(): number | undefined {
    return undoStack[undoStack.length - 1]?.id;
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

  return { push, topId, undo, redo, canUndo, canRedo, clear, size };
}
