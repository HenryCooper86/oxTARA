import { describe, expect, it } from "vitest";
import { parseProjectFile, projectPackage, projectPackageFilename } from "./project-file";
import { makeAttackPath, makeAsset, makeControl, makeDamage, makeItem, makeProject, makeThreat } from "./__fixtures__/project";
import prePhase3Fixture from "./__fixtures__/pre-phase-3-project.json";
import { reportExport, reportStudioState } from "./reporting";
import { eventReferencesComplete, newHazardousEvent, safetyReadiness, safetySummary, functionalSafetyState } from "./safety";
import { createReviewSnapshot } from "./team-review-snapshot";
import type { Asset, HazardousEvent } from "./types";

const project = () => makeProject({ id: "prj-file-1", name: "Gateway TARA", items: [makeItem({ id: "itm-1", assets: [makeAsset({ id: "ast-1" })] })] });

/** Malformed-file assertions pin behavior, not copy: the file is rejected and the error
 *  names the record (its id, or its place in the tree when it has no id to name). */
function rejectedBy(text: string, ...fragments: string[]) {
  const parsed = parseProjectFile(text);
  expect(parsed.ok).toBe(false);
  if (!parsed.ok) for (const fragment of fragments) expect(parsed.error).toContain(fragment);
  return parsed;
}

describe("parseProjectFile", () => {
  it("reads the Report Studio package shape and reports it", () => {
    const text = JSON.stringify(reportExport(project(), "max"));
    const parsed = parseProjectFile(text);
    expect(parsed).toMatchObject({ ok: true, shape: "package", project: { id: "prj-file-1", name: "Gateway TARA" } });
  });

  it("reads the on-disk storage document shape", () => {
    const text = JSON.stringify({ schemaVersion: 1, meta: { id: "prj-file-1" }, data: project() });
    expect(parseProjectFile(text)).toMatchObject({ ok: true, shape: "storage", project: { id: "prj-file-1" } });
  });

  it("reads a bare project and keeps unknown fields", () => {
    const text = JSON.stringify({ ...project(), futureField: { kept: true } });
    const parsed = parseProjectFile(text);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.shape).toBe("project");
      expect((parsed.project as unknown as { futureField: unknown }).futureField).toEqual({ kept: true });
    }
  });

  it("rejects text that is not JSON", () => {
    expect(parseProjectFile("{ not json")).toEqual({ ok: false, error: "The file is not valid JSON." });
  });

  it("rejects JSON that is not an oxTARA project", () => {
    expect(parseProjectFile("[1,2,3]")).toEqual({ ok: false, error: "The file does not contain an oxTARA project." });
    expect(parseProjectFile(JSON.stringify({ hello: "world" }))).toEqual({ ok: false, error: "The file does not contain an oxTARA project." });
    expect(parseProjectFile(JSON.stringify({ project: { name: "no items" } }))).toEqual({ ok: false, error: "The file does not contain an oxTARA project." });
  });

  it("rejects a project without a valid id or name", () => {
    expect(parseProjectFile(JSON.stringify({ ...project(), id: "" }))).toEqual({ ok: false, error: "The project is missing a valid id." });
    expect(parseProjectFile(JSON.stringify({ ...project(), name: 7 }))).toEqual({ ok: false, error: "The project is missing a name." });
  });

  it("rejects malformed items and assets with a sentence naming the record", () => {
    expect(parseProjectFile(JSON.stringify({ ...project(), items: [{ id: "itm-1" }] }))).toEqual({ ok: false, error: "Item itm-1 has no assets list." });
    const badAsset = { ...project(), items: [makeItem({ id: "itm-1", assets: [{ id: "ast-1", name: "x", description: "", securityProperties: [], damageScenarios: [] } as unknown as Asset] })] };
    expect(parseProjectFile(JSON.stringify(badAsset))).toEqual({ ok: false, error: "Asset ast-1 has no threat scenarios list." });
    expect(parseProjectFile(JSON.stringify({ ...project(), items: ["oops"] }))).toEqual({ ok: false, error: "Item 1 is not a record." });
  });
});

