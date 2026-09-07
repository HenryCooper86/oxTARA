// Static render of the controls view with a mocked store — pins the summary counts (against
// their own markup, not just the label text appearing somewhere on the page), the record
// reference and status/owner editors on a control row, every threat linking a shared control
// as its own jump-target button, and the row `highlightId` selects.
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ControlsRegister } from "./ControlsRegister";
import { threatJumpHit, type ControlsRowThreat } from "../../lib/controls-register";
import { withRecordRefs } from "../../lib/record-refs";
import { makeAsset, makeControl, makeControlLink, makeItem, makeProject, makeThreat } from "../../lib/__fixtures__/project";

vi.mock("../../lib/store", () => ({
  useApp: () => ({ mutateProject: () => {}, toast: () => {}, current: null }),
}));

function project() {
  const linked = makeThreat({ id: "thr-1", title: "Bypass", controlLinks: [makeControlLink({ controlId: "ctl-linked" })] });
  const controls = [makeControl({ id: "ctl-linked", title: "Firewall" }), makeControl({ id: "ctl-unlinked", title: "Audit logging" })];
  return withRecordRefs(makeProject({ controls, items: [makeItem({ name: "Vehicle", assets: [makeAsset({ name: "Gateway", threatScenarios: [linked] })] })] }));
}

/** One control linked from TWO threats -- `project()` above only ever links one, so it
 *  cannot pin that every linking threat gets its own jump-target button. */
function twoThreatProject() {
  const t1 = makeThreat({ id: "thr-1", title: "Bypass", controlLinks: [makeControlLink({ controlId: "ctl-shared" })] });
  const t2 = makeThreat({ id: "thr-2", title: "Leak", controlLinks: [makeControlLink({ controlId: "ctl-shared" })] });
  const controls = [makeControl({ id: "ctl-shared", title: "Firewall" })];
  return withRecordRefs(makeProject({ controls, items: [makeItem({ name: "Vehicle", assets: [makeAsset({ name: "Gateway", threatScenarios: [t1, t2] })] })] }));
}

describe("ControlsRegister", () => {
  it("renders the status summary, a control row with its reference, its threat as a button, and an unlinked control", () => {
    const p = project();
    const html = renderToStaticMarkup(<ControlsRegister project={p} method="max" onOpen={() => {}} />);
    // The summary block's own markup, not just the word "Proposed" appearing somewhere on
    // the page -- both fixture controls default to proposed, so this pins the actual count.
    expect(html).toContain("<div><b>2</b><span>Proposed</span></div>");
    expect(html).toContain("MT-001");
    expect(html).toContain("TS-001");
    expect(html).toContain('aria-label="Status of Firewall"');
    expect(html).toContain('aria-label="Owner of Firewall"');
    expect(html).toContain("Unlinked");
  });

  it("counts an implemented control under Implemented, not Proposed", () => {
    const controls = [makeControl({ id: "ctl-1", title: "Firewall", status: "implemented" })];
    const p = withRecordRefs(makeProject({ controls }));
    const html = renderToStaticMarkup(<ControlsRegister project={p} method="max" onOpen={() => {}} />);
    expect(html).toContain("<div><b>1</b><span>Implemented</span></div>");
    expect(html).toContain("<div><b>0</b><span>Proposed</span></div>");
  });

  it("renders every threat linking a shared control as its own jump-target button", () => {
    const p = twoThreatProject();
    const html = renderToStaticMarkup(<ControlsRegister project={p} method="max" onOpen={() => {}} />);
    expect((html.match(/class="table-row-action"/g) ?? []).length).toBe(2);
    expect(html).toContain('aria-label="Open TS-001 Bypass"');
    expect(html).toContain('aria-label="Open TS-002 Leak"');
    expect(html).toContain('<code class="record-ref">TS-001</code>');
    expect(html).toContain('<code class="record-ref">TS-002</code>');
  });

  it("marks the row named by highlightId as selected, and no other row", () => {
    const p = project();
    const html = renderToStaticMarkup(<ControlsRegister project={p} method="max" onOpen={() => {}} highlightId="ctl-linked" />);
    expect(html).toContain('<tr id="control-row-ctl-linked" class="is-selected" aria-current="true">');
    expect(html).not.toContain('<tr id="control-row-ctl-unlinked" class="is-selected"');
  });
});

describe("threatJumpHit", () => {
  it("builds the threat search hit ControlsRegister opens, carrying every id TARAView.tsx needs to route to it", () => {
    const threat: ControlsRowThreat = { id: "thr-1", ref: "TS-001", title: "Bypass", assetName: "Gateway", itemName: "Vehicle", itemId: "itm-1", assetId: "ast-1", risk: 5 };
    expect(threatJumpHit(threat)).toEqual({
      kind: "threat", id: "thr-1", label: "Bypass", context: "Vehicle › Gateway", view: "tara",
      itemId: "itm-1", assetId: "ast-1", threatId: "thr-1", ref: "TS-001",
    });
  });
});
