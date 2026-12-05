// Pure record builders, control suggestions, and selection helpers for AssetEditor
import { matchControls, newControl } from "../../lib/controls";
import { uid } from "../../lib/engine";
import type { AssetRecordKind, AssetRecordSelection } from "../../lib/store-context";
import type {
  Asset, AttackPath, Control, DamageScenario, HaraRating, InitialFeasibilityMetrics,
  InitialImpactRating, Project, StrideCat, ThreatScenario,
} from "../../lib/types";

export function buildDamageRecord(
  initial: DamageScenario | undefined,
  draft: { title: string; description: string; impact: InitialImpactRating; hara?: HaraRating; safetyGoalId: string; impactRationale: string },
): DamageScenario {
  return {
    ...initial,
    id: initial?.id ?? uid("dmg"),
    title: draft.title.trim(),
    description: draft.description,
    impact: draft.impact,
    hara: draft.hara,
    safetyGoalId: draft.safetyGoalId || undefined,
    impactRationale: draft.impactRationale.trim() || undefined,
  };
}

export function buildThreatRecord(
  initial: ThreatScenario | undefined,
  draft: { title: string; description: string; stride: StrideCat },
): ThreatScenario {
  return {
    ...initial,
    id: initial?.id ?? uid("thr"),
    title: draft.title.trim(),
    description: draft.description,
    stride: draft.stride,
    attackPaths: initial?.attackPaths ?? [],
    controlLinks: initial?.controlLinks ?? [],
  };
}

export function buildPathRecord(
  initial: AttackPath | undefined,
  draft: { title: string; description: string; vector: string; damageScenarioId: string; feasibility: InitialFeasibilityMetrics; feasibilityRationale: string },
): AttackPath {
  return {
    ...initial,
    id: initial?.id ?? uid("atk"),
    title: draft.title.trim(),
    description: draft.description,
    vector: draft.vector,
    damageScenarioId: draft.damageScenarioId || undefined,
    feasibility: draft.feasibility,
    feasibilityRationale: draft.feasibilityRationale.trim() || undefined,
  };
}

export function buildControlDraft(
  initial: Control | undefined,
  draft: { title: string; description: string; owner: string; attackPathIds: string[] },
  offeredPathIds?: readonly string[],
): { control: Control; attackPathIds: string[] | undefined } {
  const offered = offeredPathIds && new Set(offeredPathIds);
  const attackPathIds = offered ? draft.attackPathIds.filter((id) => offered.has(id)) : draft.attackPathIds;
  return {
    control: { ...(initial ?? newControl()), title: draft.title.trim(), description: draft.description.trim() || undefined, owner: draft.owner.trim() || undefined },
    attackPathIds: attackPathIds.length ? attackPathIds : undefined,
  };
}

export function controlSuggestions(
  project: Pick<Project, "controls"> | null,
  threat: Pick<ThreatScenario, "controlLinks">,
  query: string,
  refOf: (id: string) => string | undefined,
): Control[] {
  if (!project) return [];
  return matchControls(project, query, (threat.controlLinks ?? []).map((l) => l.controlId), refOf);
}

export function recordDomId(kind: AssetRecordKind, id: string): string {
  return `asset-record-${kind}-${id}`;
}

export function isRecordSelected(selection: AssetRecordSelection | null, kind: AssetRecordKind, id: string): boolean {
  return selection?.kind === kind && selection.id === id;
}

export function recordRowClass(base: string, selected: boolean): string {
  return selected ? `${base} is-selected` : base;
}

export function threatIdToExpandFor(selection: AssetRecordSelection | null): string | null {
  if (!selection) return null;
  if (selection.kind === "threat") return selection.id;
  if (selection.kind === "attackPath") return selection.threatId ?? null;
  return null;
}

export function threatToggleSelection(
  current: AssetRecordSelection | null,
  threatId: string,
  willExpand: boolean,
): AssetRecordSelection | null {
  if (willExpand) return { kind: "threat", id: threatId, threatId };
  return current?.threatId === threatId ? null : current;
}

export function reconcileRecordSelection(asset: Asset, selection: AssetRecordSelection | null): AssetRecordSelection | null {
  if (!selection) return null;
  if (selection.kind === "damage") {
    return asset.damageScenarios.some((d) => d.id === selection.id) ? selection : null;
  }
  if (selection.kind === "threat") {
    return asset.threatScenarios.some((t) => t.id === selection.id) ? selection : null;
  }
  if (selection.kind === "attackPath") {
    return asset.threatScenarios.some((t) => t.attackPaths.some((p) => p.id === selection.id)) ? selection : null;
  }
  return null;
}
