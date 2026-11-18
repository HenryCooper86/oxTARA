// Deterministic builders for tests. Never assert on generated ids or timestamps.
import { newControl } from "../controls";
import { newAsset, newAttackPath, newDamage, newItem, newProject, newThreat } from "../engine";
import { DEFAULT_RISK_MATRIX } from "../risk-model";
import { canonicalJson, sha256 } from "../governance";
import type {
  Asset, AttackPath, Control, ControlLink, DamageScenario, FeasibilityMetrics, ImpactRating, Item, Project, RiskModel, TestEvidenceRecord, ThreatScenario,
} from "../types";

/** Feasibility where every metric is the same value — makes `max` and `average` agree. */
export const FEAS = (n: number): FeasibilityMetrics => ({
  elapsedTime: n, specialistExpertise: n, knowledge: n, windowOfOpportunity: n, equipment: n,
});

/** Impact where only `safety` is set; impactValue = safety + 1. */
export const IMPACT = (safety: number): ImpactRating => ({
  safety, financial: 0, operational: 0, privacy: 0,
});

/** Intact evidence for projection tests; mutate after sealing to test integrity failures. */
export function sealTestEvidence(record: Omit<TestEvidenceRecord, "recordDigest"> & { recordDigest?: string }): TestEvidenceRecord {
  const { recordDigest: _digest, ...unsigned } = record;
  return { ...unsigned, recordDigest: sha256(canonicalJson(unsigned)) };
}

/**
 * FEAS(1)+IMPACT(4) is risk 2 (acceptable) by default and risk 5 under this model.
 *
 * Deep-frozen — rows included — mirroring `freezeMatrix` in risk-model.ts: this object is
 * shared by every test file that imports it, so an in-place edit anywhere (a test mutating
 * `.matrix[0][0]` instead of copying first) would silently corrupt the fixture for every
 * other test in the same run.
 */
const STRICT_RISK_MATRIX: RiskModel["matrix"] = [
  [1, 2, 3, 4, 5], [2, 2, 3, 4, 5], [3, 3, 3, 4, 5], [4, 4, 4, 4, 5], [5, 5, 5, 5, 5],
];
STRICT_RISK_MATRIX.forEach((row) => Object.freeze(row));
Object.freeze(STRICT_RISK_MATRIX);

export const STRICT_RISK_MODEL: RiskModel = Object.freeze<RiskModel>({
  matrix: STRICT_RISK_MATRIX,
  acceptableMax: 1,
});

/**
 * The ISO/SAE 21434 default matrix with `acceptableMax` raised to 4 (the top of
 * `ACCEPTABLE_MAX_OPTIONS`): a risk-4 ("High") scenario is acceptable under this model,
 * unlike the default (`acceptableMax` 2). Exists to prove an "obligation" sentence
 * (treatment required, a decision needed, a mitigation expected) is keyed to the project's
 * own threshold and not to a fixed `risk >= 4` band -- reuses `DEFAULT_RISK_MATRIX` by
 * reference, which is already frozen (rows included) in risk-model.ts, so no separate
 * freeze step is needed here.
 */
export const LENIENT_RISK_MODEL: RiskModel = Object.freeze<RiskModel>({
  matrix: DEFAULT_RISK_MATRIX,
  acceptableMax: 4,
});

// IMPORTANT: every builder spreads `over` AFTER the factory call.
// The factories in engine.ts copy only a fixed set of fields — newAttackPath, for
// example, never copies `damageScenarioId`. Passing it through the factory would
// silently drop it and the test would assert against the fallback path instead of
// the linked one, passing for the wrong reason. Spreading afterwards preserves
// every field the caller sets.

export function makeAttackPath(over: Partial<AttackPath> = {}): AttackPath {
  return { ...newAttackPath({ feasibility: FEAS(3) }), ...over };
}

export function makeThreat(over: Partial<ThreatScenario> = {}): ThreatScenario {
  return { ...newThreat(), ...over };
}

export function makeControl(over: Partial<Control> = {}): Control {
  return { ...newControl({ title: "Fixture control" }), ...over };
}

export function makeControlLink(over: Partial<ControlLink> & Pick<ControlLink, "controlId">): ControlLink {
  return { ...over };
}

export function makeDamage(over: Partial<DamageScenario> = {}): DamageScenario {
  return { ...newDamage({ impact: IMPACT(0) }), ...over };
}

export function makeAsset(over: Partial<Asset> = {}): Asset {
  return { ...newAsset(), ...over };
}

export function makeItem(over: Partial<Item> = {}): Item {
  return { ...newItem(), ...over };
}

/** Item with one low-risk assessed scenario for testing assurance links in isolation. */
export function makeAssessedScenarioItem(id: string): Item {
  return makeItem({ assets: [makeAsset({
    damageScenarios: [makeDamage()],
    threatScenarios: [makeThreat({ id, title: "Display timing", attackPaths: [makeAttackPath({ feasibility: FEAS(1) })] })],
  })] });
}

/** A project with one item and one asset; pass `items` to override. */
export function makeProject(over: Partial<Project> = {}): Project {
  return {
    ...newProject({
      name: "Fixture project",
      description: "Fixture description",
      vehicleType: "Connected passenger vehicle",
    }),
    items: [makeItem({ name: "Fixture item", assets: [makeAsset()] })],
    ...over,
  };
}
