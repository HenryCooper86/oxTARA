import { afterEach, describe, expect, it, vi } from "vitest";
import { populateGatewayTraining } from "./training-example";
import { newProject } from "./engine";
import { trainingSteps, discoverPracticeTargets, readPracticeTargets, savePracticeTargets, readPracticeProgress, savePracticeProgress, advancePractice } from "./training-walkthrough";

afterEach(() => vi.unstubAllGlobals());

describe("Training walkthrough", () => {
  it("opens exact training records including the treatment editor without editing them", () => {
    const project = populateGatewayTraining(newProject({ name: "Practice" }));
    const before = structuredClone(project);
    const steps = trainingSteps(project);
    expect(steps).toHaveLength(6);
    expect(steps[0].target).toMatchObject({ kind: "item", id: project.items[0].id });
    expect(steps[2].target).toMatchObject({ kind: "damage", id: project.items[0].assets[0].damageScenarios[0].id });
    expect(steps[4].target).toMatchObject({ kind: "attackPath", intent: "treatment" });
    expect(steps[5].view).toBe("reports");
    expect(project).toEqual(before);
  });
  it("withholds deleted targets instead of substituting unrelated views", () => {
    const project = populateGatewayTraining(newProject({ name: "Practice" }));
    project.items = [];
    expect(trainingSteps(project).slice(0, 5).every(step => step.target === null)).toBe(true);
  });
  it("keeps stable targets after renaming and never substitutes another record after deletion", () => {
    const project = populateGatewayTraining(newProject({ name: "Practice" }));
    const targets = discoverPracticeTargets(project);
    const original = project.items[0];
    original.name = "Renamed training boundary";
    expect(trainingSteps(project, targets)[0].target?.id).toBe(original.id);
    project.items.push({ ...structuredClone(original), id: "unrelated", name: "Gateway diagnostic boundary" });
    project.items.shift();
    expect(trainingSteps(project, targets).slice(0, 5).every(step => step.target === null)).toBe(true);
  });

  it("resumes per project/version, bounds completion and tolerates corrupt or blocked storage", () => {
    const data = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value) });
    const sample = populateGatewayTraining(newProject({ id: "targets", name: "Practice" }));
    const targets = discoverPracticeTargets(sample);
    expect(savePracticeTargets(sample, targets)).toBe(true);
    sample.items[0].name = "Changed";
    expect(readPracticeTargets(sample)).toEqual(targets);
    const initial = readPracticeProgress("one", 1);
    const next = { ...advancePractice(initial), paused: true };
    expect(savePracticeProgress("one", 1, next)).toBe(true);
    expect(readPracticeProgress("one", 1)).toEqual(next);
    expect(readPracticeProgress("two", 1)).toEqual(initial);
    expect(readPracticeProgress("one", 2)).toEqual(initial);
    let progress = initial;
    for (let i = 0; i < 9; i++) progress = advancePractice(progress);
    expect(progress.step).toBe(6);
    for (const key of data.keys()) data.set(key, '{"step":99,"paused":true}');
    expect(readPracticeProgress("one", 1)).toEqual(initial);
    vi.stubGlobal("localStorage", { getItem() { throw Error("blocked"); }, setItem() { throw Error("blocked"); } });
    expect(readPracticeProgress("one", 1)).toEqual(initial);
    expect(savePracticeProgress("one", 1, next)).toBe(false);
  });
});
