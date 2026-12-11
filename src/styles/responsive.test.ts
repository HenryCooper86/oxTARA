import { describe, expect, it } from "vitest";
import responsiveCss from "./responsive.css?raw";

const compactRules = responsiveCss.slice(responsiveCss.indexOf("@media (max-width: 900px)"));
const mediumCanvasRules = responsiveCss.slice(
  responsiveCss.indexOf("@media (max-width: 1600px)"),
  responsiveCss.indexOf("@media (max-width: 1450px)"),
);
const drawerRules = responsiveCss.slice(
  responsiveCss.indexOf("@media (max-width: 1180px)"),
  responsiveCss.indexOf("@media (max-width: 900px)"),
);

describe("compact TARA workspace", () => {
  it("stacks the fixed-width item tree above the guided editor", () => {
    expect(compactRules).toMatch(/\.view-content-tara\s*\{[^}]*overflow:\s*auto/);
    expect(compactRules).toMatch(/\.tara-layout\s*\{[^}]*flex-direction:\s*column/);
    expect(compactRules).toMatch(/\.tara-left\s*\{[^}]*width:\s*100%[^}]*min-width:\s*0/);
    expect(compactRules).toMatch(/\.tara-center\s*\{[^}]*overflow:\s*visible/);
  });

  it("removes secondary topbar content without hiding save status in the footer", () => {
    expect(compactRules).toMatch(/\.topbar-project,\s*\.topbar-crumb-sep,\s*\.topbar\s*>\s*\.btn\s*\{[^}]*display:\s*none/);
    expect(compactRules).not.toMatch(/\.save-ind[^}]*display:\s*none/);
    expect(compactRules).toMatch(/\.topbar-heading\s*\{[^}]*flex:\s*1/);
  });
});

describe("responsive TARA Canvas", () => {
  it("uses two stable command rows before the medium desktop toolbar can cramp", () => {
    expect(responsiveCss).toContain("@media (max-width: 1600px)");
    expect(mediumCanvasRules).toMatch(/\.tara-canvas-workspace\s*\{[^}]*grid-template-rows:\s*auto\s+minmax\(0,\s*1fr\)\s+34px/);
    expect(mediumCanvasRules).toMatch(/\.tara-canvas-commandbar\s*\{[^}]*flex-direction:\s*column/);
    expect(mediumCanvasRules).toMatch(/\.tara-canvas-lenses\s*\{[^}]*overflow-x:\s*auto/);
    expect(mediumCanvasRules).toMatch(/\.tara-canvas-commandbar-control-row\s*\{[^}]*width:\s*100%/);
  });

  it("moves the inspector into an anchored workspace drawer at 1180px", () => {
    expect(drawerRules).toMatch(/\.tara-canvas-inspector\s*\{[^}]*position:\s*absolute[^}]*right:\s*0/);
    expect(drawerRules).toMatch(/\.tara-canvas-grid\s*\{[^}]*position:\s*relative/);
  });

  it("contains the full command deck at the supported 1080px native window", () => {
    expect(drawerRules).toMatch(/\.tara-canvas-commandbar\s*\{[^}]*gap:\s*4px/);
    expect(drawerRules).toMatch(/\.tara-canvas-lenses\s*\{[^}]*overflow-x:\s*auto/);
    expect(drawerRules).toMatch(/\.tara-canvas-search\s*\{[^}]*width:\s*34px[^}]*flex:\s*0\s+0\s+34px/);
    expect(drawerRules).toMatch(/\.tara-canvas-search\s+span,\s*\.tara-canvas-search\s+kbd\s*\{[^}]*display:\s*none/);
    expect(drawerRules).toMatch(/\.tara-canvas-saved-view-selector\s*\{[^}]*max-width:\s*112px/);
    expect(drawerRules).toMatch(/\.tara-canvas-command-actions\s*\{[^}]*flex:\s*0\s+0\s+auto/);
  });

  it("keeps the canvas visible with overlay panels and scrollable lenses at 900px", () => {
    expect(compactRules).toMatch(/\.tara-canvas-rail,\s*\.tara-canvas-inspector\s*\{[^}]*position:\s*absolute/);
    expect(compactRules).toMatch(/\.tara-canvas-surface\s*\{[^}]*min-width:\s*0/);
    expect(compactRules).toMatch(/\.tara-canvas-lenses\s*\{[^}]*overflow-x:\s*auto/);
    expect(compactRules).toMatch(/\.tara-canvas-validation\s*\{[^}]*display:\s*flex/);
  });
});
