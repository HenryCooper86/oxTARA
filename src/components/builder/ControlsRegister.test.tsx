// Static render of the controls view with a mocked store — pins the summary counts,
// the record reference on a control row, its threats cell, and the accessible names of
// its inline status/owner editors (mutateProject and toast are exercised only inside
// handlers, which a static render never triggers, so they can be no-ops here).
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ControlsRegister } from "./ControlsRegister";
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

describe("ControlsRegister", () => {
  it("renders the status summary, a control row with its reference, its threat as a button, and an unlinked control", () => {
    const p = project();
    const html = renderToStaticMarkup(<ControlsRegister project={p} method="max" onOpen={() => {}} />);
    expect(html).toContain("Proposed");
    expect(html).toContain("MT-001");
    expect(html).toContain("TS-001");
    expect(html).toContain('aria-label="Status of Firewall"');
    expect(html).toContain('aria-label="Owner of Firewall"');
    expect(html).toContain("Unlinked");
  });

  it("marks the row named by highlightId as selected", () => {
    const p = project();
    const html = renderToStaticMarkup(<ControlsRegister project={p} method="max" onOpen={() => {}} highlightId="ctl-linked" />);
    expect(html).toMatch(/<tr class="is-selected" aria-current="true">[\s\S]*?Firewall/);
  });
});
