// oxTARA — display text for the five risk values.
//
// Split out of engine.ts for the same reason `uid` was: risk-model.ts needs RISK_NAMES for
// its summary sentence while engine.ts imports DEFAULT_RISK_MODEL from risk-model.ts, and a
// constant living in engine.ts would make that a runtime cycle. engine.ts re-exports all
// three names, so every existing `from "./engine"` importer keeps working.
import type { RiskLabel, RiskValue } from "./types";

export const RISK_LABELS: Record<RiskValue, RiskLabel> = {
  1: "none",
  2: "low",
  3: "medium",
  4: "high",
  5: "critical",
};

export const RISK_ORDER: RiskValue[] = [1, 2, 3, 4, 5];

export const RISK_NAMES: Record<RiskValue, string> = {
  1: "None",
  2: "Low",
  3: "Medium",
  4: "High",
  5: "Critical",
};
