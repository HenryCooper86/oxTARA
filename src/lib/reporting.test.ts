import { describe, expect, it, vi } from "vitest";
import * as ai from "./ai";
import {
  deterministicNarrative, generateReportNarrative, NARRATIVE_FRESHNESS_DETAIL, narrativeFreshness,
  narrativeSourceFingerprint, priorityRisks, reportClaims, reportExport, reportFingerprint,
  reportChecklist, reportNarrativeView, reportPublicationState, reportReadiness, reportStudioState, treatmentDecisionRows,
} from "./reporting";
import { attackPathRisk, generateReport } from "./engine";
import { assuranceState, newClaim, newGoal } from "./assurance";
import { CAL_TABLE, residualRisk } from "./treatment";
import { FEAS, IMPACT, LENIENT_RISK_MODEL, makeAsset, makeAttackPath, makeControl, makeControlLink, makeDamage, makeItem, makeProject, makeThreat, sealTestEvidence, STRICT_RISK_MODEL } from "./__fixtures__/project";
import prePhase3Fixture from "./__fixtures__/pre-phase-3-project.json";
import { ensureProjectControls } from "./controls";
import { ensureProjectContinuousAssurance } from "./continuous-assurance";
import { DEFAULT_AI_SETTINGS } from "./providers";
import { functionalSafetyState } from "./safety";
import type { Project, ReportNarrativeDraft, TestEvidenceRecord, ThreatScenario } from "./types";

/** A project that should clear the basic publication gates. */
function completeProject() {
  return makeProject({
    controls: [makeControl({ id: "ctl-secure-boot", title: "Secure boot with rollback protection" })],
    items: [makeItem({
      assets: [makeAsset({
        name: "Central Gateway",
        damageScenarios: [makeDamage({ impact: IMPACT(4) })],
        threatScenarios: [makeThreat({
          title: "Firmware tampering",
          attackPaths: [makeAttackPath({ feasibility: FEAS(5) })],
          controlLinks: [makeControlLink({ controlId: "ctl-secure-boot" })],
        })],
      })],
    })],
  });
}

/**
 * A realistic pre-Phase-3 project (item, asset, damage scenarios, threat scenarios with
 * attack paths, mitigations, architecture, functionalSafety and reportStudio) built from
 * the real factories in __fixtures__/project.ts and serialized — see
 * pre-phase-3-project.json. It carries no `assurance` field and no `treatment` on any
 * attack path, exactly as a project saved before Phase 3 existed would.
 *
 * Returns a fresh deep clone every call so no test can leak a mutation into another.
 */
function loadPrePhase3Fixture(): Project {
  // Its mitigations are still bare strings on disk; `ensureProjectControls` is what
  // store.tsx runs at the storage boundary, so this is the shape every consumer of a
  // loaded legacy project actually sees.
  return ensureProjectControls(JSON.parse(JSON.stringify(prePhase3Fixture)) as Project);
}

describe("reportStudioState", () => {
  it("rechecks earlier report decisions only when their residual-risk handoff has changed", () => {
    const project = loadPrePhase3Fixture();
    project.reportStudio = { ...reportStudioState(project), audience: "engineering", status: "approved", narrative: undefined };
    const path = project.items[0].assets[0].threatScenarios[0].attackPaths[0];
    path.treatment = { option: "retain", rationale: "Await bench measurements." };
    const fingerprints = () => [reportFingerprint(project, "max"), narrativeSourceFingerprint(project, "max", "engineering")];
    // Captured with the same fixed historical project before its handoff included missing results.
    project.reportStudio.baselineFingerprint = "fp1-1335264eccdb8b3b";
    expect(reportPublicationState(project, "max").status).toBe("draft");
    project.reportStudio.narrative = savedNarrative(project, { sourceFingerprint: "fp1-773e98c246bab217", decision: { status: "accepted" } });
    expect(reportNarrativeView(project, "max", "engineering").content).toContain("1 recorded treatment decision has no residual risk result");
    expect(project.reportStudio.narrative.decision.status).toBe("accepted");
    delete project.reportStudio.narrative;
    path.treatment.residualFeasibility = FEAS(1);
    expect(fingerprints()).toEqual(["fp1-1848825eb39c9287", "fp1-09f0502289aaad6b"]);
  });
  it("exports a stale approval as draft while retaining the original project decision", () => {
    const project = completeProject();
    project.reportStudio = { ...reportStudioState(project), status: "approved" };
    project.reportStudio.baselineFingerprint = reportFingerprint(project, "max");
    expect(generateReport(project, "max")).toContain("Status:** approved");
    expect(reportExport(project, "max").meta).toMatchObject({ publication: { status: "approved", baselineCurrent: true } });
    project.items[0].description = "Scope changed after approval";
    expect(generateReport(project, "max")).toContain("Status:** draft");
    expect(generateReport(project, "max")).not.toContain("Status:** approved");
    const exported = reportExport(project, "max");
    expect(exported.meta).toMatchObject({ publication: { status: "draft", baselineCurrent: false } });
    expect(exported.project.reportStudio?.status).toBe("approved");
    expect(project.reportStudio.status).toBe("approved");
  });

  it("does not publish an approval with a missing baseline", () => {
    const project = completeProject();
    project.reportStudio = { ...reportStudioState(project), status: "approved" };
    expect(generateReport(project, "max")).toContain("Status:** draft");
  });

  it("initializes lazily and starts in draft", () => {
    expect(reportStudioState(makeProject()).status).toBe("draft");
  });

  it("does not mutate a project that has no reportStudio field", () => {
    const project = makeProject();
    reportStudioState(project);
    expect(project.reportStudio).toBeUndefined();
  });
});

describe("reportFingerprint", () => {
  it("invalidates report approval when supporting evidence is added or changed", () => {
    const project = ensureProjectContinuousAssurance(completeProject());
    const before = reportFingerprint(project, "max");
    project.continuousAssurance!.testEvidence.push(sealTestEvidence({
      id: "ev-1", title: "Firmware verification", type: "integration", outcome: "passed",
      executedAt: "2026-10-13T00:00:00Z", recordedAt: "2026-10-13T00:00:00Z", recordedBy: "Ava",
      componentIds: [], vulnerabilityIds: [], threatIds: [], controlIds: ["ctl-secure-boot"],
    }));
    const withEvidence = reportFingerprint(project, "max");
    expect(withEvidence).not.toBe(before);
    // Also detect altered record contents when the digest was not updated.
    project.continuousAssurance!.testEvidence[0].outcome = "failed";
    expect(reportFingerprint(project, "max")).not.toBe(withEvidence);
  });

  it("keeps the report fingerprint stable when an empty assurance subsystem is initialized", () => {
    const project = completeProject();
    expect(reportFingerprint(ensureProjectContinuousAssurance(project), "max")).toBe(reportFingerprint(project, "max"));
  });

  it("is stable across repeated calls", () => {
    const project = completeProject();
    expect(reportFingerprint(project, "max")).toBe(reportFingerprint(project, "max"));
  });

  it("changes when the analysis content changes", () => {
    const project = completeProject();
    const before = reportFingerprint(project, "max");
    project.items[0].assets[0].name = "Renamed gateway";
    expect(reportFingerprint(project, "max")).not.toBe(before);
  });

  it("is unaffected by the updatedAt timestamp", () => {
    const project = completeProject();
    const before = reportFingerprint(project, "max");
    project.updatedAt = new Date(Date.now() + 60_000).toISOString();
    expect(reportFingerprint(project, "max")).toBe(before);
  });

  // The assurance case gates publication, so a report approved while it passed must not keep
  // reading as "approved, baseline current" once the case is edited out from under it.
  it("changes when the assurance case changes", () => {
    const project = completeProject();
    project.assurance = assuranceState(project);
    project.assurance.goals.push(newGoal({ statement: "The gateway shall reject unsigned firmware." }));
    const before = reportFingerprint(project, "max");
    project.assurance.goals[0].statement = "Rewritten goal statement.";
    expect(reportFingerprint(project, "max")).not.toBe(before);
  });

  it("detects the whole assurance case being removed", () => {
    const project = completeProject();
    project.assurance = assuranceState(project);
    project.assurance.claims.push(newClaim({ statement: "Reviewed.", rationale: "CR-2026-014." }));
    const before = reportFingerprint(project, "max");
    project.assurance = undefined;
    expect(reportFingerprint(project, "max")).not.toBe(before);
  });

  // An approval recorded under the old evidence scope is history, not a current approval.
  it("requires a fresh report baseline when a legacy project uses the new assessment semantics", () => {
    const legacy = JSON.parse(JSON.stringify(prePhase3Fixture)) as Project;
    legacy.reportStudio = { ...reportStudioState(legacy), status: "approved", baselineFingerprint: "fp1-9d4f83727b483f10" };
    expect(reportPublicationState(legacy, "max")).toEqual({ status: "draft", baselineCurrent: false });
  });

  it("requires a new baseline for the expanded assurance tables only when the project contains assurance records", () => {
    // Captured with the pre-assurance-table renderer, with HARA removed to isolate this change.
    const project = JSON.parse(JSON.stringify(prePhase3Fixture)) as Project;
    delete project.functionalSafety;
    project.reportStudio = { ...reportStudioState(project), status: "approved", baselineFingerprint: "fp1-dc49e9241f3eb59d" };
    expect(reportPublicationState(project, "max").status).toBe("approved");
    project.assurance = { goals: [], claims: [{
      id: "review", statement: "Display timing checked", rationale: "Workshop notes", status: "accepted", decidedBy: "Workshop reviewer",
    }] };
    project.reportStudio.baselineFingerprint = "fp1-75a530b4cfaecab0";
    expect(reportPublicationState(project, "max").status).toBe("draft");
  });

  it("requires a new baseline for a HARA report approved with counts alone", () => {
    const project = JSON.parse(JSON.stringify(prePhase3Fixture)) as Project;
    project.reportStudio = { ...reportStudioState(project), status: "approved", baselineFingerprint: "fp1-0de5f1f5f263aa95" };
    expect(reportPublicationState(project, "max")).toEqual({ status: "draft", baselineCurrent: false });
    project.reportStudio.baselineFingerprint = reportFingerprint(project, "max");
    expect(reportPublicationState(project, "max").status).toBe("approved");
  });

  it("demotes an approved baseline when the project's risk model changes", () => {
    const project = completeProject();
    project.reportStudio = { ...reportStudioState(project), status: "approved" };
    project.reportStudio.baselineFingerprint = reportFingerprint(project, "max");
    expect(reportPublicationState(project, "max").status).toBe("approved");
    project.riskModel = STRICT_RISK_MODEL;
    expect(reportPublicationState(project, "max")).toEqual({ status: "draft", baselineCurrent: false });
  });

  // Registry control status and owner remain approval dependencies after leaving the item tree.
  it("changes when a control's status changes, and hashes an empty registry the same as no registry at all", () => {
    const project = completeProject();
    const changed: Project = { ...project, controls: [{ ...project.controls![0], status: "implemented" }] };
    expect(reportFingerprint(changed, "max")).not.toBe(reportFingerprint(project, "max"));

    const withoutControls: Project = { ...project };
    delete (withoutControls as { controls?: unknown }).controls;
    const emptyControls: Project = { ...project, controls: [] };
    expect(reportFingerprint(emptyControls, "max")).toBe(reportFingerprint(withoutControls, "max"));
  });

  // spec §5: the registry migration rewrites every threat scenario, so a project's
  // fingerprint moves exactly once when a legacy per-threat mitigation record is folded
  // into the registry -- never again on a subsequent, already-clean migration.
  it("moves the fingerprint exactly once when a legacy mitigation record is folded into the registry (spec §5)", () => {
    // Record-shaped, with a stable id -- a bare string mints a fresh id on every migration,
    // which would make this comparison non-reproducible across the two independent
    // `ensureProjectControls` calls below (each would mint its own id for the same string).
    const legacyThreat = {
      ...makeThreat({ id: "t1" }),
      mitigations: [{ id: "mit-1", title: "Secure boot", status: "proposed" }],
    } as unknown as ThreatScenario;
    const legacy = makeProject({ id: "legacy-fp", items: [makeItem({ assets: [makeAsset({ threatScenarios: [legacyThreat] })] })] });
    const fpBefore = reportFingerprint(legacy, "max");
    const migrated = ensureProjectControls(structuredClone(legacy));
    const fpAfter = reportFingerprint(migrated, "max");
    expect(fpAfter).not.toBe(fpBefore);
    // Idempotent from here on: re-migrating an already-clean project must not move it again.
    expect(reportFingerprint(ensureProjectControls(migrated), "max")).toBe(fpAfter);
  });

  it("keeps the fingerprint unchanged when migrating a project with no threat scenarios -- the migration only adds an empty controls array, which the fingerprint already omits", () => {
    const project = makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: [] })] })] });
    delete (project as { controls?: unknown }).controls;
    const before = reportFingerprint(project, "max");
    const migrated = ensureProjectControls(project);
    expect(migrated.controls).toEqual([]);
    expect(reportFingerprint(migrated, "max")).toBe(before);
  });

  // `newControl`/`newThreat` build their objects with explicit `description: undefined`,
  // `owner: undefined`, `pendingControlTitles: undefined`, etc. -- keys a real save never
  // has, because JSON.stringify drops them. `evidenceFingerprint`'s `canonicalJson` must
  // treat an undefined-valued key exactly like an absent one (as governance.ts's own
  // `canonicalValue` already does), or a report approved in the session that built or
  // migrated a project reads as "analysis changed" the moment the app restarts and the
  // same project comes back from disk with those keys gone.
  it("is unaffected by a JSON round-trip for a migrated legacy (record-shaped) project", () => {
    const legacyThreat = {
      ...makeThreat({ id: "t1" }),
      mitigations: [{ id: "mit-1", title: "Secure boot", status: "proposed" }],
    } as unknown as ThreatScenario;
    const legacy = makeProject({ id: "legacy-roundtrip", items: [makeItem({ assets: [makeAsset({ threatScenarios: [legacyThreat] })] })] });
    const migrated = ensureProjectControls(structuredClone(legacy));
    const roundTripped = JSON.parse(JSON.stringify(migrated)) as Project;
    expect(reportFingerprint(migrated, "max")).toBe(reportFingerprint(roundTripped, "max"));
  });

  it("is unaffected by a JSON round-trip for a project built in memory with newThreat/newControl (undefined-valued keys present)", () => {
    const project = completeProject();
    const roundTripped = JSON.parse(JSON.stringify(project)) as Project;
    expect(reportFingerprint(project, "max")).toBe(reportFingerprint(roundTripped, "max"));
  });

  // Treatment-policy changes alter the report's evidence requirement.
  it("changes when a readiness policy is set, leaving a project without the field unaffected", () => {
    const project = completeProject();
    const before = reportFingerprint(project, "max");
    const strict: Project = { ...project, readinessPolicy: { treatment: "verified" } };
    expect(reportFingerprint(strict, "max")).not.toBe(before);
  });

  // The fingerprint hashes the effective policy (`readinessPolicyOf`, default on anything
  // invalid) rather than the raw stored field, so a project with a garbage `treatment` value
  // must fingerprint identically to a project with no policy at all.
  it("hashes an invalid stored readiness policy the same as no policy at all", () => {
    const project = completeProject();
    const withoutPolicy = reportFingerprint(project, "max");
    const invalid: Project = { ...project, readinessPolicy: { treatment: "strict" as never } };
    expect(reportFingerprint(invalid, "max")).toBe(withoutPolicy);
  });

  // Same fixture, the other direction: a genuinely valid non-default policy must still be
  // distinguished from the field-less project once the fingerprint is reading the effective
  // policy rather than the raw field.
  it("still distinguishes a valid non-default readiness policy from the field-less project", () => {
    const project = completeProject();
    const withoutPolicy = reportFingerprint(project, "max");
    const strict: Project = { ...project, readinessPolicy: { treatment: "verified" } };
    expect(reportFingerprint(strict, "max")).not.toBe(withoutPolicy);
  });
});

