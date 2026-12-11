// oxTARA — controls register: one row per registry control, across the whole project.
//
// Design intent (spec §4): implementation tracking (status, owner) is bookkeeping, not
// risk evidence, so it is editable inline here; a control's threat risk is read-only and
// comes straight from `threatRisk` — this view never recomputes or overrides it. A control
// is project-wide now (`project.controls`), so one row lists every threat that links it,
// not the other way around. Ordered by workflow status, then risk (most severe first,
// unassessed last), then title, so the controls that most need attention surface first.
import { csvCell } from "./risk-register";
import { CONTROL_STATUS_LABELS, linkedAttackPathIds } from "./controls";
import { evidenceForControl, evidenceLabel, summarizeControlTests, type ControlEvidenceSummary } from "./control-evidence";
import { threatRisk, RISK_NAMES } from "./engine";
import { recordRef, parseRecordRefQuery, recordRefMatches } from "./record-refs";
import { riskModelOf } from "./risk-model";
import { buildXlsx } from "./xlsx";
import { feasibilityMethodOf } from "./feasibility-method";
import { controlSearchHit, type SearchHit } from "./search";
import type { ControlStatus, FeasibilityMethod, Project, RiskValue, TestEvidenceRecord } from "./types";

export interface ControlReviewPosition {
  action: "controlThreat";
  projectId: string;
  controlId: string;
  threatId: string;
  query: string;
  status: ControlStatus | "all";
}

export interface ControlsRowThreat {
  /** Absent for a threat-level link. An empty list means its explicitly named paths are gone. */
  pathRefs?: string[];
  id: string;
  ref: string;
  title: string;
  assetName: string;
  itemName: string;
  itemId: string;
  assetId: string;
  risk: RiskValue | null;
}

export interface ControlsRow {
  id: string;
  ref: string;
  title: string;
  status: ControlStatus;
  owner: string;
  description: string;
  threats: ControlsRowThreat[];
  maxRisk: RiskValue | null;
  linkedPaths: number;
  evidence: ControlEvidenceSummary;
  tests: TestEvidenceRecord[];
  target: SearchHit;
}

const STATUS_ORDER: Record<ControlStatus, number> = { proposed: 0, planned: 1, implemented: 2, verified: 3, rejected: 4 };

/** A read-only projection over every registry control; risk always comes from `threatRisk`, never recomputed here. */
export function buildControlsRegister(project: Project, method: FeasibilityMethod): ControlsRow[] {
  method = feasibilityMethodOf(project, method); // stored method wins; `method` is a fallback
  const model = riskModelOf(project);
  const usage = new Map<string, ControlsRowThreat[]>();
  for (const item of project.items) for (const asset of item.assets) for (const threat of asset.threatScenarios) {
    const risk = threatRisk(asset, threat, method, model);
    for (const link of threat.controlLinks ?? []) {
      const list = usage.get(link.controlId) ?? [];
      const pathRefs = link.attackPathIds?.length ? linkedAttackPathIds(threat, link).map(id => recordRef(project, id) || id) : undefined;
      list.push({ pathRefs, id: threat.id, ref: recordRef(project, threat.id) ?? "", title: threat.title, assetName: asset.name, itemName: item.name, itemId: item.id, assetId: asset.id, risk });
      usage.set(link.controlId, list);
    }
  }
  const rows = (project.controls ?? []).map((control): ControlsRow => {
    const threats = usage.get(control.id) ?? [];
    const tests = evidenceForControl(project, control.id);
    const risks = threats.map((t) => t.risk).filter((r): r is RiskValue => r !== null);
    return {
      id: control.id, ref: recordRef(project, control.id) ?? "", title: control.title, status: control.status,
      owner: control.owner ?? "", description: control.description ?? "", threats,
      maxRisk: risks.length ? (Math.max(...risks) as RiskValue) : null,
      linkedPaths: threats.reduce((total, threat) => total + (threat.pathRefs?.length ?? 0), 0),
      evidence: summarizeControlTests(tests), tests,
      target: controlSearchHit(project, control, threats.length ? threats.map(t => t.ref).filter(Boolean).join(" · ") : "Unlinked"),
    };
  });
  return rows.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || (b.maxRisk ?? 0) - (a.maxRisk ?? 0) || a.title.localeCompare(b.title));
}

export function matchingControlTests(row: ControlsRow, query: string): TestEvidenceRecord[] {
  const term = query.trim().toLocaleLowerCase();
  if (!term) return [];
  return row.tests.filter(test => test.id.toLocaleLowerCase().includes(term)
    || (!row.evidence.invalid && test.testedBuild?.toLocaleLowerCase().includes(term)));
}

export function filterControlsRegister(rows: ControlsRow[], query: string, status: ControlStatus | "all"): ControlsRow[] {
  const normalized = query.trim().toLocaleLowerCase();
  // "mt-2" is a reference query and must find MT-002 even though it is not a substring of it.
  const refQuery = parseRecordRefQuery(query);
  return rows.filter((row) => {
    if (status !== "all" && row.status !== status) return false;
    if (!normalized) return true;
    return (refQuery !== null && [row.ref, ...row.threats.flatMap(threat => [threat.ref, ...(threat.pathRefs ?? [])])].some((ref) => ref && recordRefMatches(ref, refQuery)))
      || [row.id, row.title, row.owner, row.description, row.ref,
        ...row.threats.flatMap((threat) => [threat.title, threat.ref, threat.assetName, threat.itemName, ...(threat.pathRefs ?? [])])]
        .some((value) => value.toLocaleLowerCase().includes(normalized))
      || matchingControlTests(row, normalized).length > 0;
  });
}

