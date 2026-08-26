// Project command center: portfolio risk, readiness and fast starts
import React, { useMemo, useState } from "react";
import { useApp } from "../lib/store";
import { newItem, projectMeta, uid } from "../lib/engine";
import { draftAsset } from "../lib/catalog";
import {
  EMPTY_ANALYSIS_SETUP_DRAFT,
  type AnalysisSetupDraft,
  type AnalysisSetupExample,
  type AnalysisSetupExampleId,
} from "../lib/guided-experience";
import { AnalysisSetupDialog } from "../components/AnalysisSetupForm";
import { Button, Card, Pill, StatCard } from "../components/ui";
import {
  IconCar, IconChevronRight, IconFlow, IconLibrary, IconPlus, IconShield,
  IconSparkle, IconTrash, IconWarning,
} from "../components/icons";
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
  if (n(project.threatCount) === 0) return { label: "Scoping", tone: "accent" };
  if (n(project.openTreatmentCount) > 0) return { label: "Treatment needed", tone: "warn" };
  return { label: "Controlled", tone: "success" };
}

export function Dashboard() {
  const app = useApp();
  const [showNew, setShowNew] = useState(false);
  const [creatingSample, setCreatingSample] = useState(false);
  const [setupDraft, setSetupDraft] = useState<AnalysisSetupDraft>(EMPTY_ANALYSIS_SETUP_DRAFT);
  const [selectedSetupExampleId, setSelectedSetupExampleId] = useState<AnalysisSetupExampleId | null>(null);

  const projects = useMemo(() => {
    const currentMeta = app.current ? projectMeta(app.current, app.feasibilityMethod) : null;
    const merged = app.projects.map((project) => currentMeta?.id === project.id ? currentMeta : project);
    if (currentMeta && !merged.some((project) => project.id === currentMeta.id)) merged.unshift(currentMeta);
    return merged;
  }, [app.current, app.projects, app.feasibilityMethod]);

  const totals = useMemo(() => projects.reduce((sum, project) => ({
    items: sum.items + n(project.itemCount),
    assets: sum.assets + n(project.assetCount),
    threats: sum.threats + n(project.threatCount),
    priority: sum.priority + n(project.highRiskCount) + n(project.criticalRiskCount),
    treatment: sum.treatment + n(project.openTreatmentCount),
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
        name: "Zonal Gateway Reference TARA",
        vehicleType: "Connected passenger vehicle",
        description: "Reference analysis for a zonal E/E architecture, its central gateway and safety-relevant vehicle networks.",
      });
      if (!created) return;
      app.mutateProject((project) => {
        project.items.push(newItem({
          name: "Zonal E/E platform",
          description: "Central gateway and in-vehicle network connecting connectivity, body and safety domains.",
          components: ["Central gateway", "Telematics unit", "Braking ECU", "Automotive Ethernet", "CAN FD"],
          assets: [draftAsset("Central Gateway", "Routes and filters traffic between vehicle trust domains and external connectivity paths.")],
        }));
        const cloud = uid("elm");
        const tcu = uid("elm");
        const gateway = uid("elm");
        const brakes = uid("elm");
        project.architecture = {
          elements: [
            { id: cloud, name: "Connected services cloud", kind: "externalInteractor", description: "Remote vehicle services and fleet operations.", boundaries: [] },
            { id: tcu, name: "Telematics control unit", kind: "process", description: "Cellular vehicle edge.", boundaries: ["Vehicle perimeter"] },
            { id: gateway, name: "Central gateway", kind: "process", description: "Cross-domain routing and policy enforcement.", boundaries: ["Vehicle perimeter", "Safety domain"] },
            { id: brakes, name: "Braking ECU", kind: "process", description: "Safety-relevant chassis controller.", boundaries: ["Safety domain"] },
          ],
          flows: [
            { id: uid("flw"), name: "Remote commands", sourceId: cloud, targetId: tcu, protocol: "mTLS / HTTPS", crossesBoundary: true, authenticated: true, description: "Signed connected-service commands." },
            { id: uid("flw"), name: "Vehicle service traffic", sourceId: tcu, targetId: gateway, protocol: "Automotive Ethernet", crossesBoundary: true, authenticated: true, description: "Filtered ingress to vehicle domains." },
            { id: uid("flw"), name: "Chassis control messages", sourceId: gateway, targetId: brakes, protocol: "CAN FD", crossesBoundary: true, authenticated: false, description: "Safety-relevant control and status frames." },
          ],
        };
      }, "Build reference TARA");
      app.toast("Reference analysis ready — review its risk posture", "success");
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
      <section className="hero command-hero">
        <div className="hero-copy">
          <div className="eyebrow"><span className="eyebrow-dot" /> Automotive cyber risk, in motion</div>
          <h1>Turn vehicle architecture into defensible risk decisions.</h1>
          <p>
            Scope the system, surface credible attack paths and carry every material risk through treatment—
            with ISO/SAE 21434 guidance and offline intelligence built into the workflow.
          </p>
          <div className="hero-actions">
            <Button variant="primary" size="lg" icon={<IconPlus size={16} />} onClick={() => setShowNew(true)}>
              Start an analysis
            </Button>
            <Button variant="subtle" size="lg" icon={<IconSparkle size={16} />} onClick={() => void createSample()} disabled={creatingSample}>
              {creatingSample ? "Preparing…" : "Explore a reference TARA"}
            </Button>
            <Button variant="ghost" size="lg" icon={<IconLibrary size={16} />} onClick={() => app.setView("library")}>
              Open threat intelligence
            </Button>
          </div>
        </div>
        <div className="hero-proof" aria-label="Product capabilities">
          <div><IconShield size={17} /><span><b>21434 + 26262</b><small>Security meets safety</small></span></div>
          <div><IconFlow size={17} /><span><b>STRIDE from flows</b><small>Architecture-led threats</small></span></div>
          <div><IconSparkle size={17} /><span><b>Offline by design</b><small>Your analysis stays local</small></span></div>
        </div>
      </section>

      <section className="portfolio-stats" aria-label="Portfolio overview">
        <StatCard label="Active analyses" value={projects.length} tone="accent" />
        <StatCard label="Assets in scope" value={totals.assets} />
        <StatCard label="Threat scenarios" value={totals.threats} />
        <StatCard label="High + critical risks" value={totals.priority} tone={totals.priority ? "danger" : "default"} />
        <StatCard label="Treatment gaps" value={totals.treatment} tone={totals.treatment ? "warn" : "default"} />
      </section>

      <div className="section-heading">
        <div>
          <span className="section-kicker">Analysis portfolio</span>
          <h2>{projects.length ? "Pick up where the evidence needs you" : "Your analyses will live here"}</h2>
        </div>
        {projects.length > 0 && <Button variant="subtle" icon={<IconPlus size={14} />} onClick={() => setShowNew(true)}>New analysis</Button>}
      </div>

      {projects.length === 0 ? (
        <div className="kickoff-panel">
          <div className="kickoff-icon"><IconCar size={23} /></div>
          <div>
            <h3>Start from a blank scope or a worked example.</h3>
            <p>A reference TARA gives you realistic assets, threats, attack paths, controls and an architecture to explore.</p>
          </div>
          <div className="row row-wrap">
            <Button variant="primary" icon={<IconPlus size={15} />} onClick={() => setShowNew(true)}>Create blank analysis</Button>
            <Button variant="subtle" icon={<IconSparkle size={15} />} onClick={() => void createSample()}>Open reference TARA</Button>
          </div>
        </div>
      ) : (
        <div className="project-grid">
          {projects.map((project) => {
            const status = projectStatus(project);
            const readiness = n(project.readinessScore);
            return (
              <Card key={project.id} className="project-card" onClick={() => app.openProject(project.id)} actionLabel={`Open ${project.name}`}>
                <div className="project-card-top">
                  <Pill tone={status.tone}>{status.tone === "danger" || status.tone === "warn" ? <IconWarning size={11} /> : <IconShield size={11} />}{status.label}</Pill>
                  <button className="icon-btn icon-btn-danger" title="Delete project" aria-label={`Delete ${project.name}`} onClick={(event) => { event.stopPropagation(); void remove(project.id, project.name); }}>
                    <IconTrash size={15} />
                  </button>
                </div>
                <div className="project-title">{project.name}</div>
                <div className="project-subtitle">{project.vehicleType || project.description || "Automotive cybersecurity analysis"}</div>

                <div className="readiness-row">
                  <span>Analysis readiness</span><b>{readiness}%</b>
                </div>
                <div className="progress-track project-progress"><span style={{ width: `${readiness}%` }} /></div>

                <div className="project-metrics">
                  <div><b>{n(project.itemCount)}</b><span>Items</span></div>
                  <div><b>{n(project.assetCount)}</b><span>Assets</span></div>
                  <div><b>{n(project.threatCount)}</b><span>Threats</span></div>
                  <div><b>{n(project.attackPathCount)}</b><span>Paths</span></div>
                </div>

                <div className="next-action">
                  <span><small>Next best action</small>{project.nextAction || "Open the analysis to refresh its readiness pulse."}</span>
                  <IconChevronRight size={16} />
                </div>
                <div className="project-updated">Updated {timeAgo(project.updatedAt)}</div>
              </Card>
            );
          })}
        </div>
      )}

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
