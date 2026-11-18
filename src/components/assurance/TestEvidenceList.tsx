import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { evidenceForControl, evidenceLabel, evidenceTone, type ControlEvidenceSummary } from "../../lib/control-evidence";
import { TEST_EVIDENCE_OUTCOME_LABELS, TEST_EVIDENCE_TYPE_LABELS, validTestEvidence } from "../../lib/continuous-assurance";
import { formatDate } from "../../lib/engine";
import { recordRef } from "../../lib/record-refs";
import type { Project, TestEvidenceRecord } from "../../lib/types";
import { IconBadgeCheck } from "../icons";
import { Button, Modal, Pill } from "../ui";

export function TestEvidenceList({ project, records, searchTarget }: {
  project: Project; records: TestEvidenceRecord[]; searchTarget?: string | null;
}) {
  const state = project.continuousAssurance;
  const { controls: registry, recordRefs } = project;
  const components = useMemo(() => new Map((state?.components ?? []).map((component) =>
    [component.id, [component.name, component.version].filter(Boolean).join(" ")])), [state?.components]);
  const vulnerabilities = useMemo(() => new Map((state?.vulnerabilities ?? []).map((entry) => [entry.id, entry.cveId])), [state?.vulnerabilities]);
  const members = useMemo(() => new Map((project.governance?.members ?? []).map((member) => [member.id, member.name])), [project.governance?.members]);
  const controls = useMemo(() => {
    const names = new Map<string, string>();
    for (const control of registry ?? []) {
      const name = [recordRefs?.byId[control.id], control.title].filter(Boolean).join(" ");
      names.set(control.id, name);
      for (const id of control.mergedIds ?? []) names.set(id, `${id} (merged into ${name})`);
    }
    return names;
  }, [registry, recordRefs]);
  return <div className="continuous-record-list">
    {records.map((record) => {
      const valid = validTestEvidence(record);
      const build = typeof record.testedBuild === "string" ? record.testedBuild.trim() : "";
      const links = (record.controlIds ?? []).map((id) => controls.get(id) ?? id);
      return <article key={record.id} id={`continuous-evidence-${record.id}`} tabIndex={-1}
        className={`continuous-record test-evidence-record ${searchTarget === `evidence-${record.id}` ? "is-search-target" : ""}`}>
        <div className="continuous-record-icon"><IconBadgeCheck size={19} /></div>
        <div className="continuous-record-main">
          <span>{TEST_EVIDENCE_TYPE_LABELS[record.type]} · executed {formatDate(record.executedAt) || "Unknown time"}</span>
          <b>{record.title}</b>
          <p>Tested build · {build || "Not recorded"}</p>
          <p>{record.notes || "No test notes recorded."}</p>
          <small>Evidence ID {record.id}</small>
          <details>
            <summary>Record details</summary>
            <dl>
              <dt>Recorded by</dt><dd>{members.get(record.recordedBy) ?? record.recordedBy}</dd>
              <dt>Recorded at</dt><dd>{record.recordedAt}</dd>
              <dt>Executed at</dt><dd>{record.executedAt}</dd>
              <dt>Tool</dt><dd>{record.tool || "Not recorded"}</dd>
              {!!record.threatIds?.length && <><dt>Threats</dt><dd>{record.threatIds.map((id) => recordRef(project, id) ?? id).join(", ")}</dd></>}
              {!!record.vulnerabilityIds?.length && <><dt>Vulnerabilities</dt><dd>{record.vulnerabilityIds.map((id) => vulnerabilities.get(id) || id).join(", ")}</dd></>}
              <dt>Artifact URI</dt><dd>{record.artifactUri || "Not recorded"}</dd>
              <dt>Artifact hash</dt><dd>{record.artifactHash || "Not recorded"}</dd>
              <dt>Record digest</dt><dd><code>sha256:{record.recordDigest}</code></dd>
            </dl>
          </details>
        </div>
        <div className="continuous-record-meta">
          <Pill tone={valid ? evidenceTone(record.outcome) : "danger"}>{valid ? TEST_EVIDENCE_OUTCOME_LABELS[record.outcome] : "Evidence needs review"}</Pill>
          {links.length > 0 && <small>{links.join(", ")}</small>}
          <small>{record.componentIds.length ? `Current inventory · ${record.componentIds.map((id) => components.get(id) ?? id).join(", ")}` : "No component linked"}</small>
        </div>
      </article>;
    })}
  </div>;
}

export function ControlEvidenceButton({ project, controlId, title, summary, matches }: {
  project: Project; controlId: string; title: string; summary: ControlEvidenceSummary; matches?: TestEvidenceRecord[];
}) {
  const [view, setView] = useState<"all" | "matches" | null>(null);
  const control = [recordRef(project, controlId), title].filter(Boolean).join(" ");
  const matchCount = matches?.length ?? 0;
  const action = matchCount ? `View ${matchCount} matching test${matchCount === 1 ? "" : "s"}` : summary.count === 1 ? "View test" : "View tests";
  return <>
    <Pill tone={summary.latest ? evidenceTone(summary.latest.outcome, summary) : "default"}>{evidenceLabel(summary)}</Pill>
    {summary.count > 0 && <button type="button" className="table-row-action control-evidence-action"
      aria-label={`${action} for ${control}`}
      aria-haspopup="dialog" onClick={() => setView(matchCount ? "matches" : "all")}>{action}</button>}
    {view && createPortal(<Modal open title={`Test evidence for ${control}`} width={760} onClose={() => setView(null)}>
      {matchCount > 0 && matchCount < summary.count && <Button variant="subtle" size="sm"
        onClick={() => setView(view === "matches" ? "all" : "matches")}>
        {view === "matches" ? `Show all ${summary.count} tests` : `Show ${matchCount} matching test${matchCount === 1 ? "" : "s"}`}
      </Button>}
      <TestEvidenceList project={project} records={view === "matches" && matches?.length ? matches : evidenceForControl(project, controlId)} />
    </Modal>, document.body)}
  </>;
}
