// oxTARA — the derived GSN assurance argument. Every node is computed from records the
// project already holds: treatment decisions on attack paths, controls linked to threat
// scenarios, sealed test evidence (continuous assurance), and the recorded cybersecurity
// goals and claims (Assurance workbench). Nothing is authored or stored here — this is a
// projection, so it can never disagree with the records beside it.
//
// Honesty rules: support that does not exist is an UNDEVELOPED node, shown, never hidden;
// accepted/retained risks are argued as explicit decisions, not as mitigations; evidence
// solutions require passing, intact records; other outcomes remain visible as context.
import { assessmentGap, attackPathRisk, isRiskAcceptable } from "./engine";
import { activeControls, CONTROL_STATUS_LABELS, isImplemented } from "./controls";
import { evidenceForControl, validControlEvidence } from "./control-evidence";
import { assuranceState, goalsWithThreatTrace } from "./assurance";
import { riskModelOf } from "./risk-model";
import { recordedResidualRisk, treatmentComplete } from "./treatment";
import { feasibilityMethodOf } from "./feasibility-method";
import type { Asset, AttackPath, Control, FeasibilityMethod, Project, RiskModel, ThreatScenario } from "./types";

export type GsnNodeKind = "goal" | "strategy" | "context" | "solution" | "undeveloped";

export interface GsnNode {
  id: string;
  kind: GsnNodeKind;
  text: string;
  children: GsnNode[];
}

export const GSN_QUALIFIER =
  "Derived assurance argument — goals are claims to substantiate, not approval conclusions. Only passing test records with valid digests appear as evidence solutions; other outcomes remain visible. Undeveloped nodes identify missing assessments, decisions, acceptable residual ratings, or control support. Evidence is limited to the records in this analysis.";

const DECISION_LABELS: Record<string, string> = {
  avoid: "avoided", reduce: "reduced", share: "shared", retain: "retained",
};

function evidenceSentence(record: {
  title: string; outcome: string; recordedBy: string; executedAt: string; artifactHash?: string;
}): string {
  const hash = record.artifactHash ? `sha ${record.artifactHash.slice(0, 12)}` : "no artifact hash";
  return `Sealed evidence “${record.title}” — ${record.outcome}, recorded by ${record.recordedBy}, ${record.executedAt.slice(0, 10)} (${hash})`;
}

function controlGoal(mint: (kind: GsnNodeKind) => string, project: Project, control: Control): GsnNode {
  const evidence = evidenceForControl(project, control.id);
  const children: GsnNode[] = [];
  if (!isImplemented(control)) {
    children.push({ id: mint("undeveloped"), kind: "undeveloped", text: `Control is ${CONTROL_STATUS_LABELS[control.status].toLowerCase()}; implementation has not been recorded`, children: [] });
  }
  for (const record of evidence) {
    const valid = validControlEvidence(record);
    const kind: GsnNodeKind = !valid ? "undeveloped" : record.outcome === "passed" ? "solution" : "context";
    children.push({ id: mint(kind), kind, text: valid ? evidenceSentence(record) : `Evidence integrity or timestamp check failed for “${record.title}”; this record cannot support the control`, children: [] });
  }
  if (!evidence.length) {
    children.push({ id: mint("undeveloped"), kind: "undeveloped", text: "No sealed evidence recorded for this control yet", children: [] });
  } else if (evidence[0].outcome !== "passed") {
    children.push({ id: mint("undeveloped"), kind: "undeveloped", text: `Latest evidence is ${evidence[0].outcome}; control effectiveness remains unresolved`, children: [] });
  }
  return {
    id: mint("goal"),
    kind: "goal",
    text: `Control “${control.title}” is implemented and effective`,
    children,
  };
}

