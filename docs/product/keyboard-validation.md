# Section and Canvas tab keyboard validation

## Behavior

The seven shared section-tab groups and three Canvas groups have accessible names and unique tab IDs linked to their active content panel. The active panel names itself through its selected tab and is focusable. One available tab participates in the page Tab sequence; the group uses manual activation so moving focus does not load an expensive report or discard an editor's panel state.

- Left/Right moves focus between available horizontal tabs and wraps at the ends. Canvas tools use Up/Down in their vertical rail. Home/End goes to the first/last available tab.
- Enter or Space activates the focused tab through native button behavior.
- Tab leaves the group; Shift+Tab reentry returns to the selected tab.
- Horizontal groups leave Up/Down and modified arrows unhandled.
- External selection changes repair focus only when that group owns focus. Editor focus is retained.
- Disabling or removing the focused tab recovers to an available selection; unrelated availability changes preserve valid focus.

The shortcut sheet explains the section-tab controls. The interaction follows the [W3C manual-activation tabs guidance](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/). This is an implementation and regression record, not a screen-reader conformance claim.

## Local evidence

`npm run test:keyboard` builds the real components in a disposable headless Chrome profile. Its runner attaches only to the new blank page it created, sends [Chrome Input keyboard events](https://chromedevtools.github.io/devtools-protocol/tot/Input/), and shuts down the owned process afterward. It uses Node built-ins; no automation dependency or instrumentation is shipped in the production bundle.

The fixture verifies 113 trusted browser keydown events and zero untrusted events. It exercises Reports (5 tabs), Guidance/library (4), Functional safety (3), Assurance (3), Local governance (4), Product assurance (6), its nested Operations group (4), Canvas lenses (5, with only System available), System Design/Analyze (2), and Canvas tools (4). Every selected tab must resolve to an existing named panel. The runner requires all ten named groups and their expected tab counts, not just a total number of results.

A separate controlled fixture covers disabled skipping, wraparound, Home/End, native Enter/Space activation, Tab/Shift+Tab movement, manual activation, external selection, focused-tab disable/removal, and valid-focus preservation. The document-level event observer verifies Up/Down behavior (ArrowUp exercised) and modified ArrowLeft are not prevented or stopped by the tab group. Native browser events reproduced focus loss when disabling a focused tab; the hook now retains ownership through that blur and restores an available tab.

Two markup unit tests failed before the new names, roving tab stops and panel links were implemented. The full frontend suite passes 154 files / 2,603 tests. Build/typecheck and the 48 narrow-layout scans also pass. The Reports direct-render test harness now supplies its own stable `useId` value; real-browser checks exercise React's actual IDs.

Independent review found no Critical or Important issue. Its two Minor findings were addressed: enabling another tab previously reset a still-valid focused tab, reproduced by a failing browser assertion; the fixture now also checks unhandled-key propagation and focused-tab removal. No separate independent re-review of those final changes is claimed.

JSON evidence is generated under ignored `artifacts/keyboard/` and uploaded by CI. Local evidence does not imply GitHub Actions or native platform acceptance passed.

## Canvas follow-up

The trusted-event test first failed because the System lens had no linked panel. All three Canvas groups now reuse the same navigation hook. The System lens labels the workspace grid; Design/Analyze labels the canvas surface. Existing focus-mode targeting remains on that surface, and both panels have visible keyboard focus outlines. Unavailable lenses remain disabled and are skipped.

The vertical rail supports manual activation, wraparound and Home/End. Its collapse control is outside the tablist and retains focus; its hidden panel keeps a stable ID but has no mounted content or selected tab while collapsed. Space on a tab reopens that panel; the separate expand control also restores it. The reset-threat action is likewise outside the mode tablist and has an explicit accessible name. The browser test verifies these transitions, untouched horizontal-arrow propagation, and unique IDs in the real Canvas route. Independent source review found no actionable issue. The 2,603-test suite, production build/typecheck, lint (zero errors; 178 warnings), style checks, and saved-view/Architecture/onboarding DOM interactions pass. That increment also passed the then-existing 24 accessibility and 48 narrow-layout baseline scans. A subsequent Canvas coverage increment expands those to 30 and 60 scans, including Design, Analyze and collapsed tools; see [accessibility validation](accessibility-validation.md).

## Beginner workflow and dialog recovery

`npm run test:keyboard:journey` runs the actual App, including its lazy routes, forms, dialogs, storage and browser export code, in a fresh disposable Chrome profile. It checks the following eighteen steps.

1. Open the setup dialog, traverse its Tab cycle, use Shift+Tab and Escape, and recover opener focus.
2. Enter assessment name/context and create the assessment.
3. Define and save a system boundary.
4. Edit that boundary and verify autosave. Open the same assessment from Home, undo the edit, return through Home again, and redo it. Verify both names in storage.
5. Add an asset and verify its stored description.
6. Navigate to Reports and download a Markdown report containing the assessment, asset and Draft status.
7. Download and parse the full JSON backup; verify identity and asset content.
8. Cancel moving the assessment to Trash and retain its data and button focus.
9. Move it to Trash, restore it, and compare the complete stored project with its pre-deletion content.
10. Reopen the restored assessment and verify its identity/content again.
11. Create a separate training example and follow its linked boundary, asset and damage scenario, including the teaching rationale.
12. Open the attack path, change elapsed-time feasibility from 3 to 5 with numeric keyboard selection, and verify persisted ratings and the displayed change from AF 3 / risk 3 to AF 5 / risk 5.
13. Reject whitespace-only treatment rationale, edit the decision/rationale/decider, and navigate away/back while preserving the unsaved draft and unchanged recorded decision.
14. Save the decision explicitly and verify the new recorded fields and cleared unsaved indicator.
15. Search the risk register by path reference, review its decision, return to the same filtered row with keyboard focus, and clear the search.
16. Finish practice and prove the assessment remains Draft, practice progression leaves project content unchanged, and the separate user assessment is untouched.
17. Restart practice and return to its first step with Previous, preserving focus on a usable action.
18. Draft the optional report narrative, inspect a linked threat, return to the same reference, and accept the draft with keyboard focus restored to its evidence summary.

The fixture uses only trusted browser key events and [Input.insertText](https://chromedevtools.github.io/devtools-protocol/tot/Input/) for in-page interactions. It never calls application mutation ports, element click/focus methods, or form setters. DOM and localStorage reads provide assertions. Text insertion exercises browser input events but does not simulate a physical keyboard layout or IME composition. Each reached control must be fully visible in the viewport. The expanded run records 815 trusted keydown events, thirteen trusted input events, and zero untrusted events.

The two browser confirmation dialogs are a separate boundary: the runner checks their exact messages and supplies cancel/accept through [Page.handleJavaScriptDialog](https://chromedevtools.github.io/devtools-protocol/tot/Page/). These are explicitly not keyboard or native-dialog acceptance. Downloads use the browser's real download path under the owned temporary profile; the test reads the completed Markdown and JSON files. No download, confirmation or storage mock replaces application behavior.

Modified-A key events carry Chromium's documented `selectAll` editing command; the fixture checks the actual selection range before inserting text and the exact field value afterward. This avoids mistaking incomplete selection in the protocol driver for an application validation failure. Native select controls are exercised through numeric typeahead. End/arrow popup interaction did not change selection in the local headless transport and is not claimed as validated native popup behavior. [Chromium input protocol](https://github.com/ChromeDevTools/devtools-protocol/blob/master/json/browser_protocol.json).

The initial journey failed when creating an assessment removed the dialog opener and left focus on the page body. Modal now remembers the opener's focusable ancestor elements and, only if normal restoration leaves focus on body, tries the closest connected visible region. It skips inert and aria-hidden ancestors, preserves focus already assigned to a replacement editor, and respects disabled restoration. The real journey verifies exact destinations: the main workspace after project creation and the Analysis editor after boundary/asset creation. Editing an existing boundary still returns to its surviving Edit button. A tightened final assertion also reproduced lost focus when reopening the restored assessment from Home. Shell now remembers the last focused element and recovers to main on a view change only when that element was removed and focus is on body; sidebar buttons and newly assigned focus remain intact. The journey asserts main focus after reopening and unchanged sidebar focus after navigation.

The separate DOM harness runs under React StrictMode and tests removed openers, hidden ancestors, newly autofocused replacement editors and disabled fallback, alongside the existing close/Escape/backdrop/unmount checks. The 2,603-test suite and production build/typecheck pass. Independent review found no actionable issue and inspected the original ten-checkpoint artifact. CI runs both keyboard commands and uploads `artifacts/keyboard/journey.json` with the focus trace, download filenames, event counts and separately recorded confirmations.

## Risk, treatment and practice follow-up

The extended run covers the actual training risk editor and treatment panel. Required rationale validation, native radio-key selection, unsaved draft retention across view changes, explicit persistence, and the distinction between local practice and approval are checked against both the UI and stored project data. It uses the fictional example's documented default matrix; this is a software regression check, not validation of real vehicle ratings.

A final focus assertion failed when Finish removed its own button. TrainingWalkthrough now captures the focused practice action before a progress change and recovers to the first enabled action only when that button was removed and focus fell to body. It leaves surviving buttons and newly assigned focus alone. Trusted events verify Finish → Restart, Restart → Open boundary, and Previous → Open boundary at the first step. Independent review found no actionable issue and inspected the original sixteen checkpoints. The full 2,603-test suite, build/typecheck, lint (zero errors; 178 warnings), style checks, ten-group keyboard test, existing interaction suite and 30 accessibility scans pass.

## Remaining scope

The browser journey covers blank-assessment creation/edit/export/recovery and the training risk/treatment/practice path. Other dialogs and error paths, complete keyboard focus appearance, native WebKit/WebView2 behavior and dialogs, actual VoiceOver/NVDA sessions, and real beginner observations remain acceptance work. No installed native application was launched for these browser checks.
