// oxTARA — reliability across the two trust boundaries that matter for exchange and
// publication: the project-file boundary (a method-bound analysis must mean the same
// thing on every device) and the report boundary (an approved baseline or an accepted
// narrative must stop being current the moment the content it describes moves).
//
// These are end-to-end state slices, not re-tests of the individual functions. Slice 1
// drives a real export -> parse -> import pipeline through `importProjectVia` (the real
// storage-boundary helper, with faked ports) so the transition across opposite device
// defaults is exercised exactly as the store wires it. Slice 2 drives the report's
// consumed state — `reportPublicationState`, `reportFingerprint`, `narrativeFreshness`
// and `reportNarrativeView` — through the changes a reviewer can actually make.
import { describe, expect, it } from "vitest";
import { ensureProtectedProjectState, importProjectVia, type ImportProjectPorts } from "./store-helpers";
import { parseProjectFile, projectPackage } from "./project-file";
import { importProjectFlow } from "./project-exchange";
import { feasibilityMethodOf, withFeasibilityMethod } from "./feasibility-method";
import { attackPathRisk } from "./engine";
import { validateImportedProject } from "./project-validate";
import {
  narrativeFreshness,
  narrativeSourceFingerprint,
  reportExport,
  reportFingerprint,
  reportNarrativeView,
  reportPublicationState,
  reportStudioState,
} from "./reporting";
import { addBomComponent, addVulnerability, ensureProjectContinuousAssurance } from "./continuous-assurance";
import { addGovernanceMember, ensureProjectGovernance } from "./governance";
import { makeAsset, makeAttackPath, makeDamage, makeItem, makeProject, makeThreat, IMPACT } from "./__fixtures__/project";
import type { AppContext } from "./commands";
import type { FeasibilityMethod, Project, ReportAudience, ReportNarrativeDecision, ReportNarrativeDraft } from "./types";

const T0 = "2026-08-25T10:00:00.000Z";
const T1 = "2026-08-25T10:01:00.000Z";

// A lopsided feasibility grid: max = 5, mean = 9/5 = 1.8 -> 2. Against impactValue 3 the
// two methods produce different risks (3 vs 2), so a device that silently re-rated an
// imported project under its own default is observable here.
const LOPSIDED = { elapsedTime: 5, specialistExpertise: 1, knowledge: 1, windowOfOpportunity: 1, equipment: 1 };

function lopsidedProject(over: Partial<Project> = {}): Project {
  return makeProject({
    items: [makeItem({
      assets: [makeAsset({
        name: "Central Gateway",
        damageScenarios: [makeDamage({ impact: IMPACT(2) })],
        threatScenarios: [makeThreat({
          title: "Firmware tampering",
          attackPaths: [makeAttackPath({ feasibility: LOPSIDED })],
        })],
      })],
    })],
    ...over,
  });
}

function firstPath(project: Project) {
  const asset = project.items[0].assets[0];
  return { asset, path: asset.threatScenarios[0].attackPaths[0] };
}

/** Real `importProjectVia` with faked ports; only the behavioral state is observed. */
function importPorts(defaultMethod: FeasibilityMethod) {
  const saveTimer: { current: number | null } = { current: null };
  const currentRef: { current: Project | null } = { current: null };
  const deletedIds: { current: Set<string> } = { current: new Set() };
  const persisted: Project[] = [];
  const applied: Project[] = [];
  const ports: ImportProjectPorts = {
    saveTimer,
    currentRef,
    deletedIds,
    clearTimer: () => {},
    captureFeasibilityMethod: (p) => withFeasibilityMethod(p, defaultMethod),
    validatePrepared: validateImportedProject,
    persistProject: async (p) => { persisted.push(p); return true; },
    shouldOpen: () => true,
    finishReplacement: () => {},
    refreshProjects: async () => {},
    clearHistory: () => {},
    applyCurrent: (p) => { applied.push(p); },
    setView: () => {},
  };
  return { ports, persisted, applied };
}

