// The assurance workspace shell and the wiring of its two nav panels.
//
// This repo's vitest config runs in `environment: "node"` — no DOM — so these render
// through `renderToStaticMarkup`, the same harness four other component tests here use.
// That covers everything the *render* decides (the readiness pill's label, the row ids
// the scroll-into-view effect targets) and nothing an effect does. The pending-selection
// hand-off between the two panels is an effect-ordering problem: its decision function is
// unit-pinned in lib/assurance.test.ts, the panels' use of it is guarded at source level
// at the bottom of this file, and the end-to-end behaviour was verified in a real browser
// (see fix-batch-c-report.md).
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Assurance } from "./Assurance";
import { goalRowDomId } from "../components/assurance/goals-panel-helpers";
import { claimRowDomId } from "../components/assurance/claims-panel-helpers";
import { newClaim, newGoal } from "../lib/assurance";
import { makeAssessedScenarioItem, makeProject } from "../lib/__fixtures__/project";
import type { SearchHit } from "../lib/search";
import type { CybersecurityClaim, CybersecurityGoal, Project } from "../lib/types";
// The panels' own source text, for the source-level guards at the bottom — Vite's `?raw`
// suffix imports a module's file content as a plain string, the same technique
// Shell.test.tsx and store.test.ts already use for guards no render can express.
import goalsPanelSource from "../components/assurance/GoalsPanel.tsx?raw";
import claimsPanelSource from "../components/assurance/ClaimsPanel.tsx?raw";

// Hoisted above the imports by vitest, so the mock factory below can read it. `Assurance`
// reads exactly two members of `app` during render (`current` and `pendingSelection`);
// the panels capture `mutateProject`/`toast`/`consumePendingSelection` in handlers and
// effects a static render never runs. Everything else in store.tsx stays real — notably
// `assuranceTabForPendingSelection`, which is the goal/claim → tab decision under test.
const harness = vi.hoisted(() => ({
  project: null as Project | null,
  pendingSelection: null as SearchHit | null,
}));

vi.mock("../lib/store-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/store-context")>()),
  useApp: () => ({
    current: harness.project,
    pendingSelection: harness.pendingSelection,
    consumePendingSelection: () => null,
    mutateProject: () => {},
    toast: () => {},
    feasibilityMethod: "max" as const,
  }),
}));

function renderAssurance(project: Project, pendingSelection: SearchHit | null = null): string {
  harness.project = project;
  harness.pendingSelection = pendingSelection;
  try {
    return renderToStaticMarkup(<Assurance />);
  } finally {
    harness.project = null;
    harness.pendingSelection = null;
  }
}

/** The readiness pill in the inspector's "Publication gates" head — tone and label read
 *  off the rendered element itself, so an assertion here is about one exact node rather
 *  than about text appearing somewhere in the page (`statusLabel` is also rendered in the
 *  titlebar's readiness meta, which a whole-markup search could not tell apart). */
function readinessPill(markup: string): { tone: string; label: string } {
  const match = /<b>Publication gates<\/b><\/div><span class="pill pill-(\w+) ?">([^<]*)<\/span>/.exec(markup);
  if (!match) throw new Error("no readiness pill found in the rendered Assurance workspace");
  return { tone: match[1], label: match[2] };
}

/** Every `id` attribute rendered on an assurance nav row, in document order. */
function rowIds(markup: string): string[] {
  return [...markup.matchAll(/<button id="(assurance-(?:goal|claim)-row-[^"]+)"/g)].map((m) => m[1]);
}

const completeGoal = (statement: string, over: Partial<CybersecurityGoal> = {}) =>
  newGoal({ statement, threatScenarioIds: ["thr_1"], ...over });
const supportingClaim = (goalId: string, statement: string, over: Partial<CybersecurityClaim> = {}) =>
  newClaim({ goalId, statement, rationale: "Verified against three firmware samples.", status: "accepted", ...over });