// A complete, valid hazardous event for the item/asset/damage in `project()`. Null S/E/C is
// the app's "not yet rated" draft; tests override fields to build the invalid variants.
// Built as plain JSON and cast once: the point is what the parser accepts, not the TS shape.
// `classification` overrides MERGE into the defaults — an outer spread would drop the
// unmentioned rating fields and every override test would fail for the wrong reason.
const hazardousEvent = (over: Record<string, unknown> = {}): HazardousEvent => {
  const { classification, ...rest } = over;
  const base = {
    severity: null,
    exposure: null,
    controllability: null,
    severityRationale: "",
    exposureRationale: "",
    controllabilityRationale: "",
    calculatedAsil: "QM",
    source: "engineer",
    decision: { status: "pending" },
  };
  return {
    id: "hev-1",
    itemId: "itm-1",
    title: "Unintended acceleration",
    malfunctioningBehavior: "",
    operationalSituation: "",
    hazard: "",
    harm: "",
    affectedPersons: "",
    linkedDamageScenarioIds: [],
    classification: typeof classification === "object" && classification !== null ? { ...base, ...classification } : base,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...rest,
  } as unknown as HazardousEvent;
};

const withFunctionalSafety = (events: HazardousEvent[]) => ({
  functionalSafety: { standardVersion: "ISO 26262:2018", status: "draft", revision: 1, hazardousEvents: events },
});

const providerTrace = (over: Record<string, unknown> = {}) => ({
  providerId: "prov-1", providerName: "Fixture", model: "m-1", protocol: "offline", routingMode: "manual", attemptedProviders: [], fallbackUsed: false, ...over,
});
const evidenceAssurance = (over: Record<string, unknown> = {}) => ({
  confidence: "medium", assumptions: [], notChecked: [], evidence: [], ...over,
});
const narrative = (over: Record<string, unknown> = {}) => ({
  id: "narr-1", audience: "engineering", content: "Draft narrative", createdAt: "2026-01-01T00:00:00.000Z", source: "model",
  provider: providerTrace(), assurance: evidenceAssurance(), evidenceRefs: [], decision: { status: "pending" }, ...over,
});
const evidenceRecord = (over: Record<string, unknown> = {}) => ({
  id: "ev-1", createdAt: "2026-01-01T00:00:00.000Z", generationKind: "draft", actionLabel: "Generated fixture", source: "model",
  provider: providerTrace(), context: { projectId: "prj-file-1", summary: "Fixture generation", fingerprint: "fp" },
  promptVersion: "v1", output: [], outputFingerprint: "ofp", assurance: evidenceAssurance(), durationMs: 0,
  decision: { status: "pending" }, linkedEntities: [], ...over,
});

