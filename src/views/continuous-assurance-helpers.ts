// Pure BOM and vulnerability draft helpers for ContinuousAssurance
import {
  addBomComponent,
  addVulnerability,
  updateBomComponent,
  updateVulnerability,
} from "../lib/continuous-assurance";
import type {
  BomComponent,
  BomComponentType,
  Project,
  VulnerabilityRecord,
  VulnerabilitySeverity,
} from "../lib/types";

export function splitValues(value: string): string[] {
  return value.split(",").map((entry) => entry.trim()).filter(Boolean);
}

export const EMPTY_COMPONENT_DRAFT = { name: "", version: "", type: "library" as BomComponentType, supplier: "", purl: "", licenses: "" };
export type ComponentDraft = typeof EMPTY_COMPONENT_DRAFT;

export const EMPTY_VULNERABILITY_DRAFT = { cveId: "", summary: "", severity: "high" as VulnerabilitySeverity, cvssScore: "", source: "", componentId: "", fixedVersion: "" };
export type VulnerabilityDraft = typeof EMPTY_VULNERABILITY_DRAFT;

export function componentToDraft(component: BomComponent): ComponentDraft {
  return {
    name: component.name,
    version: component.version,
    type: component.type,
    supplier: component.supplier ?? "",
    purl: component.purl ?? "",
    licenses: component.licenses.join(", "),
  };
}

export function vulnerabilityToDraft(vulnerability: VulnerabilityRecord): VulnerabilityDraft {
  return {
    cveId: vulnerability.cveId,
    summary: vulnerability.summary,
    severity: vulnerability.severity,
    cvssScore: vulnerability.cvssScore === undefined ? "" : String(vulnerability.cvssScore),
    source: vulnerability.source,
    componentId: vulnerability.componentIds[0] ?? "",
    fixedVersion: vulnerability.fixedVersion ?? "",
  };
}

export function applyComponentDraft(current: Project, draft: ComponentDraft, editingId: string | null, actorId?: string): Project {
  const input = {
    name: draft.name,
    version: draft.version,
    type: draft.type,
    supplier: draft.supplier,
    purl: draft.purl,
    licenses: splitValues(draft.licenses),
  };
  return editingId ? updateBomComponent(current, editingId, input, actorId) : addBomComponent(current, input, actorId);
}

export function applyVulnerabilityDraft(current: Project, draft: VulnerabilityDraft, editingId: string | null, actorId?: string): Project {
  const score = draft.cvssScore.trim() ? Number(draft.cvssScore) : undefined;
  if (editingId) {
    return updateVulnerability(current, editingId, {
      summary: draft.summary,
      source: draft.source,
      severity: draft.severity,
      cvssScore: score,
      componentIds: [draft.componentId],
      fixedVersion: draft.fixedVersion,
    }, actorId);
  }
  return addVulnerability(current, {
    cveId: draft.cveId,
    summary: draft.summary,
    severity: draft.severity,
    cvssScore: score,
    source: draft.source,
    componentIds: [draft.componentId],
    fixedVersion: draft.fixedVersion,
  }, actorId);
}
