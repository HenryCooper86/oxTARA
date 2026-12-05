// Static render of the readiness policy editor (renderToStaticMarkup can't click Save or
// drive a <select>, so the "changed draft" state is reached via the `initialDraft` testing
// seam), plus the pure applyReadinessPolicy/saveReadinessPolicy helpers.
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ReadinessPolicyEditor } from "./ReadinessPolicyEditor";
import { READINESS_POLICY_EDIT_LABEL, applyReadinessPolicy, saveReadinessPolicy } from "./readiness-policy-editor-helpers";
import { makeProject } from "../lib/__fixtures__/project";

vi.mock("../lib/store-context", () => ({ useApp: () => ({ mutateProject: vi.fn(), toast: vi.fn(), current: null }) }));

describe("ReadinessPolicyEditor", () => {
  it("renders the default policy with Save disabled and the caption", () => {
    const html = renderToStaticMarkup(<ReadinessPolicyEditor project={makeProject()} />);
    expect(html).toContain('aria-label="Treatment counts as done when"');
    expect(html).toMatch(/<option value="active" selected="">Any active control<\/option>/);
    expect(html).toContain("Readiness policy: Any active control");
    expect(html).not.toContain("Switching the readiness policy");
    const save = html.split("<button").find((chunk) => chunk.includes(">Save<") || chunk.includes(">Save "));
    expect(save).toContain("disabled");
  });
  it("renders the warning and an enabled Save for a changed draft, and the strict caption for a strict project", () => {
    const html = renderToStaticMarkup(<ReadinessPolicyEditor project={makeProject()} initialDraft="verified" />);
    expect(html).toContain("Switching the readiness policy demotes an approved report and can reopen treatment gaps.");
    const save = html.split("<button").find((chunk) => chunk.includes(">Save<") || chunk.includes(">Save "));
    expect(save).not.toContain("disabled");
    const strict = renderToStaticMarkup(<ReadinessPolicyEditor project={makeProject({ readinessPolicy: { treatment: "verified" } })} />);
    expect(strict).toContain("Readiness policy: A verified control with passing evidence");
  });
});

describe("applyReadinessPolicy / saveReadinessPolicy", () => {
  it("deletes the field for the default and sets a fresh copy for verified", () => {
    const project = makeProject({ readinessPolicy: { treatment: "verified" } });
    applyReadinessPolicy(project, { treatment: "active" });
    expect("readinessPolicy" in project).toBe(false);
    const policy = { treatment: "verified" as const };
    applyReadinessPolicy(project, policy);
    expect(project.readinessPolicy).toEqual(policy);
    expect(project.readinessPolicy).not.toBe(policy);
  });
  it("saves under the exact label and toasts per outcome", () => {
    const mutateProject = vi.fn((fn: (p: ReturnType<typeof makeProject>) => void) => { fn(makeProject()); });
    const toast = vi.fn();
    saveReadinessPolicy({ mutateProject, toast } as never, { treatment: "verified" });
    expect(mutateProject).toHaveBeenCalledWith(expect.any(Function), READINESS_POLICY_EDIT_LABEL);
    expect(toast).toHaveBeenCalledWith("Readiness policy updated — treatment now requires a verified control with passing evidence");
    saveReadinessPolicy({ mutateProject, toast } as never, { treatment: "active" });
    expect(toast).toHaveBeenLastCalledWith("Readiness policy reset — any active control counts as treatment");
  });
});
