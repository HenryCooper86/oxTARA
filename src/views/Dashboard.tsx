// Project command center: portfolio risk, readiness and fast starts
import React, { useMemo, useState } from "react";
import { useApp } from "../lib/store";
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
import { Button, Pill, StatCard } from "../components/ui";
import {
  IconChevronRight, IconDownload, IconFile, IconFlow, IconLibrary, IconPlus, IconShield,
  IconSparkle, IconTrash, IconWarning,
} from "../components/icons";
import { exportProjectByIdFlow, importProjectFlow } from "../lib/project-exchange";
import type { ProjectMeta } from "../lib/types";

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

const n = (value?: number) => value ?? 0;

function projectStatus(project: ProjectMeta): { label: string; tone: "default" | "accent" | "success" | "warn" | "danger" } {
  if (n(project.criticalRiskCount) > 0) return { label: `${project.criticalRiskCount} critical`, tone: "danger" };
  if (n(project.highRiskCount) > 0) return { label: `${project.highRiskCount} high risk`, tone: "warn" };
  if (n(project.unassessedThreatCount) > 0) return { label: `${project.unassessedThreatCount} need assessment`, tone: "warn" };
  if (n(project.threatCount) === 0) return { label: "Scoping", tone: "accent" };
  if (n(project.pendingDecisionCount) > 0) return { label: `${project.pendingDecisionCount} decision${project.pendingDecisionCount === 1 ? "" : "s"} needed`, tone: "warn" };
  if (n(project.aboveThresholdPathCount) > 0) return { label: `${project.aboveThresholdPathCount} above threshold`, tone: "warn" };
  if (project.aboveThresholdPathCount === undefined || project.unassessedThreatCount === undefined) return { label: "Open to review", tone: "default" };
  return { label: "Within threshold", tone: "success" };
}

