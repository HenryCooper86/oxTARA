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
import { architectureElementIconId, type ArchitectureElementIconId } from "./architecture-element-icon-helpers";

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