describe("method-bound export/import/reopen across opposite device defaults", () => {
  it("reopens a stated-method export under the opposite device default with its own method and risk", async () => {
    const origin = lopsidedProject({ feasibilityMethod: "max" });
    const { asset, path } = firstPath(origin);
    const maxRisk = attackPathRisk(asset, path, "max");
    const avgRisk = attackPathRisk(asset, path, "average");
    expect(maxRisk).not.toBe(avgRisk); // sanity: the two methods really diverge here

    const parsed = parseProjectFile(projectPackage(origin, "max"));
    expect(parsed).toMatchObject({ ok: true, methodSource: "project" });
    if (!parsed.ok) throw new Error(parsed.error);

    const { ports } = importPorts("average"); // device B defaults to average
    const reopened = await importProjectVia(ports, parsed.project);
    expect(reopened?.feasibilityMethod).toBe("max");

    // The effective method resolves from the stamp, not the device default, so the risk
    // retains the exporter's rating rather than being re-judged as "average".
    const effective = feasibilityMethodOf(reopened!, "average");
    expect(effective).toBe("max");
    const { asset: reopenedAsset, path: reopenedPath } = firstPath(reopened!);
    expect(attackPathRisk(reopenedAsset, reopenedPath, effective)).toBe(maxRisk);

    // The full report is method-bound too: the meta carries the project's own method and
    // the fingerprint is identical under either fallback (both resolve to "max").
    expect(reportExport(reopened!, "average").meta.feasibilityMethod).toBe("max");
    expect(reportExport(reopened!, "average").meta.fingerprint).toBe(reportExport(reopened!, "max").meta.fingerprint);
  });

  it("keeps an approval baseline current after an opposite-default import", async () => {
    // Approvals always happen on the migrated (open) project, so migrate before capturing
    // the baseline exactly as the store does on load.
    const deviceA = ensureProtectedProjectState(lopsidedProject({ feasibilityMethod: "max" }));
    const approvalNote = "Approved for release.";
    deviceA.reportStudio = {
      ...reportStudioState(deviceA),
      status: "approved",
      approvalNote,
      baselineFingerprint: reportFingerprint(
        { ...deviceA, reportStudio: { ...reportStudioState(deviceA), approvalNote } },
        "max",
      ),
    };

    const parsed = parseProjectFile(projectPackage(deviceA, "max"));
    if (!parsed.ok) throw new Error(parsed.error);

    const { ports } = importPorts("average");
    const reopened = await importProjectVia(ports, parsed.project);

    // The stored baseline survives verbatim and still reads current under device B's
    // default: had the method been re-rated to "average", the fingerprint would no longer
    // match and the approval would silently demote.
    expect(reopened!.reportStudio?.baselineFingerprint).toBe(deviceA.reportStudio!.baselineFingerprint);
    expect(reportPublicationState(reopened!, "average")).toEqual({ status: "approved", baselineCurrent: true });
  });

  it("stamps a bare legacy import into both saved and open copies so a later default flip never re-rates it", async () => {
    const bare = lopsidedProject(); // no feasibilityMethod: a legacy file that predates the field
    const { ports, persisted, applied } = importPorts("average");

    const reopened = await importProjectVia(ports, bare);

    // The stamp lands on the SAME object that is both persisted and opened — never a
    // disk-only copy — so the capture happens once and survives whatever the default does next.
    expect(persisted).toHaveLength(1);
    expect(persisted[0].feasibilityMethod).toBe("average");
    expect(applied).toHaveLength(1);
    expect(applied[0]).toBe(persisted[0]);
    expect(reopened).toBe(persisted[0]);

    // Once the device default later flips to "max", the already-open analysis keeps
    // "average": its method resolves from the stamp, never the new default.
    const { asset, path } = firstPath(reopened!);
    const avgRisk = attackPathRisk(asset, path, "average");
    expect(feasibilityMethodOf(reopened!, "max")).toBe("average");
    expect(attackPathRisk(asset, path, feasibilityMethodOf(reopened!, "max"))).toBe(avgRisk);
    expect(attackPathRisk(asset, path, "max")).not.toBe(avgRisk); // "max" would re-rate it
  });

  it("rejects a conflicting or unsupported method/model file before the store can replace work or cancel autosave", async () => {
    const cases: Array<[string, string]> = [
      ["a header that conflicts with the project's stated method",
        JSON.stringify({ project: lopsidedProject({ feasibilityMethod: "average" }), meta: { feasibilityMethod: "max" } })],
      ["an unsupported method value on the project",
        JSON.stringify({ ...lopsidedProject(), feasibilityMethod: "minimum" })],
      ["an unsupported method value in the package header",
        JSON.stringify({ project: lopsidedProject(), meta: { feasibilityMethod: "minimum" } })],
      ["an invalid custom risk model",
        JSON.stringify({ ...lopsidedProject(), riskModel: { matrix: [[1, 2, 3, 4, 5]], acceptableMax: 2 } })],
    ];

    for (const [label, text] of cases) {
      let imported = false;
      const toasts: string[] = [];
      const app = {
        projects: [],
        feasibilityMethod: "average",
        toast: (message: string) => { toasts.push(message); },
        importProject: async (p: Project) => { imported = true; return p; },
      } as unknown as AppContext;

      await expect(importProjectFlow(app, { pick: async () => ({ name: "x.json", text }) })).resolves.toBe("invalid");

      // The store (and therefore the replaced project's pending autosave) is never touched:
      // the file is rejected at parse time, before any confirm or import call.
      expect(imported, label).toBe(false);
      expect(toasts, label).toHaveLength(1);
      expect(toasts[0], label).not.toContain("Replace the existing project");
    }
  });
});

