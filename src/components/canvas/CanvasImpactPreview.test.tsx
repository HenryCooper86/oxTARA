import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CanvasCommandPlan } from "../../lib/tara-canvas-commands";
import type { CanvasImpactItem } from "../../lib/tara-canvas-impact";
import { CanvasImpactPreview } from "./CanvasImpactPreview";
import {
  confirmCanvasImpact,
  groupCanvasImpactItems,
} from "./canvas-impact-preview-helpers";

const noop = () => {};

function impactItem(overrides: Partial<CanvasImpactItem> = {}): CanvasImpactItem {
  return {
    category: "architecture",
    ref: { kind: "architectureElement", id: "gateway" },
    label: "Central Gateway",
    consequence: "remove",
    detail: "Remove architectureElement:gateway.",
    ...overrides,
  };
}

function impactPlan(items: CanvasImpactItem[]): Extract<CanvasCommandPlan, { status: "confirmation" }> {
  return {
    status: "confirmation",
    command: { kind: "selection.remove", refs: [{ kind: "architectureElement", id: "gateway" }] },
    affectedRefs: [{ kind: "architectureElement", id: "gateway" }],
    warnings: [],
    label: "Remove canvas selection",
    nextSelection: null,
    impact: { roots: [{ kind: "architectureElement", id: "gateway" }], items },
    impactKey: "impact-current-42",
  };
}

describe("CanvasImpactPreview", () => {
  it("states retained, removed, unlinked, pruned, and protected consequences separately", () => {
    const markup = renderToStaticMarkup(
      <CanvasImpactPreview
        open
        plan={impactPlan([
          impactItem(),
          impactItem({ ref: { kind: "dataFlow", id: "vehicle-bus" }, label: "Vehicle bus" }),
          impactItem({ category: "assets", ref: { kind: "asset", id: "asset-1" }, label: "Gateway asset", consequence: "unlink" }),
          impactItem({ category: "savedViews", ref: { kind: "savedView", id: "view-1" }, label: "Safety review", consequence: "prune-presentation" }),
          impactItem({ category: "threats", ref: { kind: "threatScenario", id: "threat-1" }, label: "Spoofed telemetry", consequence: "retain-unresolved" }),
          impactItem({ category: "protectedHistory", ref: { kind: "baseline", id: "baseline-1" }, label: "Architecture freeze", consequence: "retain-protected" }),
        ])}
        onCancel={noop}
        onConfirm={noop}
      />,
    );

    expect(markup).toContain('role="dialog"');
    expect(markup).toContain('aria-labelledby=');
    expect(markup).toContain("Removal impact");
    expect(markup).toContain("2 architecture records will be removed");
    expect(markup).toContain("1 asset link will be unlinked");
    expect(markup).toContain("1 saved view reference will be pruned from presentation state");
    expect(markup).toContain("1 threat reference will be retained and become unresolved");
    expect(markup).toContain("1 protected history record will be retained as protected history");
    expect(markup).toContain("Confirm removal (6 affected)");
  });

  it("renders only category sections supplied by the current impact", () => {
    const markup = renderToStaticMarkup(
      <CanvasImpactPreview open plan={impactPlan([impactItem()])} onCancel={noop} onConfirm={noop} />,
    );
    expect(markup).toContain("Architecture");
    expect(markup).not.toContain("Threats");
    expect(markup).not.toContain("Saved views");
  });

  it("keeps an impact summary live even when the supplied impact has no consequences", () => {
    const markup = renderToStaticMarkup(
      <CanvasImpactPreview open plan={impactPlan([])} onCancel={noop} onConfirm={noop} />,
    );
    expect(markup).toContain('role="status"');
    expect(markup).toContain('aria-atomic="true"');
    expect(markup).toContain("No downstream consequences were found");
  });

  it("confirms against the current plan impact key rather than an earlier key", () => {
    let confirmed = "not-called";
    confirmCanvasImpact(impactPlan([impactItem()]), (impactKey) => { confirmed = impactKey; });
    expect(confirmed).toBe("impact-current-42");
  });

  it("groups repeated categories without losing their input order", () => {
    const first = impactItem({ label: "Gateway" });
    const threat = impactItem({ category: "threats", ref: { kind: "threatScenario", id: "threat-1" }, label: "Threat" });
    const second = impactItem({ ref: { kind: "dataFlow", id: "flow-1" }, label: "Flow" });
    const groups = groupCanvasImpactItems([first, threat, second]);
    expect(groups.map(({ category }) => category)).toEqual(["architecture", "threats"]);
    expect(groups[0].items).toEqual([first, second]);
  });
});
