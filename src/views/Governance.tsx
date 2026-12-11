import { tabPanelProps } from "../lib/tab-navigation";
import { TeamApprovalsPanel } from "../components/TeamApprovals";
import React, { useId, useMemo, useState } from "react";
import { useApp } from "../lib/store-context";
import type {
  GovernancePermission,
  GovernanceReviewScope,
  GovernanceReviewStatus,
  GovernanceRole,
  Project,
} from "../lib/types";
import {
  GOVERNANCE_REVIEW_STATUS_LABELS,
  GOVERNANCE_ROLE_LABELS,
  addGovernanceMember,
  changeGovernanceMemberRole,
  createGovernanceReview,
  createProjectBaseline,
  deactivateGovernanceMember,
  governanceMemberCan,
  governancePermissions,
  governanceSummary,
  selectGovernanceActor,
  setGovernanceReviewStatus,
  verifyProjectBaseline,
} from "../lib/governance";
import { BASELINE_EXPLANATION } from "../lib/baseline-seal";
import { Button, EmptyState, Field, Pill, Select, Tabs, TextArea, TextInput } from "../components/ui";
import { IconBadgeCheck, IconCheck, IconFile, IconPlus, IconShield, IconWarning } from "../components/icons";

type GovernanceTab = "roles" | "reviews" | "baselines" | "history";

const ROLE_OPTIONS = (Object.keys(GOVERNANCE_ROLE_LABELS) as GovernanceRole[])
  .map((value) => ({ value, label: GOVERNANCE_ROLE_LABELS[value] }));
const SCOPE_OPTIONS: { value: GovernanceReviewScope; label: string }[] = [
  { value: "project", label: "Whole project" },
  { value: "tara", label: "TARA analysis" },
  { value: "architecture", label: "Architecture" },
  { value: "safety", label: "Functional safety" },
  { value: "assurance", label: "Assurance case" },
  { value: "continuousAssurance", label: "Continuous assurance" },
  { value: "report", label: "Release report" },
];
const PERMISSION_LABELS: Record<GovernancePermission, string> = {
  manageMembers: "Manage roles",
  manageReviews: "Create reviews",
  reviewWork: "Review work",
  approveWork: "Approve work",
  createBaselines: "Seal baselines",
  viewHistory: "View history",
  manageInventory: "Manage BOM",
  triageVulnerabilities: "Triage CVEs/VEX",
  recordEvidence: "Record test evidence",
  assessChanges: "Assess changes",
  manageKnowledge: "Publish attack knowledge",
  importAssuranceData: "Import assurance data",
  runMonitoring: "Run monitors",
  manageIntegrations: "Manage integrations",
};

const GOVERNANCE_DATE_FORMAT = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
function shortDate(value: string): string {
  return GOVERNANCE_DATE_FORMAT.format(new Date(value));
}

function statusTone(status: GovernanceReviewStatus): "success" | "warn" | "danger" | "default" {
  if (status === "approved") return "success";
  if (status === "changesRequested") return "danger";
  if (status === "inReview") return "warn";
  return "default";
}

