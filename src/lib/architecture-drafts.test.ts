import { describe, expect, it } from "vitest";
import { draftAssetsFromArchitecture } from "./architecture-drafts";
import { PLATFORM_PACKS, applyArchitectureTemplate, linkAssetIntoArchitecture } from "./platform-catalog";

const rdk = PLATFORM_PACKS[1].architectures[0];

describe("draftAssetsFromArchitecture", () => {
  it("drafts pack templates only where the starter provenance maps them", () => {
    const architecture = applyArchitectureTemplate(rdk);
    const drafts = draftAssetsFromArchitecture(architecture);
    expect(drafts).toHaveLength(8); // every element, none linked yet
    const byElement = new Map(drafts.map((draft) => [draft.elementName, draft]));
    // The compute board maps to the RDK developer-kit asset template via assetTemplate.
    expect(byElement.get("RDK compute board")!.sourceLabel).toBe("Platform pack · D-Robotics RDK developer kit");
    expect(byElement.get("RDK compute board")!.asset.name).toBe("D-Robotics RDK developer kit");
    // A catalog-named element drafts from the built-in library (camera keyword → ADAS sensor)…
    const sensors = byElement.get("Robot sensor suite (camera / LiDAR)")!;
    expect(sensors.sourceLabel).toBe("Built-in catalog · ADAS Sensor (Camera / LiDAR / Radar)");
    // …while genuinely unmatched elements are honestly generic.
    expect(byElement.get("Safety stop controller")!.sourceLabel).toBe("Generic ECU draft (no catalog match)");
    expect(byElement.get("Operator console (teleoperation)")!.sourceLabel).toBe("Generic ECU draft (no catalog match)");
  });

  it("skips elements that already carry an asset link", () => {
    const architecture = applyArchitectureTemplate(rdk);
    const linked = linkAssetIntoArchitecture(architecture, "D-Robotics RDK developer kit", "ast-1").architecture;
    const drafts = draftAssetsFromArchitecture(linked);
    expect(drafts).toHaveLength(7);
    expect(drafts.some((draft) => draft.elementName === "RDK compute board")).toBe(false);
  });

  it("falls back to the built-in catalog for a diagram without provenance", () => {
    const drafts = draftAssetsFromArchitecture({
      elements: [
        { id: "elm-1", name: "Telematics control unit", kind: "process", description: "Cellular vehicle edge.", boundaries: [] },
        { id: "elm-2", name: "Mystery black box", kind: "process", description: "Unknown function.", boundaries: [] },
      ],
      flows: [],
    });
    expect(drafts).toHaveLength(2);
    expect(drafts[0].sourceLabel).toBe("Built-in catalog · Telematics / Connectivity Unit (TCU)");
    expect(drafts[1].sourceLabel).toBe("Generic ECU draft (no catalog match)");
  });
});
