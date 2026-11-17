# Product gaps and next improvements

Source and workflow review against `7ee84ff`, 2026-11-17. This is not a live visual audit, a security audit, standards validation or a completed user study. Existing historical reviews were checked against current code; previously fixed issues are not presented as new gaps.

## What already works

The project has a connected assessment model, project-owned methodology, validated imports, automatic saves with native recovery backups, undo for analytical edits, deterministic architecture threats, evidence integrity checks, file-based review handoff and report approval drift detection. Beginner guidance, practice projects, theme controls and threat-reading progress now exist. Adding more workspaces is not the first priority.

## Confirmed gaps

| Priority | Finding and current evidence | Action |
| --- | --- | --- |
| High | Home includes every project in risk/decision totals; `projectMeta` drops the `trainingExample` marker. Fictional gateway risks therefore inflate the working portfolio. | Carry the marker into metadata, label practice rows, and exclude them from assessment totals. Keep examples accessible. Implement in this increment. |
| High | `Dashboard` coerces absent optional counts to zero and omits unassessed threats from aggregate attention. Current store derivation normally calculates complete metadata, but the UI contract also accepts incomplete metadata. | Show unavailable/partial counts honestly and surface unassessed threats and unknown summaries. Never imply risk acceptance. Implement in this increment. |
| High, found during implementation | Fast create/open transitions leave portfolio metadata older than the edits being flushed. Opening another project also ignores a failed flush. Reproduced with the real browser provider and with browser/native-boundary regression tests. | Flush before creation, refresh summaries after a successful open flush, and keep unsaved work current if a transition save fails. Implement in this increment. |
| Medium | Home renders an unfiltered list without search. This is a confirmed missing capability, not measured evidence of user difficulty. | Add search by name/context and explicit assessment, practice and attention filters. Portfolio totals remain independent of filters. Implement in this increment. |
| Medium | `TrainingWalkthrough` retains progress/target IDs only in component state after localStorage failure. Leaving the project unmounts it; renamed targets cannot be rediscovered. The session-only promise is not met. | Retain unsaved progress and target IDs in project/version-scoped memory and keep storage failure visible. Implement in this increment. |
| Medium | `tsconfig.json` includes only `src`; the two typed DOM fixtures in `scripts/fixtures` are bundled without TypeScript validation in CI. | Include fixtures in the normal typecheck, and run it against both fixtures. Implement in this increment. |
| High for team deployments | Governance's acting identity is selected locally (`Governance.tsx`, `selectGovernanceActor`). Hash continuity proves internal consistency, not authenticated authorship or protection against an actor rewriting the local file. | Clarify the deployment boundary before team adoption. Authenticated multi-user approval and externally anchored audit records are a separate architecture decision, not a UI patch. |
| Medium | Project deletion is permanent after confirmation; `deleteProject` removes the native primary and backup. Ordinary edit undo does not recover a deleted project. | Consider a recoverable trash with explicit retention/restore behavior. Keep manual exports until a recovery design is implemented. |
| Medium | The current CI runs frontend and Rust checks on Linux. Release builds target macOS/Windows, but those builds are not packaged-app interaction tests. | Add native smoke coverage for import, save/reopen, failed-save recovery, export and update verification on each supported installer platform. |
| Medium | Large single-workspace modules remain. Heavy views are already lazy-loaded; the current production build has no bundle-size warning, so old warning reports are not evidence of a current failure. | Measure startup, memory, edits/search and save latency on representative projects before choosing further code splitting or virtualization. |

## Unknowns and how to reduce them

Unknown defects cannot be enumerated in advance. These are important unanswered questions, not claims that the product is broken.

