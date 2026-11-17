import { describe, expect, it } from "vitest";
import { newProject } from "./engine";
import { createReviewSnapshot, parseReviewSnapshot } from "./team-review-snapshot";

const webDigest = async (text: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))), byte => byte.toString(16).padStart(2, "0")).join("");

describe("team review snapshots", () => {
  it("binds validated assessment content while ignoring local actor selection and save timestamps", async () => {
    const project = newProject({ feasibilityMethod: "max" });
    const first = createReviewSnapshot(project);
    expect(parseReviewSnapshot(first.text).digest).toBe(first.digest);
    expect(first.digest).toBe(await webDigest(first.text));
    project.updatedAt = "2030-01-01T00:00:00.000Z";
    project.governance = { schemaVersion: 1, activeMemberId: "locally-selected-approver", members: [], reviews: [], baselines: [], auditLog: [] };
    expect(createReviewSnapshot(project).digest).toBe(first.digest);
    project.name = "Changed assessment";
    expect(createReviewSnapshot(project).digest).not.toBe(first.digest);
  });
  it("rejects malformed or ambiguous packages instead of coercing assessment data", () => {
    for (const text of ['{}', 'null', '{"kind":"oxtara-team-review","version":2}', JSON.stringify({ kind: "oxtara-team-review", version: 1, project: { id: "x", name: "x", items: null } })]) expect(() => parseReviewSnapshot(text)).toThrow();
    expect(() => createReviewSnapshot(newProject())).toThrow(/feasibility method/);
    const snapshot = JSON.parse(createReviewSnapshot(newProject({ feasibilityMethod: "max" })).text);
    snapshot.project.governance = { activeMemberId: "fake-approver" };
    expect(() => parseReviewSnapshot(JSON.stringify(snapshot))).toThrow(/local governance/i);
  });
  it("uses stable key order and retains unusual JSON keys without prototype mutation", async () => {
    const snapshot = JSON.parse(createReviewSnapshot(newProject({ feasibilityMethod: "max" })).text);
    snapshot.project.description = "Gateway 🚗";
    Object.defineProperty(snapshot.project, "__proto__", { value: { retained: true }, enumerable: true });
    const parsed = parseReviewSnapshot(JSON.stringify(snapshot));
    expect(parsed.text).toContain('"__proto__":{"retained":true}');
    expect(parsed.digest).toBe(await webDigest(parsed.text));
  });
  it("rejects inputs whose canonical number expansion exceeds the snapshot limit", () => {
    const text = createReviewSnapshot(newProject({ feasibilityMethod: "max" })).text;
    const expanded = text.replace('"project":{', `"project":{"extension":[${Array(960000).fill("1e20").join(",")}],`);
    expect(expanded.length).toBeLessThan(20 * 1024 * 1024);
    expect(() => parseReviewSnapshot(expanded)).toThrow(/20 MiB/);
  });
  it("rejects numbers that JSON parsing overflows instead of replacing them with null", () => {
    const text = createReviewSnapshot(newProject({ feasibilityMethod: "max" })).text;
    expect(() => parseReviewSnapshot(text.replace('"project":{', '"project":{"extension":1e400,'))).toThrow(/finite/);
  });
});