describe("parseProjectFile — nested core records", () => {
  it("rejects a null nested record, naming its place in the tree", () => {
    const p = project();
    p.items[0].assets[0].damageScenarios.push(makeDamage());
    (p.items[0].assets[0].damageScenarios as unknown[]).push(null);
    rejectedBy(JSON.stringify(p), "Damage scenario 2", "ast-1");
  });

  it("exchanges partial initial impact and keeps recorded residual ratings complete", () => {
    const p = project();
    const impact = { safety: 0, financial: null, operational: 2, privacy: null };
    const asset = p.items[0].assets[0];
    asset.damageScenarios.push(makeDamage({ impact }));
    const file = projectPackage(p, "max");
    for (const purpose of ["review", "working-copy"] as const) {
      const parsed = parseProjectFile(file, purpose);
      expect(parsed.ok && parsed.project.items[0].assets[0].damageScenarios[0].impact).toEqual(impact);
    }
    asset.threatScenarios.push(makeThreat({ attackPaths: [makeAttackPath({
      id: "atk-1", treatment: { option: "reduce", rationale: "Reviewed", residualImpact: impact as never },
    })] }));
    rejectedBy(JSON.stringify(p), "atk-1", "residual", "financial");
  });

  it("rejects impact ratings outside 0–4 instead of letting them clamp into a risk", () => {
    const p = project();
    p.items[0].assets[0].damageScenarios.push(makeDamage({ id: "dmg-1", impact: { safety: 9, financial: 0, operational: 0, privacy: 0 } }));
    rejectedBy(JSON.stringify(p), "dmg-1", "safety", "0 to 4");
    const partial = project();
    partial.items[0].assets[0].damageScenarios.push(makeDamage({ id: "dmg-2", impact: { safety: 0, financial: 0, operational: 0 } as never }));
    rejectedBy(JSON.stringify(partial), "dmg-2", "impact");
  });

  it("rejects feasibility ratings outside 1–5, including on residual drafts", () => {
    const p = project();
    p.items[0].assets[0].threatScenarios.push(makeThreat({
      id: "thr-1",
      attackPaths: [makeAttackPath({ id: "atk-1", feasibility: { elapsedTime: 3, specialistExpertise: 3, knowledge: 3, windowOfOpportunity: 3, equipment: 0 } })],
    }));
    rejectedBy(JSON.stringify(p), "atk-1", "feasibility", "1 to 5");
    const residual = project();
    residual.items[0].assets[0].threatScenarios.push(makeThreat({
      id: "thr-1",
      attackPaths: [makeAttackPath({ id: "atk-1", treatment: { option: "reduce", rationale: "", residualImpact: { safety: 0, financial: 4, operational: 0, privacy: 5 } } })],
    }));
    rejectedBy(JSON.stringify(residual), "atk-1", "residual");
  });

  it("rejects unknown enum values on threats, treatments and registry controls", () => {
    const stride = project();
    stride.items[0].assets[0].threatScenarios.push(makeThreat({ id: "thr-1", stride: "phishing" as never }));
    rejectedBy(JSON.stringify(stride), "thr-1", "STRIDE");
    const treatment = project();
    treatment.items[0].assets[0].threatScenarios.push(makeThreat({
      id: "thr-1",
      attackPaths: [makeAttackPath({ id: "atk-1", treatment: { option: "mitigate" as never, rationale: "why" } })],
    }));
    rejectedBy(JSON.stringify(treatment), "atk-1", "treatment option");
    const control = project();
    control.controls.push(makeControl({ id: "ctl-1", status: "done" as never }));
    rejectedBy(JSON.stringify(control), "ctl-1", "status");
  });

  it("rejects a control-link shape the registry migration cannot resolve", () => {
    const p = project();
    p.items[0].assets[0].threatScenarios.push(makeThreat({ id: "thr-1", controlLinks: [null as never] }));
    rejectedBy(JSON.stringify(p), "thr-1", "control link");
  });

  it("rejects staged control titles that are not a list, before the migration iterates them", () => {
    const string = project();
    string.items[0].assets[0].threatScenarios.push(makeThreat({ id: "thr-1", pendingControlTitles: "ABS" as never }));
    rejectedBy(JSON.stringify(string), "thr-1", "staged control titles");
    const withNull = project();
    withNull.items[0].assets[0].threatScenarios.push(makeThreat({ id: "thr-2", pendingControlTitles: ["Harden the stack", null as never] }));
    rejectedBy(JSON.stringify(withNull), "thr-2", "staged control titles");
  });

  it("rejects project metadata that is missing or not text", () => {
    const withoutDescription: Record<string, unknown> = { ...project() };
    delete withoutDescription.description;
    rejectedBy(JSON.stringify(withoutDescription), "description");
    rejectedBy(JSON.stringify({ ...project(), description: { note: "not text" } as never }), "description");
    expect(parseProjectFile(JSON.stringify({ ...project(), description: "" })).ok).toBe(true);
  });

  it("rejects an invalid custom risk model instead of silently rating with the default", () => {
    const p = { ...project(), riskModel: { matrix: [[1]], acceptableMax: 2 } };
    rejectedBy(JSON.stringify(p), "risk model");
  });

  it("rejects an unsupported readiness policy treatment", () => {
    const p = { ...project(), readinessPolicy: { treatment: "sometimes" as never } };
    rejectedBy(JSON.stringify(p), "readiness policy");
  });

  it("keeps legitimately incomplete work: empty analyses, zero ratings, null HARA", () => {
    const p = project();
    p.items[0].assets[0].damageScenarios.push(makeDamage({ id: "dmg-1", impact: { safety: 0, financial: 0, operational: 0, privacy: 0 }, hara: { severity: 0, exposure: 0, controllability: 0 } }));
    p.items[0].assets[0].threatScenarios.push(makeThreat({ id: "thr-1" }));
    expect(parseProjectFile(JSON.stringify(p))).toMatchObject({ ok: true, shape: "project" });
  });

  it("accepts the legacy pre-phase-3 fixture end to end, as the migration's input", () => {
    const parsed = parseProjectFile(JSON.stringify(prePhase3Fixture));
    expect(parsed).toMatchObject({ ok: true, shape: "project", methodSource: "none", project: { id: prePhase3Fixture.id } });
  });

  it("accepts a threat that still carries pre-registry mitigations for the store to fold", () => {
    const p = project();
    p.items[0].assets[0].threatScenarios.push(makeThreat({ id: "thr-1" }));
    (p.items[0].assets[0].threatScenarios[0] as unknown as { mitigations?: unknown }).mitigations = [
      "Harden the V2X stack",
      { id: "mit-1", title: "Rate-limit beacons", status: "proposed" },
    ];
    expect(parseProjectFile(JSON.stringify(p))).toMatchObject({ ok: true });
  });

  it("rejects a legacy mitigation status the registry would silently turn into proposed", () => {
    const p = project();
    const threat = makeThreat({ id: "thr-1" });
    (threat as unknown as { mitigations?: unknown }).mitigations = [{ id: "mit-1", title: "Rate-limit beacons", status: "done" }];
    p.items[0].assets[0].threatScenarios.push(threat);
    rejectedBy(JSON.stringify(p), "mit-1", "status");
  });

  it("rejects a legacy mitigation record id that collides with a tree record id", () => {
    const p = project();
    const threat = makeThreat({ id: "thr-1" });
    (threat as unknown as { mitigations?: unknown }).mitigations = [{ id: "ast-1", title: "Poses as the asset", status: "proposed" }];
    p.items[0].assets[0].threatScenarios.push(threat);
    rejectedBy(JSON.stringify(p), "Legacy mitigation", "ast-1");
  });

  it("keeps importing legitimate legacy duplicates: shared records, merges, registry collisions", () => {
    const p = project();
    const shared = [{ id: "mit-1", title: "Rate-limit beacons", status: "implemented" }];
    for (const id of ["thr-1", "thr-2"]) {
      const threat = makeThreat({ id });
      (threat as unknown as { mitigations?: unknown }).mitigations = shared;
      p.items[0].assets[0].threatScenarios.push(threat);
    }
    const mixed = makeThreat({ id: "thr-3" });
    (mixed as unknown as { mitigations?: unknown }).mitigations = [
      { id: "mit-1", title: "Same-title record merges by design", status: "proposed" },
      "A bare string",
      "",
      { id: "mit-2", title: "" }, // blank title: dropped by design
      { title: "No id and no status: both default" },
    ];
    p.items[0].assets[0].threatScenarios.push(mixed);
    p.controls.push(makeControl({ id: "mit-1", title: "Registry control sharing the legacy id; the migration re-mints" }));
    expect(parseProjectFile(JSON.stringify(p))).toMatchObject({ ok: true });
  });
});

