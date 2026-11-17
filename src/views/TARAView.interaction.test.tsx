// Exercise the real navigation callbacks with the node hook-slot harness used by
// Reports.interaction.test.tsx. Browser verification covers effects and focus.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Project } from "../lib/types";
import { FEAS, IMPACT, makeAsset, makeAttackPath, makeControl, makeDamage, makeItem, makeProject, makeThreat } from "../lib/__fixtures__/project";

const harness = vi.hoisted(() => ({ project: null as Project | null, pending: null as import("../lib/search").SearchHit | null, slots: [] as unknown[], cursor: 0, setView: vi.fn() }));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: <T,>(initial: T | (() => T)) => {
    const slot = harness.cursor++;
    if (harness.slots.length <= slot) harness.slots.push(typeof initial === "function" ? (initial as () => T)() : initial);
    return [harness.slots[slot], (next: T | ((value: T) => T)) => {
      harness.slots[slot] = typeof next === "function" ? (next as (value: T) => T)(harness.slots[slot] as T) : next;
    }];
  },
  useRef: <T,>(initial: T) => {
    const slot = harness.cursor++;
    if (harness.slots.length <= slot) harness.slots.push({ current: initial });
    return harness.slots[slot];
  },
  useCallback: <T,>(callback: T) => callback,
  useMemo: <T,>(factory: () => T) => factory(),
  useEffect: () => {},
}));
vi.mock("../lib/store", async (original) => ({
  ...(await original<typeof import("../lib/store")>()),
  useApp: () => ({ current: harness.project, pendingSelection: harness.pending, feasibilityMethod: "max", assistantOpen: false,
    setView: harness.setView, consumePendingSelection: () => null, mutateProject: () => {}, toast: () => {} }),
}));

import { TARAView } from "./TARAView";
import { GuidedStageBanner } from "../components/builder/GuidedJourney";
import { TreatmentPanel } from "../components/assurance/TreatmentPanel";
import { AssetEditor } from "../components/builder/AssetEditor";
import { RiskRegister } from "../components/builder/RiskRegister";
import type { SearchHit } from "../lib/search";

type Element = { type: unknown; props: Record<string, unknown> };
function collect(node: unknown, out: Element[] = []): Element[] {
  if (Array.isArray(node)) node.forEach((child) => collect(child, out));
  else if (node && typeof node === "object" && "props" in node) {
    const element = node as Element;
    out.push(element);
    collect(element.props.children, out);
  }
  return out;
}
function render() { harness.cursor = 0; return collect(TARAView()); }
function element(type: unknown) {
  const result = render().find((node) => node.type === type);
  if (!result) throw new Error("Expected component missing");
  return result;
}
function click(label: string) {
  const result = render().find((node) => node.props.children === label && typeof node.props.onClick === "function");
  if (!result) throw new Error(`Button missing: ${label}`);
  (result.props.onClick as () => void)();
}

beforeEach(() => {
  harness.cursor = 0;
  harness.slots = [];
  harness.pending = null;
  harness.setView.mockClear();
  harness.project = makeProject({ id: "project", controls: [makeControl({ id: "control" })], items: [makeItem({ id: "item", description: "Gateway scope", assets: [makeAsset({
    id: "asset", damageScenarios: [makeDamage({ impact: IMPACT(3) })],
    threatScenarios: [makeThreat({ id: "threat", controlLinks: [{ controlId: "control" }], attackPaths: [makeAttackPath({ id: "path", feasibility: FEAS(3) })] })],
  })] })] });
});

describe("Analysis treatment navigation", () => {
  it("opens the report's exact treatment target on the first render", () => {
    harness.pending = { kind: "attackPath", id: "path", itemId: "item", assetId: "asset", threatId: "threat", label: "Path", context: "Gateway", view: "tara", intent: "treatment" };
    expect(element(TreatmentPanel).props.focusPathId).toBe("path");
    click("Back to assessment");
    expect(element(AssetEditor).props).toMatchObject({ itemId: "item", asset: { id: "asset" } });
  });
  it("continues to the exact treatment path inside Analysis and returns to its asset", () => {
    (element(GuidedStageBanner).props.onContinue as () => void)();
    expect(element(TreatmentPanel).props.focusPathId).toBe("path");
    expect(element(GuidedStageBanner).props).toMatchObject({ focusedStage: "treatment", nextTask: undefined });
    expect(harness.setView).not.toHaveBeenCalled();
    click("Back to assessment");
    expect(render().some((node) => node.type === TreatmentPanel)).toBe(false);
    expect(element(AssetEditor).props).toMatchObject({ itemId: "item", asset: { id: "asset" }, assetRecordSelection: { id: "path" } });
  });

  it("returns register treatment requests to the register", () => {
    click("Risk register");
    const target: SearchHit = { kind: "attackPath", id: "path", itemId: "item", assetId: "asset", threatId: "threat", label: "Path", context: "Gateway", view: "tara" };
    (element(RiskRegister).props.onTreat as (hit: SearchHit) => void)(target);
    expect(element(TreatmentPanel).props.focusPathId).toBe("path");
    click("Back to risk register");
    expect(element(RiskRegister)).toBeDefined();
    expect(render().some((node) => node.type === TreatmentPanel)).toBe(false);
  });

  it("never carries a treatment editor into another project with the same path ids", () => {
    (element(GuidedStageBanner).props.onContinue as () => void)();
    harness.project = { ...harness.project!, id: "other-project" };
    expect(render().some((node) => node.type === TreatmentPanel)).toBe(false);
  });
});
