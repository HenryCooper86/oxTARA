import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Project } from "../lib/types";
import { advancePractice, hasUnsavedPractice, readPracticeTargets, savePracticeTargets, readPracticeProgress, savePracticeProgress, trainingSteps, type PracticeProgress, type PracticeStep } from "../lib/training-walkthrough";
import { Button } from "./ui";

/** Shell keys this component by project and example version so progress cannot leak across projects. */
export function TrainingWalkthrough({ project, onOpen }: { project: Project; onOpen: (step: PracticeStep) => void }) {
  const version = project.trainingExample?.version ?? 1;
  const [progress, setProgress] = useState(() => readPracticeProgress(project.id, version));
  const [stored, setStored] = useState<boolean | null>(() => hasUnsavedPractice(project.id, version) ? false : null);
  const [targets] = useState(() => readPracticeTargets(project));
  const actionsRef = useRef<HTMLDivElement>(null);
  const previousActionRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const previous = previousActionRef.current;
    previousActionRef.current = null;
    // Finish, Restart and the final Previous step can remove their own button.
    // Preserve surviving controls and any focus assigned elsewhere.
    if (previous && !previous.isConnected && document.activeElement === document.body) {
      actionsRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    }
  }, [progress]);
  useEffect(() => {
    // Retry both on remount and edits. A successful target write alone must not
    // hide an unsaved progress update (or vice versa).
    const progressSaved = savePracticeProgress(project.id, version, progress, true);
    const targetsSaved = savePracticeTargets(project, targets, true);
    setStored(progressSaved && targetsSaved);
  }, [project, version, progress, targets]);
  const steps = trainingSteps(project, targets);
  const step = steps[progress.step];
  const update = (next: PracticeProgress) => {
    previousActionRef.current = document.activeElement instanceof HTMLElement && actionsRef.current?.contains(document.activeElement) ? document.activeElement : null;
    setProgress(next);
    const progressSaved = savePracticeProgress(project.id, version, next);
    setStored(savePracticeTargets(project, targets, true) && progressSaved);
  };
  const unavailable = step?.view === "tara" && !step.target;
  return (
    <section className="training-practice" aria-label="Guided practice">
      <div className="practice-heading">
        <b>Training example · v{version}</b>
        <span>Synthetic ratings, decisions and evidence. For practice only.</span>
        <Button variant="ghost" size="sm" onClick={() => update({ ...progress, paused: !progress.paused })}>{progress.paused ? "Resume practice" : step ? "Pause practice" : "Hide practice"}</Button>
      </div>
      {!progress.paused && (
        <div className="practice-body">
          <div className="practice-copy" aria-live="polite" aria-atomic="true">
            <h2>{step ? `Practice ${progress.step + 1} of ${steps.length}: ${step.title}` : "Practice finished"}</h2>
            <p>{step?.instruction ?? "You have reached the end of the walkthrough. Revisit any step or start your own assessment from Home. Practice progress does not approve this analysis."}</p>
          </div>
          <div className="practice-actions" ref={actionsRef}>
            {step ? <>
              <Button variant="primary" size="sm" disabled={unavailable} onClick={() => onOpen(step)}>{step.action}</Button>
              <Button variant="subtle" size="sm" onClick={() => update(advancePractice(progress))}>{unavailable ? "Skip missing record" : progress.step === steps.length - 1 ? "Finish practice" : "I've reviewed this · Next"}</Button>
            </> : <Button variant="subtle" size="sm" onClick={() => update({ step: 0, paused: false })}>Restart practice</Button>}
            {progress.step > 0 && <Button variant="ghost" size="sm" onClick={() => update({ step: progress.step - 1, paused: false })}>Previous step</Button>}
          </div>
          {unavailable && <p className="practice-note" role="status">This example record was removed. Skip this step or create a fresh training example from Home.</p>}
          <span className="practice-note">{stored === null ? "Saving practice progress…" : stored ? "Practice progress is saved on this device, separately from assessment checks." : "Device storage is unavailable. Practice progress will last for this session only."}</span>
        </div>
      )}
    </section>
  );
}
