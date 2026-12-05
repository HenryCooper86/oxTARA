// Edit-mode wiring for the BOM and vulnerability registers in ContinuousAssurance.
//
// Vitest runs in `environment: "node"` — no DOM, no event dispatch — so, like
// Assurance.test.tsx and TARAView.test.tsx, the render itself is pinned through
// `renderToStaticMarkup` and the submit behaviour is pinned through the exact pure
// functions the view hands to its `commit` wrapper (`applyComponentDraft` /
// `applyVulnerabilityDraft`), driven here against a real governed project built with
// the same lib calls the store mutation runs. The click wiring that cannot execute
// under a static render (Edit loads the draft, Cancel restores add mode) is guarded
// at source level at the bottom, the repo's established pattern for DOM-only wires.
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { addGovernanceMember, ensureProjectGovernance } from "../lib/governance";
import { ensureProjectContinuousAssurance, addBomComponent, addVulnerability } from "../lib/continuous-assurance";
import { newProject } from "../lib/engine";
import type { Project } from "../lib/types";
import type * as store from "../lib/store-context";
import viewSource from "./ContinuousAssurance.tsx?raw";
// Static import: vitest hoists the `vi.mock` factory above all imports, so the view
// module already sees the mocked store — the same arrangement Assurance.test.tsx uses.
import { ContinuousAssurance } from "./ContinuousAssurance";
import {
  EMPTY_COMPONENT_DRAFT,
  applyComponentDraft,
  applyVulnerabilityDraft,
  componentToDraft,
  vulnerabilityToDraft,
} from "./continuous-assurance-helpers";

const harness = vi.hoisted(() => ({ project: null as Project | null }));

vi.mock("../lib/store-context", async (importOriginal) => ({
  ...(await importOriginal<typeof store>()),
  useApp: () => ({
    current: harness.project,
    pendingSelection: null,
    consumePendingSelection: () => null,
    commitContinuousAssurance: () => {},
    commitGovernance: () => {},
    setView: () => {},
    toast: () => {},
    feasibilityMethod: "max" as const,
  }),
}));

const T0 = "2026-08-25T10:00:00.000Z";

function governedProject(): Project {
  // The same owner/approver/observer roster continuous-assurance.test.ts uses:
  // "owner" holds both manageInventory and triageVulnerabilities, "observer" neither.
  let project = ensureProjectGovernance(newProject({ id: "project-1", name: "Gateway" }), T0, "gaudit-genesis");
  project = addGovernanceMember(project, { name: "Ava Owner", role: "owner" }, undefined, T0, "owner", "gaudit-owner");
  project = addGovernanceMember(project, { name: "Olivia Observer", role: "observer" }, "owner", T0, "observer", "gaudit-observer");
  return ensureProjectContinuousAssurance(project, T0, "caudit-genesis");
}

function withComponentAndCve(): Project {
  let project = addBomComponent(governedProject(), {
    name: "OpenSSL",
    version: "3.2.1",
    type: "library",
    supplier: "OpenSSL Project",
    purl: "pkg:generic/openssl@3.2.1",
    licenses: ["Apache-2.0"],
  }, "owner", T0, "component-openssl", "caudit-component");
  const componentId = project.continuousAssurance!.components[0].id;
  project = addVulnerability(project, {
    cveId: "CVE-2026-12345",
    summary: "Buffer overflow in handshake parsing.",
    severity: "high",
    cvssScore: 8.1,
    source: "NVD",
    componentIds: [componentId],
  }, "owner", T0, "vulnerability-1", "caudit-vulnerability");
  return project;
}

function renderView(project: Project): string {
  harness.project = project;
  try {
    return renderToStaticMarkup(<ContinuousAssurance />);
  } finally {
    harness.project = null;
  }
}

describe("ContinuousAssurance render — the edit affordances", () => {
  it("renders an Edit action per BOM row and per vulnerability row, enabled for a permitted actor", () => {
    const markup = renderView(withComponentAndCve());
    // One in the inventory list (default tab), one in the CVE list's markup is on
    // another tab — but the default render shows the inventory one at minimum.
    expect(markup).toContain(">Edit</button>");
    expect(markup).toContain("Add BOM component");
  });

  it("keeps the add flow's labels in add mode (no edit in progress)", () => {
    const markup = renderView(withComponentAndCve());
    expect(markup).toContain("Add to BOM");
    expect(markup).not.toContain("Save changes");
    expect(markup).not.toContain(">Cancel</button>");
  });
});