function pathGoal(mint: (kind: GsnNodeKind) => string, project: Project, asset: Asset, threat: ThreatScenario, path: AttackPath, method: FeasibilityMethod, model: RiskModel): GsnNode {
  const children: GsnNode[] = [];
  const decision = path.treatment;
  if (!treatmentComplete(path)) {
    children.push({ id: mint("undeveloped"), kind: "undeveloped", text: `No treatment decision recorded for this risk with a rationale — attack path “${path.title}”`, children: [] });
  } else if (decision) {
    children.push({
      id: mint("context"),
      kind: "context",
      text: `Decision: risk ${DECISION_LABELS[decision.option] ?? decision.option} — ${decision.rationale}`,
      children: [],
    });
    if (decision.option === "reduce") {
      const residual = recordedResidualRisk(asset, path, method, model);
      if (residual === null || !isRiskAcceptable(residual, model)) {
        children.push({ id: mint("undeveloped"), kind: "undeveloped", text: residual === null
          ? `Acceptable residual risk is not established for “${path.title}”; record valid residual ratings`
          : `Residual risk ${residual} for “${path.title}” exceeds the acceptance threshold (${model.acceptableMax})`, children: [] });
      } else {
        children.push({ id: mint("context"), kind: "context", text: `Recorded residual risk ${residual} is within the acceptance threshold (${model.acceptableMax})`, children: [] });
      }
      const controls = activeControls(project, threat).filter(({ link }) => !link.attackPathIds?.length || link.attackPathIds.includes(path.id));
      for (const { control } of controls) children.push(controlGoal(mint, project, control));
      if (!controls.length) {
        children.push({ id: mint("undeveloped"), kind: "undeveloped", text: `Reduce decision recorded, but no control is linked to attack path “${path.title}”`, children: [] });
      }
    }
  }
  return {
    id: mint("goal"),
    kind: "goal",
    text: `Attack path “${path.title}” has a justified treatment decision and supporting evidence`,
    children,
  };
}

function threatGoal(mint: (kind: GsnNodeKind) => string, project: Project, threat: ThreatScenario, asset: Asset, method: FeasibilityMethod, model: RiskModel): GsnNode {
  return {
    id: mint("goal"), kind: "goal",
    text: `Risk of “${threat.title}” (${asset.name}) is reduced to acceptable or explicitly retained`,
    children: threat.attackPaths
      .filter((path) => { const risk = attackPathRisk(asset, path, method, model); return risk !== null && !isRiskAcceptable(risk, model); })
      .map((path) => pathGoal(mint, project, asset, threat, path, method, model)),
  };
}

export interface GsnArgument {
  root: GsnNode;
  stats: { goals: number; solutions: number; undeveloped: number };
}

