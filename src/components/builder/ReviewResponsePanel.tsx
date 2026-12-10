import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../../lib/store-context";
import { pickTextFile } from "../../lib/file-exchange";
import { parseProjectFile } from "../../lib/project-file";
import { applyReviewerDecisions, reviewResponseDiff, type ReviewerDecisionChange, type ReviewFollowUp } from "../../lib/review-exchange";
import { RISK_NAMES } from "../../lib/risk-labels";
import type { Project, RiskValue } from "../../lib/types";
import type { SearchHit } from "../../lib/search";
import { Button, Pill } from "../ui";
import { IconCheck, IconUpload, IconWarning } from "../icons";

interface ReviewFile {
  returned: Project;
  name: string;
  selected: Set<string>;
  expanded: Set<string>;
  showFollowUp: boolean;
}

type ReviewFileState = [ReviewFile | null, React.Dispatch<React.SetStateAction<ReviewFile | null>>];
const ReviewFileContext = createContext<ReviewFileState | null>(null);

/** Lives with the open analysis so a source record can be inspected during a file review. */
export function ReviewResponseWorkspace({ children }: { children: React.ReactNode }) {
  const state = useState<ReviewFile | null>(null);
  return <ReviewFileContext.Provider value={state}>{children}</ReviewFileContext.Provider>;
}

function residualLabel(value: RiskValue | null, hasRatings: boolean) {
  if (value === null) return hasRatings ? "Needs assessment" : "Not rated";
  return `${RISK_NAMES[value]} (${value})`;
}

const followUpReasons: Record<ReviewFollowUp["reason"], string> = {
  "missing-local-path": "Path only in the returned copy",
  "missing-returned-path": "Path only in this analysis",
  "missing-rationale": "Returned decision needs a rationale",
  "local-decision-only": "Decision only in this analysis",
};

function DecisionCopy({ copy, label }: { copy: ReviewFollowUp["local"]; label: string }) {
  if (!copy) return null;
  const { target } = copy;
  const attribution = [copy.decidedBy?.trim() && `Decided by ${copy.decidedBy.trim()}`, copy.decidedAt?.trim()].filter(Boolean).join(" · ");
  return <div>
    <b>{label}</b>
    <p>{[target.ref, target.label].filter(Boolean).join(" ")} · {target.context}</p>
    <p>{copy.decision ?? "No decision recorded"}</p>
    {attribution && <small>{attribution}</small>}
  </div>;
}

