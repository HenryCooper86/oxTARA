// Live-fetch cross-project guard and run-now receipt wiring for ContinuousOperations.
//
// Vitest runs in `environment: "node"` — no DOM, no event dispatch — so, like
// Assurance.test.tsx and ContinuousAssurance.test.tsx, the render itself is pinned
// through `renderToStaticMarkup` and the behaviour the commit wrapper performs is
// pinned against the same lib calls the view hands to `commit` (`runAssuranceMonitor`
// here), driven against a real governed project built with the same lib calls the store
// mutation runs. The OSV/NVD fetch buttons and the run-now button live on tabs a static
// render never opens (the tab state is set by an effect), so the cross-project guard the
// fix introduced is guarded at source level at the bottom — the repo's established
// pattern for wiring a static render cannot express.
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { addGovernanceMember, ensureProjectGovernance, selectGovernanceActor } from "../lib/governance";
import { ensureProjectContinuousAssurance } from "../lib/continuous-assurance";
import { createAssuranceMonitor, runAssuranceMonitor, setAssuranceMonitorStatus } from "../lib/continuous-operations";
import { newProject } from "../lib/engine";
import type { Project } from "../lib/types";
import type * as store from "../lib/store-context";
import viewSource from "./ContinuousOperations.tsx?raw";
import { ContinuousOperations } from "./ContinuousOperations";

const harness = vi.hoisted(() => ({ project: null as Project | null }));

vi.mock("../lib/store-context", async (importOriginal) => ({
  ...(await importOriginal<typeof store>()),
  useApp: () => ({
    current: harness.project,
    pendingSelection: null,
    consumePendingSelection: () => null,
    commitContinuousAssurance: () => true,
    commitGovernance: () => {},
    setView: () => {},
    toast: () => {},
    feasibilityMethod: "max" as const,
  }),
}));

const T0 = "2026-08-25T10:00:00.000Z";

function governedProject(): Project {
  // The same owner/observer roster the continuous-assurance view test uses: "owner"
  // holds every operations permission (importAssuranceData, runMonitoring, …),
  // "observer" holds none.
  let project = ensureProjectGovernance(newProject({ id: "project-1", name: "Gateway" }), T0, "gaudit-genesis");
  project = addGovernanceMember(project, { name: "Ava Owner", role: "owner" }, undefined, T0, "owner", "gaudit-owner");
  project = addGovernanceMember(project, { name: "Olivia Observer", role: "observer" }, "owner", T0, "observer", "gaudit-observer");
  return ensureProjectContinuousAssurance(project, T0, "caudit-genesis");
}

function withActiveMonitor(): Project {
  return createAssuranceMonitor(governedProject(), {
    name: "Critical CVE exposure",
    kind: "vulnerabilityExposure",
    cadence: "daily",
  }, "owner", T0, "monitor-1", "caudit-monitor");
}

function renderView(project: Project): string {
  harness.project = project;
  try {
    return renderToStaticMarkup(<ContinuousOperations searchTarget={null} />);
  } finally {
    harness.project = null;
  }
}

describe("ContinuousOperations render — the hero and the read-only guard", () => {
  it("renders the operations metrics and the knowledge panel for a governed project", () => {
    const markup = renderView(governedProject());
    expect(markup).toContain("Knowledge, feeds, monitors, and ecosystem");
    expect(markup).toContain("Published attack knowledge");
  });

  it("shows the read-only warning when the active role holds no operations permissions", () => {
    const project = selectGovernanceActor(governedProject(), "observer");
    expect(renderView(project)).toContain(
      "The active governance role can view operations records but cannot change them.",
    );
  });

  it("hides the read-only warning when the active role is a permitted owner", () => {
    expect(renderView(governedProject())).not.toContain(
      "The active governance role can view operations records but cannot change them.",
    );
  });
});

describe("runAssuranceMonitor — the run-now receipt", () => {
  it("records an immutable run receipt for an active monitor", () => {
    const next = runAssuranceMonitor(withActiveMonitor(), "monitor-1", "owner");
    const runs = next.continuousAssurance!.monitorRuns;
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ monitorId: "monitor-1", status: "healthy", recordedBy: "owner" });
    const auditLog = next.continuousAssurance!.auditLog;
    expect(auditLog[auditLog.length - 1]).toMatchObject({ action: "monitor.run", entityId: runs[0].id });
  });

  it("refuses to run a paused monitor, matching the disabled run-now button", () => {
    const paused = setAssuranceMonitorStatus(withActiveMonitor(), "monitor-1", "paused", "owner");
    expect(() => runAssuranceMonitor(paused, "monitor-1", "owner")).toThrow(/Resume the monitor before running it/);
  });

  it("refuses to run when the active role lacks the runMonitoring permission", () => {
    expect(() => runAssuranceMonitor(withActiveMonitor(), "monitor-1", "observer")).toThrow(
      /not permitted to run monitoring/,
    );
  });
});

describe("ContinuousOperations fetch & run-now wiring — source-level guards", () => {
  // State transitions a static render cannot execute: the imports/monitoring tabs are
  // opened by an effect, and the fetch handlers await the network. Pinned at source, the
  // same way Assurance.test.tsx guards its pending-selection hand-off.
  it("passes the captured expectedProjectId through commitContinuousAssurance", () => {
    expect(viewSource).toContain("if (!app.commitContinuousAssurance(change, expectedProjectId)) return false;");
  });

  it("captures the project id before each live-fetch await", () => {
    const captures = viewSource.match(/const expectedProjectId = project\.id;/g) ?? [];
    expect(captures).toHaveLength(2);
    // Counting alone would pass if a capture moved BELOW its await; order is
    // the invariant (a post-await capture reads the NEW project and guards
    // nothing). Each handler must capture BEFORE its fetch await, and the
    // captured value must still be the one the commit uses after it resolves.
    for (const fetch of ["fetchNvdAdvisories(", "fetchOsvAdvisories("]) {
      const awaiting = viewSource.indexOf(`await ${fetch}`);
      expect(awaiting).toBeGreaterThan(-1);
      const capture = viewSource.lastIndexOf("const expectedProjectId = project.id;", awaiting);
      expect(capture).toBeGreaterThan(-1);
      const commit = viewSource.indexOf("expectedProjectId);", awaiting);
      expect(commit).toBeGreaterThan(awaiting);
    }
  });

  it("marks the failed flag when a live fetch's commit is refused after a project switch", () => {
    expect(viewSource).toContain("setNvdFailed(!committed);");
    expect(viewSource).toContain("setOsvFailed(!committed);");
  });

  it("run-now routes through runAssuranceMonitor and is gated on the runMonitoring permission", () => {
    expect(viewSource).toContain("runAssuranceMonitor(current, monitor.id, activeId)");
    expect(viewSource).toContain('disabled={!canMonitor || monitor.status !== "active"}');
  });

  it("live-fetch buttons are gated on the import permission and an eligible component", () => {
    expect(viewSource).toContain("disabled={!canImport || !osvComponents.length || osvFetching || !desktop}");
    expect(viewSource).toContain("disabled={!canImport || !nvdComponents.length || nvdFetching || !desktop}");
  });
});
