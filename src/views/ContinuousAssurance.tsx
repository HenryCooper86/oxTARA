import React, { useEffect, useMemo, useState } from "react";
import { useApp } from "../lib/store";
import type {
  BomComponentType,
  ChangeImpactLevel,
  ChangeImpactStatus,
  Project,
  TestEvidenceOutcome,
  TestEvidenceType,
  VexJustification,
  VexStatement,
  VexStatus,
  VulnerabilitySeverity,
} from "../lib/types";
import {
  BOM_COMPONENT_TYPE_LABELS,
  CHANGE_IMPACT_LEVEL_LABELS,
  CHANGE_IMPACT_STATUS_LABELS,
  TEST_EVIDENCE_OUTCOME_LABELS,
  TEST_EVIDENCE_TYPE_LABELS,
  VEX_JUSTIFICATION_LABELS,
  VEX_STATUS_LABELS,
  VULNERABILITY_SEVERITY_LABELS,
  addBomComponent,
  addVulnerability,
  continuousAssuranceSummary,
  createChangeImpactAssessment,
  recordTestEvidence,
  recordVexStatement,
  setChangeImpactStatus,
} from "../lib/continuous-assurance";
import { governanceMemberCan, governancePermissions, selectGovernanceActor } from "../lib/governance";
import { Button, EmptyState, Field, Pill, Select, Tabs, TextArea, TextInput } from "../components/ui";
import { IconBadgeCheck, IconCheck, IconFile, IconPlus, IconRefresh, IconShield, IconWarning } from "../components/icons";
import { ContinuousOperations } from "./ContinuousOperations";

type AssuranceTab = "inventory" | "vulnerabilities" | "evidence" | "changes" | "operations" | "history";

const COMPONENT_TYPE_OPTIONS = (Object.keys(BOM_COMPONENT_TYPE_LABELS) as BomComponentType[])
  .map((value) => ({ value, label: BOM_COMPONENT_TYPE_LABELS[value] }));
const SEVERITY_OPTIONS = (Object.keys(VULNERABILITY_SEVERITY_LABELS) as VulnerabilitySeverity[])
  .map((value) => ({ value, label: VULNERABILITY_SEVERITY_LABELS[value] }));
const VEX_STATUS_OPTIONS = (Object.keys(VEX_STATUS_LABELS) as VexStatus[])
  .map((value) => ({ value, label: VEX_STATUS_LABELS[value] }));
const VEX_JUSTIFICATION_OPTIONS = (Object.keys(VEX_JUSTIFICATION_LABELS) as VexJustification[])
  .map((value) => ({ value, label: VEX_JUSTIFICATION_LABELS[value] }));
const EVIDENCE_TYPE_OPTIONS = (Object.keys(TEST_EVIDENCE_TYPE_LABELS) as TestEvidenceType[])
  .map((value) => ({ value, label: TEST_EVIDENCE_TYPE_LABELS[value] }));
const EVIDENCE_OUTCOME_OPTIONS = (Object.keys(TEST_EVIDENCE_OUTCOME_LABELS) as TestEvidenceOutcome[])
  .map((value) => ({ value, label: TEST_EVIDENCE_OUTCOME_LABELS[value] }));
const IMPACT_OPTIONS = (Object.keys(CHANGE_IMPACT_LEVEL_LABELS) as ChangeImpactLevel[])
  .map((value) => ({ value, label: CHANGE_IMPACT_LEVEL_LABELS[value] }));
const ASSURANCE_DATE_FORMAT = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function shortDate(value: string): string {
  return ASSURANCE_DATE_FORMAT.format(new Date(value));
}

function severityTone(severity: VulnerabilitySeverity): "default" | "info" | "warn" | "danger" {
  if (severity === "critical" || severity === "high") return "danger";
  if (severity === "medium") return "warn";
  if (severity === "low") return "info";
  return "default";
}

function vexTone(status: VexStatus | "unassessed"): "default" | "success" | "warn" | "danger" {
  if (status === "fixed" || status === "notAffected") return "success";
  if (status === "affected") return "danger";
  if (status === "underInvestigation") return "warn";
  return "default";
}

function evidenceTone(outcome: TestEvidenceOutcome): "default" | "success" | "warn" | "danger" {
  if (outcome === "passed") return "success";
  if (outcome === "failed") return "danger";
  if (outcome === "blocked") return "warn";
  return "default";
}

function changeTone(status: ChangeImpactStatus): "default" | "success" | "warn" | "danger" {
  if (status === "approved" || status === "implemented") return "success";
  if (status === "changesRequested") return "danger";
  if (status === "inReview") return "warn";
  return "default";
}

function splitValues(value: string): string[] {
  return value.split(",").map((entry) => entry.trim()).filter(Boolean);
}

function vexPairKey(vulnerabilityId: string, componentId: string): string {
  return `${vulnerabilityId}\u0000${componentId}`;
}

