import type { ProjectReadiness, ReadinessStep } from "./types";

export interface AnalysisSetupDraft {
  name: string;
  vehicleType: string;
  description: string;
}

export type AnalysisSetupExampleId = "connected-passenger-vehicle" | "central-gateway-ecu" | "ev-charging-station";

export interface AnalysisSetupExample extends AnalysisSetupDraft {
  id: AnalysisSetupExampleId;
  label: string;
}

export const EMPTY_ANALYSIS_SETUP_DRAFT: AnalysisSetupDraft = {
  name: "",
  vehicleType: "",
  description: "",
};

export const ANALYSIS_SETUP_EXAMPLES = [
  {
    id: "connected-passenger-vehicle",
    label: "Connected passenger vehicle",
    name: "Connected passenger vehicle TARA",
    vehicleType: "Connected passenger vehicle used by fleet operators and private drivers",
    description: "Telematics cloud, diagnostic tools, mobile app, CAN and Ethernet networks",
  },
  {
    id: "central-gateway-ecu",
    label: "Central gateway ECU",
    name: "Central gateway ECU",
    vehicleType: "Vehicle gateway connecting safety, body and connectivity domains",
    description: "Telematics unit, diagnostic tools, CAN FD and Automotive Ethernet interfaces",
  },
  {
    id: "ev-charging-station",
    label: "EV charging station",
    name: "EV charging station",
    vehicleType: "Public and depot charging service used by drivers and fleet operators",
    description: "Vehicle connector, payment service, operator backend, maintenance tools and local network",
  },
] as const satisfies readonly AnalysisSetupExample[];

export type BoundaryExampleId = "whole-vehicle" | "gateway-or-ecu" | "connected-service";

export interface BoundaryExample {
  id: BoundaryExampleId;
  label: string;
  name: string;
  description: string;
}

export const BOUNDARY_EXAMPLES = [
  {
    id: "whole-vehicle",
    label: "Whole vehicle",
    name: "Whole vehicle",
    description: "Complete vehicle, its in-vehicle networks, external interfaces and connected services.",
  },
  {
    id: "gateway-or-ecu",
    label: "Gateway or ECU",
    name: "Central gateway ECU",
    description: "Gateway or control unit, including its software, vehicle-network interfaces and diagnostic access.",
  },
  {
    id: "connected-service",
    label: "Connected service",
    name: "Connected vehicle service",
    description: "Vehicle-facing service, cloud backend, mobile or operator interfaces and supporting data flows.",
  },
] as const satisfies readonly BoundaryExample[];

export type GuidedStageId = "boundary" | "assets" | "harm" | "attack" | "treatment";
export type GuidedStageStatus = "complete" | "current" | "upcoming";

export interface GuidedStage {
  id: GuidedStageId;
  question: string;
  professionalTerm: string;
  readinessIds: readonly ReadinessStep["id"][];
  progress: number;
  complete: boolean;
  status: GuidedStageStatus;
  detail: string;
}

export interface GuidedJourney {
  stages: readonly GuidedStage[];
  activeStage: GuidedStage;
  reviewReady: boolean;
}

interface GuidedStageDefinition {
  id: GuidedStageId;
  question: string;
  professionalTerm: string;
  readinessIds: readonly ReadinessStep["id"][];
}

const GUIDED_STAGE_DEFINITIONS = [
  { id: "boundary", question: "What are you assessing?", professionalTerm: "System boundary", readinessIds: ["scope"] },
  { id: "assets", question: "What needs protection?", professionalTerm: "Assets", readinessIds: ["assets"] },
  { id: "harm", question: "What harm could occur?", professionalTerm: "Damage scenarios", readinessIds: ["damage"] },
  { id: "attack", question: "How could it happen?", professionalTerm: "Threats and attack paths", readinessIds: ["threats", "paths"] },
  { id: "treatment", question: "What will you do about it?", professionalTerm: "Risk treatment", readinessIds: ["treatment", "treatmentDecision"] },
] as const satisfies readonly GuidedStageDefinition[];

export function buildGuidedJourney(readiness: ProjectReadiness): GuidedJourney {
  const projected = GUIDED_STAGE_DEFINITIONS.map((definition) => {
    const steps = definition.readinessIds
      .map((id) => readiness.steps.find((step) => step.id === id))
      .filter((step): step is ReadinessStep => step !== undefined);
    const complete = steps.length === definition.readinessIds.length && steps.every((step) => step.complete);
    const progress = steps.length === 0
      ? 0
      : steps.reduce((sum, step) => sum + step.progress, 0) / steps.length;
    const detail = steps.find((step) => !step.complete)?.detail ?? steps[0]?.detail ?? "Continue this stage.";
    return { ...definition, progress, complete, detail };
  });

  const firstIncompleteIndex = projected.findIndex((stage) => !stage.complete);
  const reviewReady = firstIncompleteIndex === -1;
  const activeIndex = reviewReady ? projected.length - 1 : firstIncompleteIndex;
  const stages = projected.map((stage, index): GuidedStage => ({
    ...stage,
    status: index < activeIndex ? "complete" : index === activeIndex ? "current" : "upcoming",
    detail: reviewReady && index === activeIndex ? "Ready for review." : stage.detail,
  }));

  return {
    stages,
    activeStage: stages[activeIndex],
    reviewReady,
  };
}
