import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ProjectReadiness, ReadinessStep } from "../../lib/types";
import { BOUNDARY_EXAMPLES, buildGuidedJourney } from "../../lib/guided-experience";
import { FirstRunChecklist, GoFurtherPanel, GuidedStageBanner } from "./GuidedJourney";

const STEP_IDS: readonly ReadinessStep["id"][] = [
  "scope",
  "assets",
  "damage",
  "threats",
  "paths",
  "treatment",
  "treatmentDecision",
];

function secondStageJourney() {
  const readiness: ProjectReadiness = {
    score: 20,
    nextAction: "Add assets",
    openTreatmentCount: 0,
    steps: STEP_IDS.map((id) => ({
      id,
      label: id,
      detail: id === "assets" ? "Add at least one asset to the boundary." : `${id} detail`,
      progress: id === "scope" ? 1 : 0,
      complete: id === "scope",
    })),
  };
  return buildGuidedJourney(readiness);
}

describe("FirstRunChecklist", () => {
  it("shows the first three fundamentals in order with only the first step current", () => {
    const markup = renderToStaticMarkup(
      <FirstRunChecklist
        selectedExampleId={null}
        onDefineBoundary={() => {}}
        onSelectExample={() => {}}
        onBrowseExamples={() => {}}
      />,
    );
    const questions = ["What are you assessing?", "What needs protection?", "What harm could occur?"];
    const positions = questions.map((question) => markup.indexOf(question));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(markup.match(/aria-current="step"/g) ?? []).toHaveLength(1);
    expect(markup.match(/>Next</g) ?? []).toHaveLength(2);
  });

  it("keeps Define system boundary as the only primary action", () => {
    const markup = renderToStaticMarkup(
      <FirstRunChecklist
        selectedExampleId={null}
        onDefineBoundary={() => {}}
        onSelectExample={() => {}}
        onBrowseExamples={() => {}}
      />,
    );
    expect(markup.match(/btn-primary/g) ?? []).toHaveLength(1);
    const primaryAt = markup.indexOf("btn-primary");
    expect(markup.slice(primaryAt, markup.indexOf("</button>", primaryAt))).toContain("Define system boundary");
    expect(markup).toContain("Browse examples");
    const browseAt = markup.indexOf("Browse examples");
    expect(markup.slice(markup.lastIndexOf("<button", browseAt), browseAt)).toContain("btn-subtle");
  });

  it("offers three non-saving boundary examples with accessible pressed state", () => {
    const markup = renderToStaticMarkup(
      <FirstRunChecklist
        selectedExampleId="gateway-or-ecu"
        onDefineBoundary={() => {}}
        onSelectExample={() => {}}
        onBrowseExamples={() => {}}
      />,
    );
    expect(BOUNDARY_EXAMPLES.map((example) => example.label)).toEqual([
      "Whole vehicle",
      "Gateway or ECU",
      "Connected service",
    ]);
    expect(markup).toContain("Whole vehicle");
    expect(markup).toContain("Gateway or ECU");
    expect(markup).toContain("Connected service");
    expect(markup.match(/aria-pressed="true"/g) ?? []).toHaveLength(1);
    expect(markup.match(/aria-pressed="false"/g) ?? []).toHaveLength(2);
  });
});

describe("GuidedStageBanner", () => {
  it("can focus treatment without claiming unfinished earlier stages are complete", () => {
    const markup = renderToStaticMarkup(<GuidedStageBanner journey={secondStageJourney()} focusedStage="treatment" />);
    expect(markup).toContain("What will you do about it?");
    expect(markup).toContain("Step 5 of 5");
    expect(markup).not.toContain("Add at least one asset to the boundary.");
    expect(markup.match(/guided-stage-complete/g)).toHaveLength(1);
    expect(markup.match(/aria-current="step"/g)).toHaveLength(1);
  });

  it("shows the active question, professional term, readiness detail, and step number", () => {
    const markup = renderToStaticMarkup(<GuidedStageBanner journey={secondStageJourney()} />);
    expect(markup).toContain("What needs protection?");
    expect(markup).toContain("Assets");
    expect(markup).toContain("Add at least one asset to the boundary.");
    expect(markup).toContain("Step 2 of 5");
  });

  it("renders all five stages with textual status and one current-step semantic", () => {
    const markup = renderToStaticMarkup(<GuidedStageBanner journey={secondStageJourney()} />);
    for (const label of ["Boundary", "Assets", "Harm", "Attack", "Treatment"]) expect(markup).toContain(label);
    expect(markup.match(/aria-current="step"/g) ?? []).toHaveLength(1);
    expect(markup).toContain("Complete");
    expect(markup).toContain("Current");
    expect(markup).toContain("Upcoming");
  });
});

describe("GoFurtherPanel", () => {
  it("lists each advanced workspace as a named button with a one-line hint", () => {
    const markup = renderToStaticMarkup(<GoFurtherPanel onOpen={() => {}} />);
    expect(markup).toContain("Go further");
    for (const label of ["TARA Canvas", "Functional safety", "Assurance case", "Governance", "Product assurance"]) {
      expect(markup).toContain(`aria-label="Open ${label}:`);
    }
    expect(markup).toContain("Draw data flows and derive threats.");
  });
});
