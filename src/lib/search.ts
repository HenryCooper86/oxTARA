// Project-wide search (⌘F) — spec §4.3. `searchProject` flattens every one of
// the original project records plus Phase 5/6 assurance records into one
// `SearchHit[]`, then ranks
// them against `query` by ID, reference, name and context (see `rankSearchHits`).
//
// Every optional slice of `Project` (`architecture`, `functionalSafety`,
// `assurance`) is read through `?? []`/`?.`, never assumed present — a
// project saved before Phase 3 added the assurance case (or before
// architecture/functional-safety existed at all) has none of these, and
// `src/lib/__fixtures__/pre-phase-3-project.json` exists specifically to
// pin that `searchProject` doesn't throw on one (search.test.ts).
import type { View } from "./store-context";
import type { ArchElement, Asset, Control, DamageScenario, HazardousEvent, Item, Project, ThreatScenario } from "./types";
import { assuranceState, goalsWithThreatTrace } from "./assurance";
import { ASIL_META } from "./safety";
import { markdownReportText } from "./markdown-report-text";
import { fuzzyRank } from "./fuzzy";
import { CHANGE_IMPACT_STATUS_LABELS, TEST_EVIDENCE_OUTCOME_LABELS, validTestEvidence, VEX_STATUS_LABELS } from "./continuous-assurance";
import { controlUsage, currentControlIds } from "./controls";
import { parseRecordRefQuery, recordRef, recordRefMatches } from "./record-refs";

export type SearchKind =
  | "item"
  | "asset"
  | "damage"
  | "threat"
  | "attackPath"
  | "control"
  | "element"
  | "flow"
  | "hazardousEvent"
  | "safetyGoal"
  | "goal"
  | "claim"
  | "component"
  | "vulnerability"
  | "vexStatement"
  | "testEvidence"
  | "changeImpact"
  | "attackKnowledge"
  | "importRecord"
  | "monitor"
  | "monitorFinding"
  | "integration";

// Spec §4.3's own list order — also `collectSearchHits`' traversal order,
// which is what an empty query reproduces (see `rankSearchHits`). Guarded
// the same airtight way store.tsx's `VIEWS`/nav.ts's `NAV` are: a new
// `SearchKind` member added to the union and not to this array is a type
// error here, not a silent gap a test could miss (an `ALL_KINDS` merely
// *annotated* `SearchKind[]` in a test file does not enforce this — nothing
// stops it from quietly falling one member behind the union). search.test.ts
// imports this array directly rather than hand-duplicating the list, so the
// two can never drift apart either.
export const SEARCH_KINDS = [
  "item", "asset", "damage", "threat", "attackPath", "control",
  "element", "flow", "hazardousEvent", "safetyGoal", "goal", "claim",
  "component", "vulnerability", "vexStatement", "testEvidence", "changeImpact",
  "attackKnowledge", "importRecord", "monitor", "monitorFinding", "integration",
] as const satisfies readonly SearchKind[];

// A new SearchKind member missing from SEARCH_KINDS is a type error here, not a silent gap.
type AllSearchKindsListed = Exclude<SearchKind, typeof SEARCH_KINDS[number]> extends never ? true : never;
const _allSearchKindsListed: AllSearchKindsListed = true;
void _allSearchKindsListed;

/** Transient navigation position for a damage link in Functional safety. */
export interface SafetyDamagePosition {
  projectId: string;
  eventId: string;
  damageId: string;
  tab: "hara" | "interface";
}

