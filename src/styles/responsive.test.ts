import { describe, expect, it } from "vitest";
import responsiveCss from "./responsive.css?raw";

const compactRules = responsiveCss.slice(responsiveCss.indexOf("@media (max-width: 900px)"));

describe("compact TARA workspace", () => {
  it("stacks the fixed-width item tree above the guided editor", () => {
    expect(compactRules).toMatch(/\.view-content-tara\s*\{[^}]*overflow:\s*auto/);
    expect(compactRules).toMatch(/\.tara-layout\s*\{[^}]*flex-direction:\s*column/);
    expect(compactRules).toMatch(/\.tara-left\s*\{[^}]*width:\s*100%[^}]*min-width:\s*0/);
    expect(compactRules).toMatch(/\.tara-center\s*\{[^}]*overflow:\s*visible/);
  });

  it("removes secondary topbar content that crowds the compact workspace", () => {
    expect(compactRules).toMatch(/\.topbar-project,\s*\.save-ind,\s*\.topbar\s*>\s*\.btn\s*\{[^}]*display:\s*none/);
    expect(compactRules).toMatch(/\.topbar-heading\s*\{[^}]*flex:\s*1/);
  });
});
