import { createEvidenceEntityRef } from "./evidence";
import { newAsset, newAttackPath, newDamage, newThreat } from "./engine";
import { isRecord } from "./json";
import { mergeMitigationTitles, mitigationEvidenceEntity, mitigationsFromTitles } from "./mitigations";
import type {
  AiEvidenceContext,
  AiEvidenceEntityRef,
  Asset,
  AttackPath,
  DamageScenario,
  GenKind,
  Project,
  SecProp,
  StrideCat,
  ThreatScenario,
} from "./types";

const isSecurityProperty = (value: unknown): value is SecProp =>
  typeof value === "string" &&
  ["confidentiality", "integrity", "availability", "authenticity", "authorization", "nonRepudiation"].includes(value);

const isStrideCat = (value: unknown): value is StrideCat =>
  typeof value === "string" &&
  ["spoofing", "tampering", "repudiation", "informationDisclosure", "denialOfService", "elevationOfPrivilege"].includes(value);

// These four normalizers intentionally do NOT fall back to `{}` for a
// null/undefined *item itself* — `value as Record<string, unknown>` has zero
// runtime effect, so `rec.title` on a null/undefined item throws the same
// TypeError the original `any`-typed `value.title` did. Only fields *within* an
// already-real object (e.g. `impact`, `feasibility`) get the graceful
// isRecord-narrowed default, mirroring the original code's own use of `?.` there.
function toDamage(value: unknown): DamageScenario {
  const rec = value as Record<string, unknown>;
  const impact: Record<string, unknown> = isRecord(rec.impact) ? rec.impact : {};
  return newDamage({
    title: String(rec.title ?? "Damage scenario"),
    description: String(rec.description ?? ""),
    impact: {
      safety: Number(impact.safety ?? 0),
      financial: Number(impact.financial ?? 0),
      operational: Number(impact.operational ?? 0),
      privacy: Number(impact.privacy ?? 0),
    },
  });
}

function toPath(value: unknown): AttackPath {
  const rec = value as Record<string, unknown>;
  const feasibility: Record<string, unknown> = isRecord(rec.feasibility) ? rec.feasibility : {};
  return newAttackPath({
    title: String(rec.title ?? "Attack path"),
    description: String(rec.description ?? ""),
    vector: String(rec.vector ?? "remote"),
    feasibility: {
      elapsedTime: Number(feasibility.elapsedTime ?? 3),
      specialistExpertise: Number(feasibility.specialistExpertise ?? 3),
      knowledge: Number(feasibility.knowledge ?? 3),
      windowOfOpportunity: Number(feasibility.windowOfOpportunity ?? 3),
      equipment: Number(feasibility.equipment ?? 3),
    },
  });
}

function toThreat(value: unknown): ThreatScenario {
  const rec = value as Record<string, unknown>;
  return newThreat({
    title: String(rec.title ?? "Threat scenario"),
    description: String(rec.description ?? ""),
    stride: isStrideCat(rec.stride) ? rec.stride : "tampering",
    attackPaths: Array.isArray(rec.attackPaths) ? rec.attackPaths.map(toPath) : [],
    // Both shapes are accepted deliberately. `items` is `unknown[]`, so a producer can hand
    // this either bare titles (an LLM following the prompt schema) or whole records (any
    // caller forwarding a real ThreatScenario). `String(record)` would silently write
    // "[object Object]" as the mitigation title, which is content, not an error -- it would
    // reach a signed report. Anything that is neither is dropped rather than stringified.
    mitigations: mitigationsFromTitles(
      Array.isArray(rec.mitigations)
        ? rec.mitigations
          .map((m) => (typeof m === "string" ? m : (m as { title?: unknown })?.title))
          .filter((title): title is string => typeof title === "string")
        : [],
    ),
  });
}

function toAsset(value: unknown): Asset {
  const rec = value as Record<string, unknown>;
  return newAsset({
    name: String(rec.name ?? "New asset"),
    description: String(rec.description ?? ""),
    securityProperties: Array.isArray(rec.securityProperties)
      ? rec.securityProperties.filter(isSecurityProperty)
      : ["integrity", "availability"],
    damageScenarios: Array.isArray(rec.damageScenarios) ? rec.damageScenarios.map(toDamage) : [],
    threatScenarios: Array.isArray(rec.threatScenarios) ? rec.threatScenarios.map(toThreat) : [],
  });
}

