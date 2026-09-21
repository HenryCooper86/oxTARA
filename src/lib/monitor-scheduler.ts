// oxTARA — which assurance monitors are due: the pure half of automatic monitor runs.
// A monitor is due when it is active, its cadence is a real interval (daily/weekly — manual
// is never due), and its latest sealed run completed longer ago than that interval (or it
// has never run). Everything else — permission, the sealed run itself, the toast — lives in
// the store wiring and continuous-operations, so this module stays a pure question with a
// testable answer.
import type { AssuranceMonitor, ContinuousAssuranceState } from "./types";

export const CADENCE_MS: Record<"daily" | "weekly", number> = {
  daily: 24 * 60 * 60 * 1000,
  weekly: 7 * 24 * 60 * 60 * 1000,
};

/** Active daily/weekly monitors whose cadence has elapsed, and any that have never run
 *  (a monitor the engineer just created has never produced a receipt — it runs on the next
 *  cycle, not a full cadence later). Manual and paused monitors are never due. */
export function dueAssuranceMonitors(state: ContinuousAssuranceState, nowIso: string): AssuranceMonitor[] {
  const now = Date.parse(nowIso);
  if (!Number.isFinite(now)) return [];
  const latestRun = new Map<string, string>();
  for (const run of state.monitorRuns) latestRun.set(run.monitorId, run.completedAt);
  return state.monitors.filter((monitor) => {
    if (monitor.status !== "active") return false;
    const interval = CADENCE_MS[monitor.cadence as "daily" | "weekly"];
    if (!interval) return false;
    const last = latestRun.get(monitor.id);
    if (!last) return true;
    const elapsed = now - Date.parse(last);
    return Number.isFinite(elapsed) && elapsed >= interval;
  });
}
