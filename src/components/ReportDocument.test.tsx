// Renders the real ReportDocument to static markup (react-dom/server, no DOM needed) so
// the assertions below are about what an OEM reviewer actually reads on the report sheet,
// not about a helper the component might or might not call.
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ReportDocument } from "./ReportDocument";
import { priorityRisks, reportReadiness, reportStudioState } from "../lib/reporting";
import { newClaim, newGoal } from "../lib/assurance";
import { FEAS, IMPACT, LENIENT_RISK_MODEL, STRICT_RISK_MODEL, makeAsset, makeAttackPath, makeControl, makeControlLink, makeDamage, makeItem, makeProject, makeThreat, sealTestEvidence } from "../lib/__fixtures__/project";
import { withRecordRefs } from "../lib/record-refs";
import type { Control, Project } from "../lib/types";
import { functionalSafetyState, newHazardousEvent, safetyFingerprint } from "../lib/safety";
import type { FunctionalSafetyState, HaraClassification } from "../lib/types";

function renderReport(project: Project): string {
  // Only the "audit" edition renders section 07 (the assurance case), which is where the
  // claim rows live.
  const studio = { ...reportStudioState(project), audience: "audit" as const };
  return renderToStaticMarkup(
    <ReportDocument
      project={project}
      method="max"
      studio={studio}
      readiness={reportReadiness(project, "max")}
      risks={priorityRisks(project, "max")}
      narrative="Deterministic narrative for the test."
      narrativeAccepted={false}
      selectedClaimId=""
      onSelectClaim={() => {}}
    />,
  );
}

it("reports passed publication checks as a count without counting advisory notes as passes", () => {
  const project = makeProject();
  const readiness = reportReadiness(project, "max");
  expect(readiness.warnings).toBeGreaterThan(0);
  expect(renderReport(project)).toContain(`<b>${readiness.passed}/${readiness.checks.length}</b><span>publication checks passed</span>`);
});

it("keeps rated critical and high scenarios in the executive table alongside known risks from unfinished assessments", () => {
  const threats = [
    ...Array.from({ length: 6 }, (_, i) => makeThreat({ id: `draft-${i}`, title: `Draft ${i}`, attackPaths: [] })),
    makeThreat({ id: "critical", title: "Critical release", attackPaths: [makeAttackPath({ feasibility: FEAS(5) })] }),
    makeThreat({ id: "high", title: "High release", attackPaths: [makeAttackPath({ feasibility: FEAS(4) })] }),
    makeThreat({ id: "partial", title: "Partial release", attackPaths: [makeAttackPath({ feasibility: FEAS(5) }),
      makeAttackPath({ feasibility: { ...FEAS(1), equipment: null } })] }),
  ];
  const project = makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: threats, damageScenarios: [makeDamage({ impact: IMPACT(4) })] })] })] });
  const html = renderToStaticMarkup(<ReportDocument project={project} method="max" studio={{ ...reportStudioState(project), audience: "executive" }}
    readiness={reportReadiness(project, "max")} risks={priorityRisks(project, "max")} narrative="" narrativeAccepted={false} selectedClaimId="" onSelectClaim={() => {}} />);
  const table = html.split('class="report-risk-table"')[1].split("</table>")[0];
  expect(Array.from(table.matchAll(/<td><b>([^<]+)<\/b>/g), match => match[1])).toEqual(["Critical release", "High release", "Partial release", "Draft 0", "Draft 1"]);
  expect(table).toContain("Needs assessment");
  expect(html).toContain("Showing 5 of 9 scenarios");
  expect(html).toContain("Outstanding assessments");
});

function renderEngineering(project: Project): string {
  const studio = { ...reportStudioState(project), audience: "engineering" as const };
  return renderToStaticMarkup(
    <ReportDocument
      project={project}
      method="max"
      studio={studio}
      readiness={reportReadiness(project, "max")}
      risks={priorityRisks(project, "max")}
      narrative="Deterministic narrative for the test."
      narrativeAccepted={false}
      selectedClaimId=""
      onSelectClaim={() => {}}
    />,
  );
}

function occurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

