// Project-wide search (⌘F) — spec §4.3. `searchProject` flattens every one of
// the eleven record kinds the spec names into one `SearchHit[]`, then ranks
// that flat list against `query` via `fuzzyRank` (Task 3) exactly the way
// CommandPalette.tsx ranks `Command[]` against the palette's query: no
// separate empty-query branch here either — `fuzzyRank("")` already returns
// every hit, in traversal order, which is what makes an empty query show the
// project's full index rather than nothing (see fuzzy.ts's own docstring).
//
// Every optional slice of `Project` (`architecture`, `functionalSafety`,
// `assurance`) is read through `?? []`/`?.`, never assumed present — a
// project saved before Phase 3 added the assurance case (or before
// architecture/functional-safety existed at all) has none of these, and
// `src/lib/__fixtures__/pre-phase-3-project.json` exists specifically to
// pin that `searchProject` doesn't throw on one (search.test.ts).
import type { View } from "./store";
import type { ArchElement, Project } from "./types";
import { fuzzyRank } from "./fuzzy";

export type SearchKind =
  | "item"
  | "asset"
  | "damage"
  | "threat"
  | "attackPath"
  | "mitigation"
  | "element"
  | "flow"
  | "hazardousEvent"
  | "goal"
  | "claim";

export interface SearchHit {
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
   *  in the UI layer.
   */
  context: string;
  view: View;
}

// Display order for `searchProject`'s traversal and (via GlobalSearch's
// group-by-first-appearance, mirroring CommandPalette's `groupRanked`) for
// an empty query's result groups: items, assets, damage scenarios, threat
// scenarios, attack paths, mitigations, architecture elements, flows,
// hazardous events, goals, claims — spec §4.3's own list order.
export const SEARCH_KIND_LABELS: Record<SearchKind, string> = {
  item: "Items",
  asset: "Assets",
  damage: "Damage scenarios",
  threat: "Threat scenarios",
  attackPath: "Attack paths",
  mitigation: "Mitigations",
  element: "Architecture elements",
  flow: "Flows",
  hazardousEvent: "Hazardous events",
  goal: "Cybersecurity goals",
  claim: "Cybersecurity claims",
};

/** Breadcrumb-joins non-empty parts with the same separator throughout —
 *  factored out so every multi-ancestor `context` below (asset, damage,
 *  threat, attack path, mitigation) builds its breadcrumb identically. */
function crumb(...parts: string[]): string {
  return parts.join(" › ");
}

function elementLabel(elements: ArchElement[], id: string, fallback: string): string {
  return elements.find((element) => element.id === id)?.name ?? fallback;
}

/**
 * Flattens every searchable record in `project` into one `SearchHit[]`, in
 * spec §4.3's kind order, unranked. Split out from `searchProject` so the
 * traversal itself — the part a missing-kind mutation would hit — is a
 * single, direct, side-effect-free function; ranking is a second, separate
 * pass over its output.
 */
export function collectSearchHits(project: Project): SearchHit[] {
  const hits: SearchHit[] = [];

  for (const item of project.items) {
    hits.push({ kind: "item", id: item.id, label: item.name, context: item.description || "No description", view: "tara" });

    for (const asset of item.assets) {
      hits.push({ kind: "asset", id: asset.id, label: asset.name, context: item.name, view: "tara" });

      for (const damage of asset.damageScenarios) {
        hits.push({ kind: "damage", id: damage.id, label: damage.title, context: crumb(item.name, asset.name), view: "tara" });
      }

      for (const threat of asset.threatScenarios) {
        hits.push({ kind: "threat", id: threat.id, label: threat.title, context: crumb(item.name, asset.name), view: "tara" });

        for (const path of threat.attackPaths) {
          hits.push({
            kind: "attackPath", id: path.id, label: path.title,
            context: crumb(item.name, asset.name, threat.title), view: "tara",
          });
        }

        threat.mitigations.forEach((mitigation, index) => {
          // Mitigations are plain strings on `ThreatScenario.mitigations`,
          // not their own record with an id — `${threat.id}::mitigation-N`
          // derives a stable id from the one real id available (the parent
          // threat's), not from this hit's position in the overall result
          // list, so it stays fixed across re-ranking the same way every
          // other kind's id (already the record's own) does.
          hits.push({
            kind: "mitigation", id: `${threat.id}::mitigation-${index}`, label: mitigation,
            context: crumb(item.name, asset.name, threat.title), view: "tara",
          });
        });
      }
    }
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
    hits.push({ kind: "hazardousEvent", id: event.id, label: event.title, context: itemName, view: "safety" });
  }

  const goals = project.assurance?.goals ?? [];
  for (const goal of goals) {
    const linked = goal.threatScenarioIds.length;
    hits.push({
      kind: "goal", id: goal.id,
      label: goal.statement.trim() || "Untitled goal",
      context: `${linked} threat scenario${linked === 1 ? "" : "s"} linked`,
      view: "assurance",
    });
  }
  for (const claim of project.assurance?.claims ?? []) {
    const linkedGoal = claim.goalId ? goals.find((goal) => goal.id === claim.goalId) : undefined;
    const context = linkedGoal
      ? (linkedGoal.statement.trim() || "Untitled goal")
      : claim.goalId ? "Missing goal (deleted)" : "No goal linked";
    hits.push({ kind: "claim", id: claim.id, label: claim.statement.trim() || "Untitled claim", context, view: "assurance" });
  }

  return hits;
}

/**
 * The full query → visible-hits pipeline: flatten every kind
 * (`collectSearchHits`), then filter+rank by `query` via `fuzzyRank`
 * against each hit's `label` — the same one-field match CommandPalette
 * uses against `command.label`, and deliberately not `context` too, so a
 * result surfaces because *it* matched, not because an ancestor's name
 * happened to. `query === ""` is not special-cased here; `fuzzyRank`
 * already returns every hit, unranked, in `collectSearchHits`' traversal
 * order for that case.
 */
export function searchProject(project: Project, query: string): SearchHit[] {
  return fuzzyRank(query, collectSearchHits(project), (hit) => hit.label);
}
