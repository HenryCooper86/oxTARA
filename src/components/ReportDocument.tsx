import React from "react";
import { ReportAssessmentList } from "./ReportAssessmentList";
import { IconOxTaraMark } from "./icons";
import { ArchitectureFigure } from "./ArchitectureFigure";
import {
  ASSESSMENT_MODEL_VERSION,
  ATTACK_VECTOR_LABELS,
  CLAIM_STATUS_LABELS,
  RISK_NAMES,
  reportPathImpact,
  attackFeasibility,
  attackPathRisk,
  incompleteAssessmentRefs, additionalImpactRefs,
  hasRationale,
  impactValue,
  isRiskAcceptable,
  summarizeProject,
  threatRisk,
} from "../lib/engine";
import {
  REPORT_EDITIONS,
  reportAssuranceCase,
  REPORT_TEMPLATE,
  reportTreatmentRows,
  missingResidualRef,
  missingResidualRows,
  treatmentInitialRiskLabel,
  partialTreatmentFinding,
  reportRiskHighlights,
  residualReviewFinding,
  type PriorityRiskRow,
  type ReportReadiness,
} from "../lib/reporting";
import { CONTROL_STATUS_LABELS, controlsOf, controlUsage, isImplemented } from "../lib/controls";
import { controlEvidenceSummary, reportEvidenceLabel } from "../lib/control-evidence";
import { recordRef } from "../lib/record-refs";
import { riskModelOf, riskModelSummary } from "../lib/risk-model";
import { readinessPolicyOf, readinessPolicySummary } from "../lib/readiness-policy";
import { CAL_QUALIFIER, CAL_TABLE, pendingTreatmentNote, TREATMENT_LABELS } from "../lib/treatment";
import type { FeasibilityMethod, Project, ReportSourceRef, ReportStudioState, RiskValue } from "../lib/types";
import {
  ASIL_META,
  classificationRatingsComplete,
  effectiveAsil,
  eventSafetyGoal,
  functionalSafetyState,
  safetyDamageTrace,
  safetyFingerprint,
  safetyReadiness,
  safetySummary,
} from "../lib/safety";

function dateLabel(value: string | undefined): string {
  if (!value) return "Not recorded";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "2-digit" }).format(date);
}

function ClaimMarker({ id, active, onSelect }: { id: string; active: boolean; onSelect: (id: string) => void }) {
  return (
    <button
      type="button"
      className={`report-claim-marker ${active ? "active" : ""}`}
      onClick={() => onSelect(id)}
      aria-label={`Inspect report claim ${id}`}
    >
      {id}
    </button>
  );
}

function RiskBand({ risk }: { risk: RiskValue | null }) {
  if (risk === null) return <span className="report-risk-band">Needs assessment</span>;
  return <span className={`report-risk-band risk-${risk}`}>{RISK_NAMES[risk]}</span>;
}

function Rationale({ text }: { text?: string }) {
  return hasRationale(text) ? <span className="report-rationale">{text!.trim()}</span> : <span className="report-treatment-state gap">No rationale</span>;
}

/** Every CAL surface in the report repeats this qualifier — never present a CAL as
 * certified. See `CAL_QUALIFIER` and the doc comment on `CAL_TABLE` (both treatment.ts). */
function CalBadge({ cal }: { cal: string }) {
  return (
    <span className="report-cal-badge" title={CAL_QUALIFIER}>
      <b>{cal}</b>
      <small>Annex E</small>
    </span>
  );
}

