// The decision logic behind AssetEditor.tsx's search-selection highlight
// (Phase 4 Task 12: damage scenarios, threat scenarios, attack paths and
// mitigations had no selection concept anywhere in the app before this),
// plus the JSX wiring that feeds it.
//
// The wiring half is not optional extra credit. Every one of the four row
// render sites passes a `kind` *literal* twice -- once to `recordDomId` and
// once to `isRecordSelected` -- and the pure functions below cannot see
// whether those two literals agree with each other or with the row they sit
// on. Flipping one site's literal (say the damage row to "threat") leaves
// every pure-function test green while that whole kind silently stops
// highlighting. So this file also renders `AssetEditor` itself under
// `renderToStaticMarkup` and reads each row's class back off its own DOM id.
//
// An earlier version of this comment claimed that was impossible because
// `AssetEditor` calls `useApp()` and nothing in this suite mounts an
// `AppProvider`. That was wrong: the render path touches exactly two members
// of `app` (`feasibilityMethod`, and `mutateProject` only inside handlers
// that SSR never invokes), so the three-line module mock below is the whole
// harness -- no DOM, no provider, no portal (`Modal` early-returns `null`
// while closed). Four other test files in this repo already SSR-render
// components the same way.
//
// What genuinely stays out of reach under this repo's `environment: "node"`
// config is the *imperative* half of the effect -- `requestAnimationFrame`
// plus `document.getElementById(...)?.scrollIntoView()` -- which has no DOM
// to act on. That was verified visually instead (see task-12-report.md).
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { sealTestEvidence } from "../../lib/__fixtures__/project";
import { AssetEditor } from "./AssetEditor";
import assetEditorSource from "./AssetEditor.tsx?raw";
import {
  buildControlDraft,
  buildDamageRecord,
  buildPathRecord,
  buildThreatRecord,
  controlSuggestions,
  isRecordSelected,
  recordDomId,
  recordRowClass,
  reconcileRecordSelection,
  threatIdToExpandFor,
  threatToggleSelection,
} from "./asset-editor-helpers";
import type { AssetRecordSelection } from "../../lib/store-context";
import type { Asset, AttackPath, DamageScenario, FeasibilityMetrics, ThreatScenario } from "../../lib/types";
import { FEAS, IMPACT, STRICT_RISK_MODEL, makeControl, makeControlLink, makeProject, makeThreat } from "../../lib/__fixtures__/project";

// `mockCurrent` is a `vi.hoisted` mutable holder, not a plain module-scope `let`: `vi.mock`
// factories run before this file's own top-level code (vitest hoists them above every
// import), so a factory that closes over an ordinary `let` declared below it would close
// over a binding that does not exist yet. Routing both the getter and setter through
// `vi.hoisted` keeps the mock's `current` live -- one test can swap in a project carrying
// `riskModel: STRICT_RISK_MODEL` and the next `useApp()` call (inside the very same render)
// sees it -- without ever reassigning the mock factory itself.
const { getMockCurrent, setMockCurrent, DEFAULT_MOCK_CURRENT } = vi.hoisted(() => {
  const DEFAULT_MOCK_CURRENT = {
    items: [] as unknown[],
    controls: [] as unknown[],
    recordRefs: { schemaVersion: 1, next: { IT: 1, AS: 2, DS: 2, TS: 2, AP: 2, MT: 2 }, byId: { "ast-ref": "AS-001", "dmg-ref": "DS-001", "thr-ref": "TS-001", "atk-ref": "AP-001", "mit-ref": "MT-001" } },
  };
  let current: Record<string, unknown> = DEFAULT_MOCK_CURRENT;
  return {
    DEFAULT_MOCK_CURRENT,
    getMockCurrent: () => current,
    setMockCurrent: (next: Record<string, unknown>) => { current = next; },
  };
});

// Hoisted by vitest above the imports above. `feasibilityMethod` is the only
// `app` member the render path reads (AssetEditor's FeasGrid row calls
// `attackFeasibility(ap.feasibility, app.feasibilityMethod)`); `mutateProject`
// is captured by the edit/delete handlers but never called by a static render.
// `current` carries a project whose `recordRefs` map is what `refOf` (backed
// by `recordRef` from lib/record-refs) reads to render each row's reference
// chip, and whose `riskModel` (absent by default) is what `riskModelOf`
// reads to rate threats and attack paths.
vi.mock("../../lib/store-context", () => ({
  useApp: () => ({
    feasibilityMethod: "max",
    mutateProject: () => {},
    get current() { return getMockCurrent(); },
  }),
}));

afterEach(() => {
  setMockCurrent(DEFAULT_MOCK_CURRENT);
});

