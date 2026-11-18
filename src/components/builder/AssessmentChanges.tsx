import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { compareAssessmentBaseline } from "../../lib/assessment-changes";
import { formatDate } from "../../lib/engine";
import { buildRiskRegister } from "../../lib/risk-register";
import { useApp } from "../../lib/store";
import type { SearchHit } from "../../lib/search";
import type { FeasibilityMethod, Project } from "../../lib/types";
import { Button, Pill, RecordRef, Select } from "../ui";

export interface ComparisonPosition {
  action: "comparison";
  projectId: string;
  baselineId: string;
  onlyDecisions: boolean;
  changeId: string;
  sourceAction: "record" | "decision";
  expandedIds: string[];
}

export function AssessmentChanges({ project, method, onOpen, resume }: {
  project: Project; method: FeasibilityMethod; resume?: ComparisonPosition;
  onOpen: (target: SearchHit, origin: ComparisonPosition) => void;
}) {
  const app = useApp();
  const baselines = useMemo(() => [...(project.governance?.baselines ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [project.governance?.baselines]);
  const [baselineId, setBaselineId] = useState(resume?.baselineId ?? "");
  const [onlyDecisions, setOnlyDecisions] = useState(resume?.onlyDecisions ?? false);
  const baseline = baselines.find((entry) => entry.id === baselineId) ?? baselines[0];
  const result = useMemo(() => baseline ? compareAssessmentBaseline(project, baseline) : null, [project, baseline]);
  const registerRows = useMemo(() => new Map(buildRiskRegister(project, method).map((row) => [row.target.id, row])), [project, method]);
  const changes = result?.changes ?? [];
  const decisions = changes.filter((change) => change.decisionNeedsReview).length;
  const visible = onlyDecisions ? changes.filter((change) => change.decisionNeedsReview) : changes;
  const openLifecycleChanges = project.continuousAssurance?.changeImpacts.filter((change) => change.status !== "implemented" && change.status !== "approved") ?? [];

  const panelRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!resume || !panelRef.current) return;
    const cards = Array.from(panelRef.current.querySelectorAll<HTMLElement>("[data-change-id]"));
    const expanded = new Set(resume.expandedIds);
    for (const card of cards) {
      const details = card.querySelector("details");
      if (details && expanded.has(card.dataset.changeId!)) details.open = true;
    }
    const source = cards.find(card => card.dataset.changeId === resume.changeId);
    const action = source?.querySelector<HTMLButtonElement>(resume.sourceAction === "decision" ? ".change-decision-action" : ".change-record-action");
    (action ?? source?.querySelector<HTMLButtonElement>("button") ?? panelRef.current.querySelector<HTMLSelectElement>("select"))?.focus();
  }, [resume]);

  function openSource(target: SearchHit, changeId: string, sourceAction: ComparisonPosition["sourceAction"]) {
    if (!baseline || !panelRef.current) return;
    const expandedIds = Array.from(panelRef.current.querySelectorAll<HTMLDetailsElement>("details[open]"))
      .map(details => details.closest<HTMLElement>("[data-change-id]")!.dataset.changeId!);
    onOpen(target, { action: "comparison", projectId: project.id, baselineId: baseline.id, onlyDecisions, changeId, sourceAction, expandedIds });
  }

  return <section ref={panelRef} className="assessment-changes" aria-labelledby="assessment-changes-heading">
    <div className="assessment-changes-heading"><div><h3 id="assessment-changes-heading">Changes since baseline</h3><p>Compare the current TARA with a sealed engineering checkpoint.</p></div><Button variant="ghost" size="sm" onClick={() => app.setView("governance")}>Manage baselines</Button></div>
    {!baseline ? <div className="assessment-changes-empty"><b>No baseline to compare yet</b><p>Create a named checkpoint in Governance after reviewing the analysis. Future edits can then be traced back to that checkpoint.</p><Button variant="subtle" onClick={() => app.setView("governance")}>Open governance</Button></div> : <>
      <div className="assessment-changes-controls">
        <label><span>Compare with</span><Select aria-label="Comparison baseline" value={baseline.id} onChange={(event) => setBaselineId(event.target.value)} options={baselines.map((entry) => ({ value: entry.id, label: `${entry.name} · ${formatDate(entry.createdAt)}` }))} /></label>
        <label className="assessment-changes-check"><input type="checkbox" checked={onlyDecisions} onChange={(event) => setOnlyDecisions(event.target.checked)} />Decisions to revisit ({decisions})</label>
      </div>
      {!result?.valid ? <div role="alert" className="assessment-changes-empty"><b>This baseline cannot be verified</b><p>Its snapshot digest or project identity does not match. Choose another baseline or inspect its history in Governance.</p></div> : <>
        <div className="register-summary" aria-label="Changes overview">
          <div><b>{changes.filter((change) => change.state === "added").length}</b><span>Added records</span></div>
          <div><b>{changes.filter((change) => change.state === "changed").length}</b><span>Changed records</span></div>
          <div><b>{changes.filter((change) => change.state === "removed").length}</b><span>Removed records</span></div>
          <div><b>{decisions}</b><span>Decisions to revisit</span></div>
        </div>
        <p className="register-result-note" role="status">{visible.length} changed records shown · Baseline: {baseline.name}</p>
        <div className="assessment-change-list" key={baseline.id}>
          {visible.map((change) => {
            const target = change.target;
            const row = target && registerRows.get(target.id);
            const repairAssessment = change.decisionNeedsReview && row?.risk === null;
            return <article className="assessment-change" key={change.id} data-change-id={change.id}>
              <div className="assessment-change-copy"><div className="row row-wrap gap-8"><Pill tone={change.state === "removed" ? "warn" : "default"}>{change.state === "added" ? "Added" : change.state === "removed" ? "Removed" : "Changed"}</Pill>{change.decisionNeedsReview && <Pill tone="warn">Decision may be stale</Pill>}</div><b><RecordRef value={change.ref} /> {change.label}</b><small>{change.context}</small><p>{change.state === "added" ? "New assessment record since this baseline." : change.state === "removed" ? "Present in the baseline; no longer in the current analysis." : `${change.fields.join(" · ")} changed.`}</p>{change.decisionNeedsReview && <small>The recorded decision is unchanged while its supporting assessment changed.</small>}</div>
              {target && <div className="assessment-change-actions">
                <Button className="change-record-action" variant="subtle" size="sm" ariaLabel={`${repairAssessment ? "Complete assessment for" : "Open changed record"} ${change.label}`}
                  onClick={() => openSource({ ...target, intent: row?.status === "assessment" ? "assessment" : "inspect" }, change.id, "record")}>{repairAssessment ? "Complete assessment" : "Open record"}</Button>
                {change.decisionNeedsReview && row?.risk != null && <Button className="change-decision-action" variant="accent" size="sm" ariaLabel={`Review changed decision for ${change.label}`}
                  onClick={() => openSource({ ...target, intent: "treatment" }, change.id, "decision")}>Review decision</Button>}
              </div>}
              {change.details.length > 0 && <details className="assessment-change-details">
                <summary aria-label={`View ${change.details.length} field comparisons for ${change.label}`}>View {change.details.length} field{change.details.length === 1 ? "" : "s"}</summary>
                <div className="assessment-change-diff-wrap" role="region" aria-label={`Field comparison for ${change.label}`} tabIndex={0}>
                  <table className="table assessment-change-diff">
                    <caption className="sr-only">{change.label}: {baseline.name} compared with the current analysis</caption>
                    <thead><tr><th scope="col">Field</th><th scope="col">Baseline</th><th scope="col">Current</th></tr></thead>
                    <tbody>{change.details.map((detail, index) => <tr key={`${detail.group}/${detail.field}/${index}`}>
                      <th scope="row"><small>{detail.group}</small><span>{detail.field}</span></th>
                      <td><div className="assessment-change-value">{detail.before}</div></td>
                      <td><div className="assessment-change-value">{detail.after}</div></td>
                    </tr>)}</tbody>
                  </table>
                </div>
              </details>}
            </article>;
          })}
          {!visible.length && <div className="assessment-changes-empty"><b>{onlyDecisions ? "No unchanged decisions flagged for review" : "No assessment changes since this baseline"}</b><p>{onlyDecisions ? "This comparison does not establish that decisions are approved or effective." : "Scope, threats, paths, damage evidence, linked architecture and treatment records match."}</p>{onlyDecisions && <Button variant="ghost" size="sm" onClick={() => setOnlyDecisions(false)}>Show all changes</Button>}</div>}
        </div>
        <p className="register-footnote">Comparison follows assessment records and their supporting evidence. Save times, diagram positions and report workflow edits are excluded. A changed decision still requires engineering review; this view does not approve it.</p>
      </>}
    </>}
    {openLifecycleChanges.length > 0 && <div className="assessment-changes-lifecycle"><span>{openLifecycleChanges.length} lifecycle change assessment{openLifecycleChanges.length === 1 ? " is" : "s are"} also awaiting action.</span><Button variant="ghost" size="sm" onClick={() => { const change = openLifecycleChanges[0]; app.setPendingSelection({ kind: "changeImpact", id: change.id, label: change.title, context: project.name, view: "continuousAssurance" }); app.setView("continuousAssurance"); }}>Open lifecycle changes</Button></div>}
  </section>;
}
