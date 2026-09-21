import React, { useState } from "react";
import { useApp } from "../../lib/store";
import { pickTextFile } from "../../lib/file-exchange";
import { parseProjectFile } from "../../lib/project-file";
import { applyReviewerDecisions, reviewResponseDiff, type ReviewerDecisionChange } from "../../lib/review-exchange";
import type { FeasibilityMethod, Project } from "../../lib/types";
import type { SearchHit } from "../../lib/search";
import { Button, Pill } from "../ui";
import { IconCheck, IconUpload, IconWarning } from "../icons";

/**
 * The return leg of review-by-file, shown above the baseline comparison in the register's
 * Changes tab: load a returned package, see the reviewer's treatment decisions, adopt the
 * chosen ones in one undo-able edit. The returned file itself never replaces the analysis;
 * a tampered file or a different analysis is refused with a plain sentence.
 */
export function ReviewResponsePanel({ project, method, onOpen }: {
  project: Project; method: FeasibilityMethod; onOpen: (target: SearchHit) => void;
}) {
  const app = useApp();
  const [returned, setReturned] = useState<Project | null>(null);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const diff = returned ? reviewResponseDiff(project, returned) : null;

  const load = async () => {
    setError(null);
    setReturned(null);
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
    setSelected(new Set(comparison.decisions.map((decision) => decision.pathId)));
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
    if (!returned || !selected.size) return;
    const pathIds = [...selected];
    let adopted = 0;
    app.mutateProject((current) => {
      adopted = applyReviewerDecisions(current, returned, pathIds);
    }, "Adopt reviewer decisions");
    app.toast(`Adopted ${adopted} reviewer decision${adopted === 1 ? "" : "s"}`, "success");
    setReturned(null);
    setSelected(new Set());
    void method;
  };

  return (
    <section className="review-response" aria-label="Review response">
      <div className="review-response-head">
        <div>
          <b>Review response</b>
          <p>Load a package a colleague returned with their recorded decisions; adopt the ones you accept. Decisions only — ratings and scope never come from a response file.</p>
        </div>
        <Button variant="ghost" size="sm" icon={<IconUpload size={15} />} onClick={() => void load()}>Load review response…</Button>
      </div>
      {error && <div className="review-response-error" role="alert"><IconWarning size={15} /> {error}</div>}
      {diff && diff.decisions.length > 0 && (
        <>
          <p className="review-response-summary">
            <b>{fileName}</b> — {diff.decisions.length} decision{diff.decisions.length === 1 ? "" : "s"} from the reviewer
            {diff.otherChanges ? ` · ${diff.otherChanges} other assessment record${diff.otherChanges === 1 ? "" : "s"} changed since export (see the comparison below)` : " · no other changes"}.
          </p>
          <div className="review-response-list">
            {diff.decisions.map((decision: ReviewerDecisionChange) => (
              <article className="review-response-row" key={decision.pathId}>
                <label className="review-response-check">
                  <input type="checkbox" checked={selected.has(decision.pathId)} onChange={() => toggle(decision.pathId)} aria-label={`Adopt decision for ${decision.pathTitle}`} />
                  <Pill tone={decision.kind === "added" ? "success" : "warn"}>{decision.kind === "added" ? "New decision" : "Changed"}</Pill>
                </label>
                <div>
                  <b>{decision.ref ? `${decision.ref} ` : ""}{decision.pathTitle}</b>
                  <small>{decision.threatTitle}</small>
                  <p><span>Now:</span> {decision.before ?? "No decision recorded"}</p>
                  <p><span>Reviewer:</span> {decision.after}</p>
                </div>
                <Button variant="ghost" size="sm" onClick={() => onOpen(decision.target)}>Open</Button>
              </article>
            ))}
          </div>
          <div className="review-response-actions">
            <Button variant="primary" size="sm" icon={<IconCheck size={15} />} disabled={!selected.size} onClick={adopt}>
              Adopt {selected.size} decision{selected.size === 1 ? "" : "s"}
            </Button>
          </div>
        </>
      )}
      {diff && diff.decisions.length === 0 && (
        <div className="review-response-empty"><b>No reviewer decisions in this response</b><p>The returned copy records no treatment decisions that differ from this analysis{diff.otherChanges ? `; ${diff.otherChanges} other assessment change${diff.otherChanges === 1 ? "" : "s"} exist` : ""}.</p></div>
      )}
    </section>
  );
}
