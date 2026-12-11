import { assessmentFieldChanges, type AssessmentFieldChange } from "./assessment-diff";
import { ensureProjectControls } from "./controls";
import { canonicalJson, verifyProjectBaseline } from "./governance";
import { parseRecordRefQuery, recordRef, recordRefMatches } from "./record-refs";
import { controlSearchHit, damageSearchHit, type SearchHit } from "./search";
import type { Asset, AttackPath, Project, ProjectBaseline, TestEvidenceRecord } from "./types";

export type AssessmentChangeState = "added" | "changed" | "removed";
export interface AssessmentChange {
  id: string;
  recordId: string;
  state: AssessmentChangeState;
  label: string;
  context: string;
  fields: string[];
  details: AssessmentFieldChange[];
  decisionNeedsReview: boolean;
  target: SearchHit | null;
  ref?: string;
}
export function filterAssessmentChanges(changes: AssessmentChange[], query: string, onlyDecisions: boolean): AssessmentChange[] {
  const term = query.trim().toLocaleLowerCase();
  const ref = parseRecordRefQuery(term);
  return changes.filter(change => {
    if (onlyDecisions && !change.decisionNeedsReview) return false;
    if (!term) return true;
    if (ref && change.ref && recordRefMatches(change.ref, ref)) return true;
    const matches = (value: string) => value.toLocaleLowerCase().includes(term);
    return [change.id, change.ref ?? "", change.label, change.context, change.state, ...change.fields].some(matches)
      || change.details.some(detail => [detail.group, detail.field, detail.before, detail.after].some(matches));
  });
}

type CoverageLink = { id: string; pathIds: string[] };

interface AssessmentRecord {
  target: SearchHit;
  groups: Record<string, unknown> & { "Link scope"?: CoverageLink[] };
  decision: AttackPath["treatment"];
  pathSource?: { asset: Asset; path: AttackPath };
  hasDecision: boolean;
}