describe("threatIdToExpandFor", () => {
  it("a threat selection expands itself", () => {
    const selection: AssetRecordSelection = { kind: "threat", id: "thr-1", threatId: "thr-1" };
    expect(threatIdToExpandFor(selection)).toBe("thr-1");
  });

  // The case above cannot tell `return selection.id` from
  // `return selection.threatId`: for a threat hit those two are always equal
  // (collectSearchHits sets threatId to the threat's own id). This one has no
  // `threatId` at all, so only the `id` branch answers it.
  it("a threat selection with no threatId of its own still expands itself", () => {
    expect(threatIdToExpandFor({ kind: "threat", id: "thr-1" })).toBe("thr-1");
  });

  it("an attackPath selection expands its parent threat, not its own id", () => {
    const selection: AssetRecordSelection = { kind: "attackPath", id: "atk-1", threatId: "thr-1" };
    expect(threatIdToExpandFor(selection)).toBe("thr-1");
  });

  it("a damage selection expands nothing -- it is never nested under a threat", () => {
    const selection: AssetRecordSelection = { kind: "damage", id: "dmg-1" };
    expect(threatIdToExpandFor(selection)).toBeNull();
  });

  it("no selection expands nothing", () => {
    expect(threatIdToExpandFor(null)).toBeNull();
  });

  // Guards the one degenerate shape resolveAssetRecordSelection's own contract
  // permits: an attackPath hit somehow missing its own threatId
  // (never produced by search.ts's collectSearchHits today, but the function
  // must still degrade to "expand nothing" rather than expanding "undefined").
  it("an attackPath selection with no threatId of its own expands nothing", () => {
    const selection: AssetRecordSelection = { kind: "attackPath", id: "atk-1" };
    expect(threatIdToExpandFor(selection)).toBeNull();
  });
});

describe("isRecordSelected", () => {
  const selection: AssetRecordSelection = { kind: "threat", id: "thr-1", threatId: "thr-1" };

  it("is true for the exact kind and id the selection names", () => {
    expect(isRecordSelected(selection, "threat", "thr-1")).toBe(true);
  });

  it("is false for the same id under a different kind", () => {
    // Guards against a mutation that drops the kind check and matches on id
    // alone -- two different kinds could in principle share the same id, and
    // even where ids happen not to collide today, "same id, wrong kind" must
    // never read as selected.
    expect(isRecordSelected(selection, "attackPath", "thr-1")).toBe(false);
  });

  it("is false for the same kind under a different id", () => {
    expect(isRecordSelected(selection, "threat", "thr-2")).toBe(false);
  });

  it("is false when nothing is selected", () => {
    expect(isRecordSelected(null, "threat", "thr-1")).toBe(false);
  });
});

describe("recordRowClass", () => {
  it("appends exactly ' is-selected' when selected, nothing else", () => {
    expect(recordRowClass("path-row", true)).toBe("path-row is-selected");
  });

  it("returns the base class unchanged when not selected", () => {
    expect(recordRowClass("path-row", false)).toBe("path-row");
  });
});

describe("recordDomId", () => {
  it("is stable and unique per kind+id, matching what the row renders and what the scroll effect targets", () => {
    expect(recordDomId("damage", "dmg-1")).toBe("asset-record-damage-dmg-1");
    expect(recordDomId("threat", "thr-1")).toBe("asset-record-threat-thr-1");
  });

  it("two different kinds sharing the same raw id still produce two different DOM ids", () => {
    // A damage scenario and an attack path could in principle share the same
    // uid prefix collision surface; the kind segment is what keeps
    // recordDomId injective even if that ever happened.
    expect(recordDomId("damage", "x-1")).not.toBe(recordDomId("attackPath", "x-1"));
  });
});

