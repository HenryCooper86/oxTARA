import { canonicalJson, verifyProjectBaseline } from "./governance";
import type { SearchHit } from "./search";
import type { Project, ProjectBaseline } from "./types";

export type AssessmentChangeState = "added" | "changed" | "removed";
export interface AssessmentChange {
  id: string;
  state: AssessmentChangeState;
  label: string;
  context: string;
  fields: string[];
  decisionNeedsReview: boolean;
  target: SearchHit | null;
}
interface AssessmentRecord {
  target: SearchHit;
  groups: Record<string, string>;
  decision: string;
  hasDecision: boolean;
}

/** Compare engineering content, excluding timestamps, diagram layout and workflow-only edits. */
function assessmentRecords(project: Project): Map<string, AssessmentRecord> {
  const records = new Map<string, AssessmentRecord>();
  for (const item of project.items) {
    records.set(`item/${item.id}`, {
      target: { kind: "item", id: item.id, label: item.name, context: project.name, view: "tara", itemId: item.id },
      groups: { "Scope": canonicalJson({ name: item.name, description: item.description, components: item.components }) }, decision: "", hasDecision: false,
    });
    for (const asset of item.assets) records.set(`asset/${item.id}/${asset.id}`, {
      target: { kind: "asset", id: asset.id, label: asset.name, context: `${project.name} › ${item.name}`, view: "tara", itemId: item.id, assetId: asset.id },
      groups: { "Scope": canonicalJson({ name: asset.name, description: asset.description, securityProperties: asset.securityProperties }) }, decision: "", hasDecision: false,
    });
  }
  for (const item of project.items) for (const asset of item.assets) for (const threat of asset.threatScenarios) {
    const source = threat.architectureSource;
    const flow = source?.flowId ? project.architecture?.flows.find((entry) => entry.id === source.flowId) : undefined;
    const elementIds = new Set([...(source?.elementIds ?? []), ...(flow ? [flow.sourceId, flow.targetId] : [])]);
    const architecture = source ? {
      flow,
      elements: project.architecture?.elements.filter((element) => elementIds.has(element.id))
        .map(({ position: _position, ...element }) => element).sort((a, b) => a.id.localeCompare(b.id)),
    } : undefined;
    const { attackPaths: _paths, ...threatContent } = threat;
    for (const path of [null, ...threat.attackPaths]) {
      const { treatment: _treatment, ...pathContent } = path ?? {};
      const damages = (path?.damageScenarioId ? asset.damageScenarios.filter((damage) => damage.id === path.damageScenarioId) : asset.damageScenarios)
        .slice().sort((a, b) => a.id.localeCompare(b.id));
      const target: SearchHit = {
        kind: path ? "attackPath" : "threat", id: path?.id ?? threat.id, label: path?.title ?? threat.title,
        context: `${item.name} › ${asset.name} › ${threat.title}`, view: "tara", itemId: item.id, assetId: asset.id, threatId: threat.id,
      };
      records.set(`${item.id}/${asset.id}/${threat.id}/${path?.id ?? "threat"}`, {
        target,
        groups: {
          "Scope": canonicalJson({ project: { name: project.name, description: project.description, vehicleType: project.vehicleType, standard: project.standard, version: project.version }, item: { name: item.name, description: item.description, components: item.components }, asset: { name: asset.name, description: asset.description, securityProperties: asset.securityProperties } }),
          "Threat and controls": canonicalJson(threatContent),
          ...(path ? {
            "Attack path": canonicalJson(pathContent),
            "Damage evidence": canonicalJson(damages),
            "Architecture evidence": canonicalJson(architecture),
          } : { "Attack-path coverage": canonicalJson(threat.attackPaths.map((entry) => entry.id).sort()) }),
        },
        decision: canonicalJson(path?.treatment), hasDecision: !!path?.treatment,
      });
    }
  }
  return records;
}

export function compareAssessmentBaseline(project: Project, baseline: ProjectBaseline): { valid: boolean; changes: AssessmentChange[] } {
  if (baseline.snapshot.id !== project.id || !verifyProjectBaseline(baseline)) return { valid: false, changes: [] };
  const before = assessmentRecords(baseline.snapshot);
  const after = assessmentRecords(project);
  const changes: AssessmentChange[] = [];
  for (const [id, record] of after) {
    const previous = before.get(id);
    const fields = previous ? Object.keys(record.groups).filter((key) => record.groups[key] !== previous.groups[key]) : [];
    const evidenceChanged = fields.length > 0;
    const decisionChanged = previous !== undefined && record.decision !== previous.decision;
    if (decisionChanged) fields.push("Treatment decision");
    if (previous && !fields.length) continue;
    changes.push({ id, state: previous ? "changed" : "added", label: record.target.label, context: record.target.context,
      fields, decisionNeedsReview: !!previous && evidenceChanged && record.hasDecision && !decisionChanged, target: record.target });
  }
  for (const [id, record] of before) if (!after.has(id)) {
    changes.push({ id, state: "removed", label: record.target.label, context: record.target.context, fields: [], decisionNeedsReview: false, target: null });
  }
  return { valid: true, changes: changes.sort((a, b) => Number(b.decisionNeedsReview) - Number(a.decisionNeedsReview) || a.context.localeCompare(b.context) || a.label.localeCompare(b.label)) };
}
