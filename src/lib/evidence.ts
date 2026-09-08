import type { GenContext, GenResult } from "./ai";
import { controlEvidenceEntity, controlsOf, findControl } from "./controls";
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

// Mirrors governance.ts's `canonicalValue`: an undefined-valued object key is dropped
// entirely (never rendered), exactly as JSON.stringify already drops it -- a control or
// threat built in memory by `newControl`/`newThreat` carries explicit `description:
// undefined` / `owner: undefined` / `pendingControlTitles: undefined` keys that a real
// save never has, so without this the in-session fingerprint would disagree with the
// fingerprint of the same project loaded back from disk. An array keeps its positions:
// an undefined entry renders as "null", same as JSON.stringify does inside an array.
function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map((entry) => canonicalJson(entry)).join(",")}]`;
  if (typeof value === "object") {
    const object = value as Record<string, unknown>;
    const keys = Object.keys(object).filter((key) => object[key] !== undefined).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(object[key])}`).join(",")}}`;
  }
  return JSON.stringify(String(value));
}

function fingerprintOf(text: string): string {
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

/** Stable change fingerprint. It detects drift; it is not a cryptographic signature. */
export function evidenceFingerprint(value: unknown): string {
  return fingerprintOf(canonicalJson(value));
}

// The exact pre-fingerprint-renderer-change rendering (before the fix that made
// `canonicalJson` drop undefined-valued keys): an undefined value rendered as the
// literal `"[undefined]"` rather than being dropped. Every `snapshotFingerprint`
// stored on disk before that fix was computed this way. Kept only so a record already
// on disk keeps reading as unchanged -- never used for a freshly written ref (see
// `evidenceReviewStatus` below; `createEvidenceEntityRef` always uses the current
// renderer). Do not "fix" this to match `canonicalJson` -- that would defeat its purpose.
function legacyCanonicalJson(value: unknown): string {
  if (value === null) return "null";
  if (value === undefined) return '"[undefined]"';
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(legacyCanonicalJson).join(",")}]`;
  if (typeof value === "object") {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${legacyCanonicalJson(object[key])}`).join(",")}}`;
  }
  return JSON.stringify(String(value));
}

function legacyEvidenceFingerprint(value: unknown): string {
  return fingerprintOf(legacyCanonicalJson(value));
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
    if (ref.id) {
      const control = findControl(project, ref.id);
      return control ? controlEvidenceEntity(control) : undefined;
    }
    // Legacy string-equality semantics: an older ref carries only the title, not an id.
    const threat = findThreat(project, ref.parentId);
    return threat && controlsOf(project, threat).some(({ control }) => control.title === ref.label) ? ref.label : undefined;
  }
  return undefined;
}

export function evidenceReviewStatus(project: Project, record: AiEvidenceRecord): AiEvidenceReviewStatus {
  if (record.decision.status !== "accepted") return record.decision.status;
  if (record.linkedEntities.some((ref) => {
    const current = linkedEntity(project, ref);
    if (current === undefined) return true;
    // A stored snapshotFingerprint may have been computed by either renderer -- a ref
    // written before the fingerprint fix used `legacyEvidenceFingerprint`, one written
    // since uses `evidenceFingerprint`. Accept a match against either rather than
    // rewriting stored records or guessing which renderer produced a given ref.
    return evidenceFingerprint(current) !== ref.snapshotFingerprint && legacyEvidenceFingerprint(current) !== ref.snapshotFingerprint;
  })) return "edited";
  return "accepted";
}

export function evidenceCounts(project: Project) {
  const counts: Record<AiEvidenceReviewStatus, number> = { pending: 0, accepted: 0, edited: 0, rejected: 0 };
  for (const record of project.aiEvidence ?? []) counts[evidenceReviewStatus(project, record)]++;
  return counts;
}
