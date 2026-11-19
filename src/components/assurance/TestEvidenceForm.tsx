// The one form that seals a test-evidence record. Continuous Assurance's evidence tab and
// the Controls register's "Record evidence…" modal both render this, unmodified, so the
// fields, the Linked-controls picker and the seal button behave identically everywhere a
// user can record evidence -- there is exactly one place this logic can drift.
import { useMemo, useRef, useState } from "react";
import { useApp, persistenceErrorMessage } from "../../lib/store";
import { recordTestEvidence, TEST_EVIDENCE_OUTCOME_LABELS, TEST_EVIDENCE_TYPE_LABELS } from "../../lib/continuous-assurance";
import { addGovernanceMember, governanceMemberCan, selectGovernanceActor } from "../../lib/governance";
import { collectThreatSearchHits, rankSearchHits } from "../../lib/search";
import { recordRef } from "../../lib/record-refs";
import type { Project, TestEvidenceOutcome, TestEvidenceType } from "../../lib/types";
import { Button, Field, RecordRef, Select, TextArea, TextInput } from "../ui";

export interface TestEvidenceDraft {
  title: string; type: TestEvidenceType; outcome: TestEvidenceOutcome | ""; tool: string; executedAt: string;
  testedBuild: string; artifactUri: string; artifactHash: string; componentId: string; vulnerabilityId: string; notes: string; controlIds: string[]; threatIds: string[];
}

/** The toast the component seals with -- pinned here so the component and its test read
 *  the exact same string instead of two copies that could quietly drift apart. */
export const EVIDENCE_SEALED_TOAST = "Test evidence sealed";

/** The seal button is enabled only with a title, an execution time, a selected outcome and recording permission. */
export function evidenceFormCanSeal(draft: Pick<TestEvidenceDraft, "title" | "executedAt" | "outcome">, canRecord: boolean): boolean {
  return canRecord && draft.title.trim().length > 0 && Number.isFinite(Date.parse(draft.executedAt)) && draft.outcome !== "";
}

/** The `recordTestEvidence` input a sealed draft produces -- everything `seal()` needs
 *  beyond the acting member id, pulled out so the ISO conversion and the single-selection
 *  arrays are unit-testable without mounting the component or mocking the store. */
export function evidenceFormPayload(draft: TestEvidenceDraft) {
  if (!draft.outcome) throw new Error("Select a test outcome.");
  return {
    title: draft.title, type: draft.type, outcome: draft.outcome, tool: draft.tool, testedBuild: draft.testedBuild,
    executedAt: new Date(draft.executedAt).toISOString(), artifactUri: draft.artifactUri, artifactHash: draft.artifactHash, notes: draft.notes,
    componentIds: draft.componentId ? [draft.componentId] : [],
    vulnerabilityIds: draft.vulnerabilityId ? [draft.vulnerabilityId] : [],
    controlIds: draft.controlIds, threatIds: draft.threatIds,
  };
}

/** The draft a form resets to right after a successful seal: every one-shot field goes
 *  blank, `type`/`executedAt` stay (the next record is often the same kind, run
 *  around the same time), and only the LOCKED control ids survive -- an id the user
 *  picked themselves is a per-record choice that shouldn't carry into the next record. */
export function evidenceFormReset(draft: TestEvidenceDraft, locked: ReadonlySet<string>): TestEvidenceDraft {
  return {
    ...draft, title: "", outcome: "", testedBuild: "", tool: "", artifactUri: "", artifactHash: "", componentId: "", vulnerabilityId: "", notes: "",
    threatIds: [], controlIds: draft.controlIds.filter((id) => locked.has(id)),
  };
}

function pad(value: number): string {
  return value < 10 ? `0${value}` : `${value}`;
}

/** Formats `date` as the local `YYYY-MM-DDTHH:mm` a `datetime-local` input expects, using
 *  local-time getters rather than `toISOString().slice(0, 16)` -- the latter renders the
 *  date's UTC digits, which is a different clock time everywhere except UTC+0. A
 *  `datetime-local` input has no timezone of its own: what it displays (and what
 *  `new Date(value)` later parses back) is local time, so seeding it with UTC digits made
 *  "now" read as a wrong time everywhere off UTC. */
