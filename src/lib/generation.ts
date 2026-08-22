import { createEvidenceEntityRef } from "./evidence";
import { newAsset, newAttackPath, newDamage, newThreat } from "./engine";
import type {
  AiEvidenceContext,
  AiEvidenceEntityRef,
  Asset,
  AttackPath,
  DamageScenario,
  GenKind,
  Project,
  StrideCat,
  ThreatScenario,
} from "./types";

function toDamage(value: any): DamageScenario {
  return newDamage({
    title: String(value.title ?? "Damage scenario"),
    description: String(value.description ?? ""),
    impact: {
      safety: Number(value.impact?.safety ?? 0),
      financial: Number(value.impact?.financial ?? 0),
      operational: Number(value.impact?.operational ?? 0),
      privacy: Number(value.impact?.privacy ?? 0),
    },
  });
}

function toPath(value: any): AttackPath {
  return newAttackPath({
    title: String(value.title ?? "Attack path"),
    description: String(value.description ?? ""),
    vector: String(value.vector ?? "remote"),
    feasibility: {
      elapsedTime: Number(value.feasibility?.elapsedTime ?? 3),
      specialistExpertise: Number(value.feasibility?.specialistExpertise ?? 3),
      knowledge: Number(value.feasibility?.knowledge ?? 3),
      windowOfOpportunity: Number(value.feasibility?.windowOfOpportunity ?? 3),
      equipment: Number(value.feasibility?.equipment ?? 3),
    },
  });
}

function toThreat(value: any): ThreatScenario {
  return newThreat({
    title: String(value.title ?? "Threat scenario"),
    description: String(value.description ?? ""),
    stride: (["spoofing", "tampering", "repudiation", "informationDisclosure", "denialOfService", "elevationOfPrivilege"].includes(value.stride)
      ? value.stride : "tampering") as StrideCat,
    attackPaths: Array.isArray(value.attackPaths) ? value.attackPaths.map(toPath) : [],
    mitigations: Array.isArray(value.mitigations) ? value.mitigations.map(String) : [],
  });
}

function toAsset(value: any): Asset {
  return newAsset({
    name: String(value.name ?? "New asset"),
    description: String(value.description ?? ""),
    securityProperties: Array.isArray(value.securityProperties) ? value.securityProperties.filter((item: string) =>
      ["confidentiality", "integrity", "availability", "authenticity", "authorization", "nonRepudiation"].includes(item),
    ) : ["integrity", "availability"],
    damageScenarios: Array.isArray(value.damageScenarios) ? value.damageScenarios.map(toDamage) : [],
    threatScenarios: Array.isArray(value.threatScenarios) ? value.threatScenarios.map(toThreat) : [],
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
    const inserted = items.map(String).filter((mitigation) => !target.mitigations.includes(mitigation));
    target.mitigations.push(...inserted);
    linkedEntities.push(...inserted.map((mitigation) => createEvidenceEntityRef("mitigation", mitigation, mitigation, undefined, target.id)));
  } else if (kind === "feasibility") {
    const target = findThreat(project, context.threatId);
    if (!target || !items[0]) return { linkedEntities, count: 0 };
    const path = newAttackPath({ title: "Attack path (AI-estimated feasibility)", feasibility: items[0] as AttackPath["feasibility"] });
    target.attackPaths.push(path);
    linkedEntities.push(createEvidenceEntityRef("attackPath", path, path.title, path.id));
  }

  return { linkedEntities, count: linkedEntities.length };
}
