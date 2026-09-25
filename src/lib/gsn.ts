// oxTARA — the derived GSN assurance argument. Every node is computed from records the
// project already holds: treatment decisions on attack paths, controls linked to threat
// scenarios, sealed test evidence (continuous assurance), and the recorded cybersecurity
// goals and claims (Assurance workbench). Nothing is authored or stored here — this is a
// projection, so it can never disagree with the records beside it.
//
// Honesty rules: support that does not exist is an UNDEVELOPED node, shown, never hidden;
// accepted/retained risks are argued as explicit decisions, not as mitigations; evidence
// solutions report the outcome exactly as sealed (including non-verified outcomes).
import { threatRisk } from "./engine";
import { activeControls } from "./controls";
import { evidenceForControl } from "./control-evidence";
import { assuranceState } from "./assurance";
import { riskModelOf } from "./risk-model";
import type { Control, FeasibilityMethod, Project, ThreatScenario } from "./types";

export type GsnNodeKind = "goal" | "strategy" | "context" | "solution" | "undeveloped";

export interface GsnNode {
  id: string;
  kind: GsnNodeKind;
  text: string;
  children: GsnNode[];
}

export const GSN_QUALIFIER =
  "Derived assurance argument — every node is computed from records this analysis already holds (treatment decisions, linked controls, sealed test evidence, recorded cybersecurity goals and claims). Undeveloped nodes mark missing support honestly; nothing here is authored or verified outside those records.";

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
  return {
    id: mint("goal"),
    kind: "goal",
    text: `Control “${control.title}” is implemented and effective`,
    children: evidence.length
      ? evidence.map((record) => ({ id: mint("solution"), kind: "solution", text: evidenceSentence(record), children: [] }))
      : [{ id: mint("undeveloped"), kind: "undeveloped", text: "No sealed evidence recorded for this control yet", children: [] }],
  };
}

function threatGoal(mint: (kind: GsnNodeKind) => string, project: Project, threat: ThreatScenario, assetName: string): GsnNode {
  const children: GsnNode[] = [];
  const decisions = threat.attackPaths
    .map((path) => path.treatment)
    .filter((decision): decision is NonNullable<typeof decision> => !!decision);
  const seen = new Set<string>();
  for (const decision of decisions) {
    const key = `${decision.option}|${decision.rationale}`;
    if (seen.has(key)) continue;
    seen.add(key);
    children.push({
      id: mint("context"),
      kind: "context",
      text: `Decision: risk ${DECISION_LABELS[decision.option] ?? decision.option} — ${decision.rationale || "no rationale recorded"}`,
      children: [],
    });
  }
  if (!decisions.length) {
    children.push({ id: mint("undeveloped"), kind: "undeveloped", text: "No treatment decision recorded for this risk", children: [] });
  } else if (decisions.some((decision) => decision.option === "reduce")) {
    const controls = activeControls(project, threat);
    for (const { control } of controls) children.push(controlGoal(mint, project, control));
    if (!controls.length) {
      children.push({ id: mint("undeveloped"), kind: "undeveloped", text: "Reduce decision recorded, but no control is linked to this threat", children: [] });
    }
  }
  return {
    id: mint("goal"),
    kind: "goal",
    text: `Risk of “${threat.title}” (${assetName}) is reduced to acceptable or explicitly retained`,
    children,
  };
}

export interface GsnArgument {
  root: GsnNode;
  stats: { goals: number; solutions: number; undeveloped: number };
}

/** Derives the argument. Nothing is stored or user-set. */
export function buildAssuranceArgument(project: Project, method: FeasibilityMethod): GsnArgument {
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
  const priority: Array<{ threat: ThreatScenario; assetName: string }> = [];
  for (const item of project.items) for (const asset of item.assets) for (const threat of asset.threatScenarios) {
    const risk = threatRisk(asset, threat, method, model);
    if (risk !== null && risk > model.acceptableMax) priority.push({ threat, assetName: asset.name });
  }
  if (priority.length) {
    riskBranch.push({ id: mint("strategy"), kind: "strategy", text: `Argument over each of the ${priority.length} threat scenario${priority.length === 1 ? "" : "s"} above the acceptable threshold: a treatment decision is recorded, and reducing decisions are supported by controls with sealed evidence`, children: [] });
    for (const { threat, assetName } of priority) riskBranch.push(threatGoal(mint, project, threat, assetName));
  } else {
    riskBranch.push({ id: mint("context"), kind: "context", text: "No threat scenario exceeds the project's acceptable risk threshold — no risk-treatment argument is required", children: [] });
  }

  const assurance = assuranceState(project);
  const goalBranch: GsnNode[] = [];
  if (assurance.goals.length) {
    goalBranch.push({ id: mint("strategy"), kind: "strategy", text: `Argument over the ${assurance.goals.length} recorded cybersecurity goal${assurance.goals.length === 1 ? "" : "s"} (clauses 9.4–9.5), each supported by its claims`, children: [] });
    for (const goal of assurance.goals) {
      const claims = assurance.claims.filter((claim) => claim.goalId === goal.id);
      goalBranch.push({
        id: mint("goal"),
        kind: "goal",
        text: `Cybersecurity goal: ${goal.statement}`,
        children: claims.length
          ? claims.map((claim) => claim.status === "accepted"
            ? { id: mint("context"), kind: "context", text: `Claim accepted by ${claim.decidedBy ?? "unknown"} — ${claim.statement} (${claim.rationale})`, children: [] }
            : { id: mint("undeveloped"), kind: "undeveloped", text: `Draft claim not yet accepted — ${claim.statement}`, children: [] })
          : [{ id: mint("undeveloped"), kind: "undeveloped", text: "No claim recorded for this goal", children: [] }],
      });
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
