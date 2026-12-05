import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { collectSearchHits, rankSearchHits, searchProject, SEARCH_KINDS, type SearchHit, type SearchKind } from "./search";
import {
  FEAS, IMPACT, sealTestEvidence, makeAsset, makeAttackPath, makeControl, makeControlLink, makeDamage, makeItem, makeProject, makeThreat,
} from "./__fixtures__/project";
import { newGoal, newClaim } from "./assurance";
import prePhase3Fixture from "./__fixtures__/pre-phase-3-project.json";
import type { Project } from "./types";
import { GlobalSearch } from "../components/overlay/GlobalSearch";
import { optionId } from "../components/overlay/global-search-helpers";
import { withRecordRefs } from "./record-refs";
import { ensureProjectControls, mergeControls } from "./controls";

/** Returns a fresh deep clone every call so no test can leak a mutation into another —
 *  same convention as assurance.test.ts/reporting.test.ts/treatment.test.ts's own
 *  loadPrePhase3Fixture, kept local rather than imported since none of those files
 *  export it and this file is not in this task's scope to add that export to. */
function loadPrePhase3Fixture(): Project {
  // Its mitigations are still bare strings on disk; `ensureProjectControls` is what
  // store.tsx runs at the storage boundary, so this is the shape every consumer of a
  // loaded legacy project actually sees.
  return ensureProjectControls(JSON.parse(JSON.stringify(prePhase3Fixture)) as Project);
}

// Imported directly from search.ts (not hand-duplicated here) so this list
// can never quietly fall one member behind SearchKind's own union -- a
// twelfth kind added to the union and not to SEARCH_KINDS is a compile
// error in search.ts itself (see its AllSearchKindsListed guard), not a
// silent gap this test file could independently drift out of sync with.
const ALL_KINDS: SearchKind[] = [...SEARCH_KINDS];

/** A project with at least one real record of every searchable kind
 *  spec §4.3 requires, each with a distinctive label so a query can target
 *  it specifically. Built by hand (not `makeProject`'s one-item-one-asset
 *  default) because architecture, functional safety and the assurance case
 *  aren't covered by that fixture's shape at all. */
