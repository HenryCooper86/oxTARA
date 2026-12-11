import { tabPanelProps } from "../lib/tab-navigation";
import React, { useId, useEffect, useMemo, useRef, useState } from "react";
import { EvidenceLedger, EvidenceDetails } from "../components/EvidenceLedger";
import {
  IconBrain,
  IconCheck,
  IconDownload,
  IconFile,
  IconRefresh,
  IconX,
} from "../components/icons";
import { ReadinessPolicyEditor } from "../components/ReadinessPolicyEditor";
import { ReportClaimSources, type SourceListPosition } from "../components/ReportClaimSources";
import { ReportDocument } from "../components/ReportDocument";
import { ReportExportDialog, type ReportExportFormat } from "../components/ReportExportDialog";
import { ReportReadinessPanel } from "../components/ReportReadinessPanel";
import { RiskModelEditor } from "../components/RiskModelEditor";
import { Button, EmptyState, Field, Modal, Pill, Tabs, TextArea } from "../components/ui";
import {
  attackFeasibility,
  pathImpactValue,
  assessmentGap,
  summarizeProject,
  uid,
} from "../lib/engine";
import {
  generateReportNarrative,
  NARRATIVE_FRESHNESS_DETAIL,
  narrativeFreshness,
  narrativeSourceFingerprint,
  priorityRisks,
  reportNarrativeView,
  REPORT_EDITIONS,
  REPORT_TEMPLATE,
  reportClaims,
  reportFingerprint,
  reportPublicationState,
  reportReadiness,
  reportChecklist,
  reportTreatmentRows,
  reportStudioState,
  reportMarkdown,
  selfReviewBlocks,
  type ReportReadinessCheck,
} from "../lib/reporting";
import { useApp } from "../lib/store-context";
import { persistenceErrorMessage } from "../lib/store-helpers";
import { collectSearchHits, type SearchHit } from "../lib/search";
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
import { generateJiraCsvExport, generateReqIfExport } from "../lib/alm-export";
import type { ReportAudience, ReportSourceRef, ReportStudioState, ReportWorkflowStatus, RiskModel } from "../lib/types";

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

type AssessmentOrigin = "preview" | "chooser" | "assessment-quality" | "treatment-decisions";

export type ReportTracePosition = { projectId: string } & (
  | (SourceListPosition & { claimId: string; claimSource: ReportSourceRef })
  | (SourceListPosition & { narrativeId: string; narrativeSource: ReportSourceRef })
  | { treatmentPathId: string }
  | { assessment: ReportSourceRef; origin: AssessmentOrigin; index: number }
);

function citedButton(panel: HTMLElement, source: ReportSourceRef) {
  return Array.from(panel.querySelectorAll<HTMLButtonElement>("button[data-source-id]"))
    .find(button => button.dataset.sourceId === source.id && button.dataset.sourceKind === source.kind);
}

