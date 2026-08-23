// The decision logic behind AssetEditor.tsx's search-selection highlight
// (Phase 4 Task 12: damage scenarios, threat scenarios, attack paths and
// mitigations had no selection concept anywhere in the app before this).
// The consuming effect itself (Set mutation, requestAnimationFrame,
// document.getElementById/scrollIntoView) is not reachable under this
// repo's node-environment vitest config -- there is no DOM to mount
// AssetEditor against, the same gap every other Tier-1 consuming effect
// this phase added has (see store.tsx's own doc and the Task 11 report).
// What's tested here is every *decision* that effect and the JSX around it
// make, each extracted as a pure function for exactly that reason.
import { describe, expect, it } from "vitest";
import { isRecordSelected, recordDomId, recordRowClass, threatIdToExpandFor } from "./AssetEditor";
import type { AssetRecordSelection } from "../../lib/store";

describe("threatIdToExpandFor", () => {
  it("a threat selection expands itself", () => {
    const selection: AssetRecordSelection = { kind: "threat", id: "thr-1", threatId: "thr-1" };
    expect(threatIdToExpandFor(selection)).toBe("thr-1");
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
