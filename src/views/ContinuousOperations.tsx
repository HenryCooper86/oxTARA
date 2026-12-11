import { tabPanelProps } from "../lib/tab-navigation";
import React, { useId, useEffect, useMemo, useState } from "react";
import { useApp } from "../lib/store-context";
import type {
  AssuranceFindingStatus,
  AssuranceImportFormat,
  AssuranceMonitorCadence,
  AssuranceMonitorKind,
  AttackKnowledgeKind,
  AttackKnowledgeSource,
  AttackKnowledgeStatus,
  BomComponentType,
  EcosystemIntegrationDirection,
  EcosystemIntegrationKind,
  IntegrationSyncStatus,
  Project,
} from "../lib/types";
import {
  ASSURANCE_IMPORT_FORMAT_LABELS,
  ASSURANCE_MONITOR_CADENCE_LABELS,
  ASSURANCE_MONITOR_KIND_LABELS,
  ATTACK_KNOWLEDGE_KIND_LABELS,
  ATTACK_KNOWLEDGE_SOURCE_LABELS,
  ECOSYSTEM_INTEGRATION_KIND_LABELS,
  FINDING_STATUS_LABELS,
  INTEGRATION_SYNC_STATUS_LABELS,
  applyAttackKnowledge,
  continuousOperationsSummary,
  createAssuranceMonitor,
  createEcosystemIntegration,
  importAdvisoryDocument,
  importBomDocument,
  latestAttackKnowledgeRevisions,
  previewAssuranceImport,
  monitorRunDisplaySummary,
  publishAttackKnowledge,
  recordIntegrationSync,
  runAssuranceMonitor,
  setAssuranceFindingStatus,
  setAssuranceMonitorStatus,
  setEcosystemIntegrationStatus,
} from "../lib/continuous-operations";
import { BOM_COMPONENT_TYPE_LABELS } from "../lib/continuous-assurance";
import { isTauri } from "../lib/store-context";
import { fetchOsvAdvisories, osvEligibleComponents } from "../lib/osv-fetch";
import { fetchNvdAdvisories, nvdEligibleComponents } from "../lib/nvd-fetch";
import { governanceMemberCan } from "../lib/governance";
import { Button, Field, Pill, Select, Tabs, Term, TextArea, TextInput } from "../components/ui";
import { WhenToUse } from "../components/assurance/WhenToUse";
import { loadImportDocument } from "../lib/import-file";
import { IconBadgeCheck, IconBrain, IconDownload, IconFlow, IconRefresh, IconWarning } from "../components/icons";

type OperationsTab = "knowledge" | "imports" | "monitoring" | "integrations";

const KNOWLEDGE_KIND_OPTIONS = (Object.keys(ATTACK_KNOWLEDGE_KIND_LABELS) as AttackKnowledgeKind[])
  .map((value) => ({ value, label: ATTACK_KNOWLEDGE_KIND_LABELS[value] }));
const KNOWLEDGE_SOURCE_OPTIONS = (Object.keys(ATTACK_KNOWLEDGE_SOURCE_LABELS) as AttackKnowledgeSource[])
  .map((value) => ({ value, label: ATTACK_KNOWLEDGE_SOURCE_LABELS[value] }));
const KNOWLEDGE_STATUS_OPTIONS: { value: AttackKnowledgeStatus; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "deprecated", label: "Deprecated" },
];
const COMPONENT_TYPE_OPTIONS = (Object.keys(BOM_COMPONENT_TYPE_LABELS) as BomComponentType[])
  .map((value) => ({ value, label: BOM_COMPONENT_TYPE_LABELS[value] }));
/** First other supported format whose preview accepts the document with at least one valid record. */
function detectImportFormat(document: string, exclude: AssuranceImportFormat): AssuranceImportFormat | null {
  for (const format of Object.keys(ASSURANCE_IMPORT_FORMAT_LABELS) as AssuranceImportFormat[]) {
    if (format === exclude) continue;
    try {
      if (previewAssuranceImport(document, format).validRecords > 0) return format;
    } catch { /* not this format */ }
  }
  return null;
}

const LIVE_FETCH_BROWSER_REASON = "Live fetch needs the desktop app. In the browser, paste an OSV export, or advisories in Generic advisory JSON, into the JSON document box under Imports.";

const IMPORT_FORMAT_OPTIONS = (Object.keys(ASSURANCE_IMPORT_FORMAT_LABELS) as AssuranceImportFormat[])
  .map((value) => ({ value, label: ASSURANCE_IMPORT_FORMAT_LABELS[value] }));
const MONITOR_KIND_OPTIONS = (Object.keys(ASSURANCE_MONITOR_KIND_LABELS) as AssuranceMonitorKind[])
  .map((value) => ({ value, label: ASSURANCE_MONITOR_KIND_LABELS[value] }));
const MONITOR_CADENCE_OPTIONS = (Object.keys(ASSURANCE_MONITOR_CADENCE_LABELS) as AssuranceMonitorCadence[])
  .map((value) => ({ value, label: ASSURANCE_MONITOR_CADENCE_LABELS[value] }));
const INTEGRATION_KIND_OPTIONS = (Object.keys(ECOSYSTEM_INTEGRATION_KIND_LABELS) as EcosystemIntegrationKind[])
  .map((value) => ({ value, label: ECOSYSTEM_INTEGRATION_KIND_LABELS[value] }));
const DIRECTION_OPTIONS: { value: EcosystemIntegrationDirection; label: string }[] = [
  { value: "inbound", label: "Inbound" },
  { value: "outbound", label: "Outbound" },
  { value: "bidirectional", label: "Bidirectional" },
];
const SYNC_STATUS_OPTIONS = (Object.keys(INTEGRATION_SYNC_STATUS_LABELS) as IntegrationSyncStatus[])
  .map((value) => ({ value, label: INTEGRATION_SYNC_STATUS_LABELS[value] }));