/** Compare engineering content, excluding timestamps, diagram layout and workflow-only edits. */
export function assessmentRecords(sourceProject: Project): Map<string, AssessmentRecord> {
  const project = ensureProjectControls(sourceProject);
  const controlsById = new Map((project.controls ?? []).map((control) => [control.id, control]));
  const testsByRecord = new Map<string, TestEvidenceRecord[]>();
  for (const test of project.continuousAssurance?.testEvidence ?? []) {
    for (const id of [...(test.threatIds ?? []), ...(test.controlIds ?? [])]) {
      const tests = testsByRecord.get(id);
      if (tests) tests.push(test);
      else testsByRecord.set(id, [test]);
    }
  }
  const records = new Map<string, AssessmentRecord>();
  for (const item of project.items) {
    records.set(`item/${item.id}`, {
      target: { kind: "item", id: item.id, label: item.name, context: project.name, view: "tara", itemId: item.id },
      groups: { "Scope": { name: item.name, description: item.description, components: item.components } }, decision: undefined, hasDecision: false,
    });
    for (const asset of item.assets) {
      records.set(`asset/${item.id}/${asset.id}`, {
        target: { kind: "asset", id: asset.id, label: asset.name, context: `${project.name} › ${item.name}`, view: "tara", itemId: item.id, assetId: asset.id },
        groups: { "Scope": { name: asset.name, description: asset.description, securityProperties: asset.securityProperties } }, decision: undefined, hasDecision: false,
      });
      for (const damage of asset.damageScenarios) {
        records.set(`damage/${item.id}/${asset.id}/${damage.id}`, {
          target: damageSearchHit(project, item, asset, damage),
          groups: { "Damage evidence": damage }, decision: undefined, hasDecision: false,
        });
      }
    }
  }
  const threatsByControl = new Map<string, CoverageLink[]>();
  for (const item of project.items) for (const asset of item.assets) for (const threat of asset.threatScenarios) {
    const source = threat.architectureSource;
    const flow = source?.flowId ? project.architecture?.flows.find((entry) => entry.id === source.flowId) : undefined;
    const elementIds = new Set([...(source?.elementIds ?? []), ...(flow ? [flow.sourceId, flow.targetId] : [])]);
    const architecture = source ? {
      flow,
      elements: project.architecture?.elements.filter((element) => elementIds.has(element.id))
        .map(({ position: _position, ...element }) => element).sort((a, b) => a.id.localeCompare(b.id)),
    } : undefined;
    const { attackPaths: _paths, controlLinks, pendingControlTitles: _pending, ...threatContent } = threat;
    const coverage = (controlLinks ?? []).map(link => {
      const pathIds = [...new Set(link.attackPathIds ?? [])].sort();
      const uses = threatsByControl.get(link.controlId) ?? [];
      uses.push({ id: threat.id, pathIds });
      threatsByControl.set(link.controlId, uses);
      return { id: link.controlId, pathIds };
    }).sort(byRecordId);
    for (const path of [null, ...threat.attackPaths]) {
      const { treatment: _treatment, ...pathContent } = path ?? {};
      const damages = (path?.damageScenarioId ? asset.damageScenarios.filter((damage) => damage.id === path.damageScenarioId) : asset.damageScenarios)
        .slice().sort((a, b) => a.id.localeCompare(b.id));
      const target: SearchHit = {
        kind: path ? "attackPath" : "threat", id: path?.id ?? threat.id, label: path?.title ?? threat.title,
        context: `${item.name} › ${asset.name} › ${threat.title}`, view: "tara", itemId: item.id, assetId: asset.id, threatId: threat.id,
      };
      const linkedControls = path ? coverage
        .filter((link) => !link.pathIds.length || link.pathIds.includes(path.id))
        .flatMap(link => controlsById.get(link.id) ?? []) : [];
      const evidenceIds = [threat.id, ...linkedControls.flatMap((control) => [control.id, ...(control.mergedIds ?? [])])];
      const tests = [...new Set(evidenceIds.flatMap((id) => testsByRecord.get(id) ?? []))].sort((a, b) => a.id.localeCompare(b.id));
      records.set(`${item.id}/${asset.id}/${threat.id}/${path?.id ?? "threat"}`, {
        target,
        groups: {
          "Scope": { project: { name: project.name, description: project.description, vehicleType: project.vehicleType, standard: project.standard, version: project.version, feasibilityMethod: project.feasibilityMethod, riskModel: project.riskModel }, item: { name: item.name, description: item.description, components: item.components }, asset: { name: asset.name, description: asset.description, securityProperties: asset.securityProperties } },
          "Threat": threatContent,
          ...(path ? {
            "Attack path": pathContent,
            "Damage evidence": damages,
            "Linked controls": linkedControls,
            "Test evidence": tests,
            "Architecture evidence": architecture,
          } : { "Link scope": coverage, "Attack-path coverage": threat.attackPaths.map((entry) => entry.id).sort() }),
        },
        decision: path?.treatment, hasDecision: !!path?.treatment, ...(path && { pathSource: { asset, path } }),
      });
    }
  }
  for (const control of project.controls ?? []) records.set(`control/${control.id}`, {
    target: controlSearchHit(project, control, "Controls registry"),
    groups: {
      "Control": { title: control.title, description: control.description, status: control.status, owner: control.owner },
      "Link scope": (threatsByControl.get(control.id) ?? []).sort(byRecordId),
    },
    decision: undefined, hasDecision: false,
  });
  return records;
}

function byRecordId(a: CoverageLink, b: CoverageLink): number {
  return a.id.localeCompare(b.id);
}

function recordLabels(project: Project, records: Map<string, AssessmentRecord>): Map<string, string> {
  const labels = new Map<string, string>();
  for (const { target } of records.values()) labels.set(target.id, `${recordRef(project, target.id) ?? target.id} · ${target.label}`);
  return labels;
}

