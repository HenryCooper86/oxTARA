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

## Remaining scope

Full keyboard-only creation/editing/export/recovery flows, native WebKit/WebView2 behavior, actual VoiceOver/NVDA sessions, and real beginner observations remain acceptance work. No installed native application was launched for these browser checks.
