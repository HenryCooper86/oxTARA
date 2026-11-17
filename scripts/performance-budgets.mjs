import assert from "node:assert/strict";

// Broad CI ceilings accommodate shared-runner variance. Tighter local targets
// and before/after measurements are documented separately, with hardware.
export const CORE_BUDGET_MS = {
  parseAndValidate: 200, loadAndSummarize: 600, edit: 350,
  summarize: 300, collectSearch: 150, queryLabel: 200,
  queryContext: 250, queryReference: 150, serialize: 200,
};

function bounded(value, ceiling, label) {
  assert.ok(Number.isFinite(value) && value >= 0 && value <= ceiling, `${label}: ${value}ms exceeds ${ceiling}ms or is invalid`);
}

export function assertCoreBudget(report) {
  assert.deepEqual(report.results.map(row => row.threats), [100, 1000, 5000], "All core workloads must run");
  for (const row of report.results) {
    assert.ok(row.utf8Bytes > 0 && row.searchableRecords > row.threats, "Fixture must contain linked records");
    for (const [operation, ceiling] of Object.entries(CORE_BUDGET_MS)) {
      const measurement = row.measurements[operation];
      assert.ok(measurement?.samples >= 7, `${operation} needs seven timed samples`);
      bounded(measurement.medianMs, ceiling, `${row.threats} threats / ${operation}`);
      assert.ok(Number.isFinite(measurement.p95Ms) && measurement.p95Ms >= measurement.medianMs, `${operation} has invalid p95`);
    }
  }
}

export function assertBrowserBudget(report) {
  assert.deepEqual(report.provider.map(row => row.threats), [100, 1000], "Both browser persistence workloads must run");
  assert.deepEqual(report.search.map(row => row.threats), [100, 1000, 5000], "All search workloads must run");
  for (const row of report.provider) {
    for (const operation of ["mountMs", "importAndRenderMs", "saveMs", "reopenMs"]) bounded(row[operation], 1500, `${row.threats} / ${operation}`);
    assert.equal(row.editMs.length, 5, "Five edits must be measured");
    row.editMs.forEach(value => bounded(value, 500, `${row.threats} / edit`));
  }
  for (const row of report.search) {
    bounded(row.openMs, 500, `${row.threats} / search open`);
    bounded(row.queryMs, 500, `${row.threats} / search query`);
    assert.ok(row.initialOptions > 0 && row.initialOptions <= 200, "Initial DOM option count must be bounded");
    assert.ok(row.matchedOptions > 0 && row.matchedOptions <= 200, "Filtered DOM option count must be bounded");
  }
}
