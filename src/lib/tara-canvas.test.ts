import { describe, expect, it } from "vitest";
import {
  DEFAULT_CANVAS_PREFERENCES,
  TARA_CANVAS_LENSES,
  canvasFocusKeyEffect,
  canvasObjectKey,
  canvasPreferenceKey,
  expandCanvasLockKeys,
  loadCanvasPreferences,
  parseCanvasPreferences,
  saveCanvasPreferences,
} from "./tara-canvas";

describe("TARA Canvas contracts", () => {
  it("exposes the five approved lenses in order", () => {
    expect(TARA_CANVAS_LENSES.map(({ id, label }) => [id, label])).toEqual([
      ["system", "System"],
      ["assetsHarm", "Assets & Harm"],
      ["threats", "Threats"],
      ["attackPaths", "Attack Paths"],
      ["riskTreatment", "Risk Treatment"],
    ]);
  });

  it("falls back safely when stored preferences are corrupt or out of range", () => {
    expect(parseCanvasPreferences("not json")).toEqual(DEFAULT_CANVAS_PREFERENCES);
    expect(parseCanvasPreferences(JSON.stringify({
      lens: "unknown",
      railTab: "anything",
      railOpen: "yes",
      inspectorOpen: null,
      viewport: { x: 1, y: 2, k: 99 },
    }))).toEqual(DEFAULT_CANVAS_PREFERENCES);
  });

  it("round-trips valid local preferences without adding unknown fields", () => {
    const memory = new Map<string, string>();
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => { memory.set(key, value); },
    };
    const value = {
      ...DEFAULT_CANVAS_PREFERENCES,
      railTab: "savedViews" as const,
      viewport: { x: 24, y: -16, k: 0.8 },
    };

    saveCanvasPreferences(storage, "project-1", { ...value, ignored: true } as typeof value);

    expect(loadCanvasPreferences(storage, "project-1")).toEqual(value);
    expect([...memory.keys()]).toEqual([canvasPreferenceKey("project-1")]);
    expect(memory.get(canvasPreferenceKey("project-1"))).not.toContain("ignored");
  });

  it("fills new presentation preferences for valid legacy storage while preserving its known values", () => {
    expect(parseCanvasPreferences(JSON.stringify({
      lens: "system",
      railTab: "outline",
      railOpen: false,
      inspectorOpen: true,
      viewport: { x: 24, y: -16, k: 0.8 },
    }))).toEqual({
      lens: "system",
      railTab: "outline",
      railOpen: false,
      inspectorOpen: true,
      viewport: { x: 24, y: -16, k: 0.8 },
      layers: {
        elements: true,
        flows: true,
        trustBoundaries: true,
        analystGroups: true,
        labels: true,
        warnings: true,
      },
      minimapOpen: true,
    });
  });

  it("accepts complete layer preferences and falls back only malformed new fields", () => {
    const legacy = {
      lens: "system",
      railTab: "layers",
      railOpen: true,
      inspectorOpen: false,
      viewport: { x: 0, y: 0, k: 1 },
    };
    expect(parseCanvasPreferences(JSON.stringify({
      ...legacy,
      layers: { elements: false, flows: false, trustBoundaries: false, analystGroups: false, labels: false, warnings: false },
      minimapOpen: false,
    })).layers).toEqual({ elements: false, flows: false, trustBoundaries: false, analystGroups: false, labels: false, warnings: false });
    expect(parseCanvasPreferences(JSON.stringify({ ...legacy, layers: { elements: false }, minimapOpen: "no" }))).toEqual({
      ...legacy,
      layers: DEFAULT_CANVAS_PREFERENCES.layers,
      minimapOpen: true,
    });
  });

  it("survives storage implementations that reject access", () => {
    const storage = {
      getItem: () => { throw new Error("blocked"); },
      setItem: () => { throw new Error("blocked"); },
    };
    expect(loadCanvasPreferences(storage, "project-1")).toEqual(DEFAULT_CANVAS_PREFERENCES);
    expect(() => saveCanvasPreferences(storage, "project-1", DEFAULT_CANVAS_PREFERENCES)).not.toThrow();
  });

  it("creates stable explicit object keys", () => {
    expect(canvasObjectKey({ kind: "architectureElement", id: "ecu-1" })).toBe("architectureElement:ecu-1");
  });

  it("expands lock keys from System groups only", () => {
    expect(expandCanvasLockKeys(["group:shared"], [
      { id: "shared", lens: "assetsHarm", name: "Asset group", memberKeys: ["architectureElement:wrong"] },
    ])).toEqual([]);
    expect(expandCanvasLockKeys(["group:shared"], [
      { id: "shared", lens: "assetsHarm", name: "Asset group", memberKeys: ["architectureElement:wrong"] },
      { id: "system-group", lens: "system", name: "System group", memberKeys: ["architectureElement:gateway"] },
    ])).toEqual([]);
  });

  it("exits focus only for an unmodified Escape key", () => {
    expect(canvasFocusKeyEffect("Escape", false, false, false)).toBe("exit");
    expect(canvasFocusKeyEffect("Escape", true, false, false)).toBe("none");
    expect(canvasFocusKeyEffect("Escape", false, true, false)).toBe("none");
    expect(canvasFocusKeyEffect("Escape", false, false, true)).toBe("none");
    expect(canvasFocusKeyEffect("Enter", false, false, false)).toBe("none");
  });
});
