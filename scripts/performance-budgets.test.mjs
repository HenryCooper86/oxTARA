import assert from "node:assert/strict";
import { test } from "node:test";
import { CORE_BUDGET_MS, assertBrowserBudget, assertCoreBudget } from "./performance-budgets.mjs";

const core = () => ({ results: [100, 1000, 5000].map(threats => ({ threats, utf8Bytes: threats * 2000, searchableRecords: threats * 4, measurements: Object.fromEntries(Object.keys(CORE_BUDGET_MS).map(key => [key, { medianMs: 10, p95Ms: 20, samples: 7 }])) })) });
const browser = () => ({
  provider: [100, 1000].map(threats => ({ threats, mountMs: 10, importAndRenderMs: 10, saveMs: 10, reopenMs: 10, editMs: [10, 10, 10, 10, 10] })),
  search: [100, 1000, 5000].map(threats => ({ threats, openMs: 10, queryMs: 10, initialOptions: 200, matchedOptions: 100 })),
});

test("complete, bounded measurements pass", () => { assertCoreBudget(core()); assertBrowserBudget(browser()); });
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
  const report = browser(); report.search[2].queryMs = 501;
  assert.throws(() => assertBrowserBudget(report));
});
test("insufficient samples and unbounded result rendering fail", () => {
  const report = core(); report.results[2].measurements.edit.samples = 1;
  assert.throws(() => assertCoreBudget(report));
  const rendered = browser(); rendered.search[2].initialOptions = 22549;
  assert.throws(() => assertBrowserBudget(rendered));
});