describe("reportReadiness", () => {
  it("blocks scope when the project has no items", () => {
    const checks = reportReadiness(makeProject({ items: [] }), "max").checks;
    expect(checks.find((check) => check.id === "scope")?.state).toBe("blocking");
  });

  it("blocks scope when the project has no description", () => {
    const project = completeProject();
    project.description = "";
    expect(reportReadiness(project, "max").checks.find((check) => check.id === "scope")?.state).toBe("blocking");
  });

  it("passes asset coverage once an asset exists", () => {
    expect(reportReadiness(completeProject(), "max").checks.find((check) => check.id === "assets")?.state).toBe("passed");
  });

  it("blocks asset coverage for a project with no assets", () => {
    const project = makeProject({ items: [makeItem({ assets: [] })] });
    expect(reportReadiness(project, "max").checks.find((check) => check.id === "assets")?.state).toBe("blocking");
  });

  it("gives every check a stable id, a label and a valid state", () => {
    for (const check of reportReadiness(completeProject(), "max").checks) {
      expect(check.id).toBeTruthy();
      expect(check.label).toBeTruthy();
      // Correction 2: the check-state vocabulary is "passed" | "warning" | "blocking" — no "advisory".
      expect(["passed", "warning", "blocking"]).toContain(check.state);
    }
  });

  it("attaches source references to each check so claims stay traceable", () => {
    const scope = reportReadiness(completeProject(), "max").checks.find((check) => check.id === "scope");
    expect(scope?.sourceRefs.length).toBeGreaterThan(0);
  });

  const check = (project: Project, id: string) => reportReadiness(project, "max").checks.find((c) => c.id === id)!;

  describe("independent report review", () => {
    const withStudio = (owner: string | undefined, reviewer: string | undefined, status: "draft" | "inReview" | "approved" = "inReview") => {
      const project = completeProject();
      project.reportStudio = { ...reportStudioState(project), owner, reviewer, status };
      return project;
    };

    it("blocks approval while the reviewer also prepared the report, ignoring case and spacing", () => {
      const gate = check(withStudio("Alice", "  alice "), "review-assignment");
      expect(gate.state).toBe("blocking");
      expect(gate.detail).toMatch(/also prepared the report/);
    });

    it("passes a distinct reviewer and still blocks a missing one", () => {
      expect(check(withStudio("Alice", "Bob"), "review-assignment").state).toBe("passed");
      expect(check(withStudio(undefined, "Bob"), "review-assignment").state).toBe("passed");
      expect(check(withStudio("Alice", " "), "review-assignment").state).toBe("blocking");
    });

    // Its names are locked once approved, so blocking would force a new revision.
    it("keeps a report approved before the rule approved and current, with a warning", () => {
      const project = withStudio("Alice", "Alice", "approved");
      project.reportStudio!.baselineFingerprint = reportFingerprint(project, "max");
      expect(reportPublicationState(project, "max")).toEqual({ status: "approved", baselineCurrent: true });
      const gate = check(project, "review-assignment");
      expect(gate.state).toBe("warning");
      expect(gate.detail).toMatch(/next revision needs a different reviewer/);
    });

    it("moves the narrative inputs only while self-review blocks, never for an approved report", () => {
      const base = completeProject();
      const fp = (owner: string, status: "inReview" | "approved") => narrativeSourceFingerprint(
        { ...base, reportStudio: { ...reportStudioState(base), owner, reviewer: "Alice", status } }, "max", "engineering");
      expect(fp("Alice", "approved")).toBe(fp("Bob", "approved"));
      expect(fp("Alice", "inReview")).not.toBe(fp("Bob", "inReview"));
      expect(fp("Bob", "inReview")).toBe(fp("Bob", "approved"));
    });
  });

  describe("control evidence", () => {
    function evidenceRecord(over: Partial<TestEvidenceRecord> & Pick<TestEvidenceRecord, "id" | "executedAt" | "controlIds">): TestEvidenceRecord {
      return sealTestEvidence({
        title: `Evidence ${over.id}`, type: "integration", outcome: "passed", recordedAt: over.executedAt, recordedBy: "owner",
        componentIds: [], vulnerabilityIds: [], threatIds: [], ...over,
      });
    }

    function withEvidence(project: Project, records: TestEvidenceRecord[]): Project {
      project.continuousAssurance = { ...(project.continuousAssurance ?? ({} as never)), testEvidence: records } as Project["continuousAssurance"];
      return project;
    }

    it("passes with 'no controls carry evidence yet' when nothing has been recorded", () => {
      const c = check(makeProject(), "control-evidence");
      expect(c.state).toBe("passed");
      expect(c.detail).toBe("No controls carry evidence yet.");
    });

    it("warns when an implemented control has no passing evidence, citing the control", () => {
      const project = completeProject();
      project.controls[0].status = "implemented";
      const c = check(project, "control-evidence");
      expect(c.state).toBe("warning");
      expect(c.detail).toBe("1 control marked implemented or verified without passing evidence; 0 with failing latest evidence.");
      expect(c.sourceRefs).toEqual([{ kind: "control", id: "ctl-secure-boot", label: "Secure boot with rollback protection" }]);
    });

    it("passes once every implemented control has passing evidence", () => {
      const project = completeProject();
      project.controls[0].status = "implemented";
      withEvidence(project, [evidenceRecord({ id: "e1", executedAt: "2026-01-01T00:00:00.000Z", controlIds: ["ctl-secure-boot"], outcome: "passed" })]);
      const c = check(project, "control-evidence");
      expect(c.state).toBe("passed");
      expect(c.detail).toBe("Every implemented control has passing evidence.");
    });

    it("counts unverified and failing controls separately", () => {
      const project = completeProject();
      project.controls = [
        makeControl({ id: "ctl-1", title: "Control 1", status: "implemented" }),
        makeControl({ id: "ctl-2", title: "Control 2", status: "verified" }),
        makeControl({ id: "ctl-3", title: "Control 3", status: "proposed" }),
      ];
      withEvidence(project, [evidenceRecord({ id: "e3", executedAt: "2026-01-01T00:00:00.000Z", controlIds: ["ctl-3"], outcome: "failed" })]);
      const c = check(project, "control-evidence");
      expect(c.state).toBe("warning");
      expect(c.detail).toBe("2 controls marked implemented or verified without passing evidence; 1 with failing latest evidence.");
    });

    it("sits between treatment-decisions and architecture in the readiness check order", () => {
      const ids = reportReadiness(completeProject(), "max").checks.map((c) => c.id);
      expect(ids[ids.indexOf("control-evidence") - 1]).toBe("treatment-decisions");
      expect(ids[ids.indexOf("control-evidence") + 1]).toBe("architecture");
    });
  });

  /** completeProject() plus an assurance case that clears every clause 9.4–9.5 gate. */
  function assuredProject(): Project {
    const project = completeProject();
    const threatId = project.items[0].assets[0].threatScenarios[0].id;
    // attackVector + cal both set: a "fully assured" case includes the goal-cal gate
    // (which only fires once CAL determination has started -- attackVector chosen --
    // and not finished), not just coverage and claim checks. Leaving cal unset here
    // (with attackVector set) would trip the "goal-cal" warning and no longer describe
    // a project where "every assurance gate passes".
    const goal = newGoal({ statement: "The gateway shall reject unsigned firmware.", threatScenarioIds: [threatId], attackVector: "network", cal: "CAL2" });
    const claim = newClaim({
      statement: "Secure boot enforces signature verification.",
      goalId: goal.id,
      rationale: "Verified on bench hardware against a tampered image.",
    });
    project.assurance = { goals: [goal], claims: [claim] };
    return project;
  }

  /** A project whose only attack path is comfortably within the acceptable threshold. */
  function lowRiskProject(): Project {
    return makeProject({
      items: [makeItem({
        assets: [makeAsset({
          damageScenarios: [makeDamage({ impact: IMPACT(0) })],
          threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(1) })] })],
        })],
      })],
    });
  }

  describe("treatment-decision completeness", () => {
    it("blocks while an attack path above the threshold carries no decision, and names it", () => {
      const project = completeProject();
      const path = project.items[0].assets[0].threatScenarios[0].attackPaths[0];
      const gate = check(project, "treatment-decisions");
      expect(gate.state).toBe("blocking");
      expect(gate.detail).toContain("1 of 1");
      expect(gate.sourceRefs).toHaveLength(1);
      expect(gate.sourceRefs[0].kind).toBe("attackPath");
      expect(gate.sourceRefs[0].id).toBe(path.id);
    });

    it("stays blocking when a decision exists but its rationale is blank", () => {
      // The distinction treatmentComplete draws: a recorded option with no rationale is
      // not a decision an auditor can read. A gate reading `!!path.treatment` would pass here.
      const project = completeProject();
      project.items[0].assets[0].threatScenarios[0].attackPaths[0].treatment = { option: "retain", rationale: "   " };
      expect(check(project, "treatment-decisions").state).toBe("blocking");
    });

    it("passes once the decision carries a real rationale, still citing the path", () => {
      const project = completeProject();
      const path = project.items[0].assets[0].threatScenarios[0].attackPaths[0];
      path.treatment = { option: "reduce", rationale: "Rollback-protected secure boot verified on bench hardware." };
      const gate = check(project, "treatment-decisions");
      expect(gate.state).toBe("passed");
      expect(gate.detail).toContain("Every attack path above the acceptable risk threshold (1)");
      expect(gate.sourceRefs.map((ref) => ref.id)).toEqual([path.id]);
    });

    it("passes with nothing to cite when no path exceeds the acceptable threshold", () => {
      const gate = check(lowRiskProject(), "treatment-decisions");
      expect(gate.state).toBe("passed");
      expect(gate.detail).toContain("These ratings do not require a formal treatment decision.");
      expect(gate.sourceRefs).toEqual([]);
    });

    it("gates on the project's risk model, not the default", () => {
      const project = makeProject({
        items: [makeItem({
          assets: [makeAsset({
            damageScenarios: [makeDamage({ impact: IMPACT(4) })],
            threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(1) })] })],
          })],
        })],
      });
      expect(check(project, "treatment-decisions").state).toBe("passed");
      const strictGate = check({ ...project, riskModel: STRICT_RISK_MODEL }, "treatment-decisions");
      expect(strictGate.state).toBe("blocking");
      expect(strictGate.sourceRefs).toHaveLength(1);
    });
  });

  describe("priority-risk treatment", () => {
    // Pins `isRiskAcceptable(risk, model)` at this gate's own call site (reporting.ts,
    // `highWithoutTreatment`): dropping the `model` argument there would silently keep
    // judging against the default's threshold of 2 regardless of the project's own model.
    it("passes for risk 4 with no mitigation once the project raises its threshold to 4, blocks by default", () => {
      const asset = makeAsset({
        damageScenarios: [makeDamage({ impact: IMPACT(4) })],
        threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(4) })] })],
      });
      const path = asset.threatScenarios[0].attackPaths[0];
      // AF 4, impact 5 -> risk 4 under the default matrix, which LENIENT_RISK_MODEL reuses.
      expect(attackPathRisk(asset, path, "max")).toBe(4);
      const project = makeProject({ items: [makeItem({ assets: [asset] })] });
      expect(check(project, "treatment").state).toBe("blocking");
      expect(check({ ...project, riskModel: LENIENT_RISK_MODEL }, "treatment").state).toBe("passed");
    });

    it("does not count a rejected-only control as treatment for the gate", () => {
      const threat = makeThreat({
        attackPaths: [makeAttackPath({ feasibility: FEAS(5) })],
        controlLinks: [makeControlLink({ controlId: "ctl-rejected" })],
      });
      const project = makeProject({
        controls: [makeControl({ id: "ctl-rejected", status: "rejected" })],
        items: [makeItem({ assets: [makeAsset({ damageScenarios: [makeDamage({ impact: IMPACT(4) })], threatScenarios: [threat] })] })],
      });
      expect(check(project, "treatment").state).toBe("blocking");
    });
  });

  describe("priority-risk treatment — readiness policy", () => {
    function withVerifiedEvidence(project: Project, controlId: string): Project {
      project.continuousAssurance = {
        ...(project.continuousAssurance ?? ({} as never)),
        testEvidence: [sealTestEvidence({
          id: "evidence_1", title: "Bench test", type: "integration", outcome: "passed",
          executedAt: "2026-01-01T00:00:00.000Z", recordedAt: "2026-01-01T00:00:00.000Z", recordedBy: "owner",
          componentIds: [], vulnerabilityIds: [], threatIds: [], controlIds: [controlId],
        })],
      } as Project["continuousAssurance"];
      return project;
    }

    it("blocks with the strict detail for a proposed-only control, and passes with the strict detail once verified with passing evidence", () => {
      const project: Project = { ...completeProject(), readinessPolicy: { treatment: "verified" } };
      const gate = check(project, "treatment");
      expect(gate.state).toBe("blocking");
      expect(gate.detail).toBe("1 risk has no verified, tested control.");

      project.controls![0].status = "verified";
      withVerifiedEvidence(project, "ctl-secure-boot");
      const passedGate = check(project, "treatment");
      expect(passedGate.state).toBe("passed");
      expect(passedGate.detail).toBe("Every assessed risk above the acceptance threshold has a verified control with passing evidence.");
    });

    it("leaves the default policy's detail strings unchanged", () => {
      const project = completeProject();
      expect(check(project, "treatment")).toMatchObject({
        state: "passed",
        detail: "Every assessed risk above the acceptance threshold has a proposed treatment.",
      });
      project.items[0].assets[0].threatScenarios[0].controlLinks = [];
      expect(check(project, "treatment")).toMatchObject({
        state: "blocking",
        detail: "1 risk has no mitigation.",
      });
    });
  });

  describe("cybersecurity assurance case", () => {
    it("blocks on an uncovered high or critical threat and cites that threat", () => {
      const project = completeProject(); // one critical threat, no goals at all
      const threatId = project.items[0].assets[0].threatScenarios[0].id;
      const gate = check(project, "assurance-case");
      expect(gate.state).toBe("blocking");
      expect(gate.detail).toContain("Cybersecurity goal coverage");
      expect(gate.sourceRefs.some((ref) => ref.kind === "threat" && ref.id === threatId)).toBe(true);
    });

    it("blocks on a goal with no supporting claim and cites that goal", () => {
      const project = completeProject();
      const threatId = project.items[0].assets[0].threatScenarios[0].id;
      // No attackVector set, so this goal can't trip the separate "goal-cal" warning
      // either (that check requires CAL determination to have started) -- this is
      // purely a claim-coverage test.
      const goal = newGoal({ statement: "The gateway shall reject unsigned firmware.", threatScenarioIds: [threatId] });
      project.assurance = { goals: [goal], claims: [] };
      const gate = check(project, "assurance-case");
      expect(gate.state).toBe("blocking");
      expect(gate.detail).toContain("Claim coverage");
      expect(gate.sourceRefs).toEqual([
        { kind: "cybersecurityGoal", id: goal.id, label: "The gateway shall reject unsigned firmware." },
      ]);
    });

    it("blocks on an accepted claim with no rationale and cites that claim", () => {
      // assuranceReadiness's "claim-acceptance" backstop: reachable only by data that did
      // not go through acceptClaim (a direct mutation, an imported project).
      const project = assuredProject();
      const claim = project.assurance!.claims[0];
      claim.status = "accepted";
      claim.rationale = "";
      const gate = check(project, "assurance-case");
      expect(gate.state).toBe("blocking");
      expect(gate.sourceRefs.some((ref) => ref.kind === "cybersecurityClaim" && ref.id === claim.id)).toBe(true);
    });

    it("is advisory, not blocking, when a goal is otherwise complete but has no CAL — and cites it as a goal, not a claim", () => {
      // assuranceCheckRefs' fallback branch maps every check id it doesn't recognize to
      // "cybersecurityClaim" — "goal-cal" is goal-scoped, so it must be listed alongside
      // "goal-definition" / "goal-claim-coverage" there, or this ref comes back mislabeled.
      const project = assuredProject();
      project.assurance!.goals[0].cal = undefined;
      const gate = check(project, "assurance-case");
      expect(gate.state).toBe("warning");
      expect(gate.sourceRefs).toEqual([
        { kind: "cybersecurityGoal", id: project.assurance!.goals[0].id, label: "The gateway shall reject unsigned firmware." },
      ]);
    });

    it("cites a goal only once when two goal-scoped checks fire for it at the same time", () => {
      // A goal with an attack vector chosen (so goal-cal is eligible), no CAL and no
      // claim trips both "goal-claim-coverage" (blocking) and "goal-cal" (warning) for
      // the exact same goal. assuranceCheckRefs resolves each failing check
      // independently, so without a dedupe this goal would appear twice in one
      // traceability list — pre-existing before goal-cal existed too
      // ("goal-definition" + "goal-claim-coverage" can already double up a goal), just
      // rarer until almost every goal started tripping goal-cal.
      const project = completeProject();
      const threatId = project.items[0].assets[0].threatScenarios[0].id;
      const goal = newGoal({
        statement: "The gateway shall reject unsigned firmware.",
        threatScenarioIds: [threatId],
        attackVector: "network",
      });
      project.assurance = { goals: [goal], claims: [] };
      const gate = check(project, "assurance-case");
      expect(gate.state).toBe("blocking"); // goal-claim-coverage still wins the top-level state
      const goalRefs = gate.sourceRefs.filter((ref) => ref.kind === "cybersecurityGoal" && ref.id === goal.id);
      expect(goalRefs).toHaveLength(1);
    });

    it("is advisory, not blocking, when no assurance case has been started at all", () => {
      // No high or critical threat, so nothing is uncovered and every assurance gate
      // passes vacuously — but an empty case must not read as a satisfied one.
      const gate = check(lowRiskProject(), "assurance-case");
      expect(gate.state).toBe("warning");
      expect(gate.detail).toMatch(/has not been started/);
    });

    it("passes once every clause 9.4–9.5 gate passes, citing the goals and claims it passed on", () => {
      const project = assuredProject();
      const gate = check(project, "assurance-case");
      expect(gate.state).toBe("passed");
      expect(gate.sourceRefs.map((ref) => ref.kind)).toEqual(["cybersecurityGoal", "cybersecurityClaim"]);
      expect(gate.sourceRefs.map((ref) => ref.id))
        .toEqual([project.assurance!.goals[0].id, project.assurance!.claims[0].id]);
    });
  });

  describe("the report can no longer be approved over an open treatment decision", () => {
    // Reports.tsx refuses an "approved" status while `readiness.blockers > 0`. Before
    // these two gates existed, a project could reach zero blockers with every attack path
    // undecided and the assurance case failing — section 06 would report every gate passed
    // while section 07 printed "Undecided" rows immediately below it.
    function reviewedProject(): Project {
      const project = assuredProject();
      project.reportStudio = { ...reportStudioState(project), reviewer: "K. Alvarez" };
      return project;
    }

    it("leaves exactly the treatment-decision gate blocking when everything else is in order", () => {
      const readiness = reportReadiness(reviewedProject(), "max");
      expect(readiness.checks.filter((c) => c.state === "blocking").map((c) => c.id)).toEqual(["treatment-decisions"]);
    });

    it("clears the last blocker only once the decision is actually recorded", () => {
      const project = reviewedProject();
      project.items[0].assets[0].threatScenarios[0].attackPaths[0].treatment = {
        option: "reduce",
        rationale: "Rollback-protected secure boot verified on bench hardware.",
      };
      const readiness = reportReadiness(project, "max");
      expect(readiness.checks.filter((c) => c.state === "blocking")).toEqual([]);
      expect(readiness.blockers).toBe(0);
    });
  });
});

