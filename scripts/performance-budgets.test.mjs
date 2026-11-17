import assert from "node:assert/strict";
import { test } from "node:test";
import { CORE_BUDGET_MS, assertBrowserBudget, assertCoreBudget, summarizeBrowserReport } from "./performance-budgets.mjs";

const core = () => ({ results: [100, 1000, 5000].map(threats => ({ threats, utf8Bytes: threats * 2000, searchableRecords: threats * 4, measurements: Object.fromEntries(Object.keys(CORE_BUDGET_MS).map(key => [key, { medianMs: 10, p95Ms: 20, samples: 7 }])) })) });
const singleRun = () => ({
  provider: [100, 1000].map(threats => ({ threats, mountMs: 10, importAndRenderMs: 10, saveMs: 10, reopenMs: 10, editMs: [10, 10, 10, 10, 10] })),
  search: [100, 1000, 5000].map(threats => ({ threats, openMs: 10, queryMs: 10, initialOptions: 200, matchedOptions: 100 })),
});

const rawBrowser = () => ({
  sampling: { warmupRuns: 1, measuredRuns: 20 },
  provider: [100, 1000].map(threats => ({ threats, trials: Array.from({ length: 20 }, () => ({ mountMs: 10, importAndRenderMs: 10, saveMs: 10, reopenMs: 10, editMs: [10, 10, 10, 10, 10] })) })),
  search: [100, 1000, 5000].map(threats => ({ threats, trials: Array.from({ length: 20 }, () => ({ openMs: 10, queryMs: 10, initialOptions: 200, matchedOptions: 100 })) })),
});
const browser = () => summarizeBrowserReport(rawBrowser());

test("complete, bounded measurements pass", () => { assertCoreBudget(core()); assertBrowserBudget(browser()); });
test("single-run browser observations cannot establish a percentile budget", () => {
  assert.throws(() => assertBrowserBudget(singleRun()), /sampling|trials|samples/i);
});
test("missing workloads or measurements cannot pass", () => {
  const incomplete = core(); incomplete.results.pop(); assert.throws(() => assertCoreBudget(incomplete));
  const missing = core(); delete missing.results[0].measurements.edit; assert.throws(() => assertCoreBudget(missing));
  const empty = browser(); empty.provider = []; assert.throws(() => assertBrowserBudget(empty));
});
test("invalid and over-budget timings fail", () => {
  for (const value of [NaN, Infinity, -1, CORE_BUDGET_MS.edit + 1]) {
    const report = core(); report.results[0].measurements.edit.medianMs = value;
    assert.throws(() => assertCoreBudget(report));
  }
  const report = browser(); report.search[2].trials.forEach(trial => { trial.queryMs = 501; });
  assert.throws(() => assertBrowserBudget(report));
});
test("insufficient samples and unbounded result rendering fail", () => {
  const report = core(); report.results[2].measurements.edit.samples = 1;
  assert.throws(() => assertCoreBudget(report));
  const rendered = browser(); rendered.search[2].trials[19].initialOptions = 22549;
  assert.throws(() => assertBrowserBudget(rendered));
});

test("browser summaries retain raw trials and use nearest-rank p95", () => {
  const raw = rawBrowser();
  raw.search[2].trials.forEach((trial, i) => { trial.queryMs = 20 - i; });
  const report = summarizeBrowserReport(raw);
  assert.deepEqual(report.search[2].measurements.queryMs, { samples: 20, medianMs: 10.5, p95Ms: 19, maxMs: 20 });
  assert.deepEqual(report.provider[0].measurements.editMs, { samples: 100, medianMs: 10, p95Ms: 10, maxMs: 10 });
  assert.deepEqual(report.search[2].trials, raw.search[2].trials);
  assertBrowserBudget(report);
});

test("browser tail regressions fail even with a fast median", () => {
  const raw = rawBrowser();
  raw.search[2].trials[18].queryMs = 501;
  raw.search[2].trials[19].queryMs = 600;
  const report = summarizeBrowserReport(raw);
  assert.equal(report.search[2].measurements.queryMs.medianMs, 10);
  assert.throws(() => assertBrowserBudget(report), /p95/);
});

test("incomplete trials, edit batches, and sampling metadata fail", () => {
  for (const mutate of [
    r => { r.provider[0].trials.pop(); },
    r => { r.search[2].trials.pop(); },
    r => { r.provider[1].trials[19].editMs.pop(); },
    r => { r.sampling.warmupRuns = 0; },
    r => { r.sampling.measuredRuns = 1; },
  ]) {
    const report = browser(); mutate(report);
    assert.throws(() => assertBrowserBudget(report));
  }
});

test("invalid raw samples and misleading summaries cannot pass", () => {
  for (const value of [NaN, Infinity, -1, null, '10']) {
    const report = browser(); report.search[2].trials[19].queryMs = value;
    assert.throws(() => assertBrowserBudget(report));
  }
  const report = browser(); report.provider[0].measurements.saveMs.p95Ms = 0;
  assert.throws(() => assertBrowserBudget(report), /summary/);
});

test("array-shaped scalar timings cannot drop or add observations", () => {
  for (const value of [[], [10], [10, 10]]) {
    const raw = rawBrowser(); raw.search[2].trials[19].queryMs = value;
    assert.throws(() => summarizeBrowserReport(raw), /timing/i);
  }
  const raw = rawBrowser(); raw.provider[0].trials[0].editMs = { length: 5 };
  assert.throws(() => summarizeBrowserReport(raw), /edits/i);
});
