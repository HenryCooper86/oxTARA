// Static render of the shared test-evidence form (react-dom/server, no DOM needed): the
// `Linked controls` field lists every registry control, a locked control renders checked
// and disabled while others stay free to toggle, an empty registry says so instead of
// showing a blank list, and the seal button's enabled state tracks both the pure
// `evidenceFormCanSeal` predicate and the acting governance member's `recordEvidence`
// permission -- pinned against the rendered `disabled` attribute via the `initialDraft`
// test/pre-fill seam (a draft that already has a title and an execution time), not just
// the predicate in isolation, so a wiring regression (predicate right, JSX wrong) still
// fails this.
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { TestEvidenceForm } from "./TestEvidenceForm";
import {
  EVIDENCE_SEALED_TOAST, evidenceFormCanSeal, evidenceFormMissing, evidenceFormPayload, evidenceFormReset, localDateTimeValue,
  type TestEvidenceDraft,
} from "./test-evidence-form-helpers";
import { makeControl, makeProject } from "../../lib/__fixtures__/project";
import { withRecordRefs } from "../../lib/record-refs";
import type { GovernanceRole, Project, ProjectGovernance } from "../../lib/types";

const harness = vi.hoisted(() => ({
  commit: vi.fn(), toast: vi.fn(), seal: undefined as (() => void) | undefined,
}));

vi.mock("../../lib/store-context", async (original) => ({
  ...await original<typeof import("../../lib/store-context")>(),
  useApp: () => ({ commitContinuousAssurance: harness.commit, toast: harness.toast }),
}));

vi.mock("../ui", async (original) => {
  const ui = await original<typeof import("../ui")>();
  return { ...ui, Button: (props: React.ComponentProps<typeof ui.Button>) => {
    if (props.children === "Seal evidence record") harness.seal = props.onClick as () => void;
    return <ui.Button {...props} />;
  } };
});

function governance(role: GovernanceRole = "analyst"): ProjectGovernance {
  return {
    schemaVersion: 1,
    activeMemberId: "mem-1",
    members: [{ id: "mem-1", name: "Ada", role, active: true, createdAt: "2026-01-01T00:00:00.000Z" }],
    reviews: [], baselines: [], auditLog: [],
  };
}

function project(over: Partial<Project> = {}): Project {
  const controls = [makeControl({ id: "c1", title: "Firewall" }), makeControl({ id: "c2", title: "Audit logging" })];
  return withRecordRefs(makeProject({ controls, governance: governance(), ...over }));
}

