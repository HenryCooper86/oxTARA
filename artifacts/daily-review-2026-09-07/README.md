# Daily engineering review verification — 7 September 2026

- Full suite: 84 files / 1,699 tests passed. Production build, style lint and whitespace checks passed.
- Nine comparison regressions cover: unchanged records, timestamps/report edits ignored, changed feasibility with unchanged decisions, added/removed paths, linked versus unrelated damage, revised decisions, architecture changes versus canvas layout, newly scoped assets, retained threats after path removal, and corrupted/foreign baselines. Some cases share a test.
- Browser fixture created through the real governance helpers with a local owner and two sealed baselines. Only isolated automation storage was used.
- Latest baseline comparison shows one added path, three changed records, one removed path, and one potentially stale decision. Removed rows have no live navigation button. The decision filter isolates the flagged path; selecting an older baseline updates the comparison.
- Open record highlights the exact path in the asset editor. Review decision opens the correct Assurance treatment form with the saved rationale. A project without a baseline shows a route to Governance.
- Dark desktop (1440×1000) and light compact (1080×800) screenshots inspected. Compact body width equals viewport width; no page overflow. No browser errors.
- The comparison reads existing baseline snapshots and never edits approval history. It covers item/asset scope, threats/controls, paths, damage used by paths, attributed architecture, and treatment decisions. It does not establish approval, effectiveness, or personal last-review time. Existing lifecycle change assessments have a separate navigation action.
- Native packaging was not rebuilt.
