import { Fragment } from "react";
import type { ReportSourceRef } from "../lib/types";
import { ReportAssessmentList } from "./ReportAssessmentList";
import type { ReportReadiness, ReportReadinessCheck } from "../lib/reporting";
import { IconCheck, IconWarning, IconX } from "./icons";
import { Pill } from "./ui";

export function ReportReadinessPanel({ readiness, onInspect, onOpenAssessment }: {
  readiness: ReportReadiness;
  onOpenAssessment: (record: ReportSourceRef) => void;
  onInspect: (check: ReportReadinessCheck) => void;
}) {
  const renderCheck = (check: ReportReadinessCheck) => (
    <button
      type="button"
      key={check.id}
      className={`report-readiness-check report-check-${check.state}`}
      onClick={() => onInspect(check)}
    >
      {check.state === "passed" ? <IconCheck size={13} aria-hidden="true" /> : check.state === "warning" ? <IconWarning size={13} aria-hidden="true" /> : <IconX size={13} aria-hidden="true" />}
      <span><b>{check.id === "review-assignment" ? (check.state === "passed" ? "Edit reviewer" : "Assign reviewer") : check.label}</b><small>{check.detail}</small></span>
    </button>
  );
  return (
    <section className="report-sidebar-section report-readiness-checks" aria-label="Publication checks">
      <div className="report-sidebar-section-title"><span>Before approval</span></div>
      <Pill tone={readiness.blockers ? "danger" : "default"}>
        {readiness.blockers ? `${readiness.blockers} blocking check${readiness.blockers === 1 ? "" : "s"}` : "No blocking checks"}
      </Pill>
      <p className="report-check-help">{readiness.blockers ? "Resolve these before approving. Drafts can still be exported for review." : "Review the notes and evidence before recording approval."}</p>
      {readiness.checks.filter(check => check.state === "blocking").map(check => (
        <Fragment key={check.id}>
          {renderCheck(check)}
          {check.id === "assessment-quality" && check.sourceRefs.length > 1 &&
            <details>
              <summary>Choose an unfinished record ({check.sourceRefs.length})</summary>
              <ReportAssessmentList records={check.sourceRefs} onOpen={onOpenAssessment} />
            </details>}
        </Fragment>
      ))}
      {readiness.warnings > 0 && (
        <details className="report-review-notes">
          <summary>Review notes ({readiness.warnings})</summary>
          {readiness.checks.filter((check) => check.state === "warning").map(renderCheck)}
        </details>
      )}
      <details className="report-passed-checks">
        <summary>Passed checks ({readiness.passed})</summary>
        {readiness.checks.filter((check) => check.state === "passed").map(renderCheck)}
      </details>
    </section>
  );
}
