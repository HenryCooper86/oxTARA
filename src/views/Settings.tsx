import { TeamReviewSettings } from "../components/TeamApprovals";
// Settings: provider pool, routing, and analysis options
import React, { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { isTauri, useApp } from "../lib/store-context";
import { testProvider } from "../lib/ai";
import { AppearanceControls } from "../components/AppearanceControls";
import { riskModelSummary } from "../lib/risk-model";
import { describeAttackPotentialAdaptation } from "../lib/feasibility-method";
import { checkForUpdates } from "../lib/updater";
import {
  OFFLINE_PROVIDER_ID,
  PROVIDER_PRESETS,
  activeProvider,
  createProviderFromPreset,
  providerLabel,
} from "../lib/providers";
import type { AiProviderConfig, AiProviderProtocol, FeasibilityMethod } from "../lib/types";
import {
  Button,
  Card,
  Field,
  Modal,
  Pill,
  Select,
  TagInput,
  Term,
  TextArea,
  TextInput,
  Toggle,
} from "../components/ui";
import { IconCheck, IconEdit, IconPlus, IconSparkle, IconTrash, IconWarning } from "../components/icons";
import { confirmAction } from "../lib/confirm";

type TestResult = { ok: boolean; detail: string; models?: string[]; latencyMs?: number };

const PROTOCOL_OPTIONS = [
  { value: "openai-compatible", label: "OpenAI-compatible" },
  { value: "anthropic", label: "Anthropic Messages API" },
  { value: "gemini", label: "Google Gemini API" },
  { value: "ollama", label: "Ollama native API" },
];

function isKeyOptional(provider: AiProviderConfig) {
  return provider.protocol === "ollama" || /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(provider.baseUrl);
}

// Attack potential is the default for NEW analyses because it is ISO/SAE 21434
// Annex G's own approach. Existing analyses keep the method they were rated under.
const FEASIBILITY_OPTIONS: { value: FeasibilityMethod; label: string }[] = [
  { value: "max", label: "Maximum of the five metrics (conservative)" },
  { value: "average", label: "Average of the five metrics" },
  { value: "attackPotential", label: "ISO/SAE 21434 Annex G-derived attack potential (5-level adaptation) (default)" },
];

function AnnexGAdaptation() {
  const adaptation = describeAttackPotentialAdaptation();
  return (
    <details className="annex-g-adaptation">
      <summary>How Annex G is adapted</summary>
      <p>{adaptation.note}</p>
      <table className="table">
        <caption>Points per factor at each oxTARA level</caption>
        <thead><tr><th scope="col">Factor</th>{[1, 2, 3, 4, 5].map((level) => <th key={level} scope="col">Level {level}</th>)}</tr></thead>
        <tbody>
          {adaptation.factors.map((factor) => (
            <tr key={factor.metric}><th scope="row">{factor.label}</th>{factor.points.map((points, i) => <td key={i}>{points}</td>)}</tr>
          ))}
        </tbody>
      </table>
      <table className="table">
        <caption>Total points to feasibility rating</caption>
        <thead><tr><th scope="col">Total points</th><th scope="col">Feasibility rating</th><th scope="col">Annex G band</th></tr></thead>
        <tbody>
          {adaptation.bands.map((band) => (
            <tr key={band.rating}><td>{band.range}</td><td>{band.rating}</td><td>{band.annexG}</td></tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

function SoftwareUpdatesCard() {
  const app = useApp();
  const [state, setState] = useState<{ busy: boolean; message: string }>({ busy: false, message: "" });
  const check = async () => {
    if (state.busy) return;
    setState({ busy: true, message: "Checking…" });
    const result = await checkForUpdates();
    if (!result.ok) {
      setState({ busy: false, message: result.reason });
      return;
    }
    setState({ busy: true, message: `Update ${result.version} found — downloading and installing…` });
    try {
      await result.install();
    } catch (error) {
      const reason = `Install failed: ${error instanceof Error ? error.message : String(error)}`;
      setState({ busy: false, message: reason });
      app.toast(reason, "error");
    }
  };
  return (
    <div className="settings-toggle-row">
      <div>
        <b>Check for updates</b>
        <p>{state.message || "On demand, from the project's GitHub releases. No release published yet reads as “no update available”."}</p>
      </div>
      <Button variant="subtle" size="sm" disabled={state.busy} onClick={() => void check()}>{state.busy ? "Checking…" : "Check for updates"}</Button>
    </div>
  );
}

function AboutCard() {
  // The desktop bundle knows its own version; the dev browser has no Tauri runtime to
  // ask, so it degrades to the same "browser preview" label the save bar already uses.
  const [version, setVersion] = useState("");
  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    getVersion().then(
      (v) => { if (active) setVersion(v); },
      () => { /* a desktop build that cannot report its version shows the name alone */ },
    );
    return () => { active = false; };
  }, []);
  const label = version || (isTauri() ? "" : "Browser preview");
  return (
    <Card title="About">
      <div className="small muted text-relaxed">
        <b>oxTARA{label && ` ${label}`}</b> — AI-assisted automotive cybersecurity Threat Analysis and Risk Assessment per ISO/SAE 21434.
        The built-in automotive knowledge base remains available when every external provider is disabled or offline.
        This tool supports cybersecurity analysis and does not constitute a safety or certification assessment.
        What changed in each release is in the changelog (<code>CHANGELOG.md</code>); the Tata engineer pilot &amp; quick start guide (<code>docs/product/tata-engineer-pilot.md</code>) walks through a first analysis.
      </div>
    </Card>
  );
}

export function Settings() {
  const app = useApp();
  const settings = app.settings;
  const selected = activeProvider(settings);
  const remoteProviders = settings.providers.filter((provider) => provider.protocol !== "offline");
  const enabledProviders = remoteProviders.filter((provider) => provider.enabled);
  const [presetId, setPresetId] = useState("ollama");
  const [editing, setEditing] = useState<AiProviderConfig | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, TestResult>>({});
  const secureDesktopStorage = isTauri();

  const updateProvider = (provider: AiProviderConfig) => {
    const exists = settings.providers.some((item) => item.id === provider.id);
    const providers = exists
      ? settings.providers.map((item) => item.id === provider.id ? provider : item)
      : [...settings.providers, provider];
    app.updateSettings({ providers });
    setEditing(null);
    setIsNew(false);
    app.toast(exists ? `${provider.name} updated` : `${provider.name} added`, "success");
  };

  const beginAdd = () => {
    setEditing(createProviderFromPreset(presetId));
    setIsNew(true);
  };

  const removeProvider = async (provider: AiProviderConfig) => {
    // Irreversible: drops the profile and its stored credential reference and,
    // when active, flips the app back to offline — same confirm-the-loss
    // pattern as Dashboard's project delete.
    if (!await confirmAction({
      title: "Delete provider?",
      message: `Delete provider "${provider.name}"? Its profile and stored credential reference are removed${settings.activeProviderId === provider.id ? " and analysis falls back to offline" : ""}. This cannot be undone.`,
      confirmLabel: "Delete provider",
    })) return;
    const providers = settings.providers.filter((item) => item.id !== provider.id);
    app.updateSettings({
      providers,
      activeProviderId: settings.activeProviderId === provider.id ? OFFLINE_PROVIDER_ID : settings.activeProviderId,
    });
    setTestResults((results) => {
      const next = { ...results };
      delete next[provider.id];
      return next;
    });
    app.toast(`${provider.name} removed`, "info");
  };

  const toggleProvider = (provider: AiProviderConfig, enabled: boolean) => {
    const providers = settings.providers.map((item) => item.id === provider.id ? { ...item, enabled } : item);
    app.updateSettings({
      providers,
      activeProviderId: !enabled && settings.activeProviderId === provider.id ? OFFLINE_PROVIDER_ID : settings.activeProviderId,
    });
  };

  const runTest = async (provider: AiProviderConfig) => {
    // One shared testingId drives every card's spinner, so only one test can
    // be in flight: a second click must be ignored, otherwise the first
    // test's completion would clear the id and re-enable that button
    // mid-flight, allowing duplicate requests.
    if (testingId) return;
    setTestingId(provider.id);
    setTestResults((results) => {
      const next = { ...results };
      delete next[provider.id];
      return next;
    });
    try {
      const result = await testProvider(provider);
      setTestResults((results) => ({ ...results, [provider.id]: result }));
    } finally {
      // In a finally so a rejection can't leave the spinner stuck forever.
      setTestingId(null);
    }
  };

  const chooseDiscoveredModel = (provider: AiProviderConfig, model: string) => {
    const updated = { ...provider, model };
    app.updateSettings({ providers: settings.providers.map((item) => item.id === provider.id ? updated : item) });
    app.toast(`${model} selected for ${provider.name}`, "success");
  };

  return (
    <div className="settings-card col">
      <Card title="Appearance" subtitle="Theme and density are per-device preferences — they save immediately, with no separate Save step.">
        <AppearanceControls />
      </Card>

      <TeamReviewSettings />

      <Card title="Software updates" subtitle="Checks are manual — oxTARA never phones home on its own. Update packages are verified against the key embedded in the app.">
        <SoftwareUpdatesCard />
      </Card>

      <Card title="Analysis defaults" subtitle="Captured on this device — Reports → Risk matrix → Default for new analyses.">
        <div className="settings-toggle-row">
          <div>
            <b>Default risk model for new analyses</b>
            <p>{app.defaultRiskModel ? riskModelSummary(app.defaultRiskModel) : "None — new analyses use the oxTARA built-in matrix."}</p>
          </div>
          {app.defaultRiskModel && <Button variant="ghost" size="sm" onClick={() => { app.setDefaultRiskModel(null); app.toast("Default risk model cleared", "success"); }}>Clear</Button>}
        </div>
        <div className="settings-toggle-row">
          <div>
            <b>Device control library</b>
            <p>{app.controlLibrary.length ? `${app.controlLibrary.length} reusable control${app.controlLibrary.length === 1 ? "" : "s"} saved from your analyses — Threat library → Control library.` : "Empty — save a control worth reusing from any analysis's controls register."}</p>
          </div>
          {app.controlLibrary.length > 0 && <Button variant="ghost" size="sm" onClick={() => { app.clearControlLibrary(); app.toast("Control library cleared", "success"); }}>Clear</Button>}
        </div>
      </Card>

      <Card title="Continuous operations" subtitle="Behaviour while oxTARA is open — saved immediately.">
        <div className="settings-toggle-row">
          <div>
            <b>Run due assurance monitors automatically</b>
            <p>Active daily/weekly monitors run through the same sealed path as “Run now” once their cadence elapses; each run toasts.</p>
          </div>
          <Toggle
            checked={app.settings.monitorScheduling !== false}
            onChange={(enabled) => {
              app.updateSettings({ monitorScheduling: enabled ? undefined : false });
              void app.saveSettingsNow();
            }}
            ariaLabel="Run due assurance monitors automatically"
          />
        </div>
      </Card>

      <Card
        title="Keyboard shortcuts"
        subtitle="Every binding in oxTARA, grouped by what it does — also reachable any time by pressing ? or from the command palette."
        actions={<Button variant="subtle" onClick={() => app.openOverlay("shortcuts")}>View shortcuts</Button>}
      />

      <div className="settings-heading">
        <div>
          <div className="eyebrow">Intelligence runtime</div>
          <h1>Model providers</h1>
          <p>Keep oxTARA useful offline, or connect multiple cloud and local models with controlled fallback.</p>
        </div>
        <div className="settings-active-model">
          <span className={`status-dot ${selected.protocol === "offline" ? "status-dot-offline" : ""}`} />
          <div>
            <span>Active provider</span>
            <b>{selected.name}</b>
          </div>
        </div>
      </div>

      <div className="provider-summary">
        <div><b>{remoteProviders.length}</b><span>Configured</span></div>
        <div><b>{enabledProviders.length}</b><span>Enabled</span></div>
        <div><b>{settings.routingMode === "priority" ? "Fallback" : "Manual"}</b><span>Routing</span></div>
        <div><b>{selected.model || "Built-in"}</b><span>Current model</span></div>
      </div>

      <Card
        title="Provider pool"
        subtitle="Profiles stay on this device. Add Ollama or LM Studio now without an API key."
        actions={
          <div className="provider-add">
            <Select
              aria-label="Provider preset"
              value={presetId}
              onChange={(event) => setPresetId(event.target.value)}
              options={PROVIDER_PRESETS.map((preset) => ({ value: preset.id, label: preset.name }))}
            />
            <Button variant="accent" icon={<IconPlus size={15} />} onClick={beginAdd}>Add</Button>
          </div>
        }
      >
        <div className="provider-list">
          <ProviderCard
            provider={settings.providers.find((provider) => provider.id === OFFLINE_PROVIDER_ID)!}
            active={settings.activeProviderId === OFFLINE_PROVIDER_ID}
            testResult={testResults[OFFLINE_PROVIDER_ID]}
            testing={testingId === OFFLINE_PROVIDER_ID}
            onActivate={() => app.updateSettings({ activeProviderId: OFFLINE_PROVIDER_ID })}
            onTest={() => void runTest(settings.providers.find((provider) => provider.id === OFFLINE_PROVIDER_ID)!)}
          />

          {remoteProviders.map((provider) => (
            <ProviderCard
              key={provider.id}
              provider={provider}
              active={settings.activeProviderId === provider.id}
              testResult={testResults[provider.id]}
              testing={testingId === provider.id}
              onActivate={() => app.updateSettings({ activeProviderId: provider.id })}
              onToggle={(enabled) => toggleProvider(provider, enabled)}
              onEdit={() => { setEditing(provider); setIsNew(false); }}
              onDelete={() => removeProvider(provider)}
              onTest={() => void runTest(provider)}
              onChooseModel={(model) => chooseDiscoveredModel(provider, model)}
            />
          ))}
        </div>
      </Card>

      <Card title="Routing policy" subtitle="Borrowed from mature agent runtimes, simplified for predictable TARA work.">
        <div className="routing-options">
          <label className={`routing-option ${settings.routingMode === "manual" ? "selected" : ""}`}>
            <input
              type="radio"
              name="routing"
              checked={settings.routingMode === "manual"}
              onChange={() => app.updateSettings({ routingMode: "manual" })}
            />
            <span><b>Manual selection</b><small>Only use the active provider. Best for repeatable assessments.</small></span>
          </label>
          <label className={`routing-option ${settings.routingMode === "priority" ? "selected" : ""}`}>
            <input
              type="radio"
              name="routing"
              checked={settings.routingMode === "priority"}
              onChange={() => app.updateSettings({ routingMode: "priority" })}
            />
            <span><b>Priority fallback</b><small>If a provider fails before emitting text, try the next enabled profile.</small></span>
          </label>
        </div>
        {settings.routingMode === "priority" && enabledProviders.length < 2 && (
          <div className="provider-notice"><IconWarning size={15} /> Add and enable at least two model providers to use fallback.</div>
        )}
      </Card>

      <Card title="Generation behavior">
        <div className="col">
          <Field label={<span>Temperature <span className="muted-2">({settings.temperature.toFixed(2)})</span></span>} hint="Lower values make TARA outputs more repeatable.">
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.temperature}
              onChange={(event) => app.updateSettings({ temperature: Number(event.target.value) })}
            />
          </Field>
          <Field label="System prompt" hint="Optional. Extends oxTARA's built-in automotive cybersecurity analyst behavior.">
            <TextArea
              value={settings.systemPrompt}
              placeholder="Add organization-specific TARA guidance…"
              onChange={(event) => app.updateSettings({ systemPrompt: event.target.value })}
            />
          </Field>
        </div>
      </Card>

      <Card title="Analysis method">
        <p className="field-hint"><Term k="attackPotential" /> rates attack feasibility from the effort an attacker needs; the method below decides how the five feasibility metrics combine.</p>
        {app.current && (
          <Field
            label={<span>Method for “{app.current.name}”</span>}
            hint="Stored with this analysis. Changing it re-rates its risks and invalidates an accepted report narrative; the change is undoable."
          >
            <Select
              value={app.feasibilityMethod}
              onChange={(event) => app.setFeasibilityMethod(event.target.value as FeasibilityMethod)}
              options={[
                ...FEASIBILITY_OPTIONS,
              ]}
            />
          </Field>
        )}
        <Field
          label="Default for new analyses"
          hint="Attack potential is the default for new analyses: it is ISO/SAE 21434 Annex G's own approach. Captured when a new analysis is created or a legacy file without methodology is imported. Existing analyses retain their method; changing this default never re-rates them."
        >
          <Select
            value={app.defaultFeasibilityMethod}
            onChange={(event) => app.setDefaultFeasibilityMethod(event.target.value as FeasibilityMethod)}
            options={[
              ...FEASIBILITY_OPTIONS,
            ]}
          />
        </Field>
        <AnnexGAdaptation />
      </Card>

      <div className="settings-savebar">
        <div>
          <b>Local-first configuration</b>
          <span>{secureDesktopStorage
            ? "Provider profiles stay in app settings; API keys are stored separately in your OS credential store."
            : "Provider profiles save locally; API keys remain in memory for this browser-preview session only."}</span>
        </div>
        <Button variant="primary" onClick={() => void app.saveSettingsNow()}>
          Save settings
        </Button>
      </div>

      <AboutCard />

      <ProviderEditor
        provider={editing}
        isNew={isNew}
        onClose={() => { setEditing(null); setIsNew(false); }}
        onSave={updateProvider}
      />
    </div>
  );
}

function ProviderCard({
  provider,
  active,
  testResult,
  testing,
  onActivate,
  onToggle,
  onEdit,
  onDelete,
  onTest,
  onChooseModel,
}: {
  provider: AiProviderConfig;
  active: boolean;
  testResult?: TestResult;
  testing: boolean;
  onActivate: () => void;
  onToggle?: (enabled: boolean) => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onTest: () => void;
  onChooseModel?: (model: string) => void;
}) {
  const offline = provider.protocol === "offline";
  const ready = offline || Boolean(provider.baseUrl.trim() && provider.model.trim());
  const keyOptional = isKeyOptional(provider);

  return (
    <div className={`provider-card ${active ? "active" : ""} ${!provider.enabled ? "disabled" : ""}`}>
      <div className="provider-card-top">
        <div className="provider-mark">{provider.name.slice(0, 2).toUpperCase()}</div>
        <div className="provider-identity">
          <div className="row-wrap">
            <b>{provider.name}</b>
            {active && <Pill tone="accent"><IconCheck size={11} /> Active</Pill>}
            {!offline && <Pill tone={ready ? "success" : "warn"}>{ready ? "Ready" : "Needs model"}</Pill>}
          </div>
          <span>{providerLabel(provider.protocol)}</span>
        </div>
        {!offline && onToggle && <Toggle checked={provider.enabled} onChange={onToggle} ariaLabel={`Enable ${provider.name}`} />}
      </div>

      <div className="provider-details">
        <div><span>Model</span><b>{provider.model || "Not selected"}</b></div>
        <div><span>Endpoint</span><b title={provider.baseUrl}>{offline ? "No network" : provider.baseUrl || "Not configured"}</b></div>
        {!offline && <div><span>Credential</span><b>{provider.apiKey
          ? "Key staged for save"
          : provider.credentialStored
            ? "Protected by OS credential store"
            : keyOptional ? "No key required" : "No key"}</b></div>}
        {!offline && <div><span>Priority</span><b>{provider.priority}</b></div>}
      </div>

      <div className="provider-tags">
        {provider.tags.map((tag) => <Pill key={tag}>{tag}</Pill>)}
      </div>

      <div className="provider-actions">
        {!active && provider.enabled && ready && <Button size="sm" variant="accent" onClick={onActivate}>Use provider</Button>}
        {!active && provider.enabled && !ready && <Button size="sm" variant="subtle" disabled>Select a model first</Button>}
        <Button size="sm" variant="subtle" icon={<IconSparkle size={14} />} onClick={onTest} disabled={testing || (!offline && !provider.baseUrl.trim())}>
          {testing ? "Checking…" : offline ? "Check built-in" : "Discover models"}
        </Button>
        {!offline && onEdit && <Button size="sm" variant="ghost" icon={<IconEdit size={14} />} onClick={onEdit}>Edit</Button>}
        {!offline && onDelete && <Button size="sm" variant="ghost" icon={<IconTrash size={14} />} onClick={onDelete}>Remove</Button>}
      </div>

      {testResult && (
        <div className={`provider-test ${testResult.ok ? "success" : "error"}`}>
          <div>{testResult.ok ? <IconCheck size={14} /> : <IconWarning size={14} />}<span>{testResult.detail}</span></div>
          {testResult.ok && typeof testResult.latencyMs === "number" && testResult.latencyMs > 0 && <small>{testResult.latencyMs} ms</small>}
          {testResult.models && testResult.models.length > 0 && !offline && (
            <div className="model-results">
              {testResult.models.slice(0, 12).map((model) => (
                <button key={model} type="button" className={model === provider.model ? "selected" : ""} onClick={() => onChooseModel?.(model)}>
                  {model}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ProviderEditor({ provider, isNew, onClose, onSave }: {
  provider: AiProviderConfig | null;
  isNew: boolean;
  onClose: () => void;
  onSave: (provider: AiProviderConfig) => void;
}) {
  const [draft, setDraft] = useState<AiProviderConfig | null>(provider);

  React.useEffect(() => setDraft(provider), [provider]);
  if (!draft) return null;

  const keyOptional = isKeyOptional(draft);
  const canSave = Boolean(draft.name.trim() && draft.baseUrl.trim());
  const patchDraft = (patch: Partial<AiProviderConfig>) => setDraft((current) => current ? { ...current, ...patch } : current);

  return (
    <Modal
      open
      title={isNew ? "Add model provider" : `Edit ${draft.name}`}
      onClose={onClose}
      width={640}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!canSave} onClick={() => onSave(draft)}>{isNew ? "Add provider" : "Save provider"}</Button>
        </>
      }
    >
      <div className="provider-editor-intro">
        <IconSparkle size={17} />
        <span>Connect a named profile now; choose the exact model after model discovery or enter it manually.</span>
      </div>
      <div className="grid-2">
        <Field label="Profile name">
          <TextInput value={draft.name} placeholder="e.g. Private reasoning model" onChange={(event) => patchDraft({ name: event.target.value })} />
        </Field>
        <Field label="Protocol">
          <Select
            value={draft.protocol}
            onChange={(event) => patchDraft({ protocol: event.target.value as AiProviderProtocol })}
            options={PROTOCOL_OPTIONS}
          />
        </Field>
      </div>
      <Field label="Base URL" hint="Enter the API root. oxTARA adds the provider-specific chat and model paths.">
        <TextInput value={draft.baseUrl} placeholder="https://api.example.com/v1" onChange={(event) => patchDraft({ baseUrl: event.target.value })} />
      </Field>
      <div className="grid-2">
        <Field label="Model" hint="You can leave this blank until model discovery.">
          <TextInput value={draft.model} placeholder="Model identifier" onChange={(event) => patchDraft({ model: event.target.value })} />
        </Field>
        <Field label="Priority" hint="Lower numbers are tried first during fallback.">
          <TextInput type="number" min={1} max={999} value={draft.priority} onChange={(event) => patchDraft({ priority: Math.max(1, Number(event.target.value) || 1) })} />
        </Field>
      </div>
      <Field
        label="API key"
        group
        hint={isTauri()
          ? (draft.credentialStored ? "A key is protected by your OS credential store. Enter a value only to replace it." : "Saved to your OS credential store, never the settings file.")
          : "Browser preview keeps API keys in memory for this session only."}
      >
        <div className="col">
          <TextInput
            type="password"
            aria-label="API key"
            autoComplete="off"
            value={draft.apiKey}
            placeholder={draft.credentialStored ? "Saved key — enter a replacement" : keyOptional ? "Not required" : "Paste a provider API key later"}
            onChange={(event) => patchDraft({ apiKey: event.target.value })}
          />
          {draft.credentialStored && !draft.apiKey && (
            <div>
              <Button size="sm" variant="subtle" onClick={() => patchDraft({ credentialStored: false })}>
                Forget saved key
              </Button>
            </div>
          )}
        </div>
      </Field>
      <Field label="Routing tags" group hint="Tags make profiles easy to recognize; advanced tag routing can come later.">
        <TagInput ariaLabel="Add routing tag" values={draft.tags} onChange={(tags) => patchDraft({ tags })} suggestions={["local", "private", "cloud", "fast", "reasoning", "automotive"]} />
      </Field>
      <Toggle checked={draft.enabled} onChange={(enabled) => patchDraft({ enabled })} label="Enable this provider" />
    </Modal>
  );
}
