import { newAttackPath, newThreat } from "./engine";
import { mergeControlLinks } from "./controls";
import { architectureThreatIdentity, AUTOMOTIVE_RULE_PACK, generatedThreatIdentity, type GeneratedThreat } from "./dfd";
import type { AttackPath, Project, ThreatScenario } from "./types";

export interface ImportedArchitectureThreatRef {
  itemId: string;
  assetId: string;
  threat: ThreatScenario;
}

export function importedArchitectureThreatsByIdentity(project: Project): Map<string, ImportedArchitectureThreatRef[]> {
  const imported = new Map<string, ImportedArchitectureThreatRef[]>();
  for (const item of project.items) for (const asset of item.assets) for (const threat of asset.threatScenarios) {
    const source = threat.architectureSource;
    const identity = source && architectureThreatIdentity(source);
    if (!identity) continue;
    const matches = imported.get(identity) ?? [];
    matches.push({ itemId: item.id, assetId: asset.id, threat });
    imported.set(identity, matches);
  }
  return imported;
}

/** Materialize a deterministic architecture finding as an editable TARA threat. */
export function materializeArchitectureThreat(generated: GeneratedThreat): ThreatScenario {
  return newThreat({
    title: generated.title,
    description: generated.description,
    stride: generated.stride,
    attackMethod: generated.attackMethod,
    status: "needsInvestigation",
    attackPaths: [newAttackPath({
      title: generated.attackMethod.slice(0, 100),
      description: generated.attackMethod,
      feasibility: generated.feasibility,
    })],
    pendingControlTitles: [generated.recommendation],
    architectureSource: {
      generatedThreatId: generated.id,
      ruleId: generated.ruleId,
      rulePackId: generated.rulePackId,
      rulePackVersion: generated.rulePackVersion,
      flowId: generated.interaction.flowId,
      elementIds: [generated.interaction.sourceId, generated.interaction.targetId].filter((id): id is string => Boolean(id)),
    },
  });
}

type ArchitectureSource = NonNullable<ThreatScenario["architectureSource"]>;

/**
 * Human-readable provenance for a threat that came from the TARA Canvas rule pack, e.g.
 * "From canvas rule AUTO-T-001 · oxTARA Automotive DFD v1.1.0". Shows what is STORED on the
 * threat: the pack name is looked up from the stored id (an unknown pack falls back to its raw
 * id) and the version is the one stamped at generation time, not the pack's current one.
 */
export function architectureProvenanceLabel(source: ArchitectureSource): string {
  const manifest = AUTOMOTIVE_RULE_PACK.manifest;
  const packName = source.rulePackId === manifest.id ? manifest.name : source.rulePackId;
  const version = source.rulePackVersion?.trim().replace(/^v/i, "");
  return `From canvas rule ${source.ruleId} · ${packName}${version ? ` v${version}` : ""}`;
}

/** The canvas object a provenance chip opens: the flow when the finding is about one, else the first element. */
export function architectureProvenanceTarget(source: ArchitectureSource): { kind: "flow" | "element"; id: string } | null {
  if (source.flowId) return { kind: "flow", id: source.flowId };
  const elementId = source.elementIds?.[0];
  return elementId ? { kind: "element", id: elementId } : null;
}

function uniqueStrings(values: Array<string | undefined>): string[] {
  return [...new Set(values.map((value) => value?.trim()).filter((value): value is string => Boolean(value)))];
}

function treatmentKey(path: AttackPath): string | null {
  return path.treatment ? JSON.stringify(path.treatment) : null;
}

/**
 * Refresh a stale imported finding without replacing its identity or engineer decisions.
 *
 * Generated title, description, STRIDE, attack method, feasibility and provenance move to
 * the current rule-pack output. Threat id, workflow status, damage link and treatment stay
 * intact. When an older bug already inserted duplicates, mitigations, justifications and
 * engineer-added paths are merged before the caller removes the duplicate threat records.
 */