const OPERATIONS_DATE_FORMAT = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function shortDate(value: string): string {
  return OPERATIONS_DATE_FORMAT.format(new Date(value));
}

function splitValues(value: string): string[] {
  return value.split(",").map((entry) => entry.trim()).filter(Boolean);
}

function findingTone(severity: string): "default" | "info" | "warn" | "danger" {
  if (severity === "critical" || severity === "high") return "danger";
  if (severity === "medium") return "warn";
  if (severity === "low") return "info";
  return "default";
}

function syncTone(status: IntegrationSyncStatus): "success" | "warn" | "danger" {
  if (status === "success") return "success";
  if (status === "partial") return "warn";
  return "danger";
}

function targetTab(target: string | null): OperationsTab | undefined {
  if (!target) return undefined;
  if (target.startsWith("knowledge-")) return "knowledge";
  if (target.startsWith("import-")) return "imports";
  if (target.startsWith("monitor-") || target.startsWith("finding-")) return "monitoring";
  if (target.startsWith("integration-")) return "integrations";
  return undefined;
}

export function ContinuousOperations({ searchTarget }: { searchTarget: string | null }) {
  const tabPanelId = useId();
  const app = useApp();
  const project = app.current!;
  const state = project.continuousAssurance!;
  const governance = project.governance!;
  const activeId = governance.activeMemberId;
  const [tab, setTab] = useState<OperationsTab>("knowledge");
  const [knowledgeDraft, setKnowledgeDraft] = useState({
    knowledgeId: "", title: "", description: "", kind: "attackPattern" as AttackKnowledgeKind,
    status: "active" as AttackKnowledgeStatus, source: "manual" as AttackKnowledgeSource,
    externalId: "", tags: "", preconditions: "", attackSteps: "", mitigations: "", componentType: "" as BomComponentType | "",
  });
  const [applicationDraft, setApplicationDraft] = useState({ revisionId: "", threatId: "", note: "" });
  const [importDraft, setImportDraft] = useState({ format: "cycloneDx" as AssuranceImportFormat, sourceName: "", integrationId: "", document: "" });
  const [importPreview, setImportPreview] = useState<string>("");
  const [monitorDraft, setMonitorDraft] = useState({ name: "", kind: "vulnerabilityExposure" as AssuranceMonitorKind, cadence: "daily" as AssuranceMonitorCadence, thresholdDays: "90", integrationId: "" });
  const [findingNotes, setFindingNotes] = useState<Record<string, string>>({});
  const [integrationDraft, setIntegrationDraft] = useState({ name: "", kind: "osv" as EcosystemIntegrationKind, direction: "inbound" as EcosystemIntegrationDirection, endpoint: "" });
  const [syncDraft, setSyncDraft] = useState({ integrationId: "", status: "success" as IntegrationSyncStatus, summary: "", recordsRead: "0", recordsWritten: "0", externalReference: "" });

  const summary = useMemo(() => continuousOperationsSummary(state), [state]);
  const latestKnowledge = useMemo(() => latestAttackKnowledgeRevisions(state), [state]);
  const activeKnowledge = useMemo(() => latestKnowledge.filter((revision) => revision.status === "active"), [latestKnowledge]);
  const applicationCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const application of state.knowledgeApplications) counts.set(application.knowledgeId, (counts.get(application.knowledgeId) ?? 0) + 1);
    return counts;
  }, [state.knowledgeApplications]);
  const integrationNames = useMemo(() => new Map(state.integrations.map((integration) => [integration.id, integration.name])), [state.integrations]);
  const monitorRuns = state.monitorRuns;
  const latestRuns = useMemo(() => {
    const runs = new Map<string, typeof monitorRuns[number]>();
    for (const run of monitorRuns) runs.set(run.monitorId, run);
    return runs;
  }, [monitorRuns]);
  const integrationSyncs = state.integrationSyncs;
  const latestSyncs = useMemo(() => {
    const syncs = new Map<string, typeof integrationSyncs[number]>();
    for (const sync of integrationSyncs) syncs.set(sync.integrationId, sync);
    return syncs;
  }, [integrationSyncs]);
  const threatOptions = useMemo(() => project.items.flatMap((item) => item.assets.flatMap((asset) => asset.threatScenarios.map((threat) => ({
    value: threat.id,
    label: `${item.name} › ${asset.name} › ${threat.title}`,
  })))), [project.items]);

  const canManageKnowledge = governanceMemberCan(governance, activeId, "manageKnowledge");
  const canImport = governanceMemberCan(governance, activeId, "importAssuranceData");
  const canMonitor = governanceMemberCan(governance, activeId, "runMonitoring");
  const canIntegrate = governanceMemberCan(governance, activeId, "manageIntegrations");

  useEffect(() => {
    const nextTab = targetTab(searchTarget);
    if (nextTab) setTab(nextTab);
  }, [searchTarget]);

  useEffect(() => {
    if (!searchTarget || targetTab(searchTarget) !== tab) return;
    const frame = window.requestAnimationFrame(() => document.getElementById(`continuous-${searchTarget}`)?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [searchTarget, tab]);

  function commit(change: (current: Project) => Project, success: string, expectedProjectId?: string): boolean {
    try {
      // A false return means the analysis changed under an async producer (the
      // OSV/NVD fetches below) between its await and this commit — nothing was
      // sealed, so this is a cancellation, not a success and not an error.
      if (!app.commitContinuousAssurance(change, expectedProjectId)) return false;
      app.toast(success, "success");
      return true;
    } catch (error) {
      app.toast(error instanceof Error ? error.message : String(error), "error");
      return false;
    }
  }

  function publishKnowledge() {
    const committed = commit((current) => publishAttackKnowledge(current, {
      knowledgeId: knowledgeDraft.knowledgeId || undefined,
      title: knowledgeDraft.title,
      description: knowledgeDraft.description,
      kind: knowledgeDraft.kind,
      status: knowledgeDraft.status,
      source: knowledgeDraft.source,
      externalId: knowledgeDraft.externalId,
      tags: splitValues(knowledgeDraft.tags),
      preconditions: splitValues(knowledgeDraft.preconditions),
      attackSteps: splitValues(knowledgeDraft.attackSteps),
      mitigations: splitValues(knowledgeDraft.mitigations),
      componentTypes: knowledgeDraft.componentType ? [knowledgeDraft.componentType] : [],
    }, activeId), knowledgeDraft.knowledgeId ? "Knowledge revision published" : "Reusable knowledge published");
    if (committed) setKnowledgeDraft({ knowledgeId: "", title: "", description: "", kind: "attackPattern", status: "active", source: "manual", externalId: "", tags: "", preconditions: "", attackSteps: "", mitigations: "", componentType: "" });
  }

  function reviseKnowledge(knowledgeId: string) {
    const revision = latestKnowledge.find((candidate) => candidate.knowledgeId === knowledgeId);
    if (!revision) return;
    setKnowledgeDraft({
      knowledgeId: revision.knowledgeId,
      title: revision.title,
      description: revision.description,
      kind: revision.kind,
      status: revision.status,
      source: revision.source,
      externalId: revision.externalId ?? "",
      tags: revision.tags.join(", "),
      preconditions: revision.preconditions.join(", "),
      attackSteps: revision.attackSteps.join(", "),
      mitigations: revision.mitigations.join(", "),
      componentType: revision.componentTypes[0] ?? "",
    });
  }

  function applyKnowledge() {
    const committed = commit((current) => applyAttackKnowledge(current, applicationDraft.revisionId, applicationDraft.threatId, activeId, applicationDraft.note), "Knowledge applied and provenance sealed");
    if (committed) setApplicationDraft({ revisionId: "", threatId: "", note: "" });
  }

  // Live fetch goes through the desktop shell; the browser build has no proxy for it.
  const desktop = isTauri();
  const [osvFetching, setOsvFetching] = useState(false);
  const [osvFailed, setOsvFailed] = useState(false);
  const osvComponents = useMemo(() => osvEligibleComponents(state), [state]);

  const [nvdFetching, setNvdFetching] = useState(false);
  const [nvdFailed, setNvdFailed] = useState(false);
  const nvdComponents = useMemo(() => nvdEligibleComponents(state), [state]);

  async function fetchNvd() {
    if (nvdFetching) return;
    // The fetch below awaits the network; capture the analysis it was launched
    // against so the commit can refuse to seal into a different project if the
    // user switches while the request is in flight.
    const expectedProjectId = project.id;
    setNvdFetching(true);
    try {
      const merged = await fetchNvdAdvisories(nvdComponents);
      const committed = commit((current) => importAdvisoryDocument(current, {
        format: "genericAdvisory",
        sourceName: "NVD (live)",
        document: merged.document,
      }, activeId), "NVD advisories fetched and sealed", expectedProjectId);
      setNvdFailed(!committed);
      if (committed) {
        app.toast(`NVD fetch sealed — ${merged.advisories} advisories across ${merged.fetchedCpes} component${merged.fetchedCpes === 1 ? "" : "s"}${merged.failedCpes.length ? `, ${merged.failedCpes.length} CPE${merged.failedCpes.length === 1 ? "" : "s"} failed (rate limits apply without an API key)` : ""}`, "success");
      }
    } catch (error) {
      setNvdFailed(true);
      app.toast(`NVD fetch failed: ${error instanceof Error ? error.message : String(error)}`, "error");
    } finally {
      setNvdFetching(false);
    }
  }

  async function fetchOsv() {
    if (osvFetching) return;
    // Same guard as fetchNvd: the await can span a project switch, and sealing
    // this analysis's advisories into another project would cross analyses.
    const expectedProjectId = project.id;
    setOsvFetching(true);
    try {
      const merged = await fetchOsvAdvisories(osvComponents);
      const committed = commit((current) => importAdvisoryDocument(current, {
        format: "osv",
        sourceName: "OSV.dev (live)",
        document: merged.document,
      }, activeId), "OSV advisories fetched and sealed", expectedProjectId);
      setOsvFailed(!committed);
      if (committed) {
        app.toast(`OSV fetch sealed — ${merged.advisories} advisories across ${merged.fetchedPurls} component${merged.fetchedPurls === 1 ? "" : "s"}${merged.failedPurls.length ? `, ${merged.failedPurls.length} purl${merged.failedPurls.length === 1 ? "" : "s"} failed` : ""}`, "success");
      }
    } catch (error) {
      setOsvFailed(true);
      app.toast(`OSV fetch failed: ${error instanceof Error ? error.message : String(error)}`, "error");
    } finally {
      setOsvFetching(false);
    }
  }

  const importSealBlocker = !canImport
    ? "Your role cannot import assurance data."
    : !importDraft.document.trim() ? "Paste a JSON document first."
    : !importPreview ? "Validate first."
    : !importDraft.sourceName.trim() ? "Enter a source name."
    : null;

  /** Fills the same textarea as pasting does; failures go to the existing error toast. */
  async function chooseImportFile() {
    try {
      const picked = await loadImportDocument();
      if (!picked) return;
      setImportDraft((draft) => ({ ...draft, document: picked.text, sourceName: draft.sourceName || picked.name.replace(/\.json$/i, "") }));
      setImportPreview("");
      app.toast(`Loaded ${picked.name}. Validate it before importing.`, "success");
    } catch (error) {
      app.toast(error instanceof Error ? error.message : String(error), "error");
    }
  }

  function previewImport() {
    try {
      const preview = previewAssuranceImport(importDraft.document, importDraft.format);
      setImportPreview(`${preview.summary} · sha256:${preview.documentDigest.slice(0, 16)}…`);
    } catch (error) {
      setImportPreview("");
      const message = error instanceof Error ? error.message : String(error);
      // The format defaults to CycloneDX, so pasted OSV/SPDX JSON fails with a BOM error; say which format fits.
      const alternative = detectImportFormat(importDraft.document, importDraft.format);
      app.toast(alternative ? `${message} This looks like ${ASSURANCE_IMPORT_FORMAT_LABELS[alternative]} — switch the format to ${ASSURANCE_IMPORT_FORMAT_LABELS[alternative]}.` : message, "error");
    }
  }

  function executeImport() {
    const input = { sourceName: importDraft.sourceName, document: importDraft.document, integrationId: importDraft.integrationId || undefined };
    const committed = importDraft.format === "cycloneDx" || importDraft.format === "spdx"
      ? commit((current) => importBomDocument(current, { ...input, format: importDraft.format as "cycloneDx" | "spdx" }, activeId), "BOM import sealed")
      : commit((current) => importAdvisoryDocument(current, { ...input, format: importDraft.format as "osv" | "genericAdvisory" }, activeId), "Advisory import correlated and sealed");
    if (committed) {
      setImportDraft((draft) => ({ ...draft, sourceName: "", document: "" }));
      setImportPreview("");
    }
  }

  function createMonitor() {
    const committed = commit((current) => createAssuranceMonitor(current, {
      name: monitorDraft.name,
      kind: monitorDraft.kind,
      cadence: monitorDraft.cadence,
      thresholdDays: monitorDraft.kind === "evidenceFreshness" ? Number(monitorDraft.thresholdDays) : undefined,
      integrationId: monitorDraft.kind === "integrationHealth" && monitorDraft.integrationId ? monitorDraft.integrationId : undefined,
    }, activeId), "Assurance monitor created");
    if (committed) setMonitorDraft({ name: "", kind: "vulnerabilityExposure", cadence: "daily", thresholdDays: "90", integrationId: "" });
  }

  function updateFinding(id: string, status: AssuranceFindingStatus) {
    const committed = commit((current) => setAssuranceFindingStatus(current, id, status, activeId, findingNotes[id]), `Finding marked ${FINDING_STATUS_LABELS[status].toLowerCase()}`);
    if (committed) setFindingNotes((notes) => ({ ...notes, [id]: "" }));
  }

  function createIntegration() {
    const committed = commit((current) => createEcosystemIntegration(current, integrationDraft, activeId), "Ecosystem integration created");
    if (committed) setIntegrationDraft({ name: "", kind: "osv", direction: "inbound", endpoint: "" });
  }

  function recordSync() {
    const committed = commit((current) => recordIntegrationSync(current, syncDraft.integrationId, {
      status: syncDraft.status,
      summary: syncDraft.summary,
      recordsRead: Number(syncDraft.recordsRead),
      recordsWritten: Number(syncDraft.recordsWritten),
      externalReference: syncDraft.externalReference,
    }, activeId), "Immutable sync receipt recorded");
    if (committed) setSyncDraft((draft) => ({ ...draft, summary: "", recordsRead: "0", recordsWritten: "0", externalReference: "" }));
  }

  return (
    <div className="continuous-operations">
      <section className="continuous-ops-hero">
        <div><span className="eyebrow">Assurance operations</span><h2>Knowledge, feeds, monitors, and ecosystem</h2><p>Reuse validated attack knowledge, ingest industry-standard BOM and advisory data, detect assurance drift, and keep connector outcomes auditable.</p><WhenToUse>Come here once your BOM exists, to bring in supplier data, watch for new vulnerabilities and connect other tools; the four tabs below split those jobs.</WhenToUse></div>
        <div className="continuous-ops-metrics">
          <div><span>Knowledge</span><b>{summary.activeKnowledge}</b><small>{summary.applications} applications</small></div>
          <div><span>Imports</span><b>{summary.imports}</b><small>sealed receipts</small></div>
          <div><span>Findings</span><b>{summary.openFindings}</b><small>{summary.criticalFindings} high priority</small></div>
          <div><span>Connectors</span><b>{summary.healthyIntegrations}/{summary.integrations}</b><small>healthy</small></div>
        </div>
      </section>

      <div className="continuous-ops-toolbar">
        <Tabs
          panelId={tabPanelId} label="Assurance operation sections"
          tabs={[
            { id: "knowledge", label: <>Attack knowledge <span className="tab-count">{summary.knowledgeEntries}</span></> },
            { id: "imports", label: <>Imports <span className="tab-count">{summary.imports}</span></> },
            { id: "monitoring", label: <>Monitoring <span className="tab-count">{summary.openFindings}</span></> },
            { id: "integrations", label: <>Integrations <span className="tab-count">{summary.integrations}</span></> },
          ]}
          active={tab}
          onChange={(value) => setTab(value as OperationsTab)}
        />
      </div>

      {tab === "knowledge" ? (
        <div className="continuous-grid" {...tabPanelProps(tabPanelId, tab)}>
          <section className="continuous-panel">
            <div className="continuous-panel-head"><div><span>Reusable security engineering</span><b>Published attack knowledge</b></div><Pill>{summary.knowledgeEntries} entries</Pill></div>
            <WhenToUse>Save reusable attack patterns and control packages so later analyses start from proven material; use it when you have solved a problem you expect to meet again.</WhenToUse>
            {latestKnowledge.length === 0 ? <div className="continuous-empty"><IconBrain size={24} /><b>No reusable knowledge published</b><span>Capture attack patterns, steps, and control packages with immutable revision provenance.</span></div> : (
              <div className="continuous-ops-list">
                {latestKnowledge.map((revision) => <article id={`continuous-knowledge-${revision.knowledgeId}`} tabIndex={-1} className={`continuous-ops-card ${searchTarget === `knowledge-${revision.knowledgeId}` ? "is-search-target" : ""}`} key={revision.knowledgeId}>
                  <div className="continuous-ops-card-head"><div><span>{ATTACK_KNOWLEDGE_SOURCE_LABELS[revision.source]}{revision.externalId ? ` · ${revision.externalId}` : ""}</span><b>{revision.title}</b></div><div><Pill tone={revision.status === "active" ? "success" : "default"}>Rev {revision.revision} · {revision.status}</Pill></div></div>
                  <p>{revision.description}</p>
                  <div className="continuous-ops-tags">{revision.tags.map((tag) => <span key={tag}>{tag}</span>)}</div>
                  <div className="continuous-ops-proof"><span>{revision.attackSteps.length} attack step{revision.attackSteps.length === 1 ? "" : "s"}</span><span>{revision.mitigations.length} mitigation{revision.mitigations.length === 1 ? "" : "s"}</span><span>{applicationCounts.get(revision.knowledgeId) ?? 0} application{applicationCounts.get(revision.knowledgeId) === 1 ? "" : "s"}</span><code>sha256:{revision.recordDigest.slice(0, 14)}…</code></div>
                  <Button size="sm" variant="subtle" disabled={!canManageKnowledge} onClick={() => reviseKnowledge(revision.knowledgeId)}>Publish revision</Button>
                </article>)}
              </div>
            )}
          </section>
          <aside className="continuous-panel continuous-side-panel">
            <div className="continuous-panel-head"><div><span>Controlled actions</span><b>Knowledge lifecycle</b></div><IconBrain size={18} /></div>
            <details className="continuous-disclosure" open>
              <summary>{knowledgeDraft.knowledgeId ? "Publish a new revision" : "Publish reusable knowledge"}</summary>
              <div className="continuous-form">
                <Field label="Title"><TextInput value={knowledgeDraft.title} onChange={(event) => setKnowledgeDraft((draft) => ({ ...draft, title: event.target.value }))} placeholder="Signed update enforcement" /></Field>
                <div className="continuous-form-row"><Field label="Kind"><Select value={knowledgeDraft.kind} onChange={(event) => setKnowledgeDraft((draft) => ({ ...draft, kind: event.target.value as AttackKnowledgeKind }))} options={KNOWLEDGE_KIND_OPTIONS} /></Field><Field label="Source"><Select value={knowledgeDraft.source} onChange={(event) => setKnowledgeDraft((draft) => ({ ...draft, source: event.target.value as AttackKnowledgeSource }))} options={KNOWLEDGE_SOURCE_OPTIONS} /></Field></div>
                <Field label="External id"><TextInput value={knowledgeDraft.externalId} onChange={(event) => setKnowledgeDraft((draft) => ({ ...draft, externalId: event.target.value }))} placeholder="CAPEC-184" /></Field>
                <Field label="Lifecycle status"><Select value={knowledgeDraft.status} onChange={(event) => setKnowledgeDraft((draft) => ({ ...draft, status: event.target.value as AttackKnowledgeStatus }))} options={KNOWLEDGE_STATUS_OPTIONS} /></Field>
                <Field label="Applies to"><Select value={knowledgeDraft.componentType} onChange={(event) => setKnowledgeDraft((draft) => ({ ...draft, componentType: event.target.value as BomComponentType | "" }))} options={[{ value: "", label: "Any component" }, ...COMPONENT_TYPE_OPTIONS]} /></Field>
                <Field label="Description"><TextArea rows={3} value={knowledgeDraft.description} onChange={(event) => setKnowledgeDraft((draft) => ({ ...draft, description: event.target.value }))} /></Field>
                <Field label="Attack steps" hint="Comma separated"><TextInput value={knowledgeDraft.attackSteps} onChange={(event) => setKnowledgeDraft((draft) => ({ ...draft, attackSteps: event.target.value }))} /></Field>
                <Field label="Mitigations" hint="Comma separated"><TextInput value={knowledgeDraft.mitigations} onChange={(event) => setKnowledgeDraft((draft) => ({ ...draft, mitigations: event.target.value }))} /></Field>
                <Field label="Tags" hint="Comma separated"><TextInput value={knowledgeDraft.tags} onChange={(event) => setKnowledgeDraft((draft) => ({ ...draft, tags: event.target.value }))} /></Field>
                <Button disabled={!canManageKnowledge || !knowledgeDraft.title.trim() || !knowledgeDraft.description.trim() || (!knowledgeDraft.attackSteps.trim() && !knowledgeDraft.mitigations.trim())} onClick={publishKnowledge}>{knowledgeDraft.knowledgeId ? "Seal new revision" : "Publish knowledge"}</Button>
              </div>
            </details>
            <details className="continuous-disclosure" open={activeKnowledge.length > 0}>
              <summary>Apply to TARA threat</summary>
              <div className="continuous-form">
                <Field label="Knowledge revision"><Select value={applicationDraft.revisionId} onChange={(event) => setApplicationDraft((draft) => ({ ...draft, revisionId: event.target.value }))} options={[{ value: "", label: "Select published entry" }, ...activeKnowledge.map((revision) => ({ value: revision.id, label: `${revision.title} · rev ${revision.revision}` }))]} /></Field>
                <Field label="Target threat"><Select value={applicationDraft.threatId} onChange={(event) => setApplicationDraft((draft) => ({ ...draft, threatId: event.target.value }))} options={[{ value: "", label: "Select TARA threat" }, ...threatOptions]} /></Field>
                <Field label="Application note"><TextArea rows={2} value={applicationDraft.note} onChange={(event) => setApplicationDraft((draft) => ({ ...draft, note: event.target.value }))} /></Field>
                <Button disabled={!canManageKnowledge || !applicationDraft.revisionId || !applicationDraft.threatId} onClick={applyKnowledge}>Apply and seal provenance</Button>
              </div>
            </details>
          </aside>
        </div>
      ) : null}

      {tab === "imports" ? (
        <div className="continuous-grid" {...tabPanelProps(tabPanelId, tab)}>
          <section className="continuous-panel">
            <div className="continuous-panel-head"><div><span>Supply-chain intake</span><b>Immutable import receipts</b></div><Pill>{state.importRecords.length} sealed</Pill></div>
            <WhenToUse>Load a supplier BOM or a vulnerability advisory file instead of retyping it; each import is kept as a <Term k="sealedRecord">sealed record</Term> so you can show where the data came from.</WhenToUse>
            {state.importRecords.length === 0 ? <div className="continuous-empty"><IconDownload size={24} /><b>No assurance data imported</b><span>Validate and import CycloneDX, SPDX, OSV, or generic CVE JSON with digest-backed provenance.</span></div> : (
              <div className="continuous-record-list">{[...state.importRecords].reverse().map((record) => <article id={`continuous-import-${record.id}`} tabIndex={-1} className={`continuous-record ${searchTarget === `import-${record.id}` ? "is-search-target" : ""}`} key={record.id}><div className="continuous-record-icon"><IconDownload size={19} /></div><div className="continuous-record-main"><span>{ASSURANCE_IMPORT_FORMAT_LABELS[record.format]} · {shortDate(record.importedAt)}</span><b>{record.sourceName}</b><p>{record.recordsAdded} added · {record.recordsUpdated} updated · {record.warnings.length} warnings</p><code>sha256:{record.documentDigest}</code></div><div className="continuous-record-meta"><Pill tone={record.warnings.length ? "warn" : "success"}>{record.recordsRead} read</Pill><small>{record.integrationId ? integrationNames.get(record.integrationId) ?? "Unknown integration" : "Manual intake"}</small></div></article>)}</div>
            )}
          </section>
          <aside className="continuous-panel continuous-side-panel">
            <div className="continuous-panel-head"><div><span>Validated intake</span><b>Import assurance JSON</b></div><IconDownload size={18} /></div>
            <div className="continuous-osv-fetch">
              <div>
                <b>Live fetch — OSV.dev</b>
                <p>{osvComponents.length
                  ? `${osvComponents.length} BOM component${osvComponents.length === 1 ? "" : "s"} with a package URL${osvFailed ? " · last fetch failed" : ""}`
                  : "No BOM component carries a package URL yet — import a CycloneDX/SPDX BOM, seed a platform pack in the Threat library, or add components in Product assurance first."}</p>
              </div>
              <Button size="sm" variant="subtle" disabled={!canImport || !osvComponents.length || osvFetching || !desktop} title={desktop ? undefined : LIVE_FETCH_BROWSER_REASON} onClick={() => void fetchOsv()}>
                {osvFetching ? "Fetching…" : "Fetch advisories from OSV"}
              </Button>
              {desktop ? null : <small className="continuous-ops-finding-hint">{LIVE_FETCH_BROWSER_REASON}</small>}
            </div>
            <div className="continuous-osv-fetch">
              <div>
                <b>Live fetch — NVD</b>
                <p>{nvdComponents.length
                  ? `${nvdComponents.length} BOM component${nvdComponents.length === 1 ? "" : "s"} with a CPE · first 50 records each · no API key, rate limits apply${nvdFailed ? " · last fetch failed" : ""}`
                  : "No BOM component carries a CPE yet — pin a CPE on a component in Product assurance to query the NVD CVE feed."}</p>
              </div>
              <Button size="sm" variant="subtle" disabled={!canImport || !nvdComponents.length || nvdFetching || !desktop} title={desktop ? undefined : LIVE_FETCH_BROWSER_REASON} onClick={() => void fetchNvd()}>
                {nvdFetching ? "Fetching…" : "Fetch advisories from NVD"}
              </Button>
              {desktop ? null : <small className="continuous-ops-finding-hint">{LIVE_FETCH_BROWSER_REASON}</small>}
            </div>
            <div className="continuous-form">
              <Field label="Format"><Select value={importDraft.format} onChange={(event) => { setImportDraft((draft) => ({ ...draft, format: event.target.value as AssuranceImportFormat })); setImportPreview(""); }} options={IMPORT_FORMAT_OPTIONS} /></Field>
              <Field label="Source name"><TextInput value={importDraft.sourceName} onChange={(event) => setImportDraft((draft) => ({ ...draft, sourceName: event.target.value }))} placeholder="Supplier release R12" /></Field>
              <Field label="Integration"><Select value={importDraft.integrationId} onChange={(event) => setImportDraft((draft) => ({ ...draft, integrationId: event.target.value }))} options={[{ value: "", label: "Manual intake" }, ...state.integrations.map((integration) => ({ value: integration.id, label: integration.name }))]} /></Field>
              <Field label="JSON document" hint="Maximum 5 MB / 10,000 records"><TextArea rows={12} value={importDraft.document} onChange={(event) => { setImportDraft((draft) => ({ ...draft, document: event.target.value })); setImportPreview(""); }} placeholder="Paste CycloneDX, SPDX, or advisory JSON" /></Field>
              <div className="continuous-file-pick">
                <Button size="sm" variant="subtle" disabled={!canImport} title={canImport ? undefined : "Your role cannot import assurance data."} ariaDescribedBy="import-file-types" onClick={() => void chooseImportFile()}>Choose file…</Button>
                <small id="import-file-types" className="continuous-ops-finding-hint">Accepts .json only (CycloneDX, SPDX, OSV or generic advisory). You can also paste.</small>
              </div>
              {importPreview ? <div className="continuous-ops-preview"><IconBadgeCheck size={17} /><span>{importPreview}</span></div> : null}
              <div className="continuous-ops-actions"><Button variant="subtle" disabled={!importDraft.document.trim()} onClick={previewImport}>Validate</Button><Button disabled={importSealBlocker !== null} title={importSealBlocker ?? undefined} ariaDescribedBy={importSealBlocker ? "import-seal-reason" : undefined} onClick={executeImport}>Import and seal</Button></div>
              {importSealBlocker ? <small id="import-seal-reason" className="continuous-ops-finding-hint">{importSealBlocker}</small> : null}
            </div>
          </aside>
        </div>
      ) : null}

      {tab === "monitoring" ? (
        <div className="continuous-grid" {...tabPanelProps(tabPanelId, tab)}>
          <section className="continuous-panel">
            <div className="continuous-panel-head"><div><span>Continuous checks</span><b>Monitors and findings</b></div><Pill tone={summary.openFindings ? "warn" : "success"}>{summary.openFindings} open</Pill></div>
            <WhenToUse>Set a monitor to re-check your BOM, evidence and baselines on a schedule and raise findings when something drifts; use it after the BOM is in.</WhenToUse>
            {state.monitors.length === 0 ? <div className="continuous-empty"><IconRefresh size={24} /><b>No assurance monitors configured</b><span>Create deterministic local checks for exposure, evidence freshness, baseline drift, or connector health.</span></div> : (
              <div className="continuous-ops-list">{state.monitors.map((monitor) => {
                const latest = latestRuns.get(monitor.id);
                return <article id={`continuous-monitor-${monitor.id}`} tabIndex={-1} className={`continuous-ops-card ${searchTarget === `monitor-${monitor.id}` ? "is-search-target" : ""}`} key={monitor.id}><div className="continuous-ops-card-head"><div><span>{ASSURANCE_MONITOR_CADENCE_LABELS[monitor.cadence]} · {ASSURANCE_MONITOR_KIND_LABELS[monitor.kind]}</span><b>{monitor.name}</b></div><Pill tone={monitor.status === "active" ? (latest?.status === "attention" ? "warn" : "success") : "default"}>{monitor.status === "paused" ? "Paused" : latest ? latest.status : "Ready"}</Pill></div><p>{latest ? monitorRunDisplaySummary(latest, state.monitorFindings) : "No execution receipt recorded yet."}</p><div className="continuous-ops-actions"><Button size="sm" disabled={!canMonitor || monitor.status !== "active"} onClick={() => commit((current) => runAssuranceMonitor(current, monitor.id, activeId), `${monitor.name} monitor completed`)}>Run now</Button><Button size="sm" variant="ghost" disabled={!canMonitor} onClick={() => commit((current) => setAssuranceMonitorStatus(current, monitor.id, monitor.status === "active" ? "paused" : "active", activeId), `${monitor.name} ${monitor.status === "active" ? "paused" : "resumed"}`)}>{monitor.status === "active" ? "Pause" : "Resume"}</Button></div></article>;
              })}</div>
            )}
            {state.monitorFindings.length ? <div className="continuous-ops-findings"><div className="continuous-panel-head"><div><span>Decision queue</span><b>Assurance findings</b></div></div>{[...state.monitorFindings].reverse().map((finding) => <article id={`continuous-finding-${finding.id}`} tabIndex={-1} className={`continuous-ops-finding ${searchTarget === `finding-${finding.id}` ? "is-search-target" : ""}`} key={finding.id}><div><span>{ASSURANCE_MONITOR_KIND_LABELS[state.monitors.find((monitor) => monitor.id === finding.monitorId)?.kind ?? "vulnerabilityExposure"]}</span><b>{finding.title}</b><p>{finding.detail}</p></div><Pill tone={finding.status === "resolved" ? "success" : findingTone(finding.severity)}>{finding.status === "resolved" ? "Resolved" : finding.severity}</Pill>{finding.status !== "resolved" ? <div className="continuous-ops-finding-actions"><TextInput aria-label={`Decision note for ${finding.title}`} value={findingNotes[finding.id] ?? ""} onChange={(event) => setFindingNotes((notes) => ({ ...notes, [finding.id]: event.target.value }))} placeholder="Decision or resolution note" />{finding.status === "open" ? <Button size="sm" variant="subtle" disabled={!canMonitor} onClick={() => updateFinding(finding.id, "acknowledged")}>Acknowledge</Button> : null}<Button size="sm" disabled={!canMonitor || !findingNotes[finding.id]?.trim()} onClick={() => updateFinding(finding.id, "resolved")}>Resolve</Button><small className="continuous-ops-finding-hint">Resolving records your decision. The monitor will not raise this again while the condition stays the same; it does if the condition clears and returns, becomes more severe, or affects different components.{state.monitors.find((monitor) => monitor.id === finding.monitorId)?.kind === "vulnerabilityExposure" ? " To record that the exposure itself is closed, add a “Not affected” or “Fixed” VEX statement for each linked component (Vulnerabilities tab, Record VEX statement)." : ""}</small></div> : <small>{finding.decisionNote}{latestRuns.get(finding.monitorId)?.findingIds.includes(finding.id) ? " Condition still present in the latest run; this decision stays in force until it clears or changes." : ""}</small>}</article>)}</div> : null}
          </section>
          <aside className="continuous-panel continuous-side-panel">
            <div className="continuous-panel-head"><div><span>Controlled action</span><b>Create monitor</b></div><IconRefresh size={18} /></div>
            <div className="continuous-form">
              <Field label="Monitor name"><TextInput value={monitorDraft.name} onChange={(event) => setMonitorDraft((draft) => ({ ...draft, name: event.target.value }))} placeholder="Critical CVE exposure" /></Field>
              <Field label="Check"><Select value={monitorDraft.kind} onChange={(event) => setMonitorDraft((draft) => ({ ...draft, kind: event.target.value as AssuranceMonitorKind }))} options={MONITOR_KIND_OPTIONS} /></Field>
              <Field label="Cadence"><Select value={monitorDraft.cadence} onChange={(event) => setMonitorDraft((draft) => ({ ...draft, cadence: event.target.value as AssuranceMonitorCadence }))} options={MONITOR_CADENCE_OPTIONS} /></Field>
              {monitorDraft.kind === "evidenceFreshness" ? <Field label="Freshness window (days)"><TextInput type="number" min="1" max="3650" value={monitorDraft.thresholdDays} onChange={(event) => setMonitorDraft((draft) => ({ ...draft, thresholdDays: event.target.value }))} /></Field> : null}
              {monitorDraft.kind === "integrationHealth" ? <Field label="Integration"><Select value={monitorDraft.integrationId} onChange={(event) => setMonitorDraft((draft) => ({ ...draft, integrationId: event.target.value }))} options={[{ value: "", label: "All active integrations" }, ...state.integrations.map((integration) => ({ value: integration.id, label: integration.name }))]} /></Field> : null}
              <Button disabled={!canMonitor || !monitorDraft.name.trim()} onClick={createMonitor}>Create monitor</Button>
            </div>
          </aside>
        </div>
      ) : null}

      {tab === "integrations" ? (
        <div className="continuous-grid" {...tabPanelProps(tabPanelId, tab)}>
          <section className="continuous-panel">
            <div className="continuous-panel-head"><div><span>Ecosystem boundary</span><b>Connector health</b></div><Pill>{summary.integrations} configured</Pill></div>
            <WhenToUse>Register the outside tools this project exchanges data with, such as an issue tracker or a feed, and log each sync; use it when data flows to or from another system.</WhenToUse>
            {state.integrations.length === 0 ? <div className="continuous-empty"><IconFlow size={24} /><b>No ecosystem integrations configured</b><span>Register credential-free connector metadata, then seal each import, export, or sync outcome.</span></div> : (
              <div className="continuous-ops-list">{state.integrations.map((integration) => {
                const latest = latestSyncs.get(integration.id);
                return <article id={`continuous-integration-${integration.id}`} tabIndex={-1} className={`continuous-ops-card ${searchTarget === `integration-${integration.id}` ? "is-search-target" : ""}`} key={integration.id}><div className="continuous-ops-card-head"><div><span>{ECOSYSTEM_INTEGRATION_KIND_LABELS[integration.kind]} · {integration.direction}</span><b>{integration.name}</b></div><Pill tone={integration.status === "paused" ? "default" : latest ? syncTone(latest.status) : "warn"}>{integration.status === "paused" ? "Paused" : latest ? INTEGRATION_SYNC_STATUS_LABELS[latest.status] : "No sync"}</Pill></div><p>{integration.endpoint || "Endpoint managed outside oxTARA"}</p>{latest ? <div className="continuous-ops-proof"><span>{latest.recordsRead} read</span><span>{latest.recordsWritten} written</span><span>{shortDate(latest.completedAt)}</span><code>sha256:{latest.recordDigest.slice(0, 14)}…</code></div> : null}<Button size="sm" variant="ghost" disabled={!canIntegrate} onClick={() => commit((current) => setEcosystemIntegrationStatus(current, integration.id, integration.status === "active" ? "paused" : "active", activeId), `${integration.name} ${integration.status === "active" ? "paused" : "resumed"}`)}>{integration.status === "active" ? "Pause" : "Resume"}</Button></article>;
              })}</div>
            )}
          </section>
          <aside className="continuous-panel continuous-side-panel">
            <div className="continuous-panel-head"><div><span>Controlled actions</span><b>Integration lifecycle</b></div><IconFlow size={18} /></div>
            <details className="continuous-disclosure" open>
              <summary>Register integration</summary>
              <div className="continuous-form"><Field label="Name"><TextInput value={integrationDraft.name} onChange={(event) => setIntegrationDraft((draft) => ({ ...draft, name: event.target.value }))} placeholder="OSV advisory feed" /></Field><div className="continuous-form-row"><Field label="Kind"><Select value={integrationDraft.kind} onChange={(event) => setIntegrationDraft((draft) => ({ ...draft, kind: event.target.value as EcosystemIntegrationKind }))} options={INTEGRATION_KIND_OPTIONS} /></Field><Field label="Direction"><Select value={integrationDraft.direction} onChange={(event) => setIntegrationDraft((draft) => ({ ...draft, direction: event.target.value as EcosystemIntegrationDirection }))} options={DIRECTION_OPTIONS} /></Field></div><Field label="Endpoint" hint="Metadata only—never include credentials"><TextInput value={integrationDraft.endpoint} onChange={(event) => setIntegrationDraft((draft) => ({ ...draft, endpoint: event.target.value }))} placeholder="https://api.osv.dev/v1" /></Field><Button disabled={!canIntegrate || !integrationDraft.name.trim()} onClick={createIntegration}>Register integration</Button></div>
            </details>
            <details className="continuous-disclosure" open={state.integrations.length > 0}>
              <summary>Record sync receipt</summary>
              <div className="continuous-form"><Field label="Integration"><Select value={syncDraft.integrationId} onChange={(event) => setSyncDraft((draft) => ({ ...draft, integrationId: event.target.value }))} options={[{ value: "", label: "Select integration" }, ...state.integrations.map((integration) => ({ value: integration.id, label: integration.name }))]} /></Field><Field label="Outcome"><Select value={syncDraft.status} onChange={(event) => setSyncDraft((draft) => ({ ...draft, status: event.target.value as IntegrationSyncStatus }))} options={SYNC_STATUS_OPTIONS} /></Field><div className="continuous-form-row"><Field label="Records read"><TextInput type="number" min="0" value={syncDraft.recordsRead} onChange={(event) => setSyncDraft((draft) => ({ ...draft, recordsRead: event.target.value }))} /></Field><Field label="Records written"><TextInput type="number" min="0" value={syncDraft.recordsWritten} onChange={(event) => setSyncDraft((draft) => ({ ...draft, recordsWritten: event.target.value }))} /></Field></div><Field label="Summary"><TextArea rows={3} value={syncDraft.summary} onChange={(event) => setSyncDraft((draft) => ({ ...draft, summary: event.target.value }))} /></Field><Field label="External reference"><TextInput value={syncDraft.externalReference} onChange={(event) => setSyncDraft((draft) => ({ ...draft, externalReference: event.target.value }))} placeholder="cursor:2026-08-25" /></Field><Button disabled={!canIntegrate || !syncDraft.integrationId || !syncDraft.summary.trim()} onClick={recordSync}>Seal sync receipt</Button></div>
            </details>
          </aside>
        </div>
      ) : null}

      {!canManageKnowledge && !canImport && !canMonitor && !canIntegrate ? <div className="continuous-warning"><IconWarning size={17} /><span>The active governance role can view operations records but cannot change them.</span></div> : null}
    </div>
  );
}
