// oxTARA — TARA overlays for the architecture canvas.
//
// This is the part that makes the canvas a TARA canvas rather than a competent
// generic diagram editor. Every threat the app holds already knows which
// diagram objects it came from -- `ThreatScenario.architectureSource` carries
// the `flowId` and `elementIds` the rule pack matched on -- and every threat
// already has a computable risk. None of it was ever drawn on the diagram, so
// answering "which box is the dangerous one?" meant reading a table and
// mapping names back to shapes by hand.
//
// This module turns the project's threats into per-object facts the canvas can
// paint. It is pure and lives in lib/ for the usual reason: vitest runs a
// DOM-less environment here, and risk attribution is exactly the kind of logic
// that is easy to get subtly wrong and impossible to eyeball on a screenshot.
import type {
  Architecture,
  FeasibilityMethod,
  Project,
  RiskValue,
  StrideCat,
} from "./types";
import { isRiskAcceptable, RISK_LABELS, threatRisk } from "./engine";
import { riskModelOf } from "./risk-model";
import { feasibilityMethodOf } from "./feasibility-method";

/** What the canvas paints. */
export type OverlayMode = "none" | "risk" | "coverage";

/** Which threats count toward the overlay. */
export interface OverlayLens {
  stride: StrideCat | "all";
  /**
   * `unacceptable` keeps threats whose risk is above the acceptance line
   * (engine.isRiskAcceptable); `unmitigated` keeps those still open. They are
   * different questions -- a mitigated critical and an open low are each
   * excluded by exactly one of them -- so this is a single choice rather than
   * two independent toggles that could be combined into an empty set by
   * accident.
   */
  focus: "all" | "unacceptable" | "unmitigated";
}

export const DEFAULT_LENS: OverlayLens = { stride: "all", focus: "all" };

/** Risk band for painting: the five-step ramp, plus "no threats attributed". */
export type RiskBand = "unassessed" | "none" | "low" | "medium" | "high" | "critical";

export interface ObjectThreatFacts {
  threatCount: number;
  /** Worst risk over attributed threats; null if none exist or any remains unassessed. */
  maxRisk: RiskValue | null;
  /** Threats neither mitigated nor ruled not-applicable. */
  unmitigated: number;
  strides: StrideCat[];
}

export interface ThreatIndex {
  elements: Map<string, ObjectThreatFacts>;
  flows: Map<string, ObjectThreatFacts>;
  /** Threats that passed the lens, and how many there were in total. */
  matched: number;
  total: number;
}

const EMPTY_FACTS: ObjectThreatFacts = { threatCount: 0, maxRisk: null, unmitigated: 0, strides: [] };

/** A threat still needing work: not mitigated, not ruled out of scope. */
function isOpen(status: string | undefined): boolean {
  return status !== "mitigated" && status !== "notApplicable";
}

function accumulate(map: Map<string, ObjectThreatFacts>, id: string, risk: RiskValue | null, stride: StrideCat, open: boolean) {
  const current = map.get(id) ?? { threatCount: 0, maxRisk: null, unmitigated: 0, strides: [] };
  current.maxRisk = current.threatCount === 0 ? risk : current.maxRisk === null || risk === null ? null : (Math.max(current.maxRisk, risk) as RiskValue);
  current.threatCount += 1;
  if (open) current.unmitigated += 1;
  if (!current.strides.includes(stride)) current.strides.push(stride);
  map.set(id, current);
}

/**
 * Attribute every threat to the diagram objects it names.
 *
 * Only threats carrying an `architectureSource` participate: a threat written
 * by hand against an asset has no diagram object to attribute it to, and
 * guessing one from the asset's name would paint risk onto a box the analyst
 * never linked it to. Those threats still exist in the model and in the
 * report; they are simply not part of what the diagram claims.
 *
 * A threat is attributed to every element it names AND to its flow, not to one
 * or the other. A spoofing threat on a CAN link is a fact about the link and
 * about both ECUs on it, and an analyst scanning the diagram for "what is
 * dangerous here" wants the ECU lit up as well as the wire.
 */
