// ClaimsPanel — ISO/SAE 21434 clause 9.5 cybersecurity claims.
//
// A claim is an argued *assertion* about the item, supported by rationale and evidence —
// distinct from a goal (clause 9.4, see GoalsPanel), which is a required property, and
// distinct from a mitigation, which is a control the model already has.
//
import React, { useEffect, useState } from "react";
import { useRecordHeading } from "./use-record-heading";
import { useApp } from "../../lib/store";
import { acceptClaim, assuranceReadiness, assuranceState, claimAcceptanceProblem, claimComplete, consumeAssuranceSelection, newClaim, returnClaimToDraft } from "../../lib/assurance";
import { CLAIM_STATUS_LABELS, formatDate, nowIso } from "../../lib/engine";
import type { AssuranceState, CybersecurityClaim, CybersecurityClaimStatus, Project } from "../../lib/types";
import { Banner, Button, EmptyState, Field, IconBtn, Pill, Select, TextArea, TextInput } from "../ui";
import { IconCheck, IconPlus, IconTrash, IconWarning } from "../icons";

/** DOM id of a claim's row in the nav list — the scroll-into-view effect's target.
 *  Exported for the same reason as `goalRowDomId` (GoalsPanel.tsx): so the test can
 *  read the rendered row back off its own id instead of trusting the two sites match. */
export function claimRowDomId(claimId: string): string {
  return `assurance-claim-row-${claimId}`;
}

function statusTone(status: CybersecurityClaimStatus): "success" | "warn" | "danger" {
  if (status === "accepted") return "success";
  if (status === "rejected") return "danger";
  return "warn";
}

