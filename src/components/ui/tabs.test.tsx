import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Tabs } from "./tabs";

const entries = [{ id: "one", label: "First" }, { id: "two", label: "Second" }, { id: "three", label: "Third", disabled: true }];
describe("accessible tab groups", () => {
  it("names the tab group and gives only its selected available tab a tab stop", () => {
    const html = renderToStaticMarkup(<Tabs tabs={entries} active="two" onChange={() => {}} panelId="example-panel" label="Example sections" />);
    expect(html).toContain('aria-label="Example sections"');
    expect(html.match(/tabindex="0"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-selected="true"[^>]*tabindex="0"/);
    expect(html).toContain('disabled=""');
  });
  it("connects every tab to the shared active panel with stable unique names", () => {
    const html = renderToStaticMarkup(<Tabs tabs={entries} active="one" onChange={() => {}} panelId="example-panel" label="Example sections" />);
    expect(html).toContain('id="example-panel-tab-one"');
    expect(html.match(/aria-controls="example-panel"/g)).toHaveLength(3);
    expect(html).toContain('id="example-panel-tab-two"');
  });
});
