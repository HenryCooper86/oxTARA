# Report Studio QA

## Target and capture

- Product target: Tara's existing dark automotive-security workbench and its established sidebar, toolbar, inspector, typography and status patterns.
- Intended outcome: produce a professional engineering document without making the report-production workflow feel like a separate application.
- Verified capture: `artifacts/design-qa/report-studio.png`
- Runtime state: 1920 × 936 px desktop viewport, Engineering TARA edition, accepted built-in narrative, report revision R2, approved baseline.

## Visual review

- The three-panel production workspace preserves Tara's information density while maintaining a clear document-first hierarchy.
- The light report sheet is visually distinct from the dark workbench and reads as a printable engineering deliverable.
- Report status, baseline status, edition, claim references and publication gates remain visible without competing with the document.
- Long project, threat and evidence labels truncate or wrap without colliding.
- The inspector remains independently scrollable and form controls stay legible in both editable and locked states.
- Responsive layouts collapse the inspector below the document and then move to a single-column workflow at narrow widths.

## Interaction verification

- Switched among Report Studio, Risk matrix and AI evidence views.
- Switched from Engineering TARA to the Assurance evidence pack and verified the assurance section appeared.
- Selected claim `C-005` and verified its deterministic statement and architecture evidence reference appeared in the inspector.
- Generated an offline narrative with Tara's built-in intelligence and verified provider provenance, evidence references and declared gaps.
- Accepted the narrative and verified it entered the report only after the engineer decision.
- Moved a report from Draft → In review → Approved and verified the analysis fingerprint became the approved baseline.
- Added the reviewer gate, created revision R2, assigned a review board, approved it and verified report controls locked afterward.
- Verified an accepted narrative for one audience is not silently reused for another audience.
- Verified approved live reports fall back to a draft presentation when the analysis fingerprint no longer matches the baseline.
- Verified Markdown/JSON export paths remain available and print-specific A4/PDF styles isolate the report document.

## Iteration history

1. Fixed singular/plural wording in deterministic narratives and risk decisions.
2. Corrected the approval-note control so it uses Tara's dark textarea styling.
3. Removed decorative CSS artwork from the cover and retained the existing icon system.
4. Added a mandatory accountable reviewer before approval and locked report-changing controls on approved baselines.
5. Rebuilt, recaptured and repeated the core workflow checks. No P0, P1 or P2 issues remain for this reporting foundation.

final result: passed