/** One asset carrying one high-risk attack path, plus the three claim link states. */
function projectWithClaimLinkStates(): Project {
  const project = makeProject({
    items: [makeItem({
      assets: [makeAsset({
        name: "Central Gateway",
        damageScenarios: [makeDamage({ impact: IMPACT(4) })],
        threatScenarios: [makeThreat({
          title: "Firmware tampering",
          attackPaths: [makeAttackPath({ feasibility: FEAS(5) })],
        })],
      })],
    })],
  });
  const threatId = project.items[0].assets[0].threatScenarios[0].id;
  const goal = newGoal({ statement: "The gateway shall reject unsigned firmware.", threatScenarioIds: [threatId] });
  project.assurance = {
    goals: [goal],
    claims: [
      newClaim({ statement: "Linked claim", goalId: goal.id, rationale: "Bench tested." }),
      // The goal this one points at is not in `goals` — exactly the state left behind when
      // an engineer deletes a cybersecurity goal that claims still reference.
      newClaim({ statement: "Orphaned claim", goalId: "goal_deleted_by_an_engineer", rationale: "Bench tested." }),
      newClaim({ statement: "Unlinked claim", rationale: "Bench tested." }),
    ],
  };
  return project;
}

describe("ReportDocument — cybersecurity claim goal links", () => {
  it("names the goal a claim supports when the link resolves", () => {
    expect(renderReport(projectWithClaimLinkStates()))
      .toContain("Linked goal · The gateway shall reject unsigned firmware.");
  });

  it("reports a claim with no goalId as never linked", () => {
    const html = renderReport(projectWithClaimLinkStates());
    expect(occurrences(html, "No linked goal")).toBe(1);
  });

  it("reports a claim whose goal was deleted as a severed link, not as never linked", () => {
    const html = renderReport(projectWithClaimLinkStates());
    // The orphan must produce its own label...
    expect(html).toContain("Missing goal (deleted) · goal_deleted_by_an_engineer");
    // ...and must NOT be absorbed into the "never linked" wording, which is the defect:
    // three claims, exactly one of which never had a goal.
    expect(occurrences(html, "No linked goal")).toBe(1);
  });

  it("gives the severed claim a different label from the unlinked one", () => {
    // The rendering-level statement of the invariant: the two states must be
    // distinguishable on the sheet. Both claims carry identical text apart from the
    // goal link, so any label that treats them the same collapses these two rows.
    const html = renderReport(projectWithClaimLinkStates());
    const orphanRow = html.slice(html.indexOf("Orphaned claim"), html.indexOf("Unlinked claim"));
    const unlinkedRow = html.slice(html.indexOf("Unlinked claim"));
    const label = (row: string) => row.slice(row.indexOf("<small"), row.indexOf("</small>"));
    expect(label(orphanRow)).not.toBe(label(unlinkedRow));
    expect(label(orphanRow)).toContain("deleted");
    expect(label(unlinkedRow)).toContain("No linked goal");
  });

  it("prints current and superseded decisions under separate headings with their evidence", () => {
    const project = projectWithClaimLinkStates();
    const claim = project.assurance!.claims[0];
    claim.decidedBy = "Prospective reviewer";
    claim.decisionHistory = [{
      status: "rejected", statement: "Earlier display review", rationale: "Old workshop notes",
      decidedBy: "Previous reviewer", decidedAt: "2026-11-12T09:00:00Z", goalId: "previous-goal",
    }];
    const html = renderReport(project);
    const [current, previous] = html.split("<h3>Previous claim decisions</h3>");
    expect(current).toContain("Bench tested.");
    expect(current).toContain("Decision pending");
    expect(current).not.toContain("Prospective reviewer");
    expect(current).not.toContain("Previous reviewer");
    for (const value of [claim.id, "Earlier display review", "Old workshop notes", "Previous reviewer", "2026-11-12T09:00:00Z", "previous-goal", ">Rejected<"]) expect(previous).toContain(value);
  });

  it("still renders every claim row regardless of link state (linked, severed or never linked)", () => {
    // This fixture's "Orphaned claim" always has a deleted goal — guards the tests above
    // from passing because the claim list failed to render at all, across all three states.
    const html = renderReport(projectWithClaimLinkStates());
    for (const statement of ["Linked claim", "Orphaned claim", "Unlinked claim"]) {
      expect(occurrences(html, statement)).toBeGreaterThan(0);
    }
  });

  it("renders the claim status badge via CLAIM_STATUS_LABELS, not the raw lowercase enum value", () => {
    // Every claim in this fixture defaults to "draft" (newClaim's own default). The
    // className is deliberately still the raw `claim.status` (for CSS targeting, see
    // report.css's `.report-claim-status.accepted`/`.rejected`) -- only the visible
    // text must be the Title Case label, so this checks the element's inner text
    // specifically (">Draft<"), not just substring presence, which the className
    // attribute ("report-claim-status draft") would otherwise satisfy on its own.
    // Scoped to the claims section: the report's own workflow status (a *different*
    // "draft" -- ReportStudioState.status, unrelated to CybersecurityClaimStatus)
    // renders as raw text elsewhere on the sheet (line ~102), so an unscoped
    // ">draft<" check would false-fail against that, unrelated field.
    const html = renderReport(projectWithClaimLinkStates());
    const section = html.slice(html.indexOf("<h3>Cybersecurity claims · clause 9.5</h3>"), html.indexOf("<h3>CAL determination table"));
    expect(occurrences(section, ">Draft<")).toBe(3);
    expect(occurrences(section, ">draft<")).toBe(0);
  });
});