export function Dashboard() {
  const app = useApp();
  const [showNew, setShowNew] = useState(false);
  const [creatingSample, setCreatingSample] = useState(false);
  const [setupDraft, setSetupDraft] = useState<AnalysisSetupDraft>(EMPTY_ANALYSIS_SETUP_DRAFT);
  const [selectedSetupExampleId, setSelectedSetupExampleId] = useState<AnalysisSetupExampleId | null>(null);

  // `app` is a fresh object every AppProvider render (store.tsx); key the
  // merge on its stable fields instead of the ctx reference.
  const { current: currentProject, projects: storedProjects, feasibilityMethod } = app;
  const projects = useMemo(() => {
    const currentMeta = currentProject ? projectMeta(currentProject, feasibilityMethod) : null;
    const merged = storedProjects.map((project) => currentMeta?.id === project.id ? currentMeta : project);
    if (currentMeta && !merged.some((project) => project.id === currentMeta.id)) merged.unshift(currentMeta);
    return merged;
  }, [currentProject, storedProjects, feasibilityMethod]);

  const totals = useMemo(() => projects.reduce((sum, project) => ({
    items: sum.items + n(project.itemCount),
    assets: sum.assets + n(project.assetCount),
    threats: sum.threats + n(project.threatCount),
    priority: sum.priority + n(project.highRiskCount) + n(project.criticalRiskCount),
    treatment: sum.treatment + n(project.pendingDecisionCount),
  }), { items: 0, assets: 0, threats: 0, priority: 0, treatment: 0 }), [projects]);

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
    if (window.confirm(`Delete project "${projectName}"? This cannot be undone.`)) {
      if (await app.deleteProject(id)) app.toast("Project deleted", "info");
    }
  };

  return (
    <div className="dashboard-page">
      <header className="workspace-heading">
        <div>
          <h1>{projects.length ? "Analysis overview" : "Start your first analysis"}</h1>
          <p>{projects.length
            ? "Review open risks and continue your assessments."
            : "A focused workspace for understanding and managing automotive cyber risk."}</p>
        </div>
        <div className="row gap-8">
          <Button variant="subtle" icon={<IconFile size={15} />} onClick={() => void importProjectFlow(app)}>Import project…</Button>
          {projects.length > 0 && <Button variant="primary" icon={<IconPlus size={16} />} onClick={() => setShowNew(true)}>
            Start an analysis
          </Button>}
        </div>
      </header>

      {projects.length === 0 && (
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

      {(totals.priority > 0 || totals.treatment > 0) && (
        <section className="portfolio-attention" aria-label="Needs attention">
          <IconWarning size={18} aria-hidden="true" />
          <div><h2>Needs attention</h2><p>{[
            totals.priority > 0 ? `${totals.priority} high or critical risk${totals.priority === 1 ? "" : "s"}` : "",
            totals.treatment > 0 ? `${totals.treatment} treatment decision${totals.treatment === 1 ? "" : "s"} remaining` : "",
          ].filter(Boolean).join(" · ")}. Review the next actions below.</p></div>
        </section>
      )}

      {projects.length > 0 && (
        <section className="portfolio-stats" aria-label="Portfolio overview">
          <StatCard label="Active analyses" value={projects.length} tone="accent" />
          <StatCard label="Assets in scope" value={totals.assets} />
          <StatCard label="Threat scenarios" value={totals.threats} />
          <StatCard label="High + critical risks" value={totals.priority} tone={totals.priority ? "danger" : "default"} />
          <StatCard label="Decisions needed" value={totals.treatment} tone={totals.treatment ? "warn" : "default"} />
        </section>
      )}

      <div className="section-heading">
        <div>
          <h2>{projects.length ? "Your analyses" : "A clear path through your first assessment"}</h2>
        </div>
        {projects.length > 0 && <span className="small muted">{projects.length} {projects.length === 1 ? "analysis" : "analyses"}</span>}
      </div>

      {projects.length === 0 ? (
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
      ) : (
        <ul className="project-list" aria-label="Your analyses">
          {projects.map((project) => {
            const status = projectStatus(project);
            const readiness = project.readinessScore;
            return (
              <li key={project.id} className="project-row" aria-labelledby={`project-${project.id}`}>
                <div className="project-identity">
                  <h3 id={`project-${project.id}`} className="project-title">
                    <button type="button" className="project-open" aria-label={`Open ${project.name}`} onClick={() => void app.openProject(project.id)}>{project.name}<IconChevronRight size={14} aria-hidden="true" /></button>
                  </h3>
                  <p className="project-subtitle">{project.vehicleType || project.description || "Automotive cybersecurity analysis"}</p>
                  <div className="project-metrics">
                    <span><b>{n(project.itemCount)}</b> boundaries</span>
                    <span><b>{n(project.assetCount)}</b> assets</span>
                    <span><b>{n(project.threatCount)}</b> threats</span>
                    <span><b>{n(project.attackPathCount)}</b> paths</span>
                  </div>
                </div>
                <div className="project-readiness">
                  <div className="readiness-row"><span>Checks completed</span><b>{readiness === undefined ? "Not calculated" : `${readiness}%`}</b></div>
                  {readiness !== undefined && <div className="progress-track project-progress" role="progressbar" aria-label={`${project.name} analysis checks completed`} aria-valuenow={readiness} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${readiness}%` }} /></div>}
                </div>
                <div className="project-next">
                  <Pill tone={status.tone}>{status.tone === "danger" || status.tone === "warn" ? <IconWarning size={11} /> : <IconShield size={11} />}{status.label}</Pill>
                  <p className="next-action">{project.nextAction || "Open the analysis to find the next task."}</p>
                </div>
                <div className="project-row-actions">
                  <span className="project-updated">Updated {timeAgo(project.updatedAt)}</span>
                  <div className="row gap-4">
                    <button type="button" className="icon-btn" title="Export project" aria-label={`Export ${project.name}`} onClick={() => void exportProjectByIdFlow(app, project.id)}><IconDownload size={15} /></button>
                    <button type="button" className="icon-btn icon-btn-danger" title="Delete project" aria-label={`Delete ${project.name}`} onClick={() => void remove(project.id, project.name)}><IconTrash size={15} /></button>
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

      <AnalysisSetupDialog
        open={showNew}
        onClose={() => setShowNew(false)}
        draft={setupDraft}
        selectedExampleId={selectedSetupExampleId}
        onDraftChange={setSetupDraft}
        onSelectExample={selectSetupExample}
        onClearExample={() => setSelectedSetupExampleId(null)}
        onSubmit={() => void create()}
      />
    </div>
  );
}
