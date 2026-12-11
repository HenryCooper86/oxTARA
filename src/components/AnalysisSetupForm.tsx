import type React from "react";
import {
  ANALYSIS_SETUP_EXAMPLES,
  type AnalysisSetupDraft,
  type AnalysisSetupExample,
  type AnalysisSetupExampleId,
} from "../lib/guided-experience";
import { DEFAULT_NEW_ANALYSIS_METHOD, FEASIBILITY_METHOD_LABELS } from "../lib/feasibility-method";
import type { FeasibilityMethod } from "../lib/types";
import { Button, Field, Modal, TextArea, TextInput } from "./ui";

export interface AnalysisSetupFormProps {
  draft: AnalysisSetupDraft;
  selectedExampleId: AnalysisSetupExampleId | null;
  onDraftChange: (draft: AnalysisSetupDraft) => void;
  onSelectExample: (example: AnalysisSetupExample) => void;
  onClearExample: () => void;
  onSubmit: () => void;
  /** Device default captured by the new analysis; shown read-only (changed in Settings). */
  feasibilityMethod?: FeasibilityMethod;
}

export function AnalysisSetupForm({
  draft,
  selectedExampleId,
  onDraftChange,
  onSelectExample,
  onClearExample,
  onSubmit,
  feasibilityMethod = DEFAULT_NEW_ANALYSIS_METHOD,
}: AnalysisSetupFormProps) {
  const update = (field: keyof AnalysisSetupDraft) => (
    event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => {
    onDraftChange({ ...draft, [field]: event.target.value });
    onClearExample();
  };

  return (
    <div className="analysis-setup-form">
      <fieldset className="analysis-setup-examples">
        <legend>Start with an example</legend>
        <div className="analysis-setup-example-grid">
          {ANALYSIS_SETUP_EXAMPLES.map((example) => (
            <button
              key={example.id}
              type="button"
              className={`analysis-setup-example ${selectedExampleId === example.id ? "selected" : ""}`}
              aria-pressed={selectedExampleId === example.id}
              onClick={() => onSelectExample(example)}
            >
              {example.label}
            </button>
          ))}
        </div>
      </fieldset>

      <Field label="Analysis name" hint="Name the assessment. You’ll define its system boundaries next.">
        <TextInput
          autoFocus
          name="name"
          value={draft.name}
          onChange={update("name")}
          placeholder="Central gateway TARA"
          onKeyDown={(event) => {
            if (event.key === "Enter" && draft.name.trim()) onSubmit();
          }}
        />
      </Field>

      <Field label="Vehicle or operating environment (optional)" hint="Describe who uses the vehicle, platform, or service, and where it operates.">
        <TextInput
          name="vehicleType"
          value={draft.vehicleType}
          onChange={update("vehicleType")}
          placeholder="Connected passenger vehicle used by fleet operators"
        />
      </Field>

      <Field label="Assessment context (optional)" hint="Note important interfaces, external services, or assumptions. Add detail as the assessment develops.">
        <TextArea
          name="description"
          value={draft.description}
          onChange={update("description")}
          placeholder="Telematics cloud, diagnostic tools, mobile app, CAN and Ethernet networks"
        />
      </Field>

      <p className="analysis-setup-method">
        <b>Feasibility method:</b> {FEASIBILITY_METHOD_LABELS[feasibilityMethod]}
        {feasibilityMethod === DEFAULT_NEW_ANALYSIS_METHOD ? " (default)" : ""}.{" "}
        {feasibilityMethod === DEFAULT_NEW_ANALYSIS_METHOD
          ? "The default is ISO/SAE 21434 Annex G's own attack-potential approach. "
          : ""}
        Change it in Settings → Analysis method.
      </p>
    </div>
  );
}

export interface AnalysisSetupDialogProps extends AnalysisSetupFormProps {
  open: boolean;
  onClose: () => void;
}

export function AnalysisSetupDialog({ open, onClose, ...formProps }: AnalysisSetupDialogProps) {
  return (
    <Modal
      open={open}
      title="Start an analysis"
      onClose={onClose}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          {/* The reason is visible and programmatic (aria-describedby) so a disabled primary action is never silent. */}
          {formProps.draft.name.trim() ? null : <small id="analysis-setup-name-reason" className="modal-disabled-reason">Enter a name to continue</small>}
          <Button
            variant="primary"
            onClick={formProps.onSubmit}
            disabled={!formProps.draft.name.trim()}
            ariaDescribedBy={formProps.draft.name.trim() ? undefined : "analysis-setup-name-reason"}
            title={formProps.draft.name.trim() ? undefined : "Enter a name to continue"}
          >
            Create and define boundary
          </Button>
        </>
      )}
    >
      <div className="modal-intro">
        Start with a name. Add context now if you have it, then define the system boundaries in Analysis.
      </div>
      <AnalysisSetupForm {...formProps} />
    </Modal>
  );
}
