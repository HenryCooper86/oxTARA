# TARA Canvas Phase 1 — Design QA

## QA target

- Approved source: `docs/superpowers/specs/assets/2026-08-26-tara-canvas-analyst-command-deck.png`
- Implementation capture: `docs/superpowers/qa/2026-08-26-tara-canvas-phase-1/default-workspace.png`
- Expanded-workspace evidence: `docs/superpowers/qa/2026-08-26-tara-canvas-phase-1/focus-mode.png`
- Combined comparison: `docs/superpowers/qa/2026-08-26-tara-canvas-phase-1/reference-comparison.png`
- Native viewport: 1229 × 768 px, desktop density, light theme
- Approved source: 1487 × 1058 px; scaled proportionally and centered inside a 1229 × 768 panel for the combined full-view comparison
- State: Zonal Gateway Reference TARA, System lens, Design mode, Add rail open, Central gateway selected, inspector open, one validation warning, 100% zoom

## Evidence coverage

The combined image places the complete approved reference on the left and the complete native implementation on the right. It preserves the entire source instead of cropping it, so the difference in source and native aspect ratios remains explicit. The standard-workspace capture exercises the command bar, lens navigation, object palette, model canvas, validation surface, property inspector, status bar, and application shell. The focus-mode capture verifies the maximized analytical surface with the inspector and tool panel collapsed.

A separate focused crop was not needed: the original-resolution 2466 × 768 comparison keeps the command bar, rail, canvas, inspector, and status surfaces legible, while the focus-mode image supplies direct evidence for the smaller maximized-view controls and the complete model topology.

## Rubric findings

### P0 — blocking

None.

### P1 — major

None remaining.

### P2 — material

- Fixed: closing the inspector removed its content but left the 320 px grid track reserved, producing a blank column in focus mode. The workspace now switches to a two-column rail/canvas grid whenever the inspector is closed, and a regression test asserts the layout contract.
- Fixed: undoing a newly added model object could leave its local selection counted in the status bar. Selection totals now filter against objects that still exist in the current architecture model, with a regression test covering the stale-selection case.

### P3 — polish / approved scope boundary

- The approved source visualizes cross-lens threat, harm, control, trace, minimap, and baseline concepts in one mature canvas. Phase 1 deliberately makes System fully operational while keeping the four future lenses visible and disabled with accessible availability explanations. Those semantic graph layers remain planned work, not a mismatch in the approved Phase 1 contract.
- The native verification window is shorter and wider than the approved source. At 100% with both side panels open, the center viewport shows a narrower portion of the model. The implementation preserves the analyst's zoom preference and provides Fit, rail collapse, inspector collapse, and reversible focus mode; the focus evidence shows the entire four-node architecture at 100% with no blank reserved column.

## Comparison history

1. Initial native comparison reproduced the approved Analyst Command Deck hierarchy but exposed the hidden-inspector grid-track defect in maximized mode. Result: P2, corrected before acceptance.
2. Final native comparison confirmed the corrected full-width focus canvas, stable hierarchy, matching warm-neutral visual system, readable selected-object treatment, working validation prominence, and complete application chrome. No P0, P1, or actionable P2 findings remain.

## Acceptance

The implementation matches the selected direction at the approved Phase 1 depth: an analyst-first command deck, a single System-lens work surface, reversible panel density, complete local history feedback, ISO/SAE 21434 completeness warnings, and a maximized desktop canvas. Deferred cross-lens objects are visibly and accessibly staged without pretending to be implemented.

final result: passed