describe("threatToggleSelection", () => {
  it("opening a threat card retargets the selection to that threat", () => {
    expect(threatToggleSelection(null, "thr-2", true)).toEqual({ kind: "threat", id: "thr-2", threatId: "thr-2" });
  });

  it("opening a threat card overrides a selection pointing inside a different threat", () => {
    // The bug this exists to prevent: the Copilot's threat-scoped quick
    // actions write into ctx.threatId, so a target left pinned to whatever a
    // search last selected would insert AI-generated records -- and an
    // aiEvidence entry naming them -- into a threat the engineer navigated
    // away from.
    const stale: AssetRecordSelection = { kind: "attackPath", id: "atk-1", threatId: "thr-1" };
    expect(threatToggleSelection(stale, "thr-2", true)).toEqual({ kind: "threat", id: "thr-2", threatId: "thr-2" });
  });

  it("collapsing a threat card clears a selection that lives inside it", () => {
    const inside: AssetRecordSelection = { kind: "attackPath", id: "atk-1", threatId: "thr-1" };
    expect(threatToggleSelection(inside, "thr-1", false)).toBeNull();
  });

  it("collapsing a threat card clears its own selection", () => {
    const own: AssetRecordSelection = { kind: "threat", id: "thr-1", threatId: "thr-1" };
    expect(threatToggleSelection(own, "thr-1", false)).toBeNull();
  });

  it("collapsing one threat card leaves a selection inside another one alone", () => {
    const elsewhere: AssetRecordSelection = { kind: "attackPath", id: "atk-9", threatId: "thr-9" };
    expect(threatToggleSelection(elsewhere, "thr-1", false)).toBe(elsewhere);
  });

  it("collapsing a threat card leaves a damage selection alone -- damage is never nested", () => {
    const damageSel: AssetRecordSelection = { kind: "damage", id: "dmg-1" };
    expect(threatToggleSelection(damageSel, "thr-1", false)).toBe(damageSel);
  });
});

// ---------------- the JSX wiring, rendered ----------------

function metrics(): FeasibilityMetrics {
  return { elapsedTime: 3, specialistExpertise: 3, knowledge: 3, windowOfOpportunity: 3, equipment: 3 };
}

function attackPath(id: string, title: string): AttackPath {
  return { id, title, description: "", vector: "remote", feasibility: metrics() };
}

function damageScenario(id: string, title: string): DamageScenario {
  return { id, title, description: "", impact: { safety: 0, financial: 1, operational: 0, privacy: 0 } };
}

function threatScenario(id: string, over: Partial<ThreatScenario> = {}): ThreatScenario {
  return { id, title: `Threat ${id}`, description: "", stride: "tampering", attackPaths: [], controlLinks: [], ...over };
}

// `shared-1` is deliberately both a damage scenario id and a threat scenario
// id: `recordDomId`'s kind segment and `isRecordSelected`'s kind check are the
// only two things keeping those two rows apart, and a raw-id-only match would
// light both of them at once.
function fixtureAsset(): Asset {
  return {
    id: "ast-1",
    name: "Central Gateway",
    description: "",
    securityProperties: ["integrity"],
    damageScenarios: [damageScenario("dmg-1", "Loss of braking"), damageScenario("shared-1", "Personal data exfiltration")],
    threatScenarios: [
      threatScenario("thr-1", {
        attackPaths: [attackPath("atk-1", "Stolen credentials replayed"), attackPath("atk-2", "CAN frame injection")],
      }),
      threatScenario("shared-1"),
    ],
  };
}

function render(selection: AssetRecordSelection | null): string {
  return renderToStaticMarkup(<AssetEditor itemId="itm-1" asset={fixtureAsset()} assetRecordSelection={selection} />);
}

describe("repairing a path's damage evidence", () => {
  it("offers a repair matching the missing evidence on the selected path", () => {
    const asset = fixtureAsset();
    const threat = asset.threatScenarios[0];
    const path = threat.attackPaths[0];
    const renderPath = () => renderToStaticMarkup(<AssetEditor itemId="itm-1" asset={asset}
      assetRecordSelection={{ kind: "attackPath", id: path.id, threatId: threat.id }} />);
    path.damageScenarioId = "retired-source";
    expect(renderPath()).toContain("Repair damage link");
    path.damageScenarioId = asset.damageScenarios[1].id;
    asset.damageScenarios[1].impact.safety = 8;
    expect(renderPath()).toContain("Impact needs review");
    expect(renderPath()).toContain("Review impact · Personal data exfiltration");
    delete path.damageScenarioId;
    asset.damageScenarios = [];
    expect(renderPath()).toMatch(/repair-path-impact[^>]*>[\s\S]*?Add damage scenario/);
  });
});

describe("threat disclosure accessibility", () => {
  it("uses a named button with collapsed state and separate edit/delete controls", () => {
    const markup = render(null);
    const toggle = markup.match(/<button[^>]*aria-expanded="false"[^>]*>[\s\S]*?<\/button>/)?.[0];
    expect(toggle).toBeDefined();
    expect(toggle).toContain("Threat thr-1");
    expect(toggle).not.toContain("icon-btn");
    expect(markup).toContain('aria-label="Edit threat Threat thr-1"');
  });

  it("connects the expanded button to its visible content", () => {
    const markup = render({ kind: "threat", id: "thr-1", threatId: "thr-1" });
    const toggle = markup.match(/<button[^>]*aria-expanded="true"[^>]*>/)?.[0];
    expect(toggle).toBeDefined();
    const controlledId = toggle?.match(/aria-controls="([^"]+)"/)?.[1];
    expect(controlledId).toBeTruthy();
    expect(markup).toContain(`id="${controlledId}"`);
    expect(markup).toContain("Stolen credentials replayed");
  });
});