// Correction 1: priorityRisks emits one row per threat scenario across the whole
// project and encodes priority in `treatmentState`, rather than filtering by risk
// level. These tests replace the brief's "is empty when every threat is acceptable"
// / "surfaces high and critical threats" pair, which would fail against the real
// behavior (a low-risk project still yields one "acceptable" row, not []).
describe("priorityRisks", () => {
  it("returns a row per threat and marks a low-risk one acceptable", () => {
    const project = makeProject({
      items: [makeItem({
        assets: [makeAsset({
          damageScenarios: [makeDamage({ impact: IMPACT(0) })],
          threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(1) })] })],
        })],
      })],
    });
    const rows = priorityRisks(project, "max");
    expect(rows).toHaveLength(1);
    expect(rows[0].treatmentState).toBe("acceptable");
    expect(rows.filter((row) => row.risk !== null && row.risk >= 4)).toEqual([]);
  });

  it("marks an unmitigated high risk as a treatment gap", () => {
    const project = completeProject();
    project.items[0].assets[0].threatScenarios[0].controlLinks = [];
    const gap = priorityRisks(project, "max").find((row) => row.risk !== null && row.risk >= 4);
    expect(gap?.treatmentState).toBe("gap");
  });

  it("marks a mitigated high risk as covered", () => {
    const covered = priorityRisks(completeProject(), "max").find((row) => row.risk !== null && row.risk >= 4);
    expect(covered?.treatmentState).toBe("covered");
    expect(covered?.threatTitle).toBe("Firmware tampering");
  });

  it("uses the project's risk model, not the default", () => {
    const project = makeProject({
      items: [makeItem({
        assets: [makeAsset({
          damageScenarios: [makeDamage({ impact: IMPACT(4) })],
          threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(1) })] })],
        })],
      })],
    });
    const defaultRow = priorityRisks(project, "max")[0];
    expect(defaultRow).toMatchObject({ risk: 2, treatmentState: "acceptable" });
    const strictRow = priorityRisks({ ...project, riskModel: STRICT_RISK_MODEL }, "max")[0];
    expect(strictRow).toMatchObject({ risk: 5, treatmentState: "gap" });
  });

  // Pins `isRiskAcceptable(risk, model)` at this function's own call site (reporting.ts):
  // dropping the `model` argument there would silently keep judging against the default's
  // threshold of 2 regardless of the project's own model.
  it("marks risk 4 acceptable once the project raises its threshold to 4, a gap by default", () => {
    const asset = makeAsset({
      damageScenarios: [makeDamage({ impact: IMPACT(4) })],
      threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(4) })] })],
    });
    const path = asset.threatScenarios[0].attackPaths[0];
    // AF 4, impact 5 -> risk 4 under the default matrix, which LENIENT_RISK_MODEL reuses.
    expect(attackPathRisk(asset, path, "max")).toBe(4);
    const project = makeProject({ items: [makeItem({ assets: [asset] })] });
    expect(priorityRisks(project, "max")[0].treatmentState).toBe("gap");
    expect(priorityRisks({ ...project, riskModel: LENIENT_RISK_MODEL }, "max")[0].treatmentState).toBe("acceptable");
  });
});

describe("priorityRisks — readiness policy", () => {
  it("marks a proposed control's high risk as a gap under the strict policy, and covered once verified with passing evidence", () => {
    const project: Project = { ...completeProject(), readinessPolicy: { treatment: "verified" } };
    const threatId = project.items[0].assets[0].threatScenarios[0].id;
    const gapRow = priorityRisks(project, "max").find((row) => row.threatId === threatId);
    expect(gapRow?.treatmentState).toBe("gap");

    project.controls![0].status = "verified";
    project.continuousAssurance = {
      ...(project.continuousAssurance ?? ({} as never)),
      testEvidence: [sealTestEvidence({
        id: "evidence_1", title: "Bench test", type: "integration", outcome: "passed",
        executedAt: "2026-01-01T00:00:00.000Z", recordedAt: "2026-01-01T00:00:00.000Z", recordedBy: "owner",
        componentIds: [], vulnerabilityIds: [], threatIds: [], controlIds: ["ctl-secure-boot"],
      })],
    } as Project["continuousAssurance"];
    const coveredRow = priorityRisks(project, "max").find((row) => row.threatId === threatId);
    expect(coveredRow?.treatmentState).toBe("covered");
  });
});