export function localDateTimeValue(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function EvidenceRecordingRole({ project }: { project: Project }) {
  const app = useApp();
  const [name, setName] = useState("");
  const governance = project.governance;

  function configure(memberId?: string) {
    try {
      app.commitGovernance((current) => {
        if (current.id !== project.id) throw new Error("The open project has changed.");
        const roles = current.governance;
        if (memberId && roles && governanceMemberCan(roles, memberId, "recordEvidence")) {
          return selectGovernanceActor(current, memberId);
        }
        if (!memberId && roles?.members.length === 0) return addGovernanceMember(current, { name, role: "owner" });
        throw new Error("The project roles have changed. Check the current recording role.");
      });
    } catch (error) {
      app.toast(persistenceErrorMessage("Could not set the recording role", error), "error");
    }
  }

  if (governance?.members.length === 0) return (
    <div className="continuous-form">
      <Field label="Project owner name" hint="Set up the first local project owner to record evidence.">
        <TextInput value={name} onChange={(event) => setName(event.target.value)} />
      </Field>
      <Button variant="subtle" disabled={!name.trim()} onClick={() => configure()}>Set up project owner</Button>
    </div>
  );
  const eligible = governance?.members.filter((member) => governanceMemberCan(governance, member.id, "recordEvidence")) ?? [];
  return eligible.length ? (
    <Field label="Record evidence as" hint="Selecting a member changes the active role for this project.">
      <Select value="" onChange={(event) => configure(event.target.value)} options={[
        { value: "", label: "Select a local project member" },
        ...eligible.map((member) => ({ value: member.id, label: `${member.name} · ${member.role}` })),
      ]} />
    </Field>
  ) : <p className="field-hint">Configure an active evidence-recording role in Governance.</p>;
}

function EvidenceThreatPicker({ project, selected, onChange }: {
  project: Project; selected: string[]; onChange: (ids: string[]) => void;
}) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(50);
  const searchRef = useRef<HTMLInputElement>(null);
  const nextChoice = useRef<string | null>(null);
  const hits = useMemo(() => collectThreatSearchHits(project), [project]);
  const byId = useMemo(() => new Map(hits.map(hit => [hit.id, hit])), [hits]);
  const matches = useMemo(() => rankSearchHits(hits, query), [hits, query]);
  const visible = matches.slice(0, limit);
  const visibleIds = new Set(visible.map(hit => hit.id));
  const selectedIds = new Set(selected);
  const outOfView = selected.filter(id => !visibleIds.has(id));
  const choice = (id: string) => {
    const hit = byId.get(id);
    return <label key={id} className="row gap-8">
      <input type="checkbox" checked={selectedIds.has(id)}
        ref={input => { if (input && nextChoice.current === id) { nextChoice.current = null; input.focus(); } }}
        onChange={event => {
          if (!event.target.checked && !visibleIds.has(id)) searchRef.current?.focus();
          onChange(event.target.checked ? [...selected, id] : selected.filter(other => other !== id));
        }} />
      <span>{hit ? [hit.ref || hit.id, hit.label, hit.context].filter(Boolean).join(" · ") : `Removed scenario · ${id}`}</span>
    </label>;
  };
  return <Field label="Threat scenarios covered by this test" group>
    <Field label="Find threat scenarios"><input ref={searchRef} className="input" type="search" value={query}
      placeholder="Scenario, reference, asset or boundary" onChange={event => { setQuery(event.target.value); setLimit(50); }} /></Field>
    {outOfView.length > 0 && <div className="col gap-4"><b>Also selected</b>{outOfView.map(choice)}</div>}
    <div className="col gap-4">{visible.map(hit => choice(hit.id))}</div>
    {!visible.length && <span role="status">{hits.length ? "No matching scenarios" : "No threat scenarios recorded"}</span>}
    {visible.length < matches.length && <Button size="sm" variant="subtle" onClick={() => { nextChoice.current = matches[visible.length].id; setLimit(limit + 50); }}>
      Show more scenarios ({visible.length} of {matches.length})
    </Button>}
  </Field>;
}

