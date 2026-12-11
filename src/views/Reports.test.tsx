import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeProject } from "../lib/__fixtures__/project";
import {
  NARRATIVE_FRESHNESS_DETAIL,
  narrativeSourceFingerprint,
  reportFingerprint,
  reportReadiness,
  reportStudioState,
} from "../lib/reporting";
import type { Project, ReportNarrativeDraft, ReportStudioState } from "../lib/types";
import { Reports } from "./Reports";

const holder = vi.hoisted(() => ({ project: null as Project | null }));
vi.mock("../lib/store-context", () => ({
  useApp: () => ({ current: holder.project, feasibilityMethod: "max", mutateProject: () => {}, setView: () => {}, toast: () => {} }),
}));

beforeEach(() => { holder.project = makeProject({ items: [] }); });

describe("Reports review workflow", () => {
  it("puts review tasks and document control before an optional report preview", () => {
    const markup = renderToStaticMarkup(<Reports />);
    expect(markup.indexOf("Document control")).toBeLessThan(markup.indexOf('class="report-paper-stage"'));
    expect(markup).toMatch(/<details[^>]*class="report-preview"[^>]*><summary>Preview report<\/summary>/);
    expect(markup).toMatch(/<details[^>]*class="report-source-review"/);
  });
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
    const checks = markup.indexOf('id="report-whats-left-title"');
    const claims = markup.indexOf("Report claims");
    expect(checks).toBeGreaterThan(-1);
    expect(checks).toBeLessThan(claims);
    const passed = markup.match(/<details[^>]*class="report-passed-checks"[^>]*>/)?.[0];
    expect(passed).toBeDefined();
    expect(passed).not.toMatch(/\sopen(?:=|\s|>)/);
    const readiness = reportReadiness(holder.project!, "max");
    expect(markup).toContain(`${readiness.blockers} blocking checks`);
    expect(markup).toContain(`${readiness.passed} of ${readiness.checks.length} checks pass`);
    expect(markup).toContain(`Done (${readiness.passed})`);
  });

  it("retains each blocking explanation in a named inspection action", () => {
    const markup = renderToStaticMarkup(<Reports />);
    for (const check of reportReadiness(holder.project!, "max").checks.filter((entry) => entry.state === "blocking")) {
      expect(markup).toContain(check.detail);
      expect(markup).toContain(`<b>${check.id === "review-assignment" ? "Assign reviewer" : check.label}</b>`);
      expect(markup).not.toContain(`aria-label="Inspect ${check.label}"`);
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

/** A saved narrative shaped like `generateReportNarrative` writes it. */
function savedNarrative(project: Project, over: Partial<ReportNarrativeDraft> = {}): ReportNarrativeDraft {
  return {
    id: "rpt-ai-test",
    audience: "engineering",
    content: "STALE NARRATIVE TEXT accepted long ago.",
    createdAt: "2026-10-01T00:00:00.000Z",
    source: "built-in",
    provider: {
      providerId: "tara-offline",
      providerName: "oxTARA built-in intelligence",
      model: "built-in",
      protocol: "offline",
      routingMode: "manual",
      attemptedProviders: ["oxTARA built-in intelligence"],
      fallbackUsed: false,
    },
    assurance: { confidence: "high", assumptions: [], notChecked: [], evidence: [] },
    evidenceRefs: [],
    sourceFingerprint: narrativeSourceFingerprint(project, "max", "engineering"),
    decision: { status: "pending" },
    ...over,
  };
}

describe("Reports — narrative freshness in the rendered sheet", () => {
  it("prints the deterministic briefing, never a stale accepted narrative, and explains why", () => {
    const project = holder.project!;
    const narrative = savedNarrative(project, { decision: { status: "accepted", decidedAt: "2026-10-02T00:00:00.000Z" } });
    const studio: ReportStudioState = { ...reportStudioState(project), narrative };
    project.reportStudio = studio;
    // The analysis moves after acceptance — the fingerprint no longer matches.
    project.description += " changed after acceptance";
    const markup = renderToStaticMarkup(<Reports />);
    // The sheet (paper stage) prints the deterministic briefing, not the stale text...
    const sheet = markup.slice(markup.indexOf('class="report-paper-stage"'), markup.indexOf("</main>"));
    expect(sheet).toContain("The engineering assessment for Fixture project");
    expect(sheet).not.toContain("STALE NARRATIVE TEXT");
    expect(sheet).not.toContain("is-ai-reviewed");
    // ...while the inspector keeps the saved draft for traceability, marks it for
    // re-review, and says exactly what has to happen next.
    const inspectorStart = markup.indexOf("report-narrative-review");
    const inspector = markup.slice(inspectorStart, markup.indexOf('class="report-inspector-section"', inspectorStart + 10));
    expect(inspector).toContain("STALE NARRATIVE TEXT");
    expect(markup).toContain("Needs re-review");
    expect(markup).toContain(NARRATIVE_FRESHNESS_DETAIL["stale-fingerprint"]);
    expect(markup).toContain("The report prints the deterministic briefing until a new narrative is accepted.");
  });

  it("treats a legacy accepted narrative without a source fingerprint as unverifiable", () => {
    const project = holder.project!;
    const legacy = savedNarrative(project, { sourceFingerprint: undefined, decision: { status: "accepted", decidedAt: "2026-09-01T00:00:00.000Z" } });
    project.reportStudio = { ...reportStudioState(project), narrative: legacy };
    const markup = renderToStaticMarkup(<Reports />);
    const sheet = markup.slice(markup.indexOf('class="report-paper-stage"'), markup.indexOf("</main>"));
    expect(sheet).not.toContain("STALE NARRATIVE TEXT");
    expect(markup).toContain(NARRATIVE_FRESHNESS_DETAIL["missing-fingerprint"]);
  });

  it("keeps Accept available for a current draft and refuses it once the evidence drifts", () => {
    const project = holder.project!;
    project.reportStudio = { ...reportStudioState(project), narrative: savedNarrative(project) };
    const fresh = renderToStaticMarkup(<Reports />);
    expect(fresh).toContain(">Accept</button>");

    project.description += " changed while pending";
    const stale = renderToStaticMarkup(<Reports />);
    expect(stale).toContain("Accept after regenerate");
    expect(stale.slice(stale.lastIndexOf("<button", stale.indexOf("Accept after regenerate")), stale.indexOf("Accept after regenerate"))).toContain("disabled");
    expect(stale).not.toContain(">Accept</button>");
  });
});
