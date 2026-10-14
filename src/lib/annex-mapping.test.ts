import { describe, expect, it } from "vitest";
import { ANNEX_MAPPING_QUALIFIER, annexMapping, annexMappingMarkdown } from "./annex-mapping";
import { makeAsset, makeControl, makeItem, makeProject, makeThreat } from "./__fixtures__/project";

function projectWith(threatTitles: string[], controlTitles: string[]) {
  return makeProject({
    description: "Annex fixture.",
    items: [makeItem({
      name: "Platform",
      assets: [makeAsset({ name: "Gateway", threatScenarios: threatTitles.map((title) => makeThreat({ title })) })],
    })],
    controls: controlTitles.map((title) => makeControl({ title })),
  });
}

describe("annexMapping", () => {
  it("covers the annex's seven areas in both parts, all missing without records", () => {
    const result = annexMapping(makeProject({ description: "", items: [] }));
    expect(result.rows).toHaveLength(14);
    expect(result.rows.filter((row) => row.part === "A")).toHaveLength(7);
    expect(result.rows.filter((row) => row.part === "B")).toHaveLength(7);
    expect(result.rows.every((row) => row.state === "missing")).toBe(true);
  });

  it("matches threats to areas by keyword and allows a threat to cover several areas", () => {
    const result = annexMapping(projectWith(["Firmware tamper via forged update package", "Intercept and replay CAN messages"], []));
    const byId = Object.fromEntries(result.rows.map((row) => [row.id, row]));
    expect(byId["A-update-procedures"].state).toBe("present");
    expect(byId["A-update-procedures"].matched).toBe(1);
    expect(byId["A-communication-channels"].state).toBe("present"); // "replay", "message", "can"
    expect(byId["A-vehicle-data-code"].state).toBe("present"); // "tamper"
    // Threats exist but nothing speaks to backend servers → attention, not a compliance claim.
    expect(byId["A-backend-servers"].state).toBe("attention");
    expect(byId["A-backend-servers"].detail).toContain("0 of 2");
    expect(result.partATotal).toBe(2);
    expect(result.partBTotal).toBe(0);
  });

  it("maps Part B over the registered controls", () => {
    const result = annexMapping(projectWith([], ["Signed OTA updates with anti-rollback", "Network segmentation gateway"]));
    const byId = Object.fromEntries(result.rows.map((row) => [row.id, row]));
    expect(byId["B-update-procedures"].matched).toBe(1);
    expect(byId["B-communication-channels"].matched).toBe(1); // "network"
    expect(byId["B-backend-servers"].state).toBe("attention"); // controls exist, none match
  });

  it("never claims compliance anywhere", () => {
    const result = annexMapping(projectWith(["Backend server compromise", "Spoof V2X messages"], ["Cloud backend zero-trust"]));
    const allText = [ANNEX_MAPPING_QUALIFIER, ...result.rows.flatMap((row) => [row.area, row.detail])].join(" ").toLowerCase();
    expect(allText).not.toContain("compliant");
    expect(ANNEX_MAPPING_QUALIFIER).toContain("not a compliance determination");
  });

  it("renders the markdown table with bold states", () => {
    const markdown = annexMappingMarkdown(annexMapping(projectWith(["Firmware tamper"], [])));
    expect(markdown.split("\n")[0]).toBe("| Annex 5 area | Part | State | Detail |");
    expect(markdown).toContain("**Addressed**");
    expect(markdown).toContain("**No match**");
  });
});

describe("annexMapping — word-boundary matching", () => {
  it("does not match keywords inside ordinary English words", () => {
    // Every keyword here used to hit as a substring: "can" (modal verb), "ip" in
    // "equipment", "ros" in "across", "api" in "rapid", "code"/"data" in "decode"/"metadata".
    const result = annexMapping(projectWith(["Attackers can pivot across equipment to rapidly decode metadata"], []));
    const byId = Object.fromEntries(result.rows.map((row) => [row.id, row]));
    expect(byId["A-communication-channels"].state).toBe("attention");
    expect(byId["A-backend-servers"].state).toBe("attention");
    expect(byId["A-vehicle-data-code"].state).toBe("attention");
  });

  it("matches the CAN bus as a vehicle network keyword", () => {
    const result = annexMapping(projectWith(["CAN bus injection of forged frames"], []));
    const byId = Object.fromEntries(result.rows.map((row) => [row.id, row]));
    expect(byId["A-communication-channels"].state).toBe("present");
  });

  it("still matches a standalone API acronym", () => {
    const result = annexMapping(projectWith(["Backend API key leak"], []));
    const byId = Object.fromEntries(result.rows.map((row) => [row.id, row]));
    expect(byId["A-backend-servers"].state).toBe("present");
  });
});
