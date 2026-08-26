import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  CanvasObjectPicker,
  filterCanvasObjectTargets,
  selectCanvasObjectTarget,
  type CanvasObjectTarget,
} from "./CanvasObjectPicker";

function targets(): CanvasObjectTarget[] {
  return [
    { ref: { kind: "architectureElement", id: "gateway" }, label: "Central Gateway", kindLabel: "Processes / ECUs" },
    { ref: { kind: "architectureElement", id: "brakes" }, label: "Braking ECU", kindLabel: "Processes / ECUs" },
    { ref: { kind: "trustBoundary", id: "vehicle" }, label: "Vehicle perimeter", kindLabel: "Trust boundaries" },
  ];
}

describe("CanvasObjectPicker", () => {
  it("wraps the shared editable listbox and groups the supplied compatible targets", () => {
    const markup = renderToStaticMarkup(
      <CanvasObjectPicker open targets={targets()} onSelect={() => {}} onClose={() => {}} />,
    );
    expect(markup).toContain('role="dialog"');
    expect(markup).toContain("Connect to…");
    expect(markup).toContain('role="combobox"');
    expect(markup).toContain('aria-activedescendant="canvas-target-architectureElement:gateway"');
    expect(markup).toContain('role="group" aria-label="Processes / ECUs"');
    expect(markup).toContain('role="group" aria-label="Trust boundaries"');
    expect(markup).toContain('autofocus=""');
  });

  it("filters only within the compatible targets it was handed", () => {
    const compatible = targets();
    expect(filterCanvasObjectTargets(compatible, "brak").map(({ ref }) => ref.id)).toEqual(["brakes"]);
    expect(filterCanvasObjectTargets(compatible, "trust bound").map(({ ref }) => ref.id)).toEqual(["vehicle"]);
  });

  it("returns exactly the selected target reference without deriving a replacement", () => {
    const selectedTarget = targets()[2];
    let selected: unknown = null;
    selectCanvasObjectTarget(selectedTarget, (ref) => { selected = ref; });
    expect(selected).toBe(selectedTarget.ref);
  });

  it("keeps the live result status mounted when there are no supplied targets", () => {
    const markup = renderToStaticMarkup(
      <CanvasObjectPicker open targets={[]} onSelect={() => {}} onClose={() => {}} />,
    );
    expect(markup).toContain('role="status"');
    expect(markup).toContain("No compatible targets");
  });
});
