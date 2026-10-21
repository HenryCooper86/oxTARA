# Engineering reliability review — 2026-10-13

This review prioritised whether engineers can trust an assessment's displayed evidence,
unresolved work and approval state. It examined the risk engine, HARA workflow, controls,
sealed evidence, project exchange, GSN argument, report renderers, persistence boundaries
and CI. This is a focused code and regression review, not independent validation of the
automotive standards or a complete product audit.

The starting checkout was `56ea8b539c427d2ce28370fc1c09354473eef3d7`, with no local changes.
Its frontend suite passed all 2,180 tests. Several important inconsistencies still existed,
so passing the existing suite alone was insufficient evidence of engineering reliability.

The standing product priority is dependable engineering judgement support: incomplete or
invalid evidence must stay unresolved, shared analyses must reproduce their methodology,
and an approval must apply to the evidence actually reviewed. Future polish should make
those facts easier for an engineer to inspect and act on.

## Fixed in this review

| Gap | Previous behaviour | Corrected behaviour |
| --- | --- | --- |
| Missing assessment in the GSN argument | An empty analysis or unassessed threat could produce no undeveloped nodes and say no treatment argument was required. A valid priority path disappeared when its sibling was unassessed. | Missing scope, threats, paths and invalid ratings remain explicit undeveloped nodes. Valid priority paths remain actionable alongside incomplete paths. |
| Incomplete treatment support | One decision could mask another undecided path. A control restricted to a different path could support the argument. A reduce decision needed no acceptable residual rating. | Decisions and controls are checked per priority path. Missing rationales, relevant controls or acceptable recorded residual ratings leave support undeveloped. |
| Failed evidence counted as a solution | Any sealed record, including a failure, counted toward the green evidence-solutions total. Proposed controls could appear fully supported. | Only passing records with intact digests and usable timestamps become solutions. Other outcomes remain visible; missing implementation and a latest non-passing result leave support undeveloped. The qualifier explains that goals are claims to substantiate. |
| Incorrect latest test | Timestamp strings were sorted lexically; for example, a pass at `10:00+08:00` outranked a failure at `03:00Z`, although the failure occurred an hour later. | Ordering compares execution instants and then recording instants. The newer failure keeps verified treatment unresolved. |
| Altered evidence still cleared readiness | A stored failed record changed to `passed` without resealing could clear the verified-control gate. Invalid dates were accepted by the recording function. | Digests and timestamps are validated before relying on evidence. Invalid evidence shows “Evidence needs review”, blocks report approval and cannot clear verified treatment. New evidence with an unparseable execution time is refused. Blocked/not-run latest outcomes also remain unresolved. |
| Report baseline ignored evidence | Adding or changing test evidence left the report fingerprint unchanged. | Full test-evidence records enter the fingerprint. Changed payloads are detected even when their stored digests have not changed. Empty subsystem initialisation preserves the prior fingerprint. |
| Stale approval in exports | The preview showed draft after baseline drift, but Markdown and Word still printed the stored `approved` status. | Preview, status bar, Markdown and Word use the same effective publication status. JSON adds `meta.publication` with effective status and `baselineCurrent`, retaining the original project decision for round-trip fidelity. |
| Safety baseline ignored context | Editing the item description/components, vehicle context, linked asset or linked damage evidence could leave a safety baseline looking current. | Safety fingerprint version 2 includes those dependencies. Unrelated damage ratings do not change it. |
| Backend tests absent from CI | The Rust job compiled test targets but did not execute the regression suite. | CI now runs `cargo test` after `cargo check --all-targets`. README prerequisites also match the installed Vite 7 Node requirement. |

The primary changes are in [gsn.ts](../../src/lib/gsn.ts),
[control-evidence.ts](../../src/lib/control-evidence.ts),
[readiness-policy.ts](../../src/lib/readiness-policy.ts),
[reporting.ts](../../src/lib/reporting.ts) and [safety.ts](../../src/lib/safety.ts).

## Compatibility and engineering review

- Existing functional-safety approvals require a fresh baseline because the fingerprint now
  includes their operating context and linked evidence.
- Existing report approvals with test evidence can become stale once those records enter
  the report fingerprint. The saved decision is preserved; current publication status becomes draft.