/** A narrative as `generateReportNarrative` leaves it, with the source fingerprint captured
 *  from the same snapshot. `decision` selects the review state the test starts from. */
function draftNarrative(
  project: Project,
  method: FeasibilityMethod,
  audience: ReportAudience,
  decision: ReportNarrativeDecision = "pending",
): ReportNarrativeDraft {
  return {
    id: "narrative-1",
    audience,
    content: "The gateway firmware update path is assessed and documented.",
    createdAt: T0,
    source: "model",
    provider: {
      providerId: "p1",
      providerName: "Fixture model",
      model: "fixture-model",
      protocol: "openai-compatible",
      routingMode: "manual",
      attemptedProviders: ["p1"],
      fallbackUsed: false,
    },
    assurance: {
      confidence: "medium",
      assumptions: ["The saved TARA model is the authoritative scope."],
      notChecked: ["Independent verification of implementation evidence"],
      evidence: ["C-001: Scope"],
    },
    evidenceRefs: [{ kind: "project", id: project.id, label: project.name }],
    sourceFingerprint: narrativeSourceFingerprint(project, method, audience),
    decision: decision === "pending"
      ? { status: "pending" }
      : { status: decision, decidedAt: T1, note: "Decided during report review." },
  };
}

describe("report approval and narrative freshness transitions", () => {
  it("accepting a current narrative does not stale it — the source fingerprint excludes the decision", () => {
    const project = lopsidedProject({ feasibilityMethod: "max" });
    const draft = draftNarrative(project, "max", "engineering");
    project.reportStudio = { ...reportStudioState(project), narrative: draft };
    expect(narrativeFreshness(project, "max")).toBe("ok");

    // Accepting moves only the decision and timestamps, which are outputs, not generation
    // inputs — so the draft must still read current against the analysis it was drafted from.
    project.reportStudio!.narrative!.decision = { status: "accepted", decidedAt: T1, note: "Accepted by an engineer." };
    project.reportStudio!.updatedAt = T1;

    expect(narrativeFreshness(project, "max")).toBe("ok");
    expect(narrativeSourceFingerprint(project, "max", "engineering")).toBe(draft.sourceFingerprint);
    expect(reportNarrativeView(project, "max", "engineering")).toMatchObject({
      status: "accepted",
      content: draft.content,
      stale: false,
    });
  });

  it("source drift after drafting makes an accepted narrative stale and falls back to the briefing", () => {
    const project = lopsidedProject({ feasibilityMethod: "max" });
    const draft = draftNarrative(project, "max", "engineering");
    project.reportStudio = {
      ...reportStudioState(project),
      narrative: { ...draft, decision: { status: "accepted", decidedAt: T1 } },
    };
    expect(reportNarrativeView(project, "max", "engineering").status).toBe("accepted");

    project.items[0].description = "Scope changed after the narrative was drafted.";

    expect(narrativeFreshness(project, "max")).toBe("stale-fingerprint");
    const view = reportNarrativeView(project, "max", "engineering");
    expect(view).toMatchObject({ status: "fallback", stale: true, reason: "stale-fingerprint" });
    expect(view.content).not.toBe(draft.content);
  });

  it("assigning a reviewer after drafting makes the narrative stale — reviewer readiness is a generation input", () => {
    const project = lopsidedProject({ feasibilityMethod: "max" });
    const draft = draftNarrative(project, "max", "engineering"); // no reviewer assigned at draft time
    project.reportStudio = {
      ...reportStudioState(project),
      narrative: { ...draft, decision: { status: "accepted", decidedAt: T1 } },
    };
    expect(narrativeFreshness(project, "max")).toBe("ok");

    project.reportStudio!.reviewer = "Ava Owner";

    expect(narrativeFreshness(project, "max")).toBe("stale-fingerprint");
  });

  it("demotes an approved report when BOM, vulnerability, governance, reviewer, edition or accepted narrative changes", () => {
    // A project with governance + continuous assurance already seeded with one component,
    // so each drift mutation below can be applied to a freshly approved copy.
    const base = () => {
      let p = ensureProjectGovernance(makeProject({ id: "prj-gov", name: "Governed gateway" }), T0, "gaudit-genesis");
      p = addGovernanceMember(p, { name: "Ava Owner", role: "owner" }, undefined, T0, "owner", "gaudit-owner");
      p = ensureProjectContinuousAssurance(p, T0, "caudit-genesis");
      p = addBomComponent(p, { name: "OpenSSL", version: "3.2.1", type: "library" }, "owner", T0, "component-openssl", "caudit-component");
      return p;
    };

    // Captures the baseline from the finalized state (approval note first), matching the
    // approval flow, so an unchanged report reads "approved" and "current".
    const approve = (p: Project): Project => {
      const finalized = { ...reportStudioState(p), approvalNote: "Approved for release." };
      return {
        ...p,
        reportStudio: {
          ...finalized,
          status: "approved",
          updatedAt: T0,
          baselineFingerprint: reportFingerprint({ ...p, reportStudio: finalized }, "max"),
        },
      };
    };

    const driftMutations: Array<[string, (p: Project) => Project]> = [
      ["a BOM component is added",
        (p) => addBomComponent(p, { name: "zlib", version: "1.3", type: "library" }, "owner", T1, "component-zlib", "caudit-component-zlib")],
      ["a vulnerability is recorded",
        (p) => addVulnerability(p, { cveId: "CVE-2026-12345", summary: "Heap overflow in the TLS handshake", severity: "critical", componentIds: ["component-openssl"] }, "owner", T1, "vulnerability-1", "caudit-vuln")],
      ["a governance member joins",
        (p) => addGovernanceMember(p, { name: "Priya Analyst", role: "analyst" }, "owner", T1, "analyst", "gaudit-analyst")],
      ["the reviewer is assigned",
        (p) => ({ ...p, reportStudio: { ...p.reportStudio!, reviewer: "Ava Owner" } })],
      ["the edition changes",
        (p) => ({ ...p, reportStudio: { ...p.reportStudio!, audience: "executive" as const } })],
      ["an accepted narrative is attached",
        (p) => ({ ...p, reportStudio: { ...p.reportStudio!, narrative: draftNarrative(p, "max", "engineering", "accepted") } })],
    ];

    for (const [label, mutate] of driftMutations) {
      const approved = approve(base());
      expect(reportPublicationState(approved, "max"), label).toEqual({ status: "approved", baselineCurrent: true });

      const changed = mutate(approved);
      const publication = reportPublicationState(changed, "max");
      expect(publication.baselineCurrent, label).toBe(false);
      expect(publication.status, label).toBe("draft");
    }
  });
});
