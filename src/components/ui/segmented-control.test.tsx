import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Field } from "./inputs";
import { SegmentedControl } from "./segmented-control";

const options = [{ value: "avoid", label: "Avoid" }, { value: "reduce", label: "Reduce" }, { value: "share", label: "Share", disabled: true }, { value: "retain", label: "Retain" }];
describe("Grouped choices", () => {
  it("labels the decision group without relabeling its first option", () => {
    const markup = renderToStaticMarkup(<Field label="Decision" group><SegmentedControl aria-label="Risk treatment decision" value="reduce" onChange={() => {}} options={options} /></Field>);
    expect(markup).toContain("<fieldset");
    expect(markup).toContain('<legend class="field-label">Decision</legend>');
    expect(markup).not.toContain("<label");
    expect(markup).toMatch(/aria-checked="true"[^>]*tabindex="0"/);
    expect(markup.match(/tabindex="0"/g)).toHaveLength(1);
  });
  it("arrow keys select and focus the next enabled option, wrapping at the end", () => {
    const onChange = vi.fn();
    const focus = vi.fn();
    const tree = SegmentedControl({ value: "reduce", onChange, options, "aria-label": "Decision" });
    const buttons = tree.props.children;
    const event = { key: "ArrowRight", preventDefault: vi.fn(), currentTarget: { parentElement: { querySelectorAll: () => [{ focus }, { focus }, { focus }, { focus }] } } };
    buttons[1].props.onKeyDown(event);
    expect(onChange).toHaveBeenLastCalledWith("retain");
    expect(focus).toHaveBeenCalledOnce();
    buttons[3].props.onKeyDown(event);
    expect(onChange).toHaveBeenLastCalledWith("avoid");
  });
  it("retains a native label for a single text field", () => {
    expect(renderToStaticMarkup(<Field label="Reviewer"><input /></Field>)).toMatch(/^<label/);
  });
});