/** The search hit `ControlsRegister.tsx` opens when a threat button on a control row is
 *  clicked -- pulled out as a pure function (rather than an inline object literal at the
 *  render site) so the jump target's shape (`threatId`/`itemId`/`assetId` all carried, so
 *  TARAView.tsx can route straight to that threat) is directly testable without needing to
 *  click anything under `renderToStaticMarkup`. */
export function threatJumpHit(threat: ControlsRowThreat): SearchHit {
  return {
    kind: "threat", id: threat.id, label: threat.title, context: `${threat.itemName} › ${threat.assetName}`,
    view: "tara", itemId: threat.itemId, assetId: threat.assetId, threatId: threat.id, ref: threat.ref,
  };
}

/** The confirmation dialog text for deleting a control, or `null` when nothing would be lost
 *  (unlinked, no sealed evidence) -- deletion needs no confirmation then. `sealed` is the
 *  caller's own `evidenceForControl(project, row.id).length` (this module doesn't read
 *  evidence itself), so the two things a delete can orphan -- threat links and sealed
 *  evidence attribution -- are named together when both are at stake, not silently
 *  dropped because a threat-only confirm shipped first. */
export function deleteControlConfirmText(row: ControlsRow, sealed: number): string | null {
  if (!row.threats.length && !sealed) return null;
  const threatsPart = row.threats.length
    ? `It will be unlinked from ${row.threats.length} threat scenario${row.threats.length === 1 ? "" : "s"}: ${row.threats.map((t) => t.ref || t.title).join(", ")}`
    : "";
  const evidencePart = sealed ? `${sealed} sealed evidence record${sealed === 1 ? "" : "s"} will no longer be attributed to it.` : "";
  if (threatsPart && evidencePart) return `Delete ${row.ref} ${row.title}? ${threatsPart} and ${evidencePart}`;
  if (threatsPart) return `Delete ${row.ref} ${row.title}? ${threatsPart}.`;
  return `Delete ${row.ref} ${row.title}? ${evidencePart}`;
}

export function controlLinkScope(threat: ControlsRowThreat): string {
  return threat.pathRefs === undefined ? "Threat level" : threat.pathRefs.join(", ") || "No current paths";
}

function scopeSummary(row: ControlsRow): string {
  return row.threats.map(threat => `${threat.ref || threat.title} · ${controlLinkScope(threat)}`).join("; ");
}

function latestEvidenceFields(summary: ControlEvidenceSummary): string[] {
  if (!summary.latest || summary.invalid) return ["", ""];
  return [summary.latest.id, summary.latest.testedBuild?.trim() || "Not recorded"];
}

/** Quote every field and neutralize spreadsheet formulas in user-authored text. */
export function controlsRegisterCsv(rows: ControlsRow[]): string {
  const headers = ["Ref", "Control", "Status", "Owner", "Threats", "Highest threat risk", "Linked attack paths", "Evidence", "Evidence records", "Description", "Control ID", "Latest evidence ID", "Tested build", "Link scope"];
  const values = rows.map((row) => [row.ref, row.title, CONTROL_STATUS_LABELS[row.status], row.owner,
    row.threats.map((t) => t.ref || t.title).join("; "),
    row.maxRisk === null ? "Unassessed" : `${row.maxRisk} — ${RISK_NAMES[row.maxRisk]}`,
    row.linkedPaths, evidenceLabel(row.evidence), row.evidence.count, row.description, row.id, ...latestEvidenceFields(row.evidence), scopeSummary(row)]);
  return [headers, ...values].map((row) => row.map(csvCell).join(",")).join("\r\n");
}

/** The Excel edition of the controls register: same headers and rows as the CSV, with
 *  numeric cells numeric (highest risk, linked paths, evidence records) and wrapped
 *  description/threats columns for review mark-up. */
export function controlsRegisterXlsx(rows: ControlsRow[]): Uint8Array {
  return buildXlsx([{
    name: "Controls",
    columns: [
      { header: "Ref" }, { header: "Control" }, { header: "Status" }, { header: "Owner" },
      { header: "Threats", wrap: true }, { header: "Highest threat risk" }, { header: "Linked attack paths" },
      { header: "Evidence" }, { header: "Evidence records" }, { header: "Description", wrap: true }, { header: "Control ID" },
      { header: "Latest evidence ID" }, { header: "Tested build", wrap: true }, { header: "Link scope", wrap: true },
    ],
    rows: rows.map((row) => [
      row.ref, row.title, CONTROL_STATUS_LABELS[row.status], row.owner,
      row.threats.map((t) => t.ref || t.title).join("; "),
      row.maxRisk ?? "Unassessed",
      row.linkedPaths, evidenceLabel(row.evidence), row.evidence.count, row.description, row.id, ...latestEvidenceFields(row.evidence), scopeSummary(row),
    ]),
  }]);
}