describe("parseProjectFile — hazardous events", () => {
  it("accepts a not-yet-rated draft (null S/E/C) as incomplete valid work", () => {
    const parsed = parseProjectFile(JSON.stringify({ ...project(), ...withFunctionalSafety([hazardousEvent()]) }));
    expect(parsed).toMatchObject({ ok: true });
  });

  it("rejects HARA ratings outside the S/E/C scales", () => {
    const event = hazardousEvent({ classification: { severity: 4 } });
    rejectedBy(JSON.stringify({ ...project(), ...withFunctionalSafety([event]) }), "hev-1", "severity");
  });

  it("rejects an unknown ASIL value", () => {
    const event = hazardousEvent({ classification: { calculatedAsil: "X" } });
    rejectedBy(JSON.stringify({ ...project(), ...withFunctionalSafety([event]) }), "hev-1", "ASIL");
  });

  it("rejects an event whose item, asset or damage references do not resolve", () => {
    const danglingItem = hazardousEvent({ itemId: "itm-gone" });
    rejectedBy(JSON.stringify({ ...project(), ...withFunctionalSafety([danglingItem]) }), "hev-1");
    const danglingDamage = hazardousEvent({ linkedDamageScenarioIds: ["dmg-gone"] });
    rejectedBy(JSON.stringify({ ...project(), ...withFunctionalSafety([danglingDamage]) }), "hev-1");
  });

  it("round-trips a deleted damage ID as a blocking finding in a working copy", () => {
    const p = project();
    p.feasibilityMethod = "max";
    const asset = p.items[0].assets[0];
    asset.damageScenarios.push(makeDamage({ id: "live", title: "Display timing" }), makeDamage({ id: "retired", title: "Display timing" }));
    const event = newHazardousEvent({ itemId: "itm-1", assetId: asset.id, linkedDamageScenarioIds: ["live", "retired"] });
    p.functionalSafety = { ...functionalSafetyState(p), hazardousEvents: [event] };
    asset.damageScenarios.pop();

    const text = projectPackage(p, "max");
    const file = parseProjectFile(text, "working-copy");
    expect(file.ok).toBe(true);
    if (!file.ok) return;
    expect(file.project.functionalSafety?.hazardousEvents[0]).toEqual(JSON.parse(JSON.stringify(event)));
    expect(eventReferencesComplete(file.project, event)).toBe(false);
    expect(safetySummary(file.project).linkedCyberDamageCount).toBe(1);
    expect(safetyReadiness(file.project).checks.find(check => check.id === "event-references")).toMatchObject({ state: "blocking", eventIds: [event.id] });
    expect(parseProjectFile(text)).toMatchObject({ ok: false, error: expect.stringContaining("repair the links in Functional safety") });
    expect(() => createReviewSnapshot(file.project)).toThrow(event.id);
    file.project.functionalSafety!.hazardousEvents[0].linkedDamageScenarioIds = ["live"];
    expect(parseProjectFile(projectPackage(file.project, "max")).ok).toBe(true);
    expect(() => createReviewSnapshot(file.project)).not.toThrow();
  });

  it.each([
    { itemId: "missing-item" }, { assetId: "missing-asset" }, { safetyGoalId: "missing-goal" },
    { linkedDamageScenarioIds: ["retired", "outside"] }, { linkedDamageScenarioIds: ["retired", "ast-1"] },
    { linkedDamageScenarioIds: [" "] }, { classification: { severity: 4 } },
  ])("refuses invalid scope or malformed records even in a working copy (%j)", change => {
    const p = project();
    p.items[0].assets.push(makeAsset({ damageScenarios: [makeDamage({ id: "outside" })] }));
    const event = hazardousEvent({ assetId: "ast-1", linkedDamageScenarioIds: ["retired"], ...change });
    const file = parseProjectFile(JSON.stringify({ ...p, ...withFunctionalSafety([event]) }), "working-copy");
    expect(file).toMatchObject({ ok: false, error: expect.stringContaining(event.id) });
  });

  it("accepts an event that resolves within its item and selected asset", () => {
    const p = project();
    p.items[0].assets[0].damageScenarios.push(makeDamage({ id: "dmg-1" }));
    const event = hazardousEvent({ assetId: "ast-1", linkedDamageScenarioIds: ["dmg-1"] });
    expect(parseProjectFile(JSON.stringify({ ...p, ...withFunctionalSafety([event]) }))).toMatchObject({ ok: true });
  });
});