describe("reportClaims", () => {
  it("returns claims with unique ids", () => {
    const ids = reportClaims(completeProject(), "max").map((claim) => claim.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("gives every claim a non-empty statement", () => {
    for (const claim of reportClaims(completeProject(), "max")) {
      expect(claim.statement.trim().length).toBeGreaterThan(0);
    }
  });

  it("is deterministic for the same project", () => {
    const project = completeProject();
    expect(reportClaims(project, "max")).toEqual(reportClaims(project, "max"));
  });

  it("includes the treatment-decision completeness and assurance-coverage claims", () => {
    const ids = reportClaims(completeProject(), "max").map((claim) => claim.id);
    expect(ids).toContain("C-008");
    expect(ids).toContain("C-009");
  });

  describe("C-002 risk posture", () => {
    // The statement used to gate on a fixed `risk >= 4` ("rated high or critical"),
    // independent of the project's own model. `ACCEPTABLE_MAX_OPTIONS` goes up to 4, so a
    // project that raises its threshold to 4 makes a risk-4 scenario acceptable -- the fixed
    // band would still claim it "requires an explicit treatment decision".
    it("does not claim a decision is required once the project's threshold accepts the scenario's risk", () => {
      // AF 4 x impact 5 (IMPACT(4) => safety 4, impactValue 5): risk 4 under the default
      // matrix, which `LENIENT_RISK_MODEL` reuses -- and 4 is exactly its acceptableMax.
      const asset = makeAsset({
        damageScenarios: [makeDamage({ impact: IMPACT(4) })],
        threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(4) })] })],
      });
      const project = makeProject({ items: [makeItem({ assets: [asset] })], riskModel: LENIENT_RISK_MODEL });
      const claim = reportClaims(project, "max").find((c) => c.id === "C-002")!;
      expect(claim.statement).toContain("0 threat scenarios are above the acceptable risk threshold (risk value > 4)");
      expect(claim.statement).not.toContain("requires an explicit treatment decision");
      expect(claim.statement).not.toContain("require an explicit treatment decision");
    });

    // AF 1 x impact 2 (IMPACT(1) => safety 1, impactValue 2): risk 1 by default (fully
    // acceptable, no obligation at all) but risk 2 under `STRICT_RISK_MODEL` -- above its
    // acceptableMax of 1. A fixed `risk >= 4` filter would never count this scenario at any
    // threshold; the project's own threshold must.
    it("counts a risk-2 threat scenario once the project's threshold makes it unacceptable", () => {
      const asset = makeAsset({
        damageScenarios: [makeDamage({ impact: IMPACT(1) })],
        threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(1) })] })],
      });
      const project = makeProject({ items: [makeItem({ assets: [asset] })], riskModel: STRICT_RISK_MODEL });
      const claim = reportClaims(project, "max").find((c) => c.id === "C-002")!;
      expect(claim.statement).toContain("1 threat scenario is above the acceptable risk threshold (risk value > 1); it requires an explicit treatment decision");
    });

    // Pins `isRiskAcceptable(risk.risk, model)` at this claim's own `sourceRefs` call site
    // (reporting.ts): dropping the `model` argument there would silently keep citing the
    // threat regardless of the project's own model, even though the statement above it
    // already reads 0.
    it("cites the threat in sourceRefs by default, drops it once the project's threshold accepts risk 4", () => {
      const asset = makeAsset({
        damageScenarios: [makeDamage({ impact: IMPACT(4) })],
        threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(4) })] })],
      });
      const threatId = asset.threatScenarios[0].id;
      const path = asset.threatScenarios[0].attackPaths[0];
      // AF 4, impact 5 -> risk 4 under the default matrix, which LENIENT_RISK_MODEL reuses.
      expect(attackPathRisk(asset, path, "max")).toBe(4);
      const project = makeProject({ items: [makeItem({ assets: [asset] })] });
      const defaultClaim = reportClaims(project, "max").find((c) => c.id === "C-002")!;
      expect(defaultClaim.sourceRefs.map((ref) => ref.id)).toEqual([threatId]);
      const lenientClaim = reportClaims({ ...project, riskModel: LENIENT_RISK_MODEL }, "max").find((c) => c.id === "C-002")!;
      expect(lenientClaim.sourceRefs).toEqual([]);
    });
  });

  describe("C-007 treatment coverage", () => {
    // completeProject() has one proposed control linked to the threat above threshold --
    // treated under the default `active` policy, so it must not count as an open priority
    // risk there; the strict `verified` policy requires passing evidence, which this
    // project has none of, so the same threat opens a gap under it.
    it("counts the threat above threshold as an open priority risk under the strict policy, but not under the default", () => {
      const project: Project = { ...completeProject(), readinessPolicy: { treatment: "verified" } };
      const claim = reportClaims(project, "max").find((c) => c.id === "C-007")!;
      expect(claim.statement.startsWith("1 priority risk remains")).toBe(true);

      const defaultClaim = reportClaims(completeProject(), "max").find((c) => c.id === "C-007")!;
      expect(defaultClaim.statement.startsWith("1 priority risk remains")).toBe(false);
    });
  });

  describe("C-008 treatment-decision completeness", () => {
    it("is kind 'treatment' and references every attack path that requires treatment", () => {
      const claim = reportClaims(completeProject(), "max").find((c) => c.id === "C-008")!;
      expect(claim.kind).toBe("treatment");
      expect(claim.sourceRefs.length).toBeGreaterThan(0);
      expect(claim.sourceRefs.every((ref) => ref.kind === "attackPath")).toBe(true);
    });

    it("reports the path as undecided when no risk-treatment decision is recorded", () => {
      // completeProject() has a mitigation *record* but no formal RiskTreatmentDecision —
      // C-007 tracks the former, C-008 tracks the latter; they must not read the same signal.
      const claim = reportClaims(completeProject(), "max").find((c) => c.id === "C-008")!;
      expect(claim.statement).toContain("0 of 1");
      expect(claim.statement).toContain("leaving 1 undecided");
    });

    it("reflects a recorded decision once one exists", () => {
      const project = completeProject();
      project.items[0].assets[0].threatScenarios[0].attackPaths[0].treatment = {
        option: "reduce",
        rationale: "Rollback-protected secure boot verified in bench test.",
      };
      const claim = reportClaims(project, "max").find((c) => c.id === "C-008")!;
      expect(claim.statement).toContain("1 of 1");
      expect(claim.statement).not.toContain("undecided");
    });

    it("states no treatment is required when every risk is acceptable", () => {
      const project = makeProject({
        items: [makeItem({
          assets: [makeAsset({
            damageScenarios: [makeDamage({ impact: IMPACT(0) })],
            threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(1) })] })],
          })],
        })],
      });
      const claim = reportClaims(project, "max").find((c) => c.id === "C-008")!;
      expect(claim.statement).toContain("These ratings do not require a formal treatment decision.");
      expect(claim.sourceRefs).toEqual([]);
    });
  });

  describe("C-009 assurance coverage", () => {
    it("is kind 'assurance' and reports no goals or claims for a project with an empty assurance workspace", () => {
      const project = completeProject();
      const claim = reportClaims(project, "max").find((c) => c.id === "C-009")!;
      expect(claim.kind).toBe("assurance");
      expect(claim.statement).toMatch(/not yet been started/);
      expect(claim.sourceRefs).toMatchObject([{ kind: "threat", id: project.items[0].assets[0].threatScenarios[0].id }]);
      expect(claim.statement).toContain("has no cybersecurity goal");
    });

    it("references every recorded goal and claim once the assurance workspace has content", () => {
      const project = completeProject();
      const threatId = project.items[0].assets[0].threatScenarios[0].id;
      const goal = newGoal({ statement: "The gateway shall reject unsigned firmware.", threatScenarioIds: [threatId] });
      const claim = newClaim({ statement: "Secure boot enforces signature verification.", goalId: goal.id, rationale: "Verified in bench test." });
      project.assurance = { goals: [goal], claims: [claim] };

      const reportClaim = reportClaims(project, "max").find((c) => c.id === "C-009")!;
      expect(reportClaim.statement).toContain("1 cybersecurity goal");
      expect(reportClaim.statement).toContain("1 cybersecurity claim");
      expect(reportClaim.sourceRefs).toHaveLength(2);
      expect(reportClaim.sourceRefs.some((ref) => ref.kind === "cybersecurityGoal" && ref.id === goal.id)).toBe(true);
      expect(reportClaim.sourceRefs.some((ref) => ref.kind === "cybersecurityClaim" && ref.id === claim.id)).toBe(true);
    });

    it("marks the exact unsupported goal when two goals share a statement", () => {
      const supported = newGoal({ statement: "Display timing" });
      const unsupported = newGoal({ statement: supported.statement });
      const project = completeProject();
      project.assurance = { goals: [supported, unsupported], claims: [
        newClaim({ goalId: supported.id, statement: "Display timing reviewed" }),
        newClaim({ goalId: unsupported.id, statement: "Earlier observation", status: "rejected" }),
      ] };
      const sources = reportClaims(project, "max").find(claim => claim.id === "C-009")!.sourceRefs;
      expect(sources.filter(ref => ref.label.includes("No supporting claim")).map(ref => ref.id)).toEqual([unsupported.id]);
    });

    it("names an uncovered threat and an unclaimed goal in the statement", () => {
      const project = completeProject();
      // A goal that links to no threat scenario at all — so the one high/critical threat
      // in completeProject() stays uncovered, and the goal itself carries no claim.
      project.assurance = { goals: [newGoal({ statement: "Untargeted goal", threatScenarioIds: [] })], claims: [] };
      const claim = reportClaims(project, "max").find((c) => c.id === "C-009")!;
      expect(claim.statement).toContain("1 threat scenario above the acceptable risk threshold");
      expect(claim.statement).toContain("still lacks a covering goal");
      expect(claim.statement).toContain("1 goal still lacks a supporting claim");
    });

    it("keeps only the uncovered scenario in the claim sources when titles match", () => {
      const project = completeProject();
      const asset = project.items[0].assets[0];
      const first = asset.threatScenarios[0];
      const second = makeThreat({ title: first.title, attackPaths: [makeAttackPath({ feasibility: FEAS(5) })] });
      asset.threatScenarios.push(second);
      const goal = newGoal({ statement: "Keep display settings consistent", threatScenarioIds: [second.id] });
      project.assurance = { goals: [goal], claims: [] };
      const uncovered = () => reportClaims(project, "max").find(c => c.id === "C-009")!.sourceRefs.filter(ref => ref.kind === "threat");
      expect(uncovered()).toEqual([{ kind: "threat", id: first.id, label: first.title }]);
      goal.threatScenarioIds.push(first.id);
      expect(uncovered()).toEqual([]);
    });

    // Pins the count and the label together, not the literal alone: `uncoveredThreatCount`
    // (this claim's population) and the "above the acceptable risk threshold" wording both
    // come from the same "goal-coverage" readiness check, but nothing before this test
    // asserted a *strict*-model population -- a low risk value the project's own threshold
    // still rejects, which a fixed `risk >= 4` reading would have missed entirely.
    it("counts a risk-2 uncovered threat once a strict project's threshold rejects it", () => {
      // AF 1 x impact 2 (IMPACT(1) => safety 1, impactValue 2): risk 1 by default (no goal
      // coverage required) but risk 2 under `STRICT_RISK_MODEL` -- above its acceptableMax
      // of 1, so it needs a covering cybersecurity goal. No goals are recorded at all.
      const asset = makeAsset({
        damageScenarios: [makeDamage({ impact: IMPACT(1) })],
        threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(1) })] })],
      });
      const project = makeProject({ items: [makeItem({ assets: [asset] })], riskModel: STRICT_RISK_MODEL });
      // C-009's statement only reports coverage once the assurance workspace has content at
      // all (`assuranceCounts.goalCount || assuranceCounts.claimCount`) -- an untargeted goal
      // gives it that content without covering the threat, same as the default-model test
      // just above.
      project.assurance = { goals: [newGoal({ statement: "Untargeted goal", threatScenarioIds: [] })], claims: [] };
      const claim = reportClaims(project, "max").find((c) => c.id === "C-009")!;
      expect(claim.statement).toContain("1 threat scenario above the acceptable risk threshold still lacks a covering goal");
    });
  });
});

describe("treatmentDecisionRows", () => {
  it("returns one row per attack path whose initial risk exceeds the acceptable threshold", () => {
    const rows = treatmentDecisionRows(completeProject(), "max");
    expect(rows).toHaveLength(1);
    expect(rows[0].initialRisk).toBe(5);
    expect(rows[0].hasDecision).toBe(false);
    expect(rows[0].decisionComplete).toBe(false);
    // No treatment recorded: a report cannot claim a residual assessment.
    expect(rows[0].residualRisk).toBeNull();
  });

  it("excludes attack paths within the acceptable risk threshold", () => {
    const project = makeProject({
      items: [makeItem({
        assets: [makeAsset({
          damageScenarios: [makeDamage({ impact: IMPACT(0) })],
          threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(1) })] })],
        })],
      })],
    });
    expect(treatmentDecisionRows(project, "max")).toEqual([]);
  });

  it("carries the recorded option, rationale and a lower residual risk once a decision improves the rating", () => {
    const project = completeProject();
    project.items[0].assets[0].threatScenarios[0].attackPaths[0].treatment = {
      option: "reduce",
      rationale: "Signed firmware with rollback protection.",
      residualFeasibility: FEAS(1),
    };
    const [row] = treatmentDecisionRows(project, "max");
    expect(row.hasDecision).toBe(true);
    expect(row.decisionComplete).toBe(true);
    expect(row.option).toBe("reduce");
    expect(row.rationale).toBe("Signed firmware with rollback protection.");
    expect(row.residualRisk).toBeLessThan(row.initialRisk);
  });

  it("is deterministic for the same project", () => {
    const project = completeProject();
    expect(treatmentDecisionRows(project, "max")).toEqual(treatmentDecisionRows(project, "max"));
  });

  // Pins `isRiskAcceptable(initialRisk, model)` at this function's own call site
  // (reporting.ts): dropping the `model` argument there would silently keep judging against
  // the default's threshold of 2 regardless of the project's own model.
  it("excludes risk 4 once the project raises its threshold to 4, includes it by default", () => {
    const asset = makeAsset({
      damageScenarios: [makeDamage({ impact: IMPACT(4) })],
      threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(4) })] })],
    });
    const path = asset.threatScenarios[0].attackPaths[0];
    // AF 4, impact 5 -> risk 4 under the default matrix, which LENIENT_RISK_MODEL reuses.
    expect(attackPathRisk(asset, path, "max")).toBe(4);
    const project = makeProject({ items: [makeItem({ assets: [asset] })] });
    expect(treatmentDecisionRows(project, "max")).toHaveLength(1);
    expect(treatmentDecisionRows({ ...project, riskModel: LENIENT_RISK_MODEL }, "max")).toHaveLength(0);
  });
});

