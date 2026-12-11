import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { compareAssessmentBaseline, filterAssessmentChanges } from "../../lib/assessment-changes";
import { baselineChangesCsv, baselineChangesXlsx } from "../../lib/assessment-change-export";
import { RegisterExportButtons } from "./RegisterExportButtons";
import { formatDate } from "../../lib/engine";
import { buildRiskRegister } from "../../lib/risk-register";
import { useApp } from "../../lib/store-context";
import type { SearchHit } from "../../lib/search";
import type { FeasibilityMethod, Project } from "../../lib/types";
import { RegisterPages } from "./RegisterPages";
import { useRegisterPage } from "./use-register-page";
import { IconSearch } from "../icons";
import { Button, Field, Pill, RecordRef, Select, TextInput } from "../ui";
import { BASELINE_EXPLANATION, baselineSealAccess, defaultBaselineName, sealBaselineFromChanges } from "../../lib/baseline-seal";

export interface ComparisonPosition {
  action: "comparison";
  projectId: string;
  baselineId: string;
  onlyDecisions: boolean;
  query: string;
  index: number;
  changeId: string;
  sourceAction: "record" | "decision";
  expandedIds: string[];
}

/** One-step "Seal a baseline": the same governance path as the Governance view, without the detour. */
function SealBaselineForm({ project }: { project: Project }) {
  const app = useApp();
  const access = baselineSealAccess(project);
  const [name, setName] = useState(() => defaultBaselineName(project.governance?.baselines.length ?? 0));
  const [ownerName, setOwnerName] = useState("");
  const needsOwner = access.kind === "needsOwner";
  const canSeal = access.kind !== "denied" && !!name.trim() && (!needsOwner || !!ownerName.trim());
  function seal() {
    try {
      app.commitGovernance((current) => {
        if (current.id !== project.id) throw new Error("The open project has changed.");
        return sealBaselineFromChanges(current, { name, ownerName });
      });
      app.toast("Baseline sealed", "success");
    } catch (error) {
      app.toast(error instanceof Error ? error.message : String(error), "error");
    }
  }
  return <div className="assessment-changes-empty">
    <b>No baseline to compare yet</b>
    <p>{BASELINE_EXPLANATION} Seal one now, then every later edit shows up here.</p>
    {access.kind === "denied" ? <>
      <p role="status">{access.reason} Switch to a role that can seal baselines in Governance.</p>
      <Button variant="subtle" onClick={() => app.setView("governance")}>Open Governance</Button>
    </> : <div className="governance-form">
      <Field label="Baseline name"><TextInput value={name} onChange={(event) => setName(event.target.value)} /></Field>
      {needsOwner && <Field label="Your name" hint="Sets you up as the local project owner, who is allowed to seal baselines.">
        <TextInput value={ownerName} onChange={(event) => setOwnerName(event.target.value)} placeholder="Name or accountable team" /></Field>}
      <Button variant="primary" disabled={!canSeal} onClick={seal}>Seal a baseline</Button>
    </div>}
  </div>;
}

