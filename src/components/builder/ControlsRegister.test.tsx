// Static render of the controls view with a mocked store — pins the summary counts,
// the record reference on a mitigation row, and the accessible names of its inline
// status/owner editors (mutateProject and toast are exercised only inside handlers,
// which a static render never triggers, so they can be no-ops here).
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ControlsRegister } from "./ControlsRegister";
import { withRecordRefs } from "../../lib/record-refs";
import { makeAsset, makeItem, makeMitigation, makeProject, makeThreat } from "../../lib/__fixtures__/project";

vi.mock("../../lib/store", () => ({
  useApp: () => ({ mutateProject: () => {}, toast: () => {}, current: null }),
}));

function project() {
  const threat = makeThreat({ id: "thr-1", title: "Bypass", mitigations: [makeMitigation({ id: "mit-1", title: "Firewall" })] });
  return withRecordRefs(makeProject({ items: [makeItem({ name: "Vehicle", assets: [makeAsset({ name: "Gateway", threatScenarios: [threat] })] })] }));
}

describe("ControlsRegister", () => {
  it("renders the status summary, a mitigation row with its reference, and editable status/owner controls", () => {
    const html = renderToStaticMarkup(<ControlsRegister project={project()} method="max" onOpen={() => {}} />);
    expect(html).toContain("Proposed");
    expect(html).toContain("MT-001");
    expect(html).toContain('aria-label="Status of Firewall"');
    expect(html).toContain('aria-label="Owner of Firewall"');
  });
});
