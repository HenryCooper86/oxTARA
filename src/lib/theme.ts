// Appearance preferences and how they resolve onto the document element.
export type ThemePreference = "dark" | "light" | "system";
export type ResolvedTheme = "dark" | "light";
export type DensityPreference = "comfortable" | "compact";

export const DEFAULT_THEME: ThemePreference = "system";
export const DEFAULT_DENSITY: DensityPreference = "comfortable";

/** Dark is the product default: an unknown preference resolves to dark. */
export function resolveTheme(preference: ThemePreference | undefined, osPrefersLight: boolean): ResolvedTheme {
  if (preference === "dark") return "dark";
  if (preference === "light") return "light";
  if (preference === "system") return osPrefersLight ? "light" : "dark";
  return "dark";
}

function osPrefersLight(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: light)").matches === true;
}

/**
 * Stamps the resolved appearance onto <html>.
 *
 * `system` removes data-theme entirely so the tokens' prefers-color-scheme block
 * takes over — that block is guarded with :not([data-theme="dark"]), so leaving a
 * stale attribute behind would defeat it.
 */
export function applyAppearance(theme: ThemePreference, density: DensityPreference): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;

  if (theme === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", theme);

  if (density === "comfortable") root.removeAttribute("data-density");
  else root.setAttribute("data-density", density);

  const resolved = resolveTheme(theme, osPrefersLight());
  document.querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", resolved === "light" ? "#faf9f7" : "#0f0f0f");
}
