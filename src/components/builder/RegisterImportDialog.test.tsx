import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import { AppProvider } from "../../lib/store";
import { RegisterImportDialog } from "./RegisterImportDialog";
import { makeItem, makeAsset, makeThreat, makeProject } from "../../lib/__fixtures__/project";
import type { WorkbookSheet } from "../../lib/xlsx-reader";
import type { Project } from "../../lib/types";

const project: Project = makeProject({ items: [makeItem({ name: "Existing item", assets: [makeAsset({ name: "Existing asset", threatScenarios: [makeThreat({ title: "Existing threat" })] })] })] });
const grid = [
  ["Item", "Asset", "Threat", "Attack path", "Initial risk"],
  ["Vehicle", "Gateway", "Firmware tamper", "Spoof CAN", 4],
  ["Existing item", "Existing asset", "Existing threat", "", ""],
];

function render(sheets: WorkbookSheet[] = [{ name: "Register", grid }]) {
  return renderToStaticMarkup(
    <AppProvider>
      <RegisterImportDialog fileName="register.xlsx" sheets={sheets} project={project} onClose={() => {}} onImported={() => {}} />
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

  it("previews the only register after a cover sheet", () => {
    const markup = render([{ name: "Instructions", grid: [["Read me"]] }, { name: "Working copy", grid }]);
    expect(markup).toContain("Worksheet");
    expect(markup).toContain("Working copy");
    expect(markup).toContain("Import 1 new row");
  });

  it("waits for a choice when both the current and previous sheets contain register headers", () => {
    const markup = render([{ name: "Previous review", grid }, { name: "Current review", grid }]);
    expect(markup).toContain("Choose a worksheet");
    expect(markup).toContain("Previous review");
    expect(markup).toContain("Current review");
    expect(markup).not.toContain("Import 1 new row");
  });

  it("warns when the file carries refused columns", () => {
    expect(render()).toContain("computes risk from recorded evidence");
  });

  it("renders the error state for an unparseable grid without a footer import button", () => {
    const markup = renderToStaticMarkup(
      <AppProvider>
        <RegisterImportDialog fileName="odd.csv" sheets={[{ name: "odd.csv", grid: [["Item", "Asset"], ["A", "B"]] }]} project={project} onClose={() => {}} onImported={() => {}} />
      </AppProvider>,
    );
    expect(markup).toContain("no threat column");
    expect(markup).not.toMatch(/Import \d+ rows?/);
    expect(markup).toContain(">Close</button>");
  });
});
