// Pure draft validation, payload, reset, and datetime helpers for TestEvidenceForm
import type { TestEvidenceOutcome, TestEvidenceType } from "../../lib/types";

export interface TestEvidenceDraft {
  title: string; type: TestEvidenceType; outcome: TestEvidenceOutcome | ""; tool: string; executedAt: string;
  testedBuild: string; artifactUri: string; artifactHash: string; componentId: string; vulnerabilityId: string; notes: string; controlIds: string[]; threatIds: string[];
}

export const EVIDENCE_SEALED_TOAST = "Test evidence sealed";

export function evidenceFormCanSeal(draft: Pick<TestEvidenceDraft, "title" | "executedAt" | "outcome">, canRecord: boolean): boolean {
  return canRecord && draft.title.trim().length > 0 && Number.isFinite(Date.parse(draft.executedAt)) && draft.outcome !== "";
}

/** What still blocks sealing, in form order, so a disabled button can say why. */
export function evidenceFormMissing(draft: Pick<TestEvidenceDraft, "title" | "executedAt" | "outcome">, canRecord: boolean): string[] {
  const missing: string[] = [];
  if (!canRecord) missing.push("a recording role (see the top of this form)");
  if (!draft.title.trim()) missing.push("Evidence title");
  if (draft.outcome === "") missing.push("Outcome");
  if (!Number.isFinite(Date.parse(draft.executedAt))) missing.push("Executed at");
  return missing;
}

export function evidenceFormPayload(draft: TestEvidenceDraft) {
  if (!draft.outcome) throw new Error("Select a test outcome.");
  return {
    title: draft.title, type: draft.type, outcome: draft.outcome, tool: draft.tool, testedBuild: draft.testedBuild,
    executedAt: new Date(draft.executedAt).toISOString(), artifactUri: draft.artifactUri, artifactHash: draft.artifactHash, notes: draft.notes,
    componentIds: draft.componentId ? [draft.componentId] : [],
    vulnerabilityIds: draft.vulnerabilityId ? [draft.vulnerabilityId] : [],
    controlIds: draft.controlIds, threatIds: draft.threatIds,
  };
}

export function evidenceFormReset(draft: TestEvidenceDraft, locked: ReadonlySet<string>): TestEvidenceDraft {
  return {
    ...draft, title: "", outcome: "", testedBuild: "", tool: "", artifactUri: "", artifactHash: "", componentId: "", vulnerabilityId: "", notes: "",
    threatIds: [], controlIds: draft.controlIds.filter((id) => locked.has(id)),
  };
}

function pad(value: number): string {
  return value < 10 ? `0${value}` : `${value}`;
}

export function localDateTimeValue(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
