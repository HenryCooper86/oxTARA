// ClaimsPanel — ISO/SAE 21434 clause 9.5 cybersecurity claims.
//
// A claim is an argued *assertion* about the item, supported by rationale and evidence —
// distinct from a goal (clause 9.4, see GoalsPanel), which is a required property, and
// distinct from a mitigation, which is a control the model already has.
//
// Acceptance is the one action on this record that must never be a plain field write.
// `acceptClaim` (assurance.ts) is the actual guard: it refuses a blank-or-whitespace
// rationale and reports why instead of silently doing nothing. This panel disables the
// accept control on that same `.trim().length > 0` check (so it never offers a control the
// domain layer would refuse), routes every acceptance through `acceptClaim` regardless, and
// surfaces its `reason` inline whenever the rationale is missing. `acceptClaim` does not
// look at the claim's *current* status, so a rejected claim carrying a rationale can be
// re-accepted — legitimate (an engineer may revisit a rejection once justified), but never
// offered as a plain "Accept" click: a rejected claim gets a distinct two-step re-accept
// confirmation instead, so the transition reads as deliberate in the UI, not incidental.
import React, { useEffect, useState } from "react";
import { useApp } from "../../lib/store";
import { acceptClaim, assuranceReadiness, assuranceState, claimComplete, newClaim } from "../../lib/assurance";
import { CLAIM_STATUS_LABELS, formatDate, nowIso } from "../../lib/engine";
import type { AssuranceState, CybersecurityClaim, CybersecurityClaimStatus, Project } from "../../lib/types";
import { Banner, Button, EmptyState, Field, IconBtn, Pill, Select, TextArea, TextInput } from "../ui";
import { IconCheck, IconPlus, IconTrash, IconWarning } from "../icons";

function statusTone(status: CybersecurityClaimStatus): "success" | "warn" | "danger" {
  if (status === "accepted") return "success";
  if (status === "rejected") return "danger";
  return "warn";
}

