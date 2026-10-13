import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeProject } from "../lib/__fixtures__/project";
import { reportFingerprint, reportReadiness } from "../lib/reporting";
import type { Project } from "../lib/types";
import { Reports } from "./Reports";

const holder = vi.hoisted(() => ({ project: null as Project | null }));
vi.mock("../lib/store", () => ({
  useApp: () => ({ current: holder.project, feasibilityMethod: "max", mutateProject: () => {}, setView: () => {}, toast: () => {} }),
}));

beforeEach(() => { holder.project = makeProject({ items: [] }); });

describe("Reports review workflow", () => {
  it("has one export entry point and keeps narrative tools outside the main toolbar", () => {
    const markup = renderToStaticMarkup(<Reports />);
    const toolbar = markup.slice(markup.indexOf('class="report-studio-actions"'), markup.indexOf('class="report-studio-workbench"'));
    expect(toolbar.match(/<button/g)).toHaveLength(1);
    expect(toolbar).toContain("Export report");
    expect(toolbar).not.toContain("Draft narrative");
    expect(markup).toMatch(/<details[^>]*class="report-inspector-section report-narrative-review"/);
  });

  it("shows blocking publication checks before claims and keeps passed checks expandable", () => {
    const markup = renderToStaticMarkup(<Reports />);
    const checks = markup.indexOf('aria-label="Publication checks"');
    const claims = markup.indexOf("Report claims");
    expect(checks).toBeGreaterThan(-1);
    expect(checks).toBeLessThan(claims);
    const passed = markup.match(/<details[^>]*class="report-passed-checks"[^>]*>/)?.[0];
    expect(passed).toBeDefined();
    expect(passed).not.toMatch(/\sopen(?:=|\s|>)/);
    expect(markup).toContain(`${reportReadiness(holder.project!, "max").blockers} blocking checks`);
  });

  it("retains each blocking explanation in a named inspection action", () => {
    const markup = renderToStaticMarkup(<Reports />);
    for (const check of reportReadiness(holder.project!, "max").checks.filter((entry) => entry.state === "blocking")) {
      expect(markup).toContain(check.detail);
      expect(markup).toContain(`aria-label="${check.id === "review-assignment" ? "Assign reviewer" : `Inspect ${check.label}`}"`);
    }
  });

  it("displays a stale approved baseline as Draft in the sidebar too", () => {
    const project = holder.project!;
    project.reportStudio = { audience: "engineering", status: "approved", revision: 1, templateId: "tara-professional-assessment", templateVersion: "1.0.0", baselineFingerprint: reportFingerprint(project, "max") };
    project.description += " changed";
    const markup = renderToStaticMarkup(<Reports />);
    const sidebar = markup.slice(markup.indexOf('aria-label="Report structure and readiness"'), markup.indexOf("</aside>"));
    expect(sidebar).toContain(">Draft</span>");
    expect(sidebar).not.toContain(">Approved</span>");
    expect(markup).toContain("Create next revision");
  });
});
