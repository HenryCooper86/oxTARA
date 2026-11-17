# Beginner experience

Approved direction: implement the first three recommendations from the usability review: a guided practice path, precise next actions, and contextual explanations.

## Design

Home offers “Learn with an example” and “Start my own assessment” before portfolio content on an empty workspace. Existing workspaces retain a practice entry point. Creating an example uses the existing isolated gateway training project.

A compact practice panel travels with that project through six review tasks: boundary, asset, harm, attack path, treatment, and report. Each task opens its existing record or view. Learners explicitly mark a step reviewed. Progress and a pause state are stored locally by project and example version, and can be resumed or restarted. This records learning progress only; it never changes assessments or approvals. Missing example records disable their navigation without fabricating replacement data. Stable target IDs are stored locally at creation or first use; older examples are recognized by unique template titles, with renamed or ambiguous records left unavailable rather than guessed.

The existing next-task calculation supplies a specific action label and editor action. Continuing opens the relevant add/edit form or treatment/report view. Existing modal autofocus handles entry focus. Contextual “Explain this step” sections provide meaning, purpose, and a concrete example in the guide and relevant forms. Formal engineering terminology remains present.

## Approach and constraints

Extend existing components, routing, project creation and persistence. A separate onboarding wizard would duplicate the assessment workflow; a tooltip tour would require remembering instructions away from the task. The selected approach teaches through the existing workbench.

Retain React/CSS, keyboard access, local offline use, existing risk calculations, data schema and synthetic-example warnings. No new dependencies. No automatic assessment completion. Keep help optional and ordinary workflows available. Practice progress is device-local, not part of project exports. Live visual inspection remains unavailable in this session; verify behavior through the repository's automated checks and DOM harness.