export function ClaimsPanel({ project }: { project: Project }) {
  const app = useApp();
  const state = assuranceState(project);
  const readiness = assuranceReadiness(project);
  const [selectedClaimId, setSelectedClaimId] = useState<string | null>(null);

  const goalsWithoutClaimIds = new Set(readiness.checks.find((c) => c.id === "goal-claim-coverage")?.refIds ?? []);
  const goalsWithoutClaim = state.goals.filter((g) => goalsWithoutClaimIds.has(g.id));

  useEffect(() => {
    if (!state.claims.some((c) => c.id === selectedClaimId)) setSelectedClaimId(state.claims[0]?.id ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.claims.map((c) => c.id).join(","), selectedClaimId]);

  // Mirrors GoalsPanel.tsx's pending-selection effect exactly, for "claim"
  // instead of "goal" -- see its comment for the full reasoning (why reading
  // here is safe without racing Assurance.tsx's tab choice, why this runs
  // after the reconcile effect above, and why it's keyed on
  // `app.pendingSelection` rather than `[]`).
  useEffect(() => {
    const pending = app.consumePendingSelection();
    if (pending?.kind === "claim") setSelectedClaimId(pending.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.pendingSelection]);

  const mutateAssurance = (mutate: (s: AssuranceState) => void, label: string) => {
    app.mutateProject((p) => {
      p.assurance = assuranceState(p);
      mutate(p.assurance);
      p.assurance.updatedAt = nowIso();
    }, label);
  };

  const addClaim = (goalId?: string) => {
    const claim = newClaim({ goalId });
    mutateAssurance((s) => { s.claims.push(claim); }, "Add cybersecurity claim");
    setSelectedClaimId(claim.id);
  };

  const removeClaim = (id: string) => {
    mutateAssurance((s) => { s.claims = s.claims.filter((c) => c.id !== id); }, "Delete cybersecurity claim");
  };

  const selected = state.claims.find((c) => c.id === selectedClaimId) ?? null;

  return (
    <>
      <aside className="assurance-nav">
        <div className="assurance-panel-head">
          <div><span>Cybersecurity claims</span><b>{state.claims.length} in analysis</b></div>
          <Button variant="ghost" size="sm" icon={<IconPlus size={13} />} onClick={() => addClaim()}>New</Button>
        </div>
        <div className="assurance-nav-body">
          {goalsWithoutClaim.length > 0 && (
            <Banner tone="danger" icon={<IconWarning size={14} />}>
              <b>{goalsWithoutClaim.length}</b> cybersecurity goal{goalsWithoutClaim.length === 1 ? "" : "s"}{" "}
              {goalsWithoutClaim.length === 1 ? "has" : "have"} no supporting claim:{" "}
              {goalsWithoutClaim.slice(0, 3).map((g) => g.statement.trim() || "Untitled goal").join(", ")}
              {goalsWithoutClaim.length > 3 ? `, +${goalsWithoutClaim.length - 3} more` : ""}.
            </Banner>
          )}
          {state.claims.length === 0 ? (
            <EmptyState
              icon={<IconCheck size={24} />}
              title="No cybersecurity claims yet"
              hint="Argue each cybersecurity goal with supporting evidence and rationale (clause 9.5)."
              action={<Button variant="subtle" icon={<IconPlus size={14} />} onClick={() => addClaim()}>Add claim</Button>}
            />
          ) : (
            <div className="assurance-record-list">
              {state.claims.map((claim) => {
                const goal = claim.goalId ? state.goals.find((g) => g.id === claim.goalId) : undefined;
                return (
                  <button
                    key={claim.id}
                    type="button"
                    className={`assurance-record-row ${selectedClaimId === claim.id ? "active" : ""}`}
                    onClick={() => setSelectedClaimId(claim.id)}
                  >
                    <span className="assurance-record-row-copy">
                      <b>{claim.statement.trim() || "Untitled claim"}</b>
                      <small>{goal ? goal.statement.trim() || "Untitled goal" : claim.goalId ? "Missing goal (deleted)" : "No goal linked"}</small>
                    </span>
                    <span className="assurance-record-row-meta">
                      <Pill tone={statusTone(claim.status)}>{CLAIM_STATUS_LABELS[claim.status]}</Pill>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </aside>

      <main className="assurance-editor">
        {!selected ? (
          <EmptyState
            icon={<IconCheck size={24} />}
            title={state.claims.length ? "Select a claim" : "Build the first cybersecurity claim"}
            hint={state.claims.length
              ? "Choose a claim from the list to edit its statement, rationale and decision."
              : "A claim is an argued assertion supported by rationale — not a required property, and not a mitigation."}
            action={!state.claims.length && <Button variant="subtle" icon={<IconPlus size={14} />} onClick={() => addClaim()}>Add claim</Button>}
          />
        ) : (
          <ClaimEditor
            key={selected.id}
            claim={selected}
            goals={state.goals}
            onDelete={() => removeClaim(selected.id)}
            mutateAssurance={mutateAssurance}
          />
        )}
      </main>
    </>
  );
}

function ClaimEditor({ claim, goals, onDelete, mutateAssurance }: {
  claim: CybersecurityClaim;
  goals: { id: string; statement: string }[];
  onDelete: () => void;
  mutateAssurance: (mutate: (s: AssuranceState) => void, label: string) => void;
}) {
  const app = useApp();
  const [confirmingReaccept, setConfirmingReaccept] = useState(false);

  const mutateClaim = (mutate: (c: CybersecurityClaim) => void, label: string) => {
    mutateAssurance((s) => {
      const target = s.claims.find((c) => c.id === claim.id);
      if (target) mutate(target);
    }, label);
  };

  const complete = claimComplete(claim);
  const rationaleOk = claim.rationale.trim().length > 0;
  // Pure preview of what `acceptClaim` would do right now — never mutates. Used only to
  // read its `reason` for display; the actual accept action below calls it again itself.
  const preview = acceptClaim(claim, claim.decidedBy || undefined);

  const handleAccept = () => {
    const result = acceptClaim(claim, claim.decidedBy || undefined);
    if (!result.accepted) {
      app.toast(result.reason ?? "This claim cannot be accepted.", "error");
      return;
    }
    mutateClaim((c) => {
      c.status = "accepted";
      c.decidedBy = result.claim.decidedBy;
      c.decidedAt = result.claim.decidedAt;
    }, "Accept cybersecurity claim");
    setConfirmingReaccept(false);
    app.toast("Cybersecurity claim accepted", "success");
  };

  const handleReject = () => {
    mutateClaim((c) => {
      c.status = "rejected";
      c.decidedBy = c.decidedBy?.trim() || undefined;
      c.decidedAt = nowIso();
    }, "Reject cybersecurity claim");
    app.toast("Cybersecurity claim rejected", "info");
  };

  const goalOptions = [
    { value: "", label: "— no goal linked —" },
    ...goals.map((g) => ({ value: g.id, label: g.statement.trim() || "Untitled goal" })),
  ];
  if (claim.goalId && !goals.some((g) => g.id === claim.goalId)) {
    goalOptions.push({ value: claim.goalId, label: "Missing goal (deleted)" });
  }

  return (
    <div className="assurance-record-editor-scroll">
      <div className="assurance-record-heading">
        <span>Cybersecurity claim · clause 9.5</span>
        <h3>{claim.statement.trim() || "Untitled cybersecurity claim"}</h3>
        <div className="row justify-between">
          <div className="row-wrap">
            <Pill tone={statusTone(claim.status)}>{CLAIM_STATUS_LABELS[claim.status]}</Pill>
            <Pill tone={complete ? "success" : "warn"}>{complete ? "Complete" : "Needs statement and rationale"}</Pill>
          </div>
          <IconBtn danger icon={<IconTrash size={15} />} title="Delete claim" onClick={onDelete} />
        </div>
      </div>

      <section className="assurance-record-section">
        <div className="assurance-record-section-title"><span>01</span><div><b>Claim</b><small>An argued assertion about the item. Not a goal, not a mitigation.</small></div></div>
        <Field label="Statement">
          <TextArea rows={3} value={claim.statement} onChange={(e) => mutateClaim((c) => { c.statement = e.target.value; }, "Edit claim statement")}
            placeholder="e.g. Independent penetration testing found no exploitable path to bypass firmware signature verification." />
        </Field>
        <Field label="Linked cybersecurity goal (optional)" className="mt-10">
          <Select value={claim.goalId ?? ""} onChange={(e) => mutateClaim((c) => { c.goalId = e.target.value || undefined; }, "Link claim to goal")} options={goalOptions} />
        </Field>
      </section>

      <section className="assurance-record-section">
        <div className="assurance-record-section-title"><span>02</span><div><b>Rationale</b><small>Mandatory. An empty or whitespace-only rationale cannot be accepted.</small></div></div>
        <Field label="Rationale">
          <TextArea rows={5} value={claim.rationale} onChange={(e) => mutateClaim((c) => { c.rationale = e.target.value; }, "Edit claim rationale")}
            placeholder="Explain the evidence and reasoning that supports this claim." />
        </Field>
        <Field label="Decided by (optional)" className="mt-10">
          <TextInput value={claim.decidedBy ?? ""} onChange={(e) => mutateClaim((c) => { c.decidedBy = e.target.value || undefined; }, "Edit claim decision owner")}
            placeholder="Engineer or reviewer recording the decision" />
        </Field>
      </section>

      <section className="assurance-record-section">
        <div className="assurance-record-section-title"><span>03</span><div><b>Acceptance decision</b><small>Accepting requires a rationale — enforced here and by the model&rsquo;s own guard.</small></div></div>

        {claim.decidedAt && <p className="muted-2 small">Last recorded {formatDate(claim.decidedAt)}{claim.decidedBy ? ` by ${claim.decidedBy}` : ""}.</p>}

        {claim.status === "rejected" && confirmingReaccept && (
          <Banner tone="warn" icon={<IconWarning size={14} />}>
            This claim was previously rejected. Re-accepting it is a deliberate override — confirm to proceed.
          </Banner>
        )}

        {!rationaleOk && <small className="claim-hint-danger">{preview.reason}</small>}

        <div className="row justify-between mt-10">
          <div className="row-wrap">
            {claim.status !== "draft" && (
              <Button variant="ghost" size="sm" onClick={() => mutateClaim((c) => { c.status = "draft"; }, "Return claim to draft")}>Return to draft</Button>
            )}
            {claim.status !== "rejected" && (
              <Button variant="ghost" size="sm" onClick={handleReject}>Reject</Button>
            )}
          </div>

          {claim.status === "rejected" ? (
            confirmingReaccept ? (
              <div className="row-wrap">
                <Button variant="ghost" size="sm" onClick={() => setConfirmingReaccept(false)}>Cancel</Button>
                <Button variant="danger" size="sm" icon={<IconCheck size={14} />} disabled={!rationaleOk} onClick={handleAccept}>Confirm re-accept</Button>
              </div>
            ) : (
              <Button variant="subtle" size="sm" icon={<IconWarning size={14} />} onClick={() => setConfirmingReaccept(true)}>Re-accept rejected claim&hellip;</Button>
            )
          ) : (
            <Button variant="accent" size="sm" icon={<IconCheck size={14} />} disabled={!rationaleOk} onClick={handleAccept}>Accept claim</Button>
          )}
        </div>
      </section>
    </div>
  );
}
