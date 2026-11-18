import { useEffect, useMemo, useRef, useState } from "react";
import { useApp, persistenceErrorMessage } from "../../lib/store";
import { buildRiskRegister, filterRiskRegister, riskRegisterCsv, riskRegisterXlsx, REGISTER_STATUS_LABELS, type RegisterFilter, type RegisterRiskFilter, type RegisterReviewPosition, type RiskRegisterRow } from "../../lib/risk-register";
import { RISK_NAMES } from "../../lib/engine";
import { slugify } from "../../lib/download";
import { pickBinaryFile, saveBinaryFile, saveTextFile } from "../../lib/file-exchange";
import { parseCsv } from "../../lib/csv";
import { readWorkbookSheets, type WorkbookSheet } from "../../lib/xlsx-reader";
import { RegisterImportDialog } from "./RegisterImportDialog";
import { ReviewResponsePanel } from "./ReviewResponsePanel";
import { IconUpload } from "../icons";
import type { SearchHit } from "../../lib/search";
import type { FeasibilityMethod, Project } from "../../lib/types";
import { Button, Pill, RecordRef, RiskPill, Select } from "../ui";
import { AssessmentChanges } from "./AssessmentChanges";
import { ControlsRegister } from "./ControlsRegister";
import { IconBrain, IconDownload, IconSearch } from "../icons";
import { buildProjectReview, draftProjectReviewNarrative, REVIEW_KIND_LABELS, type ReviewNarrativeDraft } from "../../lib/project-review";

type ReviewResponseOrigin = { action: "reviewResponse"; projectId: string; pathId: string };
export type RegisterFocus = { mode: "register"; resume?: RegisterReviewPosition }
  | { mode: "response"; origin?: ReviewResponseOrigin } | { mode: "changes" | "controls" | "review"; id?: string };

