// App shell: product navigation, project pulse and contextual actions
import React, { useEffect, useRef } from "react";
import { useApp, type View } from "../lib/store";
import { NAV } from "../lib/nav";
import { projectReadiness, summarizeProject } from "../lib/engine";
import { safetySummary } from "../lib/safety";
import { activeProvider, providerLabel as protocolLabel } from "../lib/providers";
import { detectPlatform, runShortcut, shouldSkipForTextEntry, type AppContext } from "../lib/commands";
import { matchShortcut } from "../lib/shortcuts";
import { AppearanceControls } from "./AppearanceControls";
import {
  IconArrowLeft, IconBadgeCheck, IconBrain, IconCar, IconDashboard, IconFile, IconFlow,
  IconLibrary, IconSettings, IconShield, IconSparkle, IconTaraMark, IconWarning,
} from "./icons";

// Icons are a rendering concern, not nav data -- src/lib/nav.ts (which
// commands.ts also builds from) carries `id`/`label`/`projectRequired` only.
// Keyed by `id` so it can't drift out of step with NAV's own order.
const NAV_ICON: Record<View, React.ReactNode> = {
  dashboard: <IconDashboard size={17} />,
  tara: <IconCar size={17} />,
  architecture: <IconFlow size={17} />,
  safety: <IconWarning size={17} />,
  assurance: <IconBadgeCheck size={17} />,
  library: <IconLibrary size={17} />,
  reports: <IconFile size={17} />,
  settings: <IconSettings size={17} />,
};

export function Shell({ children }: { children: React.ReactNode }) {
  const app = useApp();

  // The global keyboard shortcut listener (Task 7: ⌘S/⌘Z/⌘⇧Z/⌘1-8/⌘\\/?/⌘K/⌘F)
  // lives here, not inside OverlayHost (or App.tsx's OverlayShell that wraps
  // it in an ErrorBoundary). Shell mounts once, directly under AppProvider,
  // as Router's parent -- not a descendant of OverlayShell's boundary -- so
  // a crash caught there (a bad render inside the palette, search or
  // shortcut sheet) can never take this listener down with it.
  //
  // That matters concretely for Escape below, which this listener also
  // handles as a safety net alongside matchShortcut's own bindings:
  // OverlayHost owns Escape too, and normally handles it first (see its own
  // comment), but that listener dies the instant OverlayHost itself throws
  // -- and since `app.overlay` never changes on its own, nothing remounts
  // OverlayShell's boundary either, leaving the crashed overlay stuck open
  // forever with no working Esc. Calling closeOverlay() unconditionally
  // from here -- harmless and idempotent when nothing is open, or already
  // closed -- is what still gets a crashed overlay closed: it changes
  // `app.overlay`, which is exactly what remounts the boundary and lets
  // OverlayHost render fresh (with nothing open) instead of crashing again.
  //
  // appRef mirrors `app` eagerly on every render (the same pattern
  // store.tsx's settingsRef/overlayRef/currentRef use, for the same reason:
  // reading it from a stable, mount-once effect must never see a stale
  // closure over the `app` object from whichever render registered the
  // listener) so the effect itself can have empty deps and register the
  // `keydown` listener exactly once for Shell's lifetime, instead of
  // tearing it down and re-adding it on every render `app` changes.
  const appRef = useRef<AppContext>(app);
  appRef.current = app;
  useEffect(() => {
    const platform = detectPlatform();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        appRef.current.closeOverlay();
        return;
      }
      const id = matchShortcut(event, platform);
      if (!id) return;
      // Spec §4.2's text-input rule: while focus is on a text-entry target,
      // ⌘Z/⌘⇧Z belong to that field's own native undo/redo entirely -- skip
      // both preventDefault and the app-level action for it completely (see
      // shouldSkipForTextEntry's own doc for why this is the honest
      // fallback, not a best-effort guess).
      if (shouldSkipForTextEntry(id, event.target)) return;
      event.preventDefault();
      runShortcut(id, appRef.current);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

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
                {NAV_ICON[item.id]}<span>{item.label}</span>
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
