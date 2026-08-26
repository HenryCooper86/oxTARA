import type React from "react";
import {
  ANALYSIS_SETUP_EXAMPLES,
  type AnalysisSetupDraft,
  type AnalysisSetupExample,
  type AnalysisSetupExampleId,
} from "../lib/guided-experience";
import { Button, Field, Modal, TextArea, TextInput } from "./ui";

export interface AnalysisSetupFormProps {
  draft: AnalysisSetupDraft;
  selectedExampleId: AnalysisSetupExampleId | null;
  onDraftChange: (draft: AnalysisSetupDraft) => void;
  onSelectExample: (example: AnalysisSetupExample) => void;
  onClearExample: () => void;
  onSubmit: () => void;
}

export function AnalysisSetupForm({
  draft,
  selectedExampleId,
  onDraftChange,
  onSelectExample,
  onClearExample,
  onSubmit,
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

      <Field label="What are you assessing?" hint="Give this analysis a short, recognisable name.">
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

      <Field label="Who uses it and where does it operate?" hint="Describe the vehicle, platform, service, or operating environment.">
        <TextInput
          name="vehicleType"
          value={draft.vehicleType}
          onChange={update("vehicleType")}
          placeholder="Connected passenger vehicle used by fleet operators"
        />
      </Field>

      <Field label="What connects to it or sits outside its boundary?" hint="Note important interfaces, external services, users, and operating context.">
        <TextArea
          name="description"
          value={draft.description}
          onChange={update("description")}
          placeholder="Telematics cloud, diagnostic tools, mobile app, CAN and Ethernet networks"
        />
      </Field>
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
          <Button variant="primary" onClick={formProps.onSubmit} disabled={!formProps.draft.name.trim()}>
            Create and define boundary
          </Button>
        </>
      )}
    >
      <div className="modal-intro">
        Answer three plain-language questions now, then define the system boundary in the analysis workspace.
      </div>
      <AnalysisSetupForm {...formProps} />
    </Modal>
  );
}
