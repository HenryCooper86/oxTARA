// Theme and density selection. Both persist immediately through AiSettings —
// see setTheme/setDensity in ../lib/store.tsx.
import { nextTheme, type ThemePreference } from "../lib/theme";
import { useApp } from "../lib/store-context";
import { SegmentedControl } from "./ui";
import { IconMoon, IconSun, IconSystemTheme } from "./icons";

const THEME_OPTIONS = [
  { value: "light" as const, label: "Light" },
  { value: "dark" as const, label: "Dark" },
  { value: "system" as const, label: "System" },
];

const THEME_ICONS = { light: IconSun, dark: IconMoon, system: IconSystemTheme };
const THEME_LABELS = { light: "Light", dark: "Dark", system: "System" };

export function ThemeButton({ theme, onChange }: { theme: ThemePreference; onChange: (theme: ThemePreference) => void }) {
  const next = nextTheme(theme);
  const Icon = THEME_ICONS[theme];
  const description = `${THEME_LABELS[theme]} theme. Switch to ${next} theme`;
  return (
    <button type="button" className="icon-btn theme-cycle" title={description} aria-label={description} onClick={() => onChange(next)}>
      <Icon size={16} aria-hidden="true" />
    </button>
  );
}

const DENSITY_OPTIONS = [
  { value: "comfortable" as const, label: "Comfortable" },
  { value: "compact" as const, label: "Compact" },
];

/**
 * `compact` renders the theme toggle alone (topbar). The full control — theme
 * plus density, each with a visible label — is for the Settings "Appearance"
 * section.
 */
export function AppearanceControls({ compact = false }: { compact?: boolean }) {
  const app = useApp();

  const themeControl = (
    <SegmentedControl
      aria-label="Theme"
      value={app.theme}
      onChange={app.setTheme}
      options={THEME_OPTIONS}
    />
  );

  if (compact) {
    return <div className="appearance-controls appearance-controls-compact"><ThemeButton theme={app.theme} onChange={app.setTheme} /></div>;
  }

  return (
    <div className="appearance-controls">
      {/*
        Not <Field>: Field renders a <label> with no `for`, which HTML implicitly
        associates with its first labelable descendant — here, SegmentedControl's
        first <button role="radio">. Clicking the "Theme"/"Density" text (or its
        hint) would then synthesize a click on that first option ("Light" /
        "Comfortable") regardless of the current selection. SegmentedControl
        already carries its own `aria-label`, so it needs no label association at
        all — a plain div reusing `.field` gives the same visual treatment without
        the (illusory) label semantics.
      */}
      <div className="field">
        <span className="field-label">Theme</span>
        {themeControl}
        <span className="field-hint">System follows your OS appearance and updates live.</span>
      </div>
      <div className="field">
        <span className="field-label">Density</span>
        <SegmentedControl
          aria-label="Density"
          value={app.density}
          onChange={app.setDensity}
          options={DENSITY_OPTIONS}
        />
        <span className="field-hint">Compact tightens spacing across every workspace.</span>
      </div>
    </div>
  );
}