describe("Assurance — the readiness pill over the publication-gate list", () => {
  it('reads "Not started" and renders zero readiness for an empty case', () => {
    const markup = renderAssurance(makeProject());
    expect(readinessPill(markup)).toEqual({ tone: "warn", label: "Not started" });
    expect(markup).toContain('<b class="assurance-status status-warn">Not started</b>');
    expect(markup).toContain('<div><span>Readiness</span><b>0%</b>');
  });

  it('reads "Ready" when every check passes', () => {
    const goal = completeGoal("The gateway shall reject unsigned firmware.");
    const project = makeProject({ items: [makeAssessedScenarioItem("thr_1")], assurance: { goals: [goal], claims: [supportingClaim(goal.id, "Bench testing confirms it.")] } });
    expect(readinessPill(renderAssurance(project))).toEqual({ tone: "success", label: "Ready" });
  });

  // The regression this pill had: until "goal-cal" arrived, every assurance check was
  // blocking, so `blockers === 0` implied everything passed and the hard-coded "Ready"
  // was right by construction. An advisory check makes `blockers === 0 && warnings > 0`
  // reachable — and the literal then rendered an amber-toned "Ready" directly above a
  // check list showing a warning icon, while the metric strip 30px away said otherwise.
  it('reads "Needs attention", not "Ready", while an advisory check is failing', () => {
    const goal = completeGoal("The gateway shall reject unsigned firmware.", { attackVector: "network" });
    const project = makeProject({ items: [makeAssessedScenarioItem("thr_1")], assurance: { goals: [goal], claims: [supportingClaim(goal.id, "Bench testing confirms it.")] } });
    const pill = readinessPill(renderAssurance(project));
    expect(pill).toEqual({ tone: "warn", label: "Needs attention" });
    // The pill and the titlebar's readiness meta must agree — they are the same label.
    expect(renderAssurance(project)).toContain('<b class="assurance-status status-warn">Needs attention</b>');
  });

  it("counts the blocking checks when there are any, in preference to any label", () => {
    const goal = completeGoal("The gateway shall reject unsigned firmware.");
    const project = makeProject({ items: [makeAssessedScenarioItem("thr_1")], assurance: { goals: [goal], claims: [] } });
    expect(readinessPill(renderAssurance(project))).toEqual({ tone: "danger", label: "1 blocked" });
  });

  it("pluralizes nothing — two blocking checks read as a count, not a label", () => {
    // An empty goal trips "goal-definition" and "goal-claim-coverage" at once.
    const project = makeProject({ assurance: { goals: [newGoal({ statement: "" })], claims: [] } });
    expect(readinessPill(renderAssurance(project))).toEqual({ tone: "danger", label: "2 blocked" });
  });
});

describe("Assurance nav rows — the scroll-into-view targets", () => {
  // The effect that scrolls a search-selected row into view looks the row up by
  // `getElementById(goalRowDomId(id))`. The effect and the render site are two places
  // that have to agree on one string, and no test of either alone can see the other —
  // so this reads the ids back off the rendered rows and compares them to what the
  // exported helper produces.
  it("gives every goal row the id its panel's scroll effect looks up, in list order", () => {
    const goals = ["Reject unsigned firmware", "Rate-limit diagnostics", "Authenticate CAN gateway"].map((s) => completeGoal(s));
    const project = makeProject({ assurance: { goals, claims: goals.map((g) => supportingClaim(g.id, `Claim for ${g.statement}`)) } });
    expect(rowIds(renderAssurance(project))).toEqual(goals.map((goal) => goalRowDomId(goal.id)));
  });

  it("gives every claim row the id its panel's scroll effect looks up, in list order", () => {
    const goal = completeGoal("The gateway shall reject unsigned firmware.");
    const claims = ["Bench testing", "Fuzzing campaign", "Independent review"].map((s) => supportingClaim(goal.id, s));
    const project = makeProject({ assurance: { goals: [goal], claims } });
    // A pending claim hit is also what puts the workspace on the claims tab in the first
    // place (Assurance's lazy tab initializer), so this pins that routing too.
    const markup = renderAssurance(project, { kind: "claim", id: claims[2].id, label: "Independent review", context: "", view: "assurance" });
    expect(rowIds(markup)).toEqual(claims.map((claim) => claimRowDomId(claim.id)));
  });
});

describe("assurance panels — source-level guards on the pending-selection hand-off", () => {
  // `consumePendingSelection` is read-and-*clear*: whoever calls it first wins the hit
  // and every later caller gets null. Both panels used to call it unconditionally and
  // throw away a hit of the wrong kind, which silently opened the wrong record in the
  // editor whenever a search crossed from one tab to the other. Neither panel may invoke
  // it directly again — they hand the reference to `consumeAssuranceSelection`, which
  // only calls it for a hit of that panel's own kind. Nothing a static render can see,
  // and nothing the node test environment can drive, so it is guarded at the source.
  const panels = [["GoalsPanel", goalsPanelSource], ["ClaimsPanel", claimsPanelSource]] as const;

  for (const [name, source] of panels) {
    it(`${name} never invokes the store's read-and-clear itself`, () => {
      const invocations = source.match(/\bconsumePendingSelection\s*\(/g) ?? [];
      expect(invocations).toEqual([]);
    });
  }

  it("each panel routes its pending selection through the shared guard, naming its own kind", () => {
    expect(/consumeAssuranceSelection\(\s*app\.pendingSelection\s*,\s*"goal"/.test(goalsPanelSource)).toBe(true);
    expect(/consumeAssuranceSelection\(\s*app\.pendingSelection\s*,\s*"claim"/.test(claimsPanelSource)).toBe(true);
  });
});
