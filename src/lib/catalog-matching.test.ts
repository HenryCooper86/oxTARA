import { describe, expect, it } from "vitest";
import { ASSET_TEMPLATES, draftAsset, draftDamage, draftThreats, matchTemplates, suggestThreats, templateFor } from "./catalog";

describe("context-correct automotive template selection", () => {
  it("keeps the central gateway reference on gateway threats despite connectivity in its description", () => {
    const description = "Routes and filters traffic between vehicle trust domains and external connectivity paths.";
    const gateway = ASSET_TEMPLATES.find((template) => template.name === "Central Gateway")!;
    expect(draftAsset("Central Gateway", description).threatScenarios.map((t) => t.title)).toEqual(gateway.threats.map((t) => t.title));
  });

  it.each([
    ["CAN Gateway Routing Table", "Central Gateway"],
    ["TCU", "Telematics / Connectivity Unit (TCU)"],
    ["EV charging controller", "EV Charging / ISO 15118 Interface"],
    ["BMS", "Battery Management System (BMS)"],
    ["CAN-bus backbone", "In-vehicle Network (CAN / Ethernet backbone)"],
    ["IVI", "Infotainment / Head Unit"],
  ])("selects the intended template for %s", (name, expected) => {
    expect(templateFor(name).name).toBe(expected);
  });

  it("uses the asset name before neighboring systems mentioned in its description", () => {
    const description = "Filters CAN and Ethernet traffic between infotainment and the powertrain.";
    const gateway = ASSET_TEMPLATES.find((template) => template.name === "Central Gateway")!;
    expect(suggestThreats("Central Gateway", description).map((t) => t.title)).toEqual(gateway.threats.map((t) => t.title));
    expect(draftThreats("Central Gateway", description).map((t) => t.title)).toEqual(gateway.threats.map((t) => t.title));
    expect(draftDamage("Central Gateway", description).map((d) => d.title)).toEqual(gateway.damage.map((d) => d.title));
  });

  it("matches whole terms rather than acronym fragments inside ordinary words", () => {
    expect(matchTemplates("candidate driving application thermalization").map((t) => t.name)).toEqual(["Generic ECU / Electronic Control Unit"]);
  });

  it("uses description evidence when the asset name is opaque and retains a generic fallback", () => {
    expect(draftAsset("ECU-17", "Central gateway routing and firewall").threatScenarios[0].title).toBe(ASSET_TEMPLATES.find((t) => t.name === "Central Gateway")!.threats[0].title);
    expect(templateFor("ECU-17").name).toBe("Generic ECU / Electronic Control Unit");
    expect(matchTemplates("CAN gateway").slice(-1)[0]?.name).toBe("Generic ECU / Electronic Control Unit");
  });
});
