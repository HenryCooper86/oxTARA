import { Fragment } from "react";
import type { ReportSourceRef } from "../lib/types";
import { ReportAssessmentList } from "./ReportAssessmentList";
import { reportChecklist, type ReportReadiness, type ReportReadinessCheck } from "../lib/reporting";
import { IconCheck, IconWarning, IconX } from "./icons";
import { Pill } from "./ui";

export function ReportReadinessPanel({ readiness, onInspect, onOpenAssessment }: {
  readiness: ReportReadiness;
  onOpenAssessment: (record: ReportSourceRef) => void;
  onInspect: (check: ReportReadinessCheck) => void;
}) {
  const renderCheck = (check: ReportReadinessCheck) => (
    <Fragment key={check.id}>
      <button
        type="button"
        data-report-check={check.id}
        className={`report-readiness-check report-check-${check.state}`}
        onClick={() => onInspect(check)}
      >
        {check.state === "passed" ? <IconCheck size={13} aria-hidden="true" /> : check.state === "warning" ? <IconWarning size={13} aria-hidden="true" /> : <IconX size={13} aria-hidden="true" />}
        <span><b>{check.id === "review-assignment" ? (check.state === "passed" ? "Edit reviewer" : "Assign reviewer") : check.label}</b><small>{check.detail}</small></span>
        <em className="report-check-action">{check.state === "blocking" ? "Fix" : "Open"}</em>
      </button>
      {check.id === "assessment-quality" && check.sourceRefs.length > 1 &&
        <details>
          <summary>Choose an unfinished record ({check.sourceRefs.length})</summary>
          <ReportAssessmentList records={check.sourceRefs} onOpen={onOpenAssessment} />
        </details>}
    </Fragment>
  );
  const list = reportChecklist(readiness);
  const group = (checks: ReportReadinessCheck[]) => <ul className="report-checklist">{checks.map(check => <li key={check.id}>{renderCheck(check)}</li>)}</ul>;
  return (
    <section className="report-sidebar-section report-readiness-checks" aria-labelledby="report-whats-left-title">
      <div className="report-sidebar-section-title"><span id="report-whats-left-title">What's left before approval</span></div>
      <Pill tone={readiness.blockers ? "danger" : "default"}>
        {readiness.blockers ? `${readiness.blockers} blocking check${readiness.blockers === 1 ? "" : "s"}` : "No blocking checks"}
      </Pill>
      <p className="report-check-help" role="status">{list.progress}</p>
      <p className="report-check-help">{readiness.blockers ? "Resolve these before approving. Drafts can still be exported for review." : "Review the notes and evidence before recording approval."}</p>
      {list.blocking.length > 0 && <><h3 className="report-checklist-heading">Blocking ({list.blocking.length})</h3>{group(list.blocking)}</>}
      {list.advisory.length > 0 && <><h3 className="report-checklist-heading">Advisory ({list.advisory.length})</h3>{group(list.advisory)}</>}
      {list.done.length > 0 && (
        <details className="report-passed-checks">
          <summary>Done ({list.done.length})</summary>
          {group(list.done)}
        </details>
      )}
    </section>
  );
}