describe("parseProjectFile — feasibility method", () => {
  it("restores a legacy package header's method onto a project that has none", () => {
    const parsed = parseProjectFile(JSON.stringify(reportExport(project(), "max")));
    expect(parsed).toMatchObject({ ok: true, shape: "package", methodSource: "package" });
    if (parsed.ok) expect(parsed.project.feasibilityMethod).toBe("max");
  });

  it("reports a project-stated method and leaves absent methods flagged as bare legacy", () => {
    const stated = parseProjectFile(JSON.stringify({ ...project(), feasibilityMethod: "average" }));
    expect(stated).toMatchObject({ ok: true, methodSource: "project" });
    const bare = parseProjectFile(JSON.stringify(project()));
    expect(bare).toMatchObject({ ok: true, methodSource: "none" });
    const stored = parseProjectFile(JSON.stringify({ schemaVersion: 1, meta: { id: "prj-file-1" }, data: project() }));
    expect(stored).toMatchObject({ ok: true, methodSource: "none" });
  });

  it("rejects unsupported or conflicting method values rather than guessing", () => {
    rejectedBy(JSON.stringify({ ...project(), feasibilityMethod: "minimum" }), "feasibility method", "minimum");
    rejectedBy(JSON.stringify({ project: project(), meta: { feasibilityMethod: "minimum" } }), "feasibility method", "minimum");
    rejectedBy(JSON.stringify({ project: { ...project(), feasibilityMethod: "average" }, meta: { feasibilityMethod: "max" } }), "conflicts", "average");
  });

  it("accepts a package whose header and project agree", () => {
    const parsed = parseProjectFile(JSON.stringify({ project: { ...project(), feasibilityMethod: "max" }, meta: { feasibilityMethod: "max" } }));
    expect(parsed).toMatchObject({ ok: true, methodSource: "project" });
  });
});

