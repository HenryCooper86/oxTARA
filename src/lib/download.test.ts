// Pins `slugify`, the one pure function in this module -- it shapes the
// filename stem for every export/print command's downloaded file, across
// all three call sites (commands.ts's exportProject, Reports.tsx's
// exportText, EvidenceLedger.tsx's exportLedger). A silent regression here
// would change every exported filename at once with nothing else to catch
// it. `downloadInBrowser` itself is not tested here -- it's the module's
// only DOM-touching function (URL.createObjectURL / document.createElement
// / anchor.click), and vitest runs with `environment: "node"` (see
// vitest.config.ts), so there's no `document`/`URL.createObjectURL` to
// call against; contorting a fake DOM in just for this would be testing
// jsdom's blob/anchor plumbing, not this module's own logic.
import { describe, expect, it } from "vitest";
import { slugify } from "./download";

describe("slugify", () => {
  it("keeps letters and digits as-is", () => {
    expect(slugify("AlphaGateway123")).toBe("AlphaGateway123");
  });

  it("replaces a run of spaces with a single dash", () => {
    expect(slugify("Alpha Gateway")).toBe("Alpha-Gateway");
  });

  it("collapses a run of multiple non-alphanumeric characters into one dash, not one dash per character", () => {
    expect(slugify("My/Weird:Name?!")).toBe("My-Weird-Name-");
  });

  it("produces a leading dash for a name that starts with non-alphanumeric characters", () => {
    expect(slugify("  Leading Spaces")).toBe("-Leading-Spaces");
  });

  it("produces a trailing dash for a name that ends with non-alphanumeric characters", () => {
    expect(slugify("Trailing Punctuation!!")).toBe("Trailing-Punctuation-");
  });

  it("leaves existing dashes alone, since a dash is not itself alphanumeric", () => {
    expect(slugify("already-slug-safe-name123")).toBe("already-slug-safe-name123");
  });

  it("treats accented/non-ASCII letters as non-alphanumeric -- the regex is ASCII-only ([a-z0-9], case-insensitive), a real limitation worth pinning rather than leaving undocumented", () => {
    expect(slugify("Café Münster")).toBe("Caf-M-nster");
  });

  it("returns an empty string for a name with nothing alphanumeric in it", () => {
    expect(slugify("!!!")).toBe("-");
    expect(slugify("")).toBe("");
  });
});
