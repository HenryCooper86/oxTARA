// oxTARA — per-control test evidence, derived from sealed continuous-assurance records.
//
// Evidence records are immutable and name the registry controls they verify (`controlIds`,
// sealed into the digest). Nothing here writes; every surface that shows evidence on a
// control (Controls view, threat card, report, readiness) reads through these functions so
// the count, the latest outcome and the advisories cannot disagree. A merge (`mergeControls`,
// `./controls`) never rewrites a sealed record's `controlIds`, so a record naming a
// merged-away id is matched here via the survivor's `Control.mergedIds` instead.
import { TEST_EVIDENCE_OUTCOME_LABELS } from "./continuous-assurance";
import { findControl } from "./controls";
import { recordRef } from "./record-refs";
import type { Project, TestEvidenceOutcome, TestEvidenceRecord } from "./types";

export interface ControlEvidenceSummary {
  count: number;
  passed: number;
  failed: number;
  latest?: { id: string; title: string; outcome: TestEvidenceOutcome; executedAt: string };
}

export interface ControlEvidenceAdvisory {
  controlId: string;
  ref?: string;
  title: string;
  /** `unverified`: implemented or verified with no passing record. `failing`: the latest record failed. */
  kind: "unverified" | "failing";
}

/** The control's evidence, newest `executedAt` first, then newest `recordedAt`. Records without
 *  `controlIds` never match. A record naming an id merged away into `controlId`
 *  (`Control.mergedIds`) counts too -- merged evidence is sealed and never rewritten, so this
 *  is the only place that reunites it with the survivor. A `controlId` with no registry entry
 *  (e.g. a bare project in a test) falls back to matching the plain id. */
export function evidenceForControl(project: Pick<Project, "continuousAssurance" | "controls">, controlId: string): TestEvidenceRecord[] {
  const control = findControl(project, controlId);
  const ids = new Set(control ? [control.id, ...(control.mergedIds ?? [])] : [controlId]);
  return (project.continuousAssurance?.testEvidence ?? [])
    .filter((record) => (record.controlIds ?? []).some((id) => ids.has(id)))
    .sort((a, b) => b.executedAt.localeCompare(a.executedAt) || b.recordedAt.localeCompare(a.recordedAt));
}

export function controlEvidenceSummary(project: Pick<Project, "continuousAssurance" | "controls">, controlId: string): ControlEvidenceSummary {
  const records = evidenceForControl(project, controlId);
  const latest = records[0];
  return {
    count: records.length,
    passed: records.filter((record) => record.outcome === "passed").length,
    failed: records.filter((record) => record.outcome === "failed").length,
    ...(latest ? { latest: { id: latest.id, title: latest.title, outcome: latest.outcome, executedAt: latest.executedAt } } : {}),
  };
}

/** Failing wins over unverified: a control whose latest record failed is reported once, as failing. */
export function controlEvidenceAdvisories(project: Project): ControlEvidenceAdvisory[] {
  const out: ControlEvidenceAdvisory[] = [];
  for (const control of project.controls ?? []) {
    const summary = controlEvidenceSummary(project, control.id);
    const ref = recordRef(project, control.id);
    if (summary.latest?.outcome === "failed") out.push({ controlId: control.id, ref, title: control.title, kind: "failing" });
    else if ((control.status === "implemented" || control.status === "verified") && summary.passed === 0) out.push({ controlId: control.id, ref, title: control.title, kind: "unverified" });
  }
  return out;
}

export function evidenceLabel(summary: ControlEvidenceSummary): string {
  return summary.latest ? `${summary.count} · ${TEST_EVIDENCE_OUTCOME_LABELS[summary.latest.outcome]}` : "—";
}

export function evidenceTone(outcome: TestEvidenceOutcome): "default" | "success" | "warn" | "danger" {
  if (outcome === "passed") return "success";
  if (outcome === "failed") return "danger";
  if (outcome === "blocked") return "warn";
  return "default";
}
