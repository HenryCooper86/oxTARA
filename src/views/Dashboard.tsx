// Project command center: portfolio risk, readiness and fast starts
import React, { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useApp, type HomeReview } from "../lib/store-context";
import { discoverPracticeTargets, savePracticeTargets } from "../lib/training-walkthrough";
import { projectMeta } from "../lib/engine";
import { GATEWAY_TRAINING_NAME, GATEWAY_TRAINING_DESCRIPTION } from "../lib/training-example";
import {
  EMPTY_ANALYSIS_SETUP_DRAFT,
  type AnalysisSetupDraft,
  type AnalysisSetupExample,
  type AnalysisSetupExampleId,
} from "../lib/guided-experience";
import { AnalysisSetupDialog } from "../components/AnalysisSetupForm";
import { Button, Pill, StatCard, TextInput, Select } from "../components/ui";
import {
  IconChevronRight, IconDownload, IconFile, IconFlow, IconLibrary, IconPlus, IconShield,
  IconSparkle, IconTrash, IconWarning,
} from "../components/icons";
import { exportProjectByIdFlow, importProjectFlow } from "../lib/project-exchange";
import { attentionReasons, countLabel, filterPortfolio, isKnownCount, portfolioSummary, projectCountLabel, projectStatus, type AttentionReason, type PortfolioFilter } from "../lib/portfolio";
import { ProjectTrash } from "../components/ProjectTrash";
import { confirmAction } from "../lib/confirm";

