import { describe, expect, it } from "vitest";
import { makeAsset, makeItem, makeProject, makeThreat } from "./__fixtures__/project";
import { continuousAssuranceStateOf, ensureProjectContinuousAssurance } from "./continuous-assurance";
import { addGovernanceMember, ensureProjectGovernance } from "./governance";
import { createAssuranceMonitor, runAssuranceMonitor } from "./continuous-operations";
import { dueAssuranceMonitors } from "./monitor-scheduler";

const T0 = "2026-09-01T08:00:00Z";

function projectWithMonitor(cadence: "manual" | "daily" | "weekly", status: "active" | "paused" = "active") {
  let project = ensureProjectGovernance(makeProject({
    items: [makeItem({ assets: [makeAsset({ threatScenarios: [makeThreat()] })] })],
  }), T0, "gaudit-genesis");
  project = addGovernanceMember(project, { name: "Ava Owner", role: "owner" }, undefined, T0, "owner", "gaudit-owner");
  project = ensureProjectContinuousAssurance(project, T0, "caudit-genesis");
  project = createAssuranceMonitor(project, { name: "Exposure", kind: "vulnerabilityExposure", cadence }, "owner", T0, "monitor-1", "caudit-monitor");
  if (status === "paused") {
    project = { ...project, continuousAssurance: { ...project.continuousAssurance!, monitors: project.continuousAssurance!.monitors.map((monitor) => ({ ...monitor, status: "paused" as const })) } };
  }
  return project;
}

describe("dueAssuranceMonitors", () => {
  it("marks a never-run daily monitor due immediately and a just-run one not due", () => {
    // The monitor was created moments ago (T0 is "now"); never having produced a receipt
    // makes it due on the very next cycle, not a full cadence later.
    const neverRun = projectWithMonitor("daily");
    expect(dueAssuranceMonitors(continuousAssuranceStateOf(neverRun), "2026-09-01T08:00:05Z")).toHaveLength(1);
    let justRan = projectWithMonitor("daily");
    justRan = runAssuranceMonitor(justRan, "monitor-1", "owner", "2026-09-22T08:00:00Z", "run-1", "caudit-run", []);
    expect(dueAssuranceMonitors(continuousAssuranceStateOf(justRan), "2026-09-23T07:00:00Z")).toHaveLength(0);
  });

  it("respects the cadence boundary since the last sealed run", () => {
    let project = projectWithMonitor("daily");
    project = runAssuranceMonitor(project, "monitor-1", "owner", "2026-09-22T08:00:00Z", "run-1", "caudit-run", []);
    const state = continuousAssuranceStateOf(project);
    const justBefore = dueAssuranceMonitors(state, "2026-09-23T07:59:59Z");
    const justAfter = dueAssuranceMonitors(state, "2026-09-23T08:00:01Z");
    expect(justBefore).toHaveLength(0);
    expect(justAfter.map((monitor) => monitor.id)).toContain("monitor-1");
  });

  it("never marks manual or paused monitors due", () => {
    const manual = dueAssuranceMonitors(continuousAssuranceStateOf(projectWithMonitor("manual")), "2027-01-01T00:00:00Z");
    const paused = dueAssuranceMonitors(continuousAssuranceStateOf(projectWithMonitor("daily", "paused")), "2027-01-01T00:00:00Z");
    expect(manual).toHaveLength(0);
    expect(paused).toHaveLength(0);
  });
});