export function ReportDocument({
  project,
  method,
  studio,
  readiness,
  risks,
  narrative,
  narrativeAccepted,
  selectedClaimId,
  onSelectClaim,
  onOpenAssessment,
  onOpenTreatment,
}: {
  project: Project;
  method: FeasibilityMethod;
  studio: ReportStudioState;
  readiness: ReportReadiness;
  risks: PriorityRiskRow[];
  narrative: string;
  /** Whether `narrative` is the engineer-accepted model narrative verified current
   * (`reportNarrativeView`), not the deterministic fallback. */
  narrativeAccepted: boolean;
  selectedClaimId: string;
  onSelectClaim: (id: string) => void;
  onOpenAssessment?: (record: ReportSourceRef) => void;
  onOpenTreatment?: (record: ReportSourceRef, intent: "assessment" | "treatment") => void;
}) {
  const summary = summarizeProject(project, method);
  const riskGaps = incompleteAssessmentRefs(project);
  const outstanding = [...riskGaps, ...additionalImpactRefs(project)];
  const model = riskModelOf(project);
  const edition = REPORT_EDITIONS[studio.audience];
  // The decision-signal callout below states an obligation ("N scenarios require treatment
  // review"), so its population is the project's own acceptable threshold
  // (`!isRiskAcceptable`), never a fixed `risk >= 4` — the standard's High/Critical bands do
  // not move with `model.acceptableMax`, so a fixed cutoff here would silently disagree with
  // the treatment-decisions table and its own threshold sentence just below (both already
  // keyed to `model`) whenever a project sets `acceptableMax` above 2.
  const needsTreatment = risks.filter((risk) => risk.risk !== null && !isRiskAcceptable(risk.risk, model));
  const partialFinding = partialTreatmentFinding(risks, model.acceptableMax);
  const residualFinding = residualReviewFinding(summary, model);
  const pendingSignal = summary.unassessedThreatCount ? "Assessment incomplete — resolve missing evidence"
    : `No scenario above the acceptable risk threshold (risk value > ${model.acceptableMax})`;
  const decisionSignal = needsTreatment.length
    ? `${needsTreatment.length} scenario${needsTreatment.length === 1 ? "" : "s"} above the acceptable risk threshold (risk value > ${model.acceptableMax}) ${needsTreatment.length === 1 ? "requires" : "require"} treatment review`
    : partialFinding || (summary.unassessedThreatCount ? pendingSignal : residualFinding || pendingSignal);
  const riskCounts = ([5, 4, 3, 2, 1] as RiskValue[]).map((risk) => ({ risk, count: summary.riskCounts[risk] ?? 0 }));
  const visibleRisks = studio.audience === "executive" ? reportRiskHighlights(risks) : risks;
  const showEngineering = studio.audience === "engineering" || studio.audience === "audit";
  const showAssurance = studio.audience === "audit";
  const showSupplier = studio.audience === "supplier";
  const functionalSafety = functionalSafetyState(project);
  const damageTrace = safetyDamageTrace(project);
  const safety = safetySummary(project, damageTrace);
  const safetyGate = safetyReadiness(project);
  // An approved functional-safety baseline reads "approved" on the sheet only while
  // the HARA content still matches it; after drift the stored decision is retained
  // as history but the status demotes to draft — the same rule the readiness check
  // and the export headers apply, so no surface disagrees.
  const safetyApprovedCurrent = functionalSafety.status === "approved"
    && functionalSafety.baselineFingerprint === safetyFingerprint(project);
  const effectiveSafetyStatus = functionalSafety.status === "inReview"
    ? "in review"
    : functionalSafety.status === "approved" && !safetyApprovedCurrent
      ? "draft — analysis changed since the approved baseline"
      : functionalSafety.status;
  const assurance = showAssurance ? reportAssuranceCase(project, studio.audience) : null;
  const treatmentRows = reportTreatmentRows(project, method);
  const missingResiduals = showEngineering ? [] : missingResidualRows(treatmentRows);
  const visibleResiduals = studio.audience === "executive" ? missingResiduals.slice(0, 5) : missingResiduals;
  const refOf = (id: string) => recordRef(project, id);
  const usage = controlUsage(project);

  return (
    <article className="report-document report-print-root" aria-label={`${edition.label} report preview`}>
      <header className="report-cover">
        <div className="report-cover-brand">
          <span className="report-cover-mark"><IconOxTaraMark size={18} /></span>
          <div><b>oxTARA</b><span>Cybersecurity engineering</span></div>
        </div>
        <div className={`report-document-status status-${studio.status}`}>
          {studio.status === "inReview" ? "In review" : studio.status}
        </div>
        <div className="report-cover-copy">
          <span>{edition.label}</span>
          {project.trainingExample && <p><strong>TRAINING EXAMPLE v{project.trainingExample.version} — synthetic ratings, decisions and evidence. Not a vehicle assessment.</strong></p>}
          <h1 tabIndex={-1}>{project.name}</h1>
          <p>{project.description || "Automotive threat analysis and risk assessment"}</p>
        </div>
        <div className="report-cover-meta">
          <div><span>Vehicle type</span><b>{project.vehicleType || "Not specified"}</b></div>
          <div><span>Assessment version</span><b>{project.version}</b></div>
          <div><span>Report revision</span><b>R{studio.revision}</b></div>
          <div><span>Standard</span><b>{project.standard}</b></div>
        </div>
      </header>

      <section className="report-paper-section report-control-section">
        <div className="report-section-heading">
          <span>Document control</span>
          <h2>Assessment record</h2>
        </div>
        <div className="report-control-grid">
          <div><span>Template</span><b>{REPORT_TEMPLATE.name}</b><small>v{studio.templateVersion}</small></div>
          <div><span>Edition</span><b>{edition.label}</b><small>{edition.purpose}</small></div>
          <div><span>Prepared by</span><b>{studio.owner || "TARA engineering team"}</b><small>Updated {dateLabel(studio.updatedAt ?? project.updatedAt)}</small></div>
          <div><span>Reviewed by</span><b>{studio.reviewer || "Pending assignment"}</b><small>{studio.approvalNote || "No approval note recorded"}</small></div>
        </div>
        <div className="report-readiness-strip">
          <div className="report-readiness-score"><b>{readiness.passed}/{readiness.checks.length}</b><span>publication checks passed</span></div>
          <div className="report-readiness-bar"><i style={{ width: `${readiness.checks.length ? readiness.passed / readiness.checks.length * 100 : 0}%` }} /></div>
          <div className="report-readiness-counts">
            <span>{readiness.passed} passed</span>
            <span>{readiness.warnings} advisory</span>
            <span>{readiness.blockers} blocking</span>
          </div>
        </div>
      </section>

      <section className="report-paper-section">
        <div className="report-section-heading">
          <span>01 · Decision context</span>
          <h2>Executive summary</h2>
        </div>
        <div className={`report-narrative ${narrativeAccepted ? "is-ai-reviewed" : ""}`}>
          <p>{narrative}</p>
          <ClaimMarker id="C-001" active={selectedClaimId === "C-001"} onSelect={onSelectClaim} />
          <ClaimMarker id="C-002" active={selectedClaimId === "C-002"} onSelect={onSelectClaim} />
          <ClaimMarker id="C-007" active={selectedClaimId === "C-007"} onSelect={onSelectClaim} />
        </div>
        <div className={`report-risk-summary ${summary.unassessedThreatCount ? "has-unassessed" : ""}`}>
          {summary.unassessedThreatCount > 0 && <div className="report-risk-stat"><span>Needs assessment</span><b>{summary.unassessedThreatCount}</b><small>incomplete scenarios</small></div>}
          {riskCounts.map(({ risk, count }) => (
            <div key={risk} className={`report-risk-stat risk-${risk}`}>
              <span>{RISK_NAMES[risk]}</span>
              <b>{count}</b>
              <small>recorded scenarios</small>
            </div>
          ))}
        </div>
        <div className={`report-decision-callout ${needsTreatment.length || summary.unassessedThreatCount || residualFinding ? "needs-action" : "clear"}`}>
          <div>
            <span>Decision signal</span>
            <b>{decisionSignal}</b>
            {residualFinding && decisionSignal !== residualFinding && <p>{residualFinding}</p>}
            {needsTreatment.length > 0 && partialFinding && <p>{partialFinding}</p>}
          </div>
          <ClaimMarker id="C-002" active={selectedClaimId === "C-002"} onSelect={onSelectClaim} />
        </div>
      </section>

      <section className="report-paper-section">
        <div className="report-section-heading">
          <span>02 · Analysis basis</span>
          <h2>Scope and coverage</h2>
        </div>
        <div className="report-metric-row">
          <div><b>{project.items.length}</b><span>Items</span></div>
          <div><b>{summary.assetCount}</b><span>Assets</span></div>
          <div><b>{summary.threatCount}</b><span>Threat scenarios</span></div>
          <div><b>{summary.attackPathCount}</b><span>Attack paths</span></div>
          <div><b>{project.architecture?.flows.length ?? 0}</b><span>Data flows</span></div>
        </div>
        <div className="report-two-column-copy">
          <div>
            <h3>Item definition</h3>
            {project.items.map((item) => (
              <div className="report-scope-item" key={item.id}>
                <b>{item.name}</b>
                <p>{item.description || "No item description recorded."}</p>
                {item.components.length > 0 && <small>{item.components.join(" · ")}</small>}
              </div>
            ))}
            <ClaimMarker id="C-001" active={selectedClaimId === "C-001"} onSelect={onSelectClaim} />
          </div>
          <div>
            <h3>Architecture basis</h3>
            <p>{project.architecture
              ? `${project.architecture.diagramName ?? "The architecture model"} contains ${project.architecture.elements.length} elements and ${project.architecture.flows.length} recorded interactions across ${new Set(project.architecture.elements.flatMap((element) => element.boundaries)).size} trust zones.`
              : "No architecture model is attached to this assessment."}</p>
            <small>Threat generation pack: {project.architecture?.template ? `${project.architecture.template.name} v${project.architecture.template.version}` : "Not recorded"}</small>
            <ClaimMarker id="C-005" active={selectedClaimId === "C-005"} onSelect={onSelectClaim} />
          </div>
        </div>
        {/* The figure sits under the architecture-basis claim it evidences:
            "contains N elements across N trust zones" is a claim a reader
            should be able to check by looking, not take on trust. Renders
            nothing at all when no model is attached. */}
        <ArchitectureFigure
          architecture={project.architecture}
          caption={`${project.architecture?.diagramName ?? "Architecture"} — data-flow diagram as assessed`}
        />
      </section>

      <section className="report-paper-section report-page-break">
        <div className="report-section-heading">
          <span>03 · Risk posture</span>
          <h2 className="report-risk-heading" tabIndex={-1}>{showSupplier ? "Shared risks and expected treatment" : "Priority threat scenarios"}</h2>
        </div>
        {visibleRisks.length < risks.length && <p>Showing {visibleRisks.length} of {risks.length} scenarios. Fully assessed high and critical scenarios appear first.</p>}
        <table className="report-risk-table">
          <thead><tr><th>Risk</th><th>Asset / threat scenario</th><th>Attack paths</th><th>Controls</th><th>Control coverage</th></tr></thead>
          <tbody>
            {visibleRisks.length ? visibleRisks.map((risk) => (
              <tr key={risk.threatId}>
                <td><RiskBand risk={risk.risk} />{risk.knownPath && <small>{risk.knownPath.label} · Initial {RISK_NAMES[risk.knownPath.risk]} ({risk.knownPath.risk})</small>}</td>
                <td><b>{risk.threatTitle}</b><small>{risk.itemName} / {risk.assetName}</small></td>
                <td>{risk.pathCount}</td>
                <td>{risk.controlCount}{risk.implementedControlCount > 0 && <small>{risk.implementedControlCount} implemented</small>}</td>
                <td><span className={`report-treatment-state ${risk.treatmentState}`}>{risk.treatmentState === "assessment" ? "Needs assessment" : risk.treatmentState === "gap" ? "Gap" : risk.treatmentState === "covered" ? (risk.implementedControlCount > 0 ? "Implemented" : "Proposed") : "Acceptable"}</span></td>
              </tr>
            )) : <tr><td colSpan={5}>No threat scenarios are recorded.</td></tr>}
          </tbody>
        </table>
        <div className="report-table-note">
          <span>Attack feasibility aggregation: {method === "max" ? "maximum of the five recorded metrics" : "average of the five recorded metrics"}.</span>
          <ClaimMarker id="C-003" active={selectedClaimId === "C-003"} onSelect={onSelectClaim} />
          <ClaimMarker id="C-007" active={selectedClaimId === "C-007"} onSelect={onSelectClaim} />
        </div>
        {outstanding.length > 0 && <div>
          <h3>Outstanding assessments</h3>
          <ReportAssessmentList records={outstanding} onOpen={onOpenAssessment} />
        </div>}
        {visibleResiduals.length > 0 && <div>
          <h3 className="report-treatment-heading" tabIndex={-1}>Decisions without residual risk results</h3>
          {visibleResiduals.length < missingResiduals.length && <p>Showing {visibleResiduals.length} of {missingResiduals.length} paths. The Engineering TARA edition lists every recorded decision.</p>}
          <ul className="report-assessment-list">{visibleResiduals.map(row => {
            const source = missingResidualRef(project, row);
            return <li key={row.pathId}>{onOpenTreatment
              ? <button type="button" data-treatment-path={row.pathId} onClick={() => onOpenTreatment(source, row.initialRisk === null ? "assessment" : "treatment")}>{source.label}</button>
              : source.label}</li>;
          })}</ul>
        </div>}
        {/* Always printed, regardless of edition: every risk band on this sheet (this
            table, the priority-risk table, the engineering detail tables) is read
            against this exact matrix and threshold, so a reader needs it in view even
            when the detailed treatment decisions are omitted. */}
        <div className="report-risk-model">
          <div className="report-risk-model-head">
            <h3>Risk model</h3>
            <p>{riskModelSummary(model)}</p>
            <p>Readiness policy: {readinessPolicySummary(readinessPolicyOf(project))}</p>
          </div>
          <table className="report-risk-model-table">
            <thead>
              <tr>
                <th>AF \ Impact</th>
                {[1, 2, 3, 4, 5].map((impact) => <th key={impact}>{impact}</th>)}
              </tr>
            </thead>
            <tbody>
              {model.matrix.map((row, af) => (
                <tr key={af}>
                  <th scope="row">{af + 1}</th>
                  {row.map((cell, impact) => <td key={impact} className={`risk-${cell}`}>{RISK_NAMES[cell]}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {showEngineering && (
        <section className="report-paper-section">
          <div className="report-section-heading">
            <span>04 · Engineering detail</span>
            <h2>Assets, threats and attack paths</h2>
          </div>
          {project.items.flatMap((item) => item.assets.map((asset) => ({ item, asset }))).map(({ item, asset }) => (
            <div className="report-asset-block" key={asset.id}>
              <div className="report-asset-heading">
                <div><span>{item.name}</span><h3>{asset.name}</h3></div>
                <small>{asset.securityProperties.join(" · ") || "No security properties recorded"}</small>
              </div>
              <p>{asset.description || "No asset description recorded."}</p>
              {asset.damageScenarios.length > 0 && (
                <table className="report-detail-table report-damage-table">
                  <thead><tr><th>Ref</th><th>Damage scenario</th><th>S</th><th>F</th><th>O</th><th>P</th><th>Impact</th><th>Rationale</th></tr></thead>
                  <tbody>
                    {asset.damageScenarios.map((damage) => (
                      <tr key={damage.id}>
                        <td><code className="record-ref">{refOf(damage.id) ?? "—"}</code></td>
                        <td><b>{damage.title}</b>{damage.description && <small>{damage.description}</small>}</td>
                        <td>{damage.impact.safety ?? "Unrated"}</td><td>{damage.impact.financial ?? "Unrated"}</td><td>{damage.impact.operational ?? "Unrated"}</td><td>{damage.impact.privacy ?? "Unrated"}</td>
                        <td>{impactValue(damage.impact) ?? "Needs assessment"}</td>
                        <td><Rationale text={damage.impactRationale} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {asset.threatScenarios.map((threat) => {
                // Reads through the registry links only — the per-threat mitigation record
                // this replaced is gone from the type entirely (see controls.ts).
                const linkedControls = controlsOf(project, threat);
                return (
                  <div key={threat.id}>
                    <div className="report-threat-line">
                      <RiskBand risk={threatRisk(asset, threat, method, model)} />
                      <div><b><code className="record-ref">{refOf(threat.id) ?? "—"}</code> {threat.title}</b><span>{threat.attackPaths.length} attack path{threat.attackPaths.length === 1 ? "" : "s"} · {linkedControls.length} control{linkedControls.length === 1 ? "" : "s"} · {linkedControls.filter(({ control }) => isImplemented(control)).length} implemented</span></div>
                      <code>{threat.architectureSource?.ruleId ?? threat.stride}</code>
                    </div>
                    {threat.attackPaths.length > 0 && (
                      <table className="report-detail-table report-path-table">
                        <thead><tr><th>Ref</th><th>Attack path</th><th>Vector</th><th>ET</th><th>SE</th><th>KI</th><th>WO</th><th>EQ</th><th>AF</th><th>Impact</th><th>Risk</th><th>Rationale</th></tr></thead>
                        <tbody>
                          {threat.attackPaths.map((path) => {
                            const risk = attackPathRisk(asset, path, method, model);
                            const f = path.feasibility;
                            return (
                              <tr key={path.id}>
                                <td><code className="record-ref">{refOf(path.id) ?? "—"}</code></td>
                                <td><b>{path.title}</b>{path.description && <small>{path.description}</small>}</td>
                                <td>{path.vector}</td>
                                <td>{f.elapsedTime ?? "—"}</td><td>{f.specialistExpertise ?? "—"}</td><td>{f.knowledge ?? "—"}</td><td>{f.windowOfOpportunity ?? "—"}</td><td>{f.equipment ?? "—"}</td>
                                <td>{risk === null ? "—" : attackFeasibility(f, method)}</td>
                                <td>{reportPathImpact(project, asset, path, risk)}</td>
                                <td>{risk === null ? <span className="report-treatment-state gap">Needs assessment</span> : <RiskBand risk={risk} />}</td>
                                <td><Rationale text={path.feasibilityRationale} /></td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    )}
                    {linkedControls.length > 0 && (
                      <ul className="report-mitigation-list">
                        {linkedControls.map(({ control }) => (
                          <li key={control.id}>
                            <code className="record-ref">{refOf(control.id) ?? "—"}</code> {control.title} — {CONTROL_STATUS_LABELS[control.status]}
                            {control.owner?.trim() && ` · ${control.owner.trim()}`}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
          {project.controls?.length ? (
            <div className="report-controls">
              <h3>Controls</h3>
              <table className="report-risk-table report-controls-table">
                <thead><tr><th>Ref</th><th>Control</th><th>Status</th><th>Owner</th><th>Threats</th><th>Evidence</th></tr></thead>
                <tbody>
                  {project.controls.map((control) => {
                    const threats = usage.get(control.id)?.threatIds.map((id) => refOf(id)).filter(Boolean) ?? [];
                    return (
                      <tr key={control.id}>
                        <td><code className="record-ref">{refOf(control.id) ?? "—"}</code></td>
                        <td>{control.title}</td>
                        <td>{CONTROL_STATUS_LABELS[control.status]}</td>
                        <td>{control.owner?.trim() || "—"}</td>
                        <td>{threats.length ? threats.join(", ") : "Unlinked"}</td>
                        <td>{reportEvidenceLabel(controlEvidenceSummary(project, control.id), studio.audience)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}

          <div className="report-assurance-subhead"><h3 className="report-treatment-heading" tabIndex={-1}>Risk treatment decisions</h3></div>
          <table className="report-treatment-table">
            <thead><tr><th>Threat / attack path</th><th>Initial and residual risk</th><th>Treatment decision</th></tr></thead>
            <tbody>
              {treatmentRows.length ? treatmentRows.map((row) => {
                const intent = row.initialRisk === null ? "assessment" : "treatment";
                const recordLabel = [refOf(row.pathId), row.pathTitle].filter(Boolean).join(" ");
                const decisionAction = row.decisionComplete ? "Review decision" : row.hasDecision ? "Complete decision" : "Record decision";
                const action = intent === "assessment" ? "Open assessment" : decisionAction;
                return <tr key={row.pathId}>
                  <td><b><code className="record-ref">{refOf(row.pathId) ?? "—"}</code> {row.pathTitle}</b><small>{row.threatTitle}</small>
                    {onOpenTreatment && <button type="button" className="report-treatment-source" data-treatment-path={row.pathId}
                      aria-label={`${action} for ${recordLabel}`}
                      onClick={() => onOpenTreatment({ kind: "attackPath", id: row.pathId, label: recordLabel }, intent)}>
                      {action}
                    </button>}
                  </td>
                  <td>
                    <b>{row.initialRisk === null ? "Initial · " : "Initial "}{treatmentInitialRiskLabel(row, true)}</b>
                    <small>Residual · {row.residualRisk === null ? row.residualNote : `${row.residualRisk} · ${RISK_NAMES[row.residualRisk]}`}</small>
                  </td>
                  <td>
                    {row.option ? (
                      <>
                        <b>{TREATMENT_LABELS[row.option]}</b>
                        <div>{row.decisionComplete ? row.rationale : "Decision incomplete · missing rationale"}</div>
                        <small>{row.decidedBy?.trim() ? `Decided by ${row.decidedBy.trim()}` : "Decider not recorded"}</small>
                        <small>{row.decidedAt?.trim() || "Date not recorded"}</small>
                      </>
                    ) : <span className="report-treatment-state gap">Undecided</span>}
                  </td>
                </tr>;
              }) : <tr><td colSpan={3}>{pendingTreatmentNote(summary.threatCount > 0, riskGaps.length > 0) || "No assessed attack paths exceed the acceptable risk threshold."}</td></tr>}
            </tbody>
          </table>
          <div className="report-table-note">
            <span>Paths with initial risk above {model.acceptableMax} require a treatment decision with rationale.</span>
            <ClaimMarker id="C-008" active={selectedClaimId === "C-008"} onSelect={onSelectClaim} />
          </div>
        </section>
      )}

      <section className="report-paper-section">
        <div className="report-section-heading">
          <span>{showEngineering ? "05" : "04"} · Functional safety</span>
          <h2>HARA and cybersecurity interface</h2>
        </div>
        <div className="report-safety-summary">
          <div><b>{safety.eventCount}</b><span>Hazardous events</span></div>
          <div><b>{safety.acceptedCount}</b><span>Accepted ASIL decisions</span></div>
          <div><b>{safety.goalCount}</b><span>Safety goals</span></div>
          <div><b>{safety.linkedCyberDamageCount}</b><span>Linked damage scenarios</span></div>
          <p>{safety.eventCount
            ? `${functionalSafety.standardVersion} revision R${functionalSafety.revision} is ${effectiveSafetyStatus}. Concept readiness is ${safetyGate.score}%. Cybersecurity links record possible causal paths but do not determine ASIL.`
            : "No formal HARA hazardous events are recorded. The functional-safety interface remains unassessed."}</p>
          <ClaimMarker id="C-004" active={selectedClaimId === "C-004"} onSelect={onSelectClaim} />
        </div>
        {safety.eventCount > 0 && (
          <div className="report-safety-table-wrap" role="region" aria-label="Hazardous events and damage evidence" tabIndex={0}>
            <table className="report-safety-table">
              <thead><tr><th>Hazardous event</th><th>S / E / C</th><th>ASIL</th><th>Safety goal</th><th>Decision</th></tr></thead>
              <tbody>
                {functionalSafety.hazardousEvents.slice(0, showEngineering ? undefined : 5).map((event) => {
                  const goal = eventSafetyGoal(project, event);
                  // Null is an unselected rating, not a recorded zero: print "—" for the
                  // rating and "Not rated" for the ASIL, so the QM placeholder an unrated
                  // event carries internally never reads on the sheet as a classification
                  // an engineer made (same rule as the readiness check labels).
                  const rated = classificationRatingsComplete(event.classification);
                  return (
                    <tr key={event.id}>
                      <td><b>{event.title}</b><small>{event.operationalSituation || "Operational situation not recorded"}</small>
                        <small>TARA damage evidence</small>
                        {event.linkedDamageScenarioIds.length ? <ul aria-label="TARA damage evidence">
                          {damageTrace.byEvent.get(event.id)?.map(link => <li key={link.id}>{link.label}</li>)}
                        </ul> : <small>None linked</small>}
                      </td>
                      <td><code>S{event.classification.severity ?? "—"} · E{event.classification.exposure ?? "—"} · C{event.classification.controllability ?? "—"}</code></td>
                      <td>{rated
                        ? <span className={`report-asil-band asil-${effectiveAsil(event).toLowerCase()}`}>{ASIL_META[effectiveAsil(event)].label}</span>
                        : <span className="report-asil-band asil-unrated">Not rated</span>}</td>
                      <td className="report-safety-goal">{goal.label}</td>
                      <td><span className={`report-safety-decision ${event.classification.decision.status}`}>{event.classification.decision.status}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="report-safety-disclaimer">This report preserves analysis inputs, traceability and review decisions. It is not an ISO 26262 certification or a substitute for responsible functional-safety judgement.</p>
      </section>

      {showAssurance && (
        <section className="report-paper-section report-page-break">
          <div className="report-section-heading">
            <span>06 · Assurance</span>
            <h2>Completeness and AI evidence</h2>
          </div>
          <div className="report-assurance-list">
            {readiness.checks.map((check) => (
              <div key={check.id} className={`report-assurance-row ${check.state}`}>
                <span>{check.state === "passed" ? "Pass" : check.state === "warning" ? "Advisory" : "Blocking"}</span>
                <div><b>{check.label}</b><p>{check.detail}</p></div>
              </div>
            ))}
          </div>
          <div className="report-evidence-summary">
            <p>{project.aiEvidence?.length ?? 0} structured AI generation record{project.aiEvidence?.length === 1 ? "" : "s"} are retained with provider, model, context and engineer decisions.</p>
            <ClaimMarker id="C-006" active={selectedClaimId === "C-006"} onSelect={onSelectClaim} />
          </div>
        </section>
      )}

      {assurance && (
        <section className="report-paper-section report-page-break">
          <div className="report-section-heading">
            <span>07 · Assurance case</span>
            <h2>Cybersecurity goals and claims</h2>
          </div>
          <div className="report-evidence-summary">
            <p>{assurance.goals.length} cybersecurity goal{assurance.goals.length === 1 ? "" : "s"} and {assurance.claimCount} cybersecurity claim{assurance.claimCount === 1 ? "" : "s"} are recorded, arguing coverage of the priority threat scenarios in section 03.</p>
            <ClaimMarker id="C-009" active={selectedClaimId === "C-009"} onSelect={onSelectClaim} />
          </div>

          <div className="report-assurance-subhead"><h3>Cybersecurity goals · clause 9.4</h3></div>
          <div className="report-goal-list">
            {assurance.goals.length ? assurance.goals.map((goal) => (
              <div className="report-goal-row" key={goal.id}>
                <div>
                  <b>{goal.statement.trim() || "Untitled goal"} · {goal.id}</b>
                  <small>{goal.trace.summary}{goal.owner ? ` · ${goal.owner}` : ""}</small>
                  {goal.trace.links.length > 0 && <ul aria-label="Linked threat scenarios">
                    {goal.trace.links.map(link => <li key={link.id}>{link.label}</li>)}
                  </ul>}
                </div>
                <div className="report-goal-meta">
                  {goal.cal ? <CalBadge cal={goal.cal} /> : <span className="report-cal-badge is-unset"><small>CAL not set</small></span>}
                  <span className={`report-completeness ${goal.trace.complete ? "is-complete" : ""}`}>{goal.trace.complete ? "Complete" : "Incomplete"}</span>
                </div>
              </div>
            )) : <p className="report-empty-note">No cybersecurity goals are recorded.</p>}
          </div>

          {assurance.sections.map(section => <React.Fragment key={section.title}>
            <div className="report-assurance-subhead"><h3>{section.title}{section.title === "Cybersecurity claims" && " · clause 9.5"}</h3></div>
            <div className="report-claim-list">
              {section.rows.length ? section.rows.map((row, index) => (
                <div className="report-claim-row" key={`${row.claimId}-${index}`}>
                  <div>
                    <b>{row.statement}</b>
                    <small className={row.missingGoal ? "is-severed" : undefined}>
                      {row.linkedGoal ? `Linked goal · ${row.linkedGoal}` : "No linked goal"}
                    </small>
                    <p className="report-claim-rationale"><strong>Rationale</strong> {row.rationale}</p>
                    <small>{row.claimId} · {row.decision}</small>
                  </div>
                  <span className={`report-claim-status ${row.status}`}>{CLAIM_STATUS_LABELS[row.status]}</span>
                </div>
              )) : <p className="report-empty-note">No cybersecurity claims are recorded.</p>}
            </div>
          </React.Fragment>)}

          <div className="report-assurance-subhead"><h3>CAL determination table (ISO/SAE 21434:2021 Annex E)</h3></div>
          <p className="report-cal-note">Cell values follow ISO/SAE 21434:2021 Annex E (informative), Table E.1 example CAL determination, verified against the standard text on 2026-09-08. Rendered directly from the single exported <code>CAL_TABLE</code> constant.</p>
          <table className="report-cal-derivation-table">
            <thead>
              <tr>
                <th>Impact band \ Attack vector</th>
                {Object.values(ATTACK_VECTOR_LABELS).map((label) => <th key={label}>{label}</th>)}
              </tr>
            </thead>
            <tbody>
              {Object.entries(CAL_TABLE).map(([band, row]) => (
                <tr key={band}>
                  <td>{band.charAt(0).toUpperCase()}{band.slice(1)}</td>
                  {(Object.keys(ATTACK_VECTOR_LABELS) as (keyof typeof ATTACK_VECTOR_LABELS)[]).map((vector) => (
                    <td key={vector}>{row[vector]}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <footer className="report-document-footer">
        <span>oxTARA · {edition.short} · R{studio.revision} · Assessment model v{ASSESSMENT_MODEL_VERSION}</span>
        <span>{studio.status === "approved" ? "Approved assessment record" : "Engineering draft — not an approval or certification"}</span>
      </footer>
    </article>
  );
}