describe("engineering edition detail tables", () => {
  it("lists damage scenarios and attack paths with references, ratings and rationale", () => {
    const path = makeAttackPath({ title: "Debug port", feasibility: FEAS(4), feasibilityRationale: "Bench access" });
    const damage = makeDamage({ title: "Loss of routing", impact: IMPACT(3), impactRationale: "Blocks safety traffic" });
    const project = withRecordRefs(makeProject({ items: [makeItem({ assets: [makeAsset({ name: "Gateway", damageScenarios: [damage], threatScenarios: [makeThreat({ title: "Bypass", attackPaths: [path] })] })] })] }));
    const html = renderEngineering(project);
    expect(html).toContain('<code class="record-ref">DS-001</code>');
    expect(html).toContain("Blocks safety traffic");
    expect(html).toContain('<code class="record-ref">AP-001</code>');
    expect(html).toContain("Bench access");
    expect(html).toContain("report-damage-table");
    expect(html).toContain("report-path-table");
    // The threat line carries its own reference chip before the threat title.
    expect(html).toContain('<b><code class="record-ref">TS-001</code> Bypass</b>');
  });

  it("marks a missing rationale and keeps the tables out of the executive edition", () => {
    const project = withRecordRefs(makeProject({ items: [makeItem({ assets: [makeAsset({ damageScenarios: [makeDamage()], threatScenarios: [makeThreat({ attackPaths: [makeAttackPath()] })] })] })] }));
    expect(renderEngineering(project)).toContain("No rationale");
    const executive = renderToStaticMarkup(<ReportDocument project={project} method="max" studio={{ ...reportStudioState(project), audience: "executive" }} readiness={reportReadiness(project, "max")} risks={priorityRisks(project, "max")} narrative="n" narrativeAccepted={false} selectedClaimId="" onSelectClaim={() => {}} />);
    expect(executive).not.toContain("report-damage-table");
  });

  it("shows the attack path's own reference on its risk treatment table row", () => {
    // Feasibility 5 + impact 5 (IMPACT(4) => safety 4, impactValue = safety + 1) exceeds the
    // acceptable risk threshold, so treatmentDecisionRows produces exactly one row for this path.
    const path = makeAttackPath({ feasibility: FEAS(5) });
    const damage = makeDamage({ impact: IMPACT(4) });
    const project = withRecordRefs(makeProject({ items: [makeItem({ assets: [makeAsset({ damageScenarios: [damage], threatScenarios: [makeThreat({ attackPaths: [path] })] })] })] }));
    const html = renderReport(project);
    const section = html.slice(html.indexOf("Risk treatment decisions"));
    expect(section).toContain('<code class="record-ref">AP-001</code>');
  });

  it.each([renderEngineering, renderReport])("hands over the decision and its attribution, including an unrated residual, on the printed sheet", (render) => {
    const project = withRecordRefs(projectWithClaimLinkStates());
    const path = project.items[0].assets[0].threatScenarios[0].attackPaths[0];
    path.treatment = { option: "reduce", rationale: "Await the next bench run.", decidedBy: "Bench reviewer", decidedAt: "2026-11-18T03:10:00Z" };
    const html = render(project);
    const table = html.match(/<table class="report-treatment-table">[\s\S]*?<\/table>/)?.[0] ?? "";
    for (const detail of ["AP-001", "5 · Critical", "Not rated", "Reduce", "Await the next bench run.", "Bench reviewer", "2026-11-18T03:10:00Z"]) {
      expect(table).toContain(detail);
    }
    expect(occurrences(html, 'class="report-treatment-table"')).toBe(1);
  });

  it("prints incomplete decisions and missing attribution without implying a residual rating", () => {
    const project = projectWithClaimLinkStates();
    project.items[0].assets[0].threatScenarios[0].attackPaths[0].treatment = { option: "reduce", rationale: "  ", residualFeasibility: FEAS(1) };
    const html = renderEngineering(project);
    const table = html.match(/<table class="report-treatment-table">[\s\S]*?<\/table>/)?.[0] ?? "";
    for (const detail of ["Reduce", "Decision incomplete", "Decider not recorded", "Date not recorded", "Residual · Decision incomplete"]) expect(table).toContain(detail);
  });

  it("identifies missing residual results in short editions even when the initial risks are low", () => {
    const item = makeItem({ assets: [makeAsset({ damageScenarios: [makeDamage({ impact: IMPACT(0) })],
      threatScenarios: [makeThreat({ title: "Display timing", attackPaths: Array.from({ length: 6 }, (_, index) =>
        makeAttackPath({ title: `Bench ${index + 1}`, feasibility: FEAS(1), treatment: { option: "retain", rationale: "Review after calibration." } })) })],
    })] });
    const project = withRecordRefs(makeProject({ items: [item] }));
    for (const audience of ["executive", "supplier"] as const) {
      const html = renderToStaticMarkup(<ReportDocument project={project} method="max" studio={{ ...reportStudioState(project), audience }}
        readiness={reportReadiness(project, "max")} risks={priorityRisks(project, "max")} narrative="Reviewed briefing"
        narrativeAccepted selectedClaimId="" onSelectClaim={() => {}} onOpenTreatment={() => {}} />);
      expect(html).toContain("6 recorded treatment decisions have no residual risk result.");
      expect(html).toContain("report-decision-callout needs-action");
      expect(html).toContain("[AP-001] Display timing / Bench 1 · Not rated");
      expect(occurrences(html, "data-treatment-path=")).toBe(audience === "executive" ? 5 : 6);
      if (audience === "executive") expect(html).toContain("Showing 5 of 6 paths");
    }
  });

  it("keeps a rated decision and an undecided path distinct on a multi-path handoff", () => {
    const project = projectWithClaimLinkStates();
    const paths = project.items[0].assets[0].threatScenarios[0].attackPaths;
    paths[0].treatment = { option: "reduce", rationale: "Reviewed the bench run.", residualFeasibility: FEAS(1) };
    paths.push(makeAttackPath({ title: "Second path", feasibility: FEAS(5) }));
    const html = renderEngineering(withRecordRefs(project));
    const table = html.match(/<table class="report-treatment-table">[\s\S]*?<\/table>/)?.[0] ?? "";
    const rows = table.match(/<tr>[\s\S]*?<\/tr>/g) ?? [];
    const rated = rows.find((row) => row.includes("AP-001"));
    const undecided = rows.find((row) => row.includes("AP-002"));
    expect(rated).toContain("Residual · 2 · Low");
    expect(rated).toContain("Reviewed the bench run.");
    expect(undecided).toContain("Undecided");
    expect(undecided).toContain("Residual · Not rated");
  });

  it("renders an unassessed attack path as a gap instead of a false rating", () => {
    // damageScenarioId points at a record that doesn't exist on the asset, so
    // assessmentGap is non-null and attackPathRisk returns null for this path.
    const path = makeAttackPath({ damageScenarioId: "missing" });
    const project = withRecordRefs(makeProject({ items: [makeItem({ assets: [makeAsset({ threatScenarios: [makeThreat({ attackPaths: [path] })] })] })] }));
    const html = renderEngineering(project);
    expect(html).toContain('<span class="report-treatment-state gap">Needs assessment</span>');
    expect(html).toContain("<td>—</td><td>— (linked damage scenario missing)</td>");
  });

  it("prints each linked control's status and owner under the threat, engineering-only", () => {
    // Read through the registry (`project.controls` + `threat.controlLinks`) -- the
    // per-threat mitigation record this replaced is gone from the type entirely.
    const controls = [
      makeControl({ title: "Harden bootloader", status: "implemented", owner: "Platform" }),
      makeControl({ title: "Rotate keys", status: "proposed" }),
    ];
    const controlLinks = controls.map((c) => makeControlLink({ controlId: c.id }));
    const project = withRecordRefs(makeProject({ controls, items: [makeItem({ assets: [makeAsset({ threatScenarios: [makeThreat({ controlLinks })] })] })] }));
    const html = renderEngineering(project);
    expect(html).toContain("<th>Controls</th>");
    expect(html).toContain("2 controls · 1 implemented");
    expect(html).toContain("MT-001");
    expect(html).toContain("— Implemented · Platform");
    expect(html).toContain("report-mitigation-list");

    const executive = renderToStaticMarkup(
      <ReportDocument
        project={project}
        method="max"
        studio={{ ...reportStudioState(project), audience: "executive" }}
        readiness={reportReadiness(project, "max")}
        risks={priorityRisks(project, "max")}
        narrative="n"
        narrativeAccepted={false}
        selectedClaimId=""
        onSelectClaim={() => {}}
      />,
    );
    expect(executive).not.toContain("report-mitigation-list");
  });
});

