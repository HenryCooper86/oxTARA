# Changelog

All notable changes to oxTARA are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- Architecture, drawn and animated: eight diagrams show how oxTARA fits together, one attack path
  rated step by step, how records link from the item to an approved report, the canvas rule pack,
  inside the TARA canvas, the optional AI assistant, review and approval, and the release
  pipeline. One source,
  `src/architecture/diagrams.ts`, draws them; `npm run docs:architecture` writes them to
  `docs/architecture/`, which the README, `docs/architecture.md` and the website show.
  `docs/architecture.md` adds Mermaid sequence charts for saving, the canvas, the assistant,
  review and releases.
- `docs/canvas.md`, a full tour of the TARA canvas with recordings: drawing with the automotive
  stencils, flows and their modeled controls, model checks, the rule pack's threats, risk and
  coverage overlays, attack-route tracing, asset drafts, navigation, editing, the keyboard and
  export. The README gains a TARA canvas section.

### Fixed

- Dialogs opened from the TARA canvas in focus mode, such as Add data flow, now appear above the
  canvas instead of opening invisibly behind it; the command palette, search and toasts show too.
- In canvas focus mode, Esc in an open dialog closes only the dialog; a second Esc leaves focus
  mode.

### Build and CI

- `npm run check:architecture` runs in CI and fails when the diagram files are out of date; tests
  check that every label fits its box and every box fits its drawing.

## [0.3.0] - 2026-12-11

### Added

- Plain-language definitions for HARA, S/E/C, ASIL, QM, FTTI, safe state, VEX, attack potential
  and CAL, shown on hover or keyboard focus where each term is first used.
- An Undo button in delete toasts. It stays while hovered or focused and refuses to undo if other
  changes were made since the delete.
- An in-app confirmation dialog for destructive actions (deleting controls, safety records,
  providers or Trash entries, moving projects to Trash, replacing a diagram or project), replacing
  the browser's native confirm. Focus starts on Cancel and Escape always cancels.
- Keyboard placement on the TARA canvas: Enter or Space on a stencil places it at the centre of the
  view, clear of other elements, and focuses it for Alt+Arrow moves.
- A "What's left before approval" checklist in Reports. Approve baseline is disabled, with the
  reason shown, until blocking checks clear.
- Seal a baseline straight from the Changes tab, without visiting Governance first.
- How the Annex G adaptation maps levels to points and ratings, shown in Settings and in the
  exported report's methodology section for analyses that use it.
- Product assurance: a "When to use this" line on every tab, a "Start here" guide, an example BOM
  with one vulnerability in new training projects, and "Choose file…" for JSON imports.
- Links to Functional safety and Assurance case where a damage scenario or threat needs them, and a
  "Go further" panel once the core analysis steps are recorded.
- The Word and Markdown report exports end with a claim trace listing each claim ID with its
  sources.
- Recoverable project Trash on desktop and browser preview. Restore preserves project identities,
  methodology, evidence and history; same-ID conflicts are refused. Permanent removal is a separate
  confirmed action, and recovery copies do not expire automatically.
- Home search by analysis name, vehicle or context, with assessment, training and attention filters.
- Settings → About shows the app version and points to the changelog and pilot guide.

### Changed

- New analyses default to the ISO/SAE 21434 Annex G attack-potential method. Existing analyses
  keep their method and numbers, and a project file that states no method still imports as average
  unless you chose another method on this device.
- "Baseline" is used throughout for sealed copies of the assessment, replacing "checkpoint",
  "immutable snapshot" and similar wording.
- Report approval requires a reviewer other than whoever prepared the report, and safety baseline
  approval a reviewer other than the owner, with the approval time recorded. Approvals made
  earlier stay valid with a warning.
- Readiness reads as core analysis steps rather than "checks completed", and points to the report's
  publication checks once the steps are done.
- Rating selects explain each level, the feasibility method is shown where attack paths are rated,
  canvas-generated threats show their rule-pack provenance, disabled controls state why, and import,
  review-response, merge and delete messages say what happened and how to recover.
- Failure toasts for exports, imports, updates and evidence sealing use bounded, actionable
  messages instead of raw exception text.
- The window shell follows oxFuzz's and oxAudit's floating shell: the sidebar, a 40px top bar and
  the status bar float on the window canvas as inset, rounded panels, so their frames no longer
  meet in T-junctions. The top bar reads as a breadcrumb (open analysis › workspace), and the
  workbench tools and theme switch form one toolbar group. Vertical scrollbars are no longer drawn
  (every area still scrolls); horizontal ones stay thin so wide registers show that they continue.
  Toasts and the narrow-window assistant panel clear the floating bars.
- Heavy views are lazy-loaded, reducing the main bundle size.
- Portfolio totals exclude synthetic training examples and distinguish unavailable counts from
  measured zero. Unassessed threats and incomplete summaries are visible in Home's attention list.
- Documentation reorganised: a shorter README with screenshots, and new pages for
  [features](docs/features.md), [methodology](docs/methodology.md) (including the Annex G tables),
  [model providers](docs/model-providers.md), [architecture](docs/architecture.md) and a
  [documentation index](docs/README.md). README feature claims were corrected where they overstated
  or misplaced a feature. The engineer quick start and pilot guide moved to
  `docs/product/engineer-pilot.md` and no longer names a particular organisation.

### Fixed

