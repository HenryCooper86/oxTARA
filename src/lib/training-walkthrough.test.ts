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

  it("retains the newest unsaved progress across remount reads and retries storage", () => {
    const data = new Map<string, string>();
    const setItem = vi.fn((key: string, value: string) => { data.set(key, value); });
    vi.stubGlobal("localStorage", { getItem: (key: string) => data.get(key) ?? null, setItem });
    savePracticeProgress("quota", 1, { step: 1, paused: false });
    setItem.mockImplementation(() => { throw Error("quota"); });
    const newest = { step: 4, paused: true };
    expect(savePracticeProgress("quota", 1, newest)).toBe(false);
    expect(readPracticeProgress("quota", 1)).toEqual(newest);
    expect(readPracticeProgress("quota", 2)).toEqual({ step: 0, paused: false });
    expect(readPracticeProgress("different", 1)).toEqual({ step: 0, paused: false });
    setItem.mockImplementation((key, value) => { data.set(key, value); });
    expect(savePracticeProgress("quota", 1, readPracticeProgress("quota", 1))).toBe(true);
    expect(JSON.parse(data.get("oxtara.practice.v1:quota:1")!)).toEqual(newest);
  });

  it("retains stable targets during blocked storage even after records are renamed", () => {
    vi.stubGlobal("localStorage", { getItem() { throw Error("blocked"); }, setItem() { throw Error("blocked"); } });
    const sample = populateGatewayTraining(newProject({ id: "blocked-targets", name: "Practice" }));
    const targets = readPracticeTargets(sample);
    expect(savePracticeTargets(sample, targets)).toBe(false);
    sample.items[0].name = "Renamed boundary";
    sample.items[0].assets[0].name = "Renamed asset";
    expect(readPracticeTargets(sample)).toEqual(targets);
    expect(trainingSteps(sample, readPracticeTargets(sample))[1].target?.id).toBe(targets.asset);
    const nextVersion = { ...sample, trainingExample: { id: "gateway", version: 2 } };
    expect(readPracticeTargets(nextVersion).item).toBeNull();
    sample.items = [];
    expect(trainingSteps(sample, readPracticeTargets(sample))[0].target).toBeNull();
  });

  it("retains previously saved progress and renamed targets if reads later fail", () => {
    const data = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value) });
    const sample = populateGatewayTraining(newProject({ id: "failed-read", name: "Practice" }));
    const targets = readPracticeTargets(sample);
    savePracticeTargets(sample, targets);
    savePracticeProgress(sample.id, 1, { step: 4, paused: true });
    sample.items[0].name = "Renamed after saving";
    vi.spyOn(localStorage, "getItem").mockImplementation(() => { throw Error("Read blocked"); });
    expect(readPracticeProgress(sample.id, 1)).toEqual({ step: 4, paused: true });
    expect(readPracticeTargets(sample)).toEqual(targets);
    expect(savePracticeProgress(sample.id, 1, readPracticeProgress(sample.id, 1), true)).toBe(true);
    expect(JSON.parse(data.get(`oxtara.practice.v1:${encodeURIComponent(sample.id)}:1`)!).step).toBe(4);
  });

  it("does not automatically overwrite unseen stored progress or target IDs after a failed first read", () => {
    const setItem = vi.fn();
    vi.stubGlobal("localStorage", { getItem() { throw Error("Read blocked"); }, setItem });
    const sample = populateGatewayTraining(newProject({ id: "unseen-read", name: "Practice" }));
    const progress = readPracticeProgress(sample.id, 1);
    const targets = readPracticeTargets(sample);
    expect(savePracticeProgress(sample.id, 1, progress, true)).toBe(false);
    expect(savePracticeTargets(sample, targets, true)).toBe(false);
    expect(setItem).not.toHaveBeenCalled();
  });
});