export function AssessmentChanges({ project, method, onOpen, resume, initialCheckpointId }: {
  project: Project; method: FeasibilityMethod; resume?: ComparisonPosition; initialCheckpointId?: string;
  onOpen: (target: SearchHit, origin: ComparisonPosition) => void;
}) {
  const app = useApp();
  const baselines = useMemo(() => [...(project.governance?.baselines ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [project.governance?.baselines]);
  const [baselineId, setBaselineId] = useState(resume?.baselineId ?? initialCheckpointId ?? "");
  const [onlyDecisions, setOnlyDecisions] = useState(resume?.onlyDecisions ?? false);
  const [query, setQuery] = useState(resume?.query ?? "");
  const baseline = baselines.find((entry) => entry.id === baselineId) ?? baselines[0];
  const result = useMemo(() => baseline ? compareAssessmentBaseline(project, baseline) : null, [project, baseline]);
  const registerRows = useMemo(() => new Map(buildRiskRegister(project, method).map((row) => [row.target.id, row])), [project, method]);
  const changes = result?.changes ?? [];
  const decisions = changes.filter((change) => change.decisionNeedsReview).length;
  const visible = useMemo(() => filterAssessmentChanges(result?.changes ?? [], query, onlyDecisions), [result, query, onlyDecisions]);
  const comparisonExport = { projectName: project.name, baseline, matching: visible, total: changes.length, query, onlyDecisions };
  const pages = useRegisterPage(visible.length, () => {
    if (!resume) return 0;
    const index = visible.findIndex(change => change.id === resume.changeId);
    return index < 0 ? resume.index : index;
  });
  const openLifecycleChanges = project.continuousAssurance?.changeImpacts.filter((change) => change.status !== "implemented" && change.status !== "approved") ?? [];

  const panelRef = useRef<HTMLElement>(null);
  const decisionFilter = useRef<HTMLInputElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [expandedIds, setExpandedIds] = useState(() => new Set(resume?.expandedIds));
  function changeQuery(value: string) {
    setQuery(value);
    pages.setPage(1);
  }
  function filterDecisions(checked: boolean) {
    setOnlyDecisions(checked);
    pages.setPage(1);
  }
  function toggleFields(id: string, open: boolean) {
    setExpandedIds(previous => {
      if (previous.has(id) === open) return previous;
      const next = new Set(previous);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });
  }
  useLayoutEffect(() => {
    if (!panelRef.current) return;
    if (!resume) {
      if (initialCheckpointId) (search.current ?? panelRef.current.querySelector<HTMLSelectElement>("select"))?.focus();
      return;
    }
    const cards = Array.from(panelRef.current.querySelectorAll<HTMLElement>("[data-change-id]"));
    const source = cards.find(card => card.dataset.changeId === resume.changeId)
      ?? cards.find(card => Number(card.dataset.changeIndex) >= resume.index) ?? cards[cards.length - 1];
    const action = source?.querySelector<HTMLButtonElement>(resume.sourceAction === "decision" ? ".change-decision-action" : ".change-record-action");
    (action ?? source?.querySelector<HTMLElement>("button, summary") ?? (resume.query ? search.current : null) ?? panelRef.current.querySelector<HTMLSelectElement>("select"))?.focus();
  }, [resume, initialCheckpointId]);

  function openSource(target: SearchHit, changeId: string, index: number, sourceAction: ComparisonPosition["sourceAction"]) {
    if (!baseline || !panelRef.current) return;
    // Capture the native state too if the latest details toggle has not dispatched yet.
    const expanded = new Set(expandedIds);
    for (const element of panelRef.current.querySelectorAll<HTMLDetailsElement>("details")) {
      const id = element.closest<HTMLElement>("[data-change-id]")!.dataset.changeId!;
      if (element.open) expanded.add(id);
      else expanded.delete(id);
    }
    onOpen(target, { action: "comparison", projectId: project.id, baselineId: baseline.id, onlyDecisions, query, changeId, index, sourceAction, expandedIds: [...expanded] });
  }

  return <section ref={panelRef} className="assessment-changes" aria-labelledby="assessment-changes-heading">
    <div className="assessment-changes-heading"><div><h3 id="assessment-changes-heading">Changes since baseline</h3><p>Compare the current assessment with a baseline: a fixed, tamper-evident copy that can't be edited or deleted.</p></div><Button variant="ghost" size="sm" onClick={() => app.setView("governance")}>Manage baselines</Button></div>
    {!baseline ? <SealBaselineForm project={project} /> : <>
      <div className="assessment-changes-controls">
        <label><span>Compare with</span><Select aria-label="Comparison baseline" value={baseline.id} onChange={event => { setExpandedIds(new Set()); pages.setPage(1); setBaselineId(event.target.value); }} options={baselines.map((entry) => ({ value: entry.id, label: `${entry.name} · ${formatDate(entry.createdAt)}` }))} /></label>
        <label className="assessment-changes-check"><input ref={decisionFilter} type="checkbox" checked={onlyDecisions} onChange={event => filterDecisions(event.target.checked)} />Decisions to revisit ({decisions})</label>
      </div>
      {!result?.valid ? <div role="alert" className="assessment-changes-empty"><b>This baseline cannot be verified</b><p>Its stored digest or project identity does not match. Choose another baseline or inspect its history in Governance.</p></div> : <>
        <div className="register-summary" aria-label="Changes overview">
          <div><b>{changes.filter((change) => change.state === "added").length}</b><span>Added records</span></div>
          <div><b>{changes.filter((change) => change.state === "changed").length}</b><span>Changed records</span></div>
          <div><b>{changes.filter((change) => change.state === "removed").length}</b><span>Removed records</span></div>
          <div><b>{decisions}</b><span>Decisions to revisit</span></div>
        </div>
        <div className="register-toolbar">
          <div className="register-search"><IconSearch size={16} /><input ref={search} className="input" type="search"
          aria-label="Search baseline changes" placeholder="Record reference, title, field, or value…" value={query}
          onChange={event => changeQuery(event.target.value)} /></div>
          <RegisterExportButtons name="Baseline changes" projectName={project.name} hasRows={visible.length > 0}
            csv={() => baselineChangesCsv(comparisonExport)} xlsx={() => baselineChangesXlsx(comparisonExport)} />
        </div>
        <p className="register-result-note" role="status">{visible.length} of {changes.length} changed records · {baseline.name}</p>
        <RegisterPages pages={pages} label="Change page" />
        <div className="assessment-change-list" key={baseline.id}>
          {visible.slice(pages.start, pages.end).map((change, offset) => {
            const target = change.target;
            const row = target && registerRows.get(target.id);
            const repairAssessment = change.decisionNeedsReview && row?.risk === null;
            return <article className="assessment-change" key={change.id} data-change-id={change.id} data-change-index={pages.start + offset}>
              <div className="assessment-change-copy"><div className="row row-wrap gap-8"><Pill tone={change.state === "removed" ? "warn" : "default"}>{change.state === "added" ? "Added" : change.state === "removed" ? "Removed" : "Changed"}</Pill>{change.decisionNeedsReview && <Pill tone="warn">Decision may be stale</Pill>}</div><b><RecordRef value={change.ref} /> {change.label}</b><small>{change.context}</small><p>{change.state === "added" ? "New assessment record since this baseline." : change.state === "removed" ? "Present in the baseline; no longer in the current analysis." : `${change.fields.join(" · ")} changed.`}</p>{change.decisionNeedsReview && <small>The recorded decision is unchanged while its supporting assessment changed.</small>}</div>
              {target && <div className="assessment-change-actions">
                <Button className="change-record-action" variant="subtle" size="sm" ariaLabel={`${repairAssessment ? "Complete assessment for" : "Open changed record"} ${change.label}`}
                  onClick={() => openSource({ ...target, intent: row?.status === "assessment" ? "assessment" : "inspect" }, change.id, pages.start + offset, "record")}>{repairAssessment ? "Complete assessment" : "Open record"}</Button>
                {change.decisionNeedsReview && row?.risk != null && <Button className="change-decision-action" variant="accent" size="sm" ariaLabel={`Review changed decision for ${change.label}`}
                  onClick={() => openSource({ ...target, intent: "treatment" }, change.id, pages.start + offset, "decision")}>Review decision</Button>}
              </div>}
              {change.details.length > 0 && <details className="assessment-change-details" open={expandedIds.has(change.id)}
                onToggle={event => toggleFields(change.id, event.currentTarget.open)}>
                <summary aria-label={`View ${change.details.length} field comparisons for ${change.label}`}>View {change.details.length} field{change.details.length === 1 ? "" : "s"}</summary>
                {expandedIds.has(change.id) && <div className="assessment-change-diff-wrap" role="region" aria-label={`Field comparison for ${change.label}`} tabIndex={0}>
                  <table className="table assessment-change-diff">
                    <caption className="sr-only">{change.label}: {baseline.name} compared with the current analysis</caption>
                    <thead><tr><th scope="col">Field</th><th scope="col">Baseline</th><th scope="col">Current</th></tr></thead>
                    <tbody>{change.details.map((detail, index) => <tr key={`${detail.group}/${detail.field}/${index}`}>
                      <th scope="row"><small>{detail.group}</small><span>{detail.field}</span></th>
                      <td><div className="assessment-change-value">{detail.before}</div></td>
                      <td><div className="assessment-change-value">{detail.after}</div></td>
                    </tr>)}</tbody>
                  </table>
                </div>}
              </details>}
            </article>;
          })}
          {!visible.length && query.trim() && <div className="assessment-changes-empty"><b>No matching changes</b>
            <Button variant="ghost" size="sm" onClick={() => { changeQuery(""); search.current?.focus(); }}>Clear search</Button></div>}
          {!visible.length && !query.trim() && <div className="assessment-changes-empty"><b>{onlyDecisions ? "No unchanged decisions flagged for review" : "No assessment changes since this baseline"}</b><p>{onlyDecisions ? "This comparison does not establish that decisions are approved or effective." : "Scope, threats, paths, damage evidence, linked architecture and treatment records match."}</p>{onlyDecisions && <Button variant="ghost" size="sm" onClick={() => { filterDecisions(false); decisionFilter.current?.focus(); }}>Show all changes</Button>}</div>}
        </div>
        <RegisterPages pages={pages} label="Change page" footer />
        <p className="register-footnote">Comparison follows assessment records and their supporting evidence. Save times, diagram positions and report workflow edits are excluded. A changed decision still requires engineering review; this view does not approve it.</p>
      </>}
    </>}
    {openLifecycleChanges.length > 0 && <div className="assessment-changes-lifecycle"><span>{openLifecycleChanges.length} lifecycle change assessment{openLifecycleChanges.length === 1 ? " is" : "s are"} also awaiting action.</span><Button variant="ghost" size="sm" onClick={() => { const change = openLifecycleChanges[0]; app.setPendingSelection({ kind: "changeImpact", id: change.id, label: change.title, context: project.name, view: "continuousAssurance" }); app.setView("continuousAssurance"); }}>Open lifecycle changes</Button></div>}
  </section>;
}
