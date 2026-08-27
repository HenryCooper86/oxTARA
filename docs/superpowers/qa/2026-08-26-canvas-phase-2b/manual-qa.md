# TARA Canvas Phase 2 — Native Manual and Accessibility QA

Date: 2026-08-27 (Asia/Shanghai)

Application under test: `src-tauri/target/release/bundle/macos/oxTARA.app`

Method: direct observation in the packaged, ad-hoc-signed Tauri application through Computer Use. The reference project was returned to its pristine analytical state before final capture: Design 4, four elements, three flows, one warning, zero groups, and zero locked positions, with all changes saved. The presentation-only saved view `Task 8 Review` remains intentionally persisted as lifecycle evidence.

## Required viewport states

- [x] Supported wide state captured and inspected.
- [x] Exact configured 1080-min state with application sidebar, Saved views rail, and inspector expanded captured and inspected.
- [x] Compact state preserves access to navigation, inspector, layers, saved views, minimap, zoom, and status without persistent clipping.
- [x] Keyboard focus remains visible at both widths.

The native window uses `minWidth: 1080`. On this Mac's scaled display, the exact logical 1080 boundary produces a 922-pixel-wide Computer Use capture; the same scale maps the configured 1440-wide state to 1229 captured pixels. At the true minimum, the existing responsive rule presents Search as an icon-only, accessibly named command and keeps the command deck contained.

## Phase 2B navigation and presentation

- [x] Search by visible name (`Central gateway`).
- [x] Search by element ID/prefix and exact impact-dialog ID.
- [x] Search by kind (`External interactor`).
- [x] Search by protocol (`CAN FD`).
- [x] Search by security metadata (`authenticated`, mTLS).
- [x] Search by validation metadata (`warning`).
- [x] No-results state and clear action.
- [x] Search revealed `Connected services cloud` after the Elements layer was hidden, re-enabled the required layer, selected/framed the result, and restored inspector context.
- [x] Search revealed `Central gateway` inside collapsed `Task 8 Group` without analytically mutating the group.
- [x] Command-F opens Search; editable-field suppression was observed in the stencil filter.
- [x] Back and Forward traversed Central gateway and Connected services cloud, including disabled history endpoints.
- [x] Minimap pointer click navigation.
- [x] Minimap pointer drag navigation.
- [x] Minimap Arrow and Shift+Arrow navigation.
- [x] Minimap Home fit navigation.
- [x] Minimap keyboard focus, accessible name/description, current-viewport status, and visible indicator.
- [x] Elements, Flows, Trust boundaries, Analyst groups, Labels, Warnings, and Minimap visibility toggled independently; all were restored without document mutation.
- [x] Plain, Risk, and Coverage overlays were mutually exclusive and operable.
- [x] Saved view create and apply.
- [x] Saved view update, rename, duplicate, and remove.
- [x] Saved view restored its stored viewport, layer visibility, overlay, collapsed groups, and selection.
- [x] Transient search reveal of a collapsed group did not add an analytical undo entry.
- [x] Saved view persisted across a real Command-Q quit and exact-bundle-path relaunch.
- [x] Saved view survived analytical Undo/Redo/Undo.
- [x] Removal-dialog Escape restored focus to the saved-view row; shared Modal close-button/Escape/backdrop/parent-close and disabled-restoration behavior also passed the real StrictMode browser harness.
- [x] Accessible control names, pressed/selected/disabled states, and selection/validation/save announcements were exposed.
- [x] Focus mode entered and exited with selected context recoverable and an accessible exit control.
- [x] Analyze displayed all 12 threat records with search/filter, STRIDE data, deterministic provenance, and inspector context; returning to Design preserved operability.
- [x] Inspector presentation and overlay controls remained operable.

## Phase 2A editing regression

- [x] Add command created `Task 8 Probe` centered, selected it, and opened inspector context; Camera stencil mode entered and cancelled cleanly.
- [x] Alt+Right moved Braking ECU; Undo/Redo/Undo and autosave restored it.
- [x] Data-flow picker created `Task 8 Link` with CAN protocol plus source-authentication and integrity controls; the connect handle exposed connect mode and cancelled cleanly without a target.
- [x] Flow removal and Undo restoration.
- [x] Impact confirmation disclosed two consequences with exact element/flow IDs; Cancel retained them and Confirm removed both.
- [x] Copy/paste created one canvas object; Duplicate created another.
- [x] Four-element group creation, naming, collapse/reveal, rename, lock/unlock, and ungroup.
- [x] Shift-F10 context menu exposed Edit, Copy, Duplicate, Group/Lock reasons, and Remove.
- [x] Keyboard parity for search, add, context menu, move, undo, redo, grouping, and ungrouping.
- [x] Trust-boundary geometry changed from 458 x 194 to 478 x 194 with the named Width+ control and announced the update; Undo restored 458. The inherited unpositioned-boundary Add classification is directly covered by the new route regression.
- [x] Full-grid rendering and editing remained present at wide and exact-min states.
- [x] All temporary probes, flow, and group were removed; the original analytical model was saved before final capture.

## Visual review

- [x] Wide capture matched to the selected Phase 2 design reference.
- [x] True configured 1080-min capture matched with the application sidebar and Saved views rail expanded.
- [x] Accepted Phase 2A native evidence included in the same combined artifact.
- [x] Density and information hierarchy inspected.
- [x] Relative scale inspected.
- [x] Clipping and overflow inspected.
- [x] Visible focus inspected.
- [x] Combined artifact inspected at original resolution.

## Accepted non-blocking automation limitation

Computer Use could not reliably synthesize an HTML5 stencil drop onto blank WebView canvas or a connect-handle drag onto a target. Those pointer-only gestures are not claimed as observed. The same production add and connection operations completed through the native command/picker routes, placement/connect modes and cancellation were directly observed, and the production-boundary interaction suites cover pointer placement and connection semantics. This is consistent with the accepted Phase 2A evidence limitation and is not a product defect.

## Result

Passed. No P0, P1, or P2 native interaction, accessibility, or responsive defect was found.