export function TestEvidenceForm({ project, initialControlIds = [], lockedControlIds = [], initialDraft, onSealed }: {
  project: Project; initialControlIds?: string[]; lockedControlIds?: string[];
  /** Test/pre-fill seam: overrides fields of the initial draft (e.g. `title`/`executedAt`
   *  for a render that needs to pin the seal button's enabled state without going through
   *  user input, which `renderToStaticMarkup` cannot simulate). Not used by production
   *  call sites today. Excludes `controlIds` -- that seam would otherwise let a caller
   *  un-check a control the modal locks via `lockedControlIds`. */
  initialDraft?: Partial<Omit<TestEvidenceDraft, "controlIds">>;
  onSealed?: () => void;
}) {
  const app = useApp();
  const state = project.continuousAssurance;
  const governance = project.governance;
  const activeId = governance?.activeMemberId;
  const canRecordEvidence = governance ? governanceMemberCan(governance, activeId, "recordEvidence") : false;
  const locked = new Set(lockedControlIds);
  const [showThreats, setShowThreats] = useState(false);
  const [draft, setDraft] = useState<TestEvidenceDraft>(() => ({
    title: "", type: "integration", outcome: "", testedBuild: "", tool: "", executedAt: localDateTimeValue(new Date()),
    artifactUri: "", artifactHash: "", componentId: "", vulnerabilityId: "", notes: "", threatIds: [], controlIds: [...new Set(initialControlIds)],
    ...initialDraft,
  }));
  const set = <K extends keyof TestEvidenceDraft>(key: K, value: TestEvidenceDraft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const toggleControl = (id: string) => setDraft((current) => ({
    ...current, controlIds: current.controlIds.includes(id) ? current.controlIds.filter((x) => x !== id) : [...current.controlIds, id],
  }));

  const seal = () => {
    try {
      const committed = app.commitContinuousAssurance((current) => {
        if (current.governance?.activeMemberId !== activeId) throw new Error("The active project member has changed. Check the recording role.");
        return recordTestEvidence(current, evidenceFormPayload(draft), activeId);
      }, project.id);
      if (!committed) {
        app.toast("Evidence was not sealed. The project is busy or no longer open.", "error");
        return;
      }
      app.toast(EVIDENCE_SEALED_TOAST, "success");
      setDraft((current) => evidenceFormReset(current, locked));
      setShowThreats(false);
      onSealed?.();
    } catch (error) {
      app.toast(persistenceErrorMessage("Evidence was not sealed", error), "error");
    }
  };

  const controls = project.controls ?? [];
  return (
    <div className="continuous-form">
      {canRecordEvidence
        ? <p className="field-hint">Recording as {governance?.members.find((member) => member.id === activeId)?.name}</p>
        : <EvidenceRecordingRole project={project} />}
      <Field label="Evidence title"><TextInput value={draft.title} onChange={(e) => set("title", e.target.value)} placeholder="TLS regression suite" /></Field>
      <div className="continuous-form-row">
        <Field label="Type"><Select value={draft.type} onChange={(e) => set("type", e.target.value as TestEvidenceType)} options={(Object.keys(TEST_EVIDENCE_TYPE_LABELS) as TestEvidenceType[]).map((t) => ({ value: t, label: TEST_EVIDENCE_TYPE_LABELS[t] }))} /></Field>
        <Field label="Outcome"><Select value={draft.outcome} onChange={(e) => set("outcome", e.target.value as TestEvidenceOutcome)} options={[{ value: "", label: "Select test outcome" }, ...(Object.keys(TEST_EVIDENCE_OUTCOME_LABELS) as TestEvidenceOutcome[]).map((o) => ({ value: o, label: TEST_EVIDENCE_OUTCOME_LABELS[o] }))]} /></Field>
      </div>
      <Field label="Executed at"><TextInput type="datetime-local" value={draft.executedAt} onChange={(e) => set("executedAt", e.target.value)} /></Field>
      <Field label="Tool or lab"><TextInput value={draft.tool} onChange={(e) => set("tool", e.target.value)} placeholder="pytest 8.3 / supplier lab" /></Field>
      <Field label="Linked controls" group>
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
      <details open={showThreats} onToggle={event => setShowThreats(event.currentTarget.open)}>
        <summary>Linked threat scenarios ({draft.threatIds.length})</summary>
        {showThreats && <EvidenceThreatPicker project={project} selected={draft.threatIds} onChange={ids => set("threatIds", ids)} />}
      </details>
      <Field label="Linked component"><Select value={draft.componentId} onChange={(e) => set("componentId", e.target.value)} options={[{ value: "", label: "Project-wide" }, ...(state?.components ?? []).map((c) => ({ value: c.id, label: `${c.name} ${c.version}` }))]} /></Field>
      <Field label="Tested build or version" hint="Enter the identifier from this test run."><TextInput value={draft.testedBuild} onChange={(e) => set("testedBuild", e.target.value)} placeholder="e.g. P1 bench sample or release 2.4.1" /></Field>
      <Field label="Linked CVE"><Select value={draft.vulnerabilityId} onChange={(e) => set("vulnerabilityId", e.target.value)} options={[{ value: "", label: "No CVE link" }, ...(state?.vulnerabilities ?? []).map((v) => ({ value: v.id, label: v.cveId }))]} /></Field>
      <Field label="Artifact URI"><TextInput value={draft.artifactUri} onChange={(e) => set("artifactUri", e.target.value)} placeholder="artifact://ci/run/1842" /></Field>
      <Field label="Artifact hash"><TextInput value={draft.artifactHash} onChange={(e) => set("artifactHash", e.target.value)} placeholder="sha256:…" /></Field>
      <Field label="Notes"><TextArea rows={3} value={draft.notes} onChange={(e) => set("notes", e.target.value)} /></Field>
      <Button disabled={!evidenceFormCanSeal(draft, canRecordEvidence)} onClick={seal}>Seal evidence record</Button>
    </div>
  );
}
