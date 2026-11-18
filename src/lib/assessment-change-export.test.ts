import { expect, it } from "vitest";
import { baselineChangesCsv, baselineChangesXlsx } from "./assessment-change-export";
import { compareAssessmentBaseline, filterAssessmentChanges } from "./assessment-changes";
import { comparisonWorksheet } from "./register-import";
import { parseCsv } from "./csv";
import { canonicalJson, sha256 } from "./governance";
import { withRecordRefs } from "./record-refs";
import { readWorkbook } from "./xlsx-reader";
import { makeAsset, makeDamage, makeItem, makeProject } from "./__fixtures__/project";

it("shares all fields of a matching removed record, preserving its checkpoint, identity and filter scope", () => {
  const title = '=Old "display", revision\n2';
  const asset = makeAsset({ damageScenarios: [makeDamage({ id: "retired", title })] });
  const snapshot = withRecordRefs(makeProject({ items: [makeItem({ assets: [asset] })] }));
  const baseline = { id: "checkpoint-1", name: "Initial review", createdBy: "reviewer",
    createdAt: "2026-11-18T08:00:00Z", snapshot, digest: sha256(canonicalJson(snapshot)) };
  const project = structuredClone(snapshot);
  project.items[0].assets[0].damageScenarios = [makeDamage({ id: "replacement", title: "New display" })];
  const { changes } = compareAssessmentBaseline(withRecordRefs(project), baseline);
  const query = snapshot.recordRefs!.byId.retired;
  const matching = filterAssessmentChanges(changes, query, false);
  expect(matching).toHaveLength(1);
  const comparison = { projectName: project.name, baseline, matching, total: changes.length, query, onlyDecisions: false };
  const grids = [parseCsv(baselineChangesCsv(comparison)), readWorkbook(baselineChangesXlsx(comparison))["Baseline changes"]];
  for (const [index, [headers, ...fields]] of grids.entries()) {
    expect(comparisonWorksheet([headers, ...fields])).toEqual({ checkpointId: baseline.id });
    expect(fields).toHaveLength(matching[0].details.length);
    for (const field of fields) {
      const row = Object.fromEntries(headers.map((heading, i) => [String(heading), String(field[i])]));
      expect(row).toMatchObject({ "Record ref": query, "Record ID": "retired", Change: "removed",
        "Checkpoint ID": baseline.id, Search: query, "Matching records": "1", "Total changed records": "2" });
    }
    const titleRow = fields.find(field => field[headers.indexOf("Field")] === "Title")!;
    expect(titleRow[headers.indexOf("Baseline value")]).toBe(index === 0 ? "'" + title : title);
    expect(titleRow[headers.indexOf("Current value")]).toBe("Not recorded");
  }
});