/** One asset with a single threat whose one attack path is high-risk (feasibility 5,
 * impact 4 exceeds the acceptable threshold — see the existing "shows the attack
 * path's own reference..." test above), linking the given registry controls to the
 * threat -- `priorityRisks` (reporting.ts) reads the registry, not a legacy per-threat
 * field, for the coverage label this describe block checks. */
function highRiskThreatWithControls(controls: Control[]): Project {
  const path = makeAttackPath({ feasibility: FEAS(5) });
  const damage = makeDamage({ impact: IMPACT(4) });
  const controlLinks = controls.map((c) => makeControlLink({ controlId: c.id }));
  return withRecordRefs(makeProject({
    controls,
    items: [makeItem({ assets: [makeAsset({ damageScenarios: [damage], threatScenarios: [makeThreat({ attackPaths: [path], controlLinks })] })] })],
  }));
}

describe("priority-risk table mitigation coverage label", () => {
  it("labels a covered high risk as Implemented and shows the implemented count when a mitigation is implemented", () => {
    const project = highRiskThreatWithControls([
      makeControl({ status: "implemented" }),
      makeControl({ status: "proposed" }),
    ]);
    const html = renderReport(project);
    expect(html).toContain('<span class="report-treatment-state covered">Implemented</span>');
    expect(html).toContain("<small>1 implemented</small>");
  });

  it("labels a covered high risk as Proposed and omits the implemented count when no mitigation is implemented", () => {
    const project = highRiskThreatWithControls([makeControl({ status: "proposed" })]);
    const html = renderReport(project);
    expect(html).toContain('<span class="report-treatment-state covered">Proposed</span>');
    expect(html).not.toContain("implemented</small>");
  });

  it("keeps the per-threat mitigation list out of the supplier edition", () => {
    const project = highRiskThreatWithControls([makeControl({ status: "implemented", owner: "Platform" })]);
    const supplier = renderToStaticMarkup(
      <ReportDocument
        project={project}
        method="max"
        studio={{ ...reportStudioState(project), audience: "supplier" }}
        readiness={reportReadiness(project, "max")}
        risks={priorityRisks(project, "max")}
        narrative="n"
        narrativeAccepted={false}
        selectedClaimId=""
        onSelectClaim={() => {}}
      />,
    );
    expect(supplier).not.toContain("report-mitigation-list");
    // The risk-model block is always printed -- unlike the mitigation list just checked
    // above, it carries no audience gate, so it must still be present in this edition.
    expect(supplier).toContain("report-risk-model-table");
  });
});