function findAsset(project: Project, id: string | undefined) {
  if (!id) return undefined;
  for (const item of project.items) {
    const asset = item.assets.find((entry) => entry.id === id);
    if (asset) return asset;
  }
  return undefined;
}

function findThreat(project: Project, id: string | undefined) {
  if (!id) return undefined;
  for (const item of project.items) for (const asset of item.assets) {
    const threat = asset.threatScenarios.find((entry) => entry.id === id);
    if (threat) return threat;
  }
  return undefined;
}

export function generationTargetError(project: Project, kind: GenKind, context: Pick<AiEvidenceContext, "itemId" | "assetId" | "threatId">): string | null {
  if ((kind === "assets" || kind === "draft") && !project.items.some((item) => item.id === context.itemId)) return "The source item no longer exists.";
  if ((kind === "damage" || kind === "threats") && !findAsset(project, context.assetId)) return "The source asset no longer exists.";
  if (["attackPaths", "mitigations", "feasibility"].includes(kind) && !findThreat(project, context.threatId)) return "The source threat scenario no longer exists.";
  return null;
}

export function applyGeneratedItems(
  project: Project,
  kind: GenKind,
  items: unknown[],
  context: Pick<AiEvidenceContext, "itemId" | "assetId" | "threatId">,
): { linkedEntities: AiEvidenceEntityRef[]; count: number } {
  const linkedEntities: AiEvidenceEntityRef[] = [];

  if (kind === "assets" || kind === "draft") {
    const target = project.items.find((item) => item.id === context.itemId);
    if (!target) return { linkedEntities, count: 0 };
    const inserted = items.map(toAsset);
    target.assets.push(...inserted);
    linkedEntities.push(...inserted.map((asset) => createEvidenceEntityRef("asset", asset, asset.name, asset.id)));
  } else if (kind === "damage") {
    const target = findAsset(project, context.assetId);
    if (!target) return { linkedEntities, count: 0 };
    const inserted = items.map(toDamage);
    target.damageScenarios.push(...inserted);
    linkedEntities.push(...inserted.map((damage) => createEvidenceEntityRef("damage", damage, damage.title, damage.id)));
  } else if (kind === "threats") {
    const target = findAsset(project, context.assetId);
    if (!target) return { linkedEntities, count: 0 };
    const inserted = items.map(toThreat);
    target.threatScenarios.push(...inserted);
    linkedEntities.push(...inserted.map((threat) => createEvidenceEntityRef("threat", threat, threat.title, threat.id)));
  } else if (kind === "attackPaths") {
    const target = findThreat(project, context.threatId);
    if (!target) return { linkedEntities, count: 0 };
    const inserted = items.map(toPath);
    target.attackPaths.push(...inserted);
    linkedEntities.push(...inserted.map((path) => createEvidenceEntityRef("attackPath", path, path.title, path.id)));
  } else if (kind === "mitigations") {
    const target = findThreat(project, context.threatId);
    if (!target) return { linkedEntities, count: 0 };
    const before = target.mitigations.length;
    target.mitigations = mergeMitigationTitles(target.mitigations, items.map(String));
    const inserted = target.mitigations.slice(before);
    linkedEntities.push(...inserted.map((m) => createEvidenceEntityRef("mitigation", mitigationEvidenceEntity(m), m.title, m.id, target.id)));
  } else if (kind === "feasibility") {
    const target = findThreat(project, context.threatId);
    if (!target || !items[0]) return { linkedEntities, count: 0 };
    const path = newAttackPath({ title: "Attack path (AI-estimated feasibility)", feasibility: items[0] as AttackPath["feasibility"] });
    target.attackPaths.push(path);
    linkedEntities.push(createEvidenceEntityRef("attackPath", path, path.title, path.id));
  }

  return { linkedEntities, count: linkedEntities.length };
}
