// Theme and density selection. Both persist immediately through AiSettings —
// see setTheme/setDensity in ../lib/store.tsx.
import { useApp } from "../lib/store";
import { SegmentedControl } from "./ui";
import { IconMoon, IconSun, IconSystemTheme } from "./icons";

const THEME_OPTIONS = [
  { value: "light" as const, label: "Light" },
  { value: "dark" as const, label: "Dark" },
  { value: "system" as const, label: "System" },
];

const THEME_ICON_OPTIONS = [
  {
    value: "light" as const,
    label: <IconSun size={16} weight="bold" aria-hidden="true" />,
    ariaLabel: "Light theme",
    title: "Light theme",
  },
  {
    value: "dark" as const,
    label: <IconMoon size={16} weight="bold" aria-hidden="true" />,
    ariaLabel: "Dark theme",
    title: "Dark theme",
  },
  {
    value: "system" as const,
    label: <IconSystemTheme size={16} weight="bold" aria-hidden="true" />,
    ariaLabel: "Use system theme",
    title: "Use system theme",
  },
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
      options={compact ? THEME_ICON_OPTIONS : THEME_OPTIONS}
      className={compact ? "theme-segmented" : ""}
    />
  );

  if (compact) {
    return <div className="appearance-controls appearance-controls-compact">{themeControl}</div>;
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
