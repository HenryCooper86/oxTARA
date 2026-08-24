import { describe, expect, it } from "vitest";
import { createHistory } from "./history";
import type { Project } from "./types";

function project(name: string): Project {
  return { id: "p1", name } as Project;
}

describe("createHistory", () => {
  it("is empty to start", () => {
    const history = createHistory();
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(false);
    expect(history.undo()).toBeUndefined();
  });

  it("returns the snapshot pushed before the change being undone", () => {
    const history = createHistory();
    history.push(() => project("before"), "Rename asset", 1_000);
    expect(history.canUndo()).toBe(true);
    expect(history.undo()?.snapshot.name).toBe("before");
  });

  it("carries the label back so a toast can name what was undone", () => {
    const history = createHistory();
    history.push(() => project("a"), "Delete threat scenario", 1_000);
    expect(history.undo()?.label).toBe("Delete threat scenario");
  });

  // Coalescing: typing a name one character at a time must not fill the stack.
  //
  // The third push is at 1_650, not 1_400, and that is the whole point of the
  // timestamps here: the window is a *sliding* one, measured from the last
  // push of any kind (history.ts updates lastPushAt inside the coalescing
  // branch too), not a fixed one anchored at the entry that opened the burst.
  //   sliding: 1_650 - 1_200 = 450 <= 500  -> coalesces, size stays 1
  //   fixed:   1_650 - 1_000 = 650 >  500  -> new entry, size 2
  // With the original 1_400 both readings give size 1, so the test passed
  // against either implementation while history.ts's own comment claimed the
  // fixed one -- nothing in the suite could tell them apart. Now this does,
  // and a continuous typing burst collapsing into a single undo entry however
  // long it runs is pinned as intended behaviour rather than an accident.
  it("coalesces pushes inside the 500ms sliding window into one entry", () => {
    const history = createHistory();
    history.push(() => project("a"), "Edit", 1_000);
    history.push(() => project("ab"), "Edit", 1_200);
    history.push(() => project("abc"), "Edit", 1_650);
    expect(history.size()).toBe(1);
    // The FIRST snapshot is kept -- undo must return to before the whole burst.
    expect(history.undo()?.snapshot.name).toBe("a");
  });

  // Important 2: the snapshot argument is a thunk, invoked only on the branch
  // that actually keeps an entry. store.tsx's updateProject passes
  // `() => structuredClone(prev)`; a coalescing push is the *normal* case
  // while typing (one per character), so evaluating that argument eagerly --
  // which is what `push(structuredClone(prev), ...)` did before this -- paid a
  // full deep clone of the project per keystroke and threw it away. Measured
  // at 4.7ms per clone for a 12-item/8-asset/10-threat project and 20.8ms at
  // 25/10/12, on the keystroke path of every text field in the app.
  //
  // A counting thunk makes this non-vacuous: the count is the exact number of
  // clones store.tsx would have performed.
  it("does not evaluate the snapshot thunk at all on a coalescing push", () => {
    const history = createHistory();
    let taken = 0;
    const snapshot = (name: string) => () => { taken++; return project(name); };

    history.push(snapshot("a"), "Edit", 1_000);
    expect(taken).toBe(1); // the entry that opens the burst is kept, so it must be taken

    history.push(snapshot("ab"), "Edit", 1_200);
    history.push(snapshot("abc"), "Edit", 1_400);
    expect(taken).toBe(1); // ...and the two coalesced ones cost nothing at all

    // Not vacuous in the other direction either: a push outside the window
    // still evaluates its thunk, so this can't pass by never calling it.
    history.push(snapshot("d"), "Edit", 5_000);
    expect(taken).toBe(2);
    expect(history.size()).toBe(2);
  });

  it("keeps the value the thunk returned, not a later one", () => {
    // The thunk is invoked synchronously inside push and its result stored --
    // never held and called later, which would let a mutation land between the
    // push and the snapshot and record post-change state as the "before".
    const history = createHistory();
    let name = "before";
    history.push(() => project(name), "Rename", 1_000);
    name = "after";
    expect(history.undo()?.snapshot.name).toBe("before");
  });

  it("starts a new entry once the window has passed", () => {
    const history = createHistory();
    history.push(() => project("a"), "Edit", 1_000);
    history.push(() => project("b"), "Edit", 1_600);
    expect(history.size()).toBe(2);
  });

  it("does not coalesce across different labels even inside the window", () => {
    const history = createHistory();
    history.push(() => project("a"), "Edit name", 1_000);
    history.push(() => project("b"), "Delete asset", 1_100);
    expect(history.size()).toBe(2);
  });

  it("bounds the buffer at its limit, discarding the oldest", () => {
    const history = createHistory(3);
    for (let index = 0; index < 5; index++) history.push(() => project(`p${index}`), `Edit ${index}`, index * 1_000);
    expect(history.size()).toBe(3);
    // p0 and p1 fell off the back; the oldest reachable is p2.
    history.undo(); history.undo();
    expect(history.undo()?.snapshot.name).toBe("p2");
  });

  it("redoes what was undone", () => {
    const history = createHistory();
    history.push(() => project("a"), "Edit", 1_000);
    history.push(() => project("b"), "Edit", 2_000);
    history.undo();
    expect(history.canRedo()).toBe(true);
    expect(history.redo()?.snapshot.name).toBe("b");
  });

  it("drops the redo stack once a new change is pushed", () => {
    const history = createHistory();
    history.push(() => project("a"), "Edit", 1_000);
    history.push(() => project("b"), "Edit", 2_000);
    history.undo();
    history.push(() => project("c"), "Edit", 3_000);
    expect(history.canRedo()).toBe(false);
  });

  it("clears both stacks", () => {
    const history = createHistory();
    history.push(() => project("a"), "Edit", 1_000);
    history.undo();
    history.clear();
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(false);
  });

  // Pins the coalescing window's inclusive boundary: the given tests only
  // exercise deltas of 200 (coalesces) and 600 (doesn't), so `<=` and `<`
  // both satisfy them. 500 exactly must still coalesce.
  it("still coalesces a push exactly 500ms after the last one", () => {
    const history = createHistory();
    history.push(() => project("a"), "Edit", 1_000);
    history.push(() => project("ab"), "Edit", 1_500);
    expect(history.size()).toBe(1);
  });

  // Pins the reset of the coalescing tracker on undo/redo (see the comment
  // on lastPushAt/lastPushLabel above). Without it, a push right after an
  // undo can coalesce into whatever the undo left on top of the stack --
  // silently merging away the very entry that should record the new,
  // post-undo edit -- purely because it happens to share a label and land
  // inside the window relative to a burst that undo() already closed.
  it("does not let a post-undo push coalesce into whatever the undo left on top", () => {
    const history = createHistory();
    history.push(() => project("a"), "Edit", 1_000);
    history.push(() => project("b"), "Edit", 2_000);
    history.undo(); // top of the undo stack is now "a"
    history.push(() => project("c"), "Edit", 2_200); // same label, 200ms later
    expect(history.size()).toBe(2);
    expect(history.undo()?.snapshot.name).toBe("c");
  });
});
