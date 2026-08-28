import React from "react";
import type { ElementKind } from "../lib/types";
import {
  IconActuator,
  IconBattery,
  IconBroadcast,
  IconCamera,
  IconCar,
  IconCellTower,
  IconChargingStation,
  IconCircuitry,
  IconCloud,
  IconCloudDownload,
  IconDatabase,
  IconDisc,
  IconGauge,
  IconGlobe,
  IconHardDrive,
  IconKey,
  IconMap,
  IconMobile,
  IconMonitor,
  IconNetwork,
  IconPlug,
  IconScan,
  IconShield,
  IconSteering,
  IconTree,
  IconUser,
  IconUsers,
  type IconProps,
} from "./icons";

export type ArchitectureElementIconId =
  | "gateway"
  | "telematics"
  | "infotainment"
  | "adas"
  | "brakes"
  | "steering"
  | "camera"
  | "radar"
  | "lidar"
  | "battery"
  | "keyless"
  | "v2x"
  | "obd"
  | "actuator"
  | "cluster"
  | "firmware-store"
  | "map-store"
  | "telemetry-store"
  | "driver"
  | "passenger"
  | "environment"
  | "ota-server"
  | "cloud"
  | "mobile"
  | "charging-station"
  | "vehicle"
  | "process"
  | "data-store"
  | "external"
  | "trust-boundary";

const FALLBACK_ICON: Record<ElementKind, ArchitectureElementIconId> = {
  process: "process",
  dataStore: "data-store",
  externalInteractor: "external",
  trustBoundary: "trust-boundary",
};

export function architectureElementIconId(name: string, kind: ElementKind): ArchitectureElementIconId {
  const normalized = name.trim().toLowerCase();

  if (kind === "process") {
    if (normalized.includes("central gateway") || normalized === "gateway") return "gateway";
    if (normalized.includes("telematics") || normalized.includes("tcu")) return "telematics";
    if (normalized.includes("infotainment") || normalized.includes("ivi")) return "infotainment";
    if (normalized.includes("adas") || normalized.includes("sensor fusion")) return "adas";
    if (normalized.includes("brak")) return "brakes";
    if (normalized.includes("steer")) return "steering";
    if (normalized.includes("camera")) return "camera";
    if (normalized.includes("radar")) return "radar";
    if (normalized.includes("lidar")) return "lidar";
    if (normalized.includes("battery") || normalized.includes("bms")) return "battery";
    if (normalized.includes("keyless")) return "keyless";
    if (normalized.includes("v2x") || normalized.includes("dsrc")) return "v2x";
    if (normalized.includes("obd")) return "obd";
    if (normalized.includes("actuator")) return "actuator";
    if (normalized.includes("hmi") || normalized.includes("cluster")) return "cluster";
  }

  if (kind === "dataStore") {
    if (normalized.includes("firmware")) return "firmware-store";
    if (normalized.includes("map")) return "map-store";
    if (normalized.includes("telemetry") || normalized.includes("log")) return "telemetry-store";
  }

  if (kind === "externalInteractor") {
    if (normalized.includes("driver")) return "driver";
    if (normalized.includes("passenger")) return "passenger";
    if (normalized.includes("environment")) return "environment";
    if (normalized.includes("ota") || normalized.includes("firmware update")) return "ota-server";
    if (normalized.includes("cloud") || normalized.includes("connected services")) return "cloud";
    if (normalized.includes("mobile")) return "mobile";
    if (normalized.includes("charging")) return "charging-station";
    if (normalized.includes("vehicle") || normalized.includes("v2v")) return "vehicle";
  }

  return FALLBACK_ICON[kind];
}

const ICON_COMPONENT: Record<ArchitectureElementIconId, React.ComponentType<IconProps>> = {
  gateway: IconNetwork,
  telematics: IconCellTower,
  infotainment: IconMonitor,
  adas: IconCircuitry,
  brakes: IconDisc,
  steering: IconSteering,
  camera: IconCamera,
  radar: IconBroadcast,
  lidar: IconScan,
  battery: IconBattery,
  keyless: IconKey,
  v2x: IconBroadcast,
  obd: IconPlug,
  actuator: IconActuator,
  cluster: IconGauge,
  "firmware-store": IconHardDrive,
  "map-store": IconMap,
  "telemetry-store": IconDatabase,
  driver: IconUser,
  passenger: IconUsers,
  environment: IconTree,
  "ota-server": IconCloudDownload,
  cloud: IconCloud,
  mobile: IconMobile,
  "charging-station": IconChargingStation,
  vehicle: IconCar,
  process: IconCircuitry,
  "data-store": IconDatabase,
  external: IconGlobe,
  "trust-boundary": IconShield,
};

interface ArchitectureElementIconProps {
  name: string;
  kind: ElementKind;
  size?: IconProps["size"];
}

export function ArchitectureElementIcon({ name, kind, size = 16 }: ArchitectureElementIconProps) {
  const Icon = ICON_COMPONENT[architectureElementIconId(name, kind)];
  return <Icon size={size} weight="duotone" aria-hidden="true" />;
}
