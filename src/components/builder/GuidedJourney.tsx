import type { BoundaryExample, BoundaryExampleId, GuidedJourney, GuidedStageId } from "../../lib/guided-experience";
import { BOUNDARY_EXAMPLES } from "../../lib/guided-experience";
import type { GuidedNextTask } from "../../lib/guided-next-task";
import { StepHelp } from "../StepHelp";
import { Button } from "../ui";
import { IconLibrary, IconPlus } from "../icons";
import { ADVANCED_WORKSPACE_LINKS, type AdvancedWorkspaceLink } from "../../lib/advanced-links";

export interface FirstRunChecklistProps {
  selectedExampleId: BoundaryExampleId | null;
  onDefineBoundary: () => void;
  onSelectExample: (example: BoundaryExample) => void;
  onBrowseExamples: () => void;
}

const FIRST_RUN_STEPS = [
  { question: "What are you assessing?", professionalTerm: "System boundary (ISO/SAE 21434 item)" },
  { question: "What needs protection?", professionalTerm: "Assets" },
  { question: "What harm could occur?", professionalTerm: "Damage scenarios" },
] as const;

export function FirstRunChecklist({
  selectedExampleId,
  onDefineBoundary,
  onSelectExample,
  onBrowseExamples,
}: FirstRunChecklistProps) {
  return (
    <section className="first-run-checklist" aria-labelledby="first-run-heading">
      <div className="first-run-intro">
        <span className="section-kicker">Guided start</span>
        <h2 id="first-run-heading">Build the analysis from the boundary out.</h2>
        <p>Answer the practical questions first. oxTARA keeps the professional model and evidence structure underneath.</p>
        <StepHelp topic="boundary" />
      </div>

      <ol className="first-run-steps">
        {FIRST_RUN_STEPS.map((step, index) => (
          <li key={step.professionalTerm} className={`first-run-step ${index === 0 ? "current" : "upcoming"}`} aria-current={index === 0 ? "step" : undefined}>
            <span className="first-run-step-number" aria-hidden="true">{index + 1}</span>
            <div className="first-run-step-copy">
              <span className="first-run-step-state">{index === 0 ? "Current" : "Next"}</span>
              <h3>{step.question}</h3>
              <p>{step.professionalTerm}</p>
              {index === 0 && (
                <>
                  <div className="first-run-actions">
                    <Button variant="primary" icon={<IconPlus size={15} />} onClick={onDefineBoundary}>Define system boundary</Button>
                    <Button variant="subtle" icon={<IconLibrary size={15} />} onClick={onBrowseExamples}>Browse examples</Button>
                  </div>
                  <fieldset className="boundary-examples">
                    <legend>Prefill from an example</legend>
                    <div className="boundary-example-list">
                      {BOUNDARY_EXAMPLES.map((example) => (
                        <button
                          key={example.id}
                          type="button"
                          className={`boundary-example ${selectedExampleId === example.id ? "selected" : ""}`}
                          aria-pressed={selectedExampleId === example.id}
                          onClick={() => onSelectExample(example)}
                        >
                          {example.label}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                </>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

const STAGE_LABEL: Record<GuidedJourney["stages"][number]["id"], string> = {
  boundary: "Boundary",
  assets: "Assets",
  harm: "Harm",
  attack: "Attack",
  treatment: "Treatment",
};

const STATUS_LABEL: Record<GuidedJourney["stages"][number]["status"], string> = {
  complete: "Complete",
  current: "Current",
  upcoming: "Upcoming",
};

export function GuidedStageBanner({ journey, nextTask, onContinue, focusedStage }: {
  journey: GuidedJourney;
  nextTask?: GuidedNextTask;
  onContinue?: () => void;
  /** Show the stage the engineer opened without marking other stages complete. */
  focusedStage?: GuidedStageId;
}) {
  const activeStage = journey.stages.find((stage) => stage.id === focusedStage) ?? journey.activeStage;
  const activeIndex = journey.stages.findIndex((stage) => stage.id === activeStage.id);
  const reviewing = !focusedStage && nextTask?.kind === "reports";
  return (
    <section className="guided-stage-banner" aria-labelledby="guided-stage-heading">
      <div className="guided-stage-list" role="list" aria-label="Analysis stages">
        {journey.stages.map((stage) => {
          const status = focusedStage ? stage.id === focusedStage ? "current" : stage.complete ? "complete" : "upcoming" : stage.status;
          return (
          <div
            key={stage.id}
            role="listitem"
            className={`guided-stage guided-stage-${reviewing ? "complete" : status}`}
            aria-current={!reviewing && status === "current" ? "step" : undefined}
          >
            <span className="guided-stage-label">{STAGE_LABEL[stage.id]}</span>
            <span className="guided-stage-status">{reviewing ? "Recorded" : STATUS_LABEL[status]}</span>
          </div>
          );
        })}
      </div>
      <div className="guided-stage-copy">
        <div className="guided-stage-meta">
          <span>{reviewing ? "Core steps recorded" : `Step ${activeIndex + 1} of ${journey.stages.length}`}</span>
          <span>{reviewing ? "Report review" : activeStage.professionalTerm}</span>
        </div>
        <h2 id="guided-stage-heading">{reviewing ? "Review your analysis" : activeStage.question}</h2>
        <p>{focusedStage === "treatment" ? "Record or review the decision below, then return to your assessment. Recording a decision does not mean the residual risk is accepted." : nextTask?.detail ?? activeStage.detail}</p>
        {nextTask && onContinue && (
          <Button variant="primary" size="sm" onClick={onContinue}>
            {nextTask.label}
          </Button>
        )}
      </div>
      <StepHelp topic={activeStage.id} />
    </section>
  );
}

/** Compact pointer to the Advanced workspaces; the caller mounts it only once the core steps are recorded. */
export function GoFurtherPanel({ onOpen }: { onOpen: (view: AdvancedWorkspaceLink["view"]) => void }) {
  return (
    <section className="go-further" aria-labelledby="go-further-heading">
      <h2 id="go-further-heading">Go further</h2>
      <ul className="go-further-list">
        {ADVANCED_WORKSPACE_LINKS.map((link) => (
          <li key={link.view}>
            <Button variant="ghost" size="sm" ariaLabel={`Open ${link.label}: ${link.hint}`} onClick={() => onOpen(link.view)}>{link.label}</Button>
            <span className="muted small">{link.hint}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