/** One attack path rated FEAS(1) against a damage scenario rated IMPACT(4): risk 2
 * (acceptable) under the oxTARA built-in matrix, risk 5 under `STRICT_RISK_MODEL` —
 * see that fixture's own doc comment. Passing `riskModel` threads it onto the project. */
function projectWithFeas1Impact4(riskModel?: Project["riskModel"]): Project {
  const damage = makeDamage({ impact: IMPACT(4) });
  const path = makeAttackPath({ feasibility: FEAS(1), damageScenarioId: damage.id });
  return makeProject({
    ...(riskModel ? { riskModel } : {}),
    items: [makeItem({ assets: [makeAsset({ damageScenarios: [damage], threatScenarios: [makeThreat({ attackPaths: [path] })] })] })],
  });
}

describe("the project's risk model prints on the report", () => {
  it("prints the oxTARA built-in matrix summary and threshold, and keeps a risk-2 path out of the priority count", () => {
    const html = renderReport(projectWithFeas1Impact4());
    expect(html).toContain("oxTARA built-in matrix");
    expect(html).toContain("risk value &gt; 2");
    // The threat's own risk band reads risk 2 ("Low"), not risk 5 ("Critical") -- see the
    // strict-model case below for the same path rated the other way.
    expect(html).toContain('class="report-risk-band risk-2"');
    expect(html).not.toContain('class="report-risk-band risk-5"');
    expect(html).not.toContain("high or critical");
    expect(html).toContain("No scenario above the acceptable risk threshold (risk value &gt; 2)");
  });

  it("prints the custom-matrix summary, threshold and risk-model table for a strict project, counting the same path as a priority risk", () => {
    const html = renderReport(projectWithFeas1Impact4(STRICT_RISK_MODEL));
    expect(html).toContain("Custom matrix · acceptable up to none (1)");
    expect(html).toContain("risk value &gt; 1");
    // Same FEAS(1)/IMPACT(4) path as the default-model case above, now risk 5 ("Critical")
    // and counted in the decision callout -- absent from that count under the default model.
    expect(html).toContain('class="report-risk-band risk-5"');
    expect(html).not.toContain('class="report-risk-band risk-2"');
    expect(html).toContain("1 scenario above the acceptable risk threshold (risk value &gt; 1) requires treatment review");

    // The compact risk-model table: 5x5, cell text is RISK_NAMES of the matrix cell.
    const tableStart = html.indexOf('class="report-risk-model-table"');
    expect(tableStart).toBeGreaterThan(-1);
    const table = html.slice(tableStart, html.indexOf("</table>", tableStart));
    const cellTexts = [...table.matchAll(/<td[^>]*>([^<]*)<\/td>/g)].map((match) => match[1]);
    expect(cellTexts).toHaveLength(25);
    expect(cellTexts.slice(0, 5)).toEqual(["None", "Low", "Medium", "High", "Critical"]);
  });

  it("pins the table's row/column orientation -- rows are attack feasibility, columns are impact", () => {
    // `DEFAULT_RISK_MATRIX` and `STRICT_RISK_MODEL.matrix` are both symmetric, so a
    // transposed render (`model.matrix[impact][af]` instead of `model.matrix[af][impact]`)
    // would satisfy every assertion above without anyone noticing. This model breaks that
    // symmetry: rows AF 1-4 are all None, row AF 5 is all Critical -- a transposed render
    // would instead print column 5 (impact 5) as all Critical and the rest as None.
    const asymmetric: Project["riskModel"] = {
      matrix: [[1, 1, 1, 1, 1], [1, 1, 1, 1, 1], [1, 1, 1, 1, 1], [1, 1, 1, 1, 1], [5, 5, 5, 5, 5]],
      acceptableMax: 1,
    };
    const html = renderReport(makeProject({ riskModel: asymmetric }));
    const tableStart = html.indexOf('class="report-risk-model-table"');
    expect(tableStart).toBeGreaterThan(-1);
    const table = html.slice(tableStart, html.indexOf("</table>", tableStart));
    const cellTexts = [...table.matchAll(/<td[^>]*>([^<]*)<\/td>/g)].map((match) => match[1]);
    expect(cellTexts).toHaveLength(25);
    expect(cellTexts[4]).toBe("None");
    expect(cellTexts.slice(20, 25)).toEqual(["Critical", "Critical", "Critical", "Critical", "Critical"]);
  });
});