export function ContinuousAssurance() {
  const app = useApp();
  const project = app.current;
  const [tab, setTab] = useState<AssuranceTab>("inventory");
  const [componentDraft, setComponentDraft] = useState({ name: "", version: "", type: "library" as BomComponentType, supplier: "", purl: "", licenses: "" });
  const [vulnerabilityDraft, setVulnerabilityDraft] = useState({ cveId: "", summary: "", severity: "high" as VulnerabilitySeverity, cvssScore: "", source: "", componentId: "" });
  const [vexDraft, setVexDraft] = useState({ vulnerabilityId: "", componentId: "", status: "underInvestigation" as VexStatus, justification: "vulnerableCodeNotInExecutePath" as VexJustification, impactStatement: "", actionStatement: "" });
  const [evidenceDraft, setEvidenceDraft] = useState(() => ({ title: "", type: "integration" as TestEvidenceType, outcome: "passed" as TestEvidenceOutcome, tool: "", executedAt: new Date().toISOString().slice(0, 16), artifactUri: "", artifactHash: "", componentId: "", vulnerabilityId: "", notes: "" }));
  const [changeDraft, setChangeDraft] = useState({ title: "", summary: "", impact: "medium" as ChangeImpactLevel, baselineId: "", componentId: "", vulnerabilityId: "", evidenceId: "", requiredActions: "" });
  const [changeNotes, setChangeNotes] = useState<Record<string, string>>({});
  const [searchTarget, setSearchTarget] = useState<string | null>(null);

  const state = project?.continuousAssurance;
  const governance = project?.governance;
  const summary = useMemo(() => state ? continuousAssuranceSummary(state) : null, [state]);
  const componentNames = useMemo(() => new Map(state?.components.map((component) => [component.id, `${component.name} ${component.version}`]) ?? []), [state?.components]);
  const vulnerabilityNames = useMemo(() => new Map(state?.vulnerabilities.map((vulnerability) => [vulnerability.id, vulnerability.cveId]) ?? []), [state?.vulnerabilities]);
  const memberNames = useMemo(() => new Map(governance?.members.map((member) => [member.id, member.name]) ?? []), [governance?.members]);
  const componentCveCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const vulnerability of state?.vulnerabilities ?? []) {
      for (const componentId of vulnerability.componentIds) counts.set(componentId, (counts.get(componentId) ?? 0) + 1);
    }
    return counts;
  }, [state?.vulnerabilities]);
  const latestVexByPair = useMemo(() => {
    const statements = new Map<string, VexStatement>();
    for (const statement of state?.vexStatements ?? []) statements.set(vexPairKey(statement.vulnerabilityId, statement.componentId), statement);
    return statements;
  }, [state?.vexStatements]);

  useEffect(() => {
    const pending = app.pendingSelection;
    if (!pending || pending.view !== "continuousAssurance") return;
    const hit = app.consumePendingSelection();
    if (!hit) return;
    if (hit.kind === "component") {
      setTab("inventory");
      setSearchTarget(`component-${hit.id}`);
    } else if (hit.kind === "vulnerability") {
      setTab("vulnerabilities");
      setSearchTarget(`vulnerability-${hit.id}`);
    } else if (hit.kind === "vexStatement") {
      const statement = state?.vexStatements.find((candidate) => candidate.id === hit.id);
      setTab("vulnerabilities");
      setSearchTarget(statement ? `vulnerability-${statement.vulnerabilityId}` : null);
    } else if (hit.kind === "testEvidence") {
      setTab("evidence");
      setSearchTarget(`evidence-${hit.id}`);
    } else if (hit.kind === "changeImpact") {
      setTab("changes");
      setSearchTarget(`change-${hit.id}`);
    } else if (hit.kind === "attackKnowledge") {
      setTab("operations");
      setSearchTarget(`knowledge-${hit.id}`);
    } else if (hit.kind === "importRecord") {
      setTab("operations");
      setSearchTarget(`import-${hit.id}`);
    } else if (hit.kind === "monitor" || hit.kind === "monitorFinding") {
      setTab("operations");
      setSearchTarget(`${hit.kind === "monitor" ? "monitor" : "finding"}-${hit.id}`);
    } else if (hit.kind === "integration") {
      setTab("operations");
      setSearchTarget(`integration-${hit.id}`);
    }
  }, [app.pendingSelection]);

  useEffect(() => {
    if (!searchTarget) return;
    const frame = window.requestAnimationFrame(() => document.getElementById(`continuous-${searchTarget}`)?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [tab, searchTarget]);

  if (!project || !state || !governance || !summary) {
    return <EmptyState icon={<IconRefresh size={24} />} title="No project open" hint="Open a project before managing continuous assurance." />;
  }

  const activeId = governance.activeMemberId;
  const activeMembers = governance.members.filter((member) => member.active);
  const active = activeMembers.find((member) => member.id === activeId);
  const canManageInventory = governanceMemberCan(governance, activeId, "manageInventory");
  const canTriage = governanceMemberCan(governance, activeId, "triageVulnerabilities");
  const canRecordEvidence = governanceMemberCan(governance, activeId, "recordEvidence");
  const canAssessChanges = governanceMemberCan(governance, activeId, "assessChanges");
  const canApprove = governanceMemberCan(governance, activeId, "approveWork");
  const selectedVulnerability = state.vulnerabilities.find((vulnerability) => vulnerability.id === vexDraft.vulnerabilityId);
  const vexComponents = selectedVulnerability
    ? state.components.filter((component) => selectedVulnerability.componentIds.includes(component.id))
    : [];

  function commit(change: (current: Project) => Project, success: string): boolean {
    try {
      app.commitContinuousAssurance(change);
      app.toast(success, "success");
      return true;
    } catch (error) {
      app.toast(error instanceof Error ? error.message : String(error), "error");
      return false;
    }
  }

  function addComponent() {
    const committed = commit((current) => addBomComponent(current, {
      name: componentDraft.name,
      version: componentDraft.version,
      type: componentDraft.type,
      supplier: componentDraft.supplier,
      purl: componentDraft.purl,
      licenses: splitValues(componentDraft.licenses),
    }, activeId), "Component added to BOM");
    if (committed) setComponentDraft({ name: "", version: "", type: "library", supplier: "", purl: "", licenses: "" });
  }

  function addCve() {
    const score = vulnerabilityDraft.cvssScore.trim() ? Number(vulnerabilityDraft.cvssScore) : undefined;
    const committed = commit((current) => addVulnerability(current, {
      cveId: vulnerabilityDraft.cveId,
      summary: vulnerabilityDraft.summary,
      severity: vulnerabilityDraft.severity,
      cvssScore: score,
      source: vulnerabilityDraft.source,
      componentIds: [vulnerabilityDraft.componentId],
    }, activeId), "Vulnerability added to triage");
    if (committed) setVulnerabilityDraft({ cveId: "", summary: "", severity: "high", cvssScore: "", source: "", componentId: "" });
  }

  function recordVex() {
    const committed = commit((current) => recordVexStatement(current, {
      vulnerabilityId: vexDraft.vulnerabilityId,
      componentId: vexDraft.componentId,
      status: vexDraft.status,
      justification: vexDraft.status === "notAffected" ? vexDraft.justification : undefined,
      impactStatement: vexDraft.impactStatement,
      actionStatement: vexDraft.actionStatement,
    }, activeId), "Immutable VEX statement recorded");
    if (committed) setVexDraft((draft) => ({ ...draft, impactStatement: "", actionStatement: "" }));
  }

  function recordEvidence() {
    const committed = commit((current) => recordTestEvidence(current, {
      title: evidenceDraft.title,
      type: evidenceDraft.type,
      outcome: evidenceDraft.outcome,
      tool: evidenceDraft.tool,
      executedAt: new Date(evidenceDraft.executedAt).toISOString(),
      artifactUri: evidenceDraft.artifactUri,
      artifactHash: evidenceDraft.artifactHash,
      notes: evidenceDraft.notes,
      componentIds: evidenceDraft.componentId ? [evidenceDraft.componentId] : [],
      vulnerabilityIds: evidenceDraft.vulnerabilityId ? [evidenceDraft.vulnerabilityId] : [],
    }, activeId), "Test evidence sealed");
    if (committed) setEvidenceDraft((draft) => ({ ...draft, title: "", tool: "", artifactUri: "", artifactHash: "", componentId: "", vulnerabilityId: "", notes: "" }));
  }

  function createChange() {
    const committed = commit((current) => createChangeImpactAssessment(current, {
      title: changeDraft.title,
      summary: changeDraft.summary,
      impact: changeDraft.impact,
      baselineId: changeDraft.baselineId || undefined,
      componentIds: changeDraft.componentId ? [changeDraft.componentId] : [],
      vulnerabilityIds: changeDraft.vulnerabilityId ? [changeDraft.vulnerabilityId] : [],
      evidenceIds: changeDraft.evidenceId ? [changeDraft.evidenceId] : [],
      requiredActions: splitValues(changeDraft.requiredActions),
    }, activeId), "Change-impact assessment created");
    if (committed) setChangeDraft({ title: "", summary: "", impact: "medium", baselineId: "", componentId: "", vulnerabilityId: "", evidenceId: "", requiredActions: "" });
  }

  function transitionChange(id: string, status: ChangeImpactStatus) {
    const committed = commit(
      (current) => setChangeImpactStatus(current, id, status, activeId, changeNotes[id]),
      `Change impact moved to ${CHANGE_IMPACT_STATUS_LABELS[status].toLowerCase()}`,
    );
    if (committed) setChangeNotes((notes) => ({ ...notes, [id]: "" }));
  }

  return (
    <div className="continuous-page">
      <header className="continuous-titlebar">
        <div>
          <span className="eyebrow">Continuous assurance control room</span>
          <h1>Product Assurance</h1>
          <p>Track the product BOM, make accountable CVE/VEX decisions, seal evidence, reuse attack knowledge, monitor drift, and connect the assurance ecosystem.</p>
        </div>
        <div className="continuous-actor">
          <span>Acting as</span>
          {activeMembers.length ? (
            <Select
              aria-label="Active assurance identity"
              value={activeId ?? ""}
              onChange={(event) => {
                try {
                  app.commitGovernance((current) => selectGovernanceActor(current, event.target.value));
                  app.toast("Active governance identity changed", "success");
                } catch (error) {
                  app.toast(error instanceof Error ? error.message : String(error), "error");
                }
              }}
              options={activeMembers.map((member) => ({ value: member.id, label: `${member.name} · ${member.role}` }))}
            />
          ) : <b>Governance setup required</b>}
          {active ? <small>{governancePermissions(active.role).filter((permission) => ["manageInventory", "triageVulnerabilities", "recordEvidence", "assessChanges", "approveWork", "manageKnowledge", "importAssuranceData", "runMonitoring", "manageIntegrations"].includes(permission)).length} assurance permissions active</small> : <Button size="sm" variant="subtle" onClick={() => app.setView("governance")}>Configure roles</Button>}
        </div>
      </header>

      <div className={`continuous-integrity ${summary.integrity.valid ? "is-valid" : "is-broken"}`} role="status">
        {summary.integrity.valid ? <IconCheck size={18} /> : <IconWarning size={18} />}
        <div>
          <b>{summary.integrity.valid ? "Assurance history verified" : "Assurance integrity failure"}</b>
          <span>{summary.integrity.valid ? `${summary.auditEntries} state-bound SHA-256 event${summary.auditEntries === 1 ? "" : "s"}; VEX and evidence records are append-only.` : summary.integrity.reason}</span>
        </div>
        <code>{state.auditLog[state.auditLog.length - 1]?.hash.slice(0, 16)}…</code>
      </div>

      <div className="continuous-metrics">
        <div><span>BOM components</span><b>{summary.components}</b><small>versioned inventory records</small></div>
        <div><span>Open CVEs</span><b>{summary.openVulnerabilities}</b><small>affected or unassessed</small></div>
        <div><span>Test evidence</span><b>{summary.evidence}</b><small>{summary.passingEvidence} passed · {summary.failedEvidence} failed</small></div>
        <div><span>Open changes</span><b>{summary.openChanges}</b><small>awaiting review or approval</small></div>
      </div>

      <div className="continuous-toolbar">
        <Tabs
          tabs={[
            { id: "inventory", label: <>BOM <span className="tab-count">{summary.components}</span></> },
            { id: "vulnerabilities", label: <>CVE / VEX <span className="tab-count">{summary.vulnerabilities}</span></> },
            { id: "evidence", label: <>Test evidence <span className="tab-count">{summary.evidence}</span></> },
            { id: "changes", label: <>Change impact <span className="tab-count">{state.changeImpacts.length}</span></> },
            { id: "operations", label: <>Operations <span className="tab-count">{summary.openFindings}</span></> },
            { id: "history", label: <>History <span className="tab-count">{summary.auditEntries}</span></> },
          ]}
          active={tab}
          onChange={(value) => setTab(value as AssuranceTab)}
        />
      </div>

      {tab === "inventory" && (
        <div className="continuous-grid">
          <section className="continuous-panel">
            <div className="continuous-panel-head"><div><span>Product inventory</span><b>Bill of materials</b></div><Pill>{summary.components} tracked</Pill></div>
            {state.components.length === 0 ? (
              <div className="continuous-empty"><IconFile size={24} /><b>No components recorded</b><span>Add the first versioned software, firmware, device, or container identity.</span></div>
            ) : (
              <div className="continuous-record-list">
                {state.components.map((component) => {
                  const cveCount = componentCveCounts.get(component.id) ?? 0;
                  return <article id={`continuous-component-${component.id}`} tabIndex={-1} className={`continuous-record ${searchTarget === `component-${component.id}` ? "is-search-target" : ""}`} key={component.id}>
                    <div className="continuous-record-icon"><IconFile size={19} /></div>
                    <div className="continuous-record-main"><span>{BOM_COMPONENT_TYPE_LABELS[component.type]} · {component.scope}</span><b>{component.name} <em>{component.version}</em></b><p>{component.supplier || "Supplier not recorded"}{component.purl ? ` · ${component.purl}` : ""}</p><code>{component.bomRef}</code></div>
                    <div className="continuous-record-meta"><Pill tone={cveCount ? "warn" : "success"}>{cveCount} CVE{cveCount === 1 ? "" : "s"}</Pill><small>{component.licenses.join(", ") || "No license data"}</small></div>
                  </article>;
                })}
              </div>
            )}
          </section>
          <aside className="continuous-panel continuous-side-panel">
            <div className="continuous-panel-head"><div><span>Controlled action</span><b>Add BOM component</b></div><IconPlus size={18} /></div>
            <div className="continuous-form">
              <div className="continuous-form-row"><Field label="Name"><TextInput value={componentDraft.name} onChange={(event) => setComponentDraft((draft) => ({ ...draft, name: event.target.value }))} placeholder="OpenSSL" /></Field><Field label="Version"><TextInput value={componentDraft.version} onChange={(event) => setComponentDraft((draft) => ({ ...draft, version: event.target.value }))} placeholder="3.2.1" /></Field></div>
              <Field label="Component type"><Select value={componentDraft.type} onChange={(event) => setComponentDraft((draft) => ({ ...draft, type: event.target.value as BomComponentType }))} options={COMPONENT_TYPE_OPTIONS} /></Field>
              <Field label="Supplier"><TextInput value={componentDraft.supplier} onChange={(event) => setComponentDraft((draft) => ({ ...draft, supplier: event.target.value }))} placeholder="Supplier or upstream project" /></Field>
              <Field label="Package URL" hint="CycloneDX/SPDX-ready identity"><TextInput value={componentDraft.purl} onChange={(event) => setComponentDraft((draft) => ({ ...draft, purl: event.target.value }))} placeholder="pkg:generic/openssl@3.2.1" /></Field>
              <Field label="Licenses" hint="Comma separated SPDX identifiers"><TextInput value={componentDraft.licenses} onChange={(event) => setComponentDraft((draft) => ({ ...draft, licenses: event.target.value }))} placeholder="Apache-2.0" /></Field>
              <Button icon={<IconPlus size={16} />} disabled={!canManageInventory || !componentDraft.name.trim() || !componentDraft.version.trim()} onClick={addComponent}>Add to BOM</Button>
            </div>
          </aside>
        </div>
      )}

      {tab === "vulnerabilities" && (
        <div className="continuous-grid">
          <section className="continuous-panel">
            <div className="continuous-panel-head"><div><span>Exposure decisions</span><b>Vulnerability triage</b></div><Pill tone={summary.openVulnerabilities ? "warn" : "success"}>{summary.openVulnerabilities} open</Pill></div>
            {state.vulnerabilities.length === 0 ? (
              <div className="continuous-empty"><IconShield size={24} /><b>No vulnerabilities tracked</b><span>Add a CVE against a BOM component, then record an accountable VEX decision.</span></div>
            ) : (
              <div className="continuous-vulnerability-list">
                {state.vulnerabilities.map((vulnerability) => (
                  <article id={`continuous-vulnerability-${vulnerability.id}`} tabIndex={-1} className={`continuous-vulnerability ${searchTarget === `vulnerability-${vulnerability.id}` ? "is-search-target" : ""}`} key={vulnerability.id}>
                    <div className="continuous-vulnerability-head"><div><span>{vulnerability.source} · detected {shortDate(vulnerability.detectedAt)}</span><b>{vulnerability.cveId}</b></div><Pill tone={severityTone(vulnerability.severity)}>{VULNERABILITY_SEVERITY_LABELS[vulnerability.severity]}{vulnerability.cvssScore === undefined ? "" : ` · ${vulnerability.cvssScore}`}</Pill></div>
                    <p>{vulnerability.summary}</p>
                    <div className="continuous-vex-links">
                      {vulnerability.componentIds.map((componentId) => {
                        const latest = latestVexByPair.get(vexPairKey(vulnerability.id, componentId));
                        const status = latest?.status ?? "unassessed";
                        return <button key={componentId} onClick={() => setVexDraft((draft) => ({ ...draft, vulnerabilityId: vulnerability.id, componentId }))}><span>{componentNames.get(componentId) ?? componentId}</span><Pill tone={vexTone(status)}>{latest ? VEX_STATUS_LABELS[latest.status] : "Unassessed"}</Pill></button>;
                      })}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
          <aside className="continuous-panel continuous-side-panel">
            <div className="continuous-panel-head"><div><span>Controlled actions</span><b>CVE and VEX</b></div><IconWarning size={18} /></div>
            <details className="continuous-disclosure" open={state.vulnerabilities.length === 0}>
              <summary>Add vulnerability</summary>
              <div className="continuous-form">
                <div className="continuous-form-row"><Field label="CVE id"><TextInput value={vulnerabilityDraft.cveId} onChange={(event) => setVulnerabilityDraft((draft) => ({ ...draft, cveId: event.target.value }))} placeholder="CVE-2026-12345" /></Field><Field label="CVSS"><TextInput type="number" min="0" max="10" step="0.1" value={vulnerabilityDraft.cvssScore} onChange={(event) => setVulnerabilityDraft((draft) => ({ ...draft, cvssScore: event.target.value }))} placeholder="8.1" /></Field></div>
                <Field label="Severity"><Select value={vulnerabilityDraft.severity} onChange={(event) => setVulnerabilityDraft((draft) => ({ ...draft, severity: event.target.value as VulnerabilitySeverity }))} options={SEVERITY_OPTIONS} /></Field>
                <Field label="Affected component"><Select value={vulnerabilityDraft.componentId} onChange={(event) => setVulnerabilityDraft((draft) => ({ ...draft, componentId: event.target.value }))} options={[{ value: "", label: "Select component" }, ...state.components.map((component) => ({ value: component.id, label: `${component.name} ${component.version}` }))]} /></Field>
                <Field label="Advisory source"><TextInput value={vulnerabilityDraft.source} onChange={(event) => setVulnerabilityDraft((draft) => ({ ...draft, source: event.target.value }))} placeholder="NVD or supplier advisory" /></Field>
                <Field label="Summary"><TextArea rows={3} value={vulnerabilityDraft.summary} onChange={(event) => setVulnerabilityDraft((draft) => ({ ...draft, summary: event.target.value }))} /></Field>
                <Button disabled={!canTriage || !vulnerabilityDraft.cveId.trim() || !vulnerabilityDraft.summary.trim() || !vulnerabilityDraft.componentId} onClick={addCve}>Add vulnerability</Button>
              </div>
            </details>
            <details className="continuous-disclosure" open={state.vulnerabilities.length > 0}>
              <summary>Record VEX statement</summary>
              <div className="continuous-form">
                <Field label="Vulnerability"><Select value={vexDraft.vulnerabilityId} onChange={(event) => { const vulnerabilityId = event.target.value; const vulnerability = state.vulnerabilities.find((candidate) => candidate.id === vulnerabilityId); setVexDraft((draft) => ({ ...draft, vulnerabilityId, componentId: vulnerability?.componentIds[0] ?? "" })); }} options={[{ value: "", label: "Select CVE" }, ...state.vulnerabilities.map((vulnerability) => ({ value: vulnerability.id, label: vulnerability.cveId }))]} /></Field>
                <Field label="Component"><Select value={vexDraft.componentId} onChange={(event) => setVexDraft((draft) => ({ ...draft, componentId: event.target.value }))} options={[{ value: "", label: "Select component" }, ...vexComponents.map((component) => ({ value: component.id, label: `${component.name} ${component.version}` }))]} /></Field>
                <Field label="Product status"><Select value={vexDraft.status} onChange={(event) => setVexDraft((draft) => ({ ...draft, status: event.target.value as VexStatus }))} options={VEX_STATUS_OPTIONS} /></Field>
                {vexDraft.status === "notAffected" && <Field label="Justification"><Select value={vexDraft.justification} onChange={(event) => setVexDraft((draft) => ({ ...draft, justification: event.target.value as VexJustification }))} options={VEX_JUSTIFICATION_OPTIONS} /></Field>}
                <Field label="Impact statement"><TextArea rows={3} value={vexDraft.impactStatement} onChange={(event) => setVexDraft((draft) => ({ ...draft, impactStatement: event.target.value }))} placeholder="Why this product status is correct" /></Field>
                <Field label="Action statement" hint="Required while affected or under investigation"><TextArea rows={2} value={vexDraft.actionStatement} onChange={(event) => setVexDraft((draft) => ({ ...draft, actionStatement: event.target.value }))} placeholder="Remediation or investigation action" /></Field>
                <Button disabled={!canTriage || !vexDraft.vulnerabilityId || !vexDraft.componentId || !vexDraft.impactStatement.trim()} onClick={recordVex}>Seal VEX statement</Button>
              </div>
            </details>
          </aside>
        </div>
      )}

      {tab === "evidence" && (
        <div className="continuous-grid">
          <section className="continuous-panel">
            <div className="continuous-panel-head"><div><span>Verification artifacts</span><b>Immutable test evidence</b></div><Pill>{summary.evidence} sealed</Pill></div>
            {state.testEvidence.length === 0 ? (
              <div className="continuous-empty"><IconBadgeCheck size={24} /><b>No evidence sealed</b><span>Record test results and artifact provenance against components, CVEs, or TARA threats.</span></div>
            ) : (
              <div className="continuous-record-list">
                {[...state.testEvidence].reverse().map((record) => <article id={`continuous-evidence-${record.id}`} tabIndex={-1} className={`continuous-record ${searchTarget === `evidence-${record.id}` ? "is-search-target" : ""}`} key={record.id}>
                  <div className="continuous-record-icon"><IconBadgeCheck size={19} /></div>
                  <div className="continuous-record-main"><span>{TEST_EVIDENCE_TYPE_LABELS[record.type]} · executed {shortDate(record.executedAt)}</span><b>{record.title}</b><p>{record.tool || "Tool not recorded"}{record.notes ? ` · ${record.notes}` : ""}</p><code>sha256:{record.recordDigest}</code></div>
                  <div className="continuous-record-meta"><Pill tone={evidenceTone(record.outcome)}>{TEST_EVIDENCE_OUTCOME_LABELS[record.outcome]}</Pill><small>{record.componentIds.map((id) => componentNames.get(id)).filter(Boolean).join(", ") || "Project-wide"}</small></div>
                </article>)}
              </div>
            )}
          </section>
          <aside className="continuous-panel continuous-side-panel">
            <div className="continuous-panel-head"><div><span>Irreversible action</span><b>Seal test evidence</b></div><IconBadgeCheck size={18} /></div>
            <div className="continuous-warning"><IconWarning size={17} /><span>Evidence cannot be edited or deleted. Corrections must be recorded as a new evidence entry.</span></div>
            <div className="continuous-form">
              <Field label="Evidence title"><TextInput value={evidenceDraft.title} onChange={(event) => setEvidenceDraft((draft) => ({ ...draft, title: event.target.value }))} placeholder="TLS regression suite" /></Field>
              <div className="continuous-form-row"><Field label="Type"><Select value={evidenceDraft.type} onChange={(event) => setEvidenceDraft((draft) => ({ ...draft, type: event.target.value as TestEvidenceType }))} options={EVIDENCE_TYPE_OPTIONS} /></Field><Field label="Outcome"><Select value={evidenceDraft.outcome} onChange={(event) => setEvidenceDraft((draft) => ({ ...draft, outcome: event.target.value as TestEvidenceOutcome }))} options={EVIDENCE_OUTCOME_OPTIONS} /></Field></div>
              <Field label="Executed at"><TextInput type="datetime-local" value={evidenceDraft.executedAt} onChange={(event) => setEvidenceDraft((draft) => ({ ...draft, executedAt: event.target.value }))} /></Field>
              <Field label="Tool or lab"><TextInput value={evidenceDraft.tool} onChange={(event) => setEvidenceDraft((draft) => ({ ...draft, tool: event.target.value }))} placeholder="pytest 8.3 / supplier lab" /></Field>
              <Field label="Linked component"><Select value={evidenceDraft.componentId} onChange={(event) => setEvidenceDraft((draft) => ({ ...draft, componentId: event.target.value }))} options={[{ value: "", label: "Project-wide" }, ...state.components.map((component) => ({ value: component.id, label: `${component.name} ${component.version}` }))]} /></Field>
              <Field label="Linked CVE"><Select value={evidenceDraft.vulnerabilityId} onChange={(event) => setEvidenceDraft((draft) => ({ ...draft, vulnerabilityId: event.target.value }))} options={[{ value: "", label: "No CVE link" }, ...state.vulnerabilities.map((vulnerability) => ({ value: vulnerability.id, label: vulnerability.cveId }))]} /></Field>
              <Field label="Artifact URI"><TextInput value={evidenceDraft.artifactUri} onChange={(event) => setEvidenceDraft((draft) => ({ ...draft, artifactUri: event.target.value }))} placeholder="artifact://ci/run/1842" /></Field>
              <Field label="Artifact hash"><TextInput value={evidenceDraft.artifactHash} onChange={(event) => setEvidenceDraft((draft) => ({ ...draft, artifactHash: event.target.value }))} placeholder="sha256:…" /></Field>
              <Field label="Notes"><TextArea rows={3} value={evidenceDraft.notes} onChange={(event) => setEvidenceDraft((draft) => ({ ...draft, notes: event.target.value }))} /></Field>
              <Button disabled={!canRecordEvidence || !evidenceDraft.title.trim() || !evidenceDraft.executedAt} onClick={recordEvidence}>Seal evidence record</Button>
            </div>
          </aside>
        </div>
      )}

      {tab === "changes" && (
        <div className="continuous-grid">
          <section className="continuous-panel">
            <div className="continuous-panel-head"><div><span>Release decisions</span><b>Change-impact queue</b></div><Pill tone={summary.openChanges ? "warn" : "success"}>{summary.openChanges} open</Pill></div>
            {state.changeImpacts.length === 0 ? (
              <div className="continuous-empty"><IconRefresh size={24} /><b>No change assessed</b><span>Compare an engineering change to a sealed baseline and route it through independent approval.</span></div>
            ) : (
              <div className="continuous-change-list">
                {[...state.changeImpacts].reverse().map((assessment) => <article id={`continuous-change-${assessment.id}`} tabIndex={-1} className={`continuous-change ${searchTarget === `change-${assessment.id}` ? "is-search-target" : ""}`} key={assessment.id}>
                  <div className="continuous-change-head"><div><span>{CHANGE_IMPACT_LEVEL_LABELS[assessment.impact]} impact · {shortDate(assessment.updatedAt)}</span><b>{assessment.title}</b></div><Pill tone={changeTone(assessment.status)}>{CHANGE_IMPACT_STATUS_LABELS[assessment.status]}</Pill></div>
                  <p>{assessment.summary}</p>
                  <div className="continuous-change-links"><span>{assessment.componentIds.length} component{assessment.componentIds.length === 1 ? "" : "s"}</span><span>{assessment.vulnerabilityIds.length} CVE{assessment.vulnerabilityIds.length === 1 ? "" : "s"}</span><span>{assessment.evidenceIds.length} evidence record{assessment.evidenceIds.length === 1 ? "" : "s"}</span><span>{assessment.requiredActions.length} required action{assessment.requiredActions.length === 1 ? "" : "s"}</span></div>
                  {assessment.approvalNote && <p className="continuous-decision-note">{assessment.approvalNote} · {memberNames.get(assessment.approvedBy ?? "") ?? "Unknown approver"}</p>}
                  {assessment.status !== "implemented" && <div className="continuous-change-actions">
                    <TextInput aria-label={`Decision note for ${assessment.title}`} value={changeNotes[assessment.id] ?? ""} onChange={(event) => setChangeNotes((notes) => ({ ...notes, [assessment.id]: event.target.value }))} placeholder="Decision note (required for changes or approval)" />
                    {assessment.status === "draft" && <Button size="sm" disabled={!canAssessChanges} onClick={() => transitionChange(assessment.id, "inReview")}>Submit for review</Button>}
                    {assessment.status === "changesRequested" && <Button size="sm" disabled={!canAssessChanges} onClick={() => transitionChange(assessment.id, "inReview")}>Resubmit</Button>}
                    {assessment.status === "inReview" && <Button size="sm" variant="subtle" disabled={!canAssessChanges || !changeNotes[assessment.id]?.trim()} onClick={() => transitionChange(assessment.id, "changesRequested")}>Request changes</Button>}
                    {assessment.status === "inReview" && <Button size="sm" disabled={!canApprove || activeId === assessment.createdBy || !changeNotes[assessment.id]?.trim()} onClick={() => transitionChange(assessment.id, "approved")}>Approve</Button>}
                    {assessment.status === "approved" && <Button size="sm" disabled={!canAssessChanges} onClick={() => transitionChange(assessment.id, "implemented")}>Mark implemented</Button>}
                  </div>}
                </article>)}
              </div>
            )}
          </section>
          <aside className="continuous-panel continuous-side-panel">
            <div className="continuous-panel-head"><div><span>Controlled action</span><b>Assess change</b></div><IconRefresh size={18} /></div>
            <div className="continuous-form">
              <Field label="Change title"><TextInput value={changeDraft.title} onChange={(event) => setChangeDraft((draft) => ({ ...draft, title: event.target.value }))} placeholder="Upgrade gateway TLS stack" /></Field>
              <Field label="Impact"><Select value={changeDraft.impact} onChange={(event) => setChangeDraft((draft) => ({ ...draft, impact: event.target.value as ChangeImpactLevel }))} options={IMPACT_OPTIONS} /></Field>
              <Field label="Compared baseline"><Select value={changeDraft.baselineId} onChange={(event) => setChangeDraft((draft) => ({ ...draft, baselineId: event.target.value }))} options={[{ value: "", label: "No sealed baseline" }, ...governance.baselines.map((baseline) => ({ value: baseline.id, label: baseline.name }))]} /></Field>
              <Field label="Affected component"><Select value={changeDraft.componentId} onChange={(event) => setChangeDraft((draft) => ({ ...draft, componentId: event.target.value }))} options={[{ value: "", label: "No component link" }, ...state.components.map((component) => ({ value: component.id, label: `${component.name} ${component.version}` }))]} /></Field>
              <Field label="Affected CVE"><Select value={changeDraft.vulnerabilityId} onChange={(event) => setChangeDraft((draft) => ({ ...draft, vulnerabilityId: event.target.value }))} options={[{ value: "", label: "No CVE link" }, ...state.vulnerabilities.map((vulnerability) => ({ value: vulnerability.id, label: vulnerability.cveId }))]} /></Field>
              <Field label="Supporting evidence"><Select value={changeDraft.evidenceId} onChange={(event) => setChangeDraft((draft) => ({ ...draft, evidenceId: event.target.value }))} options={[{ value: "", label: "No evidence link" }, ...state.testEvidence.map((evidence) => ({ value: evidence.id, label: evidence.title }))]} /></Field>
              <Field label="Assessment summary"><TextArea rows={4} value={changeDraft.summary} onChange={(event) => setChangeDraft((draft) => ({ ...draft, summary: event.target.value }))} /></Field>
              <Field label="Required actions" hint="Comma separated"><TextInput value={changeDraft.requiredActions} onChange={(event) => setChangeDraft((draft) => ({ ...draft, requiredActions: event.target.value }))} placeholder="Regression test, update VEX" /></Field>
              <Button disabled={!canAssessChanges || !changeDraft.title.trim() || !changeDraft.summary.trim()} onClick={createChange}>Create assessment</Button>
            </div>
          </aside>
        </div>
      )}

      {tab === "operations" && <ContinuousOperations searchTarget={searchTarget} />}

      {tab === "history" && (
        <section className="continuous-panel continuous-history-panel">
          <div className="continuous-panel-head"><div><span>Tamper-evident ledger</span><b>Continuous-assurance history</b></div><Pill tone={summary.integrity.valid ? "success" : "danger"}>{summary.integrity.valid ? "Verified" : "Broken"}</Pill></div>
          <div className="continuous-history-list">
            {[...state.auditLog].reverse().map((entry) => <article className="continuous-history-entry" key={entry.id}>
              <span className="continuous-sequence">{entry.sequence}</span>
              <div><span>{shortDate(entry.occurredAt)} · {memberNames.get(entry.actorId ?? "") ?? "System"}</span><b>{entry.summary}</b><small>{entry.action} · {entry.entityType}:{entry.entityId}</small></div>
              <code>{entry.hash.slice(0, 20)}…</code>
            </article>)}
          </div>
        </section>
      )}
    </div>
  );
}