export function buildThreatIndex(
  project: Project,
  method: FeasibilityMethod,
  lens: OverlayLens = DEFAULT_LENS,
): ThreatIndex {
  method = feasibilityMethodOf(project, method); // stored method wins; `method` is a fallback
  const model = riskModelOf(project);
  const elements = new Map<string, ObjectThreatFacts>();
  const flows = new Map<string, ObjectThreatFacts>();
  let matched = 0;
  let total = 0;

  for (const item of project.items) {
    for (const asset of item.assets) {
      for (const threat of asset.threatScenarios) {
        const source = threat.architectureSource;
        if (!source) continue;
        total += 1;

        const risk = threatRisk(asset, threat, method, model);
        const open = isOpen(threat.status);
        if (lens.stride !== "all" && threat.stride !== lens.stride) continue;
        if (lens.focus === "unacceptable" && isRiskAcceptable(risk, model)) continue;
        if (lens.focus === "unmitigated" && !open) continue;
        matched += 1;

        for (const elementId of source.elementIds ?? []) {
          accumulate(elements, elementId, risk, threat.stride, open);
        }
        if (source.flowId) accumulate(flows, source.flowId, risk, threat.stride, open);
      }
    }
  }

  return { elements, flows, matched, total };
}

export function factsFor(index: ThreatIndex | null, kind: "element" | "flow", id: string): ObjectThreatFacts {
  if (!index) return EMPTY_FACTS;
  return (kind === "element" ? index.elements : index.flows).get(id) ?? EMPTY_FACTS;
}

/**
 * The band a diagram object paints in.
 *
 * "unassessed" is deliberately its own band rather than being folded into
 * "none". They mean opposite things: `none` is "analysed, and the risk came
 * out negligible", `unassessed` is "nothing here has been analysed at all".
 * Painting them the same colour would hide exactly the gap a TARA review is
 * meant to find.
 */
export function riskBand(facts: ObjectThreatFacts): RiskBand {
  if (facts.maxRisk === null) return "unassessed";
  return RISK_LABELS[facts.maxRisk];
}

/**
 * Element ids with no threat attributed, for the coverage overlay.
 *
 * Trust-boundary elements are excluded: they are containers, and the rule pack
 * generates threats about the flows that cross them rather than about the
 * boundary itself, so listing them as gaps would be permanent noise.
 */
export function coverageGaps(architecture: Architecture, index: ThreatIndex | null): Set<string> {
  const gaps = new Set<string>();
  for (const element of architecture.elements) {
    if (element.kind === "trustBoundary") continue;
    if (factsFor(index, "element", element.id).threatCount === 0) gaps.add(element.id);
  }
  return gaps;
}

/**
 * Flow ids with no threat attributed, for the coverage overlay.
 *
 * Same rule as the element gaps: a flow no threat names is unanalysed, and
 * painting it "covered" would claim the exact opposite of what the index
 * says. Threats attribute to their flow via `architectureSource.flowId`.
 */
export function flowCoverageGaps(architecture: Architecture, index: ThreatIndex | null): Set<string> {
  const gaps = new Set<string>();
  for (const flow of architecture.flows) {
    if (factsFor(index, "flow", flow.id).threatCount === 0) gaps.add(flow.id);
  }
  return gaps;
}

/** One-line summary for the overlay legend. */
export function overlaySummary(mode: OverlayMode, index: ThreatIndex | null, gaps: number): string {
  if (mode === "none" || !index) return "";
  if (mode === "coverage") {
    return gaps === 0 ? "Every element carries at least one threat" : `${gaps} element${gaps === 1 ? "" : "s"} with no threat analysed`;
  }
  if (index.total === 0) return "No architecture-derived threats yet — run Analyze";
  if (index.matched === 0) return `No threats match this lens (${index.total} total)`;
  return index.matched === index.total
    ? `${index.matched} threat${index.matched === 1 ? "" : "s"} on the diagram`
    : `${index.matched} of ${index.total} threats match`;
}
