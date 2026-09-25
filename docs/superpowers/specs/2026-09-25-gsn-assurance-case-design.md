# GSN assurance case — design

Date: 2026-09-25. Phase 7 of the improvement plan
(`2026-09-25-improvement-phases.md`), closing the deferred "GSN-style assurance case linking
claims to sealed TestEvidenceRecords".

**Behaviour.** A pure module derives a goal-structure-notation argument from records the
project already holds — nothing is authored or stored. Top goal: the analysis's
cybersecurity risks are adequately managed. Branch one argues over each threat scenario
whose risk exceeds the project's acceptable threshold: a treatment decision must be
recorded (context node with option and rationale); *reduce* decisions decompose into
per-control goals supported by **solution nodes naming the sealed evidence** (outcome,
recorder, artifact hash) via the existing `evidenceForControl` resolver; controls without
sealed evidence and threats without decisions appear honestly as **undeveloped** nodes.
Branch two argues the recorded cybersecurity goals (Assurance workbench) with their claims
as sub-goals (accepted claims supported, drafts undeveloped). Reports gains an **Assurance
case** secondary view rendering the tree (indented text with G/S/C/Sn/U ids — no diagram
renderer, keeping the zero-dependency posture) with an **Export Markdown** button via the
existing text-file save path.

**Honesty constraints.** Every node is derived and the view says so: an undeveloped node is
shown, never hidden, and nothing claims verification that a sealed record does not show.
Accepted-with-rationale and retained risks are argued as *explicit decisions*, not as
mitigations. The export carries a qualifier sentence in the same family as the coverage
matrix's.

**Non-goals.** No GSN diagram graphics (SVG/layout) or D-case exchange format; no editing
or storing of the argument (the Assurance workbench remains the authoring surface for
goals/claims); no DOCX/JSON report integration in this increment; no new dependencies.

**Validation.** Unit tests over fixture projects: structure derives from decisions,
controls and sealed evidence; undeveloped nodes appear exactly where support is missing;
accepted vs draft claims differ; the markdown renders ids and indentation. Gates as usual;
browser run on the reference TARA: the view renders the argument with evidence solutions
and at least one undeveloped node, and the Markdown export is byte-checked.