describe("reportExport", () => {
  it("carries the assurance state and treatment decisions as explicit top-level fields", () => {
    const project = completeProject();
    const threatId = project.items[0].assets[0].threatScenarios[0].id;
    project.assurance = { goals: [newGoal({ statement: "Goal", threatScenarioIds: [threatId] })], claims: [] };
    const bundle = reportExport(project, "max");
    expect(bundle.assurance.goals).toHaveLength(1);
    expect(bundle.assurance.summary.goalCount).toBe(1);
    expect(bundle.treatmentDecisions).toHaveLength(1);
    expect(bundle.treatmentDecisions[0].initialRisk).toBe(5);
  });

  it("retains saved decisions after reassessment without counting them as required", () => {
    const project = completeProject();
    const paths = project.items[0].assets[0].threatScenarios[0].attackPaths;
    const path = paths[0];
    path.feasibility = FEAS(4);
    path.treatment = { option: "retain", rationale: "Reviewed the bench result.", decidedBy: "Bench reviewer", residualFeasibility: FEAS(1) };
    paths.push(makeAttackPath({ feasibility: FEAS(1) }));
    expect(reportExport(project, "max").treatmentDecisions.map(row => row.pathId)).toEqual([path.id]);

    project.riskModel = LENIENT_RISK_MODEL;
    const within = reportExport(project, "max");
    expect(within.treatmentDecisions).toEqual([]);
    expect(within.additionalTreatmentDecisions).toHaveLength(1);
    expect(within.additionalTreatmentDecisions[0]).toMatchObject({ pathId: path.id, initialRisk: 4, thresholdStatus: "within-threshold", residualRisk: 2, rationale: path.treatment.rationale });
    expect(within.readiness.checks.find(check => check.id === "treatment-decisions")?.state).toBe("passed");
    expect(within.claims.find(claim => claim.id === "C-008")?.sourceRefs).toEqual([]);

    path.feasibility.equipment = null;
    const reopened = reportExport(project, "max");
    expect(reopened.treatmentDecisions).toEqual([]);
    expect(reopened.additionalTreatmentDecisions).toHaveLength(1);
    expect(reopened.additionalTreatmentDecisions[0]).toMatchObject({ pathId: path.id, initialRisk: null, thresholdStatus: "unassessed", residualNote: "Initial assessment incomplete", decidedBy: "Bench reviewer" });
    expect(reopened.additionalTreatmentDecisions[0]).not.toHaveProperty("residualRisk");
    expect(reopened.readiness.checks.find(check => check.id === "treatment-decisions")?.state).toBe("warning");
    expect(generateReport(project, "max")).toContain("| Needs assessment | Retain | Yes | Reviewed the bench result. | Bench reviewer | — | Initial assessment incomplete |");
  });

  it("renders the CAL table from the exported CAL_TABLE constant, not a hand-copied duplicate", () => {
    const bundle = reportExport(completeProject(), "max");
    expect(bundle.calTable.table).toBe(CAL_TABLE);
    expect(bundle.calTable.qualifier).toMatch(/Annex E/);
    expect(bundle.calTable.qualifier).not.toMatch(/not verified/i);
    expect(bundle.calTable.qualifier).toMatch(/verified against the standard text/);
  });

  it("omits residualRisk from a treatment decision row with no recorded decision, rather than shipping a placeholder", () => {
    // treatmentDecisionRows itself always computes a real residualRisk (it falls back to
    // the initial ratings) -- reportExport's own JSON shape is what must not carry it
    // through when hasDecision is false, since a JSON consumer has no JSDoc telling it
    // the field is meaningless here.
    const bundle = reportExport(completeProject(), "max");
    const [row] = bundle.treatmentDecisions;
    expect(row.hasDecision).toBe(false);
    expect("residualRisk" in row).toBe(false);
    expect(row.residualRisk).toBeUndefined();
  });

  it("carries residualRisk on a treatment decision row once a decision is recorded", () => {
    const project = completeProject();
    project.items[0].assets[0].threatScenarios[0].attackPaths[0].treatment = {
      option: "reduce",
      rationale: "Signed firmware with rollback protection.",
      residualFeasibility: FEAS(1),
    };
    const bundle = reportExport(project, "max");
    const [row] = bundle.treatmentDecisions;
    expect(row.hasDecision).toBe(true);
    expect("residualRisk" in row).toBe(true);
    expect(row.residualRisk).toBe(residualRisk(project.items[0].assets[0], project.items[0].assets[0].threatScenarios[0].attackPaths[0], "max"));
  });

  it("is deterministic for the same project, ignoring the generation timestamp", () => {
    const project = completeProject();
    const a = reportExport(project, "max");
    const b = reportExport(project, "max");
    expect({ ...a, meta: { ...a.meta, generatedAt: "" } }).toEqual({ ...b, meta: { ...b.meta, generatedAt: "" } });
  });
});

describe("generateReport — cybersecurity assurance case and CAL table", () => {
  it("includes the assurance-case section with goals, claims and treatment decisions", () => {
    const md = generateReport(completeProject(), "max");
    expect(md).toContain("Cybersecurity assurance case");
    expect(md).toContain("Cybersecurity goals");
    expect(md).toContain("Cybersecurity claims");
    expect(md).toContain("Risk treatment decisions");
    expect(md).toContain("Firmware tampering");
  });

  it("prints the CAL table with every cell value from the exported CAL_TABLE constant", () => {
    const md = generateReport(completeProject(), "max");
    for (const row of Object.values(CAL_TABLE)) {
      for (const cal of Object.values(row)) {
        expect(md).toContain(cal);
      }
    }
  });

  it("carries the Annex E qualifier and the verification note near the CAL content", () => {
    const project = completeProject();
    const threatId = project.items[0].assets[0].threatScenarios[0].id;
    // A goal WITH a CAL so the goal-row label in the Markdown assurance table is covered too.
    project.assurance = { goals: [newGoal({ statement: "Goal", threatScenarioIds: [threatId], attackVector: "adjacent", cal: "CAL4" })], claims: [] };
    const md = generateReport(project, "max");
    expect(md).toMatch(/CAL4 \(Annex E\)/);
    expect(md).toMatch(/Annex E/);
    expect(md).not.toMatch(/Annex D/);
    expect(md).toMatch(/verified against the standard text/);
    expect(md).not.toMatch(/not verified/i);
  });

  // `\\ ` in a JS string literal is an identity escape -- `\ ` (one backslash) alone
  // drops the backslash silently, rendering "AF  Impact" (a double space) instead of
  // the intended "AF \ Impact". Both markdown table headers had this bug; both are
  // fixed the same way, and nothing else in this suite renders these literal headers,
  // so reverting either fix leaves the rest of the suite green. Written as `\\` here
  // (an escaped backslash) so the runtime string this test compares against actually
  // contains one literal backslash, matching generateReport's real output.
  it("escapes the backslash in both markdown table headers (risk matrix and CAL table)", () => {
    const md = generateReport(completeProject(), "max");
    expect(md).toContain("| AF \\ Impact | 1 | 2 | 3 | 4 | 5 |");
    expect(md).toContain("| Impact band \\ Attack vector | Network | Adjacent network | Local | Physical |");
  });

  it("does not throw and stays informative for a project with no assurance data (pre-Phase-3 fixture)", () => {
    const fixture = loadPrePhase3Fixture();
    expect(() => generateReport(fixture, "max")).not.toThrow();
    const md = generateReport(fixture, "max");
    expect(md).toContain("No cybersecurity goals are recorded");
    expect(md).toContain("No cybersecurity claims are recorded");
  });

  // Regression: the local `push` helper takes exactly one string argument, so
  // `push(...someArray)` silently drops every element past the first — JS discards
  // extra arguments to a fixed-arity function rather than erroring. That bug shipped
  // in the first draft of this section: given 6 real attack paths where 5 exceed the
  // acceptable risk threshold, only the first row ever reached the markdown. A
  // substring check like `toContain("Risk treatment decisions")` cannot catch this —
  // the heading is present either way — so this test counts actual data rows.
  it("prints one Risk treatment decisions row per attack path requiring treatment, not just the first", () => {
    const fixture = loadPrePhase3Fixture();
    const rows = treatmentDecisionRows(fixture, "max");
    expect(rows.length).toBe(5); // sanity: the fixture really has 5, not 0 or 1
    const md = generateReport(fixture, "max");
    const start = md.indexOf("### Risk treatment decisions");
    const end = md.indexOf("_Cybersecurity Assurance Levels above");
    const section = md.slice(start, end);
    for (const row of rows) {
      expect(section).toContain(`${row.threatTitle} / ${row.pathTitle}`);
    }
    const lines = section.split("\n");
    const separatorIndex = lines.findIndex((line) => line.startsWith("|---"));
    const dataLines = lines.slice(separatorIndex + 1).filter((line) => line.startsWith("| "));
    expect(dataLines.length).toBe(5);
  });

  // Same regression, same fixed-arity `push` bug, pre-existing in section 4 (not new
  // to Task 9) but touched by this task's edits to the same function.
  it("lists every open high/critical threat in section 4, not just the first", () => {
    const project = makeProject({
      items: [makeItem({
        assets: [
          makeAsset({
            name: "Asset A",
            damageScenarios: [makeDamage({ impact: IMPACT(4) })],
            threatScenarios: [makeThreat({ title: "Threat Alpha", attackPaths: [makeAttackPath({ feasibility: FEAS(5) })] })],
          }),
          makeAsset({
            name: "Asset B",
            damageScenarios: [makeDamage({ impact: IMPACT(4) })],
            threatScenarios: [makeThreat({ title: "Threat Beta", attackPaths: [makeAttackPath({ feasibility: FEAS(5) })] })],
          }),
        ],
      })],
    });
    const md = generateReport(project, "max");
    const start = md.indexOf("## 4. Risk treatment");
    const end = md.indexOf("## 5. Cybersecurity assurance case");
    const section = md.slice(start, end);
    expect(section).toContain("Threat Alpha");
    expect(section).toContain("Threat Beta");
  });
});

describe("generateReport — a cybersecurity claim whose goal was deleted", () => {
  /** The three link states a claim can be in: resolved, severed, never linked. */
  function projectWithClaimLinkStates(): Project {
    const project = completeProject();
    const threatId = project.items[0].assets[0].threatScenarios[0].id;
    const goal = newGoal({ statement: "The gateway shall reject unsigned firmware.", threatScenarioIds: [threatId] });
    project.assurance = {
      goals: [goal],
      claims: [
        newClaim({ statement: "Linked claim", goalId: goal.id, rationale: "Bench tested." }),
        // Points at a goal that is not in `goals` — the state an engineer leaves behind
        // by deleting a cybersecurity goal that claims still reference.
        newClaim({ statement: "Orphaned claim", goalId: "goal_deleted_by_an_engineer", rationale: "Bench tested." }),
        newClaim({ statement: "Unlinked claim", rationale: "Bench tested." }),
      ],
    };
    return project;
  }

  /** The "Supports goal" cell of one claim row in the exported markdown table. */
  function supportsCell(md: string, statement: string): string {
    const section = md.slice(md.indexOf("### Cybersecurity claims"), md.indexOf("### Risk treatment decisions"));
    const row = section.split("\n").find((line) => line.startsWith(`| ${statement} |`));
    expect(row, `no markdown row for claim "${statement}"`).toBeTruthy();
    // | claim | status | supports goal | rationale |
    return row!.split("|").map((cell) => cell.trim())[3];
  }

  it("names the goal when the link resolves", () => {
    const md = generateReport(projectWithClaimLinkStates(), "max");
    expect(supportsCell(md, "Linked claim")).toMatch(/^The gateway shall reject unsigned firmware\. · .+/);
  });

  it("prints an em dash only for a claim that never had a goal", () => {
    const md = generateReport(projectWithClaimLinkStates(), "max");
    expect(supportsCell(md, "Unlinked claim")).toBe("—");
  });

  it("flags a severed link instead of printing it as never linked", () => {
    const md = generateReport(projectWithClaimLinkStates(), "max");
    expect(supportsCell(md, "Orphaned claim")).toContain("Missing goal (deleted)");
    expect(supportsCell(md, "Orphaned claim")).not.toBe(supportsCell(md, "Unlinked claim"));
  });

  // CLAIM_STATUS_LABELS[claim.status], not the raw enum value -- every claim here
  // defaults to "draft" (newClaim's own default), so this fails the moment the label
  // lookup is reverted to printing the raw lowercase status.
  it("renders the claim status via CLAIM_STATUS_LABELS, not the raw lowercase enum value", () => {
    const md = generateReport(projectWithClaimLinkStates(), "max");
    const section = md.slice(md.indexOf("### Cybersecurity claims"), md.indexOf("### Risk treatment decisions"));
    const row = section.split("\n").find((line) => line.startsWith("| Linked claim |"));
    expect(row, "no markdown row for claim \"Linked claim\"").toBeTruthy();
    const statusCell = row!.split("|").map((cell) => cell.trim())[2];
    expect(statusCell).toBe("Draft");
    expect(statusCell).not.toBe("draft");
  });
});