describe("the readiness policy line prints next to the risk model", () => {
  it("prints the default label for a default project and the strict label for a verified-only project", () => {
    const project = projectWithFeas1Impact4();
    expect(renderReport(project)).toContain("Readiness policy: Any active control");

    const strictProject: Project = { ...project, readinessPolicy: { treatment: "verified" } };
    expect(renderReport(strictProject)).toContain("Readiness policy: A verified control with passing evidence");
  });
});

describe("the decision-signal callout is keyed to the acceptable threshold, not a fixed high/critical band", () => {
  // The callout used to gate on a fixed `risk >= 4` ("N priority risks require treatment
  // review"), independent of the project's own model. `ACCEPTABLE_MAX_OPTIONS` goes up to 4,
  // so a project that raises its threshold to 4 makes a risk-4 scenario acceptable -- the
  // fixed band would still claim it requires treatment review.
  it("does not claim a decision is required once the project's threshold accepts the scenario's risk", () => {
    // AF 4 x impact 5 (IMPACT(4) => safety 4, impactValue 5): risk 4 under the default
    // matrix, which `LENIENT_RISK_MODEL` reuses -- and 4 is exactly its acceptableMax.
    const project = makeProject({
      riskModel: LENIENT_RISK_MODEL,
      items: [makeItem({ assets: [makeAsset({
        damageScenarios: [makeDamage({ impact: IMPACT(4) })],
        threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(4) })] })],
      })] })],
    });
    const html = renderReport(project);
    expect(html).not.toContain("requires treatment review");
    expect(html).not.toContain("require treatment review");
    expect(html).not.toContain("high or critical");
    expect(html).toContain("No scenario above the acceptable risk threshold (risk value &gt; 4)");
  });

  // AF 1 x impact 2 (IMPACT(1) => safety 1, impactValue 2): risk 1 by default (nothing to
  // report) but risk 2 under `STRICT_RISK_MODEL` -- above its acceptableMax of 1. A fixed
  // `risk >= 4` filter would never count this scenario at any threshold; the project's own
  // threshold must.
  it("counts a risk-2 threat scenario once the project's threshold makes it unacceptable", () => {
    const project = makeProject({
      riskModel: STRICT_RISK_MODEL,
      items: [makeItem({ assets: [makeAsset({
        damageScenarios: [makeDamage({ impact: IMPACT(1) })],
        threatScenarios: [makeThreat({ attackPaths: [makeAttackPath({ feasibility: FEAS(1) })] })],
      })] })],
    });
    const html = renderReport(project);
    expect(html).toContain("1 scenario above the acceptable risk threshold (risk value &gt; 1) requires treatment review");
  });
});

