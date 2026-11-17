// Appearance preferences and how they resolve onto the document element.
export type ThemePreference = "dark" | "light" | "system";
export type ResolvedTheme = "dark" | "light";
export type DensityPreference = "comfortable" | "compact";

export const DEFAULT_THEME: ThemePreference = "system";
export const DEFAULT_DENSITY: DensityPreference = "comfortable";

export function nextTheme(theme: ThemePreference): ThemePreference {
  return { dark: "light", light: "system", system: "dark" }[theme] as ThemePreference;
}

const APPEARANCE_CACHE = "oxtara.appearance.v1";

/** Only non-sensitive display preferences are cached; native settings remain authoritative. */
export function readCachedAppearance(): { theme: ThemePreference; density: DensityPreference } {
  for (const key of [APPEARANCE_CACHE, "tara-agent.settings.v1"]) {
    try {
      const cached: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
      if (!cached || typeof cached !== "object" || Array.isArray(cached)) continue;
      const { theme, density } = cached as Record<string, unknown>;
      return {
        theme: theme === "light" || theme === "dark" || theme === "system" ? theme : DEFAULT_THEME,
        density: density === "compact" ? density : DEFAULT_DENSITY,
      };
    } catch { /* A missing or blocked cache does not prevent startup. */ }
  }
  return { theme: DEFAULT_THEME, density: DEFAULT_DENSITY };
}

export function cacheAppearance(theme: ThemePreference, density: DensityPreference): void {
  try { localStorage.setItem(APPEARANCE_CACHE, JSON.stringify({ theme, density })); }
  catch { /* Display preferences still apply when browser storage is unavailable. */ }
}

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
  cacheAppearance(theme, density);

  if (theme === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", theme);

  if (density === "comfortable") root.removeAttribute("data-density");
  else root.setAttribute("data-density", density);

  const resolved = resolveTheme(theme, osPrefersLight());
  document.querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", resolved === "light" ? "#ffffff" : "#0f0f0f");
}