| Question | Evidence needed / next experiment |
| --- | --- |
| Can beginners finish without assistance and distinguish progress, risk, decision and approval? | Run the existing [engineer pilot](tata-engineer-pilot.md) with 4–6 engineers. Record task completion, wrong destinations and interpretation errors. |
| Do rating scales, aggregation and evidence policy match the actual organization? | Review representative assessments against its approved methodology with qualified engineers and the applicable licensed materials. Automated tests establish implementation consistency, not methodology approval. |
| Does the current GUI work at laptop sizes, enlarged text and with assistive technology? | Current live screenshots, keyboard-only tasks and screen-reader testing across light/dark/system themes and supported platforms. DOM tests alone cannot establish visual or accessibility acceptance. |
| How large can a project become before work slows or imports exhaust resources? | Synthetic and representative scale fixtures with agreed latency/memory targets; include malformed and oversized imports. No measured capacity promise yet. |
| Does recovery work during abrupt shutdown, low disk space, locked files and native dialog cancellation? | Fault-injected packaged-app tests on macOS and Windows, plus actual backup restore drills. Existing Rust unit tests cover storage functions, not the entire desktop lifecycle. |
| Will supplier and reviewer files match real team processes? | Round-trip sanitized representative supplier files and review packages with actual reviewers. Check stable IDs, policy preservation, conflicts and required formats. |
| Are provider/advisory behavior and data handling acceptable in deployment? | Validate permitted endpoints, offline operation, proxy/timeouts, live provider compatibility and organizational data policy. This pass does not make external service calls or establish security assurance. |

## First increment design

Keep the existing React/Tauri architecture, project schema compatibility, risk calculations and approval gates. The Home summary covers non-training assessments only; training projects stay labeled and searchable. Count values distinguish zero, unknown and a known subtotal. Attention includes positive priority/decision/unassessed counts and incomplete summaries. Search/filter never changes portfolio totals or project data.

Practice progress and stable target IDs remain device-local, never exported as engineering evidence. Failed writes retain the newest values for this application session, isolated by project and example version; a subsequent successful write clears the failure indication. The normal TypeScript gate includes typed browser fixtures. Project open/create transitions honor save failure and refresh portfolio metadata after successful pending saves; existing sequence guards continue to decide which transition may claim the workspace.

Alternatives considered: another feature workspace would expand breadth before addressing these gaps; a complete shared-state/persistence rewrite would increase risk beyond the concrete defects. A focused Home and practice reliability increment is the chosen first step. Follow with usability and native recovery evidence before expanding collaboration or performance architecture.

## Verification

The first increment is implemented. Regression tests reproduced the missing portfolio distinctions, lost practice state and eight rapid-transition/save-failure cases before their fixes.

- Unit suite: 147 files / 2,545 tests passed.
- Production build and TypeScript (including both browser fixtures): passed; no bundle warning in this run.
- Isolated browser DOM harness: passed, including portfolio search/filter/reset, unchanged totals, practice failure/remount/rename/recovery, and the existing saved-view, architecture, shutdown and threat-reading checks.
- Style lint and whitespace checks: passed. ESLint: zero errors, 178 existing warnings.
- Rust is unchanged; backend tests and packaged desktop checks were not rerun. Native-command-boundary regression tests use mocked IPC, not the installed app.
- Independent source review found a failed-read recovery case and filter-reset keyboard focus loss. Both were reproduced with failing regressions and fixed; final unit/build/DOM gates passed afterwards. The final fixes were not independently re-reviewed. The reviewer found no other material issues in the reviewed change.

Live visual, assistive-technology, licensed-methodology, security, large-scale and packaged-desktop checks remain open. Broader import/close/concurrent-edit transitions were not comprehensively audited beyond the changed open/create paths. These limits are retained rather than inferred from mocks or this source review. Unknown defects remain possible; the experiment table above is the next evidence-gathering plan.

## Follow-through: recoverable deletion

The permanent-deletion gap is addressed by Home → Trash. Archives retain the full assessment and
have no automatic expiry. Restore preserves identity and refuses existing active files/backups;
permanent removal requires its own confirmation. Native and browser paths write a durable recovery
copy before removing the active copy. Partial failures can leave duplicates; they do not justify
overwriting another copy. Moving a current project first saves its pending edits, freezes further
edits during the operation, and keeps it open if saving fails. In-flight imports share that lifecycle
lock. Browser writes reject malformed containers rather than silently overwriting them.

Native filesystem and browser fault tests, real-provider lifecycle tests and the isolated DOM
Trash workflow cover this increment. Packaged-app/power-loss and multi-process verification remain
part of the subsequent reliability work, not conclusions from these tests.
