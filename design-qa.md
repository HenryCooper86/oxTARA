# Architecture workbench design QA

## Visual target

- Source: `/var/folders/v7/lc0lq3l531x8nrwngrhxvxfr0000gn/T/tara-microsoft-tmt-study/02-analysis-view.png`
- Intent: adopt Microsoft Threat Modeling Tool's split Design/Analyze mental model, diagram-linked findings, threat table and property inspector while retaining Tara's existing dark automotive workbench language.
- Source capture: 1728 × 996 px, static Microsoft Learn page with the embedded Analysis view.
- Implementation capture: `artifacts/design-qa/architecture-analysis.png`
- Runtime capture: 1920 × 936 px, desktop density, Analyze mode, first generated finding selected.
- Combined comparison: `artifacts/design-qa/reference-vs-implementation.png`; both captures were normalized into equal 1400 × 800 comparison panels without changing application state.

## Comparison findings

- Information architecture: passed. Both views keep the diagram and generated-threat review in one workspace; Tara additionally keeps the selected rule explanation and insertion action visible.
- Diagram-to-finding context: passed. Selecting a finding highlights its exact source, flow and destination while dimming unrelated interactions.
- Scan hierarchy: passed. Mode switch, focused diagram, searchable finding table and detail inspector read in the intended order.
- Product fit: passed. Existing Tara typography, spacing, controls, colors and navigation were preserved instead of copying the legacy Windows chrome.
- Legibility and density: passed for the desktop target. Long interaction and threat labels truncate or wrap without colliding; the table and detail panel scroll independently where required.
- Narrow-window behavior: passed by inspection after adding 1180 px and 900 px layout adaptations for the stencil, inspector, review table and threat detail regions.

## Interaction verification

- Opened a migrated reference TARA and entered Architecture without a data migration error.
- Switched between Design and Analyze modes.
- Selected a diagram flow and verified the inspector reports its route, protocol, boundary status and 0/7 control coverage.
- Opened the flow editor, toggled `Source authenticated`, verified its checked state, then cancelled without mutating the project.
- Filtered 12 generated findings down to the spoofing candidate with the search field.
- Selected `AUTO-S-001` and verified the Central gateway → CAN FD → Braking ECU interaction became the active focus.
- Verified all primary controls expose accessible roles/names in the browser snapshot.
- Production TypeScript/Vite build and Rust `cargo check` both completed successfully.

## Iteration history

1. Initial implementation comparison found one P2 resilience gap: the new three-column workbench had no narrow-window adaptation.
2. Added responsive two-column and single-column layouts, including stacked threat review/detail and compact stencil handling.
3. Rebuilt, recaptured and repeated the reference-versus-implementation comparison. No P0, P1 or P2 issues remain for the implemented desktop workflow.

final result: passed
