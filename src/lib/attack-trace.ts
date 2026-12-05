// oxTARA — attack-route tracing across the architecture.
//
// ISO/SAE 21434 attack paths are routes: a threat agent reaches an asset by
// traversing interfaces. The canvas could not show that, and the model cannot
// simply be read for it either -- `AttackPath` records a title, a vector and
// feasibility metrics, but no list of the elements it passes through. Only its
// parent `ThreatScenario` carries architecture linkage, and that is a single
// hop (`elementIds` plus one `flowId`), not a path.
//
// So this DERIVES a candidate route from the data-flow graph rather than
// reading an authored one. That distinction matters enough that every trace
// carries `derived: true` and the UI labels it: this is "here is how an
// attacker could reach this element, given the flows you have modelled", not
// "here is the route the analyst wrote down". Presenting a computed route as
// though it were an authored finding would be the kind of quiet
// overstatement a safety case cannot carry.
//
// Pure, and unit-tested, for the same reason as the rest of the canvas logic.
import type { Architecture, ArchElement, AttackPath } from "./types";

export interface TraceStep {
  elementId: string;
  /** The flow traversed to arrive here; absent for the entry point itself. */
  viaFlowId?: string;
}

export interface AttackTrace {
  targetId: string;
  /** Ordered entry -> target. Empty when no route exists. */
  steps: TraceStep[];
  elementIds: Set<string>;
  flowIds: Set<string>;
  entryId: string | null;
  /** Always true today: no route in this product is authored. */
  derived: boolean;
  /** Why there is no route, for the UI to explain rather than show nothing. */
  reason?: string;
}

const EMPTY = (targetId: string, reason: string): AttackTrace => ({
  targetId,
  steps: [],
  elementIds: new Set(),
  flowIds: new Set(),
  entryId: null,
  derived: true,
  reason,
});

/**
 * Which elements an attacker is assumed to start from.
 *
 * External interactors first: in a DFD they are the parts outside the system's
 * control, which is what a threat agent is. If a diagram has none -- common
 * while a model is still being drawn -- any element with no inbound flow is
 * treated as a boundary of the modelled world, since something outside the
 * diagram must be driving it. An element with neither is not an entry point:
 * every route into it is already inside the system.
 */
export function entryPoints(architecture: Architecture): ArchElement[] {
  const external = architecture.elements.filter((element) => element.kind === "externalInteractor");
  if (external.length > 0) return external;
  const hasInbound = new Set(architecture.flows.map((flow) => flow.targetId));
  return architecture.elements.filter(
    (element) => element.kind !== "trustBoundary" && !hasInbound.has(element.id),
  );
}

/**
 * The shortest route from an entry point to `targetId`, following flow
 * direction.
 *
 * Direction is deliberate: a flow A->B means B consumes data from A, so an
 * attacker positioned at A can influence B. Treating flows as undirected would
 * manufacture routes backwards up a one-way telemetry feed and overstate
 * reachability -- the diagram would claim an attacker can reach a brake ECU
 * through a link that only ever reports out of it.
 *
 * Implemented as a breadth-first search from the target over REVERSED edges,
 * which finds the nearest entry point in one pass instead of running a search
 * per entry and comparing. Ties break on flow array order, so the same diagram
 * always yields the same route rather than one that shuffles between renders.
 */
