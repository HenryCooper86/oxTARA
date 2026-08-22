import React from "react";
import { IconTaraMark } from "./icons";
import { RISK_NAMES, summarizeProject, threatRisk } from "../lib/engine";
import {
  REPORT_EDITIONS,
  REPORT_TEMPLATE,
  type PriorityRiskRow,
  type ReportClaim,
  type ReportReadiness,
} from "../lib/reporting";
import type { FeasibilityMethod, Project, ReportStudioState, RiskValue } from "../lib/types";
import {
  ASIL_META,
  effectiveAsil,
  findSafetyGoal,
  functionalSafetyState,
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

function RiskBand({ risk }: { risk: RiskValue }) {
  return <span className={`report-risk-band risk-${risk}`}>{RISK_NAMES[risk]}</span>;
}

export function ReportDocument({
  project,
  method,
  studio,
  readiness,
  claims,
  risks,
  narrative,
  selectedClaimId,
  onSelectClaim,
}: {
  project: Project;
  method: FeasibilityMethod;
  studio: ReportStudioState;
  readiness: ReportReadiness;
  claims: ReportClaim[];
  risks: PriorityRiskRow[];
  narrative: string;
  selectedClaimId: string;
  onSelectClaim: (id: string) => void;
}) {
  const summary = summarizeProject(project);
  const edition = REPORT_EDITIONS[studio.audience];
  const priority = risks.filter((risk) => risk.risk >= 4);
  const riskCounts = ([5, 4, 3, 2, 1] as RiskValue[]).map((risk) => ({ risk, count: summary.riskCounts[risk] ?? 0 }));
  const visibleRisks = studio.audience === "executive" ? risks.slice(0, 5) : risks;
  const showEngineering = studio.audience === "engineering" || studio.audience === "audit";
  const showAssurance = studio.audience === "audit";
  const showSupplier = studio.audience === "supplier";
  const functionalSafety = functionalSafetyState(project);
  const safety = safetySummary(project);
  const safetyGate = safetyReadiness(project);

  return (
    <article className="report-document report-print-root" aria-label={`${edition.label} report preview`}>
      <header className="report-cover">
        <div className="report-cover-brand">
          <span className="report-cover-mark"><IconTaraMark size={18} /></span>
          <div><b>TARA</b><span>Cybersecurity engineering</span></div>
        </div>
        <div className={`report-document-status status-${studio.status}`}>
          {studio.status === "inReview" ? "In review" : studio.status}
        </div>
        <div className="report-cover-copy">
          <span>{edition.label}</span>
          <h1>{project.name}</h1>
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
          <div className="report-readiness-score"><b>{readiness.score}%</b><span>report readiness</span></div>
          <div className="report-readiness-bar"><i style={{ width: `${readiness.score}%` }} /></div>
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
        <div className={`report-narrative ${studio.narrative?.decision.status === "accepted" ? "is-ai-reviewed" : ""}`}>
          <p>{narrative}</p>
          <ClaimMarker id="C-001" active={selectedClaimId === "C-001"} onSelect={onSelectClaim} />
          <ClaimMarker id="C-002" active={selectedClaimId === "C-002"} onSelect={onSelectClaim} />
          <ClaimMarker id="C-007" active={selectedClaimId === "C-007"} onSelect={onSelectClaim} />
        </div>
        <div className="report-risk-summary">
          {riskCounts.map(({ risk, count }) => (
            <div key={risk} className={`report-risk-stat risk-${risk}`}>
              <span>{RISK_NAMES[risk]}</span>
              <b>{count}</b>
              <small>recorded scenarios</small>
            </div>
          ))}
        </div>
        <div className={`report-decision-callout ${priority.length ? "needs-action" : "clear"}`}>
          <div>
            <span>Decision signal</span>
            <b>{priority.length ? `${priority.length} priority risk${priority.length === 1 ? " requires" : "s require"} treatment review` : "No high or critical scenarios recorded"}</b>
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
      </section>

      <section className="report-paper-section report-page-break">
        <div className="report-section-heading">
          <span>03 · Risk posture</span>
          <h2>{showSupplier ? "Shared risks and expected treatment" : "Priority threat scenarios"}</h2>
        </div>
        <table className="report-risk-table">
          <thead><tr><th>Risk</th><th>Asset / threat scenario</th><th>Attack paths</th><th>Mitigations</th><th>Treatment</th></tr></thead>
          <tbody>
            {visibleRisks.length ? visibleRisks.map((risk) => (
              <tr key={risk.threatId}>
                <td><RiskBand risk={risk.risk} /></td>
                <td><b>{risk.threatTitle}</b><small>{risk.itemName} / {risk.assetName}</small></td>
                <td>{risk.pathCount}</td>
                <td>{risk.mitigationCount}</td>
                <td><span className={`report-treatment-state ${risk.treatmentState}`}>{risk.treatmentState === "gap" ? "Gap" : risk.treatmentState === "covered" ? "Proposed" : "Acceptable"}</span></td>
              </tr>
            )) : <tr><td colSpan={5}>No threat scenarios are recorded.</td></tr>}
          </tbody>
        </table>
        <div className="report-table-note">
          <span>Attack feasibility aggregation: {method === "max" ? "maximum of the five recorded metrics" : "average of the five recorded metrics"}.</span>
          <ClaimMarker id="C-003" active={selectedClaimId === "C-003"} onSelect={onSelectClaim} />
          <ClaimMarker id="C-007" active={selectedClaimId === "C-007"} onSelect={onSelectClaim} />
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
              {asset.threatScenarios.map((threat) => (
                <div className="report-threat-line" key={threat.id}>
                  <RiskBand risk={threatRisk(asset, threat)} />
                  <div><b>{threat.title}</b><span>{threat.attackPaths.length} attack path{threat.attackPaths.length === 1 ? "" : "s"} · {threat.mitigations.length} mitigation{threat.mitigations.length === 1 ? "" : "s"}</span></div>
                  <code>{threat.architectureSource?.ruleId ?? threat.stride}</code>
                </div>
              ))}
            </div>
          ))}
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
          <div><b>{safety.linkedCyberDamageCount}</b><span>Cyber damage links</span></div>
          <p>{safety.eventCount
            ? `${functionalSafety.standardVersion} revision R${functionalSafety.revision} is ${functionalSafety.status === "inReview" ? "in review" : functionalSafety.status}. Concept readiness is ${safetyGate.score}%. Cybersecurity links record possible causal paths but do not determine ASIL.`
            : "No formal HARA hazardous events are recorded. The functional-safety interface remains unassessed."}</p>
          <ClaimMarker id="C-004" active={selectedClaimId === "C-004"} onSelect={onSelectClaim} />
        </div>
        {safety.eventCount > 0 && (
          <table className="report-safety-table">
            <thead><tr><th>Hazardous event</th><th>S / E / C</th><th>ASIL</th><th>Safety goal</th><th>Decision</th></tr></thead>
            <tbody>
              {functionalSafety.hazardousEvents.slice(0, showEngineering ? undefined : 5).map((event) => {
                const goal = findSafetyGoal(project, event.safetyGoalId);
                return (
                  <tr key={event.id}>
                    <td><b>{event.title}</b><small>{event.operationalSituation || "Operational situation not recorded"}</small></td>
                    <td><code>S{event.classification.severity} · E{event.classification.exposure} · C{event.classification.controllability}</code></td>
                    <td><span className={`report-asil-band asil-${effectiveAsil(event).toLowerCase()}`}>{ASIL_META[effectiveAsil(event)].label}</span></td>
                    <td>{goal ? <><b>{goal.title}</b><small>{ASIL_META[goal.asil].label}</small></> : <small>{effectiveAsil(event) === "QM" ? "Not required" : "Missing"}</small>}</td>
                    <td><span className={`report-safety-decision ${event.classification.decision.status}`}>{event.classification.decision.status}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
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

      <footer className="report-document-footer">
        <span>TARA · {edition.short} · R{studio.revision}</span>
        <span>{studio.status === "approved" ? "Approved assessment record" : "Engineering draft — not an approval or certification"}</span>
      </footer>
    </article>
  );
}
