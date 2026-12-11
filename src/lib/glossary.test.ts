import { describe, expect, it } from "vitest";
import { GLOSSARY, type GlossaryEntry } from "./glossary";

describe("glossary", () => {
  const entries = Object.entries(GLOSSARY) as [string, GlossaryEntry][];

  it("covers the vocabulary the UI relies on", () => {
    for (const key of ["hara", "sec", "asil", "qm", "ftti", "safeState", "vex", "bom", "sealedRecord", "attackPotential", "cal"]) {
      expect(Object.keys(GLOSSARY)).toContain(key);
    }
  });

  it.each(entries)("%s has a term, expansion and a one-sentence definition", (_key, e) => {
    expect(e.term.trim()).not.toBe("");
    expect(e.expansion.trim()).not.toBe("");
    const d = e.definition.trim();
    expect(d.length).toBeGreaterThan(10);
    expect(d).toMatch(/\.$/);
    // Exactly one sentence: no sentence break before the final full stop.
    expect(d.slice(0, -1)).not.toMatch(/\.\s+[A-Z]/);
    if (e.clause !== undefined) expect(e.clause.trim()).not.toBe("");
  });
});