function coverageDetails(previous: CoverageLink[] = [], current: CoverageLink[] = [],
  beforeLabels: Map<string, string>, afterLabels: Map<string, string>): AssessmentFieldChange[] {
  const before = new Map(previous.map(link => [link.id, link.pathIds]));
  const after = new Map(current.map(link => [link.id, link.pathIds]));
  function describe(ids: string[] | undefined, labels: Map<string, string>): string {
    if (!ids) return "Unlinked";
    return ids.length ? ids.map(id => labels.get(id) ?? id).join("\n") : "Threat level";
  }
  const details: AssessmentFieldChange[] = [];
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const oldPaths = before.get(id), newPaths = after.get(id);
    if (canonicalJson(oldPaths) === canonicalJson(newPaths)) continue;
    const field = (newPaths ? afterLabels : beforeLabels).get(id) ?? id;
    details.push({ group: "Link scope", field,
      before: describe(oldPaths, beforeLabels), after: describe(newPaths, afterLabels) });
  }
  return details;
}

/** For an added or removed record, show its own fields and recorded scope. */
function snapshotGroups(record: AssessmentRecord): string[] {
  if (record.target.kind === "attackPath") return ["Attack path"];
  if (record.target.kind === "threat") return ["Threat", "Link scope", "Attack-path coverage"];
  return Object.keys(record.groups);
}

export function compareAssessmentBaseline(project: Project, baseline: ProjectBaseline): { valid: boolean; changes: AssessmentChange[] } {
  if (baseline.snapshot.id !== project.id || !verifyProjectBaseline(baseline)) return { valid: false, changes: [] };
  // Both sides must be normalised the same way, or an untouched threat reads as edited.
  // A baseline sealed before the registry existed still holds legacy per-threat mitigation
  // records (bare strings or partial record shapes) on its snapshot; the live project may
  // equally carry a threat whose `controlLinks` predates the registry entirely -- either
  // asymmetry, left unfixed on one side only, reads as every control removed or added even
  // though nothing was actually edited.
  const before = assessmentRecords(baseline.snapshot);
  const after = assessmentRecords(project);
  const beforeLabels = recordLabels(baseline.snapshot, before);
  const afterLabels = recordLabels(project, after);
  // Field labels show the MT-/DS-… reference, never the internal id; a record deleted since the
  // baseline keeps the reference it had then.
  const refOf = (id: string) => recordRef(project, id) ?? recordRef(baseline.snapshot, id);
  const changes: AssessmentChange[] = [];
  for (const id of new Set([...after.keys(), ...before.keys()])) {
    const previous = before.get(id);
    const current = after.get(id);
    const record = current ?? previous!;
    const matched = previous !== undefined && current !== undefined;
    const groups = matched
      ? Object.keys(record.groups).filter(key => canonicalJson(previous.groups[key]) !== canonicalJson(current.groups[key]))
      : snapshotGroups(record);
    const decisionChanged = canonicalJson(previous?.decision) !== canonicalJson(current?.decision);
    if (matched && !groups.length && !decisionChanged) continue;
    const details = groups.flatMap(group => group === "Link scope"
      ? coverageDetails(previous?.groups["Link scope"], current?.groups["Link scope"], beforeLabels, afterLabels)
      : assessmentFieldChanges(group, previous?.groups[group], current?.groups[group], refOf));
    if (decisionChanged) details.push(...assessmentFieldChanges("Treatment decision", previous?.decision, current?.decision, refOf));
    changes.push({
      id, recordId: record.target.id, state: !previous ? "added" : !current ? "removed" : "changed",
      label: record.target.label, context: record.target.context,
      fields: matched ? [...groups, ...(decisionChanged ? ["Treatment decision"] : [])] : [], details,
      decisionNeedsReview: matched && groups.length > 0 && record.hasDecision && !decisionChanged,
      target: current?.target ?? null, ref: recordRef(current ? project : baseline.snapshot, record.target.id),
    });
  }
  return { valid: true, changes: changes.sort((a, b) => Number(b.decisionNeedsReview) - Number(a.decisionNeedsReview) || a.context.localeCompare(b.context) || a.label.localeCompare(b.label)) };
}
