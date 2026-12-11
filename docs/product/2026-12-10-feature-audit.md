# oxTARA feature audit — does it work as advertised, and can an engineer pick it up?

Date: 2026-12-10. Scope: every feature the [README](../../README.md) (feature list now in [features.md](../features.md)) and the
[engineer quick start](tata-engineer-pilot.md) advertise, exercised in the **browser build**
(`npm run dev`) with scripted headless Chrome, one isolated browser profile per feature group.
Each group was walked twice: claim by claim against the README, and as a competent ISO/SAE 21434
engineer who has never seen oxTARA. Findings were then re-checked against the source before any fix.

Out of scope: desktop-only behaviour (native file dialogs, app-data storage, keychain, live OSV/NVD
fetch, the desktop WebView's `window.confirm`), real AI provider calls, the team-review server, and
printed PDF output. These need a desktop or provider session of their own.

## Verdict

**The core works as advertised, and the numbers are right.** No blocker was found in any area.
Risk values matched the documented 5×5 matrix for every combination tried, under the average and
attack-potential methods; all 80 Severity/Exposure/Controllability combinations produced the
ISO 26262-3 Table 4 ASIL. Project lifecycle (create, reload, export, import, Trash) held up, with
clear refusals for malformed imports. Exports (.xlsx, .csv, .docx, .md, .svg/.png) are valid files
whose content matches the screen. No uncaught console error occurred in any flow.

**Where it fell short:** a handful of real bugs (below, all fixed), several README claims that
overstated or misplaced features (corrected), and a learning curve concentrated in three places:
bare rating scales, the multi-workspace path from "analysis done" to "report approvable", and the
Advanced workspaces, which assume vocabulary the UI never explains.

| Area | Works as advertised | Learnability |
|---|---|---|
| First use, Home, project lifecycle | Yes — 21 claims checked, 2 partial | Good: README and UI wording match; 4 short dialogs to a first asset |
| Core TARA workflow, risk engine, threat library | Yes — numbers correct, 14 templates as listed | Weakest point: rating scales without anchors; feasibility method hidden in Settings |
| Risk register, Controls, review workflows | Yes, after README corrections | Change review needs an unexplained Governance setup first |
| Report Studio, AI Evidence Ledger | Mostly — ledger false positive fixed; tracing is in-app only | Reaching "approvable" takes ~25 actions across 3 workspaces |
| TARA Canvas, Functional safety | Yes — ASIL correct; provenance and reviewer gate fixed | Safety acceptance was silently revoked (fixed); jargon unexplained |
| Product assurance, Assurance case, Governance, AI assistant | Partly — live fetch is desktop-only; offline chat rendering fixed | Product assurance has no "when to use this" guidance |

## Bugs fixed in this change

| # | Area | Problem | Fix |
|---|---|---|---|
| 1 | Evidence ledger | Inserting drafted threats, or assets carrying threats, immediately showed "Edited after acceptance" | Staged mitigations are resolved before the ledger fingerprints the record; regression tests prove the old code failed |
| 2 | AI assistant (offline) | Built-in methodology answers showed literal `\n` and rendered as one bold block | Real line breaks, and the chat renderer lets a list or heading end a paragraph; tests guard both |
| 3 | Readiness | "100% · checks completed" while Reports listed blocking checks; "checks completed" at 0% on an empty project | Figure reads as analysis steps; at 100% it points to report checks |
| 4 | Functional safety | Creating a safety goal silently revoked engineer acceptance | Linking or creating a goal keeps acceptance; edits that do reset it now say so |
| 5 | Functional safety | The reviewer could be the owner, so "reviewer-gated" approval was self-approval | Approval is blocked while the reviewer is the owner; the approval time is recorded and shown |
| 6 | Product assurance | Live OSV/NVD fetch buttons enabled in the browser build, where fetching cannot work | Disabled in the browser build with the reason; errors name the real import box |
| 7 | AI assistant | "Draft item" inserted an asset with an empty name | The drafted asset is named after the item |
| 8 | Reports | Markdown numbered headings differently from the Word export ("1.1" vs "3.1.1") | Markdown uses the same 3.x.y numbering |
| 9 | Baseline diff | Raw internal ids (`ctl_…`) shown instead of `MT-…` references | Diff labels use `MT-`/`DS-` references |
| 10 | Controls | At 1440×900 row actions and the Owner field were clipped | The table fits; Owner is wider and row actions stack |
| 11 | Report Studio | Report approval accepted the person who prepared the report as its reviewer | Approval is blocked until a different reviewer is named; reports approved earlier stay approved with a warning |
| 12 | Product assurance | A resolved monitor finding came back as a new open finding on the next run, beside the resolved one | A resolution carries over while the condition persists unchanged; it is raised again only if the condition clears and returns, becomes more severe, or (for a vulnerability) the set of exposed components changes |
| 13 | Reports | Claim IDs (C-001…) marked the studio sheet but the .md and .docx exports had none, so a reader could not trace a statement to its sources | Both exports end with a claim trace: each claim ID, its statement, its basis and its sources by record reference |
| 14 | Learnability | HARA, FTTI, safe state, QM, S/E/C, ASIL, VEX, attack potential and CAL were never explained | Each term shows a one-line definition on hover or keyboard focus where an engineer first meets it, from one glossary |
| 15 | Deleting | Deletes were immediate and the only undo path was a shortcut named in a toast; other destructive actions used the browser's native confirm | Delete toasts carry an Undo button (refused if other changes followed); destructive actions use an in-app confirmation that starts on Cancel |
| 16 | Canvas | Placing a stencil needed a pointer | Enter or Space on a stencil places it at the centre of the view, clear of other elements, then selects, focuses and announces it |
| 17 | Reports | Clearing the report's blockers took ~25 actions; "Approve baseline" was clickable but only failed with a toast | A "What's left before approval" checklist (progress as text, blocking first, Fix/Open on each); Approve baseline is disabled with the reason until blockers clear |
| 18 | Change review | Comparing against a baseline needed a trip to Governance behind an "Irreversible action" warning; baseline, checkpoint, snapshot and immutable meant the same thing | Seal a baseline from the Changes tab in one step (it also records you as owner on first use); plain description; "baseline" used throughout for this concept |
| 19 | Methodology | New analyses averaged the five metrics, which is not one of ISO/SAE 21434's own rules | New analyses default to Annex G attack potential. Existing analyses, and old files that state no method, keep their numbers |
| 20 | Methodology | The 5-level Annex G adaptation was only named | The exact level-to-points and sum-to-rating mapping, generated from the calculation's own constants, appears in Settings and in both exports' methodology section |
| 21 | Product assurance | Three tab levels deep, empty on the training project, undefined terms, paste-only import | A "When to use this" line on every tab, a 3-step "Start here", BOM/VEX/sealed-record definitions, an example BOM with one linked vulnerability in new training projects, and "Choose file…" for JSON imports |
| 22 | Navigation | Advanced workspaces had no pointer from the everyday flow | Contextual links (safety-relevant damage → Functional safety; uncovered threat → Assurance case), a "Go further" panel once the core steps are recorded, and a described Advanced group |

## Documentation corrected

README claims now match the app: the training example is a compact one-path tour (not a "realistic"
multi-record analysis); **Load review response** is on the register's **Review response** tab, not
under Changes since baseline; adopted review decisions carry their residual results (never initial
ratings or scope); live advisory fetching needs the desktop app; the risk engine is
"ISO/SAE 21434-style" with a selectable feasibility method whose default for new analyses is the
average of the five metrics; claim-level tracing is in the studio, and now also in a claim trace appendix of the Word and Markdown exports; "JSON" is
the project package, not a report JSON; change review needs a sealed baseline from Governance.

## Learnability fixes in this change

- **Rating scales have anchors.** Feasibility options read e.g. "5 — minutes (easiest for attacker)"
  to "1 — months (hardest for attacker)", taken from the app's own rating guidance; impact options
  read "0 — None", then Negligible, Moderate, Major and "4 — Severe", the ISO/SAE 21434 bands the
  app's CAL table already uses; row abbreviations (ELA/SPE/…) are spelled out; the attack-path
  badge names the risk ("AF 3 · risk 3 · Medium").
- **Feasibility method is visible where ratings are made**, with a link to change it in Settings.
- **Canvas provenance is visible.** Threats inserted from the TARA Canvas rule pack show the rule id,
  rule pack and version, and open the originating flow.
- **Disabled controls say why:** Create in the new-analysis dialog, Seal evidence (lists the missing
  fields), Import and seal ("Validate first"), register export with no matching rows, safety goal save,
  and Add event without an item. Validation suggests the right format when a pasted advisory file is
  another supported format.
- **Clearer messages:** register import errors name the problem and the columns found; a failed review
  response load clears the previous file; unticked review decisions say why; the Controls merge dialog
  states what moves; deleting a damage scenario, threat or attack path says how to undo (damage and
  threat deletes previously showed nothing); monitor cards recount after a finding is resolved and
  explain what resolving does and when a VEX statement is the right record; toasts use the real view names.
- **Smaller fixes:** STRIDE categories show readable names; the first boundary step names the
  ISO/SAE 21434 item; internal `hev_`/`sg_` ids no longer appear in Functional safety; safety goal
  titles read naturally ("Avoid: …"); the Annex G method label says it is a 5-level adaptation.

## Product decisions taken

All six items the first pass left open were decided and built (fixes 17–22 above). The two
methodology questions were decided by the product owner: new analyses default to the Annex G
attack-potential method, and the 5-level adaptation is kept and documented rather than replaced
by the standard's exact 4-level tables.

## Not verified

Trash restore over an existing same-id project; import of a package with a different id; printed
PDF output; live OSV/NVD fetch (desktop only); the team-review server round trip; real provider
calls, streaming and model discovery; screen-reader behaviour; canvas undo/redo, groups and layers;
desktop WebView behaviour of native dialogs. Evidence (screenshots, scripts, exported files) was
captured locally during the audit and is not committed.
