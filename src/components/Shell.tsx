// App shell: product navigation, project pulse and contextual actions
import React from "react";
import { useApp, type View } from "../lib/store";
import { projectReadiness, summarizeProject } from "../lib/engine";
import { safetySummary } from "../lib/safety";
import { activeProvider, providerLabel as protocolLabel } from "../lib/providers";
import { AppearanceControls } from "./AppearanceControls";
import {
  IconArrowLeft, IconBadgeCheck, IconBrain, IconCar, IconDashboard, IconFile, IconFlow,
  IconLibrary, IconSettings, IconShield, IconSparkle, IconTaraMark, IconWarning,
} from "./icons";

const NAV: { id: View; label: string; icon: React.ReactNode; projectRequired?: boolean }[] = [
  { id: "dashboard", label: "Command center", icon: <IconDashboard size={17} /> },
  { id: "tara", label: "TARA workspace", icon: <IconCar size={17} />, projectRequired: true },
  { id: "architecture", label: "Architecture", icon: <IconFlow size={17} />, projectRequired: true },
  { id: "safety", label: "Functional safety", icon: <IconWarning size={17} />, projectRequired: true },
  { id: "assurance", label: "Assurance case", icon: <IconBadgeCheck size={17} />, projectRequired: true },
  { id: "library", label: "Threat library", icon: <IconLibrary size={17} /> },
  { id: "reports", label: "Risk evidence", icon: <IconFile size={17} />, projectRequired: true },
  { id: "settings", label: "Settings", icon: <IconSettings size={17} /> },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const app = useApp();
  const hasProject = !!app.current;
  const readiness = app.current ? projectReadiness(app.current) : null;
  const summary = app.current ? summarizeProject(app.current) : null;
  const priorityRisks = (summary?.riskCounts[5] ?? 0) + (summary?.riskCounts[4] ?? 0);
  const pendingEvidence = app.current?.aiEvidence?.filter((record) => record.decision.status === "pending").length ?? 0;
  const pendingSafety = app.current ? safetySummary(app.current).pendingCount : 0;
  const selectedProvider = activeProvider(app.settings);
  const providerStatusLabel = selectedProvider.protocol === "offline"
    ? "Offline intelligence"
    : `${selectedProvider.name} · ${protocolLabel(selectedProvider.protocol)}`;

  const viewTitle: Record<View, string> = {
    dashboard: "Command center",
    tara: "TARA workspace",
    architecture: "Architecture & data flows",
    safety: "Functional safety & HARA",
    assurance: "Cybersecurity assurance case",
    library: "Threat intelligence library",
    reports: "Evidence & reports",
    settings: "Workspace settings",
  };

  const saveLabel = app.saveState === "saving" ? "Saving…" : app.saveState === "saved" ? "All changes saved" : app.saveState === "error" ? "Save failed" : "";

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-logo"><IconTaraMark size={20} /></div>
          <div>
            <div className="brand-name">TARA</div>
            <div className="brand-sub">Security workbench</div>
          </div>
        </div>

        <nav className="nav" aria-label="Workspace navigation">
          {NAV.map((item) => {
            const disabled = !!item.projectRequired && !hasProject;
            return (
              <button
                key={item.id}
                className={`nav-item ${app.view === item.id ? "active" : ""}`}
                onClick={() => app.setView(item.id)}
                disabled={disabled}
                title={disabled ? "Open a project to use this workspace" : undefined}
              >
                {item.icon}<span>{item.label}</span>
                {item.id === "reports" && priorityRisks + pendingEvidence > 0 && (
                  <span
                    className={`nav-alert ${priorityRisks === 0 ? "nav-alert-review" : ""}`}
                    title={`${priorityRisks} priority risk${priorityRisks === 1 ? "" : "s"}; ${pendingEvidence} AI evidence record${pendingEvidence === 1 ? "" : "s"} awaiting review`}
                  >
                    {priorityRisks + pendingEvidence}
                  </span>
                )}
                {item.id === "safety" && pendingSafety > 0 && (
                  <span className="nav-alert nav-alert-review" title={`${pendingSafety} HARA classification${pendingSafety === 1 ? "" : "s"} awaiting review`}>
                    {pendingSafety}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {app.current && readiness && (
          <button className="sidebar-project" onClick={() => app.setView("tara")}>
            <div className="sidebar-project-head">
              <span>Active analysis</span>
              <b>{readiness.score}%</b>
            </div>
            <div className="sidebar-project-name">{app.current.name}</div>
            <div className="progress-track"><span style={{ width: `${readiness.score}%` }} /></div>
            <div className="sidebar-project-foot">
              {readiness.openTreatmentCount > 0 ? (
                <><IconWarning size={12} /> {readiness.openTreatmentCount} treatment gap{readiness.openTreatmentCount === 1 ? "" : "s"}</>
              ) : (
                <><IconShield size={12} /> Analysis pulse</>
              )}
            </div>
          </button>
        )}

        <div className="sidebar-foot">
          <div className="provider-status"><span className="status-dot" /><IconBrain size={14} /><span>{providerStatusLabel}</span></div>
          <div className="local-note">Local-first · ISO/SAE 21434 · ISO 26262</div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          {app.current && app.view !== "dashboard" && (
            <button className="icon-btn" title="Close project and return to command center" onClick={app.closeProject}>
              <IconArrowLeft size={17} />
            </button>
          )}
          <div className="topbar-heading">
            <span className="topbar-title">{viewTitle[app.view]}</span>
            {app.current && app.view !== "dashboard" && <span className="topbar-project">{app.current.name}</span>}
          </div>
          <div className="topbar-spacer" />
          <AppearanceControls compact />
          {saveLabel && <span className={`save-ind ${app.saveState === "error" ? "save-error" : ""}`}>{saveLabel}</span>}
          {app.view === "tara" && (
            <button
              className={`btn btn-sm ${app.assistantOpen ? "btn-accent" : "btn-subtle"}`}
              onClick={() => app.setAssistantOpen(!app.assistantOpen)}
            >
              <IconSparkle size={15} /> {app.assistantOpen ? "Hide copilot" : "Ask TARA copilot"}
            </button>
          )}
        </header>
        <main className={`view-content ${app.view === "tara" ? "view-content-tara" : ""} ${app.view === "safety" ? "view-content-safety" : ""} ${app.view === "assurance" ? "view-content-assurance" : ""}`}>
          {children}
        </main>
      </div>
    </div>
  );
}
