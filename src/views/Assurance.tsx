import { tabPanelProps } from "../lib/tab-navigation";
// Assurance workbench — ISO/SAE 21434 clause 9.4 (cybersecurity goals), clause 9.5
// (cybersecurity claims) and risk-treatment decisions, all traced to the TARA.
//
// This file is the shell: header, tab navigation, the readiness strip and the shared
// case-readiness inspector. Each tab's editor is its own panel component
// (GoalsPanel, ClaimsPanel, TreatmentPanel) rendered into the workbench's nav + editor
// columns below; the inspector column is common to all three. Structure deliberately
// mirrors views/FunctionalSafety.tsx so an engineer moving between the two workspaces
// finds the same furniture in the same places.
import React, { useId, useEffect, useState } from "react";
import { useApp } from "../lib/store-context";
import { assuranceTabForPendingSelection } from "../lib/store-helpers";
import { assuranceReadiness, assuranceState, assuranceSummary } from "../lib/assurance";
import { treatmentSummary } from "../lib/treatment";
import { EmptyState, Pill, Tabs } from "../components/ui";
import { GoalsPanel } from "../components/assurance/GoalsPanel";
import { ClaimsPanel } from "../components/assurance/ClaimsPanel";
import { TreatmentPanel } from "../components/assurance/TreatmentPanel";
import { IconBadgeCheck, IconCheck, IconShield, IconWarning } from "../components/icons";

type AssuranceTab = "goals" | "claims" | "treatment";

