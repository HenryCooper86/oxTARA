import { useApp } from "../lib/store-context";
import { Button } from "./ui";

/** Navigation guidance only: roles, ratings and approval authority stay with the project. */
export function EngineeringWorkflowGuide() {
  const { current, setView: onNavigate, openSection } = useApp();
  const hasProject = !!current;
  const projectAction = { disabled: !hasProject, title: !hasProject ? "Open an analysis first" : undefined };
  return (
    <details className="engineering-workflow-guide" open={!hasProject}>
      <summary>Find your engineering workflow</summary>
      <p className="engineering-workflow-intro">Work in the same analysis so scope, risks, controls and safety links stay connected. Start with the task you own.</p>
      <div className="engineering-workflow-grid">
        <article>
          <h2>Cybersecurity / TARA</h2>
          <p>Define the system boundary, identify assets and harm, then assess threats and attack paths.</p>
          <p><b>Hand off:</b> linked scenarios, rating rationales, proposed controls and treatment decisions for implementation and review.</p>
          <Button variant="subtle" onClick={() => onNavigate("tara")} {...projectAction}>Open Analysis</Button>
        </article>
        <article>
          <h2>ECU software</h2>
          <p>Search controls by owner to find your assignments and their linked tests. Use Product assurance to review test evidence across the analysis or update the component inventory.</p>
          <p><b>Hand off:</b> implementation status, test scope, results and evidence. Configure project roles in Governance before recording protected evidence.</p>
          <div className="engineering-workflow-actions">
            <Button variant="subtle" onClick={() => openSection("controls")} {...projectAction}>Review controls</Button>
            <Button variant="subtle" onClick={() => openSection("testEvidence")} {...projectAction}>Review test evidence</Button>
            <Button variant="subtle" onClick={() => onNavigate("continuousAssurance")} {...projectAction}>Open component inventory</Button>
          </div>
        </article>
        <article>
          <h2>Functional safety</h2>
          <p>Define hazardous events and operating situations, justify severity, exposure and controllability, then link safety goals and cybersecurity damage scenarios.</p>
          <p><b>Hand off:</b> reviewed hazard analysis and risk assessment (HARA), safety goals and interface assumptions. A cybersecurity impact rating does not determine an Automotive Safety Integrity Level (ASIL).</p>
          <div className="engineering-workflow-actions">
            <Button variant="subtle" onClick={() => onNavigate("safety")} {...projectAction}>Open Functional safety</Button>
            <Button variant="subtle" onClick={() => openSection("safetyInterface")} {...projectAction}>Review safety links</Button>
          </div>
        </article>
      </div>
      <div className="engineering-workflow-handoff">
        <p><b>Review together in Reports.</b> Resolve publication checks and confirm reviewer responsibility. A proposed control, a recorded treatment decision and an approved baseline are different states. Confirm the project's risk policy and acceptance authority with your team.</p>
        <Button variant="primary" onClick={() => onNavigate(hasProject ? "reports" : "dashboard")}>{hasProject ? "Review report checks" : "Choose or create an analysis"}</Button>
      </div>
    </details>
  );
}