export function Governance() {
  const tabPanelId = useId();
  const app = useApp();
  const project = app.current;
  const [tab, setTab] = useState<GovernanceTab>("roles");
  const [memberDraft, setMemberDraft] = useState({ name: "", email: "", role: "reviewer" as GovernanceRole });
  const [reviewDraft, setReviewDraft] = useState({ title: "", scope: "project" as GovernanceReviewScope, reviewerId: "", approverId: "", dueAt: "" });
  const [baselineDraft, setBaselineDraft] = useState({ name: "", note: "" });
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});

  const governance = project?.governance;
  const summary = useMemo(() => governance ? governanceSummary(governance) : null, [governance]);
  const memberNames = useMemo(
    () => new Map(governance?.members.map((member) => [member.id, member.name]) ?? []),
    [governance?.members],
  );
  const baselineIntegrity = useMemo(
    () => new Map(governance?.baselines.map((baseline) => [baseline.id, verifyProjectBaseline(baseline)]) ?? []),
    [governance?.baselines],
  );
  if (!project || !governance || !summary) {
    return <EmptyState icon={<IconShield size={24} />} title="No project open" hint="Open a project before configuring enterprise governance." />;
  }

  const activeId = governance.activeMemberId;
  const active = governance.members.find((member) => member.id === activeId && member.active);
  const activeMembers = governance.members.filter((member) => member.active);
  const reviewers = activeMembers.filter((member) => governancePermissions(member.role).includes("reviewWork"));
  const approvers = activeMembers.filter((member) => governancePermissions(member.role).includes("approveWork"));
  const canManageMembers = governanceMemberCan(governance, activeId, "manageMembers") || governance.members.length === 0;
  const canManageReviews = governanceMemberCan(governance, activeId, "manageReviews");
  const canCreateBaselines = governanceMemberCan(governance, activeId, "createBaselines");
  const establishingFirstOwner = governance.members.length === 0;
  const nameForMember = (id: string | undefined) => id ? memberNames.get(id) ?? "Unknown member" : "Unassigned";

  function commit(change: (current: Project) => Project, success: string): boolean {
    try {
      app.commitGovernance(change);
      app.toast(success, "success");
      return true;
    } catch (error) {
      app.toast(error instanceof Error ? error.message : String(error), "error");
      return false;
    }
  }

  function addMember() {
    const committed = commit(
      (current) => addGovernanceMember(current, {
        name: memberDraft.name,
        email: memberDraft.email,
        role: establishingFirstOwner ? "owner" : memberDraft.role,
      }, activeId),
      "Governance member added",
    );
    if (committed) setMemberDraft({ name: "", email: "", role: "reviewer" });
  }

  function createReview() {
    const committed = commit((current) => createGovernanceReview(current, {
      title: reviewDraft.title,
      scope: reviewDraft.scope,
      reviewerId: reviewDraft.reviewerId,
      approverId: reviewDraft.approverId || undefined,
      dueAt: reviewDraft.dueAt ? new Date(`${reviewDraft.dueAt}T23:59:59`).toISOString() : undefined,
    }, activeId), "Review assigned");
    if (committed) setReviewDraft({ title: "", scope: "project", reviewerId: "", approverId: "", dueAt: "" });
  }

  function transitionReview(reviewId: string, status: GovernanceReviewStatus) {
    const committed = commit(
      (current) => setGovernanceReviewStatus(current, reviewId, status, activeId, reviewNotes[reviewId]),
      `Review moved to ${GOVERNANCE_REVIEW_STATUS_LABELS[status].toLowerCase()}`,
    );
    if (committed) setReviewNotes((notes) => ({ ...notes, [reviewId]: "" }));
  }

  function createBaseline() {
    const committed = commit(
      (current) => createProjectBaseline(current, baselineDraft, activeId),
      "Baseline sealed",
    );
    if (committed) setBaselineDraft({ name: "", note: "" });
  }

  return (
    <div className="governance-page">
      <header className="governance-titlebar">
        <div>
          <span className="eyebrow">Enterprise control plane</span>
          <h1>Governance &amp; Reviews</h1>
          <p>Exchange authenticated team approvals and maintain local review history and release baselines.</p>
        </div>
        <div className="governance-actor">
          <span>Local role</span>
          {activeMembers.length ? (
            <Select
              aria-label="Active governance identity"
              value={activeId ?? ""}
              onChange={(event) => commit((current) => selectGovernanceActor(current, event.target.value), "Active governance identity changed")}
              options={activeMembers.map((member) => ({ value: member.id, label: `${member.name} · ${GOVERNANCE_ROLE_LABELS[member.role]}` }))}
            />
          ) : <b>Owner setup required</b>}
          {active && <small>{governancePermissions(active.role).map((permission) => PERMISSION_LABELS[permission]).join(" · ")}</small>}
        </div>
      </header>

      <TeamApprovalsPanel key={project.id} />

      <div className={`governance-integrity ${summary.integrity.valid ? "is-valid" : "is-broken"}`} role="status">
        {summary.integrity.valid ? <IconCheck size={18} /> : <IconWarning size={18} />}
        <div>
          <b>{summary.integrity.valid ? "Immutable history verified" : "History integrity failure"}</b>
          <span>{summary.integrity.valid ? `${summary.auditEntries} hash-chained event${summary.auditEntries === 1 ? "" : "s"}; SHA-256 continuity intact.` : summary.integrity.reason}</span>
        </div>
        <code>{governance.auditLog[governance.auditLog.length - 1]?.hash.slice(0, 16)}…</code>
      </div>

      <div className="governance-metrics">
        <div><span>Active members</span><b>{summary.activeMembers}</b><small>role-controlled identities</small></div>
        <div><span>Open reviews</span><b>{summary.openReviews}</b><small>awaiting independent action</small></div>
        <div><span>Approved</span><b>{summary.approvedReviews}</b><small>completed review gates</small></div>
        <div><span>Baselines</span><b>{summary.baselines}</b><small>sealed assessment copies</small></div>
      </div>

      <div className="governance-toolbar">
        <Tabs
          panelId={tabPanelId} label="Local governance sections"
          tabs={[
            { id: "roles", label: <>Roles <span className="tab-count">{summary.activeMembers}</span></> },
            { id: "reviews", label: <>Reviews <span className="tab-count">{governance.reviews.length}</span></> },
            { id: "baselines", label: <>Baselines <span className="tab-count">{summary.baselines}</span></> },
            { id: "history", label: <>History <span className="tab-count">{summary.auditEntries}</span></> },
          ]}
          active={tab}
          onChange={(value) => setTab(value as GovernanceTab)}
        />
      </div>

      {tab === "roles" && (
        <div className="governance-grid" {...tabPanelProps(tabPanelId, tab)}>
          <section className="governance-panel">
            <div className="governance-panel-head"><div><span>Project members</span><b>Role assignments</b></div><Pill>{activeMembers.length} active</Pill></div>
            {governance.members.length === 0 ? (
              <div className="governance-setup-callout"><IconShield size={22} /><div><b>Establish the project owner</b><p>The first member becomes the owner and unlocks controlled role assignment.</p></div></div>
            ) : (
              <div className="governance-member-list">
                {governance.members.map((member) => (
                  <article className={`governance-member ${member.active ? "" : "is-inactive"}`} key={member.id}>
                    <span className="governance-avatar" aria-hidden="true">{member.name.slice(0, 2).toUpperCase()}</span>
                    <div><b>{member.name}</b><small>{member.email || "No email recorded"}</small></div>
                    <Select
                      aria-label={`Role for ${member.name}`}
                      disabled={!canManageMembers || !member.active}
                      value={member.role}
                      onChange={(event) => commit((current) => changeGovernanceMemberRole(current, member.id, event.target.value as GovernanceRole, activeId), `${member.name}'s role updated`)}
                      options={ROLE_OPTIONS}
                    />
                    {member.active ? (
                      <Button variant="ghost" size="sm" disabled={!canManageMembers} onClick={() => commit((current) => deactivateGovernanceMember(current, member.id, activeId), `${member.name} deactivated`)}>Deactivate</Button>
                    ) : <Pill>Inactive</Pill>}
                  </article>
                ))}
              </div>
            )}
          </section>

          <aside className="governance-panel governance-side-panel">
            <div className="governance-panel-head"><div><span>Controlled action</span><b>Add member</b></div><IconPlus size={18} /></div>
            <div className="governance-form">
              <Field label="Full name"><TextInput value={memberDraft.name} onChange={(event) => setMemberDraft((draft) => ({ ...draft, name: event.target.value }))} placeholder="Name or accountable team" /></Field>
              <Field label="Email" hint="Optional for this local-first foundation"><TextInput type="email" value={memberDraft.email} onChange={(event) => setMemberDraft((draft) => ({ ...draft, email: event.target.value }))} placeholder="name@company.com" /></Field>
              <Field label="Role"><Select disabled={governance.members.length === 0} value={governance.members.length === 0 ? "owner" : memberDraft.role} onChange={(event) => setMemberDraft((draft) => ({ ...draft, role: event.target.value as GovernanceRole }))} options={ROLE_OPTIONS} /></Field>
              <Button icon={<IconPlus size={16} />} disabled={!canManageMembers || !memberDraft.name.trim()} onClick={addMember}>Add member</Button>
            </div>
            <div className="governance-role-matrix">
              <span>Role permissions</span>
              {(Object.keys(GOVERNANCE_ROLE_LABELS) as GovernanceRole[]).map((role) => (
                <div key={role}><b>{GOVERNANCE_ROLE_LABELS[role]}</b><small>{governancePermissions(role).map((permission) => PERMISSION_LABELS[permission]).join(" · ")}</small></div>
              ))}
            </div>
          </aside>
        </div>
      )}

      {tab === "reviews" && (
        <div className="governance-grid" {...tabPanelProps(tabPanelId, tab)}>
          <section className="governance-panel">
            <div className="governance-panel-head"><div><span>Independent gates</span><b>Review queue</b></div><Pill tone={summary.openReviews ? "warn" : "success"}>{summary.openReviews} open</Pill></div>
            {governance.reviews.length === 0 ? (
              <div className="governance-empty"><IconBadgeCheck size={24} /><b>No reviews assigned</b><span>Create a scoped review with separate reviewer and approver accountability.</span></div>
            ) : (
              <div className="governance-review-list">
                {[...governance.reviews].reverse().map((review) => (
                  <article className="governance-review" key={review.id}>
                    <div className="governance-review-head"><div><span>{SCOPE_OPTIONS.find((scope) => scope.value === review.scope)?.label}</span><b>{review.title}</b></div><Pill tone={statusTone(review.status)}>{GOVERNANCE_REVIEW_STATUS_LABELS[review.status]}</Pill></div>
                    <div className="governance-review-assignments">
                      <span>Reviewer <b>{nameForMember(review.reviewerId)}</b></span>
                      <span>Approver <b>{nameForMember(review.approverId)}</b></span>
                      <span>Due <b>{review.dueAt ? shortDate(review.dueAt) : "Not set"}</b></span>
                    </div>
                    {review.decisionNote && <p className="governance-decision-note">{review.decisionNote}</p>}
                    {!(["approved", "cancelled"] as GovernanceReviewStatus[]).includes(review.status) && (
                      <div className="governance-review-actions">
                        <TextInput aria-label={`Decision note for ${review.title}`} value={reviewNotes[review.id] ?? ""} onChange={(event) => setReviewNotes((notes) => ({ ...notes, [review.id]: event.target.value }))} placeholder="Decision note (required for approval or changes)" />
                        {review.status === "open" && <Button size="sm" disabled={activeId !== review.reviewerId} onClick={() => transitionReview(review.id, "inReview")}>Start review</Button>}
                        {review.status === "changesRequested" && <Button size="sm" disabled={activeId !== review.reviewerId} onClick={() => transitionReview(review.id, "inReview")}>Resume review</Button>}
                        {review.status === "inReview" && <Button variant="subtle" size="sm" disabled={activeId !== review.reviewerId || !(reviewNotes[review.id]?.trim())} onClick={() => transitionReview(review.id, "changesRequested")}>Request changes</Button>}
                        {review.status === "inReview" && <Button size="sm" disabled={activeId !== review.approverId || !(reviewNotes[review.id]?.trim())} onClick={() => transitionReview(review.id, "approved")}>Approve</Button>}
                        <Button variant="ghost" size="sm" disabled={!canManageReviews} onClick={() => transitionReview(review.id, "cancelled")}>Cancel</Button>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
          <aside className="governance-panel governance-side-panel">
            <div className="governance-panel-head"><div><span>Controlled action</span><b>Assign review</b></div><IconBadgeCheck size={18} /></div>
            <div className="governance-form">
              <Field label="Review title"><TextInput value={reviewDraft.title} onChange={(event) => setReviewDraft((draft) => ({ ...draft, title: event.target.value }))} placeholder="Release readiness review" /></Field>
              <Field label="Scope"><Select value={reviewDraft.scope} onChange={(event) => setReviewDraft((draft) => ({ ...draft, scope: event.target.value as GovernanceReviewScope }))} options={SCOPE_OPTIONS} /></Field>
              <Field label="Independent reviewer"><Select value={reviewDraft.reviewerId} onChange={(event) => setReviewDraft((draft) => ({ ...draft, reviewerId: event.target.value }))} options={[{ value: "", label: "Select reviewer" }, ...reviewers.map((member) => ({ value: member.id, label: member.name }))]} /></Field>
              <Field label="Approver"><Select value={reviewDraft.approverId} onChange={(event) => setReviewDraft((draft) => ({ ...draft, approverId: event.target.value }))} options={[{ value: "", label: "Select approver" }, ...approvers.filter((member) => member.id !== reviewDraft.reviewerId).map((member) => ({ value: member.id, label: member.name }))]} /></Field>
              <Field label="Due date"><TextInput type="date" value={reviewDraft.dueAt} onChange={(event) => setReviewDraft((draft) => ({ ...draft, dueAt: event.target.value }))} /></Field>
              <Button disabled={!canManageReviews || !reviewDraft.title.trim() || !reviewDraft.reviewerId || !reviewDraft.approverId} onClick={createReview}>Assign independent review</Button>
            </div>
          </aside>
        </div>
      )}

      {tab === "baselines" && (
        <div className="governance-grid" {...tabPanelProps(tabPanelId, tab)}>
          <section className="governance-panel">
            <div className="governance-panel-head"><div><span>Release evidence</span><b>Sealed baselines</b></div><Pill>{summary.baselines} sealed</Pill></div>
            {governance.baselines.length === 0 ? (
              <div className="governance-empty"><IconFile size={24} /><b>No baseline sealed</b><span>Seal a baseline at a review or release milestone, then compare later changes against it in Risk register, Changes.</span></div>
            ) : (
              <div className="governance-baseline-list">
                {[...governance.baselines].reverse().map((baseline) => {
                  const valid = baselineIntegrity.get(baseline.id) === true;
                  return <article className="governance-baseline" key={baseline.id}>
                    <div className="governance-baseline-icon"><IconFile size={20} /></div>
                    <div><span>{shortDate(baseline.createdAt)} · {nameForMember(baseline.createdBy)}</span><b>{baseline.name}</b>{baseline.note && <p>{baseline.note}</p>}<code>sha256:{baseline.digest}</code></div>
                    <Pill tone={valid ? "success" : "danger"}>{valid ? "Verified" : "Mismatch"}</Pill>
                  </article>;
                })}
              </div>
            )}
          </section>
          <aside className="governance-panel governance-side-panel">
            <div className="governance-panel-head"><div><span>Controlled action</span><b>Seal baseline</b></div><IconShield size={18} /></div>
            <div className="governance-warning"><IconWarning size={17} /><span>{BASELINE_EXPLANATION} A later correction is sealed as a new baseline.</span></div>
            <div className="governance-form">
              <Field label="Baseline name"><TextInput value={baselineDraft.name} onChange={(event) => setBaselineDraft((draft) => ({ ...draft, name: event.target.value }))} placeholder="Design freeze R1" /></Field>
              <Field label="Release note"><TextArea rows={4} value={baselineDraft.note} onChange={(event) => setBaselineDraft((draft) => ({ ...draft, note: event.target.value }))} placeholder="Review decision, release scope, and known constraints" /></Field>
              <Button disabled={!canCreateBaselines || !baselineDraft.name.trim()} onClick={createBaseline}>Seal baseline</Button>
            </div>
          </aside>
        </div>
      )}

      {tab === "history" && (
        <section className="governance-panel governance-history-panel" {...tabPanelProps(tabPanelId, tab)}>
          <div className="governance-panel-head"><div><span>Append-only ledger</span><b>Immutable governance history</b></div><Pill tone={summary.integrity.valid ? "success" : "danger"}>{summary.integrity.valid ? "Chain verified" : "Chain broken"}</Pill></div>
          <div className="governance-history-list">
            {[...governance.auditLog].reverse().map((entry) => (
              <article className="governance-history-entry" key={entry.id}>
                <span className="governance-sequence">#{entry.sequence}</span>
                <div><span>{shortDate(entry.occurredAt)} · {nameForMember(entry.actorId)}</span><b>{entry.summary}</b><small>{entry.action} · {entry.entityType}:{entry.entityId}</small></div>
                <code title={entry.hash}>{entry.hash.slice(0, 16)}…</code>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