/**
 * The `class` attribute of the one element carrying `domId`, read back off
 * the rendered markup. Deliberately keyed by each row's *own* id (which the
 * render site builds from its own `kind` literal) rather than by scanning for
 * a class string anywhere in the document: that is what makes a mismatch
 * between a site's two kind literals detectable at all. Throws rather than
 * returning "" when the row is absent, so a row that stops rendering fails
 * loudly instead of comparing two empty strings.
 */
function classOf(markup: string, domId: string): string {
  const escaped = domId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const tag = markup.match(new RegExp(`<[a-z]+[^>]*\\sid="${escaped}"[^>]*>`));
  if (!tag) throw new Error(`no element with id="${domId}" in the rendered markup`);
  return tag[0].match(/\sclass="([^"]*)"/)?.[1] ?? "";
}

function hasRow(markup: string, domId: string): boolean {
  return markup.includes(` id="${domId}"`);
}

describe("AssetEditor row wiring", () => {
  it("a damage selection lights that damage row and nothing else", () => {
    const markup = render({ kind: "damage", id: "dmg-1" });
    expect(classOf(markup, recordDomId("damage", "dmg-1"))).toBe("path-row is-selected");
    expect(classOf(markup, recordDomId("damage", "shared-1"))).toBe("path-row");
    expect(classOf(markup, recordDomId("threat", "thr-1"))).toBe("threat-card");
    expect(classOf(markup, recordDomId("threat", "shared-1"))).toBe("threat-card");
  });

  it("a damage selection does not bleed onto a threat card sharing the same raw id", () => {
    const markup = render({ kind: "damage", id: "shared-1" });
    expect(classOf(markup, recordDomId("damage", "shared-1"))).toBe("path-row is-selected");
    expect(classOf(markup, recordDomId("threat", "shared-1"))).toBe("threat-card");
  });

  it("a threat selection lights that threat card, opens it, and leaves damage rows alone", () => {
    const markup = render({ kind: "threat", id: "thr-1", threatId: "thr-1" });
    expect(classOf(markup, recordDomId("threat", "thr-1"))).toBe("threat-card is-selected");
    expect(classOf(markup, recordDomId("threat", "shared-1"))).toBe("threat-card");
    expect(classOf(markup, recordDomId("damage", "dmg-1"))).toBe("path-row");
    // Opened by the expandedThreats initializer, so its nested rows exist --
    // unselected, because the selection names the card, not its contents.
    expect(classOf(markup, recordDomId("attackPath", "atk-1"))).toBe("path-row");
  });

  it("an attackPath selection opens its parent threat and lights only that row", () => {
    const markup = render({ kind: "attackPath", id: "atk-1", threatId: "thr-1" });
    expect(classOf(markup, recordDomId("attackPath", "atk-1"))).toBe("path-row is-selected");
    expect(classOf(markup, recordDomId("attackPath", "atk-2"))).toBe("path-row");
    // The parent opened but is not itself the selection -- the ring belongs on
    // the nested row, not the whole card.
    expect(classOf(markup, recordDomId("threat", "thr-1"))).toBe("threat-card");
    expect(classOf(markup, recordDomId("damage", "dmg-1"))).toBe("path-row");
  });

  it("with no selection every row renders its base class and no threat is open", () => {
    const markup = render(null);
    expect(classOf(markup, recordDomId("damage", "dmg-1"))).toBe("path-row");
    expect(classOf(markup, recordDomId("threat", "thr-1"))).toBe("threat-card");
    // The counterpart to the auto-expand assertions above: without it this
    // suite could not tell "the initializer opened the parent" from "attack
    // path rows are always rendered".
    expect(hasRow(markup, recordDomId("attackPath", "atk-1"))).toBe(false);
  });
});

// ---------------- selection survives edits to the list underneath it ----------------

