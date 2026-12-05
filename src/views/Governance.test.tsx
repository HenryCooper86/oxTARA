// Role/review/baseline commit flows and the append-only error surfacing in Governance.
//
// Vitest runs in `environment: "node"` — no DOM, no event dispatch — so, like
// Assurance.test.tsx and ContinuousAssurance.test.tsx, the render itself is pinned
// through `renderToStaticMarkup`. The commit wrapper's toast behaviour is pinned by
// driving the actor-switcher `<Select>` (which a static render does emit, in the header)
// through a spy on the `Select`/`Button` primitives, and by driving the same lib calls
// the view hands to `commit` (`addGovernanceMember` / `createGovernanceReview` /
// `createProjectBaseline` / `selectGovernanceActor`) against a real governed project.
// The member/review/baseline flows that live on other tabs or start disabled are guarded
// at source level at the bottom, the repo's established pattern for DOM-only wires.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import {
  addGovernanceMember,
  createGovernanceReview,
  createProjectBaseline,
  ensureProjectGovernance,
  selectGovernanceActor,
} from "../lib/governance";
import { newProject } from "../lib/engine";
import type { Project } from "../lib/types";
import type * as store from "../lib/store-context";
import type * as ui from "../components/ui";
import viewSource from "./Governance.tsx?raw";
import { Governance } from "./Governance";

const harness = vi.hoisted(() => ({
  project: null as Project | null,
  commitGovernance: vi.fn(),
  toast: vi.fn(),
}));

// The renderer emits the header `<Select>` (actor switcher) and every tab's buttons; a
// node render cannot dispatch events, so these spies capture the exact handlers the view
// attaches, which the tests below then invoke directly.
const uiHarness = vi.hoisted(() => ({
  selects: [] as { ariaLabel?: string; value?: string; disabled?: boolean; onChange?: (e: { target: { value: string } }) => void }[],
  buttons: [] as { label: string; disabled?: boolean; onClick?: () => void }[],
}));

vi.mock("../lib/store-context", async (importOriginal) => ({
  ...(await importOriginal<typeof store>()),
  useApp: () => ({
    current: harness.project,
    settings: { providers: [] },
    pendingSelection: null,
    consumePendingSelection: () => null,
    commitContinuousAssurance: () => true,
    commitGovernance: harness.commitGovernance,
    setView: () => {},
    toast: harness.toast,
    feasibilityMethod: "max" as const,
  }),
}));