export interface SearchHit {
  safetyOrigin?: SafetyDamagePosition;
  kind: SearchKind;
  id: string;
  label: string;
  /** A short secondary line locating the hit within the project — the
   *  breadcrumb of ancestor names for a hit that lives inside the item
   *  tree (e.g. "Telematics Control Unit › V2X Communication Module" for a
   *  damage scenario), the linked goal's statement for a claim, or the
   *  same "field or fallback text" pattern the record's own editor already
   *  uses elsewhere in the app (e.g. `element.description || "No
   *  description"`, matching Architecture.tsx's inspector) when there is
   *  no ancestor to show. Exists so GlobalSearch can render a result the
   *  user can place at a glance, without re-deriving this per record kind
   *  in the UI layer. Also folded into ranking's demoted second tier — see
   *  `rankSearchHits`.
   */
  context: string;
  view: View;
  /** A shortcut can start treatment, resume assessment or focus the linked source record. */
  intent?: "treatment" | "assessment" | "inspect" | "initial-above" | "residual-above" | "residual-review" | "priority-scenarios";
  /** Ancestor ids, present only where the record actually has that
   *  ancestor: set on every hit inside the item tree (item/asset/damage/
   *  threat/attackPath) and on hazardousEvent (itemId only, from
   *  `HazardousEvent.itemId`); absent on architecture (element/flow), the
   *  assurance case (goal/claim), and registry controls (a control is
   *  project-wide, not scoped to any one item/asset/threat — see its own
   *  `context` for which threats link it instead). `collectSearchHits`
   *  already has every one of these in scope at push time — this keeps
   *  them on the hit instead of discarding them down to just the display
   *  breadcrumb in `context`, so record-level selection doesn't have to
   *  re-derive ancestry this traversal already knew. That selection
   *  shipped in Phase 4 Task 12 and reads these fields directly:
   *  `itemId`/`assetId` route TARAView.tsx to the right item and asset,
   *  and `threatId` is what tells AssetEditor.tsx which collapsed threat
   *  card to expand before highlighting an attack path nested inside it
   *  (store.tsx's `resolveTaraSelectionOnEffect` and
   *  `resolveAssetRecordSelection` are the two functions that read them).
   */
  itemId?: string;
  assetId?: string;
  threatId?: string;
  /** Display reference ("AP-007") for item-tree records; absent for every other kind. */
  ref?: string;
}

export const SEARCH_KIND_LABELS: Record<SearchKind, string> = {
  item: "Items",
  asset: "Assets",
  damage: "Damage scenarios",
  threat: "Threat scenarios",
  attackPath: "Attack paths",
  control: "Controls",
  element: "Architecture elements",
  flow: "Flows",
  hazardousEvent: "Hazardous events",
  safetyGoal: "Safety goals",
  goal: "Cybersecurity goals",
  claim: "Cybersecurity claims",
  component: "BOM components",
  vulnerability: "Vulnerabilities",
  vexStatement: "VEX statements",
  testEvidence: "Test evidence",
  changeImpact: "Change impact",
  attackKnowledge: "Attack knowledge",
  importRecord: "Import receipts",
  monitor: "Assurance monitors",
  monitorFinding: "Monitor findings",
  integration: "Ecosystem integrations",
};

/** Breadcrumb-joins non-empty parts with the same separator throughout —
 *  factored out so every multi-ancestor `context` below (asset, damage,
 *  threat, attack path) builds its breadcrumb identically. */
function crumb(...parts: string[]): string {
  return parts.join(" › ");
}

export function damageSearchHit(project: Project, item: Item, asset: Asset, damage: DamageScenario): SearchHit {
  return {
    kind: "damage", id: damage.id, label: damage.title, context: crumb(item.name, asset.name), view: "tara",
    itemId: item.id, assetId: asset.id, ref: recordRef(project, damage.id),
  };
}

export function threatSearchHit(project: Project, item: Item, asset: Asset, threat: ThreatScenario): SearchHit {
  return {
    kind: "threat", id: threat.id, label: threat.title, context: crumb(item.name, asset.name), view: "tara",
    itemId: item.id, assetId: asset.id, threatId: threat.id, ref: recordRef(project, threat.id),
  };
}

/** Threat records with their item, asset and display reference for engineering forms. */
export function collectThreatSearchHits(project: Project): SearchHit[] {
  return project.items.flatMap(item => item.assets.flatMap(asset =>
    asset.threatScenarios.map(threat => threatSearchHit(project, item, asset, threat))));
}

export function controlSearchHit(project: Project, control: Control, context = "Controls register"): SearchHit {
  return { kind: "control", id: control.id, label: control.title, context, view: "tara", ref: recordRef(project, control.id) };
}