export function ClaimsPanel({ project }: { project: Project }) {
  const app = useApp();
  const state = assuranceState(project);
  const readiness = assuranceReadiness(project, app.feasibilityMethod);
  const [selectedClaimId, setSelectedClaimId] = useState<string | null>(null);
  const { heading, requestFocus } = useRecordHeading(selectedClaimId);

  const goalsWithoutClaimIds = new Set(readiness.checks.find((c) => c.id === "goal-claim-coverage")?.refIds ?? []);
  const goalsWithoutClaim = state.goals.filter((g) => goalsWithoutClaimIds.has(g.id));

  // Use the latest selection when mount effects replay after a report or search link opens.
  useEffect(() => {
    setSelectedClaimId(current => state.claims.some(entry => entry.id === current) ? current : state.claims[0]?.id ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.claims.map(entry => entry.id).join(",")]);

  // Mirrors GoalsPanel.tsx's pending-selection effect exactly, for "claim"
  // instead of "goal" -- see its comment for the full reasoning (why this runs
  // after the reconcile effect above, why it's keyed on `app.pendingSelection`
  // rather than `[]`, and above all why `consumeAssuranceSelection`'s guard
  // must not be dropped back to an unconditional consume: this panel sitting
  // mounted while a *goal* hit arrives is the exact case that opened the wrong
  // record in the editor).
  useEffect(() => {
    const id = consumeAssuranceSelection(app.pendingSelection, "claim", app.consumePendingSelection);
    if (id) {
      setSelectedClaimId(id);
      requestFocus(id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.pendingSelection]);

  // Scrolls the selected row into view -- see GoalsPanel.tsx's counterpart for
  // why this exists, why it's deferred a frame, and why `block: "nearest"`
  // makes keying on the selected id (not only on search hits) harmless.
  useEffect(() => {
    if (!selectedClaimId) return;
    if (typeof document === "undefined" || typeof requestAnimationFrame === "undefined") return;
    const raf = requestAnimationFrame(() => {
      document.getElementById(claimRowDomId(selectedClaimId))?.scrollIntoView({ block: "nearest" });
    });
    return () => cancelAnimationFrame(raf);
  }, [selectedClaimId]);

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
                    id={claimRowDomId(claim.id)}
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
            headingRef={heading}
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

function ClaimEditor({ headingRef, claim, goals, onDelete, mutateAssurance }: {
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  claim: CybersecurityClaim;
  goals: { id: string; statement: string }[];
  onDelete: () => void;
  mutateAssurance: (mutate: (s: AssuranceState) => void, label: string) => void;
}) {
  const referenceId = React.useId();
  const app = useApp();
  const goal = goals.find(entry => entry.id === claim.goalId);
  const decided = claim.status !== "draft";
  const history = claim.decisionHistory ?? [];
  const statementRef = React.useRef<HTMLTextAreaElement>(null);
  const focusRevision = React.useRef(false);

  useEffect(() => {
    if (focusRevision.current && !decided) {
      statementRef.current?.focus();
      focusRevision.current = false;
    }
  }, [decided]);

  const updateDraft = (mutate: (c: CybersecurityClaim) => void, label: string) => {
    mutateAssurance((s) => {
      const target = s.claims.find((c) => c.id === claim.id);
      if (target?.status === "draft") mutate(target);
    }, label);
  };

  const complete = claimComplete(claim);
  const acceptanceProblem = claimAcceptanceProblem(claim.statement, claim.rationale);

  const revise = () => {
    focusRevision.current = true;
    mutateAssurance((s) => {
      s.claims = s.claims.map(c => c.id === claim.id ? returnClaimToDraft(c) : c);
    }, "Return claim to draft");
  };

  const handleAccept = () => {
    updateDraft(c => {
      const result = acceptClaim(c);
      if (result.accepted) Object.assign(c, result.claim);
    }, "Accept cybersecurity claim");
  };

  const handleReject = () => {
    updateDraft(c => {
      c.status = "rejected";
      c.decidedBy = c.decidedBy?.trim() || undefined;
      c.decidedAt = nowIso();
    }, "Reject cybersecurity claim");
  };

  const goalOptions = [
    { value: "", label: "— no goal linked —" },
    ...goals.map((g) => ({ value: g.id, label: `${g.statement.trim() || "Untitled goal"} · ${g.id}` })),
  ];
  if (claim.goalId && !goals.some((g) => g.id === claim.goalId)) {
    goalOptions.push({ value: claim.goalId, label: `Missing goal (deleted) · ${claim.goalId}` });
  }

  return (
    <div className="assurance-record-editor-scroll">
      <div className="assurance-record-heading">
        <span id={referenceId}>Cybersecurity claim · clause 9.5 · <code>{claim.id}</code></span>
        <h3 ref={headingRef} tabIndex={-1} aria-describedby={referenceId}>{claim.statement.trim() || "Untitled cybersecurity claim"}</h3>
        <div className="row justify-between">
          <div className="row-wrap">
            <Pill tone={statusTone(claim.status)}>{CLAIM_STATUS_LABELS[claim.status]}</Pill>
            <Pill tone={complete ? "success" : "warn"}>{complete ? "Complete" : "Needs statement and rationale"}</Pill>
          </div>
          <IconBtn danger icon={<IconTrash size={15} />} title="Delete claim" onClick={onDelete} />
        </div>
        {decided && <div className="row-wrap mt-10">
          <Button variant="subtle" size="sm" onClick={revise}>Return to draft</Button>
          <small>Start a revision and keep this decision in the claim history.</small>
        </div>}
      </div>

      <section className="assurance-record-section">
        <div className="assurance-record-section-title"><span>01</span><div><b>Claim</b><small>An argued assertion about the item. Not a goal, not a mitigation.</small></div></div>
        <Field label="Statement">
          <TextArea ref={statementRef} readOnly={decided} rows={3} value={claim.statement} onChange={(e) => updateDraft((c) => { c.statement = e.target.value; }, "Edit claim statement")}
            placeholder="e.g. Independent penetration testing found no exploitable path to bypass firmware signature verification." />
        </Field>
        <Field label="Linked cybersecurity goal (optional)" className="mt-10">
          <Select disabled={decided} value={claim.goalId ?? ""} onChange={(e) => updateDraft((c) => { c.goalId = e.target.value || undefined; }, "Link claim to goal")} options={goalOptions} />
        </Field>
        {goal && <Button size="sm" variant="ghost" onClick={() => app.setPendingSelection({
          kind: "goal", id: goal.id, label: goal.statement || "Untitled goal", context: claim.statement, view: "assurance",
        })}>Open linked goal</Button>}
      </section>

      <section className="assurance-record-section">
        <div className="assurance-record-section-title"><span>02</span><div><b>Rationale</b><small>Mandatory. An empty or whitespace-only rationale cannot be accepted.</small></div></div>
        <Field label="Rationale">
          <TextArea readOnly={decided} rows={5} value={claim.rationale} onChange={(e) => updateDraft((c) => { c.rationale = e.target.value; }, "Edit claim rationale")}
            placeholder="Explain the evidence and reasoning that supports this claim." />
        </Field>
        <Field label="Decided by (optional)" className="mt-10">
          <TextInput readOnly={decided} value={claim.decidedBy ?? ""} onChange={(e) => updateDraft((c) => { c.decidedBy = e.target.value || undefined; }, "Edit claim decision owner")}
            placeholder="Engineer or reviewer recording the decision" />
        </Field>
      </section>

      <section className="assurance-record-section">
        <div className="assurance-record-section-title"><span>03</span><div><b>Review decision</b></div></div>
        {decided ? (
          <p role="status">{CLAIM_STATUS_LABELS[claim.status]} · {claim.decidedBy || "Reviewer unrecorded"} · {formatDate(claim.decidedAt) || "Date unrecorded"}</p>
        ) : (
          <>
            {acceptanceProblem && <p className="claim-hint-danger">{acceptanceProblem}</p>}
            <div className="row-wrap">
              <Button variant="ghost" size="sm" onClick={handleReject}>Reject</Button>
              <Button variant="accent" size="sm" icon={<IconCheck size={14} />} disabled={!!acceptanceProblem} onClick={handleAccept}>Accept claim</Button>
            </div>
          </>
        )}
      </section>
      {history.length > 0 && (
        <details className="assurance-record-section claim-decision-history">
          <summary>Previous decisions ({history.length})</summary>
          <ol reversed>
            {history.slice().reverse().map((decision, index) => (
              <li key={history.length - index}>
                <p><b>{CLAIM_STATUS_LABELS[decision.status]}</b> · {decision.decidedBy || "Reviewer unrecorded"} · {formatDate(decision.decidedAt) || "Date unrecorded"}</p>
                <dl>
                  <dt>Statement</dt><dd>{decision.statement || "Statement unrecorded"}</dd>
                  <dt>Rationale</dt><dd>{decision.rationale || "Rationale unrecorded"}</dd>
                  <dt>Linked goal at decision</dt><dd>{decision.goalId || "No goal linked"}</dd>
                </dl>
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}