- Evidence records are not rewritten or silently removed. A broken digest remains visible
  and requires investigating the source or recovering intact records. A digest checks stored
  integrity; it does not prove the adequacy of a test or the identity of its author.
- The risk matrix and calculation algorithms are unchanged. The default readiness policy
  still permits active proposed controls; stricter treatment requires the project's verified policy.

## Priorities identified in the original review

These were source-confirmed follow-ups on 2026-10-13. The current implementation status is recorded in the dated follow-through below.

| Priority | Gap and evidence | Recommended next increment |
| --- | --- | --- |
| High | **Reproducible project methodology.** Feasibility aggregation is device-local in `store.tsx`. Exports carry `meta.feasibilityMethod`, but `project-file.ts` / `project-exchange.ts` import only the project. For metrics `[5,1,1,1,1]` and impact value 5, the current default matrix yields risk 5 with max and risk 3 with average. | Store the selected method with the project, define an explicit migration for existing projects, and test file exchange between devices with different defaults. |
| High | **HARA input and reference validation.** `classificationComplete` checks positive values and rationale, while the UI offers zero-coded S/E/C selections; it does not enforce upper bounds or recompute consistency with the stored ASIL. `safetyReadiness` checks damage-link array length rather than resolving IDs. | Separate unset from explicit zero ratings, validate ranges and derived values, and flag missing item/asset/damage references. Independently review the rating rules against the applicable licensed methodology. |
| High | **Imported assessment validation.** `parseProjectFile` checks top-level item/asset lists but trusts nested records. `riskModelOf` silently substitutes the default for an invalid supplied model. | Validate nested IDs, links, rating objects, treatment enums and custom models before persistence. Refuse unsupported or invalid methodology with an actionable error; preserve incomplete assessments as explicitly unassessed. |
| Medium | **Report risk overview consistency.** `generateReport` currently combines the first path's feasibility, the asset's maximum impact and the threat's maximum risk. These may come from different paths/scenarios. | Build each summary row from the same controlling path, or label the values explicitly as independent aggregates. Apply the same rule to Word. |
| Medium | **Remaining approval dependencies.** Report coverage rows read BOM, vulnerability and governance summaries, which are not all included in the report fingerprint. Accepted AI narrative also needs an explicit dependency/drift policy. | Define the full report-content dependency set and exercise changes to each source against publication and narrative review state. |
| Medium | **Interaction and distribution verification.** Most frontend tests run in Node or render static markup; this review did not exercise packaged desktop dialogs, cross-platform recovery or live provider/advisory services. The production build still reports a large main chunk and mixed static/dynamic Tauri imports. | Add a small set of real desktop workflow checks for import → assess → seal evidence → approve → edit → export → reopen, and measure startup before choosing bundle changes. |

## Validation

Regression cases were first run against the old behaviour and failed for the targeted
defects, then passed after the fixes. Existing evidence fixtures now use real computed
digests rather than placeholder strings where integrity affects the result.

- Frontend: `npm run test:run` — **122 files / 2,216 tests passed**, including 36 added cases.
- Build/typecheck: `npm run build` — **passed**; Vite still reports the bundle warnings above.
- Style discipline: `npm run lint:styles` — **passed**.
- Backend: `cargo test --manifest-path src-tauri/Cargo.toml` — 19 passed; two explicitly
  ignored tests require the live OSV/NVD services and were not executed.
- Patch hygiene: `git diff --check` — **passed**.

An independent read-only code review reproduced the stale export approval issue, which was
then fixed with regression tests and independently rechecked. Its separate finding about unresolved HARA links is
included in the follow-up table above. Browser/desktop interaction checks and a signed
installer build were not performed in this review.

## Reliability follow-through (2026-10-21)

The daily-engineering reliability work closes the implementation gaps identified above;
it does not establish standards conformity or packaged-desktop acceptance.

