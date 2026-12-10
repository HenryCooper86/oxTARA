import { describe, expect, it } from "vitest";
import { compareAssessmentBaseline } from "./assessment-changes";
import { canonicalJson, sha256 } from "./governance";
import { withRecordRefs } from "./record-refs";
import { FEAS, IMPACT, makeAsset, makeAttackPath, makeControl, makeControlLink, makeDamage, makeItem, makeProject, makeThreat, STRICT_RISK_MODEL } from "./__fixtures__/project";
import { ensureProjectControls } from "./controls";
import type { Project, ProjectBaseline, ThreatScenario } from "./types";

// Deliberately raw / un-migrated (never run through ensureProjectControls): compareAssessmentBaseline
// normalises both sides itself now, so this fixture doubles as proof that it does -- see "compares
// identically whether or not either side has already been through the registry migration" below.
function fixture() {
  const path = makeAttackPath({ id: "path-1", feasibility: FEAS(5), treatment: { option: "reduce", rationale: "Isolate diagnostics" } });
  const asset = makeAsset({ damageScenarios: [makeDamage({ id: "damage-1", impact: IMPACT(4) })], threatScenarios: [makeThreat({ attackPaths: [path] })] });
  const project = makeProject({ items: [makeItem({ assets: [asset] })] });
  const snapshot = structuredClone(project);
  const baseline: ProjectBaseline = { id: "baseline-1", name: "Reviewed gateway", createdBy: "owner", createdAt: "2026-09-01T00:00:00Z", snapshot, digest: sha256(canonicalJson(snapshot)) };
  return { project, baseline, path, asset };
}