describe("reconcileRecordSelection", () => {
  // Identity, not equality, on every "kept" case: the effect that calls this
  // hands the result upward only when it differs by reference, so a version
  // returning a fresh-but-equal object would write to TARAView's state on every
  // single render of this editor.
  it.each([
    ["damage", { kind: "damage", id: "dmg-1" } as AssetRecordSelection],
    ["threat", { kind: "threat", id: "thr-1", threatId: "thr-1" } as AssetRecordSelection],
    ["attackPath", { kind: "attackPath", id: "atk-2", threatId: "thr-1" } as AssetRecordSelection],
  ])("keeps a live %s selection by identity", (_kind, selection) => {
    expect(reconcileRecordSelection(fixtureAsset(), selection)).toBe(selection);
  });

  it.each([
    ["damage", { kind: "damage", id: "dmg-gone" } as AssetRecordSelection],
    ["threat", { kind: "threat", id: "thr-gone", threatId: "thr-gone" } as AssetRecordSelection],
    ["attackPath", { kind: "attackPath", id: "atk-gone", threatId: "thr-1" } as AssetRecordSelection],
  ])("drops a %s selection whose record was deleted", (_kind, selection) => {
    expect(reconcileRecordSelection(fixtureAsset(), selection)).toBeNull();
  });

  // Guards the "same id, wrong kind" bleed one more time, on the deletion path:
  // `shared-1` is a live damage scenario *and* a live threat scenario in this
  // fixture, so a reconcile that ignored `kind` would keep an attackPath
  // selection named `shared-1` alive on the strength of the other two.
  it("does not keep a selection alive on a record of a different kind sharing its id", () => {
    expect(reconcileRecordSelection(fixtureAsset(), { kind: "attackPath", id: "shared-1", threatId: "thr-1" })).toBeNull();
  });

  it("leaves an empty selection empty", () => {
    expect(reconcileRecordSelection(fixtureAsset(), null)).toBeNull();
  });
});

describe("modal record builders preserve every field of the record being edited", () => {
  it("buildThreatRecord keeps status, justification, attack method and architecture provenance", () => {
    const initial: ThreatScenario = {
      id: "thr-1", title: "Old", description: "old", stride: "spoofing", attackPaths: [], controlLinks: [],
      status: "needsInvestigation", justification: "Seen in pentest", attackMethod: "Replay",
      architectureSource: { generatedThreatId: "g1", ruleId: "R1", rulePackId: "auto", rulePackVersion: "1", elementIds: ["e1"] },
    };
    const saved = buildThreatRecord(initial, { title: "  New title ", description: "new", stride: "tampering" });
    expect(saved).toEqual({ ...initial, title: "New title", description: "new", stride: "tampering", controlLinks: [] });
  });

  it("buildThreatRecord keeps an existing threat's control links", () => {
    const initial: ThreatScenario = { id: "thr-1", title: "Old", description: "", stride: "spoofing", attackPaths: [], controlLinks: [makeControlLink({ controlId: "c1" })] };
    const saved = buildThreatRecord(initial, { title: "New", description: "", stride: "spoofing" });
    expect(saved.controlLinks).toEqual([{ controlId: "c1" }]);
  });

  it("buildThreatRecord creates a fresh record with empty lists when there is no initial", () => {
    const saved = buildThreatRecord(undefined, { title: "T", description: "", stride: "spoofing" });
    expect(saved.id).toMatch(/^thr_/);
    expect(saved).toMatchObject({ title: "T", stride: "spoofing", attackPaths: [], controlLinks: [] });
  });

  it("buildPathRecord keeps a recorded treatment decision", () => {
    const initial: AttackPath = {
      id: "atk-1", title: "Old", description: "", vector: "remote", feasibility: FEAS(3),
      treatment: { option: "reduce", rationale: "Isolate", decidedBy: "H." },
    };
    const saved = buildPathRecord(initial, { title: "New", description: "d", vector: "physical", damageScenarioId: "", feasibility: FEAS(2), feasibilityRationale: "" });
    expect(saved).toEqual({ ...initial, title: "New", description: "d", vector: "physical", damageScenarioId: undefined, feasibility: FEAS(2) });
  });

  it("buildDamageRecord keeps unknown-to-the-modal fields and drops an all-zero HARA", () => {
    const initial: DamageScenario = { id: "dmg-1", title: "Old", description: "", impact: IMPACT(2), hara: { severity: 1, exposure: 1, controllability: 1 }, safetyGoalId: "sg-1" };
    const saved = buildDamageRecord(initial, { title: "New", description: "", impact: IMPACT(3), hara: undefined, safetyGoalId: "", impactRationale: "" });
    expect(saved).toEqual({ ...initial, title: "New", impact: IMPACT(3), hara: undefined, safetyGoalId: undefined });
  });

  it("stores a trimmed rationale and drops a blank one", () => {
    const damage = buildDamageRecord(undefined, { title: "D", description: "", impact: IMPACT(1), hara: undefined, safetyGoalId: "", impactRationale: "  Loss of braking on the highway  " });
    expect(damage.impactRationale).toBe("Loss of braking on the highway");
    const path = buildPathRecord(undefined, { title: "P", description: "", vector: "remote", damageScenarioId: "", feasibility: FEAS(3), feasibilityRationale: "   " });
    expect(path.feasibilityRationale).toBeUndefined();
  });
});