export function hazardousEventSearchHit(event: HazardousEvent, itemName: string): SearchHit {
  return { kind: "hazardousEvent", id: event.id, label: event.title, context: itemName, view: "safety", itemId: event.itemId };
}

function elementLabel(elements: ArchElement[], id: string, fallback: string): string {
  return elements.find((element) => element.id === id)?.name ?? fallback;
}

export function collectItemSearchHits(project: Project): SearchHit[] {
  const hits: SearchHit[] = [];

  for (const item of project.items) {
    hits.push({
      kind: "item", id: item.id, label: item.name,
      context: item.description || "No description", view: "tara",
      itemId: item.id, ref: recordRef(project, item.id),
    });

    for (const asset of item.assets) {
      hits.push({
        kind: "asset", id: asset.id, label: asset.name, context: item.name, view: "tara",
        itemId: item.id, assetId: asset.id, ref: recordRef(project, asset.id),
      });

      for (const damage of asset.damageScenarios) {
        hits.push(damageSearchHit(project, item, asset, damage));
      }

      for (const threat of asset.threatScenarios) {
        hits.push(threatSearchHit(project, item, asset, threat));

        for (const path of threat.attackPaths) {
          hits.push({
            kind: "attackPath", id: path.id, label: path.title,
            context: crumb(item.name, asset.name, threat.title), view: "tara",
            itemId: item.id, assetId: asset.id, threatId: threat.id, ref: recordRef(project, path.id),
          });
        }
      }
    }
  }

  return hits;
}

/**
 * Flattens every searchable record in `project` into one `SearchHit[]`, in
 * spec §4.3's kind order, unranked. Split out from `searchProject` so the
 * traversal itself — the part a missing-kind mutation would hit — is a
 * single, direct, side-effect-free function; ranking is a second, separate
 * pass over its output (`rankSearchHits`). Callers that re-render on every
 * keystroke (GlobalSearch.tsx) should memoize this call on `project` alone
 * and re-run only `rankSearchHits` per keystroke, rather than calling
 * `searchProject` (which re-traverses the whole project every time).
 */