describe("pre-Phase-3 project fixture — Task 9 exports stay additive", () => {
  it("treatmentDecisionRows does not throw and reports every row as undecided", () => {
    const fixture = loadPrePhase3Fixture();
    const rows = treatmentDecisionRows(fixture, "max");
    expect(rows.length).toBe(5);
    expect(rows.every((row) => row.hasDecision === false)).toBe(true);
  });

  it("reportExport does not throw and reports an empty assurance case", () => {
    const fixture = loadPrePhase3Fixture();
    const bundle = reportExport(fixture, "max");
    expect(bundle.assurance.goals).toEqual([]);
    expect(bundle.assurance.claims).toEqual([]);
    expect(bundle.treatmentDecisions.length).toBeGreaterThan(0);
  });

  it("reportClaims still includes C-008 and C-009 with real, non-empty statements", () => {
    const fixture = loadPrePhase3Fixture();
    const claims = reportClaims(fixture, "max");
    const c008 = claims.find((c) => c.id === "C-008")!;
    const c009 = claims.find((c) => c.id === "C-009")!;
    expect(c008.statement.trim().length).toBeGreaterThan(0);
    expect(c009.statement.trim().length).toBeGreaterThan(0);
    expect(c009.statement).toMatch(/not yet been started/);
  });

  it("leaves the fixture deeply unchanged after every Task 9 function runs against it", () => {
    const fixture = loadPrePhase3Fixture();
    const before = JSON.parse(JSON.stringify(fixture));

    reportClaims(fixture, "max");
    generateReport(fixture, "max");
    reportExport(fixture, "max");
    treatmentDecisionRows(fixture, "max");

    expect(fixture).toEqual(before);
  });
});

describe("deterministicNarrative", () => {
  it("produces a non-empty narrative for every audience", () => {
    const project = completeProject();
    for (const audience of ["executive", "engineering", "audit", "supplier"] as const) {
      expect(deterministicNarrative(project, audience, "max").trim().length).toBeGreaterThan(0);
    }
  });

  it("is deterministic — the same project yields identical text", () => {
    const project = completeProject();
    expect(deterministicNarrative(project, "engineering", "max")).toBe(deterministicNarrative(project, "engineering", "max"));
  });

  it("differentiates audiences", () => {
    const project = completeProject();
    expect(deterministicNarrative(project, "executive", "max")).not.toBe(deterministicNarrative(project, "engineering", "max"));
  });

  // The "mitigations are recorded" credit used to gate on the fixed high/critical band
  // (`priority`, `risk >= 4`), so a scenario above the threshold at a lower risk value could
  // never earn it -- and, worse, `gaps` (the "still lacks a mitigation" branch just above it)
  // was filtered through that same fixed band first, so a low-risk gap under a strict model
  // would silently fall through to this credit instead.
  it("credits mitigation coverage for a scenario above the acceptable threshold, not a fixed high/critical band", () => {
    // AF 1 x impact 2 (IMPACT(1) => safety 1, impactValue 2): risk 1 by default (nothing to
    // report) but risk 2 under `STRICT_RISK_MODEL` -- above its acceptableMax of 1. An active
    // mitigation on that threat means it is "covered", not a "gap".
    const asset = makeAsset({
      damageScenarios: [makeDamage({ impact: IMPACT(1) })],
      threatScenarios: [makeThreat({
        attackPaths: [makeAttackPath({ feasibility: FEAS(1) })],
        controlLinks: [makeControlLink({ controlId: "ctl-1" })],
      })],
    });
    const project = makeProject({ controls: [makeControl({ id: "ctl-1" })], items: [makeItem({ assets: [asset] })], riskModel: STRICT_RISK_MODEL });
    const narrative = deterministicNarrative(project, "engineering", "max");
    expect(narrative).toContain("Mitigations are recorded for every threat scenario above the acceptable risk threshold");
    expect(narrative).not.toContain("lack a proposed mitigation");
    expect(narrative).not.toContain("lacks a proposed mitigation");
  });
});

describe("deterministicNarrative — readiness policy", () => {
  it("uses the strict gap phrase and coverage sentence under the verified policy", () => {
    const project: Project = { ...completeProject(), readinessPolicy: { treatment: "verified" } };
    const gapNarrative = deterministicNarrative(project, "engineering", "max");
    expect(gapNarrative).toContain("a verified, tested control");
    expect(gapNarrative).not.toContain("a proposed mitigation");

    project.controls![0].status = "verified";
    project.continuousAssurance = {
      ...(project.continuousAssurance ?? ({} as never)),
      testEvidence: [sealTestEvidence({
        id: "evidence_1", title: "Bench test", type: "integration", outcome: "passed",
        executedAt: "2026-01-01T00:00:00.000Z", recordedAt: "2026-01-01T00:00:00.000Z", recordedBy: "owner",
        componentIds: [], vulnerabilityIds: [], threatIds: [], controlIds: ["ctl-secure-boot"],
      })],
    } as Project["continuousAssurance"];
    const coveredNarrative = deterministicNarrative(project, "engineering", "max");
    expect(coveredNarrative).toContain(
      "Verified controls with passing evidence cover every threat scenario above the acceptable risk threshold; residual-risk decisions still require engineering review.",
    );
  });
});

/**
 * The fingerprint must separate the two feasibility methods.
 *
 * This is the safety property the whole "average drives risk" change rests on: switching
 * the method changes risk ratings on existing projects, and the only thing stopping an
 * already-approved report from silently staying "current" over recomputed numbers is that
 * its fingerprint moves. `method` is in the hashed payload, but a review found that
 * removing it entirely was caught only incidentally, by the golden-hash migration test --
 * nothing asserted the property directly.
 */
describe("reportFingerprint separates the feasibility methods", () => {
  it("hashes max and average differently for the same project", () => {
    const project = completeProject();
    expect(reportFingerprint(project, "max")).not.toBe(reportFingerprint(project, "average"));
  });

  it("is still stable within a method", () => {
    // Guards the assertion above against passing for the wrong reason -- a fingerprint
    // that varied per call would satisfy "not equal" while meaning nothing.
    const project = completeProject();
    expect(reportFingerprint(project, "average")).toBe(reportFingerprint(project, "average"));
  });
});

/**
 * The reporting layer under `average` — the layer OEM cybersecurity teams sign.
 *
 * Before this block, the string "average" appeared in this file only in the fingerprint
 * tests above: `priorityRisks`, `reportClaims`, `reportReadiness`, `treatmentDecisionRows`
 * and `reportExport` were exercised solely under `max`, which is no longer the default. A
 * review proved the gap was live by reverting `priorityRisks` to a hardcoded "max" — all
 * 968 tests stayed green. A dead method parameter here would be invisible until a report
 * shipped.
 *
 * `reportExport` is the entry point chosen deliberately: it fans out to `reportReadiness`,
 * `reportClaims`, `priorityRisks` and `reportFingerprint` in one call, so pinning it
 * covers the fan-out rather than each leaf separately.
 */
describe("the reporting layer respects the feasibility method", () => {
  // The shared completeProject() fixture uses FEAS(5) — uniform metrics, so max and
  // average agree on it and it cannot tell the two apart. This grid is lopsided:
  // max = 5, mean = 9/5 = 1.8 -> 2.
  const LOPSIDED = { elapsedTime: 5, specialistExpertise: 1, knowledge: 1, windowOfOpportunity: 1, equipment: 1 };

  function lopsidedProject(): Project {
    return makeProject({
      items: [makeItem({
        assets: [makeAsset({
          name: "Central Gateway",
          // impactValue 3, deliberately: against feasibility 5 that is risk 3 (blocking,
          // since isRiskAcceptable is <= 2) and against feasibility 2 it is risk 2
          // (acceptable). The pair straddles the treatment gate's threshold, which is
          // what makes the gate assertion below meaningful rather than incidental.
          damageScenarios: [makeDamage({ impact: IMPACT(2) })],
          threatScenarios: [makeThreat({
            title: "Firmware tampering",
            attackPaths: [makeAttackPath({ feasibility: LOPSIDED })],
          })],
        })],
      })],
    });
  }

  it("stamps the method it was given into the export meta", () => {
    const project = lopsidedProject();
    expect(reportExport(project, "max").meta.feasibilityMethod).toBe("max");
    expect(reportExport(project, "average").meta.feasibilityMethod).toBe("average");
  });

  it("carries the method into the priority-risk values, not just the label", () => {
    // The label and the numbers coming apart is the specific failure this guards: a
    // report stating "average of the five recorded metrics" over max-computed tables.
    const project = lopsidedProject();
    const underMax = reportExport(project, "max").priorityRisks;
    const underAvg = reportExport(project, "average").priorityRisks;
    expect(underMax).toHaveLength(1);
    expect(underAvg).toHaveLength(1);
    expect(underMax[0].risk).toBeGreaterThan(underAvg[0].risk!);
  });

  it("carries the method into readiness, which gates publication", () => {
    const project = lopsidedProject();
    const gate = (method: "max" | "average") => {
      const check = reportExport(project, method).readiness.checks.find((c) => c.id === "treatment");
      if (!check) throw new Error("treatment check missing");
      return check;
    };
    // An untreated path that is high-risk under max but acceptable under average must
    // stop counting against the treatment gate — otherwise the gate and the risk table
    // in the same document disagree.
    expect(gate("max").state).toBe("blocking");
    expect(gate("average").state).toBe("passed");
    expect(gate("max").sourceRefs.length).toBeGreaterThan(gate("average").sourceRefs.length);
  });
});

describe("treatment state with control status", () => {
  it("does not count a rejected-only threat as covered", () => {
    const high = makeAttackPath({ feasibility: FEAS(5) });
    const threat = makeThreat({ attackPaths: [high], controlLinks: [makeControlLink({ controlId: "ctl-rejected" })] });
    const project = makeProject({
      controls: [makeControl({ id: "ctl-rejected", status: "rejected" })],
      items: [makeItem({ assets: [makeAsset({ damageScenarios: [makeDamage({ impact: IMPACT(4) })], threatScenarios: [threat] })] })],
    });
    expect(priorityRisks(project, "max")[0]).toMatchObject({ treatmentState: "gap", controlCount: 1, implementedControlCount: 0 });
    project.controls!.push(makeControl({ id: "ctl-verified", status: "verified" }));
    threat.controlLinks!.push(makeControlLink({ controlId: "ctl-verified" }));
    expect(priorityRisks(project, "max")[0]).toMatchObject({ treatmentState: "covered", implementedControlCount: 1 });
  });
});


describe("reportExport coverage", () => {
  it("carries the derived coverage matrix with the out-of-scope UN R155 row", () => {
    const project = makeProject();
    const exported = reportExport(project, "max");
    expect(exported.coverage.length).toBeGreaterThan(10);
    const r155 = exported.coverage.find((row) => row.id === "un-r155");
    expect(r155?.state).toBe("out-of-scope");
  });
});

describe("generateReport — UN R155 Annex 5 mapping subsection", () => {
  it("renders the mapping under section 9 beside the coverage table", () => {
    const md = generateReport(completeProject(), "max");
    expect(md).toContain("### UN R155 Annex 5 mapping");
    expect(md).toContain("Backend servers for remote services");
    expect(md).toContain("**Addressed**");
    expect(md).toContain("not a compliance determination");
  });
});

// ---------- report content dependencies and narrative freshness ----------

/** A saved narrative shaped exactly like `generateReportNarrative` writes it, carrying
 * a source fingerprint captured against the given project (or deliberately not). */
function savedNarrative(project: Project, over: Partial<ReportNarrativeDraft> = {}): ReportNarrativeDraft {
  return {
    id: "rpt-ai-test",
    audience: "engineering",
    content: "Model narrative accepted after engineer review.",
    createdAt: "2026-10-01T00:00:00.000Z",
    source: "built-in",
    provider: {
      providerId: "tara-offline",
      providerName: "oxTARA built-in intelligence",
      model: "built-in",
      protocol: "offline",
      routingMode: "manual",
      attemptedProviders: ["oxTARA built-in intelligence"],
      fallbackUsed: false,
    },
    assurance: { confidence: "high", assumptions: [], notChecked: [], evidence: [] },
    evidenceRefs: [],
    sourceFingerprint: narrativeSourceFingerprint(project, "max", "engineering"),
    decision: { status: "pending" },
    ...over,
  };
}