describe("record references in the asset editor", () => {
  it("renders the reference chip before each record title", () => {
    const asset: Asset = {
      id: "ast-ref", name: "Gateway", description: "", securityProperties: [],
      damageScenarios: [{ id: "dmg-ref", title: "Loss of routing", description: "", impact: IMPACT(2) }],
      threatScenarios: [{ id: "thr-ref", title: "Firewall bypass", description: "", stride: "tampering", controlLinks: [],
        attackPaths: [{ id: "atk-ref", title: "Debug port", description: "", vector: "physical", feasibility: FEAS(3) }] }],
    };
    const html = renderToStaticMarkup(
      <AssetEditor itemId="itm-1" asset={asset} assetRecordSelection={{ kind: "attackPath", id: "atk-ref", threatId: "thr-ref" }} />,
    );
    for (const ref of ["AS-001", "DS-001", "TS-001", "AP-001"]) {
      expect(html).toContain(`<code class="record-ref">${ref}</code>`);
    }
  });

  it("shows the rationale when present and a warning pill when absent", () => {
    const asset: Asset = {
      id: "ast-ref", name: "Gateway", description: "", securityProperties: [],
      damageScenarios: [{ id: "dmg-ref", title: "Loss of routing", description: "", impact: IMPACT(2), impactRationale: "Blocks all safety traffic" }],
      threatScenarios: [{ id: "thr-ref", title: "Firewall bypass", description: "", stride: "tampering", controlLinks: [],
        attackPaths: [{ id: "atk-ref", title: "Debug port", description: "", vector: "physical", feasibility: FEAS(3) }] }],
    };
    const html = renderToStaticMarkup(<AssetEditor itemId="itm-1" asset={asset} assetRecordSelection={{ kind: "attackPath", id: "atk-ref", threatId: "thr-ref" }} />);
    expect(html).toContain("Blocks all safety traffic");
    expect(html).toContain("No rationale");
  });
});

describe("inline feasibility editing", () => {
  it("renders an editable metric select per feasibility metric on every attack-path row", () => {
    const asset: Asset = {
      id: "ast-ref", name: "Gateway", description: "", securityProperties: [], damageScenarios: [{ id: "dmg-ref", title: "D", description: "", impact: IMPACT(2) }],
      threatScenarios: [{ id: "thr-ref", title: "T", description: "", stride: "tampering", controlLinks: [],
        attackPaths: [{ id: "atk-ref", title: "Debug port", description: "", vector: "physical", feasibility: FEAS(3) }] }],
    };
    const html = renderToStaticMarkup(<AssetEditor itemId="itm-1" asset={asset} assetRecordSelection={{ kind: "attackPath", id: "atk-ref", threatId: "thr-ref" }} />);
    expect(html).toContain('aria-label="Elapsed time — Debug port"');
    expect(html).toContain('aria-label="Equipment — Debug port"');
    expect((html.match(/feas-cell-select/g) ?? []).length).toBe(5);
  });
});

describe("buildControlDraft", () => {
  it("keeps status and id, trims the title and drops blanks", () => {
    const initial = makeControl({ id: "ctl-1", title: "Old", status: "implemented", owner: "H." });
    const { control, attackPathIds } = buildControlDraft(initial, { title: "  New title ", description: "  ", owner: "", attackPathIds: [] });
    expect(control).toEqual({ ...initial, title: "New title", description: undefined, owner: undefined });
    expect(attackPathIds).toBeUndefined();
  });
  it("creates a proposed record with linked paths returned separately from the control", () => {
    const { control, attackPathIds } = buildControlDraft(undefined, { title: "Firewall", description: "d", owner: "Team", attackPathIds: ["atk-1"] });
    expect(control.id).toMatch(/^ctl_/);
    expect(control).toMatchObject({ title: "Firewall", description: "d", owner: "Team", status: "proposed" });
    expect(attackPathIds).toEqual(["atk-1"]);
  });
  // The modal seeds its checkboxes from the link being edited, so a link to an attack path
  // deleted while the link still names it would be written straight back on the next save.
  it("keeps only links the modal actually offered", () => {
    const initial = makeControl({ id: "ctl-1" });
    const draft = { title: "Firewall", description: "", owner: "", attackPathIds: ["atk-1", "atk-gone"] };
    expect(buildControlDraft(initial, draft, ["atk-1"]).attackPathIds).toEqual(["atk-1"]);
    expect(buildControlDraft(initial, draft, []).attackPathIds).toBeUndefined();
  });
});

