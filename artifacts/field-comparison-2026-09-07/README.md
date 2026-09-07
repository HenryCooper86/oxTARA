# Field-level baseline comparison — 7 September 2026

The existing **Analysis → Risk register → Changes since baseline** view now expands each record into a field table showing baseline and current values. Changed records include changed supporting evidence; added/deleted records show their own content without implying that their ancestor scope was added/deleted. Removed records retain readable baseline evidence without live edit links.

## Verification

- Frontend: 84 test files / 1,704 tests passed; production build, style lint and whitespace checks passed.
- Five new regression tests cover exact feasibility values, damage identity despite reordering, multiline rationale, absent versus blank fields, deleted-record evidence, and newly added record scope. Existing tests still cover integrity checks, unchanged-data behavior, source targets and stale-decision detection.
- Production browser: inspected field tables on a real two-baseline governance fixture; verified baseline selection updates the values, removed paths display baseline evidence, and keyboard Enter toggles the native details control.
- Dark 1440×1000 and light 1080×800 screenshots inspected. At compact width, document width equals viewport width and the field table fits its panel. No browser errors.
- Rust: all 13 tests passed with `cargo test --locked --manifest-path src-tauri/Cargo.toml`.
- Native packaging: `npm run tauri build` produced `src-tauri/target/release/bundle/macos/oxTARA.app` and `src-tauri/target/release/bundle/dmg/oxTARA_0.1.0_aarch64.dmg`. `codesign --verify --deep --strict` passed. Build uses the existing ad-hoc identity; notarization is not configured. The package was built but not installed over the user's app; native save dialogs were not exercised.

No stored project schema, rating calculation, baseline digest or approval history was changed. CAL-table validation against the licensed standard remains outstanding.
