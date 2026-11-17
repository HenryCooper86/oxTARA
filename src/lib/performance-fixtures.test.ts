import { expect, test } from "vitest";
import { performanceProject, PERFORMANCE_SIZES } from "../../scripts/fixtures/performance";
import { parseProjectFile } from "./project-file";
import { summarizeProject } from "./engine";

test.each(PERFORMANCE_SIZES)("%i-threat workload is deterministic, linked and accepted by the actual import validator", size => {
  const project = performanceProject(size);
  expect(project).toEqual(performanceProject(size));
  expect(parseProjectFile(JSON.stringify(project)).ok).toBe(true);
  const summary = summarizeProject(project, "max");
  expect(summary.threatCount).toBe(size);
  expect(summary.attackPathCount).toBe(size * 2);
  expect(summary.assetCount).toBe(size / 10);
  expect(summary.controlCount).toBe(size);
  expect(summary.unassessedThreatCount).toBe(0);
  const controls = new Set(project.controls.map(control => control.id));
  for (const item of project.items) for (const asset of item.assets) for (const threat of asset.threatScenarios) {
    expect(controls.has(threat.controlLinks[0].controlId)).toBe(true);
    expect(threat.attackPaths.every(path => asset.damageScenarios.some(damage => damage.id === path.damageScenarioId))).toBe(true);
  }
});