describe("control rows", () => {
  it("renders the reference, title, status select and owner field for each linked control", () => {
    setMockCurrent({
      ...DEFAULT_MOCK_CURRENT,
      controls: [{ id: "ctl-ref", title: "Secure boot", status: "planned", owner: "Platform" }],
      recordRefs: { ...DEFAULT_MOCK_CURRENT.recordRefs, byId: { ...DEFAULT_MOCK_CURRENT.recordRefs.byId, "ctl-ref": "MT-001" } },
    });
    const asset: Asset = { id: "ast-ref", name: "Gateway", description: "", securityProperties: [], damageScenarios: [],
      threatScenarios: [{ id: "thr-ref", title: "T", description: "", stride: "tampering", attackPaths: [],
        controlLinks: [{ controlId: "ctl-ref" }] }] };
    const html = renderToStaticMarkup(<AssetEditor itemId="itm-1" asset={asset} assetRecordSelection={{ kind: "threat", id: "thr-ref", threatId: "thr-ref" }} />);
    expect(html).toContain('<code class="record-ref">MT-001</code>');
    expect(html).toContain("Secure boot");
    expect(html).toContain('aria-label="Status of Secure boot"');
    expect(html).toContain('aria-label="Owner of Secure boot"');
    // The SSR-selected option, not a bare `value="planned"` substring -- every status
    // select renders an `<option value="planned">` regardless of which one is selected, so
    // that substring alone would pass even if the wrong option (or none) were marked selected.
    expect(html).toContain('<option value="planned" selected="">Planned</option>');
    expect(html).toContain('value="Platform"');
    // Only one threat links it in this project, so the shared hint stays off.
    expect(html).not.toContain("shared ·");
  });

  it("shows the shared hint once a second threat in the project links the same registry control", () => {
    // `usage` (controlUsage) walks the whole *project* (mockCurrent.items), not just the
    // asset being rendered -- so the second linking threat lives there, separately from
    // the `asset` prop below, exactly as it would for two real threats in different assets.
    setMockCurrent({
      ...DEFAULT_MOCK_CURRENT,
      controls: [{ id: "ctl-shared", title: "Firewall", status: "proposed" }],
      items: [{
        id: "itm-1", name: "I", description: "", components: [],
        assets: [{
          id: "ast-1", name: "A", description: "", securityProperties: [], damageScenarios: [],
          threatScenarios: [
            { id: "thr-1", title: "T1", description: "", stride: "tampering", attackPaths: [], controlLinks: [{ controlId: "ctl-shared" }] },
            { id: "thr-2", title: "T2", description: "", stride: "tampering", attackPaths: [], controlLinks: [{ controlId: "ctl-shared" }] },
          ],
        }],
      }],
    });
    const asset: Asset = { id: "ast-1", name: "A", description: "", securityProperties: [], damageScenarios: [],
      threatScenarios: [{ id: "thr-1", title: "T1", description: "", stride: "tampering", attackPaths: [], controlLinks: [{ controlId: "ctl-shared" }] }] };
    const html = renderToStaticMarkup(<AssetEditor itemId="itm-1" asset={asset} assetRecordSelection={{ kind: "threat", id: "thr-1", threatId: "thr-1" }} />);
    expect(html).toContain("shared · 2 threats");
  });

  it("renders the control-evidence pill for a control with a passing test-evidence record", () => {
    setMockCurrent({
      ...DEFAULT_MOCK_CURRENT,
      controls: [{ id: "ctl-ref", title: "Secure boot", status: "planned", owner: "Platform" }],
      // Cast: only the field `controlEvidenceSummary` reads (`testEvidence`) is filled in,
      // same seam `reporting.test.ts`'s own evidence fixtures use.
      continuousAssurance: {
        testEvidence: [sealTestEvidence({
          id: "e1", title: "Boot test", type: "integration", outcome: "passed", executedAt: "2026-01-01T00:00:00.000Z",
          recordedAt: "2026-01-01T00:00:00.000Z", recordedBy: "owner", componentIds: [], vulnerabilityIds: [], threatIds: [],
          controlIds: ["ctl-ref"],
        })],
      } as unknown,
    });
    const asset: Asset = { id: "ast-ref", name: "Gateway", description: "", securityProperties: [], damageScenarios: [],
      threatScenarios: [{ id: "thr-ref", title: "T", description: "", stride: "tampering", attackPaths: [],
        controlLinks: [{ controlId: "ctl-ref" }] }] };
    const html = renderToStaticMarkup(<AssetEditor itemId="itm-1" asset={asset} assetRecordSelection={{ kind: "threat", id: "thr-ref", threatId: "thr-ref" }} />);
    expect(html).toContain('control-evidence-pill');
    expect(html).toContain('1 · Passed');
    // Nested INSIDE the title <span>, not a sibling of it -- `.mitigation-item` is a
    // 6-track CSS grid and the <li> already has exactly 6 other direct children
    // (RecordRef, the status select, the owner input, edit and unlink buttons), so a
    // pill rendered as a 7th direct child pushes the row onto a second grid line instead
    // of sitting beside the title.
    expect(html).toMatch(/<span class="mitigation-title">Secure boot<span class="control-evidence-pill"><span class="pill pill-success ">1 · Passed<\/span><button[^>]+>View test<\/button><\/span><\/span>/);
  });

  it("renders no control-evidence pill for a control without any evidence", () => {
    setMockCurrent({
      ...DEFAULT_MOCK_CURRENT,
      controls: [{ id: "ctl-ref", title: "Secure boot", status: "planned", owner: "Platform" }],
    });
    const asset: Asset = { id: "ast-ref", name: "Gateway", description: "", securityProperties: [], damageScenarios: [],
      threatScenarios: [{ id: "thr-ref", title: "T", description: "", stride: "tampering", attackPaths: [],
        controlLinks: [{ controlId: "ctl-ref" }] }] };
    const html = renderToStaticMarkup(<AssetEditor itemId="itm-1" asset={asset} assetRecordSelection={{ kind: "threat", id: "thr-ref", threatId: "thr-ref" }} />);
    expect(html).not.toContain('control-evidence-pill');
  });
});