export function traceToElement(architecture: Architecture, targetId: string): AttackTrace {
  const elementIds = new Set(architecture.elements.map((element) => element.id));
  if (!elementIds.has(targetId)) return EMPTY(targetId, "That element is no longer on the diagram.");

  const entries = new Set(entryPoints(architecture).map((element) => element.id));
  if (entries.size === 0) {
    return EMPTY(targetId, "No external interactor or unfed element to start from.");
  }
  if (entries.has(targetId)) {
    return {
      targetId,
      steps: [{ elementId: targetId }],
      elementIds: new Set([targetId]),
      flowIds: new Set(),
      entryId: targetId,
      derived: true,
    };
  }

  // Reversed adjacency: for each element, the flows that arrive at it.
  const inbound = new Map<string, Array<{ from: string; flowId: string }>>();
  for (const flow of architecture.flows) {
    if (!elementIds.has(flow.sourceId) || !elementIds.has(flow.targetId)) continue;
    if (flow.sourceId === flow.targetId) continue;
    const list = inbound.get(flow.targetId) ?? [];
    list.push({ from: flow.sourceId, flowId: flow.id });
    inbound.set(flow.targetId, list);
  }

  // BFS outward from the target, against the direction of data.
  const cameFrom = new Map<string, { from: string; flowId: string }>();
  const seen = new Set<string>([targetId]);
  let frontier = [targetId];
  let reachedEntry: string | null = null;

  while (frontier.length > 0 && reachedEntry === null) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const edge of inbound.get(id) ?? []) {
        if (seen.has(edge.from)) continue;
        seen.add(edge.from);
        cameFrom.set(edge.from, { from: id, flowId: edge.flowId });
        if (entries.has(edge.from)) {
          reachedEntry = edge.from;
          break;
        }
        next.push(edge.from);
      }
      if (reachedEntry !== null) break;
    }
    frontier = next;
  }

  if (reachedEntry === null) {
    return EMPTY(targetId, "No modelled flow reaches this element from an entry point.");
  }

  // Walk forward from the entry back down to the target.
  const steps: TraceStep[] = [{ elementId: reachedEntry }];
  const flowIds = new Set<string>();
  let cursor = reachedEntry;
  while (cursor !== targetId) {
    const hop = cameFrom.get(cursor);
    // Unreachable in practice -- every node on the chain was recorded on the
    // way out -- but a missing link must end the walk rather than spin.
    if (!hop) break;
    steps.push({ elementId: hop.from, viaFlowId: hop.flowId });
    flowIds.add(hop.flowId);
    cursor = hop.from;
  }

  return {
    targetId,
    steps,
    elementIds: new Set(steps.map((step) => step.elementId)),
    flowIds,
    entryId: reachedEntry,
    derived: true,
  };
}

/** How many hops the route takes; 0 when the target is itself an entry point. */
export function traceHops(trace: AttackTrace): number {
  return Math.max(0, trace.steps.length - 1);
}

/** One-line description for the inspector and the canvas legend. */
export function traceSummary(architecture: Architecture, trace: AttackTrace): string {
  if (trace.steps.length === 0) return trace.reason ?? "No route found.";
  const name = (id: string) => architecture.elements.find((element) => element.id === id)?.name ?? "Unknown";
  if (trace.steps.length === 1) return `${name(trace.targetId)} is itself an entry point.`;
  const hops = traceHops(trace);
  const qualifier = trace.derived ? "" : " (authored)";
  return `${hops} hop${hops === 1 ? "" : "s"} from ${name(trace.entryId ?? "")}${qualifier}`;
}

/**
 * Builds an authored `AttackTrace` (`derived: false`) from an `AttackPath`'s explicit
 * multi-step chain whenever at least one authored step references a modelled element.
 * Returns `null` when the path carries no diagram-linked authored steps so callers can
 * fall back transparently to `traceAttackRoute` (`derived: true`).
 */
export function authoredAttackTrace(architecture: Architecture, path: AttackPath): AttackTrace | null {
  const authored = path.steps ?? [];
  if (authored.length === 0) return null;
  const knownElements = new Set(architecture.elements.map((el) => el.id));
  const knownFlows = new Set(architecture.flows.map((flow) => flow.id));
  const steps: TraceStep[] = [];
  const elementIds = new Set<string>();
  const flowIds = new Set<string>();
  for (const step of authored) {
    if (!step.elementId || !knownElements.has(step.elementId)) continue;
    const viaFlowId = step.flowId && knownFlows.has(step.flowId) ? step.flowId : undefined;
    steps.push({ elementId: step.elementId, ...(viaFlowId ? { viaFlowId } : {}) });
    elementIds.add(step.elementId);
    if (viaFlowId) flowIds.add(viaFlowId);
  }
  if (steps.length === 0) return null;
  return {
    targetId: steps[steps.length - 1].elementId,
    steps,
    elementIds,
    flowIds,
    entryId: steps[0].elementId,
    derived: false,
  };
}

/** Prefers an engineer-authored route when present, otherwise derives a candidate DFD route. */
export function effectiveAttackTrace(architecture: Architecture, targetId: string, path?: AttackPath): AttackTrace {
  const authored = path ? authoredAttackTrace(architecture, path) : null;
  return authored ?? traceToElement(architecture, targetId);
}