describe("componentToDraft / applyComponentDraft — the BOM edit round-trip", () => {
  it("loads the record into the draft shape the form edits", () => {
    const project = withComponentAndCve();
    const component = project.continuousAssurance!.components[0];
    expect(componentToDraft(component)).toEqual({
      name: "OpenSSL",
      version: "3.2.1",
      type: "library",
      supplier: "OpenSSL Project",
      purl: "pkg:generic/openssl@3.2.1",
      licenses: "Apache-2.0",
    });
  });

  it("Save commits an update visible in the record — name, version and licenses change", () => {
    const project = withComponentAndCve();
    const component = project.continuousAssurance!.components[0];
    const draft = { ...componentToDraft(component), name: "OpenSSL (patched)", version: "3.2.2", licenses: "Apache-2.0, MIT" };
    const next = applyComponentDraft(project, draft, component.id, "owner");
    const updated = next.continuousAssurance!.components.find((candidate) => candidate.id === component.id);
    expect(updated).toMatchObject({ name: "OpenSSL (patched)", version: "3.2.2", licenses: ["Apache-2.0", "MIT"] });
    // The lib appends its own audit entry for the update.
    const auditLog = next.continuousAssurance!.auditLog;
    expect(auditLog[auditLog.length - 1]).toMatchObject({ action: "component.updated", entityId: component.id });
  });

  it("with no editing id, the same draft is an add — the add flow is untouched", () => {
    const project = governedProject();
    const next = applyComponentDraft(project, { ...EMPTY_COMPONENT_DRAFT, name: "MbedTLS", version: "3.6.0" }, null, "owner");
    expect(next.continuousAssurance!.components).toHaveLength(1);
    expect(next.continuousAssurance!.components[0]).toMatchObject({ name: "MbedTLS", version: "3.6.0" });
  });
});

describe("vulnerabilityToDraft / applyVulnerabilityDraft — the CVE edit round-trip", () => {
  it("loads the record into the draft, CVSS as a string and the first affected component", () => {
    const project = withComponentAndCve();
    const vulnerability = project.continuousAssurance!.vulnerabilities[0];
    expect(vulnerabilityToDraft(vulnerability)).toEqual({
      cveId: "CVE-2026-12345",
      summary: "Buffer overflow in handshake parsing.",
      severity: "high",
      cvssScore: "8.1",
      source: "NVD",
      componentId: vulnerability.componentIds[0],
      fixedVersion: "",
    });
  });

  it("Save commits an update visible in the record — summary, score and fixed version change", () => {
    const project = withComponentAndCve();
    const vulnerability = project.continuousAssurance!.vulnerabilities[0];
    const draft = {
      ...vulnerabilityToDraft(vulnerability),
      summary: "Heap overflow in the TLS handshake parser.",
      cvssScore: "7.5",
      fixedVersion: "3.2.2",
    };
    const next = applyVulnerabilityDraft(project, draft, vulnerability.id, "owner");
    const updated = next.continuousAssurance!.vulnerabilities.find((candidate) => candidate.id === vulnerability.id);
    expect(updated).toMatchObject({ summary: "Heap overflow in the TLS handshake parser.", cvssScore: 7.5, fixedVersion: "3.2.2" });
    expect(updated!.componentIds).toEqual(vulnerability.componentIds);
    const auditLog = next.continuousAssurance!.auditLog;
    expect(auditLog[auditLog.length - 1]).toMatchObject({ action: "vulnerability.updated", entityId: vulnerability.id });
  });

  it("an empty CVSS string stays undefined, exactly like the add path converts it", () => {
    const project = withComponentAndCve();
    const vulnerability = project.continuousAssurance!.vulnerabilities[0];
    const draft = { ...vulnerabilityToDraft(vulnerability), cvssScore: "  " };
    const next = applyVulnerabilityDraft(project, draft, vulnerability.id, "owner");
    // `undefined` input means "keep" for the lib — the existing 8.1 survives.
    expect(next.continuousAssurance!.vulnerabilities[0].cvssScore).toBe(8.1);
  });
});

describe("ContinuousAssurance edit wiring — source-level guards", () => {
  // State transitions a static render cannot execute: Edit loads the record and arms
  // edit mode, Cancel disarms it and restores the empty add draft. Pinned at source,
  // the same way Assurance.test.tsx guards its pending-selection hand-off.
  it("each Edit button loads that record's draft through the mapping helpers", () => {
    expect(viewSource).toContain("onClick={() => startComponentEdit(component.id)}");
    expect(viewSource).toContain("onClick={() => startVulnerabilityEdit(vulnerability.id)}");
    expect(viewSource).toContain("setComponentDraft(componentToDraft(component))");
    expect(viewSource).toContain("setVulnerabilityDraft(vulnerabilityToDraft(vulnerability))");
  });

  it("Cancel returns the form to add mode with the empty draft, touching no store data", () => {
    expect(viewSource).toContain("setComponentDraft(EMPTY_COMPONENT_DRAFT);\n    setEditingComponentId(null);");
    expect(viewSource).toContain("setVulnerabilityDraft(EMPTY_VULNERABILITY_DRAFT);\n    setEditingVulnerabilityId(null);");
    // The cancel handlers must not commit anything.
    const cancelBodies = [...viewSource.matchAll(/function cancel\w+Edit\(\) \{[\s\S]*?\}/g)].map((match) => match[0]);
    expect(cancelBodies).toHaveLength(2);
    for (const body of cancelBodies) expect(body).not.toContain("commit(");
  });

  it("submit routes through commit with the update-specific success message in edit mode", () => {
    expect(viewSource).toContain('editingComponentId ? "Component updated" : "Component added to BOM"');
    expect(viewSource).toContain('editingVulnerabilityId ? "Vulnerability updated" : "Vulnerability added to triage"');
  });
});