describe("assessment changes since a sealed baseline", () => {
  it("ignores save timestamps and report workflow edits without mutating either input", () => {
    const { project, baseline } = fixture();
    project.updatedAt = "2026-09-07T00:00:00Z";
    project.reportStudio = { audience: "engineering", status: "draft", revision: 4, templateId: "report", templateVersion: "1" };
    const before = JSON.stringify({ project, baseline });
    expect(compareAssessmentBaseline(project, baseline).changes).toEqual([]);
    expect(JSON.stringify({ project, baseline })).toBe(before);
  });

  it("flags an unchanged decision after its feasibility evidence changes and preserves the exact navigation target", () => {
    const { project, baseline, path, asset } = fixture();
    path.feasibility.equipment = 1;
    expect(compareAssessmentBaseline(project, baseline).changes).toMatchObject([{ state: "changed", fields: ["Attack path"], decisionNeedsReview: true, target: { id: "path-1", kind: "attackPath", itemId: project.items[0].id, assetId: asset.id, threatId: asset.threatScenarios[0].id } }]);
  });

  it("tracks additions and removals without offering a live target for deleted evidence", () => {
    const { project, baseline, asset } = fixture();
    asset.threatScenarios[0].attackPaths = [makeAttackPath({ id: "path-new", title: "New route" })];
    const changes = compareAssessmentBaseline(project, baseline).changes;
    expect(changes.find((change) => change.state === "added")).toMatchObject({ target: { id: "path-new" }, decisionNeedsReview: false });
    expect(changes.find((change) => change.state === "removed")).toMatchObject({ target: null, label: baseline.snapshot.items[0].assets[0].threatScenarios[0].attackPaths[0].title });
  });

  it("compares damage evidence on an asset before any threats or paths exist", () => {
    const retained = makeDamage({ id: "retained", title: "Display state unavailable", impact: { ...IMPACT(0), operational: 1 } });
    const removed = makeDamage({ id: "removed", title: "Previous service delay", impact: IMPACT(2) });
    const asset = makeAsset({ damageScenarios: [retained, removed], threatScenarios: [] });
    const project = withRecordRefs(makeProject({ items: [makeItem({ assets: [asset] })] }));
    const snapshot = structuredClone(project);
    const baseline = { id: "before", name: "Initial scope", createdBy: "owner", createdAt: "2026-11-01", snapshot, digest: sha256(canonicalJson(snapshot)) };
    const live = project.items[0].assets[0];
    live.damageScenarios[0].impact.operational = 3;
    live.damageScenarios[0].impactRationale = "Revised after review";
    live.damageScenarios[1] = makeDamage({ id: "added", title: "Previous service delay", impact: IMPACT(0) });

    const { valid, changes } = compareAssessmentBaseline(withRecordRefs(project), baseline);
    expect(valid).toBe(true);
    expect(changes).toHaveLength(3);
    expect(changes.some(change => change.decisionNeedsReview)).toBe(false);
    const changed = changes.find(change => change.state === "changed");
    expect(changed).toMatchObject({ target: { kind: "damage", id: "retained", itemId: project.items[0].id, assetId: live.id }, ref: snapshot.recordRefs!.byId.retained });
    expect(changed?.details).toContainEqual({ group: "Damage evidence", field: "Impact › Operational", before: "1", after: "3" });
    expect(changed?.details).toContainEqual({ group: "Damage evidence", field: "Impact rationale", before: "Not recorded", after: "Revised after review" });
    const deletion = changes.find(change => change.state === "removed");
    expect(deletion).toMatchObject({ label: removed.title, target: null, ref: snapshot.recordRefs!.byId.removed });
    expect(deletion?.details).toContainEqual({ group: "Damage evidence", field: "Impact › Safety", before: "2", after: "Not recorded" });
    const addition = changes.find(change => change.state === "added");
    expect(addition).toMatchObject({ target: { id: "added", kind: "damage" } });
    expect(addition?.details).toContainEqual({ group: "Damage evidence", field: "Impact › Safety", before: "Not recorded", after: "0" });
    expect(sha256(canonicalJson(snapshot))).toBe(baseline.digest);
  });

  it("lists unrelated damage independently and flags only the path whose linked evidence changed", () => {
    const { project, baseline, asset, path } = fixture();
    path.damageScenarioId = "damage-1";
    baseline.snapshot.items[0].assets[0].threatScenarios[0].attackPaths[0].damageScenarioId = "damage-1";
    baseline.digest = sha256(canonicalJson(baseline.snapshot));
    asset.damageScenarios.push(makeDamage({ id: "independent", impact: IMPACT(0) }));
    expect(compareAssessmentBaseline(project, baseline).changes).toMatchObject([
      { state: "added", target: { kind: "damage", id: "independent" }, decisionNeedsReview: false },
    ]);
    asset.damageScenarios[0].impact.safety = 2;
    expect(compareAssessmentBaseline(project, baseline).changes[0]).toMatchObject({ fields: ["Damage evidence"], decisionNeedsReview: true });
  });

  it("distinguishes a changed decision from an unchanged decision affected by changed evidence", () => {
    const { project, baseline, path } = fixture();
    path.treatment!.rationale = "Updated after bench review";
    expect(compareAssessmentBaseline(project, baseline).changes[0]).toMatchObject({ fields: ["Treatment decision"], decisionNeedsReview: false });
  });

  it("detects changes to attributed architecture without flagging unrelated diagram objects", () => {
    const { project, baseline, asset } = fixture();
    const source = { generatedThreatId: "generated", ruleId: "rule", rulePackId: "pack", rulePackVersion: "1", elementIds: ["ecu"] };
    asset.threatScenarios[0].architectureSource = source;
    project.architecture = { elements: [{ id: "ecu", name: "Gateway", kind: "process", description: "Gateway", boundaries: [], security: {} }], flows: [] };
    baseline.snapshot = structuredClone(project);
    baseline.digest = sha256(canonicalJson(baseline.snapshot));
    project.architecture.elements[0].position = { x: 400, y: 200 };
    project.architecture.elements.push({ id: "unrelated", name: "Another ECU", kind: "process", description: "Elsewhere", boundaries: [], security: { authenticated: true } });
    expect(compareAssessmentBaseline(project, baseline).changes).toEqual([]);
    project.architecture.elements[0].security!.authenticated = true;
    expect(compareAssessmentBaseline(project, baseline).changes[0]).toMatchObject({ fields: ["Architecture evidence"], decisionNeedsReview: true });
  });

  it("does not label a retained threat as new when its last path is removed", () => {
    const { project, baseline, asset } = fixture();
    const threat = asset.threatScenarios[0];
    threat.attackPaths = [];
    const changes = compareAssessmentBaseline(project, baseline).changes;
    expect(changes.find((change) => change.target?.id === threat.id)).toMatchObject({ state: "changed", fields: ["Attack-path coverage"] });
    expect(changes.filter((change) => change.state === "added")).toEqual([]);
  });

  it("includes newly scoped assets before they have threat scenarios", () => {
    const { project, baseline } = fixture();
    const asset = makeAsset({ name: "New sensor" });
    project.items[0].assets.push(asset);
    expect(compareAssessmentBaseline(project, baseline).changes).toMatchObject([{ state: "added", target: { kind: "asset", id: asset.id } }]);
  });

  it("refuses a corrupted or foreign baseline instead of presenting trusted comparison results", () => {
    const { project, baseline } = fixture();
    baseline.snapshot.name = "Tampered";
    expect(compareAssessmentBaseline(project, baseline)).toMatchObject({ valid: false, changes: [] });
    baseline.digest = sha256(canonicalJson(baseline.snapshot));
    baseline.snapshot.id = "another-project";
    baseline.digest = sha256(canonicalJson(baseline.snapshot));
    expect(compareAssessmentBaseline(project, baseline)).toMatchObject({ valid: false, changes: [] });
  });

  it("flags a risk-model change as a Scope field, not the default", () => {
    const { project, baseline } = fixture();
    project.riskModel = STRICT_RISK_MODEL;
    const changes = compareAssessmentBaseline(project, baseline).changes;
    expect(changes.length).toBeGreaterThan(0);
    for (const change of changes) expect(change.fields).toContain("Scope");
    expect(changes.some((change) => change.details.some((detail) => detail.field.includes("Risk model")))).toBe(true);
    const pathChange = changes.find((change) => change.target?.id === "path-1");
    expect(pathChange?.decisionNeedsReview).toBe(true);
  });
});

