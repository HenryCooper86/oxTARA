// Static render of the controls view with a mocked store — pins the summary counts (against
// their own markup, not just the label text appearing somewhere on the page), the record
// reference and status/owner editors on a control row, every threat linking a shared control
// as its own jump-target button, and the row `highlightId` selects.
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { TestEvidenceList } from "../assurance/TestEvidenceList";
import { ControlsRegister } from "./ControlsRegister";
import { evidenceModalProps } from "./controls-register-helpers";
import { buildControlsRegister, threatJumpHit, type ControlsRowThreat } from "../../lib/controls-register";
import { withRecordRefs } from "../../lib/record-refs";
import { makeAsset, makeControl, makeControlLink, makeItem, makeProject, makeThreat, sealTestEvidence } from "../../lib/__fixtures__/project";
import type { Project, TestEvidenceRecord } from "../../lib/types";

vi.mock("../../lib/store-context", () => ({
  useApp: () => ({ mutateProject: () => {}, toast: () => {}, commitContinuousAssurance: () => {}, current: null }),
}));

/** Seals `records` onto `project.continuousAssurance`, filling only the fields this test
 *  file's assertions touch -- cast rather than a full `ContinuousAssuranceState`, same as
 *  `reporting.test.ts`'s own `withEvidence` helper. */
function withEvidence(project: Project, records: TestEvidenceRecord[]): Project {
  project.continuousAssurance = { ...(project.continuousAssurance ?? ({} as never)), testEvidence: records } as Project["continuousAssurance"];
  return project;
}

function evidenceRecord(over: Partial<TestEvidenceRecord> & Pick<TestEvidenceRecord, "id" | "controlIds">): TestEvidenceRecord {
  return sealTestEvidence({
    title: `Evidence ${over.id}`, type: "integration", outcome: "passed", executedAt: "2026-01-01T00:00:00.000Z",
    recordedAt: "2026-01-01T00:00:00.000Z", recordedBy: "owner", componentIds: [], vulnerabilityIds: [], threatIds: [],
    ...over,
  });
}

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
    const html = renderToStaticMarkup(<ControlsRegister project={p} method="max" onOpen={() => {}} focus={{ id: "ctl-linked" }} />);
    expect(html).toContain('<tr id="control-row-ctl-linked" class="is-selected" aria-current="true" tabindex="-1">');
    expect(html).not.toContain('<tr id="control-row-ctl-unlinked" class="is-selected"');
  });
});

/** Two controls (A, B; refs MT-001/MT-002) with no threat links, so the actions bar and
 *  the per-row Merge/Delete controls can be pinned without the Threats column's own markup
 *  getting in the way. */
function actionsProject() {
  const controls = [makeControl({ id: "a", title: "A" }), makeControl({ id: "b", title: "B" })];
  return withRecordRefs(makeProject({ controls }));
}

describe("ControlsRegister — registry actions", () => {
  it("renders a New control button in the actions bar", () => {
    const html = renderToStaticMarkup(<ControlsRegister project={actionsProject()} method="max" onOpen={() => {}} />);
    expect(html).toContain(">New control</button>");
  });

  it("names each merge action and only loads destinations when requested", () => {
    const html = renderToStaticMarkup(<ControlsRegister project={actionsProject()} method="max" onOpen={() => {}} />);
    expect(html).toContain('aria-label="Merge MT-001 A into another control"');
    expect(html).toContain('aria-label="Merge MT-002 B into another control"');
    expect(html).not.toContain('<option value="b">MT-002 B</option>');
    expect(html).not.toContain('<option value="a">MT-001 A</option>');
  });

  it("renders a Delete button per row naming the control's own reference and title", () => {
    const html = renderToStaticMarkup(<ControlsRegister project={actionsProject()} method="max" onOpen={() => {}} />);
    expect(html).toContain('aria-label="Delete control MT-001 A"');
    expect(html).toContain('aria-label="Delete control MT-002 B"');
  });

  it("adds an Actions column header", () => {
    const html = renderToStaticMarkup(<ControlsRegister project={actionsProject()} method="max" onOpen={() => {}} />);
    expect(html).toContain('<th scope="col">Actions</th>');
  });
});