describe("controlSuggestions", () => {
  it("matches registry controls by title or reference, excluding ids the threat already links", () => {
    const project = makeProject({ controls: [makeControl({ id: "c1", title: "Secure boot" }), makeControl({ id: "c2", title: "Firewall" })] });
    const linked = makeThreat({ controlLinks: [makeControlLink({ controlId: "c1" })] });
    expect(controlSuggestions(project, linked, "boot", () => undefined)).toEqual([]);
    expect(controlSuggestions(project, makeThreat(), "boot", () => undefined).map((c) => c.id)).toEqual(["c1"]);
  });

  it("returns nothing without a project to search", () => {
    expect(controlSuggestions(null, makeThreat(), "boot", () => undefined)).toEqual([]);
  });
});

describe("attack-path risk uses the project's own risk model", () => {
  // FEAS(1) + a single unlinked damage scenario rated IMPACT(4) (asset max impact, since
  // the path carries no damageScenarioId): risk 2 under the ISO/SAE 21434 default matrix,
  // risk 5 under `STRICT_RISK_MODEL` -- see that fixture's own doc comment.
  function assetWithFeas1Impact4(): Asset {
    return {
      id: "ast-ref", name: "Gateway", description: "", securityProperties: [],
      damageScenarios: [{ id: "dmg-ref", title: "Loss of routing", description: "", impact: IMPACT(4) }],
      threatScenarios: [{ id: "thr-ref", title: "Firewall bypass", description: "", stride: "tampering", controlLinks: [],
        attackPaths: [{ id: "atk-ref", title: "Debug port", description: "", vector: "physical", feasibility: FEAS(1) }] }],
    };
  }

  function renderPathRow(): string {
    return renderToStaticMarkup(
      <AssetEditor itemId="itm-1" asset={assetWithFeas1Impact4()} assetRecordSelection={{ kind: "attackPath", id: "atk-ref", threatId: "thr-ref" }} />,
    );
  }

  it("rates the path risk 2 under the project's default risk model", () => {
    expect(renderPathRow()).toContain("AF 1 · risk 2");
  });

  it("rates the same path risk 5 once the project carries the strict risk model", () => {
    setMockCurrent({ ...DEFAULT_MOCK_CURRENT, riskModel: STRICT_RISK_MODEL });
    expect(renderPathRow()).toContain("AF 1 · risk 5");
  });
});

// The delete handlers only run on a click, which this node environment cannot drive, so the wiring is
// pinned at source level: every immediate delete (damage scenario, threat scenario, attack path) must toast
// through `toastDeleted`, which attaches the Undo action (its behaviour is tested in commands.test.ts).
describe("AssetEditor delete toasts carry an Undo action", () => {
  it("routes all three deletes through the Undo-carrying toast and keeps the keyboard hint", () => {
    expect(assetEditorSource).toMatch(/const toastDeleted = [\s\S]*?\{ action: undoDeleteAction\(app\) \}/);
    expect(assetEditorSource).toContain("${undoHint()}");
    expect(assetEditorSource.match(/toastDeleted\(`Deleted /g)).toHaveLength(3);
    expect(assetEditorSource).not.toMatch(/app\.toast\(`Deleted /);
  });
});