- Feature audit (see docs/product/2026-12-10-feature-audit.md): inserted AI drafts no longer read
  as "Edited after acceptance" in the evidence ledger; built-in methodology answers render as
  formatted text; creating a safety goal no longer revokes the engineer's acceptance; a resolved
  monitor finding is no longer raised again while its condition persists unchanged, only when it
  clears and returns, becomes more severe or exposes a different set of components; drafted assets
  get a name; Markdown report numbering matches Word; baseline diffs show references instead of
  internal ids; the Controls register fits a 1440px window; live OSV/NVD fetch is disabled with a
  reason in the browser build.
- CI passes again: the Tauri npm packages now match their Rust crates on the same minor version
  (the desktop build refuses a mismatch), and `npm audit` is clean after updating `cross-spawn` and
  `minimatch`. `@tauri-apps/api` stays on 2.12 because Tauri 2.13 needs GTK 0.19 while the pinned
  desktop-test WebDriver plugin (1.5.1) still needs GTK 0.18; npm Tauri packages use `~` ranges so
  a bump cannot drift ahead of its crate again.
- Browser project writes refuse malformed existing storage instead of replacing it with an empty
  list. Moving to Trash waits for pending saves and cannot race an in-flight import replacement.
- Practice progress and stable record links survive project switches when device storage fails;
  the session fallback is saved when storage becomes available again.
- Rapid project switches refresh portfolio counts after saving pending edits. Opening or creating
  another analysis keeps the current work open if its pending save fails.
- AI evidence generated for one analysis can no longer be recorded into another after a
  mid-generation project switch (the assistant captures the project id before its await).
- Live OSV/NVD advisory fetches that complete after a project switch are discarded instead of
  sealing into the newly-current analysis.
- Risk-register Excel/CSV import no longer duplicates records when a row matches by reference but
  its names have drifted; apply now uses the preview's ref-first matching.
- OSV.dev pagination exhaustion now fails the fetch loudly with a truncation error instead of
  silently returning the first three pages as a complete result.
- Re-importing an advisory whose feed omits severity no longer downgrades a known high/critical
  severity to unknown.
- Rapid project open/create transitions can no longer end with an older request claiming the
  workspace (sequence guard).
- Deleting a project now waits out in-flight autosaves so a completing write cannot recreate the
  deleted file.
- Overlapping settings writes (theme/density vs explicit Save) are serialized so neither loses the
  other; edits made while the initial settings load is still in flight are replayed onto the loaded
  document instead of being discarded or erasing stored configuration on the next save.
- Importing an architecture with non-boolean security-profile flags (e.g. the string `"false"`) or
  duplicate element/flow/boundary ids is now refused.
- Imported projects whose continuous-assurance history is tampered with, unsupported, or
  malformed are refused at the import boundary; a broken chain in a stored project shows a
  review warning when it is opened instead of failing silently at the next sealed change.
- 17 latent hook-dependency defects found by the new ESLint gate, including a stale
  save-coordinator closure in project deletion.

### Build and CI

- ESLint (typescript-eslint + react-hooks + react-refresh) gates the frontend in CI; the inert
  exhaustive-deps suppressions were each re-verified.
- CI now runs cargo clippy and fmt checks, npm audit, and the saved-views DOM harness; Dependabot
  watches npm, cargo, and GitHub Actions.
- Typed browser interaction fixtures now participate in the normal TypeScript and CI build checks.
- The vitest 5 upgrade cleared every known npm audit advisory (dev toolchain only); the audit
  gate is now blocking in CI.
- Continuous Operations and Governance views gained behaviour test coverage, including the
  cross-project guard on live OSV/NVD fetches.
- A release tag now builds nothing on its own: release.yml first checks the tag against every
  declared version, then runs the full CI suite on the tagged commit before the signing matrix.
- Release builds no longer fail when the Apple signing secrets are not configured: they are
  passed to the bundler only when set, so unsigned macOS builds are ad-hoc signed instead of
  failing on an empty certificate.
- The release job passes `GITHUB_TOKEN` to tauri-action, which needs it to create the draft
  release and upload the installers. Without it every platform failed with "GITHUB_TOKEN is
  required"; together with the empty certificate, this is why the v0.2.0 tag produced no
  installers.

## [0.2.0] - 2026-10-26

### Changed

- Guidance explains where each engineering role starts, what it hands off and how the team reviews
  the result together.
- Home shows outstanding treatment decisions and threshold status accurately; five guided stages
  and seven analysis checks are labeled separately.
- Treatment decisions stay inside Analysis, with clearer feasibility labels and residual-risk
  explanations.
- Reports put blocking checks and reviewer tasks first; source checks open the relevant records;
  the full preview is optional and native printing opens it automatically.
- A separate, versioned gateway training example includes explained ratings, synthetic test
  evidence and a linked, unrated safety event; it preserves existing assessments and real-project
  defaults.
- Grouped controls have individual accessible names, and segmented choices support keyboard
  navigation.

### Notes

- Validated with 2,448 frontend tests across 138 files and 19 native library tests (two
  live-service tests intentionally ignored), plus production build, style checks and an
  independent code review.
- Installer packages are updater-signed only; Apple notarization and Windows code-signing are not
  configured, so operating systems may show trust warnings.
- Training ratings and evidence are teaching material, not approved policy or real test results.
  See the [release note](docs/releases/v0.2.0.md) for scope, limitations and verification
  evidence.
