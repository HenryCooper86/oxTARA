import { describe, expect, it } from "vitest";
import { assessmentFieldChanges } from "./assessment-diff";

describe("assessmentFieldChanges — matrix rendering", () => {
  // A risk model's matrix is an array of arrays of primitives (RiskValue numbers). Rendered
  // cell-by-cell (the old `displayValue` behavior for any array) a 5x5 matrix would print as
  // 25 newline-joined digits, unreadable in the change list. One row per line, cells
  // comma-separated, is the fix — pinned here so a later change to `displayValue` can't
  // silently regress back to the flattened form.
  it("renders a 5x5 matrix as five comma-separated rows, not 25 lines", () => {
    const matrix = [
      [1, 2, 3, 4, 5],
      [2, 2, 3, 4, 5],
      [3, 3, 3, 4, 5],
      [4, 4, 4, 4, 5],
      [5, 5, 5, 5, 5],
    ];
    const [change] = assessmentFieldChanges("Risk model", undefined, { matrix });
    expect(change).toMatchObject({ group: "Risk model", field: "Matrix", before: "Not recorded" });
    expect(change.after.split("\n")).toHaveLength(5);
    expect(change.after).toBe(
      "1, 2, 3, 4, 5\n2, 2, 3, 4, 5\n3, 3, 3, 4, 5\n4, 4, 4, 4, 5\n5, 5, 5, 5, 5",
    );
  });

  // Every other array shape keeps its existing one-line-per-entry rendering: only an array
  // whose elements are themselves arrays of primitives gets the row/cell treatment above.
  it("leaves a plain array of primitives rendering one entry per line", () => {
    const [change] = assessmentFieldChanges("Coverage", undefined, ["ap-1", "ap-2"]);
    expect(change.after).toBe("ap-1\nap-2");
  });
});

describe("assessmentFieldChanges — record labels", () => {
  const before = [{ id: "ctl_abc_123", title: "Zonal firewall", status: "planned" }];
  const after = [{ id: "ctl_abc_123", title: "Zonal firewall", status: "implemented" }];

  it("labels a keyed record with its display reference, not the internal id", () => {
    const [change] = assessmentFieldChanges("Linked controls", before, after, (id) => (id === "ctl_abc_123" ? "MT-004" : undefined));
    expect(change.field).toBe("Zonal firewall [MT-004] › Status");
    expect(change.field).not.toContain("ctl_");
  });

  it("falls back to the name alone when a reference is unavailable", () => {
    const [change] = assessmentFieldChanges("Linked controls", before, after, () => undefined);
    expect(change.field).toBe("Zonal firewall › Status");
  });
});