/** Preview and selectively adopt treatment decisions from a returned project file. */
export function ReviewResponsePanel({ project, onOpen }: {
  project: Project; onOpen: (target: SearchHit) => void;
}) {
  const app = useApp();
  const state = useContext(ReviewFileContext);
  if (!state) throw new Error("Review response requires an open analysis workspace");
  const [file, setFile] = state;
  const returned = file?.returned;
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const diff = useMemo(() => returned ? reviewResponseDiff(project, returned, app.feasibilityMethod) : null, [project, returned, app.feasibilityMethod]);
  const chosen = diff?.decisions.filter((decision) => file?.selected.has(decision.selectionKey)) ?? [];

  const loadRequest = useRef(0);
  useEffect(() => () => { loadRequest.current++; }, []);

  const load = async () => {
    const request = ++loadRequest.current;
    setError(null);
    setLoading(true);
    try {
      const picked = await pickTextFile("oxTARA review response (JSON)", ["json"]);
      if (!picked || request !== loadRequest.current) return;
      const parsed = parseProjectFile(picked.text);
      // A failed load must not leave the previous file's summary under the new error.
      if (!parsed.ok) {
        setFile(null);
        setError(parsed.error);
        return;
      }
      const comparison = reviewResponseDiff(project, parsed.project, app.feasibilityMethod);
      if (comparison.error) {
        setFile(null);
        setError(comparison.error);
        return;
      }
      setFile({
        returned: parsed.project, name: picked.name, expanded: new Set(), showFollowUp: !comparison.decisions.length,
        selected: new Set(comparison.decisions.filter((decision) => !decision.basisChanged && !decision.replacesResidualRatings).map((decision) => decision.selectionKey)),
      });
    } catch {
      if (request === loadRequest.current) {
        setFile(null);
        setError("Could not read the review response. Choose the file again.");
      }
    } finally {
      if (request === loadRequest.current) setLoading(false);
    }
  };

  function setIncluded(field: "selected" | "expanded", key: string, include: boolean) {
    setFile((current) => {
      if (!current || current.returned !== returned || current[field].has(key) === include) return current;
      const next = new Set(current[field]);
      if (include) next.add(key);
      else next.delete(key);
      return { ...current, [field]: next };
    });
  }

  const adopt = () => {
    if (!returned || !chosen.length) return;
    let adopted = 0;
    app.updateProject((current) => {
      if (current !== project) return current;
      const next = structuredClone(current);
      adopted = applyReviewerDecisions(next, returned, chosen.map((decision) => decision.pathId));
      return next;
    }, "Adopt reviewer decisions", project.id);
    if (adopted) app.toast(`Adopted ${adopted} reviewer decision${adopted === 1 ? "" : "s"}`, "success");
    else setError("The analysis changed. Review the current comparison before adopting a decision.");
    setFile((current) => current && { ...current, selected: new Set() });
  };

  return (
    <section className="review-response" aria-label="Review response">
      <div className="review-response-head">
        <div>
          <b>Review response</b>
          <p>Compare a colleague’s returned decisions with this analysis. Adopting a decision copies its rationale and residual ratings.</p>
        </div>
        <Button variant="ghost" size="sm" icon={<IconUpload size={15} />} disabled={loading} onClick={() => void load()}>Load review response…</Button>
      </div>
      {error && <div className="review-response-error" role="alert"><IconWarning size={15} /> {error}</div>}
      {diff && <div className="row row-wrap gap-8"><p className="review-response-summary">
        <b>{file?.name}</b> · {diff.decisions.length} decision{diff.decisions.length === 1 ? "" : "s"} available.
        {diff.otherChanges > 0 && ` Supporting information differs on ${diff.otherChanges} assessment record${diff.otherChanges === 1 ? "" : "s"}.`}
        {diff.incomplete > 0 && ` Missing rationale on ${diff.incomplete} returned decision${diff.incomplete === 1 ? "" : "s"}.`}
        {diff.missingPaths > 0 && ` ${diff.missingPaths} returned decision${diff.missingPaths === 1 ? " has" : "s have"} no matching local path.`}
      </p><Button variant="subtle" size="sm" disabled={loading} onClick={(event) => {
        event.currentTarget.closest("section")?.querySelector<HTMLButtonElement>(".review-response-head button")?.focus();
        setFile(null);
        setError(null);
      }}>Close response</Button></div>}
      {diff && diff.decisions.length > 0 && (
        <>
          {diff.decisions.some(decision => decision.basisChanged) && <p className="review-response-summary">
            Decisions marked “Supporting assessment differs” are unticked because the reviewer’s copy rated the supporting
            assessment differently, so adopting one would apply a decision made against different ratings.
          </p>}
          <div className="review-response-list">
            {diff.decisions.map((decision: ReviewerDecisionChange) => (
              <article className="review-response-row" key={decision.pathId} data-response-path={decision.pathId}>
                <label className="review-response-check">
                  <input type="checkbox" checked={file?.selected.has(decision.selectionKey)} onChange={(event) => setIncluded("selected", decision.selectionKey, event.target.checked)} aria-label={`Adopt decision for ${decision.pathTitle}`} />
                  <Pill tone={decision.kind === "added" ? "success" : "warn"}>{decision.kind === "added" ? "New decision" : "Changed"}</Pill>
                </label>
                <div>
                  <b>{decision.ref ? `${decision.ref} ` : ""}{decision.pathTitle}</b>
                  <small>{decision.threatTitle}</small>
                  {decision.basisChanged && <Pill tone="warn">Supporting assessment differs</Pill>}
                  {decision.replacesResidualRatings && <Pill tone="warn">{decision.residual?.proposedRated ? "Replaces recorded residual ratings" : "Clears recorded residual ratings"}</Pill>}
                  <p><span>Now:</span> {decision.before ?? "No decision recorded"}</p>
                  <p><span>Reviewer:</span> {decision.after}</p>
                  {decision.returnedResidual && <p><span>Residual risk in returned copy</span> · {decision.returnedResidual.risk === null
                    ? decision.returnedResidual.note : residualLabel(decision.returnedResidual.risk, true)}</p>}
                  {decision.residual && <p><span>Residual risk in this analysis</span> · Current {residualLabel(decision.residual.current, decision.residual.currentRated)} · If adopted {residualLabel(decision.residual.proposed, decision.residual.proposedRated)}</p>}
                  <details className="assessment-change-details" open={file?.expanded.has(decision.pathId)}
                    onToggle={(event) => setIncluded("expanded", decision.pathId, event.currentTarget.open)}>
                    <summary>Compare fields</summary>
                    <div className="assessment-change-diff-wrap">
                      <table className="table assessment-change-diff" aria-label={`Differences for ${decision.pathTitle}`}>
                        <thead><tr><th>Field</th><th>Current analysis</th><th>Returned copy</th></tr></thead>
                        <tbody>{decision.details.map((change, index) => <tr key={index}>
                          <th scope="row">{change.group} · {change.field}</th><td>{change.before}</td><td>{change.after}</td>
                        </tr>)}</tbody>
                      </table>
                    </div>
                  </details>
                </div>
                <Button variant="ghost" size="sm" ariaLabel={`Open source record for ${decision.pathTitle}`}
                  onClick={() => onOpen(decision.target)}>Open record</Button>
              </article>
            ))}
          </div>
          <div className="review-response-actions">
            <Button variant="primary" size="sm" icon={<IconCheck size={15} />} disabled={!chosen.length} onClick={adopt}>
              Adopt {chosen.length} decision{chosen.length === 1 ? "" : "s"}
            </Button>
          </div>
        </>
      )}
      {diff && file && diff.followUp.length > 0 && (
        <details className="assessment-change-details review-response-followup" open={file.showFollowUp}
          onToggle={event => {
            const open = event.currentTarget.open;
            setFile(current => current && current.returned === returned && current.showFollowUp !== open
              ? { ...current, showFollowUp: open } : current);
          }}>
          <summary>Other decision differences ({diff.followUp.length})</summary>
          <div className="review-response-list">
            {diff.followUp.map(({ pathId, reason, local, returned: returnedCopy }) => (
              <article className="review-response-row" key={pathId} data-response-path={pathId}>
                <div>
                  <b>{followUpReasons[reason]}</b>
                  <small>Path ID · {pathId}</small>
                  <div className="review-copy-comparison">
                    <DecisionCopy copy={local} label="Current analysis" />
                    <DecisionCopy copy={returnedCopy} label="Returned copy" />
                  </div>
                </div>
                {local && <Button variant="ghost" size="sm" ariaLabel={`Open current record for ${[local.target.ref, local.target.label].filter(Boolean).join(" ")}`}
                  onClick={() => onOpen(local.target)}>Open current record</Button>}
              </article>
            ))}
          </div>
        </details>
      )}
      {diff && !diff.decisions.length && !diff.followUp.length && (
        <div className="review-response-empty"><b>No differing treatment decisions</b></div>
      )}
    </section>
  );
}