describe("field-level baseline evidence", () => {
  it("shows the exact baseline and current feasibility ratings without unchanged fields", () => {
    const { project, baseline, path } = fixture();
    path.feasibility.equipment = 1;
    expect(compareAssessmentBaseline(project, baseline).changes[0].details).toEqual([
      { group: "Attack path", field: "Feasibility › Equipment", before: "5", after: "1" },
    ]);
  });

  it("reports a rationale edit as a labelled field change", () => {
    const { project, baseline, path } = fixture();
    path.feasibilityRationale = "Requires bench access";
    const [change] = compareAssessmentBaseline(project, baseline).changes;
    expect(change.details).toContainEqual({ group: "Attack path", field: "Feasibility rationale", before: "Not recorded", after: "Requires bench access" });
  });

  it("identifies damage records by ID when their order changes, labelling them without the internal id", () => {
    const { project, baseline, asset } = fixture();
    asset.damageScenarios.push(makeDamage({ id: "damage-2", title: "Fleet disruption", impact: IMPACT(1) }));
    baseline.snapshot = structuredClone(project);
    baseline.digest = sha256(canonicalJson(baseline.snapshot));
    asset.damageScenarios.reverse();
    asset.damageScenarios.find((entry) => entry.id === "damage-2")!.impact.safety = 4;
    expect(compareAssessmentBaseline(project, baseline).changes[0].details).toEqual([
      { group: "Damage evidence", field: "Fleet disruption › Impact › Safety", before: "1", after: "4" },
    ]);
  });

  it("preserves multiline rationale and distinguishes an absent value from a blank value", () => {
    const { project, baseline, path } = fixture();
    path.treatment!.rationale = "Bench review\nGateway rejects unauthenticated commands.";
    path.treatment!.decidedBy = "";
    expect(compareAssessmentBaseline(project, baseline).changes[0].details).toEqual(expect.arrayContaining([
      { group: "Treatment decision", field: "Rationale", before: "Isolate diagnostics", after: "Bench review\nGateway rejects unauthenticated commands." },
      { group: "Treatment decision", field: "Decided by", before: "Not recorded", after: "Blank" },
    ]));
  });

  it("keeps removed record evidence readable after its live navigation target is gone", () => {
    const { project, baseline, asset } = fixture();
    asset.threatScenarios[0].attackPaths = [];
    const removed = compareAssessmentBaseline(project, baseline).changes.find((change) => change.state === "removed")!;
    expect(removed.target).toBeNull();
    expect(removed.details).toEqual(expect.arrayContaining([
      { group: "Attack path", field: "Feasibility › Equipment", before: "5", after: "Not recorded" },
      { group: "Treatment decision", field: "Rationale", before: "Isolate diagnostics", after: "Not recorded" },
    ]));
  });

  it("includes evidence for added records without inventing a baseline value", () => {
    const { project, baseline, asset } = fixture();
    asset.threatScenarios[0].attackPaths.push(makeAttackPath({ id: "new-path", title: "Service access" }));
    const added = compareAssessmentBaseline(project, baseline).changes.find((change) => change.state === "added")!;
    expect(added.details).toContainEqual({ group: "Attack path", field: "Title", before: "Not recorded", after: "Service access" });
    expect(added.details.some((detail) => detail.group === "Scope")).toBe(false);
  });

  it("shows a threat gaining a registry control link as a per-record field change", () => {
    const { project, baseline, asset } = fixture();
    project.controls = [makeControl({ id: "ctl-1", title: "Secure boot" })];
    asset.threatScenarios[0].controlLinks = [makeControlLink({ controlId: "ctl-1" })];
    const change = compareAssessmentBaseline(project, baseline).changes.find(entry => entry.target?.kind === "threat");
    expect(change?.fields).toEqual(["Link scope"]);
    expect(change?.details).toEqual([{ group: "Link scope", field: "ctl-1 · Secure boot", before: "Unlinked", after: "Threat level" }]);
  });

  // A baseline sealed before the registry existed still holds legacy `mitigations` records --
  // comparing it as-is against a migrated live project would read as "every mitigation
  // removed, every control added" even though nothing was actually edited. Normalising the
  // baseline's own snapshot through the same migration before diffing is what prevents that.
  it("reports no change comparing a legacy baseline against the same content after migration", () => {
    // A stable id, not a bare string: a bare string mints a fresh id on every migration, so
    // migrating the baseline's snapshot and the live project as two independent clones (as
    // this test does, deliberately) would converge on two DIFFERENT control ids and read as
    // a spurious edit -- a legacy record shape with an id already fixed on disk does not.
    const legacyThreatScenario = { ...makeThreat({ id: "t1" }), mitigations: [{ id: "mit-1", title: "Secure boot", status: "proposed" }] } as unknown as ThreatScenario;
    const legacyAsset = makeAsset({ id: "a1", threatScenarios: [legacyThreatScenario] });
    const legacyProject: Project = makeProject({ id: "legacy-1", items: [makeItem({ id: "i1", assets: [legacyAsset] })] });
    const snapshot = structuredClone(legacyProject);
    const baseline: ProjectBaseline = {
      id: "baseline-legacy", name: "Legacy baseline", createdBy: "owner", createdAt: "2026-09-01T00:00:00Z",
      snapshot, digest: sha256(canonicalJson(snapshot)),
    };
    const migrated = ensureProjectControls(structuredClone(legacyProject));
    expect(compareAssessmentBaseline(migrated, baseline).changes).toEqual([]);
  });

  // A bare-string legacy mitigation (the oldest storage shape -- no id on disk at all) is
  // the harder case: `legacyRecord` must mint a DETERMINISTIC id for it (keyed off the
  // threat id and normalised title), or the baseline's independent migration and the live
  // project's independent migration mint two different fresh ids for the exact same
  // control, and every threat that had a bare-string mitigation reads as "control removed,
  // control added" on the very first comparison after the upgrade -- forever, since a
  // baseline sealed before the registry existed can never be re-sealed.
  it("reports no change comparing a string-legacy baseline against the migrated, JSON-round-tripped live project, twice in a row", () => {
    const legacyThreatScenario = { ...makeThreat({ id: "t1" }), mitigations: ["Secure boot"] } as unknown as ThreatScenario;
    const legacyAsset = makeAsset({ id: "a1", threatScenarios: [legacyThreatScenario] });
    const legacyProject: Project = makeProject({ id: "legacy-string", items: [makeItem({ id: "i1", assets: [legacyAsset] })] });
    const snapshot = structuredClone(legacyProject);
    const baseline: ProjectBaseline = {
      id: "baseline-legacy-string", name: "Legacy string baseline", createdBy: "owner", createdAt: "2026-09-01T00:00:00Z",
      snapshot, digest: sha256(canonicalJson(snapshot)),
    };
    // The live project: migrated independently of the baseline, then round-tripped through
    // JSON -- exactly what a project saved right after migration looks like once reloaded.
    const migrated = JSON.parse(JSON.stringify(ensureProjectControls(structuredClone(legacyProject)))) as Project;
    expect(compareAssessmentBaseline(migrated, baseline).changes).toEqual([]);
    // A second comparison must not mint yet another id and disagree with the first.
    expect(compareAssessmentBaseline(migrated, baseline).changes).toEqual([]);
  });

  // The live project needs normalising too, not just the baseline. A threat imported (or
  // hand-restored) from a project that predates the `controlLinks` field entirely has no
  // key for it at all -- the store's per-edit choke point only resolves staged titles (a
  // no-op here), never re-migrates. Sealing a baseline right after adding such a threat,
  // then comparing against the still-unedited live project, must report no change;
  // normalising only one side reproduces a spurious "Controls: Empty list → Not recorded"
  // on this exact, never-edited threat.
  it("compares identically whether or not either side has already been through the registry migration", () => {
    const project = makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: [makeThreat({ id: "t-fresh" })] })] })] });
    delete (project.items[0].assets[0].threatScenarios[0] as { controlLinks?: unknown }).controlLinks;
    expect(project.items[0].assets[0].threatScenarios[0].controlLinks).toBeUndefined();
    const snapshot = structuredClone(project);
    const baseline: ProjectBaseline = {
      id: project.id, name: "Sealed right after the edit", createdBy: "owner", createdAt: "2026-09-01T00:00:00Z",
      snapshot, digest: sha256(canonicalJson(snapshot)),
    };
    expect(compareAssessmentBaseline(project, baseline).changes).toEqual([]);
  });

  // `pendingControlTitles` is transient staging, never persisted content -- it must never
  // itself read as an edit, even while it differs between the live copy and the baseline.
  it("does not diff a producer's transient pendingControlTitles field", () => {
    const { project, baseline, asset } = fixture();
    asset.threatScenarios[0].pendingControlTitles = ["Secure boot"];
    expect(compareAssessmentBaseline(project, baseline).changes).toEqual([]);
  });
});

