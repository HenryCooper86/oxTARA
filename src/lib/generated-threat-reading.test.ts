import { afterEach, describe, expect, it, vi } from "vitest";
import { generateThreatsFromArchitecture } from "./dfd";
import { isThreatRead, markThreatRead, nextUnreadThreat, loadThreatReading, saveThreatReading } from "./generated-threat-reading";

const findings = () => generateThreatsFromArchitecture({
  elements: [
    { id: "source", name: "Diagnostic tool", kind: "externalInteractor", description: "", boundaries: [] },
    { id: "target", name: "Gateway", kind: "process", description: "", boundaries: ["Vehicle"] },
  ],
  flows: [{ id: "flow", name: "Diagnostics", sourceId: "source", targetId: "target", protocol: "UDS", crossesBoundary: true, authenticated: false, description: "" }],
});
afterEach(() => vi.unstubAllGlobals());

describe("Generated threat reading", () => {
  it("records reading without mutating a finding and invalidates changes", () => {
    const threat = findings()[0];
    const before = structuredClone(threat);
    const state = markThreatRead({}, threat, true);
    expect(isThreatRead(state, threat)).toBe(true);
    expect(isThreatRead(state, { ...threat, rulePackVersion: "new-version" })).toBe(false);
    expect(isThreatRead(state, { ...threat, description: "Changed context" })).toBe(false);
    expect(isThreatRead(markThreatRead(state, threat, false), threat)).toBe(false);
    expect(threat).toEqual(before);
  });
  it("walks only supplied results, wraps and stops when everything is read", () => {
    const threats = findings();
    expect(threats.length).toBeGreaterThan(1);
    const read = markThreatRead({}, threats[0], true);
    expect(nextUnreadThreat(threats, read, threats[0].id)?.id).toBe(threats[1].id);
    expect(nextUnreadThreat([threats[0]], read, threats[0].id)).toBeNull();
    expect(nextUnreadThreat(threats, {}, threats[threats.length - 1].id)?.id).toBe(threats[0].id);
    expect(nextUnreadThreat([], {}, null)).toBeNull();
  });
  it("isolates projects, prunes absent findings and tolerates corrupt/blocked storage", () => {
    const data = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value) });
    const threats = findings();
    const read = markThreatRead({}, threats[0], true);
    expect(saveThreatReading("one", read, threats)).toBe(true);
    expect(isThreatRead(loadThreatReading("one"), threats[0])).toBe(true);
    expect(loadThreatReading("two")).toEqual({});
    saveThreatReading("one", read, []);
    expect(loadThreatReading("one")).toEqual({});
    for (const key of data.keys()) data.set(key, '{"bad":1}');
    expect(loadThreatReading("one")).toEqual({});
    vi.stubGlobal("localStorage", { getItem() { throw Error("blocked"); }, setItem() { throw Error("blocked"); } });
    expect(loadThreatReading("one")).toEqual({});
    expect(saveThreatReading("one", read, threats)).toBe(false);
  });
});