export function collectSearchHits(project: Project): SearchHit[] {
  const hits = collectItemSearchHits(project);
  const usage = controlUsage(project);
  for (const control of project.controls ?? []) {
    const threatRefs = (usage.get(control.id)?.threatIds ?? []).map((id) => recordRef(project, id)).filter((ref): ref is string => !!ref);
    hits.push(controlSearchHit(project, control, threatRefs.length ? threatRefs.join(" · ") : "Unlinked"));
  }

  const elements = project.architecture?.elements ?? [];
  for (const element of elements) {
    hits.push({
      kind: "element", id: element.id, label: element.name,
      context: element.description || "No description", view: "architecture",
    });
  }
  for (const flow of project.architecture?.flows ?? []) {
    const source = elementLabel(elements, flow.sourceId, "Unknown source");
    const target = elementLabel(elements, flow.targetId, "Unknown target");
    hits.push({ kind: "flow", id: flow.id, label: flow.name, context: `${source} → ${target}`, view: "architecture" });
  }

  for (const event of project.functionalSafety?.hazardousEvents ?? []) {
    const itemName = project.items.find((item) => item.id === event.itemId)?.name ?? "Unknown item";
    hits.push(hazardousEventSearchHit(event, itemName));
  }

  for (const item of project.items) for (const goal of item.safetyGoals ?? []) {
    hits.push({ kind: "safetyGoal", id: goal.id, label: goal.title.trim() || "Untitled safety goal",
      context: `${item.name} · ${ASIL_META[goal.asil].label}`, itemId: item.id, view: "safety" });
  }

  const { goals, claims } = assuranceState(project);
  for (const goal of goalsWithThreatTrace(project, goals)) {
    hits.push({
      kind: "goal", id: goal.id,
      label: goal.statement.trim() || "Untitled goal",
      context: goal.trace.summary,
      view: "assurance",
    });
  }
  for (const claim of claims) {
    const linkedGoal = claim.goalId ? goals.find((goal) => goal.id === claim.goalId) : undefined;
    const context = linkedGoal
      ? (linkedGoal.statement.trim() || "Untitled goal")
      : claim.goalId ? "Missing goal (deleted)" : "No goal linked";
    hits.push({ kind: "claim", id: claim.id, label: claim.statement.trim() || "Untitled claim", context, view: "assurance" });
  }

  const continuous = project.continuousAssurance;
  const componentNames = new Map(continuous?.components.map((component) => [component.id, `${component.name} ${component.version}`]) ?? []);
  const vulnerabilityNames = new Map(continuous?.vulnerabilities.map((vulnerability) => [vulnerability.id, vulnerability.cveId]) ?? []);
  for (const component of continuous?.components ?? []) {
    hits.push({
      kind: "component", id: component.id, label: `${component.name} ${component.version}`,
      context: component.purl || component.supplier || component.bomRef, view: "continuousAssurance",
    });
  }
  for (const vulnerability of continuous?.vulnerabilities ?? []) {
    hits.push({
      kind: "vulnerability", id: vulnerability.id, label: vulnerability.cveId,
      context: `${vulnerability.summary} · ${vulnerability.componentIds.map((id) => componentNames.get(id) ?? id).join(", ")}`,
      view: "continuousAssurance",
    });
  }
  for (const statement of continuous?.vexStatements ?? []) {
    hits.push({
      kind: "vexStatement", id: statement.id,
      label: `${vulnerabilityNames.get(statement.vulnerabilityId) ?? "Unknown CVE"} · ${componentNames.get(statement.componentId) ?? "Unknown component"}`,
      context: `${VEX_STATUS_LABELS[statement.status]} · ${statement.impactStatement}`,
      view: "continuousAssurance",
    });
  }
  const evidenceRecords = continuous?.testEvidence ?? [];
  const registryIds = evidenceRecords.length ? currentControlIds(project) : undefined;
  for (const evidence of evidenceRecords) {
    const controlRefs = [...new Set((evidence.controlIds ?? []).map(id => recordRef(project, registryIds?.get(id) ?? id))
      .filter((ref): ref is string => !!ref))];
    const outcome = validTestEvidence(evidence) ? TEST_EVIDENCE_OUTCOME_LABELS[evidence.outcome] : "Evidence needs review";
    const threatRefs = (evidence.threatIds ?? []).map(id => recordRef(project, id) ?? id);
    hits.push({
      kind: "testEvidence", id: evidence.id, label: evidence.title,
      context: `${outcome}${typeof evidence.testedBuild === "string" && evidence.testedBuild.trim() ? ` · ${evidence.testedBuild.trim()}` : ""} · ${evidence.tool || "Tool not recorded"}${controlRefs.length ? ` · ${controlRefs.join(", ")}` : ""}${threatRefs.length ? ` · ${threatRefs.join(", ")}` : ""}`,
      view: "continuousAssurance",
    });
  }
  for (const assessment of continuous?.changeImpacts ?? []) {
    hits.push({
      kind: "changeImpact", id: assessment.id, label: assessment.title,
      context: `${CHANGE_IMPACT_STATUS_LABELS[assessment.status]} · ${assessment.summary}`,
      view: "continuousAssurance",
    });
  }
  const latestKnowledge = new Map<string, NonNullable<typeof continuous>["knowledgeRevisions"][number]>();
  for (const revision of continuous?.knowledgeRevisions ?? []) latestKnowledge.set(revision.knowledgeId, revision);
  for (const revision of latestKnowledge.values()) {
    hits.push({
      kind: "attackKnowledge", id: revision.knowledgeId, label: revision.title,
      context: `${revision.description} · revision ${revision.revision} · ${revision.tags.join(", ") || "No tags"}`,
      view: "continuousAssurance",
    });
  }
  for (const record of continuous?.importRecords ?? []) {
    hits.push({
      kind: "importRecord", id: record.id, label: record.sourceName,
      context: `${record.format} · ${record.recordsAdded} added · ${record.recordsUpdated} updated`,
      view: "continuousAssurance",
    });
  }
  for (const monitor of continuous?.monitors ?? []) {
    hits.push({
      kind: "monitor", id: monitor.id, label: monitor.name,
      context: `${monitor.kind} · ${monitor.cadence} · ${monitor.status}`,
      view: "continuousAssurance",
    });
  }
  for (const finding of continuous?.monitorFindings ?? []) {
    hits.push({
      kind: "monitorFinding", id: finding.id, label: finding.title,
      context: `${finding.severity} · ${finding.status} · ${finding.detail}`,
      view: "continuousAssurance",
    });
  }
  for (const integration of continuous?.integrations ?? []) {
    hits.push({
      kind: "integration", id: integration.id, label: integration.name,
      context: `${integration.kind} · ${integration.direction} · ${integration.status}`,
      view: "continuousAssurance",
    });
  }

  return hits;
}

