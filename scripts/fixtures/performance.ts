import { newAsset, newAttackPath, newDamage, newItem, newProject, newThreat, projectMeta } from "../../src/lib/engine";
import { newControl } from "../../src/lib/controls";
import { withRecordRefs } from "../../src/lib/record-refs";
import { collectSearchHits, rankSearchHits } from "../../src/lib/search";
import { parseProjectFile } from "../../src/lib/project-file";
import { ensureProtectedProjectState, createProjectMutators, mutateProjectVia } from "../../src/lib/store-helpers";
import { createHistory } from "../../src/lib/history";
import type { Project } from "../../src/lib/types";

export const PERFORMANCE_SIZES = [100, 1000, 5000] as const;
const timestamp = "2026-01-01T00:00:00.000Z";
const description = "Synthetic gateway assessment: validate diagnostic routing authorization, network segmentation and firmware integrity under an attacker-controlled external interface. Engineering rationale and evidence remain explicit.";

/** Fixed IDs, timestamps and cross-links. No production or customer data. */
export function performanceProject(threatCount: number): Project {
  if (!Number.isInteger(threatCount) || threatCount < 10 || threatCount % 10) throw new Error("Use a positive multiple of ten threats");
  const project: Project = { ...newProject(), id: `scale-${threatCount}`, name: `Gateway scale fixture ${threatCount}`, description, vehicleType: "Synthetic connected vehicle", createdAt: timestamp, updatedAt: timestamp, feasibilityMethod: "max", items: [], controls: [] };
  for (let a = 0; a < threatCount / 10; a++) {
    if (a % 10 === 0) project.items.push({ ...newItem(), id: `item-${a / 10}`, name: `Gateway domain ${a / 10}`, description });
    const damages = [0, 1].map(d => ({ ...newDamage(), id: `damage-${a}-${d}`, title: `Routing service harm ${a}-${d}`, description, impact: { safety: 4, financial: 2, operational: 3, privacy: 1 }, impactRationale: description }));
    const asset = { ...newAsset(), id: `asset-${a}`, name: `Firmware routing policy ${a}`, description, damageScenarios: damages, threatScenarios: [] as Project["items"][number]["assets"][number]["threatScenarios"] };
    project.items[project.items.length - 1].assets.push(asset);
    project.architecture!.elements.push({ id: `element-${a}`, name: `Gateway process ${a}`, kind: "process", description, boundaries: [] });
    for (let t = 0; t < 10; t++) {
      const n = a * 10 + t;
      const control = newControl({ id: `control-${n}`, title: `Diagnostic authorization ${n}`, description, status: n % 4 ? "planned" : "verified", owner: "Synthetic test team" });
      project.controls.push(control);
      const feasibility = { elapsedTime: 3, specialistExpertise: 3, knowledge: 3, windowOfOpportunity: 3, equipment: 3 };
      const attackPaths = [0, 1].map(p => ({ ...newAttackPath({ feasibility: { ...feasibility } }), id: `path-${n}-${p}`, title: `Diagnostic ingress route ${n}-${p}`, description, damageScenarioId: damages[p].id, feasibilityRationale: description }));
      asset.threatScenarios.push({ ...newThreat(), id: `threat-${n}`, title: `Gateway routing tampering ${n}`, description, attackPaths, controlLinks: [{ controlId: control.id, attackPathIds: attackPaths.map(p => p.id) }] });
    }
    if (a) project.architecture!.flows.push({ id: `flow-${a}`, name: `Diagnostic channel ${a}`, sourceId: `element-${a - 1}`, targetId: `element-${a}`, protocol: "Ethernet", description, crossesBoundary: false, authenticated: true });
  }
  return withRecordRefs(project);
}

export interface Measurement { medianMs: number; p95Ms: number; samples: number }
export function measure(action: () => unknown, samples = 7): Measurement {
  action(); // warm JIT independently of timed samples
  const timings: number[] = [];
  for (let n = 0; n < samples; n++) {
    const started = performance.now();
    action();
    timings.push(performance.now() - started);
  }
  timings.sort((a, b) => a - b);
  return { medianMs: timings[Math.floor(samples / 2)], p95Ms: timings[Math.ceil(samples * .95) - 1], samples };
}

export function measureCore(threatCount: number) {
  const project = ensureProtectedProjectState(performanceProject(threatCount));
  const text = JSON.stringify(project);
  if (!parseProjectFile(text).ok) throw new Error("Performance fixture failed import validation");
  const hits = collectSearchHits(project);
  const currentRef = { current: project as Project | null };
  const historyRef = { current: createHistory() };
  const mutators = createProjectMutators({ currentRef, historyRef, redoBufferRef: { current: [] }, applyCurrent: next => { currentRef.current = next; }, scheduleSave: () => {}, syncHistoryFlags: () => {} });
  const measurements = {
    parseAndValidate: measure(() => { const parsed = parseProjectFile(text); if (!parsed.ok) throw new Error(parsed.error); }),
    loadAndSummarize: measure(() => projectMeta(ensureProtectedProjectState(JSON.parse(text)), "max")),
    edit: measure(() => mutateProjectVia(mutators.updateProject, p => { p.items[0].description = `${description} Edited.`; }, "Edit description")),
    summarize: measure(() => projectMeta(project, "max")),
    collectSearch: measure(() => collectSearchHits(project)),
    queryLabel: measure(() => rankSearchHits(hits, "gateway")),
    queryContext: measure(() => rankSearchHits(hits, "gateway firmware")),
    queryReference: measure(() => rankSearchHits(hits, "AP-10")),
    serialize: measure(() => JSON.stringify(project)),
  };
  return { threats: threatCount, assets: threatCount / 10, paths: threatCount * 2, controls: threatCount, searchableRecords: hits.length, utf8Bytes: new TextEncoder().encode(text).byteLength, measurements };
}
