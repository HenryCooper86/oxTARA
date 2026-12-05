import { describe, expect, it } from "vitest";
import type { ElementKind } from "../lib/types";
import { architectureElementIconId } from "./architecture-element-icon-helpers";

describe("architectureElementIconId", () => {
  it.each([
    ["Central Gateway", "process", "gateway"],
    ["Telematics Unit (TCU)", "process", "telematics"],
    ["Infotainment (IVI)", "process", "infotainment"],
    ["ADAS / Sensor Fusion ECU", "process", "adas"],
    ["Braking ECU", "process", "brakes"],
    ["Steering ECU", "process", "steering"],
    ["Camera", "process", "camera"],
    ["Radar", "process", "radar"],
    ["LiDAR", "process", "lidar"],
    ["Battery Management (BMS)", "process", "battery"],
    ["Keyless Entry Module", "process", "keyless"],
    ["V2X / DSRC Unit", "process", "v2x"],
    ["OBD-II Port", "process", "obd"],
    ["Actuators", "process", "actuator"],
    ["HMI / Cluster", "process", "cluster"],
    ["Firmware Data Store", "dataStore", "firmware-store"],
    ["Map Data Store", "dataStore", "map-store"],
    ["Telemetry / Log Store", "dataStore", "telemetry-store"],
    ["Driver", "externalInteractor", "driver"],
    ["Passenger", "externalInteractor", "passenger"],
    ["Environment", "externalInteractor", "environment"],
    ["OTA / Firmware Update Server", "externalInteractor", "ota-server"],
    ["Cloud / Connected Services Backend", "externalInteractor", "cloud"],
    ["Mobile App", "externalInteractor", "mobile"],
    ["EV Charging Station", "externalInteractor", "charging-station"],
    ["V2V / Other Vehicle", "externalInteractor", "vehicle"],
  ] as const)("maps %s to the %s icon identity", (name, kind, expected) => {
    expect(architectureElementIconId(name, kind)).toBe(expected);
  });

  it.each([
    ["Custom ECU", "process", "process"],
    ["Custom Store", "dataStore", "data-store"],
    ["Custom Actor", "externalInteractor", "external"],
    ["Custom Zone", "trustBoundary", "trust-boundary"],
  ] as const)("falls back by kind for %s", (name, kind, expected) => {
    expect(architectureElementIconId(name, kind as ElementKind)).toBe(expected);
  });

  it("matches known automotive names without depending on capitalization", () => {
    expect(architectureElementIconId("bRaKiNg eCu", "process")).toBe("brakes");
  });
});
