// oxTARA — per-control test evidence, derived from sealed continuous-assurance records.
//
// Evidence records are immutable and name the registry controls they verify (`controlIds`,
// sealed into the digest). Nothing here writes; every surface that shows evidence on a
// control (Controls view, threat card, report, readiness) reads through these functions so
// the count, the latest outcome and the advisories cannot disagree. A merge (`mergeControls`,
// `./controls`) never rewrites a sealed record's `controlIds`, so a record naming a
// merged-away id is matched here via the survivor's `Control.mergedIds` instead.
import { TEST_EVIDENCE_OUTCOME_LABELS, validTestEvidence } from "./continuous-assurance";
import { findControl } from "./controls";
import { recordRef } from "./record-refs";
import type { Project, ReportAudience, TestEvidenceOutcome, TestEvidenceRecord } from "./types";

export { validTestEvidence as validControlEvidence } from "./continuous-assurance";

export interface ControlEvidenceSummary {
  count: number;
  passed: number;
  failed: number;
  /** Present when a record has a broken digest or an unusable execution/recording time. */
  invalid?: number;
  latest?: { id: string; title: string; outcome: TestEvidenceOutcome; executedAt: string; testedBuild?: string; notes?: string };
}

export interface ControlEvidenceAdvisory {
  controlId: string;
  ref?: string;
  title: string;
  /** `invalid`: evidence cannot be trusted. `unverified`: no current pass. `failing`: latest failed. */
  kind: "invalid" | "unverified" | "failing";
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
    .sort((a, b) => Date.parse(b.executedAt) - Date.parse(a.executedAt) || Date.parse(b.recordedAt) - Date.parse(a.recordedAt));
}

export function controlEvidenceSummary(project: Pick<Project, "continuousAssurance" | "controls">, controlId: string): ControlEvidenceSummary {
  return summarizeControlTests(evidenceForControl(project, controlId));
}

/** Records are in execution order returned by evidenceForControl. */
export function summarizeControlTests(records: TestEvidenceRecord[]): ControlEvidenceSummary {
  const validRecords = records.filter(validTestEvidence);
  const invalid = records.length - validRecords.length;
  const latest = records[0];
  return {
    count: records.length,
    passed: validRecords.filter((record) => record.outcome === "passed").length,
    failed: validRecords.filter((record) => record.outcome === "failed").length,
    ...(invalid ? { invalid } : {}),
    ...(latest ? { latest: { id: latest.id, title: latest.title, outcome: latest.outcome, executedAt: latest.executedAt, testedBuild: latest.testedBuild, notes: latest.notes } } : {}),
  };
}

/** Integrity problems take precedence, then a failing latest result, then an absent current pass. */
export function controlEvidenceAdvisories(project: Project): ControlEvidenceAdvisory[] {
  const out: ControlEvidenceAdvisory[] = [];
  for (const control of project.controls ?? []) {
    const summary = controlEvidenceSummary(project, control.id);
    const ref = recordRef(project, control.id);
    if (summary.invalid) out.push({ controlId: control.id, ref, title: control.title, kind: "invalid" });
    else if (summary.latest?.outcome === "failed") out.push({ controlId: control.id, ref, title: control.title, kind: "failing" });
    else if ((control.status === "implemented" || control.status === "verified") && summary.latest?.outcome !== "passed") out.push({ controlId: control.id, ref, title: control.title, kind: "unverified" });
  }
  return out;
}

export function evidenceLabel(summary: ControlEvidenceSummary): string {
  if (summary.invalid) return `${summary.count} · Evidence needs review`;
  return summary.latest ? `${summary.count} · ${TEST_EVIDENCE_OUTCOME_LABELS[summary.latest.outcome]}` : "—";
}

/** The engineering and audit editions include the latest test's recorded limitations. */
export function reportEvidenceLabel(summary: ControlEvidenceSummary, audience: ReportAudience = "engineering"): string {
  const label = evidenceLabel(summary);
  const latest = summary.latest;
  if (!latest || summary.invalid || (audience !== "engineering" && audience !== "audit")) return label;
  const notes = typeof latest.notes === "string" ? latest.notes.trim() : "";
  const build = latest.testedBuild?.trim();
  return `${label} · Latest test: ${latest.title} (${latest.executedAt}). Evidence ID ${latest.id}. ${build ? `Tested build · ${build}.` : "Tested build not recorded."} ${notes || "No test notes recorded."}`;
}

export function evidenceTone(outcome: TestEvidenceOutcome, summary?: ControlEvidenceSummary): "default" | "success" | "warn" | "danger" {
  if (summary?.invalid) return "danger";
  if (outcome === "passed") return "success";
  if (outcome === "failed") return "danger";
  if (outcome === "blocked") return "warn";
  return "default";
}