describe("parseProjectFile — optional assessment sections", () => {
  it("rejects wrong-typed functional-safety scalars", () => {
    rejectedBy(JSON.stringify({ ...project(), functionalSafety: { status: {} as never, hazardousEvents: [] } }), "functional-safety status");
    rejectedBy(JSON.stringify({ ...project(), functionalSafety: { revision: {} as never, hazardousEvents: [] } }), "functional-safety revision");
  });

  it("rejects malformed architecture elements", () => {
    rejectedBy(JSON.stringify({ ...project(), architecture: { elements: [null], flows: [] } }), "Architecture element 1");
    rejectedBy(JSON.stringify({ ...project(), architecture: { elements: [{ id: "el-1", name: "n", kind: "fridge" as never, description: "", boundaries: [] }], flows: [] } }), "el-1", "kind");
  });

  it("rejects malformed assurance and aiEvidence lists", () => {
    rejectedBy(JSON.stringify({ ...project(), assurance: { goals: {} as never, claims: [] } }), "assurance goals");
    rejectedBy(JSON.stringify({ ...project(), assurance: { goals: [null], claims: [] } }), "assurance goal");
    rejectedBy(JSON.stringify({ ...project(), aiEvidence: [{}] }), "AI evidence record 1");
  });

  it("rejects wrong-typed report studio and narrative scalars", () => {
    rejectedBy(JSON.stringify({ ...project(), reportStudio: { audience: "board" as never } }), "report edition");
    const badNarrative = { id: "narr-1", audience: "engineering", content: 5, createdAt: "2026-01-01T00:00:00.000Z", source: "model", provider: {}, assurance: {}, decision: { status: "pending" } };
    rejectedBy(JSON.stringify({ ...project(), reportStudio: { narrative: badNarrative } }), "narrative");
  });

  it("rejects a saved narrative missing its edition or evidence references", () => {
    rejectedBy(JSON.stringify({ ...project(), reportStudio: { narrative: narrative({ audience: undefined }) } }), "narrative", "edition");
    rejectedBy(JSON.stringify({ ...project(), reportStudio: { narrative: narrative({ evidenceRefs: undefined }) } }), "narrative", "evidence reference");
  });

  it("rejects evidence records whose context, output or provider would crash the ledger", () => {
    rejectedBy(JSON.stringify({ ...project(), aiEvidence: [evidenceRecord({ context: null })] }), "ev-1", "context");
    rejectedBy(JSON.stringify({ ...project(), aiEvidence: [evidenceRecord({ output: null })] }), "ev-1", "output");
    rejectedBy(JSON.stringify({ ...project(), aiEvidence: [evidenceRecord({ provider: { ...providerTrace(), attemptedProviders: {} as never } })] }), "ev-1", "attempted-provider");
  });

  it("accepts a legacy idless mitigation linked entity and a complete evidence record", () => {
    const legacyRef = { kind: "mitigation", parentId: "thr-1", label: "Rate-limit beacons", snapshotFingerprint: "sig" };
    const record = evidenceRecord({ linkedEntities: [legacyRef] });
    expect(parseProjectFile(JSON.stringify({ ...project(), aiEvidence: [record] }))).toMatchObject({ ok: true });
  });

  it("accepts the current package round-trip", () => {
    expect(parseProjectFile(projectPackage(project(), "max"))).toMatchObject({ ok: true, shape: "package" });
  });
});

describe("package builder", () => {
  it("writes the same package Report Studio writes and names it by revision", () => {
    const p = project();
    const text = projectPackage(p, "max");
    const parsed = JSON.parse(text) as { project: { id: string }; meta: { feasibilityMethod: string } };
    expect(parsed.project.id).toBe("prj-file-1");
    expect(parsed.meta.feasibilityMethod).toBe("max");
    expect(text).toContain("\n  ");
    expect(projectPackageFilename(p)).toBe(`Gateway-TARA-TARA-R${reportStudioState(p).revision}.json`);
  });
});