describe("controls appendix", () => {
  it("prints one row per registry control with its reference, title, status, owner and linked threats, engineering-only", () => {
    const linkedThreat = makeThreat({ title: "Bypass", controlLinks: [makeControlLink({ controlId: "linked" })] });
    const controls = [
      makeControl({ id: "linked", title: "Harden bootloader", status: "implemented", owner: "Platform" }),
      makeControl({ id: "unlinked", title: "Rotate keys", status: "proposed" }),
    ];
    const project = withRecordRefs(makeProject({ controls, items: [makeItem({ assets: [makeAsset({ threatScenarios: [linkedThreat] })] })] }));
    const html = renderEngineering(project);
    expect(html).toContain("report-controls-table");
    const section = html.slice(html.indexOf("report-controls-table"));
    expect(section).toContain("MT-001");
    expect(section).toContain("Harden bootloader");
    expect(section).toContain("Implemented");
    expect(section).toContain("Platform");
    expect(section).toContain("TS-001");
    expect(section).toContain("MT-002");
    expect(section).toContain("Rotate keys");
    expect(section).toContain("Proposed");
    expect(section).toContain("Unlinked");

    const executive = renderToStaticMarkup(
      <ReportDocument
        project={project}
        method="max"
        studio={{ ...reportStudioState(project), audience: "executive" }}
        readiness={reportReadiness(project, "max")}
        risks={priorityRisks(project, "max")}
        narrative="n"
        narrativeAccepted={false}
        selectedClaimId=""
        onSelectClaim={() => {}}
      />,
    );
    expect(executive).not.toContain("report-controls-table");

    const supplier = renderToStaticMarkup(
      <ReportDocument
        project={project}
        method="max"
        studio={{ ...reportStudioState(project), audience: "supplier" }}
        readiness={reportReadiness(project, "max")}
        risks={priorityRisks(project, "max")}
        narrative="n"
        narrativeAccepted={false}
        selectedClaimId=""
        onSelectClaim={() => {}}
      />,
    );
    expect(supplier).not.toContain("report-controls-table");
  });

  it("omits the appendix entirely when the project has no controls", () => {
    const project = withRecordRefs(makeProject());
    const html = renderEngineering(project);
    expect(html).not.toContain("report-controls-table");
  });

  it("adds an Evidence column showing the control's count and latest outcome, and a dash without evidence", () => {
    const controls = [
      makeControl({ id: "evidenced", title: "Harden bootloader", status: "implemented" }),
      makeControl({ id: "bare", title: "Rotate keys", status: "proposed" }),
    ];
    const project = withRecordRefs(makeProject({ controls }));
    // Cast: only the field the appendix's `controlEvidenceSummary` call reads
    // (`testEvidence`) is filled in, same seam `reporting.test.ts`'s evidence fixtures use.
    project.continuousAssurance = {
      ...(project.continuousAssurance ?? ({} as never)),
      testEvidence: [sealTestEvidence({
        id: "e1", title: "Boot test", notes: "Prototype bench only.", type: "integration", outcome: "passed", executedAt: "2026-01-01T00:00:00.000Z",
        recordedAt: "2026-01-01T00:00:00.000Z", recordedBy: "owner", componentIds: [], vulnerabilityIds: [], threatIds: [],
        controlIds: ["evidenced"],
      })],
    } as Project["continuousAssurance"];
    const html = renderEngineering(project);
    expect(html).toContain("report-controls-table");
    const section = html.slice(html.indexOf("report-controls-table"));
    expect(section).toContain("<th>Evidence</th>");
    expect(section).toContain("1 · Passed");
    expect(section).toContain("Boot test");
    expect(section).toContain("Prototype bench only.");
    expect(section).toContain(">—<");
  });
});

