import React, { useMemo, useState } from "react";
import { useApp } from "../lib/store";
import { evidenceCounts, evidenceReviewStatus, GEN_KIND_LABELS, updateEvidenceDecision } from "../lib/evidence";
import { applyGeneratedItems, generationTargetError } from "../lib/generation";
import type { AiEvidenceRecord, AiEvidenceReviewStatus, Project } from "../lib/types";
import { Button, EmptyState, Modal, Pill } from "./ui";
import { IconBrain, IconCheck, IconDownload, IconFile, IconShield, IconWarning, IconX } from "./icons";

type EvidenceFilter = "all" | AiEvidenceReviewStatus;

const STATUS_LABELS: Record<AiEvidenceReviewStatus, string> = {
  pending: "Pending review",
  accepted: "Accepted",
  edited: "Edited after acceptance",
  rejected: "Rejected",
};

const STATUS_TONES: Record<AiEvidenceReviewStatus, "warn" | "success" | "info" | "default"> = {
  pending: "warn",
  accepted: "success",
  edited: "info",
  rejected: "default",
};

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

function downloadJson(name: string, content: string) {
  const blob = new Blob([content], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

export function EvidenceLedger({ project }: { project: Project }) {
  const app = useApp();
  const [filter, setFilter] = useState<EvidenceFilter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const records = project.aiEvidence ?? [];
  const counts = useMemo(() => evidenceCounts(project), [project]);
  const selected = records.find((record) => record.id === selectedId) ?? null;
  const filtered = records.filter((record) => filter === "all" || evidenceReviewStatus(project, record) === filter);
  const reviewed = counts.accepted + counts.edited + counts.rejected;
  const acceptance = reviewed ? Math.round(((counts.accepted + counts.edited) / reviewed) * 100) : 0;

  const exportLedger = async () => {
    const content = JSON.stringify({
      schema: "tara-ai-evidence-ledger/v1",
      project: { id: project.id, name: project.name, version: project.version },
      exportedAt: new Date().toISOString(),
      records,
    }, null, 2);
    const filename = `${project.name.replace(/[^a-z0-9]+/gi, "-")}-AI-evidence.json`;
    try {
      const [{ save }, { invoke }] = await Promise.all([
        import("@tauri-apps/plugin-dialog"),
        import("@tauri-apps/api/core"),
      ]);
      const path = await save({ defaultPath: filename, filters: [{ name: "JSON", extensions: ["json"] }] });
      if (!path) return;
      await invoke("write_text_file", { path, content });
    } catch {
      downloadJson(filename, content);
    }
    app.toast("AI evidence ledger exported", "success");
  };

  const rejectRecord = (record: AiEvidenceRecord) => {
    app.mutateProject((current) => updateEvidenceDecision(current, record.id, "rejected", [], "Rejected during evidence review."));
    app.toast("Evidence record marked rejected", "info");
  };

  const acceptRecord = (record: AiEvidenceRecord) => {
    const targetError = generationTargetError(project, record.generationKind, record.context);
    if (targetError) { app.toast(targetError, "error"); return; }
    app.mutateProject((current) => {
      const applied = applyGeneratedItems(current, record.generationKind, record.output, record.context);
      updateEvidenceDecision(current, record.id, "accepted", applied.linkedEntities, "Accepted and inserted from the AI Evidence Ledger.");
    });
    app.toast(`Accepted ${record.output.length} result${record.output.length === 1 ? "" : "s"} into the analysis`, "success");
  };

  return (
    <div className="evidence-ledger">
      <div className="evidence-hero">
        <div className="evidence-hero-icon"><IconShield size={24} /></div>
        <div>
          <div className="eyebrow">Engineering traceability</div>
          <h2>AI Evidence Ledger</h2>
          <p>Every structured copilot result is retained with its source, context fingerprint, assurance gaps, and engineer decision.</p>
        </div>
        <Button variant="accent" icon={<IconDownload size={15} />} onClick={() => void exportLedger()} disabled={records.length === 0}>Export ledger</Button>
      </div>

      <div className="evidence-stats">
        <div><b>{records.length}</b><span>Generations</span></div>
        <div><b>{counts.pending}</b><span>Awaiting review</span></div>
        <div><b>{counts.edited}</b><span>Changed after insertion</span></div>
        <div><b>{acceptance}%</b><span>Accepted of reviewed</span></div>
      </div>

      <div className="evidence-toolbar">
        {(["all", "pending", "accepted", "edited", "rejected"] as EvidenceFilter[]).map((value) => (
          <button key={value} type="button" className={filter === value ? "active" : ""} onClick={() => setFilter(value)}>
            {value === "all" ? "All" : STATUS_LABELS[value]}
            <span>{value === "all" ? records.length : counts[value]}</span>
          </button>
        ))}
      </div>

      {records.length === 0 ? (
        <EmptyState
          icon={<IconFile size={24} />}
          title="No AI evidence yet"
          hint="Use a structured TARA Copilot action such as Suggest threats or Draft item. The result will appear here before you accept or reject it."
          action={<Button variant="primary" onClick={() => app.setView("tara")}>Open TARA workspace</Button>}
        />
      ) : filtered.length === 0 ? (
        <div className="evidence-empty-filter">No records match this review state.</div>
      ) : (
        <div className="evidence-list">
          {filtered.map((record) => {
            const status = evidenceReviewStatus(project, record);
            return (
              <div key={record.id} className={`evidence-row evidence-${status}`}>
                <div className="evidence-row-icon">{record.source === "model" ? <IconBrain size={17} /> : <IconShield size={17} />}</div>
                <div className="evidence-row-main">
                  <div className="row-wrap">
                    <b>{GEN_KIND_LABELS[record.generationKind]}</b>
                    <Pill tone={STATUS_TONES[status]}>{STATUS_LABELS[status]}</Pill>
                    <Pill tone={record.assurance.confidence === "high" ? "success" : record.assurance.confidence === "medium" ? "info" : "warn"}>
                      {record.assurance.confidence} confidence
                    </Pill>
                    {record.provider.fallbackUsed && <Pill tone="warn">Fallback used</Pill>}
                  </div>
                  <span>{record.context.summary}</span>
                  <div className="evidence-row-meta">
                    <span>{record.provider.providerName} · {record.provider.model}</span>
                    <span>{record.output.length} result{record.output.length === 1 ? "" : "s"}</span>
                    <span>{record.assurance.notChecked.length} declared gap{record.assurance.notChecked.length === 1 ? "" : "s"}</span>
                    <span>{record.durationMs} ms</span>
                    <span>{formatDate(record.createdAt)}</span>
                  </div>
                </div>
                <div className="evidence-row-actions">
                  {status === "pending" && <Button size="sm" variant="accent" icon={<IconCheck size={13} />} onClick={() => acceptRecord(record)}>Accept</Button>}
                  {status === "pending" && <Button size="sm" variant="ghost" icon={<IconX size={13} />} onClick={() => rejectRecord(record)}>Reject</Button>}
                  <Button size="sm" variant="subtle" onClick={() => setSelectedId(record.id)}>Inspect</Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <EvidenceDetails
        project={project}
        record={selected}
        onAccept={acceptRecord}
        onReject={rejectRecord}
        onClose={() => setSelectedId(null)}
      />
    </div>
  );
}

function EvidenceDetails({ project, record, onClose, onAccept, onReject }: {
  project: Project;
  record: AiEvidenceRecord | null;
  onClose: () => void;
  onAccept: (record: AiEvidenceRecord) => void;
  onReject: (record: AiEvidenceRecord) => void;
}) {
  if (!record) return null;
  const status = evidenceReviewStatus(project, record);
  const list = (title: string, values: string[], empty: string) => (
    <div className="evidence-detail-block">
      <b>{title}</b>
      {values.length ? <ul>{values.map((value, index) => <li key={`${value}-${index}`}>{value}</li>)}</ul> : <span>{empty}</span>}
    </div>
  );

  return (
    <Modal open title="AI evidence record" onClose={onClose} width={760} footer={
      <>
        {status === "pending" && <Button variant="ghost" icon={<IconX size={14} />} onClick={() => { onReject(record); onClose(); }}>Reject</Button>}
        {status === "pending" && <Button variant="accent" icon={<IconCheck size={14} />} onClick={() => { onAccept(record); onClose(); }}>Accept into analysis</Button>}
        <Button variant={status === "pending" ? "subtle" : "primary"} onClick={onClose}>Done</Button>
      </>
    }>
      <div className="evidence-detail-head">
        <div>
          <div className="eyebrow">{GEN_KIND_LABELS[record.generationKind]}</div>
          <h3>{record.actionLabel}</h3>
          <span>{record.context.summary}</span>
        </div>
        <Pill tone={STATUS_TONES[status]}>{STATUS_LABELS[status]}</Pill>
      </div>

      <div className="evidence-trace-grid">
        <div><span>Provider</span><b>{record.provider.providerName}</b></div>
        <div><span>Model</span><b>{record.provider.model}</b></div>
        <div><span>Protocol</span><b>{record.provider.protocol}</b></div>
        <div><span>Routing</span><b>{record.provider.routingMode}{record.provider.fallbackUsed ? " · fallback" : ""}</b></div>
        <div><span>Duration</span><b>{record.durationMs} ms</b></div>
        <div><span>Created</span><b>{formatDate(record.createdAt)}</b></div>
      </div>

      <div className="evidence-route">
        <IconBrain size={15} /> <span>Attempt path</span><b>{record.provider.attemptedProviders.join(" → ")}</b>
      </div>

      <div className="evidence-assurance-grid">
        {list("Claimed basis", record.assurance.evidence, "No explicit basis returned.")}
        {list("Assumptions", record.assurance.assumptions, "No assumptions declared.")}
        <div className="evidence-detail-block warning">
          <b><IconWarning size={14} /> Not checked</b>
          <ul>{record.assurance.notChecked.map((value, index) => <li key={`${value}-${index}`}>{value}</li>)}</ul>
        </div>
      </div>

      <div className="evidence-fingerprints">
        <div><span>Prompt contract</span><code>{record.promptVersion}</code></div>
        <div><span>Context fingerprint</span><code>{record.context.fingerprint}</code></div>
        <div><span>Output fingerprint</span><code>{record.outputFingerprint}</code></div>
      </div>

      <div className="evidence-output-head">
        <b>Normalized output</b>
        <span>{record.linkedEntities.length} linked analysis object{record.linkedEntities.length === 1 ? "" : "s"}</span>
      </div>
      <pre className="evidence-output">{JSON.stringify(record.output, null, 2)}</pre>

      {record.decision.status !== "pending" && (
        <div className={`evidence-decision ${status}`}>
          {status === "accepted" ? <IconCheck size={15} /> : status === "edited" ? <IconWarning size={15} /> : <IconX size={15} />}
          <div>
            <b>{STATUS_LABELS[status]}</b>
            <span>{record.decision.note || (status === "edited" ? "At least one linked object no longer matches its accepted snapshot." : "Engineer decision recorded.")}</span>
          </div>
        </div>
      )}
    </Modal>
  );
}
