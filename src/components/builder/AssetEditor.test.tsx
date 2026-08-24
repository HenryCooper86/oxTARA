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
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AssetEditor,
  isRecordSelected,
  recordDomId,
  recordRowClass,
  threatIdToExpandFor,
  threatToggleSelection,
} from "./AssetEditor";
import type { AssetRecordSelection } from "../../lib/store";
import type { Asset, AttackPath, DamageScenario, FeasibilityMetrics, ThreatScenario } from "../../lib/types";

// Hoisted by vitest above the imports above. `feasibilityMethod` is the only
// `app` member the render path reads (AssetEditor's FeasGrid row calls
// `attackFeasibility(ap.feasibility, app.feasibilityMethod)`); `mutateProject`
// is captured by the edit/delete handlers but never called by a static render.
vi.mock("../../lib/store", () => ({
  useApp: () => ({ feasibilityMethod: "max", mutateProject: () => {} }),
}));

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

  it("a mitigation selection expands its parent threat, not its synthetic id", () => {
    const selection: AssetRecordSelection = { kind: "mitigation", id: "thr-1::mitigation-0", threatId: "thr-1" };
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
  // permits: an attackPath/mitigation hit somehow missing its own threatId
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
    // alone -- a mitigation's synthetic id could otherwise collide with an
    // unrelated kind's id in principle, and even where ids happen not to
    // collide today, "same id, wrong kind" must never read as selected.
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
    expect(recordDomId("mitigation", "thr-1::mitigation-0")).toBe("asset-record-mitigation-thr-1::mitigation-0");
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
    const stale: AssetRecordSelection = { kind: "mitigation", id: "thr-1::mitigation-0", threatId: "thr-1" };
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
  return { id, title: `Threat ${id}`, description: "", stride: "tampering", attackPaths: [], mitigations: [], ...over };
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
        mitigations: ["Rotate session keys", "Hardware-backed secure boot"],
      }),
      threatScenario("shared-1"),
    ],
  };
}

function render(selection: AssetRecordSelection | null): string {
  return renderToStaticMarkup(<AssetEditor itemId="itm-1" asset={fixtureAsset()} assetRecordSelection={selection} />);
}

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
    expect(classOf(markup, recordDomId("mitigation", "thr-1::mitigation-0"))).toBe("mitigation-item fs-sm");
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

  it("a mitigation selection opens its parent threat and lights only that <li>", () => {
    const markup = render({ kind: "mitigation", id: "thr-1::mitigation-0", threatId: "thr-1" });
    expect(classOf(markup, recordDomId("mitigation", "thr-1::mitigation-0"))).toBe("mitigation-item fs-sm is-selected");
    expect(classOf(markup, recordDomId("mitigation", "thr-1::mitigation-1"))).toBe("mitigation-item fs-sm");
    expect(classOf(markup, recordDomId("threat", "thr-1"))).toBe("threat-card");
    expect(classOf(markup, recordDomId("attackPath", "atk-1"))).toBe("path-row");
  });

  it("with no selection every row renders its base class and no threat is open", () => {
    const markup = render(null);
    expect(classOf(markup, recordDomId("damage", "dmg-1"))).toBe("path-row");
    expect(classOf(markup, recordDomId("threat", "thr-1"))).toBe("threat-card");
    // The counterpart to the auto-expand assertions above: without them this
    // suite could not tell "the initializer opened the parent" from "attack
    // path and mitigation rows are always rendered".
    expect(hasRow(markup, recordDomId("attackPath", "atk-1"))).toBe(false);
    expect(hasRow(markup, recordDomId("mitigation", "thr-1::mitigation-0"))).toBe(false);
  });
});
