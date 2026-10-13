import React, { useEffect, useMemo, useRef, useState } from "react";
import { EvidenceLedger } from "../components/EvidenceLedger";
import {
  IconBrain,
  IconCheck,
  IconDownload,
  IconFile,
  IconRefresh,
  IconWarning,
  IconX,
} from "../components/icons";
import { ReadinessPolicyEditor } from "../components/ReadinessPolicyEditor";
import { ReportDocument } from "../components/ReportDocument";
import { RiskModelEditor } from "../components/RiskModelEditor";
import { Button, EmptyState, Pill, Tabs } from "../components/ui";
import {
  attackFeasibility,
  assetMaxImpact,
  assessmentGap,
  generateReport,
  impactValue,
  summarizeProject,
  uid,
} from "../lib/engine";
import {
  deterministicNarrative,
  generateReportNarrative,
  priorityRisks,
  REPORT_EDITIONS,
  REPORT_TEMPLATE,
  reportClaims,
  reportFingerprint,
  reportPublicationState,
  reportReadiness,
  reportStudioState,
} from "../lib/reporting";
import { useApp } from "../lib/store";
import { PRINT_REPORT_EVENT } from "../lib/commands";
import { slugify } from "../lib/download";
import { saveBinaryFile, saveTextFile } from "../lib/file-exchange";
import { generateReportDocx } from "../lib/report-docx";
import { riskModelSummary } from "../lib/risk-model";
import { ANNEX_MAPPING_QUALIFIER, ANNEX_MAPPING_STATE_LABELS, annexMapping } from "../lib/annex-mapping";
import { GSN_QUALIFIER, buildAssuranceArgument, gsnMarkdown } from "../lib/gsn";
import type { GsnNode } from "../lib/gsn";
import { COVERAGE_QUALIFIER, COVERAGE_STATE_LABELS, standardsCoverage } from "../lib/standards-coverage";
import { projectPackage, projectPackageFilename } from "../lib/project-file";
import type { ReportAudience, ReportStudioState, ReportWorkflowStatus, RiskModel } from "../lib/types";

function statusLabel(status: ReportWorkflowStatus): string {
  return status === "inReview" ? "In review" : status[0].toUpperCase() + status.slice(1);
}

function GsnTreeView({ node, depth }: { node: GsnNode; depth: number }) {
  return (
    <div className="col" style={{ marginLeft: depth ? 18 : 0, marginTop: depth ? 4 : 8 }}>
      <div className="row row-wrap gap-7">
        <code>{node.id}</code>
        <span className={node.kind === "goal" ? "" : node.kind === "undeveloped" ? "" : "muted"}
          style={node.kind === "undeveloped" ? { fontStyle: "italic" } : undefined}>
          {node.kind === "undeveloped" ? `⟂ ${node.text}` : node.text}
        </span>
      </div>
      {node.children.map((child) => <GsnTreeView key={child.id} node={child} depth={depth + 1} />)}
    </div>
  );
}