describe("TestEvidenceForm", () => {
  it("offers first-owner setup inside a new project's evidence form", () => {
    const html = renderToStaticMarkup(<TestEvidenceForm project={project({ governance: { ...governance(), members: [], activeMemberId: undefined } })} />);
    expect(html).toContain("Project owner name");
    expect(html).toContain("Set up project owner");
  });

  it("offers only eligible existing members when the active role cannot record", () => {
    const roles = governance("observer");
    roles.members.push({ ...roles.members[0], id: "owner", name: "Kim", role: "owner" });
    roles.members.push({ ...roles.members[1], id: "retired", name: "Retired member", active: false });
    const html = renderToStaticMarkup(<TestEvidenceForm project={project({ governance: roles })} />);
    expect(html).toContain("Kim");
    expect(html).not.toContain("Retired member");
    expect(html).not.toContain("Set up project owner");
  });

  it("keeps the form open when the store declines a seal", () => {
    const current = project();
    const onSealed = vi.fn();
    harness.commit.mockReturnValueOnce(false);
    renderToStaticMarkup(<TestEvidenceForm project={current} initialDraft={{ title: "Bench run", outcome: "passed" }} onSealed={onSealed} />);
    harness.seal!();
    expect(harness.commit).toHaveBeenCalledWith(expect.any(Function), current.id);
    expect(onSealed).not.toHaveBeenCalled();
    expect(harness.toast).toHaveBeenCalledWith(expect.stringContaining("Evidence was not sealed"), "error");
    expect(harness.toast).not.toHaveBeenCalledWith(EVIDENCE_SEALED_TOAST, "success");
  });
  it("lists every registry control in the Linked controls field, labelled by reference and title", () => {
    const html = renderToStaticMarkup(<TestEvidenceForm project={project()} />);
    expect(html).toContain("Linked controls");
    expect(html).toContain("MT-001");
    expect(html).toContain("Firewall");
    expect(html).toContain("MT-002");
    expect(html).toContain("Audit logging");
    expect((html.match(/type="checkbox"/g) ?? []).length).toBe(2);
    expect(html).toContain('<legend class="field-label">Linked controls</legend>');
    const group = html.slice(html.indexOf('<fieldset'), html.indexOf('</fieldset>'));
    expect(group.match(/<label/g)).toHaveLength(2);
  });

  it("renders a locked, pre-filled control checked and disabled; the other control stays free", () => {
    const html = renderToStaticMarkup(<TestEvidenceForm project={project()} initialControlIds={["c1"]} lockedControlIds={["c1"]} />);
    // Scoped to each control's own <label>…</label> row (not just "the attribute appears
    // somewhere on the page"), so a regression that locked the wrong row would fail this.
    const rowFor = (ref: string) => { const start = html.lastIndexOf("<label", html.indexOf(ref)); return html.slice(start, html.indexOf("</label>", start)); };
    const c1 = rowFor("MT-001");
    expect(c1).toContain('checked=""');
    expect(c1).toContain('disabled=""');
    const c2 = rowFor("MT-002");
    expect(c2).not.toContain('checked=""');
    expect(c2).not.toContain('disabled=""');
  });

  it("says so when the controls registry is empty", () => {
    const html = renderToStaticMarkup(<TestEvidenceForm project={project({ controls: [] })} />);
    expect(html).toContain("No controls in the registry yet");
  });

  it("disables the seal button when the acting member lacks the recordEvidence permission", () => {
    const html = renderToStaticMarkup(<TestEvidenceForm project={project({ governance: governance("observer") })} />);
    const button = html.slice(html.indexOf("Seal evidence record") - 300, html.indexOf("Seal evidence record"));
    expect(button).toContain("disabled=\"\"");
  });

  it("renders the seal button enabled once a permitted member's pre-filled draft has a title and execution time", () => {
    const html = renderToStaticMarkup(<TestEvidenceForm project={project()} initialDraft={{ title: "TLS suite", outcome: "passed", executedAt: "2026-01-01T00:00" }} />);
    const button = html.slice(html.indexOf("Seal evidence record") - 300, html.indexOf("Seal evidence record"));
    expect(button).not.toContain('disabled=""');
  });

  it("keeps the seal button disabled for the very same pre-filled draft when the acting member lacks permission", () => {
    const html = renderToStaticMarkup(
      <TestEvidenceForm project={project({ governance: governance("observer") })} initialDraft={{ title: "TLS suite", outcome: "passed", executedAt: "2026-01-01T00:00" }} />,
    );
    const button = html.slice(html.indexOf("Seal evidence record") - 300, html.indexOf("Seal evidence record"));
    expect(button).toContain('disabled=""');
  });
});

describe("evidenceFormCanSeal", () => {
  it("requires an explicit result before sealing", () => {
    expect(evidenceFormCanSeal({ title: "Run", executedAt: "2026-01-01T12:00", outcome: "" }, true)).toBe(false);
    expect(() => evidenceFormPayload(fullDraft({ outcome: "" }))).toThrow(/outcome/i);
  });

  it("is false without a title, even when permitted", () => {
    expect(evidenceFormCanSeal({ title: "", executedAt: "2026-01-01T12:00", outcome: "passed" }, true)).toBe(false);
  });

  it("is false without an execution time, even when permitted", () => {
    expect(evidenceFormCanSeal({ title: "T", executedAt: "", outcome: "passed" }, true)).toBe(false);
  });

  it("is false without permission, even with title and execution time", () => {
    expect(evidenceFormCanSeal({ title: "T", executedAt: "2026-01-01T12:00", outcome: "passed" }, false)).toBe(false);
  });

  it("is true once title, execution time and permission are all present", () => {
    expect(evidenceFormCanSeal({ title: "T", executedAt: "2026-01-01T12:00", outcome: "passed" }, true)).toBe(true);
  });
});

describe("evidenceFormMissing", () => {
  it("lists every unmet requirement in form order", () => {
    expect(evidenceFormMissing({ title: " ", executedAt: "", outcome: "" }, true)).toEqual(["Evidence title", "Outcome", "Executed at"]);
    expect(evidenceFormMissing({ title: "T", executedAt: "2026-01-01T12:00", outcome: "" }, true)).toEqual(["Outcome"]);
  });

  it("names the missing role and is empty once sealable", () => {
    expect(evidenceFormMissing({ title: "T", executedAt: "2026-01-01T12:00", outcome: "passed" }, false)[0]).toMatch(/recording role/);
    expect(evidenceFormMissing({ title: "T", executedAt: "2026-01-01T12:00", outcome: "passed" }, true)).toEqual([]);
  });
});