function fullProject(): {
  project: Project; item: ReturnType<typeof makeItem>; asset: ReturnType<typeof makeAsset>;
  damage: ReturnType<typeof makeDamage>; threat: ReturnType<typeof makeThreat>; attackPath: ReturnType<typeof makeAttackPath>;
  control: ReturnType<typeof makeControl>;
} {
  const attackPath = makeAttackPath({ title: "Rogue diagnostic session hijack", feasibility: FEAS(3) });
  const control = makeControl({ title: "Mutual TLS on the diagnostic channel" });
  const threat = makeThreat({
    title: "Spoofed UDS diagnostic session",
    attackPaths: [attackPath],
    controlLinks: [makeControlLink({ controlId: control.id })],
  });
  const damage = makeDamage({ title: "Unauthorized ECU reflash", impact: IMPACT(2) });
  const asset = makeAsset({
    name: "Gateway ECU Firmware",
    damageScenarios: [damage],
    threatScenarios: [threat],
  });
  const item = makeItem({ name: "Central Gateway", assets: [asset], safetyGoals: [
    { id: "sg_display", title: "Keep the service display legible", description: "", asil: "B" },
  ] });

  const project = makeProject({
    controls: [control],
    items: [item],
    architecture: {
      elements: [
        { id: "el_1", name: "Telematics Processor", kind: "process", description: "Runs the V2X stack", boundaries: [] },
        { id: "el_2", name: "Backend Fleet Server", kind: "externalInteractor", description: "", boundaries: [] },
      ],
      flows: [
        {
          id: "flw_1", name: "OTA Update Channel", sourceId: "el_2", targetId: "el_1",
          protocol: "HTTPS", crossesBoundary: true, authenticated: true, description: "",
        },
      ],
    },
    functionalSafety: {
      standardVersion: "2018",
      status: "draft",
      revision: 1,
      hazardousEvents: [
        {
          id: "haz_1", itemId: item.id, title: "Loss of braking torque request",
          malfunctioningBehavior: "", operationalSituation: "", hazard: "", harm: "", affectedPersons: "",
          linkedDamageScenarioIds: [],
          classification: {
            severity: 2, exposure: 2, controllability: 2,
            severityRationale: "", exposureRationale: "", controllabilityRationale: "",
            calculatedAsil: "B", source: "engineer", decision: { status: "pending" },
          },
          createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
    },
    assurance: {
      goals: [newGoal({ id: "goal_1", statement: "Reject unsigned firmware images", threatScenarioIds: [threat.id] })],
      claims: [newClaim({ id: "claim_1", statement: "Pen test found no signature bypass", goalId: "goal_1", rationale: "See report R-114." })],
    },
    continuousAssurance: {
      schemaVersion: 2,
      components: [{
        id: "component_1", bomRef: "pkg:openssl", name: "OpenSSL", version: "3.2.1", type: "library", scope: "required",
        supplier: "OpenSSL Project", purl: "pkg:generic/openssl@3.2.1", licenses: ["Apache-2.0"], source: "manual",
        createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
      }],
      vulnerabilities: [{
        id: "vulnerability_1", cveId: "CVE-2026-12345", summary: "TLS parser memory corruption", source: "Supplier advisory",
        severity: "high", cvssScore: 8.1, componentIds: ["component_1"], referenceUrls: [],
        detectedAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
      }],
      vexStatements: [{
        id: "vex_1", vulnerabilityId: "vulnerability_1", componentId: "component_1", status: "affected",
        impactStatement: "Gateway TLS path is reachable", actionStatement: "Upgrade OpenSSL", assessedBy: "owner",
        createdAt: "2026-01-01T00:00:00.000Z",
      }],
      testEvidence: [{
        id: "evidence_1", title: "TLS exploit regression", type: "penetration", outcome: "passed", tool: "Security lab",
        executedAt: "2026-01-01T00:00:00.000Z", recordedAt: "2026-01-01T00:00:00.000Z", recordedBy: "owner",
        componentIds: ["component_1"], vulnerabilityIds: ["vulnerability_1"], threatIds: [], recordDigest: "digest",
      }],
      changeImpacts: [{
        id: "change_1", title: "Upgrade gateway TLS stack", summary: "Moves to the patched supplier build", impact: "high", status: "inReview",
        componentIds: ["component_1"], vulnerabilityIds: ["vulnerability_1"], evidenceIds: ["evidence_1"], threatIds: [],
        requiredActions: ["Run regression suite"], createdBy: "owner",
        createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
      }],
      knowledgeRevisions: [{
        id: "knowledge_revision_1", knowledgeId: "knowledge_1", revision: 1, kind: "control", status: "active",
        title: "Signed update enforcement", description: "Reject unsigned OTA packages", source: "capec", externalId: "CAPEC-184",
        tags: ["ota"], preconditions: [], attackSteps: ["Deliver forged firmware"], mitigations: ["Verify update signatures"],
        componentTypes: ["firmware"], createdBy: "owner", createdAt: "2026-01-01T00:00:00.000Z", recordDigest: "digest",
      }],
      knowledgeApplications: [],
      importRecords: [{
        id: "import_1", format: "cycloneDx", sourceName: "Supplier release BOM", documentDigest: "digest",
        recordsRead: 12, recordsAdded: 4, recordsUpdated: 1, warnings: [], importedBy: "owner",
        importedAt: "2026-01-01T00:00:00.000Z", recordDigest: "digest",
      }],
      monitors: [{
        id: "monitor_1", name: "Critical CVE exposure watch", kind: "vulnerabilityExposure", cadence: "daily", status: "active",
        createdBy: "owner", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
      }],
      monitorRuns: [],
      monitorFindings: [{
        id: "finding_1", monitorId: "monitor_1", runId: "run_1", fingerprint: "vulnerability:vulnerability_1",
        severity: "high", status: "open", title: "TLS exposure remains open", detail: "The affected gateway parser is reachable.",
        vulnerabilityId: "vulnerability_1", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
      }],
      integrations: [{
        id: "integration_1", name: "OSV advisory connector", kind: "osv", direction: "inbound", status: "active",
        endpoint: "https://api.osv.dev/v1", createdBy: "owner",
        createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
      }],
      integrationSyncs: [],
      auditLog: [],
    },
  });

  return { project, item, asset, damage, threat, attackPath, control };
}

describe("searchProject", () => {
  it("reaches every searchable project and assurance record kind", () => {
    // Matching only `results.length > 0` here would pass even if most kinds
    // were silently missing — asserting the set pins the whole traversal.
    const kinds = new Set(searchProject(fullProject().project, "").map((hit) => hit.kind));
    expect(kinds).toEqual(new Set(ALL_KINDS));
  });

  it.each(ALL_KINDS)("kind %s is reachable by a query that targets only it", (kind) => {
    const queryByKind: Record<SearchKind, string> = {
      item: "Central Gateway",
      asset: "Gateway ECU Firmware",
      damage: "Unauthorized ECU reflash",
      threat: "Spoofed UDS diagnostic session",
      attackPath: "Rogue diagnostic session hijack",
      control: "Mutual TLS on the diagnostic channel",
      element: "Telematics Processor",
      flow: "OTA Update Channel",
      hazardousEvent: "Loss of braking torque request",
      safetyGoal: "Keep the service display legible",
      goal: "Reject unsigned firmware images",
      claim: "Pen test found no signature bypass",
      component: "OpenSSL 3.2.1",
      vulnerability: "CVE-2026-12345",
      vexStatement: "Gateway TLS path is reachable",
      testEvidence: "TLS exploit regression",
      changeImpact: "Upgrade gateway TLS stack",
      attackKnowledge: "Signed update enforcement",
      importRecord: "Supplier release BOM",
      monitor: "Critical CVE exposure watch",
      monitorFinding: "TLS exposure remains open",
      integration: "OSV advisory connector",
    };
    const hits = searchProject(fullProject().project, queryByKind[kind]);
    expect(hits.some((hit) => hit.kind === kind)).toBe(true);
  });

  it("returns [] for a query that matches nothing in any label or context", () => {
    expect(searchProject(fullProject().project, "zzzznonexistentquery")).toEqual([]);
  });

  it("carries the view each hit's record actually lives in", () => {
    const byKind = new Map(searchProject(fullProject().project, "").map((hit) => [hit.kind, hit] as const));
    expect(byKind.get("item")?.view).toBe("tara");
    expect(byKind.get("asset")?.view).toBe("tara");
    expect(byKind.get("damage")?.view).toBe("tara");
    expect(byKind.get("threat")?.view).toBe("tara");
    expect(byKind.get("attackPath")?.view).toBe("tara");
    expect(byKind.get("control")?.view).toBe("tara");
    expect(byKind.get("element")?.view).toBe("architecture");
    expect(byKind.get("flow")?.view).toBe("architecture");
    expect(byKind.get("hazardousEvent")?.view).toBe("safety");
    expect(byKind.get("goal")?.view).toBe("assurance");
    expect(byKind.get("claim")?.view).toBe("assurance");
    expect(byKind.get("component")?.view).toBe("continuousAssurance");
    expect(byKind.get("vulnerability")?.view).toBe("continuousAssurance");
    expect(byKind.get("vexStatement")?.view).toBe("continuousAssurance");
    expect(byKind.get("testEvidence")?.view).toBe("continuousAssurance");
    expect(byKind.get("changeImpact")?.view).toBe("continuousAssurance");
    expect(byKind.get("attackKnowledge")?.view).toBe("continuousAssurance");
    expect(byKind.get("importRecord")?.view).toBe("continuousAssurance");
    expect(byKind.get("monitor")?.view).toBe("continuousAssurance");
    expect(byKind.get("monitorFinding")?.view).toBe("continuousAssurance");
    expect(byKind.get("integration")?.view).toBe("continuousAssurance");
  });

  it("adds the linked controls' references to a test-evidence hit's context, and leaves it unchanged without links", () => {
    const controls = [
      makeControl({ id: "c1", title: "Control 1" }),
      makeControl({ id: "c2", title: "Control 2" }),
      makeControl({ id: "c3", title: "Control 3" }),
      makeControl({ id: "c4", title: "Control 4" }),
    ];
    const emptyContinuousAssurance = {
      schemaVersion: 2 as const, components: [], vulnerabilities: [], vexStatements: [],
      changeImpacts: [], knowledgeRevisions: [], knowledgeApplications: [], importRecords: [],
      monitors: [], monitorRuns: [], monitorFindings: [], integrations: [], integrationSyncs: [], auditLog: [],
    };
    const linked = withRecordRefs(makeProject({ controls }));
    linked.continuousAssurance = {
      ...emptyContinuousAssurance,
      testEvidence: [sealTestEvidence({
        id: "evidence_1", title: "Pen test", type: "penetration", outcome: "passed", tool: "pytest",
        executedAt: "2026-01-01T00:00:00.000Z", recordedAt: "2026-01-01T00:00:00.000Z", recordedBy: "owner",
        componentIds: [], vulnerabilityIds: [], threatIds: [], controlIds: ["c1", "c4"],
      })],
    };
    expect(searchProject(linked, "").find((hit) => hit.kind === "testEvidence")?.context).toBe("Passed · pytest · MT-001, MT-004");

    const merged = structuredClone(linked);
    mergeControls(merged, "c4", "c3");
    expect(searchProject(withRecordRefs(merged), "").find(hit => hit.kind === "testEvidence")?.context)
      .toBe("Passed · pytest · MT-001, MT-003");

    const unlinked = withRecordRefs(makeProject({ controls }));
    unlinked.continuousAssurance = {
      ...emptyContinuousAssurance,
      testEvidence: [sealTestEvidence({
        id: "evidence_1", title: "Pen test", type: "penetration", outcome: "passed", tool: "pytest",
        executedAt: "2026-01-01T00:00:00.000Z", recordedAt: "2026-01-01T00:00:00.000Z", recordedBy: "owner",
        componentIds: [], vulnerabilityIds: [], threatIds: [],
      })],
    };
    expect(searchProject(unlinked, "").find((hit) => hit.kind === "testEvidence")?.context).toBe("Passed · pytest");

    // An id with no registry entry (a control deleted after the evidence sealed it) is
    // skipped rather than printed as a raw, meaningless id -- only the ids that still
    // resolve to a reference show up in the context.
    const ghostLinked = withRecordRefs(makeProject({ controls }));
    ghostLinked.continuousAssurance = {
      ...emptyContinuousAssurance,
      testEvidence: [sealTestEvidence({
        id: "evidence_1", title: "Pen test", type: "penetration", outcome: "passed", tool: "pytest",
        executedAt: "2026-01-01T00:00:00.000Z", recordedAt: "2026-01-01T00:00:00.000Z", recordedBy: "owner",
        componentIds: [], vulnerabilityIds: [], threatIds: [], controlIds: ["ghost", "c2"],
      })],
    };
    expect(searchProject(ghostLinked, "").find((hit) => hit.kind === "testEvidence")?.context).toBe("Passed · pytest · MT-002");
    const damaged = structuredClone(linked);
    damaged.continuousAssurance!.testEvidence[0].notes = "Changed after sealing";
    expect(searchProject(damaged, "evidence_1")[0].context).toBe("Evidence needs review · pytest · MT-001, MT-004");
  });

  // What record-level selection-on-navigate is built on (shipped in Phase 4
  // Task 12): collectSearchHits already has every ancestor id in scope at push
  // time, so it keeps them on the hit rather than discarding them down to just
  // the display breadcrumb in `context`. TARAView.tsx routes on `itemId`/
  // `assetId` and AssetEditor.tsx expands the parent named by `threatId`, so a
  // kind that silently stopped carrying one of these would land the user on the
  // right view with nothing highlighted.
  it("carries ancestor ids where the record actually has them, and omits them where it doesn't", () => {
    const { project, item, asset, threat } = fullProject();
    const byKind = new Map(searchProject(project, "").map((hit) => [hit.kind, hit] as const));

    expect(byKind.get("item")).toMatchObject({ itemId: item.id });
    expect(byKind.get("asset")).toMatchObject({ itemId: item.id, assetId: asset.id });
    expect(byKind.get("damage")).toMatchObject({ itemId: item.id, assetId: asset.id });
    expect(byKind.get("threat")).toMatchObject({ itemId: item.id, assetId: asset.id, threatId: threat.id });
    expect(byKind.get("attackPath")).toMatchObject({ itemId: item.id, assetId: asset.id, threatId: threat.id });
    expect(byKind.get("hazardousEvent")).toMatchObject({ itemId: item.id });
    expect(byKind.get("safetyGoal")).toMatchObject({ id: "sg_display", view: "safety", itemId: item.id, context: "Central Gateway · ASIL B" });

    // Architecture, the assurance case, and now registry controls (project-wide, not scoped
    // to any one threat) aren't scoped to a single item — no ancestor ids to carry.
    expect(byKind.get("element")?.itemId).toBeUndefined();
    expect(byKind.get("flow")?.itemId).toBeUndefined();
    expect(byKind.get("goal")?.itemId).toBeUndefined();
    expect(byKind.get("claim")?.itemId).toBeUndefined();
    expect(byKind.get("control")?.itemId).toBeUndefined();
  });

  it("does not throw on a project with no assurance case, and surfaces no goal/claim hits", () => {
    const fixture = loadPrePhase3Fixture();
    expect(fixture.assurance).toBeUndefined();
    let hits: SearchHit[] = [];
    expect(() => { hits = searchProject(fixture, ""); }).not.toThrow();
    expect(hits.some((hit) => hit.kind === "goal" || hit.kind === "claim")).toBe(false);
    // The fixture is non-trivial elsewhere — proves the empty assurance case
    // isn't hiding a traversal that silently short-circuited on every kind.
    expect(hits.some((hit) => hit.kind === "item")).toBe(true);
    expect(hits.some((hit) => hit.kind === "hazardousEvent")).toBe(true);
  });

  it("an empty query returns every hit unranked, in collectSearchHits' own traversal order", () => {
    // fuzzyRank("") returns every item unchanged and in order (fuzzy.ts);
    // rankSearchHits composes two fuzzyRank passes (see search.ts), and for
    // an empty query the second pass contributes nothing (everything is
    // already in the first pass's result) — asserted here against
    // collectSearchHits' own output directly, not just a length check, so a
    // version that quietly re-sorted or dropped hits on an empty query
    // would fail this rather than passing by coincidence.
    const { project } = fullProject();
    expect(searchProject(project, "")).toEqual(collectSearchHits(project));
  });

  it("ranks a hit whose label matches best above one that only fuzzy-matches loosely", () => {
    const hits = searchProject(fullProject().project, "spoofed uds");
    expect(hits[0]?.label).toBe("Spoofed UDS diagnostic session");
  });

  // I5: "central gateway" (the item's own label) also appears, via the
  // breadcrumb, in the asset's, damage's, threat's, attack path's and
  // mitigation's own `context` — matching label+context at EQUAL weight
  // would let any of those outrank or interleave with the item depending
  // on incidental score differences, drowning the one hit the user
  // actually typed for underneath its own descendants. Demoted ranking
  // still surfaces every context-only match (this isn't a drop -- see
  // "drops a kind..." below for that, a genuinely different case), but
  // every one of them must sort strictly after the item, which is the one
  // hit whose own label matched.
  it("ranks a label match first even when several other hits share an ancestor's name in their context", () => {
    const hits = searchProject(fullProject().project, "central gateway");
    expect(hits[0]?.kind).toBe("item");
    const restKinds = hits.slice(1).map((hit) => hit.kind);
    expect(restKinds.length).toBeGreaterThan(0);
    expect(restKinds).not.toContain("item");
  });

  // The demotion itself: a hit that matches ONLY via context (never its own
  // label) still surfaces, but strictly after every hit whose own label
  // matched — this is the behaviour that replaces the old "context is never
  // searched at all" version of this test (previously named "does not
  // match a query found only in a hit's context, not its label"), rewritten
  // deliberately rather than left describing behaviour this file no longer
  // has.
  it("demotes a hit that matches only in its context to strictly below every hit whose own label matches", () => {
    const item = makeItem({ name: "Gateway ECU", assets: [] });
    const project = makeProject({
      items: [item],
      functionalSafety: {
        standardVersion: "1", status: "draft", revision: 1,
        hazardousEvents: [{
          id: "haz_x", itemId: item.id, title: "Unexpected sensor fault",
          malfunctioningBehavior: "", operationalSituation: "", hazard: "", harm: "", affectedPersons: "",
          linkedDamageScenarioIds: [],
          classification: {
            severity: 1, exposure: 1, controllability: 1,
            severityRationale: "", exposureRationale: "", controllabilityRationale: "",
            calculatedAsil: "QM", source: "engineer", decision: { status: "pending" },
          },
          createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
        }],
      },
    });
    // "gateway" is in the item's own label (tier 1) and, via the hazardous
    // event's context (the owning item's name), in the event's context but
    // NOT its own label "Unexpected sensor fault" (tier 2).
    const hits = searchProject(project, "gateway");
    expect(hits.map((hit) => hit.kind)).toEqual(["item", "hazardousEvent"]);
  });

  // I5's defining property, not just its symptom: the two tests above
  // pick fixtures where the label match also happens to score highest, so
  // they can't tell "sorts strictly above" (tiered, correct) apart from
  // "sorts first because it scores higher" (a single equal-weight pass
  // over label+context -- the design the review explicitly ruled out).
  // Replacing rankSearchHits's two-tier composition with the single pass
  // `fuzzyRank(query, hits, h => `${h.label} ${h.context}`)` passes both
  // of the tests above; it does not pass this one.
  it("keeps a weak label match ahead of a much higher-scoring context-only match -- tiers beat raw score, not the other way around", () => {
    // fuzzyScore("cat", "xcxaxtx") = 3: a scattered, unbonused subsequence
    // match against the item's OWN label (tier 1). fuzzyScore("cat", "zzz
    // cat is here") = 22: the same query against the second hit's
    // label+context concatenation -- "cat" lands right after a word
    // boundary and runs consecutive, but only because it's a CONTEXT match
    // (the label "zzz" alone doesn't contain "cat" at all, so this hit is
    // tier 2). A single equal-weight pass would rank the 22 above the 3;
    // tiering must not.
    const weakLabelMatch: SearchHit = { kind: "asset", id: "weak", label: "xcxaxtx", context: "nothing relevant", view: "tara" };
    const strongContextMatch: SearchHit = { kind: "asset", id: "strong", label: "zzz", context: "cat is here", view: "tara" };
    const ranked = rankSearchHits([strongContextMatch, weakLabelMatch], "cat");
    expect(ranked.map((hit) => hit.id)).toEqual(["weak", "strong"]);
  });

  it("drops a kind whose hits don't match the query in either label or context, not just fails to add the other one", () => {
    const project = makeProject({
      items: [makeItem({
        name: "Central Gateway",
        assets: [makeAsset({ name: "Firmware Asset", threatScenarios: [makeThreat({ title: "Spoofed CAN frame" })] })],
      })],
    });
    // "spoofed can frame" is the threat's own label; it appears nowhere —
    // label or context — in the item or asset, so both must be genuinely
    // absent, not just outranked.
    const hits = searchProject(project, "spoofed can frame");
    expect(hits.map((hit) => hit.kind)).toEqual(["threat"]);
    expect(hits.some((hit) => hit.kind === "item")).toBe(false);
    expect(hits.some((hit) => hit.kind === "asset")).toBe(false);
  });

  it("builds a breadcrumb context through the item/asset/threat ancestry for an attack path", () => {
    const hit = searchProject(fullProject().project, "Rogue diagnostic session hijack")[0];
    expect(hit?.context).toBe("Central Gateway › Gateway ECU Firmware › Spoofed UDS diagnostic session");
  });

  it("resolves sparsely populated assurance records from older imports", () => {
    const project = makeProject();
    project.assurance = JSON.parse('{"goals":[{"id":"g"}],"claims":[{"id":"c","goalId":"g"}]}');
    const hits = collectSearchHits(project);
    expect(hits.find(hit => hit.id === "g")).toMatchObject({ label: "Untitled goal", context: "0 threat scenarios linked" });
    expect(hits.find(hit => hit.id === "c")).toMatchObject({ label: "Untitled claim", context: "Untitled goal" });
  });

  // M3: the fallback strings a blank/missing field falls back to, each
  // pinned directly rather than left to incidentally pass through some
  // other assertion.
  it("falls back to \"No description\" for an item with a blank description", () => {
    const item = makeItem({ name: "Blank Item", description: "" });
    const hit = searchProject(makeProject({ items: [item] }), "")[0];
    expect(hit).toMatchObject({ kind: "item", context: "No description" });
  });

  it("falls back to \"Untitled goal\"/\"Untitled claim\" for a blank statement", () => {
    const project = makeProject({
      items: [],
      assurance: {
        goals: [newGoal({ id: "goal_blank", statement: "   ", threatScenarioIds: [] })],
        claims: [newClaim({ id: "claim_blank", statement: "", rationale: "" })],
      },
    });
    const hits = searchProject(project, "");
    expect(hits.find((h) => h.kind === "goal")?.label).toBe("Untitled goal");
    expect(hits.find((h) => h.kind === "claim")?.label).toBe("Untitled claim");
  });
});

// GlobalSearch.tsx's own render-level wiring -- the generic ARIA shell,
// keyboard-navigation arithmetic and selection guard it delegates to are
// pinned once, generically, in listbox.test.tsx (both this component and
// CommandPalette.tsx share that same tested code now, see listbox.tsx's own
// header). What's left to pin here is specific to GlobalSearch: that it
// wires real Project data through collectSearchHits/rankSearchHits
// correctly, and that its two-span option content (label + context, unlike
// the palette's single label span) actually renders.
//
// One thing deliberately NOT pinned here: that GlobalSearch actually ranks
// its hits (calls `rankSearchHits`) rather than, say, passing
// `collectSearchHits(project)` straight to `OverlayListbox` unranked.
// `query` is `useState("")` with no prop seam into this component, so
// every `renderSearch` call above renders with `query === ""` -- and
// `rankSearchHits(hits, "")` equals `hits` unchanged (fuzzyRank's own
// empty-query contract, composed twice -- see search.ts), so "ranked" and
// "unranked" are indistinguishable at `query === ""`. This is a genuine
// equivalent mutant under this suite, not an untested gap: no fixture
// rendered through this file's `renderSearch` could ever tell the two
// apart, and adding one would need a testing seam (a controlled-`query`
// variant of `GlobalSearch`, or driving a real keystroke) this task's
// no-new-dependencies, no-DOM-under-vitest constraints don't provide.
describe("GlobalSearch", () => {
  function renderSearch(project: Project): string {
    return renderToStaticMarkup(createElement(GlobalSearch, { project, onSelect: () => {}, onClose: () => {} }));
  }

  it("renders the input as a combobox wired to the listbox, and one option per hit", () => {
    const project = makeProject({
      items: [makeItem({ name: "Telematics Control Unit", assets: [makeAsset({ name: "V2X Module" })] })],
    });
    const markup = renderSearch(project);
    expect(markup).toContain('role="combobox"');
    expect(markup).toContain('role="listbox"');
    expect(markup).toContain('role="option"');
    expect(markup).toContain("Telematics Control Unit");
    expect(markup).toContain("V2X Module");
  });

  it("groups options under their kind's label, reusing one group for multiple hits of the same kind", () => {
    const project = makeProject({
      items: [makeItem({
        name: "Telematics Control Unit",
        assets: [makeAsset({ name: "V2X Module" }), makeAsset({ name: "Cellular Modem" })],
      })],
    });
    const markup = renderSearch(project);
    expect(markup).toContain("Items");
    expect(markup).toContain("Assets");
    // Two assets must render as ONE "Assets" role="group" region, not two —
    // see listbox.test.tsx's groupItems/OverlayListbox tests for the
    // generic version of this pin; this confirms it reaches real Project
    // data through GlobalSearch's own wiring.
    expect((markup.match(/aria-label="Assets"/g) ?? []).length).toBe(1);
  });

  // M2: deleting the context span passed the whole suite before this test
  // existed — nothing referenced `hit.context` at all.
  it("renders each option's context breadcrumb alongside its label", () => {
    const project = makeProject({
      items: [makeItem({ name: "Telematics Control Unit", assets: [makeAsset({ name: "V2X Module" })] })],
    });
    const markup = renderSearch(project);
    const assetOptionTag = markup.match(/<div id="global-search-option-asset-[^"]*"[^>]*>([\s\S]*?)<\/div>/)?.[0];
    expect(assetOptionTag).toBeDefined();
    expect(assetOptionTag).toContain('<span class="gsearch-option-label">V2X Module</span>');
    expect(assetOptionTag).toContain('<span class="gsearch-option-context">Telematics Control Unit</span>');
  });

  it("renders an empty-results message when there is nothing to show", () => {
    const empty = makeProject({ items: [] });
    const markup = renderSearch(empty);
    expect(markup).toContain("No matching results");
  });

  it("points aria-activedescendant at the first result's id, which is a real option element in the markup", () => {
    const project = makeProject({ items: [makeItem({ name: "Only Item", assets: [] })] });
    const markup = renderSearch(project);
    const match = markup.match(/aria-activedescendant="([^"]+)"/);
    expect(match).not.toBeNull();
    const activeId = match![1];
    expect(activeId).toContain("item");
    expect(markup).toContain(`id="${activeId}"`);
  });

  // Pins the kind-namespacing directly: two hits of different kinds could in
  // principle share the same underlying id, so this checks the option id
  // still tells them apart, or aria-activedescendant could point at either one.
  it("optionId namespaces by kind, so two different-kind hits sharing an id don't collide", () => {
    const asControl: SearchHit = { kind: "control", id: "ctl_1", label: "X", context: "", view: "tara" };
    const asThreat: SearchHit = { kind: "threat", id: "ctl_1", label: "X", context: "", view: "tara" };
    expect(optionId(asControl)).not.toBe(optionId(asThreat));
  });
});

describe("search by record reference", () => {
  it("carries the reference on item-tree hits and ranks reference matches first", () => {
    const { project } = fullProject();
    const withRefs = withRecordRefs(project);
    const hits = collectSearchHits(withRefs);
    const path = hits.find((hit) => hit.kind === "attackPath");
    expect(path?.ref).toBe("AP-001");
    expect(hits.find((hit) => hit.kind === "element")?.ref).toBeUndefined();
    const ranked = rankSearchHits(hits, "ap-1");
    expect(ranked[0]).toBe(path);
    const byPrefix = rankSearchHits(hits, "ds-");
    expect(byPrefix[0].kind).toBe("damage");
  });

  it("ranks the exact ID ahead of a matching title and keeps same-ID hits from different kinds", () => {
    const goal = newGoal({ id: "goal_a", statement: "claim_2" });
    const first = newClaim({ id: "other", statement: "Workshop review" });
    const second = newClaim({ id: "claim_2", statement: first.statement, goalId: goal.id });
    const project = makeProject({ assurance: { goals: [goal], claims: [first, second] } });
    const hits = collectSearchHits(project);
    expect(rankSearchHits(hits, "  claim_2  ")[0]).toMatchObject({ id: second.id, kind: "claim" });
    expect(rankSearchHits(hits, "claim_2").map(hit => hit.id)).toEqual([second.id, goal.id]);
    const shared = hits.map(hit => hit.id === goal.id ? { ...hit, id: second.id } : hit);
    expect(rankSearchHits(shared, second.id).map(hit => hit.kind)).toEqual(["goal", "claim"]);
  });

  it("keeps an exact display reference first when an imported record uses the same ID", () => {
    const path: SearchHit = { id: "timing-path", ref: "AP-001", kind: "attackPath", view: "tara", label: "Timing check", context: "" };
    const claim: SearchHit = { id: "AP-001", kind: "claim", view: "assurance", label: "Observation", context: "" };
    const another = { ...path, id: "later-path", ref: "AP-010" };
    expect(rankSearchHits([claim, another, path], "AP-001")).toEqual([path, claim, another]);
  });

  it("finds IDs copied from Markdown source while preferring a literal imported ID", () => {
    const claim = newClaim({ id: "claim_2", statement: "Second review" });
    const escaped = String.raw`claim\_2`;
    const project = makeProject({ assurance: { goals: [], claims: [claim] } });
    expect(searchProject(project, escaped)[0]?.id).toBe(claim.id);
    project.assurance!.claims.push(newClaim({ id: escaped, statement: "Imported review" }));
    expect(searchProject(project, escaped)[0]?.id).toBe(escaped);
  });

  it("does not treat a bare two-letter query as a reference", () => {
    const hits = collectSearchHits(withRecordRefs(fullProject().project));
    const withoutRefs = hits.map((hit) => ({ ...hit, ref: undefined }));
    const labels = (ranked: SearchHit[]) => ranked.map((hit) => `${hit.kind}:${hit.id}`);
    expect(labels(rankSearchHits(hits, "as"))).toEqual(labels(rankSearchHits(withoutRefs, "as")));
  });

  it("renders the reference chip in the global search option", () => {
    const html = renderToStaticMarkup(createElement(GlobalSearch, { project: withRecordRefs(fullProject().project), onSelect: () => {}, onClose: () => {} }));
    expect(html).toContain('<code class="record-ref">AS-001</code>');
  });
});

describe("control hits use record ids", () => {
  it("names the control by its own id and reference, and reports which threats link it", () => {
    const control = makeControl({ id: "ctl-search", title: "Secure boot" });
    const other = makeControl({ id: "ctl-other", title: "Unused control" });
    const threat1 = makeThreat({ id: "thr-search-1", controlLinks: [makeControlLink({ controlId: "ctl-search" })] });
    const threat2 = makeThreat({ id: "thr-search-2", controlLinks: [makeControlLink({ controlId: "ctl-search" })] });
    const project = withRecordRefs(makeProject({
      controls: [control, other],
      items: [makeItem({ assets: [makeAsset({ threatScenarios: [threat1, threat2] })] })],
    }));
    const hits = collectSearchHits(project).filter((h) => h.kind === "control");
    expect(hits).toHaveLength(2);
    expect(hits.find((h) => h.id === "ctl-search")).toMatchObject({ label: "Secure boot", ref: "MT-001", context: "TS-001 · TS-002" });
    expect(hits.find((h) => h.id === "ctl-other")).toMatchObject({ label: "Unused control", ref: "MT-002", context: "Unlinked" });
  });
});
