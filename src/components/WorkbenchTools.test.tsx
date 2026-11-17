import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { WorkbenchTools } from "./WorkbenchTools";

describe("Workbench tools", () => {
  it("opens the existing command, project search and shortcut overlays", () => {
    const onOpen = vi.fn();
    const tools = WorkbenchTools({ hasProject: true, platform: "mac", onOpen });
    for (const button of tools.props.children) button.props.onClick();
    expect(onOpen.mock.calls).toEqual([["palette"], ["search"], ["shortcuts"]]);
  });

  it("disables project search without a project and exposes platform shortcuts", () => {
    const tools = WorkbenchTools({ hasProject: false, platform: "other", onOpen: vi.fn() });
    expect(tools.props.children[1].props.disabled).toBe(true);
    const html = renderToStaticMarkup(tools);
    expect(html).toContain('aria-keyshortcuts="Control+k"');
    expect(html).toContain('aria-label="Search commands Ctrl K"');
    expect(html).toContain('aria-label="Search this project"');
    expect(html).toContain('aria-label="Keyboard shortcuts"');
  });
});
