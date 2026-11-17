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

export const BROWSER_SAMPLING = { warmupRuns: 1, measuredRuns: 20 };

function summarize(values) {
  assert.ok(values.length > 0 && values.every(value => Number.isFinite(value) && value >= 0), "Raw timing samples must be finite nonnegative numbers");
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return {
    samples: sorted.length,
    medianMs: sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2,
    p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1],
    maxMs: sorted[sorted.length - 1],
  };
}

export function summarizeBrowserReport(report) {
  assert.deepEqual(report.sampling, BROWSER_SAMPLING, "Browser sampling requires one warm-up and twenty measured runs");
  assert.deepEqual(report.provider.map(row => row.threats), [100, 1000], "Both browser persistence workloads must run");
  assert.deepEqual(report.search.map(row => row.threats), [100, 1000, 5000], "All search workloads must run");
  const rows = (source, operations, provider) => source.map(row => {
    assert.equal(row.trials?.length, BROWSER_SAMPLING.measuredRuns, "Each workload needs twenty measured trials");
    for (const trial of row.trials) {
      if (provider) assert.ok(Array.isArray(trial.editMs) && trial.editMs.length === 5, "Five edits must be measured in an array in every trial");
      else for (const key of ["initialOptions", "matchedOptions"]) {
        assert.ok(Number.isInteger(trial[key]) && trial[key] > 0 && trial[key] <= 200, `${key}: DOM option count must be bounded in every trial`);
      }
    }
    const measurements = Object.fromEntries(operations.map(operation => {
      const values = [];
      for (const trial of row.trials) {
        const samples = operation === "editMs" ? trial.editMs : [trial[operation]];
        for (const value of samples) {
          assert.ok(Number.isFinite(value) && value >= 0, `${operation}: Each timing must be a finite nonnegative number`);
          values.push(value);
        }
      }
      return [operation, summarize(values)];
    }));
    return { ...row, measurements };
  });
  return {
    ...report,
    provider: rows(report.provider, ["mountMs", "importAndRenderMs", "editMs", "saveMs", "reopenMs"], true),
    search: rows(report.search, ["openMs", "queryMs"], false),
  };
}

export function assertBrowserBudget(report) {
  const calculated = summarizeBrowserReport(report);
  for (const group of ["provider", "search"]) {
    calculated[group].forEach((row, index) => {
      assert.deepEqual(report[group][index].measurements, row.measurements, "Reported summary must match raw trials");
      for (const [operation, measurement] of Object.entries(row.measurements)) {
        const ceiling = group === "search" || operation === "editMs" ? 500 : 1500;
        bounded(measurement.p95Ms, ceiling, `${row.threats} / ${operation} p95`);
      }
    });
  }
}