/** Derives the argument. Nothing is stored or user-set. */
export function buildAssuranceArgument(project: Project, method: FeasibilityMethod): GsnArgument {
  method = feasibilityMethodOf(project, method); // stored method wins; `method` is a fallback
  const model = riskModelOf(project);
  const counters = new Map<GsnNodeKind, number>();
  const mint = (kind: GsnNodeKind): string => {
    const n = (counters.get(kind) ?? 0) + 1;
    counters.set(kind, n);
    return kind === "solution" ? `Sn${n}` : `${kind[0].toUpperCase()}${n}`;
  };

  // GSN convention: the root claims G1, so mint its id before any branch mints theirs.
  const rootId = mint("goal");

  const riskBranch: GsnNode[] = [];
  const priority: Array<{ threat: ThreatScenario; asset: Asset }> = [];
  const missing = (text: string) => riskBranch.push({ id: mint("undeveloped"), kind: "undeveloped", text, children: [] });
  if (!project.items.length) missing("No items are defined; assessment coverage is not established");
  for (const item of project.items) {
    if (!item.assets.length) missing(`No assets are identified for item “${item.name}”`);
    for (const asset of item.assets) {
      if (!asset.threatScenarios.length) missing(`No threat scenarios are assessed for asset “${asset.name}”`);
      for (const threat of asset.threatScenarios) {
        if (!threat.attackPaths.length) missing(`Threat “${threat.title}” needs assessment: no attack path`);
        let aboveThreshold = false;
        for (const path of threat.attackPaths) {
          const gap = assessmentGap(asset, path);
          if (gap) missing(`Threat “${threat.title}”, attack path “${path.title}” needs assessment: ${gap}`);
          else if (!isRiskAcceptable(attackPathRisk(asset, path, method, model), model)) aboveThreshold = true;
        }
        if (aboveThreshold) priority.push({ threat, asset });
      }
    }
  }
  if (priority.length) {
    riskBranch.push({ id: mint("strategy"), kind: "strategy", text: `Argument over each of the ${priority.length} threat scenario${priority.length === 1 ? "" : "s"} above the acceptable threshold: a treatment decision is recorded, and reducing decisions are supported by controls with sealed evidence`, children: [] });
    for (const { threat, asset } of priority) riskBranch.push(threatGoal(mint, project, threat, asset, method, model));
  } else if (!riskBranch.length) {
    riskBranch.push({ id: mint("context"), kind: "context", text: "No threat scenario exceeds the project's acceptable risk threshold — no risk-treatment argument is required", children: [] });
  }

  const assurance = assuranceState(project);
  const goalBranch: GsnNode[] = [];
  if (assurance.goals.length) {
    goalBranch.push({ id: mint("strategy"), kind: "strategy", text: `Argument over the ${assurance.goals.length} recorded cybersecurity goal${assurance.goals.length === 1 ? "" : "s"} (clauses 9.4–9.5), each supported by its claims`, children: [] });
    for (const goal of goalsWithThreatTrace(project, assurance.goals)) {
      const claims = assurance.claims.filter((claim) => claim.goalId === goal.id);
      const goalId = mint("goal");
      const children = goal.trace.links.map((link): GsnNode => {
        const kind = link.missing ? "undeveloped" : "context";
        return { id: mint(kind), kind, text: link.label, children: [] };
      });
      if (!children.length) children.push({ id: mint("undeveloped"), kind: "undeveloped", text: "No threat scenario linked to this goal", children: [] });
      for (const claim of claims) {
        if (claim.status === "accepted") {
          children.push({ id: mint("context"), kind: "context", text: `Claim accepted by ${claim.decidedBy ?? "unknown"} — ${claim.statement} (${claim.rationale})`, children: [] });
        } else {
          const decision = claim.status === "rejected" ? "Rejected claim" : "Draft claim not yet accepted";
          children.push({ id: mint("undeveloped"), kind: "undeveloped", text: `${decision} — ${claim.statement}`, children: [] });
        }
      }
      if (!claims.length) children.push({ id: mint("undeveloped"), kind: "undeveloped", text: "No claim recorded for this goal", children: [] });
      goalBranch.push({ id: goalId, kind: "goal", text: `Cybersecurity goal: ${goal.statement}`, children });
    }
  }

  const root: GsnNode = {
    id: rootId,
    kind: "goal",
    text: `The cybersecurity risks of “${project.name}” are adequately managed`,
    children: [...riskBranch, ...goalBranch],
  };

  const stats = { goals: 0, solutions: 0, undeveloped: 0 };
  const walk = (node: GsnNode): void => {
    if (node.kind === "goal") stats.goals += 1;
    if (node.kind === "solution") stats.solutions += 1;
    if (node.kind === "undeveloped") stats.undeveloped += 1;
    node.children.forEach(walk);
  };
  walk(root);
  return { root, stats };
}

/** Renders the argument as an indented textual GSN (ids, two spaces per level). */
export function gsnMarkdown(argument: GsnArgument, qualifier = GSN_QUALIFIER): string {
  const lines: string[] = [`_${qualifier}_`, ""];
  const walk = (node: GsnNode, depth: number): void => {
    lines.push(`${"  ".repeat(depth)}${node.id} ${node.text}`);
    node.children.forEach((child) => walk(child, depth + 1));
  };
  walk(argument.root, 0);
  return lines.join("\n");
}