describe("ControlsRegister — evidence", () => {
  it("shows changed evidence as needing review with a danger tone", () => {
    const record = evidenceRecord({ id: "e1", controlIds: ["a"], outcome: "failed" });
    record.outcome = "passed";
    const p = withEvidence(actionsProject(), [record]);
    const html = renderToStaticMarkup(<ControlsRegister project={p} method="max" onOpen={() => {}} />);
    expect(html).toContain('<td><span class="pill pill-danger ">1 · Evidence needs review</span>');
    expect(html).not.toContain("1 · Passed");
  });

  it("keeps the test artifact separate from the sealed record and preserves unresolved scope", () => {
    const record = evidenceRecord({
      id: "bench-17", controlIds: ["a"], componentIds: ["prototype-p1"], notes: "Limited to the prototype.",
      artifactUri: "artifact://bench/17", artifactHash: "sha256:fixture", recordedBy: "workshop-recorder",
    });
    const props = { project: actionsProject(), records: [record], searchTarget: "evidence-bench-17" };
    const html = renderToStaticMarkup(<TestEvidenceList {...props} />);
    expect(html).toContain('id="continuous-evidence-bench-17"');
    expect(html).toContain("is-search-target");
    expect(html).toContain("Current inventory · prototype-p1</small>");
    expect(html).toContain("Tested build · Not recorded");
    expect(html).toContain(">Limited to the prototype.</p>");
    expect(html).toContain("<dt>Artifact URI</dt><dd>artifact://bench/17</dd>");
    expect(html).toContain("<dt>Artifact hash</dt><dd>sha256:fixture</dd>");
    expect(html).toContain(`<dt>Record digest</dt><dd><code>sha256:${record.recordDigest}</code>`);
    expect(html).toContain("<dt>Recorded by</dt><dd>workshop-recorder</dd>");
    record.notes = "Changed after sealing";
    const changed = renderToStaticMarkup(<TestEvidenceList {...props} />);
    expect(changed).toContain(">Evidence needs review</span>");
    expect(changed).not.toContain(">Passed</span>");
  });

  it("shows sealed control IDs beside the current owner and status after a merge, including missing controls", () => {
    const p = actionsProject();
    Object.assign(p.controls[0], { owner: "Bench team", title: "Renamed control", mergedIds: ["former-id"], status: "planned" });
    const record = evidenceRecord({ id: "handoff", controlIds: ["former-id", "removed-id"] });
    const before = JSON.stringify(record);
    const html = renderToStaticMarkup(<TestEvidenceList project={p} records={[record]} />);
    expect(html).toContain("Recorded control ID");
    expect(html).toContain("former-id");
    expect(html).toContain("Renamed control");
    expect(html).toContain("Bench team");
    expect(html).toContain("Planned");
    expect(html).toContain("Missing from the controls register");
    expect(html).toContain("removed-id");
    expect(JSON.stringify(record)).toBe(before);
  });

  it("adds an Evidence column header after Owner", () => {
    const html = renderToStaticMarkup(<ControlsRegister project={actionsProject()} method="max" onOpen={() => {}} />);
    expect(html).toContain('<th scope="col">Owner</th><th scope="col">Evidence</th>');
  });

  it("shows a control's evidence count and latest outcome in a success-toned pill, and a dash without evidence", () => {
    const p = withEvidence(actionsProject(), [evidenceRecord({ id: "e1", controlIds: ["a"], outcome: "passed" })]);
    const html = renderToStaticMarkup(<ControlsRegister project={p} method="max" onOpen={() => {}} />);
    expect(html).toContain('<td><span class="pill pill-success ">1 · Passed</span>');
    expect(html).toContain('<td><span class="pill pill-default ">—</span></td>');
    expect(html).toContain('aria-label="View test for MT-001 A"');
    expect(html).not.toContain('View test for MT-002 B');
  });

  it("gives every row a Record evidence… button naming the control's own reference and title", () => {
    const html = renderToStaticMarkup(<ControlsRegister project={actionsProject()} method="max" onOpen={() => {}} />);
    expect(html).toContain('aria-label="Record evidence for MT-001 A"');
    expect(html).toContain('aria-label="Record evidence for MT-002 B"');
    expect(html).toContain(">Record evidence…</button>");
  });

  it("spans the empty-row message across all seven columns", () => {
    const html = renderToStaticMarkup(<ControlsRegister project={withRecordRefs(makeProject())} method="max" onOpen={() => {}} />);
    expect(html).toContain('<td colSpan="7">');
  });
});

describe("evidenceModalProps", () => {
  it("titles the modal, and locks/pre-fills the row's own control id, and no other", () => {
    const [row] = buildControlsRegister(actionsProject(), "max");
    expect(evidenceModalProps(row)).toEqual({
      title: `Record evidence for ${row.ref} ${row.title}`,
      initialControlIds: [row.id],
      lockedControlIds: [row.id],
    });
  });

  it("gives each row its own title and own locked id, not the other row's", () => {
    const [rowA, rowB] = buildControlsRegister(actionsProject(), "max");
    expect(evidenceModalProps(rowA).title).toBe("Record evidence for MT-001 A");
    expect(evidenceModalProps(rowB).title).toBe("Record evidence for MT-002 B");
    expect(evidenceModalProps(rowA).lockedControlIds).not.toEqual(evidenceModalProps(rowB).lockedControlIds);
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
