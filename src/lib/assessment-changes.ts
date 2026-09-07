import { assessmentFieldChanges, type AssessmentFieldChange } from "./assessment-diff";
import { ensureProjectControls } from "./controls";
import { canonicalJson, verifyProjectBaseline } from "./governance";
import { ensureProjectMitigations } from "./mitigations";
import { recordRef } from "./record-refs";
import type { SearchHit } from "./search";
import type { Project, ProjectBaseline } from "./types";

export type AssessmentChangeState = "added" | "changed" | "removed";
export interface AssessmentChange {
  id: string;
  state: AssessmentChangeState;
  label: string;
  context: string;
  fields: string[];
  details: AssessmentFieldChange[];
  decisionNeedsReview: boolean;
  target: SearchHit | null;
  ref?: string;
}
interface AssessmentRecord {
  target: SearchHit;
  groups: Record<string, unknown>;
  decision: unknown;
  hasDecision: boolean;
}

/** Compare engineering content, excluding timestamps, diagram layout and workflow-only edits. */
function assessmentRecords(project: Project): Map<string, AssessmentRecord> {
  const records = new Map<string, AssessmentRecord>();
  for (const item of project.items) {
    records.set(`item/${item.id}`, {
      target: { kind: "item", id: item.id, label: item.name, context: project.name, view: "tara", itemId: item.id },
      groups: { "Scope": { name: item.name, description: item.description, components: item.components } }, decision: undefined, hasDecision: false,
    });
    for (const asset of item.assets) records.set(`asset/${item.id}/${asset.id}`, {
      target: { kind: "asset", id: asset.id, label: asset.name, context: `${project.name} › ${item.name}`, view: "tara", itemId: item.id, assetId: asset.id },
      groups: { "Scope": { name: asset.name, description: asset.description, securityProperties: asset.securityProperties } }, decision: undefined, hasDecision: false,
    });
  }
  for (const control of project.controls ?? []) records.set(`control/${control.id}`, {
    target: { kind: "control", id: control.id, label: control.title, context: "Controls registry", view: "tara", ref: recordRef(project, control.id) },
    groups: { "Control": { title: control.title, description: control.description, status: control.status, owner: control.owner } }, decision: undefined, hasDecision: false,
  });
  for (const item of project.items) for (const asset of item.assets) for (const threat of asset.threatScenarios) {
    const source = threat.architectureSource;
    const flow = source?.flowId ? project.architecture?.flows.find((entry) => entry.id === source.flowId) : undefined;
    const elementIds = new Set([...(source?.elementIds ?? []), ...(flow ? [flow.sourceId, flow.targetId] : [])]);
    const architecture = source ? {
      flow,
      elements: project.architecture?.elements.filter((element) => elementIds.has(element.id))
        .map(({ position: _position, ...element }) => element).sort((a, b) => a.id.localeCompare(b.id)),
    } : undefined;
    const { attackPaths: _paths, pendingControlTitles: _pending, ...threatContent } = threat;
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
          "Scope": { project: { name: project.name, description: project.description, vehicleType: project.vehicleType, standard: project.standard, version: project.version, riskModel: project.riskModel }, item: { name: item.name, description: item.description, components: item.components }, asset: { name: asset.name, description: asset.description, securityProperties: asset.securityProperties } },
          "Threat and controls": threatContent,
          ...(path ? {
            "Attack path": pathContent,
            "Damage evidence": damages,
            "Architecture evidence": architecture,
          } : { "Attack-path coverage": threat.attackPaths.map((entry) => entry.id).sort() }),
        },
        decision: path?.treatment, hasDecision: !!path?.treatment,
      });
    }
  }
  return records;
}

/** New/deleted records have no counterpart; show their own fields, not borrowed ancestor evidence. */
function recordSnapshotDetails(record: AssessmentRecord, removed: boolean): AssessmentFieldChange[] {
  const groups = record.target.kind === "attackPath" ? ["Attack path"]
    : record.target.kind === "threat" ? ["Threat and controls", "Attack-path coverage"]
    : record.target.kind === "control" ? ["Control"] : ["Scope"];
  const values = groups.map((group) => ({ group, value: record.groups[group] }));
  if (record.hasDecision) values.push({ group: "Treatment decision", value: record.decision });
  return values.flatMap(({ group, value }) => assessmentFieldChanges(group, removed ? value : undefined, removed ? undefined : value));
}

export function compareAssessmentBaseline(project: Project, baseline: ProjectBaseline): { valid: boolean; changes: AssessmentChange[] } {
  if (baseline.snapshot.id !== project.id || !verifyProjectBaseline(baseline)) return { valid: false, changes: [] };
  // Both sides must be normalised the same way, or an untouched threat reads as edited.
  // A baseline sealed before the registry existed still holds legacy `mitigations` records
  // on its snapshot; the live project may equally carry a threat added after load whose
  // `controlLinks` is still `undefined` (`newThreat` never defaults it, and the store's
  // per-edit choke point only resolves staged titles, not the full migration) -- either
  // asymmetry, left unfixed on one side only, reads as every control removed or added even
  // though nothing was actually edited.
  const before = assessmentRecords(ensureProjectControls(ensureProjectMitigations(baseline.snapshot)));
  const after = assessmentRecords(ensureProjectControls(ensureProjectMitigations(project)));
  const changes: AssessmentChange[] = [];
  for (const [id, record] of after) {
    const previous = before.get(id);
    const fields = previous ? Object.keys(record.groups).filter((key) => canonicalJson(record.groups[key]) !== canonicalJson(previous.groups[key])) : [];
    const evidenceChanged = fields.length > 0;
    const decisionChanged = previous !== undefined && canonicalJson(record.decision) !== canonicalJson(previous.decision);
    if (decisionChanged) fields.push("Treatment decision");
    if (previous && !fields.length) continue;
    const details = previous
      ? [...Object.keys(record.groups).flatMap((group) => assessmentFieldChanges(group, previous.groups[group], record.groups[group])), ...assessmentFieldChanges("Treatment decision", previous.decision, record.decision)]
      : recordSnapshotDetails(record, false);
    changes.push({ id, state: previous ? "changed" : "added", label: record.target.label, context: record.target.context,
      fields, details, decisionNeedsReview: !!previous && evidenceChanged && record.hasDecision && !decisionChanged, target: record.target, ref: recordRef(project, record.target.id) });
  }
  for (const [id, record] of before) if (!after.has(id)) {
    changes.push({ id, state: "removed", label: record.target.label, context: record.target.context, fields: [], details: recordSnapshotDetails(record, true), decisionNeedsReview: false, target: null, ref: recordRef(baseline.snapshot, record.target.id) });
  }
  return { valid: true, changes: changes.sort((a, b) => Number(b.decisionNeedsReview) - Number(a.decisionNeedsReview) || a.context.localeCompare(b.context) || a.label.localeCompare(b.label)) };
}
