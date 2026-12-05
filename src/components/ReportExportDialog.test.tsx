import React, { Children, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReportExportDialog, type ReportExportFormat } from "./ReportExportDialog";
import { Button } from "./ui";

function exportButtons(node: ReactNode): { children: ReactNode; onClick: () => void; disabled?: boolean }[] {
  if (!isValidElement(node)) return [];
  const props = node.props as { children?: ReactNode; onClick?: () => void; disabled?: boolean };
  if (node.type === Button && props.onClick) return [props as ReturnType<typeof exportButtons>[number]];
  return Children.toArray(props.children).flatMap(exportButtons);
}

describe("ReportExportDialog", () => {
  it("dispatches the format the engineer selected without exporting on open", () => {
    const selected: ReportExportFormat[] = [];
    const tree = ReportExportDialog({ open: true, busy: false, status: "Draft", onClose: () => {}, onExport: (format) => selected.push(format) });
    expect(selected).toEqual([]);
    const buttons = exportButtons(tree);
    const choices: [string, ReportExportFormat][] = [
      ["Word (.docx)", "docx"],
      ["Print / Save PDF", "pdf"],
      ["Markdown (.md)", "markdown"],
      ["Export project package (.json)", "json"],
      ["ReqIF 1.2 (.reqif)", "reqif"],
      ["Jira issues (.csv)", "jira"],
    ];
    for (const [label, format] of choices) {
      const choice = buttons.find((button) => button.children === label);
      expect(choice).toBeDefined();
      choice!.onClick();
      expect(selected[selected.length - 1]).toBe(format);
    }
  });

  it("disables all export choices while a file export is in progress", () => {
    const tree = ReportExportDialog({ open: true, busy: true, status: "Draft", onClose: () => {}, onExport: () => {} });
    const buttons = exportButtons(tree);
    expect(buttons).toHaveLength(6);
    expect(buttons.every((button) => button.disabled)).toBe(true);
  });

  it("identifies the effective publication status and discloses the full project package separately", () => {
    const markup = renderToStaticMarkup(<ReportExportDialog open busy={false} status="Draft" onClose={() => {}} onExport={() => {}} />);
    expect(markup).toContain("Current report: Draft.");
    expect(markup).toContain("full analysis and evidence");
    const projectData = markup.match(/<details class="report-project-export"[\s\S]*?<\/details>/)?.[0];
    expect(projectData).toContain("Export project package (.json)");
    expect(projectData).not.toContain("Word (.docx)");
  });
});
