import type { AssessmentChange } from "./assessment-changes";
import { csvCell } from "./risk-register";
import type { ProjectBaseline } from "./types";
import { buildXlsx } from "./xlsx";

interface ComparisonExport {
  projectName: string;
  baseline: ProjectBaseline;
  matching: AssessmentChange[];
  total: number;
  query: string;
  onlyDecisions: boolean;
}

const columns = [
  { header: "Record ref" }, { header: "Record", wrap: true }, { header: "Context", wrap: true },
  { header: "Change" }, { header: "Decision flagged for review" }, { header: "Group" }, { header: "Field" },
  { header: "Baseline value", wrap: true }, { header: "Current value", wrap: true },
  { header: "Project" }, { header: "Checkpoint" }, { header: "Checkpoint ID" }, { header: "Checkpoint created" },
  { header: "Matching records" }, { header: "Total changed records" }, { header: "Search" },
  { header: "Decisions to revisit only" }, { header: "Record ID" },
];

function changeRows({ projectName, baseline, matching, total, query, onlyDecisions }: ComparisonExport) {
  return matching.flatMap(change => {
    const record = [change.ref ?? "", change.label, change.context, change.state, change.decisionNeedsReview ? "Yes" : "No"];
    const scope = [projectName, baseline.name, baseline.id, baseline.createdAt, matching.length, total,
      query.trim(), onlyDecisions ? "Yes" : "No", change.recordId];
    if (!change.details.length) return [[...record, change.fields.join(", "), "", "", "", ...scope]];
    return change.details.map(detail => [...record, detail.group, detail.field, detail.before, detail.after, ...scope]);
  });
}

export function baselineChangesCsv(comparison: ComparisonExport): string {
  return [columns.map(column => column.header), ...changeRows(comparison)]
    .map(row => row.map(csvCell).join(",")).join("\r\n");
}

export function baselineChangesXlsx(comparison: ComparisonExport): Uint8Array {
  return buildXlsx([{ name: "Baseline changes", columns, rows: changeRows(comparison) }]);
}
