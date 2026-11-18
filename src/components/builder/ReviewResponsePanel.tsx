import React, { useMemo, useState } from "react";
import { useApp } from "../../lib/store";
import { pickTextFile } from "../../lib/file-exchange";
import { parseProjectFile } from "../../lib/project-file";
import { applyReviewerDecisions, reviewResponseDiff, type ReviewerDecisionChange } from "../../lib/review-exchange";
import type { Project } from "../../lib/types";
import type { SearchHit } from "../../lib/search";
import { Button, Pill } from "../ui";
import { IconCheck, IconUpload, IconWarning } from "../icons";

/** Preview and selectively adopt treatment decisions from a returned project file. */
export function ReviewResponsePanel({ project, onOpen }: {
  project: Project; onOpen: (target: SearchHit) => void;
}) {
  const app = useApp();
  const [returned, setReturned] = useState<Project | null>(null);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const diff = useMemo(() => returned ? reviewResponseDiff(project, returned) : null, [project, returned]);
  const chosen = diff?.decisions.filter((decision) => selected.has(decision.selectionKey)) ?? [];

  const load = async () => {
    setError(null);
    setLoading(true);
    try {
      const picked = await pickTextFile("oxTARA review response (JSON)", ["json"]);
      if (!picked) return;
      const parsed = parseProjectFile(picked.text);
      if (!parsed.ok) {
        setError(parsed.error);
        return;
      }
      const comparison = reviewResponseDiff(project, parsed.project);
      if (comparison.error) {
        setError(comparison.error);
        return;
      }
      setReturned(parsed.project);
      setFileName(picked.name);
      setSelected(new Set(comparison.decisions.filter((decision) => !decision.basisChanged).map((decision) => decision.selectionKey)));
    } catch {
      setError("Could not read the review response. Choose the file again.");
    } finally {
      setLoading(false);
    }
  };

  const toggle = (pathId: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(pathId)) next.delete(pathId);
      else next.add(pathId);
      return next;
    });
  };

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
    setSelected(new Set());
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
      {diff && <p className="review-response-summary">
        <b>{fileName}</b> · {diff.decisions.length} decision{diff.decisions.length === 1 ? "" : "s"} available.
        {diff.otherChanges > 0 && ` Supporting information differs on ${diff.otherChanges} assessment record${diff.otherChanges === 1 ? "" : "s"}.`}
        {diff.incomplete > 0 && ` Missing rationale on ${diff.incomplete} returned decision(s).`}
        {diff.missingPaths > 0 && ` Decisions on paths missing from this analysis: ${diff.missingPaths}.`}
      </p>}
      {diff && diff.decisions.length > 0 && (
        <>
          <div className="review-response-list">
            {diff.decisions.map((decision: ReviewerDecisionChange) => (
              <article className="review-response-row" key={decision.pathId}>
                <label className="review-response-check">
                  <input type="checkbox" checked={selected.has(decision.selectionKey)} onChange={() => toggle(decision.selectionKey)} aria-label={`Adopt decision for ${decision.pathTitle}`} />
                  <Pill tone={decision.kind === "added" ? "success" : "warn"}>{decision.kind === "added" ? "New decision" : "Changed"}</Pill>
                </label>
                <div>
                  <b>{decision.ref ? `${decision.ref} ` : ""}{decision.pathTitle}</b>
                  <small>{decision.threatTitle}</small>
                  {decision.basisChanged && <Pill tone="warn">Supporting assessment differs</Pill>}
                  <p><span>Now:</span> {decision.before ?? "No decision recorded"}</p>
                  <p><span>Reviewer:</span> {decision.after}</p>
                  <details className="assessment-change-details">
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
                <Button variant="ghost" size="sm" onClick={() => onOpen(decision.target)}>Open</Button>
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
      {diff && diff.decisions.length === 0 && (
        <div className="review-response-empty"><b>No decisions to adopt</b></div>
      )}
    </section>
  );
}