export function Assurance() {
  const tabPanelId = useId();
  const app = useApp();
  const project = app.current;
  // A pending search hit routes here for kind "goal" or "claim"; land on the
  // tab that shows it so the right panel (GoalsPanel/ClaimsPanel below)
  // mounts on this component's very first render, not a second one. This is
  // a plain read of `app.pendingSelection` (the field), not a consuming
  // `app.consumePendingSelection()` call -- the lazy initializer runs during
  // render, and Task 11's read-and-clear must happen in an effect, never the
  // render body (a render-path write loops against the 700ms autosave
  // debounce). The panel that actually mounts as a result -- GoalsPanel or
  // ClaimsPanel, whichever `tab` now selects -- is the one that calls
  // consumePendingSelection itself, in its own mount effect, to read its
  // record-level id and clear the pending value; see those files.
  // `assuranceTabForPendingSelection` (store.tsx) is the actual goal/claim ->
  // tab decision, shared with the effect just below -- `?? "goals"` folds
  // its "nothing pending" `null` onto useState's required initial value.
  const [tab, setTab] = useState<AssuranceTab>(() => assuranceTabForPendingSelection(app.pendingSelection) ?? "goals");

  // The initializer above only ever runs once, at this component's first
  // render -- it can't catch a hit selected while Assurance is already
  // mounted (searching from inside the workspace you're already on), since
  // nothing here remounts in that case. This effect is what actually closes
  // that gap: keyed on `app.pendingSelection` (the field), it re-fires
  // whenever a new goal/claim hit arrives, even with `tab` already settled.
  // Still a plain read, not a consuming call -- the same division of labor
  // as the initializer: this only ever decides *which tab*, and the panel
  // that mounts as a result is still the one that consumes the pending value
  // for its own record-level id. `assuranceTabForPendingSelection` returns
  // `null` for "nothing pending" (including the no-op second firing once
  // GoalsPanel/ClaimsPanel's own consuming effect clears the value back to
  // null a moment later), which this leaves untouched rather than forcing a
  // default -- unlike the initializer, `tab` already has a real value here,
  // and forcing it back to "goals" on every unrelated re-render would fight
  // the user's own tab clicks.
  useEffect(() => {
    const next = assuranceTabForPendingSelection(app.pendingSelection);
    if (next) setTab(next);
  }, [app.pendingSelection]);

  const state = project ? assuranceState(project) : null;
  const readiness = project ? assuranceReadiness(project, app.feasibilityMethod) : null;
  const summary = project ? assuranceSummary(project) : null;
  const treatment = project ? treatmentSummary(project, app.feasibilityMethod) : null;

  if (!project || !state || !readiness || !summary || !treatment) {
    return (
      <EmptyState
        icon={<IconBadgeCheck size={24} />}
        title="No project open"
        hint="Open a project before building a cybersecurity assurance case."
      />
    );
  }

  const statusTone: "success" | "warn" | "danger" = !readiness.started ? "warn" : readiness.blockers ? "danger" : readiness.warnings ? "warn" : "success";
  const statusLabel = !readiness.started ? "Not started" : readiness.blockers ? "Blocked" : readiness.warnings ? "Needs attention" : "Ready";

  return (
    <div className="assurance-page">
      <header className="assurance-titlebar">
        <div>
          <span className="eyebrow">ISO/SAE 21434 clause 9.4 – 9.5</span>
          <h1>Assurance Workbench</h1>
          <p>Define cybersecurity goals, argue claims with supporting rationale, and record risk-treatment decisions in one traceable case.</p>
        </div>
        <div className="assurance-title-meta">
          <div><span>Standard</span><b>ISO/SAE 21434</b></div>
          <div><span>Case</span><b>{summary.goalCount} goal{summary.goalCount === 1 ? "" : "s"}</b></div>
          <div><span>Readiness</span><b className={`assurance-status status-${statusTone}`}>{statusLabel}</b></div>
        </div>
      </header>

      <div className="assurance-toolbar">
        <Tabs
          panelId={tabPanelId} label="Assurance sections"
          tabs={[
            { id: "goals", label: <>Goals <span className="tab-count">{summary.goalCount}</span></> },
            { id: "claims", label: <>Claims <span className="tab-count">{summary.claimCount}</span></> },
            { id: "treatment", label: <>Treatment <span className="tab-count">{treatment.required}</span></> },
          ]}
          active={tab}
          onChange={(value) => setTab(value as AssuranceTab)}
        />
      </div>

      <div className="assurance-metric-strip">
        <div><span>Readiness</span><b>{readiness.score}%</b><i><em style={{ width: `${readiness.score}%` }} /></i></div>
        <div><span>Claims accepted</span><b>{summary.acceptedClaimCount}/{summary.claimCount}</b><small>of recorded claims</small></div>
        <div><span>Goals w/o claim</span><b>{summary.goalsWithoutClaimCount}</b><small>need coverage</small></div>
        <div><span>Treatment</span><b>{treatment.decided}/{treatment.required}</b><small>decisions recorded</small></div>
      </div>

      <div className="assurance-workbench" {...tabPanelProps(tabPanelId, tab)}>
        {tab === "goals" && <GoalsPanel project={project} />}
        {tab === "claims" && <ClaimsPanel project={project} />}
        {tab === "treatment" && <TreatmentPanel project={project} />}

        <aside className="assurance-inspector">
          <div className="assurance-panel-head">
            <div><span>Case readiness</span><b>Publication gates</b></div>
            {/* `statusLabel`, not a literal "Ready": until this phase every assurance
                check was blocking, so `blockers === 0` implied everything passed and
                the literal was correct by construction. "goal-cal" is advisory, which
                makes `blockers === 0 && warnings > 0` reachable -- and the literal then
                rendered an amber "Ready" directly above a check list showing a warning
                icon, contradicting the "Needs attention" the metric strip shows from
                this same computed label a few pixels away. */}
            <Pill tone={statusTone}>{readiness.started && readiness.blockers ? `${readiness.blockers} blocked` : statusLabel}</Pill>
          </div>
          <div className="assurance-inspector-scroll">
            <div className="assurance-readiness-ring"><b>{readiness.score}%</b><span>assurance readiness</span><div><i style={{ width: `${readiness.score}%` }} /></div></div>
            <div className="assurance-check-list">
              {readiness.checks.map((check) => (
                <div key={check.id} className={check.state}>
                  {check.state === "passed" ? <IconCheck size={13} /> : <IconWarning size={13} />}
                  <span><b>{check.label}</b><small>{check.detail}</small></span>
                </div>
              ))}
            </div>
            <div className="assurance-standard-note">
              <IconShield size={14} />
              <p><b>Human authority retained.</b> oxTARA assists with structure, consistency and traceability. Goal, claim and treatment decisions remain the responsible engineer&rsquo;s.</p>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
