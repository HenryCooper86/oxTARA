import type { GenContext, GenResult } from "./ai";
import { mitigationEvidenceEntity } from "./mitigations";
import type {
  AiEvidenceDecisionStatus,
  AiEvidenceEntityKind,
  AiEvidenceEntityRef,
  AiEvidenceRecord,
  AiEvidenceReviewStatus,
  GenKind,
  Project,
} from "./types";

export const EVIDENCE_PROMPT_VERSION = "tara-structured-v2";

export const GEN_KIND_LABELS: Record<GenKind, string> = {
  assets: "Asset suggestions",
  damage: "Damage scenarios",
  threats: "Threat scenarios",
  attackPaths: "Attack paths",
  mitigations: "Mitigations",
  feasibility: "Feasibility assessment",
  draft: "Full asset draft",
};

function canonicalJson(value: unknown): string {
  if (value === null) return "null";
  if (value === undefined) return '"[undefined]"';
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (typeof value === "object") {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(object[key])}`).join(",")}}`;
  }
  return JSON.stringify(String(value));
}

/** Stable change fingerprint. It detects drift; it is not a cryptographic signature. */
export function evidenceFingerprint(value: unknown): string {
  const text = canonicalJson(value);
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    first ^= code;
    first = Math.imul(first, 0x01000193);
    second ^= code + index;
    second = Math.imul(second, 0x85ebca6b);
  }
  return `fp1-${(first >>> 0).toString(16).padStart(8, "0")}${(second >>> 0).toString(16).padStart(8, "0")}`;
}

function evidenceId(): string {
  const random = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `evi-${random}`;
}

export function createAiEvidenceRecord({
  projectId,
  actionLabel,
  context,
  result,
  durationMs,
}: {
  projectId: string;
  actionLabel: string;
  context: GenContext;
  result: GenResult;
  durationMs: number;
}): AiEvidenceRecord {
  const summary = [
    context.itemName && `Item: ${context.itemName}`,
    context.assetName && `Asset: ${context.assetName}`,
    context.threatTitle && `Threat: ${context.threatTitle}`,
  ].filter(Boolean).join(" · ") || "Project-level generation";
  const output = structuredClone(result.items);
  const requestShape = {
    promptVersion: EVIDENCE_PROMPT_VERSION,
    kind: context.kind,
    itemId: context.itemId,
    itemName: context.itemName,
    itemDescription: context.itemDescription,
    assetId: context.assetId,
    assetName: context.assetName,
    assetDescription: context.assetDescription,
    threatId: context.threatId,
    threatTitle: context.threatTitle,
    stride: context.stride,
  };

  return {
    id: evidenceId(),
    createdAt: new Date().toISOString(),
    generationKind: context.kind,
    actionLabel,
    source: result.source === "llm" ? "model" : "built-in",
    provider: result.trace,
    context: {
      projectId,
      itemId: context.itemId,
      itemName: context.itemName,
      assetId: context.assetId,
      assetName: context.assetName,
      threatId: context.threatId,
      threatTitle: context.threatTitle,
      summary,
      fingerprint: evidenceFingerprint(requestShape),
    },
    promptVersion: EVIDENCE_PROMPT_VERSION,
    output,
    rawOutput: result.rawText ? result.rawText.slice(0, 24_000) : undefined,
    outputFingerprint: evidenceFingerprint(output),
    assurance: structuredClone(result.assurance),
    durationMs,
    note: result.note,
    decision: { status: "pending" },
    linkedEntities: [],
  };
}

export function createEvidenceEntityRef(
  kind: AiEvidenceEntityKind,
  entity: unknown,
  label: string,
  id?: string,
  parentId?: string,
): AiEvidenceEntityRef {
  return {
    kind,
    id,
    parentId,
    label,
    snapshotFingerprint: evidenceFingerprint(entity),
  };
}

export function updateEvidenceDecision(
  project: Project,
  evidenceIdValue: string | undefined,
  status: AiEvidenceDecisionStatus,
  linkedEntities: AiEvidenceEntityRef[] = [],
  note?: string,
) {
  if (!evidenceIdValue) return;
  const record = (project.aiEvidence ?? []).find((item) => item.id === evidenceIdValue);
  if (!record) return;
  record.decision = { status, decidedAt: new Date().toISOString(), note };
  record.linkedEntities = linkedEntities;
}

function findThreat(project: Project, id: string | undefined) {
  if (!id) return undefined;
  for (const item of project.items) for (const asset of item.assets) {
    const threat = asset.threatScenarios.find((entry) => entry.id === id);
    if (threat) return threat;
  }
  return undefined;
}

function linkedEntity(project: Project, ref: AiEvidenceEntityRef): unknown {
  for (const item of project.items) for (const asset of item.assets) {
    if (ref.kind === "asset" && asset.id === ref.id) return asset;
    for (const damage of asset.damageScenarios) {
      if (ref.kind === "damage" && damage.id === ref.id) return damage;
    }
    for (const threat of asset.threatScenarios) {
      if (ref.kind === "threat" && threat.id === ref.id) return threat;
      for (const path of threat.attackPaths) {
        if (ref.kind === "attackPath" && path.id === ref.id) return path;
      }
    }
  }
  if (ref.kind === "mitigation") {
    const threat = findThreat(project, ref.parentId);
    if (ref.id) {
      const record = threat?.mitigations.find((m) => m.id === ref.id)
        ?? project.items.flatMap((i) => i.assets).flatMap((a) => a.threatScenarios).flatMap((t) => t.mitigations).find((m) => m.id === ref.id);
      return record ? mitigationEvidenceEntity(record) : undefined;
    }
    // Legacy string-equality semantics: an older ref carries only the mitigation's title,
    // not its record id, so a title edit still reads as "edited".
    return threat?.mitigations.some((m) => m.title === ref.label) ? ref.label : undefined;
  }
  return undefined;
}

export function evidenceReviewStatus(project: Project, record: AiEvidenceRecord): AiEvidenceReviewStatus {
  if (record.decision.status !== "accepted") return record.decision.status;
  if (record.linkedEntities.some((ref) => {
    const current = linkedEntity(project, ref);
    return current === undefined || evidenceFingerprint(current) !== ref.snapshotFingerprint;
  })) return "edited";
  return "accepted";
}

export function evidenceCounts(project: Project) {
  const counts: Record<AiEvidenceReviewStatus, number> = { pending: 0, accepted: 0, edited: 0, rejected: 0 };
  for (const record of project.aiEvidence ?? []) counts[evidenceReviewStatus(project, record)]++;
  return counts;
}
