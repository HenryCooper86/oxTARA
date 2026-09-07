// oxTARA — controls register: one row per mitigation, across the whole project.
//
// Design intent (spec §4): implementation tracking (status, owner) is bookkeeping, not
// risk evidence, so it is editable inline here; the threat's risk is read-only and comes
// straight from `threatRisk` — this view never recomputes or overrides it. Ordered by
// workflow status, then risk (most severe first, unassessed last), then title, so the
// controls that most need attention surface first.
import { csvCell } from "./risk-register";
import { linkedAttackPathIds, MITIGATION_STATUSES, MITIGATION_STATUS_LABELS } from "./mitigations";
import { threatRisk, RISK_NAMES } from "./engine";
import { recordRef, parseRecordRefQuery, recordRefMatches } from "./record-refs";
import { riskModelOf } from "./risk-model";
import type { SearchHit } from "./search";
import type { FeasibilityMethod, MitigationStatus, Project, RiskValue } from "./types";

export interface ControlsRow {
  id: string;
  ref: string;
  title: string;
  status: MitigationStatus;
  owner: string;
  description: string;
  threatId: string;
  threatRef: string;
  threatTitle: string;
  assetName: string;
  itemName: string;
  risk: RiskValue | null;
  linkedPaths: number;
  target: SearchHit;
}

const STATUS_ORDER: Record<MitigationStatus, number> = Object.fromEntries(
  MITIGATION_STATUSES.map((status, index) => [status, index]),
) as Record<MitigationStatus, number>;

/** A read-only projection over every mitigation; risk always comes from `threatRisk`, never recomputed here. */
export function buildControlsRegister(project: Project, method: FeasibilityMethod): ControlsRow[] {
  const model = riskModelOf(project);
  const rows: ControlsRow[] = [];
  for (const item of project.items) for (const asset of item.assets) for (const threat of asset.threatScenarios) {
    const risk = threatRisk(asset, threat, method, model);
    const threatRef = recordRef(project, threat.id) ?? "";
    for (const mitigation of threat.mitigations) {
      rows.push({
        id: mitigation.id,
        ref: recordRef(project, mitigation.id) ?? "",
        title: mitigation.title,
        status: mitigation.status,
        owner: mitigation.owner ?? "",
        description: mitigation.description ?? "",
        threatId: threat.id,
        threatRef,
        threatTitle: threat.title,
        assetName: asset.name,
        itemName: item.name,
        risk,
        // Counted through `linkedAttackPathIds`, never off the raw array: a link to an
        // attack path that has since been deleted is not a link this row can report.
        linkedPaths: linkedAttackPathIds(threat, mitigation).length,
        target: { kind: "mitigation", id: mitigation.id, label: mitigation.title,
          context: `${item.name} › ${asset.name} › ${threat.title}`, view: "tara",
          itemId: item.id, assetId: asset.id, threatId: threat.id, ref: recordRef(project, mitigation.id) },
      });
    }
  }
  return rows.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || (b.risk ?? 0) - (a.risk ?? 0) || a.title.localeCompare(b.title));
}

export function filterControlsRegister(rows: ControlsRow[], query: string, status: MitigationStatus | "all"): ControlsRow[] {
  const normalized = query.trim().toLocaleLowerCase();
  // "mt-2" is a reference query and must find MT-002 even though it is not a substring of it.
  const refQuery = parseRecordRefQuery(query);
  return rows.filter((row) => (status === "all" || row.status === status)
    && ((refQuery !== null && [row.ref, row.threatRef].some((ref) => ref !== "" && recordRefMatches(ref, refQuery)))
      || [row.title, row.owner, row.threatTitle, row.assetName, row.itemName, row.ref, row.threatRef].some((value) => value.toLocaleLowerCase().includes(normalized))));
}

/** Quote every field and neutralize spreadsheet formulas in user-authored text. */
export function controlsRegisterCsv(rows: ControlsRow[]): string {
  const headers = ["Ref", "Mitigation", "Status", "Owner", "Threat ref", "Threat", "Asset", "Item", "Threat risk", "Linked attack paths", "Description", "Mitigation ID", "Threat ID"];
  const values = rows.map((row) => [row.ref, row.title, MITIGATION_STATUS_LABELS[row.status], row.owner, row.threatRef, row.threatTitle,
    row.assetName, row.itemName, row.risk === null ? "Unassessed" : `${row.risk} — ${RISK_NAMES[row.risk]}`,
    row.linkedPaths, row.description, row.id, row.threatId]);
  return [headers, ...values].map((row) => row.map(csvCell).join(",")).join("\r\n");
}