function fullDraft(over: Partial<TestEvidenceDraft> = {}): TestEvidenceDraft {
  return {
    testedBuild: "release 2", title: "TLS suite", type: "integration", outcome: "passed", tool: "pytest", executedAt: "2026-03-04T09:30",
    artifactUri: "artifact://ci/run-1", artifactHash: "sha256:abc", componentId: "comp-1", vulnerabilityId: "vuln-1",
    notes: "n", controlIds: ["c1", "c2"], threatIds: ["t2", "t1"], ...over,
  };
}

describe("evidenceFormPayload", () => {
  it("converts the datetime-local executedAt string to an ISO instant", () => {
    expect(evidenceFormPayload(fullDraft()).executedAt).toBe(new Date("2026-03-04T09:30").toISOString());
  });

  it("wraps a chosen component and vulnerability into single-element arrays", () => {
    const payload = evidenceFormPayload(fullDraft());
    expect(payload.componentIds).toEqual(["comp-1"]);
    expect(payload.vulnerabilityIds).toEqual(["vuln-1"]);
  });

  it("empties the component and vulnerability arrays when nothing is selected", () => {
    const payload = evidenceFormPayload(fullDraft({ componentId: "", vulnerabilityId: "" }));
    expect(payload.componentIds).toEqual([]);
    expect(payload.vulnerabilityIds).toEqual([]);
  });

  it("seals only the threat scenarios chosen for this run and clears them for the next run", () => {
    expect(evidenceFormPayload(fullDraft()).threatIds).toEqual(["t2", "t1"]);
    expect(evidenceFormReset(fullDraft(), new Set()).threatIds).toEqual([]);
  });

  it("passes every linked control id through unchanged", () => {
    expect(evidenceFormPayload(fullDraft()).controlIds).toEqual(["c1", "c2"]);
  });

  it("carries title, type, outcome, tool, artifact fields and notes through unchanged", () => {
    const payload = evidenceFormPayload(fullDraft());
    expect(payload.title).toBe("TLS suite");
    expect(payload.testedBuild).toBe("release 2");
    expect(payload.type).toBe("integration");
    expect(payload.outcome).toBe("passed");
    expect(payload.tool).toBe("pytest");
    expect(payload.artifactUri).toBe("artifact://ci/run-1");
    expect(payload.artifactHash).toBe("sha256:abc");
    expect(payload.notes).toBe("n");
  });
});

describe("evidenceFormReset", () => {
  it("clears title, tool, artifact fields, linked component/vulnerability and notes", () => {
    const reset = evidenceFormReset(fullDraft(), new Set());
    expect(reset.title).toBe("");
    expect(reset.testedBuild).toBe("");
    expect(reset.tool).toBe("");
    expect(reset.artifactUri).toBe("");
    expect(reset.artifactHash).toBe("");
    expect(reset.componentId).toBe("");
    expect(reset.vulnerabilityId).toBe("");
    expect(reset.notes).toBe("");
  });

  it("keeps type and executedAt and clears the previous outcome", () => {
    const reset = evidenceFormReset(fullDraft(), new Set());
    expect(reset.type).toBe("integration");
    expect(reset.outcome).toBe("");
    expect(reset.executedAt).toBe("2026-03-04T09:30");
  });

  it("keeps only the locked control ids and drops every other one", () => {
    expect(evidenceFormReset(fullDraft({ controlIds: ["c1", "c2", "c3"] }), new Set(["c2"])).controlIds).toEqual(["c2"]);
  });

  it("keeps no controls at all when nothing is locked", () => {
    expect(evidenceFormReset(fullDraft(), new Set()).controlIds).toEqual([]);
  });
});

describe("localDateTimeValue", () => {
  it("formats a fixed local Date as YYYY-MM-DDTHH:mm", () => {
    expect(localDateTimeValue(new Date(2026, 8, 8, 3, 5))).toBe("2026-09-08T03:05");
  });

  it("zero-pads a single-digit month, day, hour and minute", () => {
    expect(localDateTimeValue(new Date(2026, 0, 2, 4, 7))).toBe("2026-01-02T04:07");
  });
});

describe("EVIDENCE_SEALED_TOAST", () => {
  it("is the exact string the component toasts on a successful seal", () => {
    expect(EVIDENCE_SEALED_TOAST).toBe("Test evidence sealed");
  });
});