/** A complete display reference keeps priority if an imported ID shares its spelling.
 * Exact IDs from a handoff then rank ahead of reference prefixes, names and breadcrumbs.
 * Literal IDs take precedence when an imported ID resembles Markdown-escaped text.
 *
 * Composed from two separate `fuzzyRank` calls rather than hand-rolling
 * `fuzzyScore` comparisons directly, for two reasons: it reuses fuzzyRank's
 * own filter+sort+stable-tie-break behavior. Empty queries return a fresh
 * copy in traversal order without scoring either tier. Matches already in
 * an earlier tier are removed before context scoring, preserving relative
 * order and avoiding work whose result would otherwise be discarded.
 *
 * Demoting context-only matches (rather than matching label+context at
 * equal weight) matters specifically for search, where `context` is
 * composed of record names the user actually knows and typed — unlike the
 * command palette's `group`, a closed set of category words nobody types.
 * Matching both fields at equal weight would mean a query like "gateway"
 * surfaced not just the "Gateway" item but every asset, damage scenario,
 * threat and attack path *underneath* it too (their `context`
 * breadcrumb all start with the item's own name), drowning the one hit the
 * user actually typed for. Matching `label` only (the original design)
 * went too far the other way: "gateway firmware" for an asset named
 * "Firmware" under an item named "Gateway" — a phrasing a user who knows
 * both names would reasonably try — matched nothing at all, since neither
 * word appears complete in the asset's own label.
 */
export function rankSearchHits(hits: SearchHit[], query: string): SearchHit[] {
  if (query.length === 0) return [...hits];
  const key = query.trim();
  let byId = hits.filter(hit => hit.id === key);
  if (!byId.length && /[\\&]/.test(key)) {
    byId = hits.filter(hit => markdownReportText(hit.id) === key);
  }
  const refQuery = parseRecordRefQuery(query);
  const byRef = refQuery
    ? hits.filter((hit) => hit.ref !== undefined && recordRefMatches(hit.ref, refQuery))
        .sort((a, b) => a.ref!.localeCompare(b.ref!, undefined, { numeric: true }))
    : [];
  const exactRefs = byRef.filter(hit => hit.ref === refQuery);
  const identifiers = [...new Set([...exactRefs, ...byId, ...byRef])];
  const seen = new Set(identifiers);
  const rest = hits.filter((hit) => !seen.has(hit));
  const byLabel = fuzzyRank(query, rest, (hit) => hit.label);
  for (const hit of byLabel) seen.add(hit);
  // Label matches already have their final tier. Do not score their longer
  // context strings only to discard them afterwards. Filtering first keeps
  // the relative order used to break ties among the remaining hits.
  const byContext = fuzzyRank(query, rest.filter((hit) => !seen.has(hit)), (hit) => `${hit.label} ${hit.context}`);
  return [...identifiers, ...byLabel, ...byContext];
}

/**
 * The full query → visible-hits pipeline: flatten every kind
 * (`collectSearchHits`), then rank via `rankSearchHits`. Prefer calling
 * `collectSearchHits` once and `rankSearchHits` per keystroke directly in
 * a re-rendering caller (GlobalSearch.tsx does) rather than this function,
 * which re-traverses the whole project every call.
 */
export function searchProject(project: Project, query: string): SearchHit[] {
  return rankSearchHits(collectSearchHits(project), query);
}
