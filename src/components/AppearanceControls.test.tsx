import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ThemePreference } from "../lib/theme";

const state = vi.hoisted(() => ({ theme: "system" as ThemePreference, setTheme: vi.fn(), setDensity: vi.fn() }));
vi.mock("../lib/store-context", () => ({ useApp: () => ({ ...state, density: "comfortable" }) }));

import { AppearanceControls, ThemeButton } from "./AppearanceControls";

beforeEach(() => { vi.clearAllMocks(); state.theme = "system"; });

describe("Workbench theme control", () => {
  it.each([
    ["dark", "light", "Dark theme. Switch to light theme"],
    ["light", "system", "Light theme. Switch to system theme"],
    ["system", "dark", "System theme. Switch to dark theme"],
  ] as const)("switches %s to %s and describes the next action", (theme, next, label) => {
    const onChange = vi.fn();
    const button = ThemeButton({ theme, onChange });
    expect(button.props["aria-label"]).toBe(label);
    button.props.onClick();
    expect(onChange).toHaveBeenCalledWith(next);
  });

  it("renders one button in the header and keeps explicit choices in Settings", () => {
    const compact = renderToStaticMarkup(<AppearanceControls compact />);
    expect(compact.match(/<button\b/g)).toHaveLength(1);
    expect(compact).toContain("System theme. Switch to dark theme");
    const full = renderToStaticMarkup(<AppearanceControls />);
    expect(full).toContain('role="radiogroup" aria-label="Theme"');
    expect(full).toContain('role="radiogroup" aria-label="Density"');
    for (const label of ["Light", "Dark", "System", "Comfortable", "Compact"]) expect(full).toContain(label);
  });
});
