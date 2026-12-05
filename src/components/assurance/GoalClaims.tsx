import { useState } from "react";
import { claimSupportsGoal, newClaim } from "../../lib/assurance";
import { CLAIM_STATUS_LABELS } from "../../lib/engine";
import { useApp } from "../../lib/store-context";
import type { AssuranceState, CybersecurityClaim, CybersecurityGoal } from "../../lib/types";
import { Button, Field, Modal, Select, TextArea } from "../ui";

interface Props {
  goal: CybersecurityGoal;
  claims: CybersecurityClaim[];
  mutateAssurance: (mutate: (state: AssuranceState) => void, label: string) => void;
}

export function GoalClaims({ goal, claims, mutateAssurance }: Props) {
  const app = useApp();
  const linked = claims.filter(claim => claim.goalId === goal.id);
  const available = claims.filter(claim => claim.status === "draft" && !claim.goalId);
  const [adding, setAdding] = useState(false);
  const [choice, setChoice] = useState("");
  const [statement, setStatement] = useState("");

  function openClaim(claim: CybersecurityClaim) {
    app.setPendingSelection({
      kind: "claim", id: claim.id, label: claim.statement || "Untitled claim",
      context: goal.statement, view: "assurance",
    });
  }

  function begin() {
    setChoice(available.length ? "" : "new");
    setStatement("");
    setAdding(true);
  }

  const existing = available.find(claim => choice === `claim:${claim.id}`);
  const creating = choice === "new";
  function save() {
    const claim = creating && statement.trim() ? newClaim({ statement: statement.trim(), goalId: goal.id }) : existing;
    if (!claim) return;
    mutateAssurance(state => {
      if (!state.goals.some(entry => entry.id === goal.id)) return;
      if (creating) state.claims.push(claim);
      else {
        const draft = state.claims.find(entry => entry.id === claim.id);
        if (draft?.status === "draft" && !draft.goalId) draft.goalId = goal.id;
      }
    }, creating ? "Add claim for cybersecurity goal" : "Link draft claim to cybersecurity goal");
    setAdding(false);
    openClaim(claim);
  }

  return <section className="assurance-record-section" aria-label="Claims linked to goal">
    <div className="row justify-between">
      <b>Linked claims</b>
      <Button size="sm" variant="subtle" onClick={begin}>Add supporting claim</Button>
    </div>
    {!linked.some(claimSupportsGoal) && <p className="small">This goal has no supporting claim.</p>}
    {linked.length > 0 && <ul className="report-assessment-list">
      {linked.map(claim => <li key={claim.id}>
        <button type="button" onClick={() => openClaim(claim)}>
          {claim.statement.trim() || "Untitled claim"} · {CLAIM_STATUS_LABELS[claim.status]} · {claim.id}
        </button>
      </li>)}
    </ul>}
    {adding && <Modal open title="Add supporting claim" onClose={() => setAdding(false)} footer={<>
      <Button variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>
      <Button onClick={save} disabled={creating ? !statement.trim() : !existing}>
        {creating ? "Create draft claim" : "Link draft claim"}
      </Button>
    </>}>
      <p>{goal.statement.trim() || "Untitled goal"} · {goal.id}</p>
      {available.length > 0 && <Field label="Supporting claim">
        <Select autoFocus value={choice} onChange={event => setChoice(event.target.value)} options={[
          { value: "", label: "Choose a claim" },
          ...available.map(claim => ({ value: `claim:${claim.id}`, label: `${claim.statement.trim() || "Untitled claim"} · ${claim.id}` })),
          { value: "new", label: "Create a new claim" },
        ]} />
      </Field>}
      {creating && <Field label="New claim statement">
        <TextArea autoFocus={!available.length} value={statement} onChange={event => setStatement(event.target.value)} />
      </Field>}
    </Modal>}
  </section>;
}
