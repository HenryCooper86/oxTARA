import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useApp, persistenceErrorMessage } from "../../lib/store";
import { buildRiskRegister, filterRiskRegister, riskRegisterCsv, riskRegisterXlsx, REGISTER_STATUS_LABELS, type RegisterFilter, type RegisterRiskFilter, type RegisterReviewPosition, type RegisterImportReview } from "../../lib/risk-register";
import { RISK_NAMES } from "../../lib/engine";
import { RegisterExportButtons } from "./RegisterExportButtons";
import { pickBinaryFile } from "../../lib/file-exchange";
import { parseCsv } from "../../lib/csv";
import { readWorkbookSheets, type WorkbookSheet } from "../../lib/xlsx-reader";
import { RegisterImportDialog } from "./RegisterImportDialog";
import { ReviewResponsePanel } from "./ReviewResponsePanel";
import { IconUpload } from "../icons";
import { collectItemSearchHits, type SearchHit } from "../../lib/search";
import type { FeasibilityMethod, Project } from "../../lib/types";
import { Button, Pill, RecordRef, RiskPill, Select } from "../ui";
import { AssessmentChanges, type ComparisonPosition } from "./AssessmentChanges";
import type { ControlReviewPosition } from "../../lib/controls-register";
import { ControlsRegister } from "./ControlsRegister";
import { IconBrain, IconSearch } from "../icons";
import { buildProjectReview, draftProjectReviewNarrative, REVIEW_KIND_LABELS, type ReviewFinding, type ReviewNarrativeDraft } from "../../lib/project-review";

type ReviewResponseOrigin = { action: "reviewResponse"; projectId: string; pathId: string };
interface ReviewDraftPosition {
  action: "reviewDraft";
  projectId: string;
  kind: ReviewFinding["kind"];
  recordId: string;
  index: number;
  summary?: { findingsKey: string; draft: ReviewNarrativeDraft };
}
type SourceListFocus = { mode: "changes"; origin?: ComparisonPosition } | { mode: "review"; origin?: ReviewDraftPosition };
export type RegisterFocus = { mode: "register"; filter?: RegisterFilter; resume?: RegisterReviewPosition }
  | { mode: "response"; origin?: ReviewResponseOrigin }
  | { mode: "controls"; id?: string; origin?: ControlReviewPosition; parent?: SourceListFocus }
  | SourceListFocus;

const PAGE_SIZE = 100;

function useRegisterPage(total: number, initialIndex: () => number) {
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const [requested, setPage] = useState(() => Math.floor(Math.max(0, initialIndex()) / PAGE_SIZE) + 1);
  const page = Math.min(requested, pageCount);
  const start = (page - 1) * PAGE_SIZE;
  const selector = useRef<HTMLSelectElement>(null);
  return { page, pageCount, start, end: Math.min(total, start + PAGE_SIZE), total, setPage, selector };
}

function RegisterPages({ pages, label, footer }: {
  pages: ReturnType<typeof useRegisterPage>; label: "Assessment page" | "Finding page"; footer?: boolean;
}) {
  if (pages.pageCount <= 1) return null;
  const { page, pageCount, start, end, total, selector, setPage } = pages;
  function step(next: number) {
    setPage(next);
    selector.current?.focus();
  }
  if (footer) return <div className="register-pages" role="group" aria-label={label + " navigation"}>
    <Button variant="subtle" size="sm" disabled={page === 1} onClick={() => step(page - 1)}>Previous page</Button>
    <Button variant="subtle" size="sm" disabled={page === pageCount} onClick={() => step(page + 1)}>Next page</Button>
  </div>;
  return <div className="register-pages">
    <label>{label} <select ref={selector} className="input select" aria-label={label}
      value={page} onChange={event => setPage(Number(event.target.value))}>
      {Array.from({ length: pageCount }, (_, i) => <option key={i} value={i + 1}>{i + 1} of {pageCount}</option>)}
    </select></label>
    <span role="status">{label === "Assessment page" ? "Rows" : "Findings"} {start + 1}–{end} of {total}</span>
  </div>;
}

