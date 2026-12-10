// Functional Safety delete-confirmation guards that no static render can
// express.
//
// This repo's vitest config runs in `environment: "node"` — no DOM — so the
// delete buttons can't be clicked (see Assurance.test.tsx's header for the
// general limitation). `removeEvent` and `removeGoal` are irreversible deletes
// that previously fired silently; their `window.confirm` gates are pinned at
// source level here, the same technique Shell.test.tsx uses for its keydown
// listener: deleting the guard (or moving the mutation above it) turns these
// red.
import { describe, expect, it } from "vitest";
import safetySource from "./FunctionalSafety.tsx?raw";

/** The body of an arrow-function const in FunctionalSafety.tsx (non-greedy,
 *  stops at the next handler-level closing — handlers end with `\n  };`). */
function handlerBody(source: string, name: string): string {
  const match = new RegExp(`const ${name} = [\\s\\S]*?\\n  \\};`).exec(source);
  if (!match) throw new Error(`handler ${name} not found in FunctionalSafety.tsx`);
  return match[0];
}

describe("FunctionalSafety.tsx source — delete confirmations", () => {
  it("confirms before deleting a hazardous event, naming the classification loss", () => {
    const body = handlerBody(safetySource, "removeEvent");
    const confirmAt = body.indexOf("window.confirm(");
    const mutateAt = body.indexOf("mutateSafety(");
    expect(confirmAt).toBeGreaterThanOrEqual(0);
    expect(mutateAt).toBeGreaterThan(confirmAt);
    expect(body.slice(confirmAt, mutateAt)).toMatch(/Delete hazardous event/);
    expect(body.slice(confirmAt, mutateAt)).toMatch(/ASIL/);
  });

  it("confirms before deleting a safety goal, naming the lost event links", () => {
    const body = handlerBody(safetySource, "removeGoal");
    const confirmAt = body.indexOf("window.confirm(");
    const mutateAt = body.indexOf("mutateSafety(");
    expect(confirmAt).toBeGreaterThanOrEqual(0);
    expect(mutateAt).toBeGreaterThan(confirmAt);
    expect(body.slice(confirmAt, mutateAt)).toMatch(/Delete safety goal/);
    expect(body.slice(confirmAt, mutateAt)).toMatch(/safety-goal link/);
  });
});

describe("FunctionalSafety.tsx source — acceptance and approval guards", () => {
  it("linking or creating a safety goal does not reset engineer acceptance", () => {
    expect(handlerBody(safetySource, "saveGoal")).not.toMatch(/decision = \{ status: "pending" \}/);
    expect(safetySource).toMatch(/"Link safety goal to event", false\)/);
  });

  it("tells the user when an edit resets an accepted classification", () => {
    const body = handlerBody(safetySource, "updateEvent");
    expect(body).toMatch(/wasAccepted/);
    expect(body).toMatch(/Acceptance was reset/);
  });

  it("refuses approval before mutating when reviewer is owner, and stamps approvedAt", () => {
    const body = handlerBody(safetySource, "approve");
    expect(body.indexOf("reviewerIsOwner(state)")).toBeGreaterThanOrEqual(0);
    expect(body.indexOf("reviewerIsOwner(state)")).toBeLessThan(body.indexOf("mutateSafety("));
    expect(body).toMatch(/approvedAt = nowIso\(\)/);
  });
});
