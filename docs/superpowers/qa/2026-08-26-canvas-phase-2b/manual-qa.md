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

- [x] From a cold launch of the exact rebuilt signed bundle, before any window resize, the route-owned empty-canvas `Fit model` action changed zoom from 100% to 70%, widened the minimap viewport from 95 to 136, and enabled Back. Mod+F then opened local System canvas Search; `Central gateway` returned three results and Enter selected/framed the element at viewport x 38 with inspector and one-selected status.
- [x] Search by visible name (`Central gateway`).
- [x] Search by element ID/prefix and exact impact-dialog ID.
- [x] Search by kind (`External interactor`) and stable human kind (`data flow`). The corrected `data flow` query returned exactly three results in diagram order: `Remote commands`, `Vehicle service traffic`, and `Chassis control messages`.
- [x] Search by protocol (`CAN FD`).
- [x] Search by security metadata (`authenticated`, mTLS).
- [x] Search by validation metadata (`warning`). The rebuilt app returned exactly one result, `Chassis control messages`, with its `Warning` status exposed.
- [x] No-results state and clear action.
- [x] Search revealed `Connected services cloud` after the Elements layer was hidden, re-enabled the required layer, selected/framed the result, and restored inspector context.
- [x] Search revealed `Central gateway` inside collapsed `Task 8 Group` without analytically mutating the group.
- [x] Command-F on the unblocked canvas opened local System canvas Search and retained its current query. In the open Add architecture element modal it left that modal in ownership and did not replace it with either canvas or Shell search; editable-field suppression remained intact. Exact default/prevent/propagation ordering is covered by the focused behavioral listener test.
- [x] Back and Forward traversed Central gateway and Connected services cloud, including disabled history endpoints.
- [x] Minimap pointer click and pointer drag navigation.
- [x] Minimap Arrow and Shift+Arrow navigation.
- [x] Minimap current-viewport pointer-down/up with no movement retained viewport `x 21, y 17, width 91, height 65` and left Back disabled.
- [x] A real minimap drag moved the viewport to `x 56, y 30`; one Back returned to the start and disabled Back, while one Forward returned to the moved endpoint and disabled Forward, proving one coalesced history entry.
- [x] At the persisted horizontal edge (`x 109, y 30, width 59, height 63`) an outward ArrowLeft left the viewport unchanged and both history endpoints disabled.
- [x] Minimap Home fit navigation.
- [x] Minimap keyboard focus, accessible name/description, current-viewport status, and visible indicator.
- [x] Elements, Flows, Trust boundaries, Analyst groups, Labels, Warnings, and Minimap visibility toggled independently; all were restored without document mutation. With `Central gateway` selected, hiding Elements retained status `1 selected` and exposed `1 object selected. 1 selected object hidden.`; restoring Elements changed the live announcement back to `Selected element: Central gateway` without changing selection.
- [x] Plain, Risk, and Coverage overlays were mutually exclusive and operable.
- [x] Saved view create and apply.
- [x] Saved view update, rename, duplicate, and remove.
- [x] Saved view restored its stored viewport, layer visibility, overlay, collapsed groups, and selection.
- [x] Transient search reveal of a collapsed group did not add an analytical undo entry.
- [x] The Saved views rail itself remained selected across an Analysis → TARA Canvas route round-trip and across a real Command-Q quit, exact-bundle-path relaunch, project reopen, and TARA Canvas reopen. `Task 8 Review` also remained available and applied successfully.
- [x] Saved view survived analytical Undo/Redo/Undo.
- [x] Removal-dialog Escape restored focus to the saved-view row; shared Modal close-button/Escape/backdrop/parent-close and disabled-restoration behavior also passed the real StrictMode browser harness.
- [x] Accessible control names, pressed/selected/disabled states, and selection/validation/save announcements were exposed.
- [x] Focus mode entered and exited with selected context recoverable and an accessible exit control.
- [x] Analyze displayed all 12 threat records with search/filter, STRIDE data, deterministic provenance, and inspector context; returning to Design preserved operability.
- [x] Inspector presentation and overlay controls remained operable.

## Phase 2A editing regression

- [x] Add command created `Task 8 Probe` centered, selected it, and opened inspector context; Camera stencil mode entered and cancelled cleanly.
- [x] Native pointer click activated the enabled `Steering ECU` Add-rail stencil; one native pointer click on blank canvas completed placement. Design increased from 4 to 5, `Steering ECU` was selected, its Add row became disabled as already present, `ELEMENT PROPERTIES Steering ECU` opened, status reported one selected, and the add announcement was visible. Undo restored Design 4, the enabled stencil, zero selected, four original element rows, three original flow rows, and all changes saved.
- [x] Inactive captured empty-canvas pointer-up cleared a selected `Central gateway` from one selected to zero selected; the focused browser matrix separately proves moved pans and non-pan drafts preserve selection.
- [x] Alt+Right moved Braking ECU; Undo/Redo/Undo and autosave restored it.
- [x] Data-flow picker created `Task 8 Link` with CAN protocol plus source-authentication and integrity controls; the connect handle exposed connect mode and cancelled cleanly without a target.
- [x] Native pointer selected `Connected services cloud`, exposed its visible connect handle, and dragged that handle from captured coordinates `(618, 406)` to the valid `Central gateway` target at `(930, 406)`. The pointer-created draft preserved source and destination in the real flow editor; saving `Pointer cloud to gateway` increased flows from 3 to 4, selected the new relationship, exposed `FLOW PROPERTIES`, both endpoints and CAN, and reported one selected. Undo restored exactly three original flow rows, Design 4, Analyze 12, zero selected, and all changes saved.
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

## Native pointer gesture closure

Both reviewer-requested outcomes completed in the exact rebuilt, ad-hoc-signed app through Sky native pointer input. The material after-state captures are `native-pointer-stencil-placed.jpeg` and `native-pointer-connect-created.jpeg`; fresh accessibility trees supplied the before/after counts, selected names, inspector text, status, and cleanup proof above.

A final literal drag from the enabled `Steering ECU` icon/background to unquestionably blank canvas did not emit WebKit's custom HTML5 `DataTransfer`, so stencil drag-and-drop is not marked as synthesized or passed by Sky. The binding Phase 2 design also defines activate-then-place as a first-class stencil path. That path initially exposed a real native defect: root pointer capture retargeted pointer-up, while the route had no single-click placement path. A focused RED test pinned active/unmoved versus inactive, moved-pan, and non-pan cases; the scoped fix routes only an active, unmoved background pan draft to the existing typed `add-at` command. The rebuilt signed app then completed the real pointer activation and blank-canvas placement described above. Ordinary selection remains on the inactive path, and moved background presses remain pans.

## Result

Passed. All final whole-branch findings and the initial committed-frame correction were reverified in the exact rebuilt signed app, the analytical model and `Task 8 Review` presentation were restored, and no P0, P1, or P2 native interaction, accessibility, responsive, or visual defect remains.
