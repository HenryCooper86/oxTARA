import type { ReportSourceRef } from "../lib/types";

export function ReportAssessmentList({ records, onOpen }: {
  records: ReportSourceRef[];
  onOpen?: (record: ReportSourceRef) => void;
}) {
  return (
    <ul className="report-assessment-list">
      {records.map(record => (
        <li key={record.id}>
          {onOpen ? <button type="button" onClick={() => onOpen(record)}>{record.label}</button> : record.label}
        </li>
      ))}
    </ul>
  );
}