describe("reportFingerprint — report-only content binding", () => {
  it("demotes an approved baseline when the audience changes, in either direction", () => {
    const project = completeProject();
    project.reportStudio = reportStudioState(project);
    const engineering = reportFingerprint(project, "max");
    project.reportStudio = { ...reportStudioState(project), audience: "executive" };
    const executive = reportFingerprint(project, "max");
    expect(executive).not.toBe(engineering);
    project.reportStudio = { ...reportStudioState(project), audience: "engineering" };
    expect(reportFingerprint(project, "max")).toBe(engineering);
  });

  it("binds document-control names, the approval note, the revision and the stored template identity", () => {
    const project = completeProject();
    const studio = { ...reportStudioState(project), reviewer: "Ravi" };
    project.reportStudio = studio;
    const before = reportFingerprint(project, "max");
    project.reportStudio = { ...studio, owner: "Ava" };
    expect(reportFingerprint(project, "max")).not.toBe(before);
    project.reportStudio = { ...studio, approvalNote: "Conditional release." };
    expect(reportFingerprint(project, "max")).not.toBe(before);
    project.reportStudio = { ...studio, revision: studio.revision + 1 };
    expect(reportFingerprint(project, "max")).not.toBe(before);
    project.reportStudio = { ...studio, templateVersion: "2.0.0" };
    expect(reportFingerprint(project, "max")).not.toBe(before);
  });

  it("excludes the workflow-only fields: status, the baseline itself and updatedAt", () => {
    const project = completeProject();
    project.reportStudio = reportStudioState(project);
    const before = reportFingerprint(project, "max");
    project.reportStudio = { ...reportStudioState(project), status: "approved" };
    expect(reportFingerprint(project, "max")).toBe(before);
    project.reportStudio = { ...reportStudioState(project), baselineFingerprint: before };
    expect(reportFingerprint(project, "max")).toBe(before);
    project.reportStudio = { ...reportStudioState(project), updatedAt: "2027-01-01T00:00:00.000Z" };
    expect(reportFingerprint(project, "max")).toBe(before);
  });
});

describe("reportFingerprint — BOM, vulnerability and governance coverage", () => {
  it("moves when a BOM component is added or renamed", () => {
    const project = ensureProjectContinuousAssurance(completeProject());
    const before = reportFingerprint(project, "max");
    project.continuousAssurance!.components.push({
      id: "bom-1", bomRef: "bom-1", name: "lwip", version: "2.1.3", type: "library",
      scope: "required", licenses: ["BSD-3-Clause"], source: "manual",
      createdAt: "2026-10-01T00:00:00.000Z", updatedAt: "2026-10-01T00:00:00.000Z",
    });
    const added = reportFingerprint(project, "max");
    expect(added).not.toBe(before);
    project.continuousAssurance!.components[0].name = "lwip 2.1.3-patched";
    expect(reportFingerprint(project, "max")).not.toBe(added);
  });

  it("moves when a vulnerability record or a VEX statement changes", () => {
    const project = ensureProjectContinuousAssurance(completeProject());
    const before = reportFingerprint(project, "max");
    project.continuousAssurance!.vulnerabilities.push({
      id: "vuln-1", cveId: "CVE-2026-1234", summary: "Heap overflow in lwip", source: "nvd",
      severity: "high", componentIds: ["bom-1"], referenceUrls: [], detectedAt: "2026-10-01T00:00:00.000Z",
      updatedAt: "2026-10-01T00:00:00.000Z",
    });
    const withVuln = reportFingerprint(project, "max");
    expect(withVuln).not.toBe(before);
    project.continuousAssurance!.vexStatements.push({
      id: "vex-1", vulnerabilityId: "vuln-1", componentId: "bom-1", status: "affected",
      impactStatement: "All versions shipped are affected.", assessedBy: "Ava",
      createdAt: "2026-10-01T00:00:00.000Z",
    });
    expect(reportFingerprint(project, "max")).not.toBe(withVuln);
  });

  it("moves when governance content changes, and stays put while governance is empty", () => {
    const project = completeProject();
    expect(reportFingerprint(project, "max")).toBe(reportFingerprint({ ...project, governance: { schemaVersion: 1, members: [], reviews: [], baselines: [], auditLog: [] } }, "max"));
    const governed: Project = { ...project, governance: { schemaVersion: 1, members: [], reviews: [], baselines: [{
      id: "base-1", name: "Release A", createdBy: "Ava", createdAt: "2026-10-01T00:00:00.000Z",
      digest: "digest-a", snapshot: {} as never,
    }], auditLog: [] } };
    const sealed = reportFingerprint(governed, "max");
    expect(sealed).not.toBe(reportFingerprint(project, "max"));
    // Every governance act appends an audit entry; the rendered audit-trail length moves with it.
    governed.governance!.auditLog.push({
      id: "audit-1", sequence: 1, occurredAt: "2026-10-01T00:00:00.000Z", action: "review.created",
      entityType: "review", entityId: "review-1", summary: "Review created",
      stateHash: "h0", previousHash: "genesis", hash: "h1",
    });
    expect(reportFingerprint(governed, "max")).not.toBe(sealed);
  });
});

describe("reportFingerprint — narrative binding", () => {
  it("moves when a narrative is drafted, accepted or rejected after approval", () => {
    const project = completeProject();
    project.reportStudio = reportStudioState(project);
    const none = reportFingerprint(project, "max");
    project.reportStudio!.narrative = savedNarrative(project);
    const pending = reportFingerprint(project, "max");
    expect(pending).not.toBe(none);
    project.reportStudio!.narrative.decision = { status: "accepted", decidedAt: "2026-10-02T00:00:00.000Z" };
    expect(reportFingerprint(project, "max")).not.toBe(pending);
    project.reportStudio!.narrative.decision = { status: "rejected", decidedAt: "2026-10-02T00:00:00.000Z" };
    expect(reportFingerprint(project, "max")).not.toBe(pending);
  });

  it("binds the text and provenance of a current acceptance, and nothing textual once stale", () => {
    const project = completeProject();
    project.reportStudio = { ...reportStudioState(project), narrative: savedNarrative(project, { decision: { status: "accepted", decidedAt: "2026-10-02T00:00:00.000Z" } }) };
    const accepted = reportFingerprint(project, "max");
    project.reportStudio!.narrative!.content = "Edited after acceptance.";
    expect(reportFingerprint(project, "max")).not.toBe(accepted);
    // Once the analysis drifts, that narrative no longer prints — its content stops
    // binding (only the gate state does), because the sheet no longer shows it.
    project.items[0].assets[0].name = "Renamed gateway";
    const stale = reportFingerprint(project, "max");
    project.reportStudio!.narrative!.content = "Rewritten while stale.";
    expect(reportFingerprint(project, "max")).toBe(stale);
  });
});

describe("approving a report does not invalidate its own baseline", () => {
  it("stays current when the approval act finalizes the note before capturing the baseline", () => {
    // The exact order Reports.tsx now uses: finalize the default approval note, hash the
    // finalized state, store that hash as the baseline — the approval act itself must be
    // invisible to the fingerprint it records.
    const project = completeProject();
    const inReview = { ...reportStudioState(project), reviewer: "Ravi", status: "inReview" as const };
    project.reportStudio = inReview;
    const beforeApproval = reportFingerprint(project, "max");
    const finalized = { ...inReview, approvalNote: "Approved against the recorded analysis baseline." };
    const baseline = reportFingerprint({ ...project, reportStudio: finalized }, "max");
    expect(baseline).not.toBe(beforeApproval);
    const approved: Project = { ...project, reportStudio: { ...finalized, status: "approved", baselineFingerprint: baseline, updatedAt: new Date().toISOString() } };
    expect(reportPublicationState(approved, "max")).toEqual({ status: "approved", baselineCurrent: true });
    // ...while an analysis edit after approval still demotes, keeping the stored decision.
    approved.items[0].assets[0].name = "Renamed gateway";
    expect(reportPublicationState(approved, "max")).toEqual({ status: "draft", baselineCurrent: false });
    expect(approved.reportStudio!.status).toBe("approved");
  });

  it("accepting a current narrative after approval demotes it", () => {
    const project = completeProject();
    const approvedStudio = { ...reportStudioState(project), reviewer: "Ravi", status: "approved" as const };
    approvedStudio.baselineFingerprint = reportFingerprint({ ...project, reportStudio: approvedStudio }, "max");
    project.reportStudio = approvedStudio;
    expect(reportPublicationState(project, "max").status).toBe("approved");
    project.reportStudio!.narrative = savedNarrative(project, { decision: { status: "accepted", decidedAt: "2026-10-02T00:00:00.000Z" } });
    expect(reportPublicationState(project, "max")).toEqual({ status: "draft", baselineCurrent: false });
    expect(project.reportStudio!.status).toBe("approved");
  });
});

describe("narrativeSourceFingerprint", () => {
  it("excludes the narrative itself and every decision about it", () => {
    const bare = completeProject();
    const withPending: Project = { ...bare, reportStudio: { ...reportStudioState(bare), narrative: savedNarrative(bare) } };
    expect(narrativeSourceFingerprint(withPending, "max", "engineering")).toBe(narrativeSourceFingerprint(bare, "max", "engineering"));
    withPending.reportStudio!.narrative!.decision = { status: "accepted", decidedAt: "2026-10-02T00:00:00.000Z" };
    withPending.reportStudio!.narrative!.content = "Entirely different text.";
    expect(narrativeSourceFingerprint(withPending, "max", "engineering")).toBe(narrativeSourceFingerprint(bare, "max", "engineering"));
  });

  it("includes the audience, the analysis and the method", () => {
    const project = completeProject();
    expect(narrativeSourceFingerprint(project, "max", "engineering")).not.toBe(narrativeSourceFingerprint(project, "max", "audit"));
    expect(narrativeSourceFingerprint(project, "max", "engineering")).not.toBe(narrativeSourceFingerprint(project, "average", "engineering"));
    const changed = structuredClone(project);
    changed.items[0].assets[0].name = "Renamed gateway";
    expect(narrativeSourceFingerprint(changed, "max", "engineering")).not.toBe(narrativeSourceFingerprint(project, "max", "engineering"));
  });

  it("moves when a reviewer is assigned after drafting — the generation evidence changed", () => {
    const project = completeProject();
    const narrative = savedNarrative(project);
    const withReviewer: Project = { ...project, reportStudio: { ...reportStudioState(project), reviewer: "Ravi", narrative } };
    expect(narrativeFreshness(withReviewer, "max")).toBe("stale-fingerprint");
    // Re-drafted against the assigned reviewer, it is current again.
    withReviewer.reportStudio!.narrative = savedNarrative(withReviewer);
    expect(narrativeFreshness(withReviewer, "max")).toBe("ok");
  });
});

describe("reportNarrativeView", () => {
  it("prints the deterministic briefing when nothing is saved, and for pending and rejected drafts", () => {
    const project = completeProject();
    const fallbackContent = deterministicNarrative(project, "engineering", "max");
    expect(reportNarrativeView(project, "max", "engineering")).toEqual({ content: fallbackContent, status: "fallback", stale: false });
    for (const status of ["pending", "rejected"] as const) {
      const decided: Project = { ...project, reportStudio: { ...reportStudioState(project), narrative: savedNarrative(project, { decision: { status } }) } };
      expect(reportNarrativeView(decided, "max", "engineering")).toEqual({ content: fallbackContent, status: "fallback", stale: false });
    }
  });

  it("prints an accepted narrative only while its source fingerprint is current", () => {
    const project = completeProject();
    const narrative = savedNarrative(project, { decision: { status: "accepted", decidedAt: "2026-10-02T00:00:00.000Z" } });
    project.reportStudio = { ...reportStudioState(project), narrative };
    expect(reportNarrativeView(project, "max", "engineering")).toEqual({ content: narrative.content, status: "accepted", stale: false });
    project.items[0].assets[0].name = "Renamed gateway";
    const drifted = reportNarrativeView(project, "max", "engineering");
    expect(drifted.status).toBe("fallback");
    expect(drifted.stale).toBe(true);
    expect(drifted.reason).toBe("stale-fingerprint");
    expect(drifted.content).toBe(deterministicNarrative(project, "engineering", "max"));
    expect(drifted.content).not.toContain(narrative.content);
  });

  it("never prints a legacy accepted narrative that has no source fingerprint", () => {
    // A narrative accepted before fingerprints existed can never be proven current —
    // it falls back with an explanation instead of silently rendering as reviewed.
    const legacy = savedNarrative(completeProject(), { sourceFingerprint: undefined, decision: { status: "accepted", decidedAt: "2026-09-01T00:00:00.000Z" } });
    const project: Project = { ...completeProject(), reportStudio: { ...reportStudioState(completeProject()), narrative: legacy } };
    const view = reportNarrativeView(project, "max", "engineering");
    expect(view).toMatchObject({ status: "fallback", stale: true, reason: "missing-fingerprint" });
    expect(view.content).not.toContain(legacy.content);
    expect(narrativeFreshness(project, "max")).toBe("missing-fingerprint");
  });

  it("falls back when the saved narrative targets another edition", () => {
    const project = completeProject();
    const executive = savedNarrative(project, { audience: "executive", decision: { status: "accepted" } });
    project.reportStudio = { ...reportStudioState(project), audience: "engineering", narrative: executive };
    const view = reportNarrativeView(project, "max", "engineering");
    expect(view).toMatchObject({ status: "fallback", stale: true, reason: "audience-mismatch" });
    expect(view.content).not.toContain(executive.content);
  });

  it("reads a narrative as stale when the resolved feasibility method changes under it", () => {
    const stamped = completeProject();
    const narrative = savedNarrative(stamped);
    const project: Project = { ...stamped, feasibilityMethod: "max", reportStudio: { ...reportStudioState(stamped), narrative } };
    expect(narrativeFreshness(project, "max")).toBe("ok");
    // Same project re-stamped to average: the risks the narrative was drafted from move.
    const reStamped: Project = { ...project, feasibilityMethod: "average" };
    expect(narrativeFreshness(reStamped, "max")).toBe("stale-fingerprint");
  });

  it("uses the project's stored method over the passed fallback when resolving the source", () => {
    const stamped = completeProject();
    const narrative = savedNarrative(stamped); // captured under "max"
    const project: Project = { ...stamped, feasibilityMethod: "average", reportStudio: { ...reportStudioState(stamped), narrative } };
    // The narrative was fingerprinted under max; the project now stores average, so it
    // is stale no matter which fallback the caller passes.
    expect(narrativeFreshness(project, "max")).toBe("stale-fingerprint");
    expect(narrativeFreshness(project, "average")).toBe("stale-fingerprint");
  });
});

