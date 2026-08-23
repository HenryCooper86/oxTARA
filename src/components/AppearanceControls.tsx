// Theme and density selection. Both persist immediately through AiSettings —
// see setTheme/setDensity in ../lib/store.tsx.
import { useApp } from "../lib/store";
import { Field, SegmentedControl } from "./ui";

const THEME_OPTIONS = [
  { value: "light" as const, label: "Light" },
  { value: "dark" as const, label: "Dark" },
  { value: "system" as const, label: "System" },
];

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
    return <div className="appearance-controls appearance-controls-compact">{themeControl}</div>;
  }

  return (
    <div className="appearance-controls">
      <Field label="Theme" hint="System follows your OS appearance and updates live.">
        {themeControl}
      </Field>
      <Field label="Density" hint="Compact tightens spacing across every workspace.">
        <SegmentedControl
          aria-label="Density"
          value={app.density}
          onChange={app.setDensity}
          options={DENSITY_OPTIONS}
        />
      </Field>
    </div>
  );
}