describe("HARA hazardous events — unselected ratings on the report sheet", () => {
  /** A project whose single item carries one hazardous event built by the real factory. */
  function projectWithEvent(classification?: HaraClassification, functionalSafety: Partial<FunctionalSafetyState> = {}): Project {
    const project = makeProject();
    project.functionalSafety = {
      ...functionalSafetyState(project),
      ...functionalSafety,
      hazardousEvents: [newHazardousEvent({
        id: "hev-1",
        itemId: project.items[0].id,
        title: "Junction crossing brake loss",
        classification,
      })],
    };
    return project;
  }

  it("prints — for unselected ratings, Not rated for the ASIL and Assessment required for the goal", () => {
    // No classification supplied: the event carries null S/E/C and only the internal
    // QM placeholder. None of that may read on the sheet as a made classification.
    const markup = renderEngineering(projectWithEvent());
    expect(markup).toContain("S— · E— · C—");
    expect(markup).toContain(">Not rated<");
    expect(markup).toContain("Assessment required");
    expect(markup).not.toContain(">QM<");
    expect(markup).not.toContain("S0");
  });

  it("prints explicit zero ratings as the legitimate inputs they are, with the QM they determine", () => {
    const markup = renderEngineering(projectWithEvent({
      severity: 0,
      exposure: 0,
      controllability: 0,
      severityRationale: "No injuries at city speeds.",
      exposureRationale: "Very rare exposure.",
      controllabilityRationale: "Fully controllable by the driver.",
      calculatedAsil: "QM",
      source: "engineer",
      decision: { status: "pending" },
    }));
    expect(markup).toContain("S0 · E0 · C0");
    expect(markup).toContain(">QM<");
    expect(markup).toContain("Not required");
    expect(markup).not.toContain("Not rated");
  });

  it("demotes an approved functional-safety baseline whose content no longer matches it", () => {
    const project = projectWithEvent(undefined, { status: "approved", revision: 2, baselineFingerprint: "fp-of-older-content" });
    const markup = renderEngineering(project);
    expect(markup).toContain("draft — analysis changed since the approved baseline");
    expect(markup).not.toContain("revision R2 is approved");

    // Re-baseline the same content and the approval reads as current again.
    project.functionalSafety!.baselineFingerprint = safetyFingerprint(project);
    expect(renderEngineering(project)).toContain("revision R2 is approved");
  });
});
