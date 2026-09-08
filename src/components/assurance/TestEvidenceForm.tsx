// The one form that seals a test-evidence record. Continuous Assurance's evidence tab and
// the Controls register's "Record evidence…" modal both render this, unmodified, so the
// fields, the Linked-controls picker and the seal button behave identically everywhere a
// user can record evidence -- there is exactly one place this logic can drift.
import { useState } from "react";
import { useApp } from "../../lib/store";
import { recordTestEvidence, TEST_EVIDENCE_OUTCOME_LABELS, TEST_EVIDENCE_TYPE_LABELS } from "../../lib/continuous-assurance";
import { governanceMemberCan } from "../../lib/governance";
import { recordRef } from "../../lib/record-refs";
import type { Project, TestEvidenceOutcome, TestEvidenceType } from "../../lib/types";
import { Button, Field, RecordRef, Select, TextArea, TextInput } from "../ui";

export interface TestEvidenceDraft {
  title: string; type: TestEvidenceType; outcome: TestEvidenceOutcome; tool: string; executedAt: string;
  artifactUri: string; artifactHash: string; componentId: string; vulnerabilityId: string; notes: string; controlIds: string[];
}

/** The seal button is enabled only with a title, an execution time and the recordEvidence permission. */
export function evidenceFormCanSeal(draft: Pick<TestEvidenceDraft, "title" | "executedAt">, canRecord: boolean): boolean {
  return canRecord && draft.title.trim().length > 0 && draft.executedAt.length > 0;
}

export function TestEvidenceForm({ project, initialControlIds = [], lockedControlIds = [], onSealed }: {
  project: Project; initialControlIds?: string[]; lockedControlIds?: string[]; onSealed?: () => void;
}) {
  const app = useApp();
  const state = project.continuousAssurance;
  const governance = project.governance;
  const activeId = governance?.activeMemberId;
  const canRecordEvidence = governance ? governanceMemberCan(governance, activeId, "recordEvidence") : false;
  const locked = new Set(lockedControlIds);
  const [draft, setDraft] = useState<TestEvidenceDraft>(() => ({
    title: "", type: "integration", outcome: "passed", tool: "", executedAt: new Date().toISOString().slice(0, 16),
    artifactUri: "", artifactHash: "", componentId: "", vulnerabilityId: "", notes: "", controlIds: [...new Set(initialControlIds)],
  }));
  const set = <K extends keyof TestEvidenceDraft>(key: K, value: TestEvidenceDraft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const toggleControl = (id: string) => setDraft((current) => ({
    ...current, controlIds: current.controlIds.includes(id) ? current.controlIds.filter((x) => x !== id) : [...current.controlIds, id],
  }));

  const seal = () => {
    try {
      app.commitContinuousAssurance((current) => recordTestEvidence(current, {
        title: draft.title, type: draft.type, outcome: draft.outcome, tool: draft.tool,
        executedAt: new Date(draft.executedAt).toISOString(), artifactUri: draft.artifactUri, artifactHash: draft.artifactHash, notes: draft.notes,
        componentIds: draft.componentId ? [draft.componentId] : [],
        vulnerabilityIds: draft.vulnerabilityId ? [draft.vulnerabilityId] : [],
        controlIds: draft.controlIds,
      }, activeId));
      app.toast("Test evidence sealed", "success");
      setDraft((current) => ({ ...current, title: "", tool: "", artifactUri: "", artifactHash: "", componentId: "", vulnerabilityId: "", notes: "", controlIds: current.controlIds.filter((id) => locked.has(id)) }));
      onSealed?.();
    } catch (error) {
      app.toast(error instanceof Error ? error.message : String(error), "error");
    }
  };

  const controls = project.controls ?? [];
  return (
    <div className="continuous-form">
      <Field label="Evidence title"><TextInput value={draft.title} onChange={(e) => set("title", e.target.value)} placeholder="TLS regression suite" /></Field>
      <div className="continuous-form-row">
        <Field label="Type"><Select value={draft.type} onChange={(e) => set("type", e.target.value as TestEvidenceType)} options={(Object.keys(TEST_EVIDENCE_TYPE_LABELS) as TestEvidenceType[]).map((t) => ({ value: t, label: TEST_EVIDENCE_TYPE_LABELS[t] }))} /></Field>
        <Field label="Outcome"><Select value={draft.outcome} onChange={(e) => set("outcome", e.target.value as TestEvidenceOutcome)} options={(Object.keys(TEST_EVIDENCE_OUTCOME_LABELS) as TestEvidenceOutcome[]).map((o) => ({ value: o, label: TEST_EVIDENCE_OUTCOME_LABELS[o] }))} /></Field>
      </div>
      <Field label="Executed at"><TextInput type="datetime-local" value={draft.executedAt} onChange={(e) => set("executedAt", e.target.value)} /></Field>
      <Field label="Tool or lab"><TextInput value={draft.tool} onChange={(e) => set("tool", e.target.value)} placeholder="pytest 8.3 / supplier lab" /></Field>
      <Field label="Linked controls">
        {controls.length ? (
          <div className="col gap-4">
            {controls.map((control) => (
              <label key={control.id} className="row gap-8">
                <input type="checkbox" checked={draft.controlIds.includes(control.id)} disabled={locked.has(control.id)} onChange={() => toggleControl(control.id)} />
                <span className="small"><RecordRef value={recordRef(project, control.id)} /> · {control.title}</span>
              </label>
            ))}
          </div>
        ) : <span className="muted small">No controls in the registry yet</span>}
      </Field>
      <Field label="Linked component"><Select value={draft.componentId} onChange={(e) => set("componentId", e.target.value)} options={[{ value: "", label: "Project-wide" }, ...(state?.components ?? []).map((c) => ({ value: c.id, label: `${c.name} ${c.version}` }))]} /></Field>
      <Field label="Linked CVE"><Select value={draft.vulnerabilityId} onChange={(e) => set("vulnerabilityId", e.target.value)} options={[{ value: "", label: "No CVE link" }, ...(state?.vulnerabilities ?? []).map((v) => ({ value: v.id, label: v.cveId }))]} /></Field>
      <Field label="Artifact URI"><TextInput value={draft.artifactUri} onChange={(e) => set("artifactUri", e.target.value)} placeholder="artifact://ci/run/1842" /></Field>
      <Field label="Artifact hash"><TextInput value={draft.artifactHash} onChange={(e) => set("artifactHash", e.target.value)} placeholder="sha256:…" /></Field>
      <Field label="Notes"><TextArea rows={3} value={draft.notes} onChange={(e) => set("notes", e.target.value)} /></Field>
      <Button disabled={!evidenceFormCanSeal(draft, canRecordEvidence)} onClick={seal}>Seal evidence record</Button>
    </div>
  );
}