| Area | Implemented behaviour |
| --- | --- |
| Project methodology | `Project.feasibilityMethod` controls every project-level risk projection, portfolio row and report. Settings separates the current analysis from the default for new analyses. File exchange retains the stored method even on a device with the opposite default. |
| Legacy methodology | A persistent one-time capture preserves the prior method for unstamped local projects, including projects not yet reopened. Old packages recover `meta.feasibilityMethod`; bare legacy files without either method field capture the importer's default with a notice. Missing historical methodology is not inferred. |
| Imported assessments | Raw files are checked for metadata, core record shapes, rating domains, enums, shared record-ID uniqueness, control links, legacy mitigation structures, and supplied risk/methodology policies. Known architecture, assurance, HARA, report/narrative and AI-evidence shapes are also checked. A second validation after migrations catches generated-ID collisions before persistence or replacement lifecycle changes. Protected governance and continuous-assurance migrations retain their own checks. |
| Reviewer handoff | Word and Markdown use the same controlling attack path for risk-overview factors and include treatment rationale, deciding engineer and timestamp. Incomplete assessments remain unresolved; absent report settings still export as draft. Markdown attribution is escaped for table cells. |
| Publication dependencies | Baselines bind BOM/vulnerability/VEX records, rendered governance facts, versioned safety semantics, report identity/revision/audience/document control and narrative state. Approval finalizes report content before hashing, so it does not invalidate itself. Stored approvals remain historical records when effective publication becomes draft. |
| Narrative review | Generation captures an independent source fingerprint, including reviewer-assignment inputs. Pending, stale, wrong-edition and legacy unverifiable narratives cannot render as current accepted prose. Live fallback audit prose uses actual report readiness; generation projects readiness after narrative review without changing the denominator. Results arriving after a project switch are discarded before touching the other project's history or autosave. |
| HARA validation | Null means unselected; explicit S0/E0/C0 remains valid. Integer ranges, derived ASIL consistency and item/asset/damage/goal references are checked. The evidence picker follows the same item/asset scope. Unselected or inconsistent classifications show “Not rated,” never a placeholder QM conclusion. |

### Compatibility and remaining limits

- Existing report approvals require a fresh review under the expanded content dependencies.
  Safety fingerprint version 3 likewise requires new HARA baselines. Decisions are retained;
  no old approval or narrative is silently reaccepted.
- Current and historical string/structured-mitigation project formats remain supported,
  including legacy ID-less mitigation evidence references. Corrupt known records are rejected
  rather than repaired into valid-looking ratings or proposed controls.
- Empty scenario lists and valid unselected drafts remain incomplete. Dangling attack-path
  damage links remain unassessed; existing control migration removes dangling control links.
  Hazardous-event references must resolve for imported HARA records.
- The default treatment policy is unchanged: proposed, non-rejected controls provide coverage.
  Teams requiring verified effectiveness must select the verified-control-with-passing-evidence
  policy. Neither coverage nor a recorded decision is residual-risk acceptance.
- Licensed-methodology validation, authenticated organisational approval authority, practicing
  engineer usability studies, accessibility acceptance and packaged cross-platform recovery
  remain outside this verification.

### Exercised verification

- `npm run test:run`: **133 files / 2,416 tests passed**.
- `npm run build`: **passed**, including TypeScript. Existing large-chunk and mixed
  static/dynamic Tauri-import warnings remain.
- `npm run lint:styles`: **passed**.
- Browser: changed the current method independently of the future default; exported a maximum-method
  project and imported/reopened it under a separate origin's average default with matching risks.
- Browser: rejected an invalid same-ID custom matrix before any replacement confirmation,
  leaving the existing analysis intact.
- Browser: inspected the actual generated Word ZIP/XML. The gateway overview now shows
  impact 5 / feasibility 4 / risk 4 together, and the saved treatment rationale, engineer,
  timestamp and unrated residual result are present.
- Browser: recorded approval through the real review controls; the exported baseline stayed current.
  Governance and then BOM changes made through domain APIs and exchanged back into the application
  demoted effective publication to draft while retaining the saved approval.
- Browser: accepted a built-in narrative, changed reviewer assignment and observed re-review/fallback.
  Delayed generation followed by switching projects discarded the result instead of attaching it
  to the other analysis.
- HARA: reproduced rejection of valid zero ratings and false passage of dangling evidence before
  the fix; afterwards, the GUI accepted justified S0/E4/C3 as QM, while runtime checks kept unset
  ratings and dangling references unresolved.
- Independent correctness and change-specific import-boundary reviews completed with no unresolved
  findings after corrections. No packaged desktop, live provider/advisory service, or new Rust
  verification was performed in this follow-through.