export function Reports() {
  const app = useApp();
  const project = app.current;
  const [mode, setMode] = useState<"studio" | "matrix" | "evidence" | "coverage" | "case">("studio");
  const [selectedClaimId, setSelectedClaimId] = useState("C-002");
  const [exporting, setExporting] = useState(false);
  const [generatingNarrative, setGeneratingNarrative] = useState(false);
  const narrativeSequence = useRef(0);

  const summary = useMemo(() => project ? summarizeProject(project, app.feasibilityMethod) : null, [project, app.feasibilityMethod]);
  const studio = useMemo(() => project ? reportStudioState(project) : null, [project]);
  const readiness = useMemo(() => project ? reportReadiness(project, app.feasibilityMethod) : null, [project, app.feasibilityMethod]);
  const claims = useMemo(() => project ? reportClaims(project, app.feasibilityMethod) : [], [project, app.feasibilityMethod]);
  const risks = useMemo(() => project ? priorityRisks(project, app.feasibilityMethod) : [], [project, app.feasibilityMethod]);
  const fingerprint = useMemo(
    () => project ? reportFingerprint(project, app.feasibilityMethod) : "",
    [project, app.feasibilityMethod],
  );
  const report = useMemo(
    () => project ? generateReport(project, app.feasibilityMethod) : "",
    [project, app.feasibilityMethod],
  );
  const coverageRows = useMemo(
    () => project ? standardsCoverage(project, app.feasibilityMethod) : [],
    [project, app.feasibilityMethod],
  );
  const annexRows = useMemo(
    () => project ? annexMapping(project).rows : [],
    [project],
  );
  const gsn = useMemo(
    () => project ? buildAssuranceArgument(project, app.feasibilityMethod) : null,
    [project, app.feasibilityMethod],
  );
  const exportGsn = async () => {
    if (!project || !gsn || !studio) return;
    setExporting(true);
    const filename = `${slugify(project.name)}-assurance-case-R${studio.revision}.md`;
    try {
      const written = await saveTextFile(filename, gsnMarkdown(gsn), "markdown", "Markdown");
      if (written) app.toast("Assurance case exported", "success");
    } catch (error) {
      app.toast(`Export failed: ${String(error)}`, "error");
    } finally {
      setExporting(false);
    }
  };
  const selectedClaim = claims.find((claim) => claim.id === selectedClaimId) ?? claims[0];

  const heat = useMemo(() => {
    const matrix = Array.from({ length: 5 }, () => Array(5).fill(0));
    if (project) {
      for (const item of project.items) for (const asset of item.assets) for (const threat of asset.threatScenarios) {
        for (const path of threat.attackPaths) {
          if (assessmentGap(asset, path)) continue;
          const feasibility = attackFeasibility(path.feasibility, app.feasibilityMethod);
          const damage = path.damageScenarioId ? asset.damageScenarios.find((entry) => entry.id === path.damageScenarioId) : undefined;
          const impact = damage ? impactValue(damage.impact) : assetMaxImpact(asset);
          matrix[Math.max(1, Math.min(5, feasibility)) - 1][Math.max(1, Math.min(5, impact)) - 1]++;
        }
      }
    }
    return matrix;
  }, [project, app.feasibilityMethod]);

  // Defined above the "no project open" early return (and backed by a ref,
  // not a `[printReport]` dependency array) so the palette's `report:print`
  // command can trigger the same print path Print/Save PDF's own button
  // uses, whether or not a project happens to be open yet, and without the
  // print-request listener re-subscribing to `window` on every render this
  // component already gets from typing into Owner/Reviewer/Approval note.
  const printReport = () => {
    if (mode !== "studio") setMode("studio");
    setTimeout(() => window.print(), 80);
  };
  const printReportRef = useRef(printReport);
  printReportRef.current = printReport;
  useEffect(() => {
    function onPrintRequest() { printReportRef.current(); }
    window.addEventListener(PRINT_REPORT_EVENT, onPrintRequest);
    return () => window.removeEventListener(PRINT_REPORT_EVENT, onPrintRequest);
  }, []);

  if (!project || !summary || !studio || !readiness) {
    return (
      <EmptyState
        icon={<IconFile size={24} />}
        title="No project open"
        hint="Open a project to produce its evidence-backed TARA report."
        action={<Button variant="primary" onClick={() => app.setView("dashboard")}>Go to command center</Button>}
      />
    );
  }

  const updateStudio = (patch: Partial<ReportStudioState>, label: string) => {
    app.mutateProject((current) => {
      current.reportStudio = {
        ...reportStudioState(current),
        ...patch,
        updatedAt: new Date().toISOString(),
      };
    }, label);
  };

  const narrativeMatchesEdition = studio.narrative?.audience === studio.audience;
  const acceptedNarrative = narrativeMatchesEdition && studio.narrative?.decision.status === "accepted"
    ? studio.narrative.content
    : deterministicNarrative(project, studio.audience, app.feasibilityMethod);
  const publication = reportPublicationState(project, app.feasibilityMethod);
  const baselineCurrent = publication.baselineCurrent;
  const reportDisplayStudio: ReportStudioState = { ...studio, status: publication.status };
  const reportLocked = studio.status === "approved";

  const exportText = async (kind: "markdown" | "json") => {
    setExporting(true);
    const filename = kind === "markdown" ? `${slugify(project.name)}-TARA-R${studio.revision}.md` : projectPackageFilename(project);
    const content = kind === "markdown" ? report : projectPackage(project, app.feasibilityMethod);
    try {
      const written = await saveTextFile(filename, content, kind, kind === "markdown" ? "Markdown" : "JSON");
      if (written) app.toast(`${kind === "markdown" ? "Report" : "Project package"} exported`, "success");
    } catch (error) {
      app.toast(`Export failed: ${String(error)}`, "error");
    } finally {
      setExporting(false);
    }
  };

  // The same sections and numbers as the Markdown report, as a real Word document — the
  // format assessment teams mark up in review. Bytes are snapshotted before the dialog opens.
  const exportDocx = async () => {
    if (exporting) return;
    setExporting(true);
    const filename = `${slugify(project.name)}-TARA-R${studio.revision}.docx`;
    const bytes = generateReportDocx(project, app.feasibilityMethod);
    try {
      const written = await saveBinaryFile(filename, bytes, "docx", "Word document");
      if (written) app.toast("Report exported", "success");
    } catch (error) {
      app.toast(`Export failed: ${String(error)}`, "error");
    } finally {
      setExporting(false);
    }
  };

  const draftNarrative = async () => {
    if (generatingNarrative) return;
    setGeneratingNarrative(true);
    try {
      const narrative = await generateReportNarrative(
        app.settings,
        project,
        app.feasibilityMethod,
        studio.audience,
        `${uid("report-narrative")}-${narrativeSequence.current++}`,
      );
      app.mutateProject((current) => {
        current.reportStudio = {
          ...reportStudioState(current),
          status: "draft",
          narrative,
          updatedAt: new Date().toISOString(),
        };
      }, "Draft report narrative");
      app.toast("Narrative draft ready for engineer review", "success");
    } catch (error) {
      app.toast(`Narrative generation failed: ${String(error)}`, "error");
    } finally {
      setGeneratingNarrative(false);
    }
  };

  const decideNarrative = (status: "accepted" | "rejected") => {
    app.mutateProject((current) => {
      const currentStudio = reportStudioState(current);
      if (!currentStudio.narrative) return;
      currentStudio.narrative.decision = {
        status,
        decidedAt: new Date().toISOString(),
        note: status === "accepted" ? "Accepted for this report revision by an engineer." : "Rejected during report review.",
      };
      current.reportStudio = { ...currentStudio, updatedAt: new Date().toISOString() };
    }, status === "accepted" ? "Accept report narrative" : "Reject report narrative");
    app.toast(status === "accepted" ? "Narrative accepted into the report" : "Narrative rejected and retained for traceability", status === "accepted" ? "success" : "info");
  };

  const setWorkflowStatus = (status: ReportWorkflowStatus) => {
    if (status === "approved" && readiness.blockers > 0) {
      app.toast(`Resolve ${readiness.blockers} blocking report check${readiness.blockers === 1 ? "" : "s"} before approval`, "error");
      return;
    }
    updateStudio({
      status,
      baselineFingerprint: status === "approved" ? fingerprint : studio.baselineFingerprint,
      approvalNote: status === "approved" ? studio.approvalNote || "Approved against the recorded analysis baseline." : studio.approvalNote,
    }, status === "approved" ? "Approve report" : status === "inReview" ? "Send report for review" : "Return report to draft");
    app.toast(`Report moved to ${statusLabel(status).toLowerCase()}`, status === "approved" ? "success" : "info");
  };

  const createRevision = () => {
    updateStudio({
      revision: studio.revision + 1,
      status: "draft",
      baselineFingerprint: fingerprint,
      approvalNote: "",
    }, "Create report revision");
    app.toast(`Report revision R${studio.revision + 1} created`, "success");
  };

  return (
    <div className="report-studio-page">
      <header className="report-studio-titlebar">
        <div>
          <span className="eyebrow">Evidence-backed reporting</span>
          <h1>Report Studio</h1>
          <p>Turn the live TARA model into a reviewable engineering record with claim-level traceability.</p>
        </div>
        <div className="report-studio-meta">
          <span>Template</span><b>{REPORT_TEMPLATE.name}</b><code>v{REPORT_TEMPLATE.version}</code>
          <span>Analysis fingerprint</span><code>{fingerprint}</code>
        </div>
      </header>

      <div className="report-studio-toolbar">
        <Tabs
          active={mode}
          onChange={(value) => setMode(value as typeof mode)}
          tabs={[
            { id: "studio", label: "Report Studio" },
            { id: "matrix", label: "Risk matrix" },
            { id: "evidence", label: <>AI evidence <span className="tab-count">{project.aiEvidence?.length ?? 0}</span></> },
            { id: "coverage", label: "Coverage" },
            { id: "case", label: "Assurance case" },
          ]}
        />
        <div className="report-studio-actions">
          <Button variant="ghost" icon={<IconDownload size={14} />} onClick={() => void exportText("json")} disabled={exporting}>JSON</Button>
          <Button variant="ghost" icon={<IconDownload size={14} />} onClick={() => void exportText("markdown")} disabled={exporting}>Markdown</Button>
          <Button variant="subtle" icon={<IconDownload size={14} />} onClick={() => void exportDocx()} disabled={exporting}>Word (.docx)</Button>
          <Button variant="subtle" icon={<IconFile size={14} />} onClick={printReport}>Print / Save PDF</Button>
          <Button variant="primary" icon={<IconBrain size={14} />} onClick={() => void draftNarrative()} disabled={generatingNarrative || reportLocked}>
            {generatingNarrative ? "Drafting…" : "Draft narrative"}
          </Button>
        </div>
      </div>

      {mode === "studio" && (
        <div className="report-studio-workbench">
          <aside className="report-studio-sidebar" aria-label="Report structure and readiness">
            <div className="report-studio-panel-head">
              <div><span>Edition</span><b>{REPORT_EDITIONS[studio.audience].label}</b></div>
              <Pill tone={studio.status === "approved" ? "success" : studio.status === "inReview" ? "warn" : "default"}>{statusLabel(studio.status)}</Pill>
            </div>
            <label className="report-edition-select">
              <span>Report audience</span>
              <select className="select" value={studio.audience} disabled={reportLocked} onChange={(event) => updateStudio({ audience: event.target.value as ReportAudience, status: "draft" }, "Set report edition")}>
                {(Object.keys(REPORT_EDITIONS) as ReportAudience[]).map((audience) => <option value={audience} key={audience}>{REPORT_EDITIONS[audience].label}</option>)}
              </select>
              <small>{REPORT_EDITIONS[studio.audience].purpose}</small>
            </label>

            <div className="report-sidebar-section">
              <span>Report claims</span>
              {claims.map((claim) => (
                <button type="button" key={claim.id} className={selectedClaimId === claim.id ? "active" : ""} onClick={() => setSelectedClaimId(claim.id)}>
                  <code>{claim.id}</code><span><b>{claim.title}</b><small>{claim.sourceRefs.length} source reference{claim.sourceRefs.length === 1 ? "" : "s"}</small></span>
                </button>
              ))}
            </div>

            <div className="report-sidebar-section report-readiness-checks">
              <div className="report-sidebar-section-title"><span>Publication gates</span><b>{readiness.score}%</b></div>
              {readiness.checks.map((check) => (
                <button type="button" key={check.id} onClick={() => check.sourceRefs[0] && setSelectedClaimId(claims.find((claim) => claim.sourceRefs.some((ref) => ref.id === check.sourceRefs[0].id))?.id ?? selectedClaimId)}>
                  {check.state === "passed" ? <IconCheck size={13} /> : check.state === "warning" ? <IconWarning size={13} /> : <IconX size={13} />}
                  <span><b>{check.label}</b><small>{check.detail}</small></span>
                </button>
              ))}
            </div>
          </aside>

          <main className="report-studio-canvas">
            <div className="report-canvas-statusbar">
              <div>
                <span>R{studio.revision} · {statusLabel(publication.status)}</span>
                {studio.baselineFingerprint && <b className={baselineCurrent ? "is-current" : "is-changed"}>{baselineCurrent ? "Baseline matches analysis" : "Analysis changed since baseline"}</b>}
              </div>
              <span>{REPORT_EDITIONS[studio.audience].label} · print-ready preview</span>
            </div>
            <div className="report-paper-stage">
              <ReportDocument project={project} method={app.feasibilityMethod} studio={reportDisplayStudio} readiness={readiness} claims={claims} risks={risks} narrative={acceptedNarrative} selectedClaimId={selectedClaimId} onSelectClaim={setSelectedClaimId} />
            </div>
          </main>

          <aside className="report-studio-inspector" aria-label="Report review inspector">
            <div className="report-studio-panel-head"><div><span>Trace inspector</span><b>{selectedClaim?.id ?? "No claim"}</b></div></div>
            {selectedClaim && (
              <div className="report-claim-inspector">
                <div className="report-claim-kind"><span>{selectedClaim.kind}</span><b>{selectedClaim.confidence === "deterministic" ? "Deterministic" : "Reviewed AI"}</b></div>
                <h3>{selectedClaim.title}</h3>
                <p>{selectedClaim.statement}</p>
                <div className="report-source-list">
                  <span>Evidence references</span>
                  {selectedClaim.sourceRefs.length ? selectedClaim.sourceRefs.slice(0, 12).map((ref) => (
                    <div key={`${ref.kind}:${ref.id}`}><code>{ref.kind}</code><b>{ref.label}</b></div>
                  )) : <small>No entity reference is available for this claim.</small>}
                  {selectedClaim.sourceRefs.length > 12 && <small>+{selectedClaim.sourceRefs.length - 12} additional references in the report package.</small>}
                </div>
              </div>
            )}

            <div className="report-inspector-section report-narrative-review">
              <div className="report-inspector-section-head"><span>AI narrative review</span><IconBrain size={15} /></div>
              {!studio.narrative ? (
                <p>No AI-authored narrative is attached. The report is using oxTARA's deterministic briefing.</p>
              ) : !narrativeMatchesEdition ? (
                <p>The saved draft targets the {REPORT_EDITIONS[studio.narrative.audience].label} edition. Draft a new narrative for this audience.</p>
              ) : (
                <>
                  <div className="report-narrative-provenance">
                    <Pill tone={studio.narrative.decision.status === "accepted" ? "success" : studio.narrative.decision.status === "pending" ? "warn" : "default"}>{studio.narrative.decision.status}</Pill>
                    <span>{studio.narrative.provider.providerName}</span>
                    <code>{studio.narrative.provider.model}</code>
                  </div>
                  <div className="report-narrative-draft">{studio.narrative.content}</div>
                  <small>{studio.narrative.assurance.notChecked.length} declared verification gap{studio.narrative.assurance.notChecked.length === 1 ? "" : "s"} · {studio.narrative.evidenceRefs.length} evidence references</small>
                  {studio.narrative.decision.status === "pending" && (
                    <div className="row">
                      <Button size="sm" variant="primary" icon={<IconCheck size={13} />} onClick={() => decideNarrative("accepted")}>Accept</Button>
                      <Button size="sm" variant="ghost" icon={<IconX size={13} />} onClick={() => decideNarrative("rejected")}>Reject</Button>
                    </div>
                  )}
                </>
              )}
              <Button size="sm" variant="subtle" icon={<IconRefresh size={13} />} onClick={() => void draftNarrative()} disabled={generatingNarrative || reportLocked}>
                {studio.narrative ? "Draft replacement" : "Draft with current provider"}
              </Button>
            </div>

            <div className="report-inspector-section">
              <div className="report-inspector-section-head"><span>Document control</span><IconFile size={15} /></div>
              <label className="field"><span className="field-label">Prepared by</span><input className="input" disabled={reportLocked} value={studio.owner ?? ""} placeholder="Name or team" onChange={(event) => updateStudio({ owner: event.target.value }, "Edit report owner")} /></label>
              <label className="field"><span className="field-label">Reviewer</span><input className="input" disabled={reportLocked} value={studio.reviewer ?? ""} placeholder="Reviewer name" onChange={(event) => updateStudio({ reviewer: event.target.value }, "Edit report reviewer")} /></label>
              <label className="field"><span className="field-label">Approval note</span><textarea className="input textarea" disabled={reportLocked} value={studio.approvalNote ?? ""} placeholder="Decision and conditions" onChange={(event) => updateStudio({ approvalNote: event.target.value }, "Edit report approval note")} /></label>
              <div className="report-workflow-actions">
                {studio.status === "draft" && <Button size="sm" variant="subtle" onClick={() => setWorkflowStatus("inReview")}>Send to review</Button>}
                {studio.status === "inReview" && <Button size="sm" variant="primary" icon={<IconCheck size={13} />} onClick={() => setWorkflowStatus("approved")}>Approve baseline</Button>}
                {studio.status === "approved" && <Button size="sm" variant="subtle" icon={<IconRefresh size={13} />} onClick={createRevision}>Create next revision</Button>}
                {studio.status !== "draft" && <Button size="sm" variant="ghost" onClick={() => setWorkflowStatus("draft")}>Return to draft</Button>}
              </div>
            </div>
          </aside>
        </div>
      )}

      {mode === "matrix" && (
        <div className="report-secondary-view">
          <div className="report-secondary-heading"><div><span>Risk distribution</span><h2>Risk matrix heatmap</h2></div><p>Cell count shows assessed attack paths at each feasibility and impact combination. {summary?.unassessedThreatCount ? `${summary.unassessedThreatCount} threat scenario(s) still need assessment; paths without valid ratings are excluded.` : ""}</p></div>
          <RiskModelEditor project={project} heat={heat} />
          <ReadinessPolicyEditor project={project} />
          <div className="report-default-model card-like">
            <div>
              <b>Default for new analyses</b>
              <p>{app.defaultRiskModel
                ? `New analyses start with this analysis-captured model — ${riskModelSummary(app.defaultRiskModel)}.`
                : "New analyses start on the ISO/SAE 21434 default matrix. Capture this analysis's model to make it the default on this device."}</p>
            </div>
            <div className="report-default-model-actions">
              {project.riskModel
                ? <Button variant="subtle" size="sm" disabled={!!app.defaultRiskModel && app.defaultRiskModel.acceptableMax === project.riskModel.acceptableMax && JSON.stringify(app.defaultRiskModel.matrix) === JSON.stringify(project.riskModel.matrix)}
                    onClick={() => { app.setDefaultRiskModel({ matrix: project.riskModel!.matrix.map((row) => [...row]) as RiskModel["matrix"], acceptableMax: project.riskModel!.acceptableMax }); app.toast("Default risk model set — new analyses will carry this model", "success"); }}>
                    Use this analysis's model
                  </Button>
                : <small>Set a custom model on this analysis first (Edit risk model above).</small>}
              {app.defaultRiskModel && <Button variant="ghost" size="sm" onClick={() => { app.setDefaultRiskModel(null); app.toast("Default risk model cleared — new analyses use the ISO/SAE 21434 default", "success"); }}>Clear default</Button>}
            </div>
          </div>
        </div>
      )}

      {mode === "evidence" && <div className="report-secondary-view"><EvidenceLedger project={project} /></div>}

      {mode === "coverage" && (
        <div className="report-secondary-view">
          <div className="report-secondary-heading"><div><span>Standards coverage</span><h2>Work-product coverage matrix</h2></div><p>Where each engineering activity's evidence lives, and its current completeness. {COVERAGE_QUALIFIER}</p></div>
          <div className="table-wrap register-table-wrap" tabIndex={0} role="region" aria-label="Standards coverage matrix">
            <table className="table register-table">
              <thead><tr><th>Activity</th><th>Standards</th><th>Workspace</th><th>State</th><th>Detail</th></tr></thead>
              <tbody>
                {coverageRows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.activity}</td>
                    <td>{row.standards.join(", ")}</td>
                    <td>{row.workspace}</td>
                    <td><Pill tone={row.state === "present" ? "success" : row.state === "attention" ? "warn" : row.state === "missing" ? "danger" : "default"}>{COVERAGE_STATE_LABELS[row.state]}</Pill></td>
                    <td>{row.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="report-secondary-heading"><div><span>Homologation</span><h2>UN R155 Annex 5 mapping</h2></div><p>{ANNEX_MAPPING_QUALIFIER}</p></div>
          <div className="table-wrap register-table-wrap" tabIndex={0} role="region" aria-label="UN R155 Annex 5 mapping">
            <table className="table register-table">
              <thead><tr><th>Annex 5 area</th><th>Part</th><th>State</th><th>Detail</th></tr></thead>
              <tbody>
                {annexRows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.area}</td>
                    <td>{row.part === "A" ? "A — threats" : "B — mitigations"}</td>
                    <td><Pill tone={row.state === "present" ? "success" : row.state === "attention" ? "warn" : "danger"}>{ANNEX_MAPPING_STATE_LABELS[row.state]}</Pill></td>
                    <td>{row.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {mode === "case" && gsn && (
        <div className="report-secondary-view">
          <div className="report-secondary-heading">
            <div><span>Derived argument</span><h2>GSN assurance case</h2></div>
            <p>{GSN_QUALIFIER}</p>
            <div className="row gap-8 mt-10">
              <Pill>{gsn.stats.goals} goals</Pill>
              <Pill tone={gsn.stats.solutions ? "success" : "default"}>{gsn.stats.solutions} evidence solutions</Pill>
              <Pill tone={gsn.stats.undeveloped ? "warn" : "success"}>{gsn.stats.undeveloped} undeveloped</Pill>
              <Button variant="subtle" size="sm" icon={<IconDownload size={14} />} disabled={exporting} onClick={() => void exportGsn()}>Export Markdown</Button>
            </div>
          </div>
          <div className="report-secondary-view gsn-tree">
            <GsnTreeView node={gsn.root} depth={0} />
          </div>
        </div>
      )}
    </div>
  );
}