describe("generateReportNarrative", () => {
  it.each([["executive", 5], ["engineering", 8]] as const)("includes the rated scenario and full population in a bounded %s briefing", async (audience, limit) => {
    const project = completeProject();
    const asset = project.items[0].assets[0];
    const rated = asset.threatScenarios[0];
    const partial = makeThreat({ title: "Partial assessment", attackPaths: [
      makeAttackPath({ feasibility: FEAS(5) }), makeAttackPath({ feasibility: { ...FEAS(1), equipment: null } }),
    ] });
    asset.threatScenarios.push(partial, ...Array.from({ length: 9 }, (_, i) => makeThreat({ title: `Draft ${i}`, attackPaths: [] })));
    const provider = { ...DEFAULT_AI_SETTINGS.providers[0], id: "fixture", protocol: "ollama" as const, enabled: true };
    const settings = { ...DEFAULT_AI_SETTINGS, activeProviderId: provider.id, providers: [provider] };
    const stream = vi.spyOn(ai, "streamChat").mockResolvedValue({ ok: true, text: "Fixture briefing." });
    try {
      const draft = await generateReportNarrative(settings, project, "max", audience, "fixture");
      const pack = JSON.parse(stream.mock.calls[0][1][1].content.split("Evidence pack:\n")[1]);
      expect(pack.priorityRisks.slice(0, 2).map((row: { threatId: string }) => row.threatId)).toEqual([rated.id, partial.id]);
      expect(pack.priorityRisks).toHaveLength(limit);
      expect(pack.riskScope).toEqual({ included: limit, total: 11, highOrCritical: 1, incomplete: 10 });
      expect(draft.assurance.evidence[0]).toContain(`Scenario details supplied for ${limit} of 11`);
      expect(pack.priorityRisks[1]).toMatchObject({ risk: null, knownPath: { id: partial.attackPaths[0].id, risk: 5 } });
      expect(draft.evidenceRefs).toEqual(expect.arrayContaining([expect.objectContaining({ id: rated.id }), expect.objectContaining({ id: partial.attackPaths[0].id })]));
      project.reportStudio = { ...reportStudioState(project), audience, narrative: draft };
      expect(narrativeFreshness(project, "max")).toBe("ok");
      // Before bounded excerpts included the portfolio counts, both draft
      // sources used the same fingerprint. Preserve the review decision.
      draft.sourceFingerprint = narrativeSourceFingerprint(project, "max", audience, "built-in");
      draft.decision = { status: "accepted" };
      expect(narrativeFreshness(project, "max")).toBe("stale-fingerprint");
      expect(reportNarrativeView(project, "max", audience)).toMatchObject({ status: "fallback", stale: true });
      expect(draft.decision.status).toBe("accepted");
      stream.mockResolvedValue({ ok: false, text: "", error: "Synthetic unavailable provider" });
      const fallback = await generateReportNarrative(settings, project, "max", audience, "fixture-fallback");
      project.reportStudio.narrative = fallback;
      expect(fallback.source).toBe("built-in");
      expect(narrativeFreshness(project, "max")).toBe("ok");
      asset.threatScenarios.splice(limit);
      expect(narrativeSourceFingerprint(project, "max", audience, "model")).toBe(narrativeSourceFingerprint(project, "max", audience, "built-in"));
    } finally { stream.mockRestore(); }
  });

  it("keeps path evidence behind the residual count when scope references fill the draft", async () => {
    const project = completeProject();
    const asset = project.items[0].assets[0];
    const paths = Array.from({ length: 7 }, (_, index) => makeAttackPath({ title: `Bench ${index}`, feasibility: FEAS(1),
      treatment: { option: "retain", rationale: "Reassess after bench testing" } }));
    asset.threatScenarios[0].attackPaths = paths;
    project.items.push(...Array.from({ length: 25 }, () => makeItem()));
    const provider = { ...DEFAULT_AI_SETTINGS.providers[0], id: "fixture", protocol: "ollama" as const, enabled: true };
    const stream = vi.spyOn(ai, "streamChat").mockResolvedValue({ ok: true, text: "Fixture narrative." });
    try {
      const draft = await generateReportNarrative({ ...DEFAULT_AI_SETTINGS, activeProviderId: provider.id, providers: [provider] }, project, "max", "executive", "fixture");
      const pack = JSON.parse(stream.mock.calls[0][1][1].content.split("Evidence pack:\n")[1]);
      expect(pack.residualReview.total).toBe(7);
      const refs = draft.evidenceRefs.filter(ref => ref.kind === "attackPath");
      expect(refs.map(ref => ref.id)).toEqual(paths.slice(0, 5).map(path => path.id));
      expect(pack.residualReview.paths).toEqual(refs);
      expect(draft.assurance.evidence).toContain("The residual review sample covers 5 of 7 decisions without a result.");
    } finally { stream.mockRestore(); }
  });

  it("captures the source fingerprint of the snapshot it was drafted from, pending review", async () => {
    const project = completeProject();
    project.reportStudio = { ...reportStudioState(project), reviewer: "Ravi" };
    const draft = await generateReportNarrative(DEFAULT_AI_SETTINGS, project, "max", "engineering", "signal-test-1");
    expect(draft.audience).toBe("engineering");
    expect(draft.sourceFingerprint).toBe(narrativeSourceFingerprint(project, "max", "engineering"));
    // Never auto-accepted: a fresh draft always arrives pending.
    expect(draft.decision.status).toBe("pending");
    // And it reads as current until the analysis moves under it.
    const withDraft: Project = { ...project, reportStudio: { ...reportStudioState(project), narrative: draft } };
    expect(narrativeFreshness(withDraft, "max")).toBe("ok");
    withDraft.items[0].assets[0].name = "Renamed gateway";
    expect(narrativeFreshness(withDraft, "max")).toBe("stale-fingerprint");
  });
});

describe("audit narrative readiness", () => {
  it.each(["pending", "stale"] as const)("keeps a %s draft's live fallback consistent with the report", (state) => {
    const project = completeProject();
    project.reportStudio = { ...reportStudioState(project), audience: "audit" };
    project.reportStudio.narrative = savedNarrative(project, {
      audience: "audit",
      sourceFingerprint: state === "stale" ? "old-evidence" : narrativeSourceFingerprint(project, "max", "audit"),
      decision: { status: state === "stale" ? "accepted" : "pending" },
    });
    const view = reportNarrativeView(project, "max", "audit");
    const readiness = reportReadiness(project, "max");
    expect(view.status).toBe("fallback");
    expect(view.content).toContain(`Report readiness is ${readiness.score}%`);
    expect(view.content).toContain(`${readiness.warnings} advisory`);
  });

  it("drafts a replacement for post-review readiness without its predecessor's warning", async () => {
    const project = completeProject();
    project.reportStudio = { ...reportStudioState(project), audience: "audit" };
    project.reportStudio.narrative = savedNarrative(project, { audience: "audit" });
    const draft = await generateReportNarrative(DEFAULT_AI_SETTINGS, project, "max", "audit", "replacement-audit");
    project.reportStudio.narrative = { ...draft, decision: { status: "accepted", decidedAt: "2026-10-21T00:00:00.000Z" } };
    const view = reportNarrativeView(project, "max", "audit");
    expect(view.status).toBe("accepted");
    expect(view.content).toContain(`Report readiness is ${reportReadiness(project, "max").score}%`);
  });
});

describe("reportReadiness — narrative review gate", () => {
  it("warns and explains regeneration when the accepted narrative drifted from its evidence", () => {
    const project = completeProject();
    const narrative = savedNarrative(project, { decision: { status: "accepted", decidedAt: "2026-10-02T00:00:00.000Z" } });
    project.reportStudio = { ...reportStudioState(project), narrative };
    const current = reportReadiness(project, "max").checks.find((check) => check.id === "narrative");
    expect(current?.state).toBe("passed");
    project.items[0].assets[0].name = "Renamed gateway";
    const stale = reportReadiness(project, "max").checks.find((check) => check.id === "narrative");
    expect(stale?.state).toBe("warning");
    expect(stale?.detail).toContain(NARRATIVE_FRESHNESS_DETAIL["stale-fingerprint"]);
    // The saved acceptance is retained untouched as review history.
    expect(project.reportStudio!.narrative!.decision.status).toBe("accepted");
  });

  it("labels an unrated HARA event Not rated in the traceability references", () => {
    const unrated = completeProject();
    unrated.functionalSafety = {
      ...functionalSafetyState(unrated),
      hazardousEvents: [{
        id: "hev-unrated", itemId: unrated.items[0].id, assetId: undefined, title: "Unrated event",
        malfunctioningBehavior: "m", operationalSituation: "o", hazard: "h", harm: "r",
        affectedPersons: "occupants", linkedDamageScenarioIds: [], safetyGoalId: undefined,
        classification: {
          severity: null, exposure: null, controllability: null,
          severityRationale: "", exposureRationale: "", controllabilityRationale: "",
          calculatedAsil: "QM", assignedAsil: undefined, overrideReason: undefined,
          source: "engineer", decision: { status: "pending" },
        },
        createdAt: "2026-10-01T00:00:00.000Z", updatedAt: "2026-10-01T00:00:00.000Z",
      }],
    };
    const refs = reportReadiness(unrated, "max").checks.find((check) => check.id === "functional-safety")?.sourceRefs ?? [];
    expect(refs[0]?.label).toBe("Unrated event (Not rated)");
  });
});

describe("treatmentDecisionRows — decision attribution", () => {
  it("carries the deciding engineer and timestamp from the recorded decision", () => {
    const project = makeProject({
      items: [makeItem({
        assets: [makeAsset({
          damageScenarios: [makeDamage({ impact: IMPACT(4) })],
          threatScenarios: [makeThreat({
            attackPaths: [makeAttackPath({
              feasibility: FEAS(5),
              treatment: {
                option: "reduce",
                rationale: "Secure boot closes the tampering path.",
                decidedBy: "Ada",
                decidedAt: "2026-10-02T00:00:00.000Z",
              },
            })],
          })],
        })],
      })],
    });
    expect(treatmentDecisionRows(project, "max")[0]).toMatchObject({
      decidedBy: "Ada",
      decidedAt: "2026-10-02T00:00:00.000Z",
      option: "reduce",
      decisionComplete: true,
    });
  });
});

describe("the project's stored feasibility method takes precedence in report APIs", () => {
  // Lopsided on purpose: max = 5, average = 9/5 = 1.8 -> 2, so the two methods disagree
  // on every risk-derived number (see the same grid in the fallback-layer suite above).
  const LOPSIDED = { elapsedTime: 5, specialistExpertise: 1, knowledge: 1, windowOfOpportunity: 1, equipment: 1 };

  function lopsided(stored: "max" | "average"): Project {
    return makeProject({
      feasibilityMethod: stored,
      items: [makeItem({
        assets: [makeAsset({
          damageScenarios: [makeDamage({ impact: IMPACT(2) })],
          threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: LOPSIDED })] })],
        })],
      })],
    });
  }

  it("resolves the stored method over the passed fallback everywhere it is hashed or computed", () => {
    const project = lopsided("average");
    expect(reportExport(project, "max").meta.feasibilityMethod).toBe("average");
    expect(reportExport(project, "max").priorityRisks[0].risk).toBe(2);
    expect(reportFingerprint(project, "max")).toBe(reportFingerprint(project, "average"));
    expect(reportFingerprint(project, "max")).not.toBe(reportFingerprint(lopsided("max"), "max"));
  });

  it("falls back to the passed method only when the project stores none", () => {
    const project = lopsided("max");
    delete (project as { feasibilityMethod?: unknown }).feasibilityMethod;
    expect(reportExport(project, "max").priorityRisks[0].risk).toBe(3);
    expect(reportExport(project, "average").priorityRisks[0].risk).toBe(2);
  });
});

describe("reportChecklist", () => {
  const check = (id: string, state: "passed" | "warning" | "blocking") => ({ id, label: id, detail: "", state, sourceRefs: [] });

  it("orders blocking before advisory, collapses passed, and words the progress as text", () => {
    const list = reportChecklist({ checks: [check("a", "passed"), check("b", "warning"), check("c", "blocking"), check("d", "blocking"), check("e", "passed")] });
    expect(list.blocking.map((entry) => entry.id)).toEqual(["c", "d"]);
    expect(list.advisory.map((entry) => entry.id)).toEqual(["b"]);
    expect(list.done.map((entry) => entry.id)).toEqual(["a", "e"]);
    expect(list.progress).toBe("2 of 5 checks pass · 2 blocking · 1 advisory");
    expect(list.approveBlockedReason).toBe("2 blocking checks left — see What's left before approval.");
  });

  it("has no approve reason once nothing blocks and omits zero counts", () => {
    const list = reportChecklist({ checks: [check("a", "passed"), check("b", "warning")] });
    expect(list.approveBlockedReason).toBeNull();
    expect(list.progress).toBe("1 of 2 checks pass · 1 advisory");
    expect(reportChecklist({ checks: [check("a", "blocking")] }).approveBlockedReason).toContain("1 blocking check left");
  });
});
