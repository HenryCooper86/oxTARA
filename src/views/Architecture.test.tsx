import { describe, expect, it } from "vitest";
import { architectureSelectionCount, canvasValidationLabel } from "./Architecture";
import architectureSource from "./Architecture.tsx?raw";
import shellSource from "../components/Shell.tsx?raw";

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

  it("composes the existing architecture route inside the Analyst Command Deck", () => {
    expect(architectureSource.length).toBeGreaterThan(1_000);
    expect(architectureSource).toContain("TaraCanvasWorkspace");
    expect(architectureSource).toContain("CanvasCommandBar");
    expect(architectureSource).toContain("CanvasRail");
    expect(architectureSource).toContain("CanvasStatusBar");
    expect(architectureSource).toContain("loadCanvasPreferences");
    expect(architectureSource).toContain("saveCanvasPreferences");
    expect(shellSource).toContain("view-content-architecture");
  });
});