describe("record references in the comparison", () => {
  it("labels changes with the record reference, using the baseline's own map for removed records", () => {
    const { project, baseline, asset } = fixture();
    const sealedProject = withRecordRefs(project);
    const sealed: ProjectBaseline = { ...baseline, snapshot: structuredClone(sealedProject), digest: sha256(canonicalJson(structuredClone(sealedProject))) };
    // remove the original path, add a new one
    asset.threatScenarios[0].attackPaths = [makeAttackPath({ id: "path-new", title: "New route" })];
    const changes = compareAssessmentBaseline(withRecordRefs({ ...sealedProject, items: project.items }), sealed).changes;
    expect(changes.find((change) => change.state === "removed")?.ref).toBe("AP-001");
    expect(changes.find((change) => change.state === "added")?.ref).toBe("AP-002");
  });
});

// A registry control is a project-wide record, independent of any threat that links it --
// its own status/owner/description edits must diff as their own record (`control/<id>`),
// never folded into whichever threat happens to link it (or invisible when it links none).
describe("registry control records in the comparison", () => {
  // The fixture's control is linked from a real threat (not just present, unlinked, in the
  // registry) so "no threat-level change" below is an assertion that could actually fail --
  // a bug that folded the control's own edit into the linking threat's "Threat and controls"
  // group too (or duplicated it there) would surface as a second change here.
  function controlFixture() {
    const control = makeControl({ id: "ctl-1", title: "Secure boot", status: "proposed" });
    const threat = makeThreat({ id: "t1", controlLinks: [makeControlLink({ controlId: "ctl-1" })] });
    const project = makeProject({ controls: [control], items: [makeItem({ assets: [makeAsset({ threatScenarios: [threat] })] })] });
    const snapshot = structuredClone(project);
    const baseline: ProjectBaseline = { id: "baseline-ctl", name: "Sealed with one control", createdBy: "owner", createdAt: "2026-09-01T00:00:00Z", snapshot, digest: sha256(canonicalJson(snapshot)) };
    return { project, baseline };
  }

  it("flags a control's status change as its own record, not a threat-level change", () => {
    const { project, baseline } = controlFixture();
    project.controls![0].status = "implemented";
    const changes = compareAssessmentBaseline(project, baseline).changes;
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ state: "changed", label: "Secure boot", fields: ["Control"], target: { kind: "control", id: "ctl-1" } });
  });

  it("shows coverage before and after and flags only decisions whose applicable controls changed", () => {
    const { project, baseline } = controlFixture();
    const threat = project.items[0].assets[0].threatScenarios[0];
    threat.title = "Configuration review";
    threat.attackPaths = ["Standard review", "Urgent review"].map((title, index) => makeAttackPath({
      id: `path-${index + 1}`, title, treatment: { option: "retain", rationale: "Workshop decision" },
    }));
    threat.controlLinks[0].attackPathIds = ["path-1"];
    const live = withRecordRefs(project);
    baseline.snapshot = structuredClone(live);
    baseline.digest = sha256(canonicalJson(baseline.snapshot));
    delete live.items[0].assets[0].threatScenarios[0].controlLinks[0].attackPathIds;
    const { changes } = compareAssessmentBaseline(live, baseline);
    expect(changes.filter(change => change.decisionNeedsReview).map(change => change.target?.id)).toEqual(["path-2"]);
    expect(changes.find(change => change.target?.kind === "control")?.details).toContainEqual({
      group: "Link scope", field: "TS-001 · Configuration review", before: "AP-001 · Standard review", after: "Threat level",
    });
    expect(changes.find(change => change.target?.kind === "threat")?.details).toContainEqual({
      group: "Link scope", field: "MT-001 · Secure boot", before: "AP-001 · Standard review", after: "Threat level",
    });
    expect(changes.some(change => change.target?.id === "path-1")).toBe(false);
  });

  it("ignores link and path ordering, and reads retired scope from the sealed snapshot", () => {
    const { project, baseline } = controlFixture();
    const threat = project.items[0].assets[0].threatScenarios[0];
    const paths = ["a", "b"].map(id => makeAttackPath({ id, title: "Review route" }));
    threat.attackPaths = paths;
    threat.controlLinks[0].attackPathIds = ["a", "b"];
    project.controls.push(makeControl({ id: "ctl-2", title: "Release sign-off" }));
    threat.controlLinks.push({ controlId: "ctl-2" });
    const live = withRecordRefs(project);
    baseline.snapshot = structuredClone(live);
    baseline.digest = sha256(canonicalJson(baseline.snapshot));
    const local = live.items[0].assets[0].threatScenarios[0];
    local.controlLinks[0].attackPathIds!.reverse();
    local.controlLinks.reverse();
    expect(compareAssessmentBaseline(live, baseline).changes).toEqual([]);

    local.controlLinks = local.controlLinks.filter(link => link.controlId !== "ctl-1");
    local.attackPaths = [];
    const changed = compareAssessmentBaseline(live, baseline).changes.find(change => change.target?.id === "ctl-1");
    expect(changed?.details).toEqual([expect.objectContaining({
      group: "Link scope", before: "AP-001 · Review route\nAP-002 · Review route", after: "Unlinked",
    })]);
    expect(sha256(canonicalJson(baseline.snapshot))).toBe(baseline.digest);
  });

  it("flags a control's owner-only change as a Control field change", () => {
    const { project, baseline } = controlFixture();
    project.controls![0].owner = "Ada";
    const changes = compareAssessmentBaseline(project, baseline).changes;
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ state: "changed", fields: ["Control"], target: { kind: "control", id: "ctl-1" } });
    expect(changes[0].details).toContainEqual(expect.objectContaining({ group: "Control", field: "Owner", before: "Not recorded", after: "Ada" }));
  });

  it("flags a control's description-only change as a Control field change", () => {
    const { project, baseline } = controlFixture();
    project.controls![0].description = "Verifies the signature chain before boot";
    const changes = compareAssessmentBaseline(project, baseline).changes;
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ state: "changed", fields: ["Control"], target: { kind: "control", id: "ctl-1" } });
    expect(changes[0].details).toContainEqual(expect.objectContaining({ group: "Control", field: "Description", before: "Not recorded", after: "Verifies the signature chain before boot" }));
  });

  it("reports a newly added, unlinked registry control as added", () => {
    const { project, baseline } = controlFixture();
    project.controls!.push(makeControl({ id: "ctl-2", title: "Rotate keys" }));
    const changes = compareAssessmentBaseline(project, baseline).changes;
    const added = changes.find((change) => change.target?.kind === "control" && change.target.id === "ctl-2");
    expect(added).toMatchObject({ state: "added", label: "Rotate keys", target: { kind: "control", id: "ctl-2" } });
    expect(added?.details).toContainEqual(expect.objectContaining({ group: "Control", field: "Title" }));
  });
});