export function refreshArchitectureThreat(
  existing: ThreatScenario,
  duplicates: ThreatScenario[],
  generated: GeneratedThreat,
): ThreatScenario {
  const template = materializeArchitectureThreat(generated);
  const all = [existing, ...duplicates];
  const templatePath = template.attackPaths[0];
  const sourcePath = existing.attackPaths[0] ?? duplicates.find((threat) => threat.attackPaths.length)?.attackPaths[0] ?? templatePath;

  const canonicalPath: AttackPath = {
    ...sourcePath,
    title: templatePath.title,
    description: templatePath.description,
    feasibility: templatePath.feasibility,
  };

  if (!canonicalPath.treatment) {
    canonicalPath.treatment = all.map((threat) => threat.attackPaths[0]?.treatment).find(Boolean);
  }

  const extraPaths = all.flatMap((threat) => threat.attackPaths.slice(1));
  const canonicalTreatment = treatmentKey(canonicalPath);
  for (const threat of duplicates) {
    const duplicatePrimary = threat.attackPaths[0];
    const duplicateTreatment = duplicatePrimary && treatmentKey(duplicatePrimary);
    if (duplicatePrimary && duplicateTreatment && duplicateTreatment !== canonicalTreatment) extraPaths.push(duplicatePrimary);
  }

  const seenPathIds = new Set([canonicalPath.id]);
  const preservedExtraPaths = extraPaths.filter((path) => {
    if (seenPathIds.has(path.id)) return false;
    seenPathIds.add(path.id);
    return true;
  });

  const justifications = uniqueStrings(all.map((threat) => threat.justification));
  const attackPaths = [canonicalPath, ...preservedExtraPaths];
  const replacements = new Map<string, string>();
  for (const duplicate of duplicates) {
    const primary = duplicate.attackPaths[0];
    if (primary && !seenPathIds.has(primary.id)) replacements.set(primary.id, canonicalPath.id);
  }
  return {
    ...existing,
    title: template.title,
    description: template.description,
    stride: template.stride,
    attackMethod: template.attackMethod,
    attackPaths,
    controlLinks: mergeControlLinks(all.map((threat) => threat.controlLinks ?? []), attackPaths, replacements),
    pendingControlTitles: uniqueStrings([...all.flatMap((threat) => threat.pendingControlTitles ?? []), generated.recommendation]),
    justification: justifications.length ? justifications.join("\n\n") : existing.justification,
    architectureSource: template.architectureSource,
  };
}

export type SyncArchitectureThreatResult =
  | { kind: "inserted" | "updated" | "consolidated" | "current"; count: number }
  | { kind: "missingTarget"; count: 0 };

function preservationScore(ref: ImportedArchitectureThreatRef, currentVersion: string): number {
  const threat = ref.threat;
  const reviewedStatus = threat.status === "mitigated" || threat.status === "notApplicable" ? 20 : 0;
  const rationale = threat.justification?.trim() ? 12 : 0;
  const treatmentDecisions = threat.attackPaths.filter((path) => path.treatment?.rationale.trim()).length * 8;
  const engineerPaths = Math.max(0, threat.attackPaths.length - 1) * 4;
  const extraControls = Math.max(0, (threat.controlLinks?.length ?? 0) - 1) * 2;
  const current = threat.architectureSource?.rulePackVersion === currentVersion ? 1 : 0;
  return reviewedStatus + rationale + treatmentDecisions + engineerPaths + extraControls + current;
}

/** Insert a new finding, update a stale one, or collapse old duplicate imports. */
export function syncArchitectureThreat(
  project: Project,
  generated: GeneratedThreat,
  target?: { itemId: string; assetId: string },
): SyncArchitectureThreatResult {
  const identity = generatedThreatIdentity(generated);
  const matches = importedArchitectureThreatsByIdentity(project).get(identity) ?? [];
  if (!matches.length) {
    const item = project.items.find((entry) => entry.id === target?.itemId);
    const asset = item?.assets.find((entry) => entry.id === target?.assetId);
    if (!asset) return { kind: "missingTarget", count: 0 };
    asset.threatScenarios.push(materializeArchitectureThreat(generated));
    return { kind: "inserted", count: 1 };
  }

  if (matches.length === 1 && matches[0].threat.architectureSource?.rulePackVersion === generated.rulePackVersion) {
    return { kind: "current", count: 1 };
  }

  // Keep the most engineer-enriched copy as the surviving record. Current-version
  // provenance is only a tie-breaker because it can be regenerated; a reviewed status,
  // rationale, treatment or engineer-added path cannot.
  let primary = matches[0];
  for (const candidate of matches.slice(1)) {
    if (preservationScore(candidate, generated.rulePackVersion) > preservationScore(primary, generated.rulePackVersion)) primary = candidate;
  }
  const refreshed = refreshArchitectureThreat(primary.threat, matches.filter((match) => match !== primary).map((match) => match.threat), generated);
  let keptPrimary = false;
  for (const item of project.items) for (const asset of item.assets) {
    asset.threatScenarios = asset.threatScenarios.flatMap((entry) => {
      const source = entry.architectureSource;
      if (!source || architectureThreatIdentity(source) !== identity) return [entry];
      if (!keptPrimary && item.id === primary.itemId && asset.id === primary.assetId && entry.id === primary.threat.id) {
        keptPrimary = true;
        return [refreshed];
      }
      return [];
    });
  }
  return { kind: matches.length > 1 ? "consolidated" : "updated", count: matches.length };
}
