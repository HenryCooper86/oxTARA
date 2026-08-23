// Assurance workbench — ISO/SAE 21434 clause 9.4 (cybersecurity goals), clause 9.5
// (cybersecurity claims) and risk-treatment decisions, all traced to the TARA.
//
// This file is the shell only: header, tab navigation and the readiness strip.
// The Goals, Claims and Treatment tabs render as placeholder panels here — their
// editors are built in later tasks. Structure deliberately mirrors
// views/FunctionalSafety.tsx so an engineer moving between the two workspaces
// finds the same furniture in the same places.
import React, { useState } from "react";
import { useApp } from "../lib/store";
import { assuranceReadiness, assuranceState, assuranceSummary } from "../lib/assurance";
import { treatmentSummary } from "../lib/treatment";
import { EmptyState, Pill, Tabs } from "../components/ui";
import { TreatmentPanel } from "../components/assurance/TreatmentPanel";
import { IconBadgeCheck, IconCheck, IconShield, IconWarning } from "../components/icons";

type AssuranceTab = "goals" | "claims" | "treatment";

const TAB_META: Record<AssuranceTab, { navLabel: string; listNoun: string; emptyTitle: string; emptyHint: string }> = {
  goals: {
    navLabel: "Cybersecurity goals",
    listNoun: "goal",
    emptyTitle: "Cybersecurity goals workspace",
    emptyHint: "Define required item properties (clause 9.4) and trace each goal to the high or critical threat scenarios it addresses.",
  },
  claims: {
    navLabel: "Cybersecurity claims",
    listNoun: "claim",
    emptyTitle: "Cybersecurity claims workspace",
    emptyHint: "Argue each cybersecurity goal with supporting evidence and rationale (clause 9.5), then accept or reject the claim.",
  },
  treatment: {
    navLabel: "Risk treatment",
    listNoun: "attack path",
    emptyTitle: "Risk treatment workspace",
    emptyHint: "Record the avoid / reduce / share / retain decision and residual risk for every attack path above the acceptable threshold.",
  },
};

const TAB_ICON: Record<AssuranceTab, React.ReactNode> = {
  goals: <IconBadgeCheck size={24} />,
  claims: <IconCheck size={24} />,
  treatment: <IconWarning size={24} />,
};

export function Assurance() {
  const app = useApp();
  const project = app.current;
  const [tab, setTab] = useState<AssuranceTab>("goals");

  const state = project ? assuranceState(project) : null;
  const readiness = project ? assuranceReadiness(project) : null;
  const summary = project ? assuranceSummary(project) : null;
  const treatment = project ? treatmentSummary(project) : null;

  if (!project || !state || !readiness || !summary || !treatment) {
    return (
      <EmptyState
        icon={<IconBadgeCheck size={24} />}
        title="No project open"
        hint="Open a project before building a cybersecurity assurance case."
      />
    );
  }

  const statusTone: "success" | "warn" | "danger" = readiness.blockers ? "danger" : readiness.warnings ? "warn" : "success";
  const statusLabel = readiness.blockers ? "Blocked" : readiness.warnings ? "Needs attention" : "Ready";
  const tabCount: Record<AssuranceTab, number> = {
    goals: summary.goalCount,
    claims: summary.claimCount,
    treatment: treatment.required,
  };
  const meta = TAB_META[tab];
  const icon = TAB_ICON[tab];
  const count = tabCount[tab];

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

      <div className="assurance-workbench">
        {tab === "treatment" ? (
          <TreatmentPanel project={project} />
        ) : (
          <>
            <aside className="assurance-nav">
              <div className="assurance-panel-head"><div><span>{meta.navLabel}</span><b>{count} in analysis</b></div></div>
              <div className="assurance-nav-body">
                <EmptyState
                  icon={icon}
                  title="List view arrives in a later task"
                  hint={`Each ${meta.listNoun} will appear here once the ${tab} editor is built.`}
                />
              </div>
            </aside>

            <main className="assurance-editor">
              <EmptyState icon={icon} title={meta.emptyTitle} hint={meta.emptyHint} />
            </main>
          </>
        )}

        <aside className="assurance-inspector">
          <div className="assurance-panel-head">
            <div><span>Case readiness</span><b>Publication gates</b></div>
            <Pill tone={statusTone}>{readiness.blockers ? `${readiness.blockers} blocked` : "Ready"}</Pill>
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
              <p><b>Human authority retained.</b> Tara assists with structure, consistency and traceability. Goal, claim and treatment decisions remain the responsible engineer&rsquo;s.</p>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
