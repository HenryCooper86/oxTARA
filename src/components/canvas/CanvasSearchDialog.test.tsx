import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CanvasSearchDialog } from "./CanvasSearchDialog";
import { selectCanvasSearchHit } from "./canvas-search-dialog-helpers";
import type { CanvasSearchHit } from "../../lib/tara-canvas-search";

const noop = () => {};

function searchHits(): CanvasSearchHit[] {
  return [
    {
      ref: { kind: "architectureElement", id: "gateway" },
      lens: "system",
      kind: "architectureElement",
      label: "Central Gateway",
      context: "Process / ECU",
      searchText: "gateway process ecu",
      validation: "warning",
      rect: { x: 0, y: 0, width: 156, height: 76 },
    },
    {
      ref: { kind: "dataFlow", id: "telematics-link" },
      lens: "system",
      kind: "dataFlow",
      label: "Telematics link",
      context: "Central Gateway → Telematics ECU · CAN FD",
      searchText: "telematics-link CAN FD",
      validation: "none",
      rect: { x: 180, y: 0, width: 156, height: 76 },
    },
    {
      ref: { kind: "trustBoundary", id: "vehicle" },
      lens: "system",
      kind: "trustBoundary",
      label: "Vehicle network",
      context: "Trust boundary",
      searchText: "vehicle boundary",
      validation: "none",
      rect: { x: 0, y: 120, width: 400, height: 220 },
    },
  ];
}

describe("CanvasSearchDialog", () => {
  it("groups System results by object kind and renders their context and validation state", () => {
    const markup = renderToStaticMarkup(
      <CanvasSearchDialog open hits={searchHits()} onSelect={noop} onClose={noop} />,
    );

    expect(markup).toContain('role="dialog"');
    expect(markup).toContain('aria-labelledby=');
    expect(markup).toContain("Search or jump in System canvas");
    expect(markup).toContain('aria-label="Architecture elements"');
    expect(markup).toContain('aria-label="Data flows"');
    expect(markup).toContain('aria-label="Trust boundaries"');
    expect(markup).toContain("System");
    expect(markup).toContain("Central Gateway");
    expect(markup).toContain("Process / ECU");
    expect(markup).toContain("Warning");
  });

  it("gives every System object a stable listbox option id", () => {
    const markup = renderToStaticMarkup(
      <CanvasSearchDialog open hits={searchHits()} onSelect={noop} onClose={noop} />,
    );

    expect(markup).toContain('id="canvas-search-architectureElement:gateway"');
    expect(markup).toContain('id="canvas-search-dataFlow:telematics-link"');
    expect(markup).toContain('id="canvas-search-trustBoundary:vehicle"');
  });

  it("returns the exact selected System hit", () => {
    const hit = searchHits()[1];
    let selected: CanvasSearchHit | undefined;

    selectCanvasSearchHit(hit, (next) => { selected = next; });

    expect(selected).toBe(hit);
  });

  it("renders an always-mounted result-count live region", () => {
    const markup = renderToStaticMarkup(
      <CanvasSearchDialog open hits={[]} onSelect={noop} onClose={noop} />,
    );

    expect(markup).toContain('role="status"');
    expect(markup).toContain("No matching System objects");
  });
});