export function RiskRegister({ project, method, onOpen, onTreat, focus, lastImport, onImportReview, onReturnToList }: {
  project: Project; method: FeasibilityMethod; onOpen: (target: SearchHit, origin?: RegisterReviewPosition | ReviewResponseOrigin | ControlReviewPosition | ComparisonPosition | ReviewDraftPosition) => void;
  onReturnToList: (list: SourceListFocus) => void;
  lastImport?: RegisterImportReview;
  onImportReview: (review: RegisterImportReview) => void;
  onTreat?: (target: SearchHit, origin: RegisterReviewPosition) => void;
  /** A control search target or the position from which a review started. */
  focus?: RegisterFocus;
}) {
  const app = useApp();
  const [mode, setMode] = useState<RegisterFocus["mode"]>(focus?.mode ?? "register");
  // `focus` only changes reference when TARAView.tsx applies a fresh selection (never on
  // its own pendingSelection-clearing echo), so this needs no echo guard of its own -- same
  // reasoning as every other Tier-1 consuming effect in this codebase.
  useEffect(() => { if (focus) setMode(focus.mode); }, [focus]);
  const resume = focus?.mode === "register" && focus.resume?.projectId === project.id ? focus.resume : undefined;
  const registerRef = useRef<HTMLElement>(null);
  const parentList = focus?.mode === "controls" ? focus.parent : undefined;
  const responsePath = focus?.mode === "response" && focus.origin?.projectId === project.id ? focus.origin.pathId : undefined;
  useEffect(() => {
    const panel = registerRef.current?.querySelector(".review-response");
    if (!responsePath || !panel) return;
    const row = Array.from(panel.querySelectorAll<HTMLElement>("[data-response-path]"))
      .find((entry) => entry.dataset.responsePath === responsePath);
    (row?.querySelector<HTMLButtonElement>("button") ?? panel.querySelector<HTMLButtonElement>("button"))?.focus();
  }, [responsePath]);
  const [query, setQuery] = useState(resume?.query ?? "");
  const [filter, setFilter] = useState<RegisterFilter>(resume?.filter ?? (focus?.mode === "register" ? focus.filter : undefined) ?? "all");
  const [riskFilter, setRiskFilter] = useState<RegisterRiskFilter>(resume?.riskFilter ?? "all");
  const [needsRationale, setNeedsRationale] = useState(resume?.needsRationale ?? false);
  const importedIds = lastImport?.recordIds;
  const importedRecords = useMemo(() => {
    if (!importedIds?.length) return [];
    const hits = new Map(collectItemSearchHits(project).map(hit => [hit.id, hit]));
    return importedIds.flatMap(id => hits.get(id) ?? []);
  }, [importedIds, project]);
  const selectedImport = importedRecords.find(hit => hit.id === lastImport?.selectedId) ?? importedRecords[0];
  const rows = useMemo(() => buildRiskRegister(project, method), [project, method]);
  const visible = useMemo(() => filterRiskRegister(rows, query, filter, riskFilter, needsRationale), [rows, query, filter, riskFilter, needsRationale]);
  const pages = useRegisterPage(visible.length, () => {
    if (!resume) return 0;
    const index = resume.action === "imported" ? -1 : visible.findIndex(row => row.id === resume.rowId);
    return index < 0 ? resume.rowIndex : index;
  });
  useEffect(() => {
    if (!resume || !registerRef.current) return;
    const action = resume.action;
    if (action === "imported") {
      const target = registerRef.current.querySelector<HTMLButtonElement>(".open-imported-record")
        ?? registerRef.current.querySelector<HTMLInputElement>('input[type="search"]');
      target?.focus();
      return;
    }
    const rows = Array.from(registerRef.current.querySelectorAll<HTMLTableRowElement>("tr[data-review-row]"));
    const row = rows.find((entry) => entry.dataset.reviewRow === resume.rowId)
      ?? rows.find(entry => Number(entry.dataset.rowIndex) >= resume.rowIndex) ?? rows[rows.length - 1];
    const target = (typeof action === "object"
      ? Array.from(row?.querySelectorAll<HTMLButtonElement>("button[data-rationale-id]") ?? []).find((button) => button.dataset.rationaleId === action.rationaleId)
      : row?.querySelector<HTMLButtonElement>(action === "decision" ? ".register-treatment-action" : ".register-record"))
      ?? row?.querySelector<HTMLButtonElement>(".register-record")
      ?? registerRef.current.querySelector<HTMLInputElement>('input[type="search"]');
    target?.focus();
  }, [resume]);
  function reviewPosition(rowId: string, rowIndex: number, action: RegisterReviewPosition["action"]): RegisterReviewPosition {
    return { projectId: project.id, query, filter, riskFilter, needsRationale, rowId, rowIndex, action };
  }
  function clearFilters() {
    pages.setPage(1);
    setQuery("");
    setFilter("all");
    setRiskFilter("all");
    setNeedsRationale(false);
    registerRef.current?.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
  }
  const counts = rows.reduce((result, row) => { result[row.status]++; return result; }, { assessment: 0, treatment: 0, recorded: 0, acceptable: 0 });

  const [importFile, setImportFile] = useState<{ name: string; sheets: WorkbookSheet[] } | null>(null);
  const [importError, setImportError] = useState("");
  const importRequest = useRef(0);
  // A read can finish after another file was picked or the engineer left this tab.
  useLayoutEffect(() => () => { importRequest.current++; }, [mode]);
  const pickImport = async () => {
    const request = ++importRequest.current;
    setImportError("");
    try {
      const picked = await pickBinaryFile("Risk register (CSV or Excel)", ["csv", "xlsx"]);
      if (!picked || request !== importRequest.current) return;
      const sheets = picked.name.toLowerCase().endsWith(".csv")
        ? [{ name: picked.name, grid: parseCsv(new TextDecoder().decode(picked.bytes)) }]
        : readWorkbookSheets(picked.bytes);
      setImportFile({ name: picked.name, sheets });
    } catch (error) {
      if (request === importRequest.current) setImportError(persistenceErrorMessage("Could not read the register file", error));
    }
  };

  return (
    <section ref={registerRef} className="risk-register" aria-labelledby="risk-register-heading">
      <header className="risk-register-heading">
        <div><span className="section-kicker">Across this analysis</span><h2 id="risk-register-heading">Risk register</h2><p>Review attack paths across every asset. Open a record to inspect its evidence.</p></div>
        {mode === "register" && (
          <>
            <Button variant="ghost" size="sm" icon={<IconUpload size={15} />} onClick={() => void pickImport()}>Import rows…</Button>
            <RegisterExportButtons register="Risk" projectName={project.name} hasRows={visible.length > 0}
              csv={() => riskRegisterCsv(visible)} xlsx={() => riskRegisterXlsx(visible)} />
          </>
        )}
      </header>
      <div className="register-view-switch" role="group" aria-label="Risk register view">
        <button type="button" aria-pressed={mode === "register"} onClick={() => setMode("register")}>All assessments</button>
        <button type="button" aria-pressed={mode === "changes"} onClick={() => setMode("changes")}>Changes since baseline</button>
        <button type="button" aria-pressed={mode === "controls"} onClick={() => setMode("controls")}>Controls</button>
        <button type="button" aria-pressed={mode === "review"} onClick={() => setMode("review")}>Review draft</button>
        <button type="button" aria-pressed={mode === "response"} onClick={() => setMode("response")}>Review response</button>
      </div>
      {mode === "controls" && parentList && <div><Button variant="subtle" size="sm"
        onClick={() => onReturnToList(parentList)}>{parentList.mode === "changes" ? "Back to comparison" : "Back to review draft"}</Button></div>}
      {mode === "register" && importError && <p className="register-import-error" role="alert">{importError} Choose Import rows… to try again.</p>}
      {mode === "response" ? <ReviewResponsePanel project={project}
        onOpen={(target) => onOpen(target, { action: "reviewResponse", projectId: project.id, pathId: target.id })} />
        : mode === "changes" ? <AssessmentChanges project={project} method={method} onOpen={onOpen} resume={focus?.mode === "changes" ? focus.origin : parentList?.mode === "changes" ? parentList.origin : undefined} />
        : mode === "controls" ? <ControlsRegister project={project} method={method} onOpen={onOpen} focus={focus?.mode === "controls" ? focus : undefined} />
        : mode === "review" ? <ReviewDraftPanel project={project} method={method} onOpen={onOpen} resume={focus?.mode === "review" ? focus.origin : parentList?.mode === "review" ? parentList.origin : undefined} /> : <>
      <div className="register-summary" aria-label="Register overview">
        <div><b>{rows.length}</b><span>Assessment rows</span></div>
        <div><b>{counts.assessment}</b><span>Need assessment</span></div>
        <div><b>{counts.treatment}</b><span>Need a decision</span></div>
        <div><b>{counts.recorded}</b><span>Decisions recorded</span></div>
      </div>
      {lastImport && selectedImport && <div className="register-import-followup">
        <label>New records from {lastImport.fileName}
          <Select value={selectedImport.id}
            options={importedRecords.map(hit => ({ value: hit.id, label: [hit.ref, hit.label].filter(Boolean).join(" · ") }))}
            onChange={event => onImportReview({ ...lastImport, selectedId: event.target.value })} />
        </label>
        <Button variant="subtle" size="sm" className="open-imported-record" onClick={() => {
          const incomplete = rows.some(row => row.target.id === selectedImport.id && row.status === "assessment");
          onOpen({ ...selectedImport, intent: incomplete ? "assessment" : "inspect" }, reviewPosition(selectedImport.id, pages.start, "imported"));
        }}>Open imported record</Button>
      </div>}
      <div className="register-toolbar">
        <div className="register-search"><IconSearch size={16} /><input type="search" className="input" aria-label="Search risk register" placeholder="Find an asset, threat, attack path, or ID…" value={query} onChange={(event) => { pages.setPage(1); setQuery(event.target.value); }} /></div>
        <Select aria-label="Filter initial risk" value={riskFilter} onChange={(event) => { pages.setPage(1); setRiskFilter(event.target.value as RegisterRiskFilter); }} options={[{ value: "all", label: "All risk levels" }, { value: "unassessed", label: "Unassessed" }, ...Object.entries(RISK_NAMES).reverse().map(([value, label]) => ({ value, label }))]} />
        <Select aria-label="Filter risk register" value={filter} onChange={(event) => { pages.setPage(1); setFilter(event.target.value as RegisterFilter); }} options={[{ value: "all", label: "All review states" }, ...Object.entries(REGISTER_STATUS_LABELS).map(([value, label]) => ({ value, label })), { value: "residual-review", label: "Recorded decision without residual result" }, { value: "residual-above", label: "Residual risk above threshold" }]} />
        <label className="register-check"><input type="checkbox" checked={needsRationale} onChange={(event) => { pages.setPage(1); setNeedsRationale(event.target.checked); }} />Needs rationale ({rows.filter((row) => row.rationaleGaps.length > 0).length})</label>
        {(query || filter !== "all" || riskFilter !== "all" || needsRationale) && <Button variant="subtle" size="sm" onClick={clearFilters}>Clear filters</Button>}
      </div>
      <div className="register-result-note"><span role="status">{visible.length} of {rows.length} rows</span><span>Feasibility: {method === "max" ? "maximum" : "average"} · {filter === "residual-above" ? "Residual risk, highest first" : "Initial risk, highest first within each review state"}</span></div>
      <RegisterPages pages={pages} label="Assessment page" />
      <div className="table-wrap register-table-wrap" tabIndex={0} role="region" aria-label="Risk register results">
        <table className="table register-table">
          <caption className="sr-only">Attack-path risks and assessment gaps across {project.name}</caption>
          <thead><tr><th scope="col">Threat / attack path</th><th scope="col">Asset / boundary</th><th scope="col">Initial</th><th scope="col">Residual</th><th scope="col">Review state</th></tr></thead>
          <tbody>
            {visible.slice(pages.start, pages.end).map((row, index) => (
              <tr key={row.id} data-review-row={row.id} data-row-index={pages.start + index}>
                <td><button className="table-row-action register-record" onClick={() => onOpen(row.target, reviewPosition(row.id, pages.start + index, "record"))} aria-label={`Open ${row.ref ? row.ref + " " : ""}${row.target.kind === "threat" ? row.threat : row.path} for ${row.asset}`}><b><RecordRef value={row.threatRef} /> {row.threat}</b><span><RecordRef value={row.target.kind === "attackPath" ? row.ref : undefined} /> {row.path}</span></button><small>{row.stride}</small></td>
                <td><b>{row.asset}</b><small>{row.item}</small></td>
                <td title={row.impactBasis}>{row.risk === null ? <Pill tone="warn">Unassessed</Pill> : <RiskPill value={row.risk} />}{row.rationaleGaps.length > 0 && <small className="register-gap">Missing {row.rationaleGaps.join(" and ")} rationale</small>}
                  {needsRationale && (row.rationaleGaps.includes("feasibility") ? [row.target, ...row.missingImpactSources] : row.missingImpactSources).map((source) => (
                    <button key={source.id} type="button" className="table-row-action" data-rationale-id={source.id}
                      aria-label={`Edit ${source.kind === "damage" ? "impact" : "feasibility"} rationale for ${[source.ref, source.label].filter(Boolean).join(" ")}`}
                      onClick={() => onOpen(source, reviewPosition(row.id, pages.start + index, { rationaleId: source.id }))}>
                      {source.kind === "damage" ? <>Edit <RecordRef value={source.ref} /> {source.label}</> : "Edit feasibility rationale"}
                    </button>
                  ))}
                </td>
                <td>{row.residual === null ? <span className="muted small">{row.residualNote}</span> : <RiskPill value={row.residual} />}</td>
                <td><Pill tone={row.status === "assessment" || row.status === "treatment" ? "warn" : "default"}>{REGISTER_STATUS_LABELS[row.status]}</Pill><small>{row.assessmentGap ?? row.decision}</small>
                  {row.decisionAction && <Button variant="ghost" size="sm" className="register-treatment-action" ariaLabel={`${row.decisionAction} for ${row.path}`} onClick={() => {
                    if (onTreat) {
                      onTreat(row.target, reviewPosition(row.id, pages.start + index, "decision"));
                      return;
                    }
                    app.setPendingSelection({ ...row.target, view: "assurance" });
                    app.setView("assurance");
                  }}>{row.decisionAction}</Button>}
                </td>
              </tr>
            ))}
            {!visible.length && <tr className="table-empty-row"><td colSpan={5}><b>{rows.length ? "No matching assessment rows" : "No threats recorded yet"}</b><p>{rows.length ? "Try another search or review state." : "Add threat scenarios to an asset to build your risk register. Threats without paths will appear as unassessed."}</p></td></tr>}
          </tbody>
        </table>
      </div>
      <RegisterPages pages={pages} label="Assessment page" footer />
      <p className="register-footnote">One row per attack path; threats without paths remain visible. “Decision recorded” means an option and rationale exist, not that the residual risk is accepted. Residual risk appears only when explicit ratings are recorded.</p>
      </>}
      {importFile && <RegisterImportDialog fileName={importFile.name} sheets={importFile.sheets} project={project}
        onImported={recordIds => onImportReview({ projectId: project.id, fileName: importFile.name, recordIds, selectedId: recordIds[0] })}
        onClose={() => setImportFile(null)} />}
    </section>
  );
}