function timeAgo(iso: string): string {
  if (!iso) return "—";
  const d = new Date(iso).getTime();
  if (Number.isNaN(d)) return "—";
  const diff = Date.now() - d;
  const m = Math.floor(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export interface PortfolioPosition {
  query: string;
  filter: PortfolioFilter;
  projectId: string;
  index: number;
  action: HomeReview | "open";
}

export function Dashboard({ position, onPositionChange }: {
  position?: PortfolioPosition | null;
  onPositionChange?: (position: PortfolioPosition | null) => void;
} = {}) {
  const app = useApp();
  const [showNew, setShowNew] = useState(false);
  const [creatingSample, setCreatingSample] = useState(false);
  const [setupDraft, setSetupDraft] = useState<AnalysisSetupDraft>(EMPTY_ANALYSIS_SETUP_DRAFT);
  const [selectedSetupExampleId, setSelectedSetupExampleId] = useState<AnalysisSetupExampleId | null>(null);
  // Capture the return address once. Opening a row records the next visit's address.
  const [resume] = useState(position);
  const [query, setQuery] = useState(resume?.query ?? "");
  const [filter, setFilter] = useState<PortfolioFilter>(resume?.filter ?? "all");
  const filtersRef = useRef<HTMLDivElement>(null);
  const dashboardRef = useRef<HTMLDivElement>(null);
  const [showTrash, setShowTrash] = useState(false);
  const [movingId, setMovingId] = useState<string | null>(null);

  // `app` is a fresh object every AppProvider render (store.tsx); key the
  // merge on its stable fields instead of the ctx reference.
  const { current: currentProject, projects: storedProjects, feasibilityMethod } = app;
  const projects = useMemo(() => {
    const currentMeta = currentProject ? projectMeta(currentProject, feasibilityMethod) : null;
    const merged = storedProjects.map((project) => currentMeta?.id === project.id ? currentMeta : project);
    if (currentMeta && !merged.some((project) => project.id === currentMeta.id)) merged.unshift(currentMeta);
    return merged;
  }, [currentProject, storedProjects, feasibilityMethod]);

  const firstUse = app.projectListStatus === "ready" && projects.length === 0;
  const unavailable = app.projectListStatus === "unavailable";
  const listIssue = unavailable || app.projectListStatus === "partial";
  const [retrying, setRetrying] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const restoreListFocus = useRef(false);
  useLayoutEffect(() => {
    if (!restoreListFocus.current || retrying) return;
    restoreListFocus.current = false;
    if (document.activeElement === document.body) {
      const next = dashboardRef.current?.querySelector<HTMLButtonElement>(".portfolio-storage button");
      (next ?? headingRef.current)?.focus();
    }
  }, [retrying, listIssue, app.projectRecoveries]);
  async function retryList() {
    if (retrying) return;
    restoreListFocus.current = true;
    setRetrying(true);
    try { await app.refreshProjects(); }
    finally { setRetrying(false); }
  }
  const totals = useMemo(() => portfolioSummary(projects), [projects]);
  const visibleProjects = useMemo(() => filterPortfolio(projects, query, filter), [projects, query, filter]);
  const unresolved = totals["residual-review"];
  const attentionCounts = ([
    ["priority", totals.priority.value > 0 && `${countLabel(totals.priority)} high or critical risk scenario${totals.priority.value === 1 ? "" : "s"}`],
    ["initial", totals.initial.value > 0 && `${countLabel(totals.initial)} path${totals.initial.value === 1 ? "" : "s"} above the initial risk threshold`],
    ["treatment", totals.treatment.value > 0 && `${countLabel(totals.treatment)} treatment decision${totals.treatment.value === 1 ? "" : "s"} remaining`],
    ["residual-review", unresolved.value > 0 && `${countLabel(unresolved)} recorded decision${unresolved.value === 1 ? "" : "s"} without a residual risk result`],
    ["residual", totals.residual.value > 0 && `${countLabel(totals.residual)} residual risk${totals.residual.value === 1 ? "" : "s"} above threshold`],
    ["unassessed", totals.unassessed.value > 0 && `${countLabel(totals.unassessed)} threat${totals.unassessed.value === 1 ? "" : "s"} needing assessment`],
    ["impacts", totals.impacts.value > 0 && `${countLabel(totals.impacts)} damage scenario${totals.impacts.value === 1 ? "" : "s"} with incomplete impact ratings`],
    ["incomplete", totals.incomplete > 0 && `${totals.incomplete} ${totals.incomplete === 1 ? "analysis" : "analyses"} with incomplete summaries`],
  ] satisfies [AttentionReason, string | false][]).filter((entry): entry is [AttentionReason, string] => !!entry[1]);
  useLayoutEffect(() => {
    if (!resume) return;
    const rows = Array.from(dashboardRef.current?.querySelectorAll<HTMLElement>("[data-project-id]") ?? []);
    const row = rows.find(entry => entry.dataset.projectId === resume.projectId) ?? rows[Math.min(resume.index, rows.length - 1)];
    const target = row?.querySelector<HTMLButtonElement>(`.review-action-${resume.action}`)
      ?? row?.querySelector<HTMLButtonElement>(".project-open")
      ?? filtersRef.current?.querySelector<HTMLInputElement>("input");
    const navigatingFromSidebar = document.activeElement?.closest('nav[aria-label="Workspace navigation"]');
    if (resume.action !== "open" || !navigatingFromSidebar) target?.focus();
    onPositionChange?.(null);
  }, [resume, onPositionChange]);

  function openProject(id: string, index: number, review?: HomeReview) {
    onPositionChange?.({ projectId: id, index, action: review ?? "open", query, filter });
    void app.openProject(id, review);
  }

  const resetFilters = () => {
    setQuery(""); setFilter("all");
    // Reset buttons disappear when cleared; keep keyboard users in the search.
    filtersRef.current?.querySelector<HTMLInputElement>("input")?.focus();
  };

  const create = async () => {
    if (!setupDraft.name.trim()) return;
    const created = await app.createProject({
      name: setupDraft.name.trim(),
      vehicleType: setupDraft.vehicleType.trim(),
      description: setupDraft.description.trim(),
    });
    if (!created) return;
    setShowNew(false);
    setSetupDraft(EMPTY_ANALYSIS_SETUP_DRAFT);
    setSelectedSetupExampleId(null);
    app.toast("Analysis created — define its system boundary", "success");
  };

  const selectSetupExample = (example: AnalysisSetupExample) => {
    setSetupDraft({
      name: example.name,
      vehicleType: example.vehicleType,
      description: example.description,
    });
    setSelectedSetupExampleId(example.id);
  };

  const createSample = async () => {
    setCreatingSample(true);
    try {
      const created = await app.createProject({
        name: GATEWAY_TRAINING_NAME,
        vehicleType: "Fictional connected passenger vehicle",
        description: GATEWAY_TRAINING_DESCRIPTION,
        template: "gateway-training",
      });
      if (!created) return;
      savePracticeTargets(created, discoverPracticeTargets(created));
      app.toast("Training example created — follow the linked scenario, then review its report", "success");
    } finally {
      setCreatingSample(false);
    }
  };

  const remove = async (id: string, projectName: string) => {
    if (movingId) return;
    if (!await confirmAction({
      title: "Move project to Trash?",
      message: `Move project "${projectName}" to Trash? You can restore it from Trash on Home.`,
      confirmLabel: "Move to Trash",
    })) return;
    setMovingId(id);
    try {
      if (await app.deleteProject(id)) {
        app.toast("Project moved to Trash — you can restore it from Home", "info");
        dashboardRef.current?.querySelector<HTMLButtonElement>('[aria-label="Open Trash"]')?.focus();
      }
    } finally {
      setMovingId(null);
    }
  };

  return (
    <div ref={dashboardRef} className="dashboard-page">
      <header className="workspace-heading">
        <div>
          <h1 ref={headingRef} tabIndex={-1}>{firstUse ? "Start your first analysis" : "Analysis overview"}</h1>
          <p>{firstUse ? "A focused workspace for understanding and managing automotive cyber risk."
            : app.projectListStatus === "loading" ? "Loading your analyses…" : "Review open risks and continue your assessments."}</p>
        </div>
        <div className="row gap-8">
          <Button variant="ghost" icon={<IconTrash size={15} />} ariaLabel="Open Trash" onClick={() => setShowTrash(true)}>Trash</Button>
          <Button variant="subtle" icon={<IconFile size={15} />} onClick={() => void importProjectFlow(app)}>Import project…</Button>
          {projects.length > 0 && <Button variant="primary" icon={<IconPlus size={16} />} onClick={() => setShowNew(true)}>
            Start an analysis
          </Button>}
        </div>
      </header>

      {listIssue && <section className="portfolio-attention portfolio-storage" aria-labelledby="list-issue-heading">
        <IconWarning size={18} aria-hidden="true" />
        <div><h2 id="list-issue-heading">{unavailable ? "Analysis list unavailable" : "Some analyses could not be listed"}</h2>
          <p>{unavailable ? (projects.length ? "Showing the last available analyses. Retry to update the list and its totals." : "Local storage could not be read. Retry after storage access is restored.")
            : "Portfolio totals include only the analyses that could be read. Check storage details for the affected files."}</p>
          <details><summary>Storage details</summary><ul>{app.projectListWarnings.map((warning, i) => <li key={i}>{warning}</li>)}</ul></details>
          <Button variant="subtle" size="sm" disabled={retrying} onClick={() => void retryList()}>{retrying ? "Retrying…" : "Retry loading analyses"}</Button>
        </div>
      </section>}
      {app.projectRecoveries.length > 0 && <section className="portfolio-attention portfolio-storage" aria-labelledby="recovery-heading">
        <IconWarning size={18} aria-hidden="true" />
        <div><h2 id="recovery-heading">Analyses recovered from backup</h2>
          <p>Check the latest edits in each recovered analysis before continuing your review.</p>
          <details><summary>Recovery details</summary><ul>{app.projectRecoveries.map(warning => <li key={warning}>{warning}</li>)}</ul></details>
          <Button variant="subtle" size="sm" onClick={() => { restoreListFocus.current = true; app.acknowledgeProjectRecoveries(); }}>Mark recovery reviewed</Button>
        </div>
      </section>}

      {firstUse && (
        <section className="first-use-choices" aria-label="Choose how to start">
          <div className="first-use-choice">
            <h2>Explore a worked example</h2>
            <p>Follow six short practice steps through a gateway assessment. Read explained ratings and see how the report fits together.</p>
            <Button variant="primary" icon={<IconSparkle size={16} />} onClick={() => void createSample()} disabled={creatingSample}>
              {creatingSample ? "Preparing example…" : "Learn with an example"}
            </Button>
            <span className="small muted">Separate practice project · No API key needed</span>
          </div>
          <div className="first-use-choice">
            <h2>Work on your own system</h2>
            <p>Start with a name and define what you are assessing. Guidance and examples stay available as you work.</p>
            <Button variant="subtle" icon={<IconPlus size={16} />} onClick={() => setShowNew(true)}>Start my own assessment</Button>
            <span className="small muted">Saved locally · Add detail as you go</span>
          </div>
        </section>
      )}

      {attentionCounts.length > 0 && (
        <section className="portfolio-attention" aria-label="Needs attention">
          <IconWarning size={18} aria-hidden="true" />
          <div><h2>Needs attention</h2>
            <div className="portfolio-attention-actions">{attentionCounts.map(([reason, label]) =>
              <button type="button" key={reason} aria-label={`${label}. Show matching analyses`} onClick={() => {
                setQuery(""); setFilter(reason);
                filtersRef.current?.querySelector("select")?.focus();
              }}>{label}</button>
            )}</div>
          </div>
        </section>
      )}

      {projects.length > 0 && (
        <section className="portfolio-stats" aria-label="Portfolio overview">
          <StatCard label="Assessments" value={totals.assessments} tone="accent" />
          <StatCard label="Assets in scope" value={countLabel(totals.assets)} />
          <StatCard label="Threat scenarios" value={countLabel(totals.threats)} />
          <StatCard label="High + critical risks" value={countLabel(totals.priority)} tone={totals.priority.value ? "danger" : "default"} />
          <StatCard label="Decisions needed" value={countLabel(totals.treatment)} tone={totals.treatment.value ? "warn" : "default"} />
        </section>
      )}
      {projects.length > 0 && <p className="small muted portfolio-scope">
        {unavailable ? "Last available portfolio totals." : listIssue ? "Totals for readable assessments." : "All assessments, regardless of list filters."} Training examples are excluded from these totals.
        {totals.incomplete > 0 && " Some counts are not calculated; ‘At least’ shows only the known subtotal. Open the affected analysis to review it."}
      </p>}

      {(firstUse || projects.length > 0) && <div className="section-heading">
        <div>
          <h2>{firstUse ? "A clear path through your first assessment" : "Your analyses"}</h2>
        </div>
        {projects.length > 0 && <span className="small muted" role="status">{visibleProjects.length} of {projects.length} shown</span>}
      </div>}

      {projects.length > 0 && <div ref={filtersRef} className="portfolio-filters" role="search" aria-label="Find an analysis">
        <label>Search analyses<TextInput type="search" aria-label="Search analyses" placeholder="Name, vehicle or context…" value={query} onChange={event => setQuery(event.target.value)} /></label>
        <label>Show<Select aria-label="Show analyses" value={filter} onChange={event => setFilter(event.target.value as PortfolioFilter)} options={[
          { value: "all", label: "All analyses" }, { value: "assessments", label: "Assessments" },
          { value: "attention", label: "Needs attention" }, { value: "training", label: "Training examples" },
          ...Object.entries(attentionReasons).map(([value, reason]) => ({ value, label: reason.label })),
        ]} /></label>
        {(query || filter !== "all") && <Button variant="ghost" size="sm" onClick={resetFilters}>Clear filters</Button>}
      </div>}

      {firstUse ? (
        <section className="getting-started" aria-label="Getting started">
          <ol className="workspace-steps">
            {[
              { title: "Define the system", detail: "Set the boundary, interfaces, and assets that need protection.", icon: <IconFlow size={22} /> },
              { title: "Understand the risk", detail: "Connect damage scenarios to threats and credible attack paths.", icon: <IconShield size={22} /> },
              { title: "Build the evidence", detail: "Record treatment decisions and prepare a traceable assessment.", icon: <IconLibrary size={22} /> },
            ].map((step, index) => (
              <li key={step.title}>
                <div className="workspace-step-top"><span className="workspace-step-icon">{step.icon}</span><span className="workspace-step-number">0{index + 1}</span></div>
                <h3>{step.title}</h3>
                <p>{step.detail}</p>
              </li>
            ))}
          </ol>
          <div className="workspace-start-note"><IconShield size={15} /><span>Saved locally. Built-in guidance is available without an API key.</span></div>
        </section>
      ) : projects.length === 0 ? null : visibleProjects.length === 0 ? (
        <div className="portfolio-empty"><h3>No matching analyses</h3><p>Try a different name or show all analyses.</p><Button variant="subtle" onClick={resetFilters}>Show all analyses</Button></div>
      ) : (
        <ul className="project-list" aria-label="Your analyses">
          {visibleProjects.map((project, index) => {
            const status = projectStatus(project);
            const readiness = project.readinessScore;
            const decisions = project.pendingDecisionCount;
            const unassessed = project.unassessedThreatCount;
            const impacts = project.incompleteDamageCount;
            const impactAction = isKnownCount(impacts) && impacts > 0 ? `Review impact ratings (${impacts} scenario${impacts === 1 ? "" : "s"})` : "";
            const residuals = project.residualAboveThresholdCount;
            const above = project.aboveThresholdPathCount;
            const initialAction = filter === "initial" && isKnownCount(above) && above > 0 ? `Review initial risk (${above} above threshold)` : "";
            const priorityAction = filter === "priority" ? "Review high and critical scenarios" : "";
            const unratedAction = filter === "residual-review" ? "Review missing residual results" : "";
            const residualAction = isKnownCount(residuals) && residuals > 0 ? `Review residual risk (${residuals} above threshold)` : "";
            const decisionAction = isKnownCount(decisions) && decisions > 0 ? `Review next decision (${decisions} pending)` : "";
            const assessmentAction = isKnownCount(unassessed) && unassessed > 0 ? `Review incomplete assessment (${unassessed} threat${unassessed === 1 ? "" : "s"})` : "";
            return (
              <li key={project.id} className="project-row" data-project-id={project.id} aria-labelledby={`project-${project.id}`}>
                <div className="project-identity">
                  <h3 id={`project-${project.id}`} className="project-title">
                    <button type="button" className="project-open" aria-label={`Open ${project.name}`} onClick={() => openProject(project.id, index)}>{project.name}<IconChevronRight size={14} aria-hidden="true" /></button>
                  </h3>
                  {project.trainingExample && <Pill tone="accent">Training example · Synthetic data</Pill>}
                  <p className="project-subtitle">{project.vehicleType || project.description || "Automotive cybersecurity analysis"}</p>
                  <div className="project-metrics">
                    <span>Boundaries: <b>{projectCountLabel(project.itemCount)}</b></span>
                    <span>Assets: <b>{projectCountLabel(project.assetCount)}</b></span>
                    <span>Threats: <b>{projectCountLabel(project.threatCount)}</b></span>
                    <span>Paths: <b>{projectCountLabel(project.attackPathCount)}</b></span>
                  </div>
                </div>
                <div className="project-readiness">
                  <div className="readiness-row"><span>Checks completed</span><b>{readiness === undefined ? "Not calculated" : `${readiness}%`}</b></div>
                  {readiness !== undefined && <div className="progress-track project-progress" role="progressbar" aria-label={`${project.name} analysis steps done`} aria-valuenow={readiness} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${readiness}%` }} /></div>}
                </div>
                <div className="project-next">
                  <Pill tone={status.tone}>{status.tone === "danger" || status.tone === "warn" ? <IconWarning size={11} /> : <IconShield size={11} />}{status.label}</Pill>
                  <p className="next-action">{project.nextAction || "Open the analysis to find the next task."}</p>
                  {(priorityAction || initialAction || decisionAction || assessmentAction || residualAction || unratedAction || impactAction) && (
                    <div className="project-review-actions">
                      {([
                        ["priority-scenarios", priorityAction], ["initial-above", initialAction], ["treatment", decisionAction], ["residual-above", residualAction],
                        ["residual-review", unratedAction], ["impact", impactAction], ["assessment", assessmentAction],
                      ] as const).map(([action, label]) => label && (
                        <Button key={action} variant="subtle" size="sm" className={`review-action-${action}`}
                          ariaLabel={`${label} in ${project.name}`} onClick={() => openProject(project.id, index, action)}>{label}</Button>
                      ))}
                    </div>
                  )}
                </div>
                <div className="project-row-actions">
                  <span className="project-updated">Updated {timeAgo(project.updatedAt)}</span>
                  <div className="row gap-4">
                    <button type="button" className="icon-btn" title="Export project" aria-label={`Export ${project.name}`} onClick={() => void exportProjectByIdFlow(app, project.id)}><IconDownload size={15} /></button>
                    <button type="button" className="icon-btn icon-btn-danger" title="Move to Trash" aria-label={`Move ${project.name} to Trash`} disabled={!!movingId} onClick={() => void remove(project.id, project.name)}><IconTrash size={15} /></button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {projects.length > 0 && <section className="workspace-reference" aria-labelledby="reference-heading">
        <span className="workspace-reference-icon"><IconSparkle size={24} /></span>
        <div className="workspace-reference-copy">
          <h2 id="reference-heading">Learn with a gateway example.</h2>
          <p>Create a separate training analysis with explained ratings, a treatment decision and synthetic test evidence. Existing analyses stay as they are.</p>
        </div>
        <Button variant="subtle" icon={<IconChevronRight size={15} />} onClick={() => void createSample()} disabled={creatingSample}>
          {creatingSample ? "Preparing example…" : "Create training example"}
        </Button>
      </section>}
      <footer className="workspace-footer">
        <span>Automotive cybersecurity · ISO/SAE 21434 workflow</span>
        <Button variant="ghost" size="sm" icon={<IconLibrary size={14} />} onClick={() => app.setView("library")}>Browse threat library</Button>
      </footer>
      {showTrash && <ProjectTrash onClose={() => setShowTrash(false)} />}

      <AnalysisSetupDialog
        open={showNew}
        onClose={() => setShowNew(false)}
        draft={setupDraft}
        selectedExampleId={selectedSetupExampleId}
        onDraftChange={setSetupDraft}
        onSelectExample={selectSetupExample}
        onClearExample={() => setSelectedSetupExampleId(null)}
        onSubmit={() => void create()}
        feasibilityMethod={app.defaultFeasibilityMethod}
      />
    </div>
  );
}