export function RiskRegister({ project, method, onOpen, onTreat, focus }: {
  project: Project; method: FeasibilityMethod; onOpen: (target: SearchHit, origin?: RegisterReviewPosition | ReviewResponseOrigin) => void;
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
  const responsePath = focus?.mode === "response" && focus.origin?.projectId === project.id ? focus.origin.pathId : undefined;
  useEffect(() => {
    const panel = registerRef.current?.querySelector(".review-response");
    if (!responsePath || !panel) return;
    const row = Array.from(panel.querySelectorAll<HTMLElement>("[data-response-path]"))
      .find((entry) => entry.dataset.responsePath === responsePath);
    (row?.querySelector<HTMLButtonElement>("button") ?? panel.querySelector<HTMLButtonElement>("button"))?.focus();
  }, [responsePath]);
  const [query, setQuery] = useState(resume?.query ?? "");
  const [filter, setFilter] = useState<RegisterFilter>(resume?.filter ?? "all");
  const [riskFilter, setRiskFilter] = useState<RegisterRiskFilter>(resume?.riskFilter ?? "all");
  const [needsRationale, setNeedsRationale] = useState(resume?.needsRationale ?? false);
  const [exporting, setExporting] = useState(false);
  const exportInFlight = useRef(false);
  const rows = useMemo(() => buildRiskRegister(project, method), [project, method]);
  const visible = useMemo(() => filterRiskRegister(rows, query, filter, riskFilter, needsRationale), [rows, query, filter, riskFilter, needsRationale]);
  useEffect(() => {
    if (!resume || !registerRef.current) return;
    const rows = Array.from(registerRef.current.querySelectorAll<HTMLTableRowElement>("tr[data-review-row]"));
    const row = rows.find((entry) => entry.dataset.reviewRow === resume.rowId) ?? rows[Math.min(resume.rowIndex, rows.length - 1)];
    const action = resume.action;
    const target = (typeof action === "object"
      ? Array.from(row?.querySelectorAll<HTMLButtonElement>("button[data-rationale-id]") ?? []).find((button) => button.dataset.rationaleId === action.rationaleId)
      : row?.querySelector<HTMLButtonElement>(action === "decision" ? ".register-treatment-action" : ".register-record"))
      ?? row?.querySelector<HTMLButtonElement>(".register-record")
      ?? registerRef.current.querySelector<HTMLInputElement>('input[type="search"]');
    target?.focus();
  }, [resume]);
  function reviewPosition(row: RiskRegisterRow, rowIndex: number, action: RegisterReviewPosition["action"]): RegisterReviewPosition {
    return { projectId: project.id, query, filter, riskFilter, needsRationale, rowId: row.id, rowIndex, action };
  }
  function clearFilters() {
    setQuery("");
    setFilter("all");
    setRiskFilter("all");
    setNeedsRationale(false);
    registerRef.current?.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
  }
  const counts = rows.reduce((result, row) => { result[row.status]++; return result; }, { assessment: 0, treatment: 0, recorded: 0, acceptable: 0 });

  const [importFile, setImportFile] = useState<{ name: string; sheets: WorkbookSheet[] } | null>(null);
  const pickImport = async () => {
    try {
      const picked = await pickBinaryFile("Risk register (CSV or Excel)", ["csv", "xlsx"]);
      if (!picked) return;
      const sheets = picked.name.toLowerCase().endsWith(".csv")
        ? [{ name: picked.name, grid: parseCsv(new TextDecoder().decode(picked.bytes)) }]
        : readWorkbookSheets(picked.bytes);
      setImportFile({ name: picked.name, sheets });
    } catch (error) {
      app.toast(persistenceErrorMessage("Could not read the file", error), "error");
    }
  };

  const exportCsv = async () => {
    if (exportInFlight.current) return;
    exportInFlight.current = true;
    setExporting(true);
    const filename = `${slugify(project.name)}-risk-register.csv`;
    // Snapshot exactly the displayed rows before opening the asynchronous native dialog.
    const content = "\uFEFF" + riskRegisterCsv(visible);
    try {
      const written = await saveTextFile(filename, content, "csv", "CSV");
      if (written) app.toast("Risk register exported", "success");
    } catch (error) {
      app.toast(persistenceErrorMessage("Risk register export failed", error), "error");
    } finally {
      exportInFlight.current = false;
      setExporting(false);
    }
  };

  // The Excel edition: same visible rows, numeric risk cells, frozen header and autofilter.
  const exportXlsx = async () => {
    if (exportInFlight.current) return;
    exportInFlight.current = true;
    setExporting(true);
    const filename = `${slugify(project.name)}-risk-register.xlsx`;
    // Snapshot exactly the displayed rows before opening the asynchronous native dialog.
    const bytes = riskRegisterXlsx(visible);
    try {
      const written = await saveBinaryFile(filename, bytes, "xlsx", "Excel workbook");
      if (written) app.toast("Risk register exported", "success");
    } catch (error) {
      app.toast(persistenceErrorMessage("Risk register export failed", error), "error");
    } finally {
      exportInFlight.current = false;
      setExporting(false);
    }
  };

  return (
    <section ref={registerRef} className="risk-register" aria-labelledby="risk-register-heading">
      <header className="risk-register-heading">
        <div><span className="section-kicker">Across this analysis</span><h2 id="risk-register-heading">Risk register</h2><p>Review attack paths across every asset. Open a record to inspect its evidence.</p></div>
        {mode === "register" && (
          <>
            <Button variant="ghost" size="sm" icon={<IconUpload size={15} />} onClick={() => void pickImport()}>Import rows…</Button>
            <Button variant="subtle" size="sm" icon={<IconDownload size={15} />} disabled={!visible.length || exporting} onClick={() => void exportXlsx()}>{exporting ? "Exporting…" : "Export visible Excel"}</Button>
            <Button variant="ghost" size="sm" icon={<IconDownload size={15} />} disabled={!visible.length || exporting} onClick={() => void exportCsv()}>CSV</Button>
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
      {mode === "response" ? <ReviewResponsePanel project={project}
        onOpen={(target) => onOpen(target, { action: "reviewResponse", projectId: project.id, pathId: target.id })} />
        : mode === "changes" ? <AssessmentChanges project={project} method={method} onOpen={onOpen} />
        : mode === "controls" ? <ControlsRegister project={project} method={method} onOpen={onOpen} highlightId={focus?.mode === "controls" ? focus.id : undefined} />
        : mode === "review" ? <ReviewDraftPanel project={project} method={method} onOpen={onOpen} /> : <>
      <div className="register-summary" aria-label="Register overview">
        <div><b>{rows.length}</b><span>Assessment rows</span></div>
        <div><b>{counts.assessment}</b><span>Need assessment</span></div>
        <div><b>{counts.treatment}</b><span>Need a decision</span></div>
        <div><b>{counts.recorded}</b><span>Decisions recorded</span></div>
      </div>
      <div className="register-toolbar">
        <div className="register-search"><IconSearch size={16} /><input type="search" className="input" aria-label="Search risk register" placeholder="Find an asset, threat, attack path, or ID…" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
        <Select aria-label="Filter initial risk" value={riskFilter} onChange={(event) => setRiskFilter(event.target.value as RegisterRiskFilter)} options={[{ value: "all", label: "All risk levels" }, { value: "unassessed", label: "Unassessed" }, ...Object.entries(RISK_NAMES).reverse().map(([value, label]) => ({ value, label }))]} />
        <Select aria-label="Filter risk register" value={filter} onChange={(event) => setFilter(event.target.value as RegisterFilter)} options={[{ value: "all", label: "All review states" }, ...Object.entries(REGISTER_STATUS_LABELS).map(([value, label]) => ({ value, label }))]} />
        <label className="register-check"><input type="checkbox" checked={needsRationale} onChange={(event) => setNeedsRationale(event.target.checked)} />Needs rationale ({rows.filter((row) => row.rationaleGaps.length > 0).length})</label>
        {(query || filter !== "all" || riskFilter !== "all" || needsRationale) && <Button variant="subtle" size="sm" onClick={clearFilters}>Clear filters</Button>}
      </div>
      <div className="register-result-note"><span role="status">{visible.length} of {rows.length} rows</span><span>Feasibility: {method === "max" ? "maximum" : "average"} · Initial risk, highest first within each review state</span></div>
      <div className="table-wrap register-table-wrap" tabIndex={0} role="region" aria-label="Risk register results">
        <table className="table register-table">
          <caption className="sr-only">Attack-path risks and assessment gaps across {project.name}</caption>
          <thead><tr><th scope="col">Threat / attack path</th><th scope="col">Asset / boundary</th><th scope="col">Initial</th><th scope="col">Residual</th><th scope="col">Review state</th></tr></thead>
          <tbody>
            {visible.map((row, rowIndex) => (
              <tr key={row.id} data-review-row={row.id}>
                <td><button className="table-row-action register-record" onClick={() => onOpen(row.target, reviewPosition(row, rowIndex, "record"))} aria-label={`Open ${row.ref ? row.ref + " " : ""}${row.target.kind === "threat" ? row.threat : row.path} for ${row.asset}`}><b><RecordRef value={row.threatRef} /> {row.threat}</b><span><RecordRef value={row.target.kind === "attackPath" ? row.ref : undefined} /> {row.path}</span></button><small>{row.stride}</small></td>
                <td><b>{row.asset}</b><small>{row.item}</small></td>
                <td title={row.impactBasis}>{row.risk === null ? <Pill tone="warn">Unassessed</Pill> : <RiskPill value={row.risk} />}{row.rationaleGaps.length > 0 && <small className="register-gap">Missing {row.rationaleGaps.join(" and ")} rationale</small>}
                  {needsRationale && (row.rationaleGaps.includes("feasibility") ? [row.target, ...row.missingImpactSources] : row.missingImpactSources).map((source) => (
                    <button key={source.id} type="button" className="table-row-action" data-rationale-id={source.id}
                      aria-label={`Edit ${source.kind === "damage" ? "impact" : "feasibility"} rationale for ${[source.ref, source.label].filter(Boolean).join(" ")}`}
                      onClick={() => onOpen(source, reviewPosition(row, rowIndex, { rationaleId: source.id }))}>
                      {source.kind === "damage" ? <>Edit <RecordRef value={source.ref} /> {source.label}</> : "Edit feasibility rationale"}
                    </button>
                  ))}
                </td>
                <td>{row.residual === null ? <span className="muted small">{row.residualNote}</span> : <RiskPill value={row.residual} />}</td>
                <td><Pill tone={row.status === "assessment" || row.status === "treatment" ? "warn" : "default"}>{REGISTER_STATUS_LABELS[row.status]}</Pill><small>{row.assessmentGap ?? row.decision}</small>
                  {row.risk !== null && !row.acceptable && <Button variant="ghost" size="sm" className="register-treatment-action" ariaLabel={`${row.status === "recorded" ? "Review" : "Record"} decision for ${row.path}`} onClick={() => {
                    if (onTreat) {
                      onTreat(row.target, reviewPosition(row, rowIndex, "decision"));
                      return;
                    }
                    app.setPendingSelection({ ...row.target, view: "assurance" });
                    app.setView("assurance");
                  }}>{row.status === "recorded" ? "Review decision" : "Record decision"}</Button>}
                </td>
              </tr>
            ))}
            {!visible.length && <tr className="table-empty-row"><td colSpan={5}><b>{rows.length ? "No matching assessment rows" : "No threats recorded yet"}</b><p>{rows.length ? "Try another search or review state." : "Add threat scenarios to an asset to build your risk register. Threats without paths will appear as unassessed."}</p></td></tr>}
          </tbody>
        </table>
      </div>
      <p className="register-footnote">One row per attack path; threats without paths remain visible. “Decision recorded” means an option and rationale exist, not that the residual risk is accepted. Residual risk appears only when explicit ratings are recorded.</p>
      </>}
      {importFile && <RegisterImportDialog fileName={importFile.name} sheets={importFile.sheets} project={project}
        onClose={() => setImportFile(null)} />}
    </section>
  );
}


/** The whole-project review agenda: deterministic findings + an optional AI summary. */
function ReviewDraftPanel({ project, method, onOpen }: {
  project: Project; method: FeasibilityMethod; onOpen: (target: SearchHit) => void;
}) {
  const app = useApp();
  const review = useMemo(() => buildProjectReview(project, method), [project, method]);
  const [narrative, setNarrative] = useState<ReviewNarrativeDraft | null>(null);
  const [drafting, setDrafting] = useState(false);

  const draft = async () => {
    if (drafting) return;
    setDrafting(true);
    try {
      setNarrative(await draftProjectReviewNarrative(app.settings, project, method, `review-${project.id}-${review.findings.length}`));
    } catch (error) {
      app.toast(persistenceErrorMessage("Review draft failed", error), "error");
    } finally {
      setDrafting(false);
    }
  };

  return (
    <section className="review-draft" aria-label="Review draft">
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
            <small>{narrative.source === "model" ? `Summary drafted by ${narrative.provider.providerName} · ${narrative.provider.model}` : "Deterministic built-in summary — no model configured"} · advisory only, inserts nothing</small>
          </div>
        ) : (
          <p className="review-draft-hint">Draft a prioritized summary paragraph from these findings — built-in intelligence works offline; a configured model writes the prose.</p>
        )}
        <Button variant="subtle" size="sm" icon={<IconBrain size={15} />} disabled={drafting || !review.findings.length} onClick={() => void draft()}>
          {drafting ? "Drafting…" : "Draft review summary"}
        </Button>
      </div>
      {review.findings.length ? (
        <div className="review-draft-list">
          {review.findings.map((finding) => (
            <article className="review-draft-row" key={`${finding.kind}-${finding.target.id}-${finding.title}`}>
              <Pill tone={finding.severity === "high" ? "danger" : finding.severity === "medium" ? "warn" : "default"}>{finding.severity === "high" ? "High" : finding.severity === "medium" ? "Advisory" : "Rationale"}</Pill>
              <div>
                <b><RecordRef value={finding.target.ref} /> {finding.title}</b>
                <small>{REVIEW_KIND_LABELS[finding.kind]}{finding.risk !== null ? ` · initial risk ${finding.risk}` : ""}</small>
                <p>{finding.detail}</p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => onOpen(finding.target)}>Open</Button>
            </article>
          ))}
        </div>
      ) : (
        <div className="review-draft-empty"><b>No judgement items open</b><p>Every assessed path above the threshold has a decision, every rating carries a rationale, and no control advisory is open. The review draft asserts nothing about approval — record judgements in the register.</p></div>
      )}
    </section>
  );
}