const reviewActions: Record<ReviewFinding["kind"], string> = {
  residualAboveThreshold: "Review decision", incompleteImpact: "Rate impact", unassessedThreat: "Complete assessment", missingRationale: "Edit rationale",
  undecidedTreatment: "Record decision", staleDecision: "Review decision", controlEvidence: "Review control",
};

/** The whole-project review agenda: deterministic findings + an optional AI summary. */
function ReviewDraftPanel({ project, method, onOpen, resume }: {
  project: Project; method: FeasibilityMethod; resume?: ReviewDraftPosition; onOpen: (target: SearchHit, origin: ReviewDraftPosition) => void;
}) {
  const app = useApp();
  const review = useMemo(() => buildProjectReview(project, method), [project, method]);
  const findingsKey = useMemo(() => JSON.stringify([project.id, project.name, review]), [project.id, project.name, review]);
  const [summary, setSummary] = useState<ReviewDraftPosition["summary"]>(resume?.summary);
  const narrative = summary?.findingsKey === findingsKey ? summary.draft : null;
  const [drafting, setDrafting] = useState(false);
  const pages = useRegisterPage(review.findings.length, () => {
    if (!resume) return 0;
    const index = review.findings.findIndex(finding => finding.kind === resume.kind && finding.target.id === resume.recordId);
    return index < 0 ? resume.index : index;
  });
  const panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!resume || !panel.current) return;
    const rows = Array.from(panel.current.querySelectorAll<HTMLElement>("[data-finding-kind]"));
    const source = rows.find(row => row.dataset.findingKind === resume.kind && row.dataset.recordId === resume.recordId)
      ?? rows.find(row => Number(row.dataset.rowIndex) >= resume.index) ?? rows[rows.length - 1];
    (source?.querySelector("button") ?? panel.current).focus();
  }, [resume]);

  const draft = async () => {
    if (drafting) return;
    setDrafting(true);
    try {
      const result = await draftProjectReviewNarrative(app.settings, project, method, `review-${project.id}-${review.findings.length}`);
      setSummary({ findingsKey, draft: result });
    } catch (error) {
      app.toast(persistenceErrorMessage("Review draft failed", error), "error");
    } finally {
      setDrafting(false);
    }
  };

  return (
    <section ref={panel} tabIndex={-1} className="review-draft" aria-label="Review draft">
      <div className="register-summary" aria-label="Review overview">
        <div><b>{review.counts.high}</b><span>High — judgement needed</span></div>
        <div><b>{review.counts.medium}</b><span>Advisories</span></div>
        <div><b>{review.counts.low}</b><span>Missing rationale</span></div>
        {review.staleBaselineName && <div><b>{review.findings.filter((finding) => finding.kind === "staleDecision").length}</b><span>Since “{review.staleBaselineName}”</span></div>}
      </div>
      <div className="review-draft-narrative">
        {narrative ? (
          <div>
            <p>{narrative.content}</p>
            <small>{narrative.source === "model" ? `Summary drafted by ${narrative.provider.providerName} · ${narrative.provider.model}` : "Built-in summary"} · advisory only, inserts nothing</small>
          </div>
        ) : (
          <p className="review-draft-hint">Draft a prioritized summary paragraph from these findings — built-in intelligence works offline; a configured model writes the prose.</p>
        )}
        <Button variant="subtle" size="sm" icon={<IconBrain size={15} />} disabled={drafting || !review.findings.length} onClick={() => void draft()}>
          {drafting ? "Drafting…" : "Draft review summary"}
        </Button>
      </div>
      <RegisterPages pages={pages} label="Finding page" />
      {review.findings.length ? (
        <div className="review-draft-list">
          {review.findings.slice(pages.start, pages.end).map((finding, index) => {
            const action = finding.target.intent === "assessment" ? "Complete assessment" : reviewActions[finding.kind];
            return <article className="review-draft-row" key={`${finding.kind}-${finding.target.id}`} data-finding-kind={finding.kind} data-record-id={finding.target.id} data-row-index={pages.start + index}>
              <Pill tone={finding.severity === "high" ? "danger" : finding.severity === "medium" ? "warn" : "default"}>{finding.severity === "high" ? "High" : finding.severity === "medium" ? "Advisory" : "Rationale"}</Pill>
              <div>
                <b>{finding.title}</b>
                <small>{REVIEW_KIND_LABELS[finding.kind]}{finding.risk !== null ? ` · initial risk ${finding.risk}` : ""}</small>
                <p>{finding.detail}</p>
              </div>
              <Button variant="ghost" size="sm"
                ariaLabel={`${action} for ${finding.title}`}
                onClick={() => onOpen(finding.target, { action: "reviewDraft", projectId: project.id, kind: finding.kind,
                  recordId: finding.target.id, index: pages.start + index, summary: narrative ? summary : undefined })}>{action}</Button>
            </article>;
          })}
        </div>
      ) : (
        <div className="review-draft-empty"><b>No judgement items open</b><p>New findings appear here as you add or change assessment records.</p></div>
      )}
      <RegisterPages pages={pages} label="Finding page" footer />
    </section>
  );
}