vi.mock("../components/ui", async (importOriginal) => {
  const actual = await importOriginal<typeof ui>();
  return {
    ...actual,
    Select: ((props: {
      value?: string;
      options?: { value: string; label: string }[];
      onChange?: (e: { target: { value: string } }) => void;
      disabled?: boolean;
      "aria-label"?: string;
    }) => {
      uiHarness.selects.push({ ariaLabel: props["aria-label"], value: props.value, disabled: props.disabled, onChange: props.onChange });
      return (
        <select data-testid="select" data-aria-label={props["aria-label"] ?? undefined} disabled={props.disabled === true ? true : undefined} value={props.value ?? ""}>
          {(props.options ?? []).map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
      );
    }) as typeof actual.Select,
    Button: ((props: {
      children?: ReactNode;
      disabled?: boolean;
      onClick?: () => void;
      variant?: string;
      size?: string;
      icon?: ReactNode;
    }) => {
      const label = typeof props.children === "string" ? props.children : "";
      uiHarness.buttons.push({ label, disabled: props.disabled, onClick: props.onClick });
      return (
        <button data-testid="button" disabled={props.disabled === true ? true : undefined} onClick={props.onClick}>
          {props.children}
        </button>
      );
    }) as typeof actual.Button,
  };
});

const T0 = "2026-08-25T10:00:00.000Z";

function governedProject(): Project {
  // "owner" holds manageMembers/manageReviews/createBaselines and can approve; "reviewer"
  // holds reviewWork only, so it is a valid reviewer but cannot manage members, create
  // reviews, or seal baselines.
  let project = ensureProjectGovernance(newProject({ id: "project-1", name: "Gateway" }), T0, "gaudit-genesis");
  project = addGovernanceMember(project, { name: "Ava Owner", role: "owner" }, undefined, T0, "owner", "gaudit-owner");
  project = addGovernanceMember(project, { name: "Rey Reviewer", role: "reviewer" }, "owner", T0, "reviewer-1", "gaudit-reviewer");
  return project;
}

function renderView(project: Project): string {
  harness.project = project;
  uiHarness.selects.length = 0;
  uiHarness.buttons.length = 0;
  try {
    return renderToStaticMarkup(<Governance />);
  } finally {
    harness.project = null;
  }
}

function actorSelect(): { onChange?: (e: { target: { value: string } }) => void } | undefined {
  return uiHarness.selects.find((select) => select.ariaLabel === "Active governance identity");
}

function roleSelects() {
  return uiHarness.selects.filter((select) => select.ariaLabel?.startsWith("Role for "));
}

beforeEach(() => {
  harness.commitGovernance.mockReset();
  harness.toast.mockReset();
});

describe("Governance render — the header and permission gating", () => {
  it("renders the title and an actor switcher once governance members exist", () => {
    const markup = renderView(governedProject());
    expect(markup).toContain("Governance &amp; Reviews");
    expect(actorSelect()).toBeDefined();
  });

  it("disables member role controls for an active role without manageMembers", () => {
    const reviewerActive = selectGovernanceActor(governedProject(), "reviewer-1");
    renderView(reviewerActive);
    expect(roleSelects()).toHaveLength(2);
    for (const select of roleSelects()) expect(select.disabled).toBe(true);
    const deactivates = uiHarness.buttons.filter((button) => button.label === "Deactivate");
    expect(deactivates).toHaveLength(2);
    for (const button of deactivates) expect(button.disabled).toBe(true);
  });
});

describe("Governance actor switch — commits and toasts", () => {
  it("switches the active identity through commitGovernance and toasts success", () => {
    const project = governedProject();
    renderView(project);
    actorSelect()!.onChange!({ target: { value: "reviewer-1" } });

    expect(harness.commitGovernance).toHaveBeenCalledTimes(1);
    const change = harness.commitGovernance.mock.calls[0][0] as (current: Project) => Project;
    expect(change(project).governance!.activeMemberId).toBe("reviewer-1");
    expect(harness.toast).toHaveBeenCalledWith("Active governance identity changed", "success");
  });

  it("surfaces an append-only assertion throw as an error toast, not a success toast", () => {
    harness.commitGovernance.mockImplementation(() => {
      throw new Error("Existing immutable audit entries cannot be changed.");
    });
    renderView(governedProject());
    actorSelect()!.onChange!({ target: { value: "reviewer-1" } });

    expect(harness.toast).toHaveBeenCalledWith("Existing immutable audit entries cannot be changed.", "error");
    expect(harness.toast).not.toHaveBeenCalledWith("Active governance identity changed", "success");
  });
});

describe("governance commit flows — the lib calls the view hands to commit", () => {
  it("adds a member and appends a member.added audit entry", () => {
    const next = addGovernanceMember(governedProject(), { name: "Mia Manager", role: "manager" }, "owner");
    expect(next.governance!.members).toHaveLength(3);
    expect(next.governance!.members[2]).toMatchObject({ name: "Mia Manager", role: "manager" });
    expect(next.governance!.auditLog[next.governance!.auditLog.length - 1]).toMatchObject({ action: "member.added" });
  });

  it("creates a review with independent reviewer and approver, appending review.created", () => {
    const next = createGovernanceReview(governedProject(), {
      title: "Release readiness review",
      scope: "project",
      reviewerId: "reviewer-1",
      approverId: "owner",
    }, "owner");
    expect(next.governance!.reviews).toHaveLength(1);
    expect(next.governance!.reviews[0]).toMatchObject({ title: "Release readiness review", status: "open" });
    expect(next.governance!.auditLog[next.governance!.auditLog.length - 1]).toMatchObject({ action: "review.created" });
  });

  it("seals a baseline and appends a baseline.created audit entry", () => {
    const next = createProjectBaseline(governedProject(), { name: "Design freeze R1", note: "Release decision" }, "owner");
    expect(next.governance!.baselines).toHaveLength(1);
    expect(next.governance!.baselines[0]).toMatchObject({ name: "Design freeze R1" });
    expect(next.governance!.auditLog[next.governance!.auditLog.length - 1]).toMatchObject({ action: "baseline.created" });
  });
});

describe("Governance commit wiring — source-level guards", () => {
  it("routes member add, review assign, baseline seal and actor switch through commit, surfacing errors", () => {
    expect(viewSource).toContain("app.commitGovernance(change);");
    expect(viewSource).toContain('app.toast(error instanceof Error ? error.message : String(error), "error");');
    expect(viewSource).toContain("selectGovernanceActor(current, event.target.value)");
    expect(viewSource).toContain('"Governance member added"');
    expect(viewSource).toContain('"Review assigned"');
    expect(viewSource).toContain('"Immutable baseline sealed"');
  });
});