export function Reports({ returnTrace, onTracePosition }: {
  returnTrace?: ReportTracePosition | null;
  onTracePosition?: (position: ReportTracePosition | null) => void;
} = {}) {
  const tabPanelId = useId();
  const app = useApp();
  const project = app.current;
  const [mode, setMode] = useState<"studio" | "matrix" | "evidence" | "coverage" | "case">("studio");
  const claimPosition = returnTrace && "claimId" in returnTrace ? returnTrace : undefined;
  const narrativePosition = returnTrace && "narrativeId" in returnTrace && returnTrace.narrativeId === project?.reportStudio?.narrative?.id ? returnTrace : undefined;
  const [selectedClaimId, setSelectedClaimId] = useState(claimPosition?.claimId ?? "C-002");
  const [evidenceSourceId, setEvidenceSourceId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  // Re-entrancy guard mirroring RiskRegister.tsx / ControlsRegister.tsx: `exporting` is
  // React state captured at render, so two same-tick clicks both see `false` and both
  // export. The ref flips synchronously, before the first await, so it is the real guard;
  // the state stays purely for UI display.
  const exportInFlight = useRef(false);
  const [showExport, setShowExport] = useState(false);
  const [showContext, setShowContext] = useState(false);
  const [contextDraft, setContextDraft] = useState("");
  const [generatingNarrative, setGeneratingNarrative] = useState(false);
  const narrativeSequence = useRef(0);
  const draftRequest = useRef<{ opener: HTMLButtonElement; hadFocus: boolean; ready: boolean } | null>(null);
  const reviewerRef = useRef<HTMLInputElement>(null);
  const reviewControlsRef = useRef<HTMLDivElement>(null);
  const narrativeRef = useRef<HTMLDetailsElement>(null);
  const narrativeEvidence = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const request = draftRequest.current;
    if (generatingNarrative || !request) return;
    draftRequest.current = null;
    if (!request.hadFocus || !request.opener.isConnected ||
      (document.activeElement !== document.body && document.activeElement !== request.opener)) return;
    (request.ready ? narrativeEvidence.current?.querySelector("summary") ?? request.opener : request.opener).focus();
  }, [generatingNarrative]);
  const tracePanel = useRef<HTMLDetailsElement>(null);
  const traceTitle = useRef<HTMLHeadingElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const previewRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    setShowContext(false);
    setShowExport(false);
    setEvidenceSourceId(null);
  }, [project?.id]);

  useEffect(() => {
    if (!returnTrace) return;
    if ("assessment" in returnTrace) {
      const preview = returnTrace.origin === "preview";
      const area = preview ? previewRef.current : sidebarRef.current;
      if (!area) return;
      const rows = Array.from(area.querySelectorAll<HTMLButtonElement>("button[data-assessment-id]"));
      const source = rows.find(row => row.dataset.assessmentId === returnTrace.assessment.id && row.dataset.assessmentKind === returnTrace.assessment.kind);
      const checkId = returnTrace.origin === "treatment-decisions" ? "treatment-decisions" : "assessment-quality";
      const check = area.querySelector<HTMLButtonElement>(`[data-report-check="${checkId}"]`);
      const target = (preview || returnTrace.origin === "chooser" ? source ?? rows[Math.min(returnTrace.index, rows.length - 1)] : check)
        ?? check ?? area.querySelector<HTMLElement>(".report-risk-heading");
      for (let section = target?.closest("details"); section; section = section.parentElement?.closest("details")) section.open = true;
      target?.focus();
    } else if ("narrativeId" in returnTrace) {
      const panel = narrativeRef.current;
      if (!panel) return;
      panel.open = true;
      const evidence = narrativeEvidence.current;
      if (evidence && narrativePosition) {
        evidence.open = true;
        const source = citedButton(evidence, narrativePosition.narrativeSource);
        (source ?? evidence.querySelector("summary"))?.focus();
      } else panel.querySelector("summary")?.focus();
    } else if ("treatmentPathId" in returnTrace) {
      const preview = previewRef.current;
      if (!preview) return;
      preview.open = true;
      const actions = preview.querySelectorAll<HTMLButtonElement>("[data-treatment-path]");
      const source = Array.from(actions).find(action => action.dataset.treatmentPath === returnTrace.treatmentPathId);
      (source ?? preview.querySelector<HTMLElement>(".report-treatment-heading") ?? preview.querySelector<HTMLElement>(".report-risk-heading") ?? preview.querySelector("summary"))?.focus();
    } else {
      if (!tracePanel.current) return;
      tracePanel.current.open = true;
      (citedButton(tracePanel.current, returnTrace.claimSource) ?? traceTitle.current)?.focus();
    }
    onTracePosition?.(null);
  }, [returnTrace, narrativePosition, onTracePosition]);

  const summary = useMemo(() => project ? summarizeProject(project, app.feasibilityMethod) : null, [project, app.feasibilityMethod]);
  const studio = useMemo(() => project ? reportStudioState(project) : null, [project]);
  const readiness = useMemo(() => project ? reportReadiness(project, app.feasibilityMethod) : null, [project, app.feasibilityMethod]);
  const checklist = useMemo(() => readiness ? reportChecklist(readiness) : null, [readiness]);
  const claims = useMemo(() => project ? reportClaims(project, app.feasibilityMethod) : [], [project, app.feasibilityMethod]);
  const risks = useMemo(() => project ? priorityRisks(project, app.feasibilityMethod) : [], [project, app.feasibilityMethod]);
  const fingerprint = useMemo(
    () => project ? reportFingerprint(project, app.feasibilityMethod) : "",
    [project, app.feasibilityMethod],
  );
  const report = useMemo(
    () => project ? reportMarkdown(project, app.feasibilityMethod) : "",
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
      app.toast(persistenceErrorMessage("Assurance case export failed", error), "error");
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
          const impact = pathImpactValue(asset, path);
          if (feasibility === null || impact === null) continue;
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
    let wasOpen: boolean | undefined;
    function onPrintRequest() { printReportRef.current(); }
    function beforePrint() {
      if (!previewRef.current) return;
      wasOpen = previewRef.current.open;
      previewRef.current.open = true;
    }
    function afterPrint() {
      if (previewRef.current && wasOpen !== undefined) previewRef.current.open = wasOpen;
      wasOpen = undefined;
    }
    window.addEventListener(PRINT_REPORT_EVENT, onPrintRequest);
    window.addEventListener("beforeprint", beforePrint);
    window.addEventListener("afterprint", afterPrint);
    return () => {
      window.removeEventListener(PRINT_REPORT_EVENT, onPrintRequest);
      window.removeEventListener("beforeprint", beforePrint);
      window.removeEventListener("afterprint", afterPrint);
    };
  }, []);

  if (!project || !summary || !studio || !readiness || !checklist) {
    return (
      <EmptyState
        icon={<IconFile size={24} />}
        title="No project open"
        hint="Open a project to produce its evidence-backed TARA report."
        action={<Button variant="primary" onClick={() => app.setView("dashboard")}>Go to Home</Button>}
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
  const draftEvidence = [...(studio.narrative?.assurance.evidence ?? []), ...(studio.narrative?.assurance.assumptions ?? [])];
  // Single resolution of which narrative prints (reportNarrativeView): an accepted
  // narrative renders only while its source fingerprint still matches the analysis it
  // was drafted from. Anything else — including an acceptance made stale by later
  // edits — prints the deterministic briefing, which cannot drift from its data.
  const narrativeView = reportNarrativeView(project, app.feasibilityMethod, studio.audience);
  const narrativeStaleReason = studio.narrative && narrativeMatchesEdition
    ? narrativeFreshness(project, app.feasibilityMethod)
    : null;
  const publication = reportPublicationState(project, app.feasibilityMethod);
  const baselineCurrent = publication.baselineCurrent;
  const reportDisplayStudio: ReportStudioState = { ...studio, status: publication.status };
  const reportLocked = studio.status === "approved";

  const exportText = async (kind: "markdown" | "json" | "reqif" | "jira") => {
    if (exportInFlight.current) return;
    exportInFlight.current = true;
    setExporting(true);
    const filename =
      kind === "markdown" ? `${slugify(project.name)}-TARA-R${studio.revision}.md`
        : kind === "reqif" ? `${slugify(project.name)}-TARA-R${studio.revision}.reqif`
          : kind === "jira" ? `${slugify(project.name)}-jira-issues-R${studio.revision}.csv`
            : projectPackageFilename(project);
    const content =
      kind === "markdown" ? report
        : kind === "reqif" ? generateReqIfExport(project, app.feasibilityMethod)
          : kind === "jira" ? generateJiraCsvExport(project, app.feasibilityMethod)
            : projectPackage(project, app.feasibilityMethod);
    const downloadKind = kind === "jira" ? "csv" : kind;
    const filterName =
      kind === "markdown" ? "Markdown"
        : kind === "reqif" ? "ReqIF XML"
          : kind === "jira" ? "CSV"
            : "JSON";
    const subject =
      kind === "markdown" ? "Report"
        : kind === "reqif" ? "ReqIF package"
          : kind === "jira" ? "Jira CSV"
            : "Project package";
    try {
      const written = await saveTextFile(filename, content, downloadKind, filterName);
      if (written) app.toast(`${subject} exported`, "success");
    } catch (error) {
      app.toast(persistenceErrorMessage(`${subject} export failed`, error), "error");
    } finally {
      exportInFlight.current = false;
      setExporting(false);
    }
  };

  // The same sections and numbers as the Markdown report, as a real Word document — the
  // format assessment teams mark up in review. Bytes are snapshotted before the dialog opens.
  const exportDocx = async () => {
    if (exportInFlight.current) return;
    exportInFlight.current = true;
    setExporting(true);
    const filename = `${slugify(project.name)}-TARA-R${studio.revision}.docx`;
    const bytes = generateReportDocx(project, app.feasibilityMethod);
    try {
      const written = await saveBinaryFile(filename, bytes, "docx", "Word document");
      if (written) app.toast("Report exported", "success");
    } catch (error) {
      app.toast(persistenceErrorMessage("Word export failed", error), "error");
    } finally {
      exportInFlight.current = false;
      setExporting(false);
    }
  };

  const draftNarrative = async (opener: HTMLButtonElement) => {
    if (draftRequest.current || reportLocked) return;
    const request = { opener, hadFocus: document.activeElement === opener, ready: false };
    draftRequest.current = request;
    setGeneratingNarrative(true);
    try {
      const narrative = await generateReportNarrative(
        app.settings,
        project,
        app.feasibilityMethod,
        studio.audience,
        `${uid("report-narrative")}-${narrativeSequence.current++}`,
      );
      let attached = false;
      // Check identity in the store before history, timestamps or autosave can touch another analysis.
      app.updateProject((current) => {
        attached = true;
        return {
          ...current,
          reportStudio: {
            ...reportStudioState(current),
            status: "draft",
            narrative,
            updatedAt: new Date().toISOString(),
          },
        };
      }, "Draft report narrative", project.id, current => {
        const active = reportStudioState(current);
        return active.status === studio.status && active.revision === studio.revision && active.audience === studio.audience
          && active.narrative?.id === studio.narrative?.id && active.narrative?.decision.status === studio.narrative?.decision.status
          && narrative.sourceFingerprint === narrativeSourceFingerprint(current, app.feasibilityMethod, active.audience, narrative.source);
      });
      request.ready = attached;
      app.toast(attached ? "Narrative draft ready for engineer review" : "Draft discarded because the analysis or report changed during drafting.", attached ? "success" : "info");
    } catch (error) {
      app.toast(persistenceErrorMessage("Narrative generation failed", error), "error");
    } finally {
      setGeneratingNarrative(false);
    }
  };

  const decideNarrative = (status: "accepted" | "rejected") => {
    if (reportLocked) return;
    // A narrative is accepted only against the analysis it was drafted from. A stale
    // or unverifiable draft is refused outright — regeneration and re-review, never a
    // rubber stamp over changed evidence.
    if (status === "accepted" && narrativeStaleReason && narrativeStaleReason !== "ok") {
      app.toast(`Narrative not accepted — ${NARRATIVE_FRESHNESS_DETAIL[narrativeStaleReason]}`, "error");
      return;
    }
    let driftRace = false;
    app.mutateProject((current) => {
      const currentStudio = reportStudioState(current);
      if (!currentStudio.narrative) return;
      // Re-check inside the mutation: the analysis may have moved since this render
      // (an edit landing while the click was in flight). The saved decision stays
      // untouched in that case; only a genuinely current draft can be accepted.
      if (status === "accepted" && narrativeFreshness(current, app.feasibilityMethod) !== "ok") {
        driftRace = true;
        return;
      }
      currentStudio.narrative.decision = {
        status,
        decidedAt: new Date().toISOString(),
        note: status === "accepted" ? "Accepted for this report revision by an engineer." : "Rejected during report review.",
      };
      current.reportStudio = { ...currentStudio, updatedAt: new Date().toISOString() };
    }, status === "accepted" ? "Accept report narrative" : "Reject report narrative");
    if (driftRace) {
      app.toast("Narrative not accepted — the analysis changed during review; regenerate it before accepting.", "error");
      return;
    }
    narrativeRef.current?.querySelector("summary")?.focus();
    app.toast(status === "accepted" ? "Narrative accepted into the report" : "Narrative rejected and retained for traceability", status === "accepted" ? "success" : "info");
  };

  const setWorkflowStatus = (status: ReportWorkflowStatus) => {
    if (status === "approved" && selfReviewBlocks(reportStudioState(project))) {
      app.toast("The reviewer must be a different person from whoever prepared the report. Assign an independent reviewer before approval.", "error");
      return;
    }
    if (status === "approved" && readiness.blockers > 0) {
      app.toast(`Resolve ${readiness.blockers} blocking report check${readiness.blockers === 1 ? "" : "s"} before approval`, "error");
      return;
    }
    app.mutateProject((current) => {
      const currentStudio = reportStudioState(current);
      // The approval note, revision and template identity are report content — the
      // fingerprint hashes them — so the baseline is captured from the FINALIZED
      // state, never from the pre-approval render. Finalizing the default note here
      // and hashing the result is what keeps an approval from invalidating its own
      // baseline (`reportFingerprint` hashes the note but not the workflow fields).
      const finalized: ReportStudioState = status === "approved"
        ? { ...currentStudio, approvalNote: currentStudio.approvalNote?.trim() || "Approved against the recorded analysis baseline." }
        : currentStudio;
      current.reportStudio = {
        ...finalized,
        status,
        updatedAt: new Date().toISOString(),
        baselineFingerprint: status === "approved"
          ? reportFingerprint({ ...current, reportStudio: finalized }, app.feasibilityMethod)
          : currentStudio.baselineFingerprint,
      };
    }, status === "approved" ? "Approve report" : status === "inReview" ? "Send report for review" : "Return report to draft");
    app.toast(`Report moved to ${statusLabel(status).toLowerCase()}`, status === "approved" ? "success" : "info");
  };

  const createRevision = () => {
    app.mutateProject((current) => {
      const currentStudio = reportStudioState(current);
      // The revision number prints on the sheet, so the new revision's baseline is
      // captured against the bumped state — computed inside the mutation, after the
      // bump, so the fresh baseline matches from the first render.
      const bumped: ReportStudioState = {
        ...currentStudio,
        revision: currentStudio.revision + 1,
        approvalNote: "",
      };
      current.reportStudio = {
        ...bumped,
        status: "draft",
        updatedAt: new Date().toISOString(),
        baselineFingerprint: reportFingerprint({ ...current, reportStudio: bumped }, app.feasibilityMethod),
      };
    }, "Create report revision");
    app.toast(`Report revision R${studio.revision + 1} created`, "success");
  };


  const exportSelected = (format: ReportExportFormat) => {
    if (exportInFlight.current) return;
    setShowExport(false);
    if (format === "pdf") printReport();
    else if (format === "docx") void exportDocx();
    else void exportText(format);
  };

  const requestEditableRevision = () => {
    if (!reportLocked) return false;
    reviewControlsRef.current?.scrollIntoView({ block: "nearest" });
    reviewControlsRef.current?.querySelector("button")?.focus();
    app.toast("Create a new revision to edit the report context or reviewer.", "info");
    return true;
  };

  const editContext = () => {
    if (requestEditableRevision()) return;
    setContextDraft(project.description);
    setShowContext(true);
  };

  const saveContext = () => {
    if (!contextDraft.trim() || requestEditableRevision()) return;
    app.mutateProject((current) => { current.description = contextDraft.trim(); }, "Edit assessment context");
    setShowContext(false);
    app.toast("Assessment context saved", "success");
  };

  const openSource = (refs: ReportSourceRef[], intent?: SearchHit["intent"], view?: SearchHit["view"]) => {
    const hits = collectSearchHits(project);
    for (const ref of refs) {
      const kind = ref.kind === "cybersecurityGoal" ? "goal" : ref.kind === "cybersecurityClaim" ? "claim" : ref.kind;
      const hit = hits.find(entry => entry.kind === kind && entry.id === ref.id);
      if (!hit) continue;
      const target = { ...hit, intent, view: view ?? hit.view };
      app.setPendingSelection(target);
      app.setView(target.view);
      return true;
    }
    return false;
  };

  const openAssessment = (ref: ReportSourceRef, origin: AssessmentOrigin) => {
    const records = readiness.checks.find(check => check.id === "assessment-quality")?.sourceRefs ?? [];
    const index = records.findIndex(record => record.kind === ref.kind && record.id === ref.id);
    if (openSource([ref], "assessment")) onTracePosition?.({ projectId: project.id, assessment: ref, origin, index: Math.max(0, index) });
    else app.toast("This assessment record is no longer available.", "info");
  };

  const openTreatmentRow = (ref: ReportSourceRef, intent: "treatment" | "assessment") => {
    if (openSource([ref], intent)) onTracePosition?.({ projectId: project.id, treatmentPathId: ref.id });
    else app.toast("This path is no longer available in the current assessment.", "info");
  };

  const inspectClaim = (id: string) => {
    setSelectedClaimId(id);
    if (tracePanel.current) tracePanel.current.open = true;
    requestAnimationFrame(() => traceTitle.current?.focus());
  };

  const inspectSource = (ref: ReportSourceRef, position: SourceListPosition, origin: "claim" | "narrative") => {
    const rememberSource = () => onTracePosition?.(origin === "narrative" && studio.narrative
      ? { ...position, projectId: project.id, narrativeId: studio.narrative.id, narrativeSource: ref }
      : { ...position, projectId: project.id, claimId: selectedClaimId, claimSource: ref });
    if (ref.kind === "project" && ref.id === project.id && previewRef.current) {
      previewRef.current.open = true;
      previewRef.current.querySelector<HTMLElement>(".report-cover-copy h1")?.focus();
    } else if (ref.kind === "architecture" && project.architecture) {
      rememberSource();
      app.setView("architecture");
    } else if (ref.kind === "aiEvidence" && project.aiEvidence?.some(record => record.id === ref.id)) {
      setEvidenceSourceId(ref.id);
    } else {
      let intent: SearchHit["intent"] = "inspect";
      if (origin === "claim" && selectedClaim?.id === "C-008") {
        const outstanding = readiness.checks.find(check => check.id === "assessment-quality");
        intent = outstanding?.sourceRefs.some(source => source.kind === ref.kind && source.id === ref.id)
          ? "assessment" : "treatment";
      } else if (origin === "claim" && selectedClaim?.id === "C-002" && ref.kind === "attackPath") {
        const row = reportTreatmentRows(project, app.feasibilityMethod).find(entry => entry.pathId === ref.id);
        if (row?.decisionComplete && row.residualRisk === null) intent = row.initialRisk === null ? "assessment" : "treatment";
      }
      const goalCoverage = origin === "claim" && selectedClaim?.id === "C-009" && ref.kind === "threat";
      if (openSource([ref], intent, goalCoverage ? "assurance" : undefined)) rememberSource();
      else app.toast("This source is no longer available in the current assessment.", "info");
    }
  };

  const inspectCheck = (check: ReportReadinessCheck) => {
    if (check.id === "review-assignment") {
      if (requestEditableRevision()) return;
      reviewerRef.current?.scrollIntoView({ block: "nearest" });
      reviewerRef.current?.focus();
      return;
    }
    if (check.id === "scope") {
      if (!project.description.trim() || project.items.length) editContext();
      else app.setView("tara");
      return;
    }
    if (check.id === "narrative" && narrativeRef.current) {
      narrativeRef.current.open = true;
      narrativeRef.current.scrollIntoView({ block: "nearest" });
      narrativeRef.current.querySelector("summary")?.focus();
      return;
    }
    if (check.id === "ai-review") { setMode("evidence"); return; }
    if (check.id === "architecture") { app.setView("architecture"); return; }
    if (check.id === "functional-safety") { app.setView("safety"); return; }
    if (check.id === "assurance-case") {
      if (!openSource(check.sourceRefs, "inspect", "assurance")) app.setView("assurance");
      return;
    }
    const resumeAssessment = check.id === "assessment-quality" || (check.id === "treatment-decisions" && check.state === "warning");
    if (resumeAssessment && check.sourceRefs[0]) {
      openAssessment(check.sourceRefs[0], check.id === "assessment-quality" ? "assessment-quality" : "treatment-decisions");
      return;
    }
    const intent = resumeAssessment ? "assessment" : check.id === "treatment-decisions" ? "treatment" : undefined;
    if (openSource(check.sourceRefs, intent)) return;
    // Empty checks have no source record yet; start in the workspace where it is created.
    if (["assets", "paths", "assessment-quality", "treatment", "treatment-decisions", "control-evidence"].includes(check.id)) {
      app.setView("tara");
      return;
    }
    app.toast("This source is no longer available. Review the current assessment records.", "info");
  };

  return (
    <div className="report-studio-page">
      <header className="report-studio-titlebar">
        <div>
          <span className="eyebrow">Evidence-backed reporting</span>
          <h1>Reports</h1>
          <p>Review the evidence, resolve publication checks, and export your assessment.</p>
        </div>
        <details className="report-metadata">
          <summary>Report details</summary>
          <div className="report-studio-meta">
            <span>Template</span><b>{REPORT_TEMPLATE.name}</b><code>v{REPORT_TEMPLATE.version}</code>
            <span>Analysis fingerprint</span><code>{fingerprint}</code>
          </div>
          <Button variant="subtle" size="sm" className="mt-10" onClick={editContext}>Edit assessment context</Button>
        </details>
      </header>

      <div className="report-studio-toolbar">
        <Tabs
          panelId={tabPanelId} label="Report sections"
          active={mode}
          onChange={(value) => setMode(value as typeof mode)}
          tabs={[
            { id: "studio", label: "Report review" },
            { id: "matrix", label: "Risk matrix" },
            { id: "evidence", label: <>AI evidence <span className="tab-count">{project.aiEvidence?.length ?? 0}</span></> },
            { id: "coverage", label: "Coverage" },
            { id: "case", label: "Assurance case" },
          ]}
        />
        <div className="report-studio-actions">
          <Button variant="primary" icon={<IconDownload size={14} />} onClick={() => setShowExport(true)} disabled={exporting}>{exporting ? "Exporting…" : "Export report"}</Button>
        </div>
      </div>

      {mode === "studio" && (
        <div className="report-studio-workbench" {...tabPanelProps(tabPanelId, mode)}>
          <aside ref={sidebarRef} className="report-studio-sidebar" aria-label="Report structure and readiness">
            <div className="report-studio-panel-head">
              <div><span>Edition</span><b>{REPORT_EDITIONS[studio.audience].label}</b></div>
              <Pill tone={publication.status === "approved" ? "success" : publication.status === "inReview" ? "warn" : "default"}>{statusLabel(publication.status)}</Pill>
            </div>
            <label className="report-edition-select">
              <span>Report audience</span>
              <select className="select" value={studio.audience} disabled={reportLocked} onChange={(event) => updateStudio({ audience: event.target.value as ReportAudience, status: "draft" }, "Set report edition")}>
                {(Object.keys(REPORT_EDITIONS) as ReportAudience[]).map((audience) => <option value={audience} key={audience}>{REPORT_EDITIONS[audience].label}</option>)}
              </select>
              <small>{REPORT_EDITIONS[studio.audience].purpose}</small>
            </label>

            <ReportReadinessPanel readiness={readiness} onInspect={inspectCheck} onOpenAssessment={ref => openAssessment(ref, "chooser")} />
            <details className="report-source-review" ref={tracePanel}>
              <summary>Trace claims to evidence</summary>
            <div className="report-sidebar-section">
              <span>Report claims</span>
              {claims.map((claim) => (
                <button type="button" key={claim.id} className={selectedClaimId === claim.id ? "active" : ""} aria-pressed={selectedClaimId === claim.id} onClick={() => inspectClaim(claim.id)}>
                  <code>{claim.id}</code><span><b>{claim.title}</b><small>{claim.sourceRefs.length} source reference{claim.sourceRefs.length === 1 ? "" : "s"}</small></span>
                </button>
              ))}
            </div>

            <div className="report-studio-panel-head"><div><span>Trace inspector</span><b>{selectedClaim?.id ?? "No claim"}</b></div></div>
            {selectedClaim && (
              <div className="report-claim-inspector">
                <div className="report-claim-kind"><span>{selectedClaim.kind}</span><b>{selectedClaim.confidence === "deterministic" ? "Deterministic" : "Reviewed AI"}</b></div>
                <h3 ref={traceTitle} tabIndex={-1}>{selectedClaim.title}</h3>
                <p>{selectedClaim.statement}</p>
                <ReportClaimSources key={`${project.id}:${selectedClaim.id}`} project={project} sources={selectedClaim.sourceRefs} initialPosition={claimPosition} onOpen={(ref, position) => inspectSource(ref, position, "claim")} />
              </div>
            )}

            </details>


          </aside>



          <aside className="report-studio-inspector" aria-label="Report review inspector">
            <div className="report-inspector-section">
              <div className="report-inspector-section-head"><span>Document control</span><IconFile size={15} /></div>
              <label className="field"><span className="field-label">Prepared by</span><input className="input" disabled={reportLocked} value={studio.owner ?? ""} placeholder="Name or team" onChange={(event) => updateStudio({ owner: event.target.value }, "Edit report owner")} /></label>
              <label className="field"><span className="field-label">Reviewer</span><input ref={reviewerRef} className="input" disabled={reportLocked} value={studio.reviewer ?? ""} placeholder="Reviewer name" onChange={(event) => updateStudio({ reviewer: event.target.value }, "Edit report reviewer")} /></label>
              <label className="field"><span className="field-label">Approval note</span><textarea className="input textarea" disabled={reportLocked} value={studio.approvalNote ?? ""} placeholder="Decision and conditions" onChange={(event) => updateStudio({ approvalNote: event.target.value }, "Edit report approval note")} /></label>
              <div className="report-workflow-actions" ref={reviewControlsRef}>
                {studio.status === "draft" && <Button size="sm" variant="subtle" onClick={() => setWorkflowStatus("inReview")}>Send to review</Button>}
                {studio.status === "inReview" && <Button size="sm" variant="primary" icon={<IconCheck size={13} />} disabled={Boolean(checklist.approveBlockedReason)} title={checklist.approveBlockedReason ?? undefined} ariaDescribedBy={checklist.approveBlockedReason ? "report-approve-reason" : undefined} onClick={() => setWorkflowStatus("approved")}>Approve baseline</Button>}
                {studio.status === "inReview" && checklist.approveBlockedReason && <p id="report-approve-reason" className="report-check-help">{checklist.approveBlockedReason}</p>}
                {studio.status === "approved" && <Button size="sm" variant="subtle" icon={<IconRefresh size={13} />} onClick={createRevision}>Create next revision</Button>}
                {studio.status !== "draft" && <Button size="sm" variant="ghost" onClick={() => setWorkflowStatus("draft")}>Return to draft</Button>}
              </div>
            </div>

            <details className="report-inspector-section report-narrative-review" ref={narrativeRef} open={studio.narrative?.decision.status === "pending" || narrativeView.stale || undefined}>
              <summary>Optional narrative {(studio.narrative?.decision.status === "pending" || narrativeView.stale) && <Pill tone="warn">{narrativeView.stale ? "Needs re-review" : "Needs review"}</Pill>}</summary>
              {!studio.narrative ? (
                <p>The report already includes a briefing from the assessment data. You can also draft an AI-assisted narrative for engineer review.</p>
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
                  <details ref={narrativeEvidence} key={studio.narrative.id} className="report-narrative-evidence">
                    <summary>Review draft evidence ({studio.narrative.evidenceRefs.length} reference{studio.narrative.evidenceRefs.length === 1 ? "" : "s"})</summary>
                    {draftEvidence.length > 0 && <details><summary>Evidence and assumptions used for this draft</summary>
                      <ul>{draftEvidence.map((line, index) => <li key={index}>{line}</li>)}</ul>
                    </details>}
                    {studio.narrative.assurance.notChecked.length > 0 && <><strong>Verification gaps</strong>
                      <ul>{studio.narrative.assurance.notChecked.map((gap, index) => <li key={index}>{gap}</li>)}</ul></>}
                    {studio.narrative.evidenceRefs.length > 0
                      ? <ReportClaimSources project={project} sources={studio.narrative.evidenceRefs} initialPosition={narrativePosition}
                        searchLabel="Find a narrative reference" onOpen={(ref, position) => inspectSource(ref, position, "narrative")} />
                      : <p>No evidence references were saved with this draft.</p>}
                  </details>
                  {narrativeStaleReason && narrativeStaleReason !== "ok" && (
                    // The saved decision is retained as history; it simply no longer
                    // governs what prints. The sheet falls back to the deterministic
                    // briefing until a fresh narrative is drafted and accepted.
                    <p className="report-narrative-stale">
                      {NARRATIVE_FRESHNESS_DETAIL[narrativeStaleReason]}
                      {studio.narrative.decision.status === "accepted"
                        ? " The report prints the deterministic briefing until a new narrative is accepted."
                        : ""}
                    </p>
                  )}
                  {studio.narrative.decision.status === "pending" && (
                    <div className="row">
                      <Button size="sm" variant="primary" icon={<IconCheck size={13} />} disabled={reportLocked || (!!narrativeStaleReason && narrativeStaleReason !== "ok")} onClick={() => decideNarrative("accepted")}>
                        {narrativeStaleReason && narrativeStaleReason !== "ok" ? "Accept after regenerate" : "Accept"}
                      </Button>
                      <Button size="sm" variant="ghost" icon={<IconX size={13} />} disabled={reportLocked} onClick={() => decideNarrative("rejected")}>Reject</Button>
                    </div>
                  )}
                </>
              )}
              <Button size="sm" variant="subtle" icon={<IconBrain size={13} />} onClick={event => void draftNarrative(event.currentTarget as HTMLButtonElement)} disabled={generatingNarrative || reportLocked}>
                {generatingNarrative ? "Drafting…" : studio.narrative ? "Draft replacement" : "Draft narrative"}
              </Button>
            </details>


          </aside>
          <details className="report-preview" ref={previewRef}>
            <summary>Preview report</summary>
          <section className="report-studio-canvas" aria-label="Report preview">
            <div className="report-canvas-statusbar">
              <div>
                <span>R{studio.revision} · {statusLabel(publication.status)}</span>
                {studio.baselineFingerprint && <b className={baselineCurrent ? "is-current" : "is-changed"}>{baselineCurrent ? "Baseline matches analysis" : "Analysis changed since baseline"}</b>}
              </div>
              <span>{REPORT_EDITIONS[studio.audience].label} · print-ready preview</span>
            </div>
            <div className="report-paper-stage">
              <ReportDocument project={project} method={app.feasibilityMethod} studio={reportDisplayStudio} readiness={readiness} risks={risks} narrative={narrativeView.content} narrativeAccepted={narrativeView.status === "accepted"} selectedClaimId={selectedClaimId} onSelectClaim={inspectClaim} onOpenAssessment={ref => openAssessment(ref, "preview")} onOpenTreatment={openTreatmentRow} />
            </div>
          </section>
          </details>
        </div>
      )}

      {mode === "matrix" && (
        <div className="report-secondary-view" {...tabPanelProps(tabPanelId, mode)}>
          <div className="report-secondary-heading"><div><span>Risk distribution</span><h2>Risk matrix heatmap</h2></div><p>Cell count shows assessed attack paths at each feasibility and impact combination. {summary?.unassessedThreatCount ? `${summary.unassessedThreatCount} threat scenario(s) still need assessment; paths without valid ratings are excluded.` : ""}</p></div>
          <RiskModelEditor project={project} heat={heat} />
          <ReadinessPolicyEditor project={project} />
          <div className="report-default-model card-like">
            <div>
              <b>Default for new analyses</b>
              <p>{app.defaultRiskModel
                ? `New analyses start with this analysis-captured model — ${riskModelSummary(app.defaultRiskModel)}.`
                : "New analyses start on the oxTARA built-in matrix. Capture this analysis's model to make it the default on this device."}</p>
            </div>
            <div className="report-default-model-actions">
              {project.riskModel
                ? <Button variant="subtle" size="sm" disabled={!!app.defaultRiskModel && app.defaultRiskModel.acceptableMax === project.riskModel.acceptableMax && JSON.stringify(app.defaultRiskModel.matrix) === JSON.stringify(project.riskModel.matrix)}
                    onClick={() => { app.setDefaultRiskModel({ matrix: project.riskModel!.matrix.map((row) => [...row]) as RiskModel["matrix"], acceptableMax: project.riskModel!.acceptableMax }); app.toast("Default risk model set — new analyses will carry this model", "success"); }}>
                    Use this analysis's model
                  </Button>
                : <small>Set a custom model on this analysis first (Edit risk model above).</small>}
              {app.defaultRiskModel && <Button variant="ghost" size="sm" onClick={() => { app.setDefaultRiskModel(null); app.toast("Default risk model cleared — new analyses use the oxTARA built-in matrix", "success"); }}>Clear default</Button>}
            </div>
          </div>
        </div>
      )}

      {mode === "evidence" && <div className="report-secondary-view" {...tabPanelProps(tabPanelId, mode)}><EvidenceLedger project={project} /></div>}

      {mode === "coverage" && (
        <div className="report-secondary-view" {...tabPanelProps(tabPanelId, mode)}>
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
        <div className="report-secondary-view" {...tabPanelProps(tabPanelId, mode)}>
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
      <EvidenceDetails project={project} record={project.aiEvidence?.find(record => record.id === evidenceSourceId) ?? null} onClose={() => setEvidenceSourceId(null)} />
      <ReportExportDialog open={showExport} onClose={() => setShowExport(false)} onExport={exportSelected} busy={exporting} status={statusLabel(publication.status)} />
      <Modal open={showContext} title="Assessment context" onClose={() => setShowContext(false)}
        footer={<><Button variant="ghost" onClick={() => setShowContext(false)}>Cancel</Button><Button variant="primary" disabled={!contextDraft.trim() || reportLocked} onClick={saveContext}>Save context</Button></>}>
        <Field label="Assessment context" hint="Describe the purpose, scope, assumptions, and key interfaces covered by this analysis. This context is included in the report.">
          <TextArea autoFocus value={contextDraft} onChange={(event) => setContextDraft(event.target.value)} />
        </Field>
      </Modal>
    </div>
  );
}
