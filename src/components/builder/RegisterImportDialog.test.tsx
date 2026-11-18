import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import { AppProvider } from "../../lib/store";
import { RegisterImportDialog } from "./RegisterImportDialog";
import { makeItem, makeAsset, makeThreat, makeProject } from "../../lib/__fixtures__/project";
import type { Project } from "../../lib/types";

const project: Project = makeProject({ items: [makeItem({ name: "Existing item", assets: [makeAsset({ name: "Existing asset", threatScenarios: [makeThreat({ title: "Existing threat" })] })] })] });
const grid = [
  ["Item", "Asset", "Threat", "Attack path", "Initial risk"],
  ["Vehicle", "Gateway", "Firmware tamper", "Spoof CAN", 4],
  ["Existing item", "Existing asset", "Existing threat", "", ""],
];

function render() {
  return renderToStaticMarkup(
    <AppProvider>
      <RegisterImportDialog open fileName="register.xlsx" grid={grid} project={project} onClose={() => {}} />
    </AppProvider>,
  );
}

describe("RegisterImportDialog", () => {
  it("shows the summary, per-row outcomes and the unassessed note", () => {
    const markup = render();
    expect(markup).toContain("register.xlsx");
    expect(markup).toContain("2 rows");
    expect(markup).toContain("1 matched");
    expect(markup).toContain("Creates item, asset, threat, attack path");
    expect(markup).toContain("Matches");
    expect(markup).toContain("Rate the five feasibility factors");
    expect(markup).toContain("Import 1 new row");
  });

  it("warns when the file carries refused columns", () => {
    expect(render()).toContain("computes risk from recorded evidence");
  });

  it("renders the error state for an unparseable grid without a footer import button", () => {
    const markup = renderToStaticMarkup(
      <AppProvider>
        <RegisterImportDialog open fileName="odd.csv" grid={[["Item", "Asset"], ["A", "B"]]} project={project} onClose={() => {}} />
      </AppProvider>,
    );
    expect(markup).toContain("no threat column");
    expect(markup).not.toMatch(/Import \d+ rows?/);
    expect(markup).toContain(">Close</button>");
  });
});
