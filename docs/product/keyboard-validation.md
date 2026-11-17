# Shared section-tab keyboard validation

## Behavior

The seven shared section-tab groups have accessible names and unique tab IDs linked to their active content panel. The active panel names itself through its selected tab and is focusable. One available tab participates in the page Tab sequence; the group uses manual activation so moving focus does not load an expensive report or discard an editor's panel state.

- Left/Right moves focus between available tabs and wraps at the ends. Home/End goes to the first/last available tab.
- Enter or Space activates the focused tab through native button behavior.
- Tab leaves the group; Shift+Tab reentry returns to the selected tab.
- Horizontal groups leave Up/Down and modified arrows unhandled.
- External selection changes repair focus only when that group owns focus. Editor focus is retained.
- Disabling or removing the focused tab recovers to an available selection; unrelated availability changes preserve valid focus.

The shortcut sheet explains the section-tab controls. The interaction follows the [W3C manual-activation tabs guidance](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/). This is an implementation and regression record, not a screen-reader conformance claim.

## Local evidence

`npm run test:keyboard` builds the real components in a disposable headless Chrome profile. Its runner attaches only to the new blank page it created, sends [Chrome Input keyboard events](https://chromedevtools.github.io/devtools-protocol/tot/Input/), and shuts down the owned process afterward. It uses Node built-ins; no automation dependency or instrumentation is shipped in the production bundle.

The fixture verifies 82 trusted browser keydown events and zero untrusted events. It exercises Reports (5 tabs), Guidance/library (4), Functional safety (3), Assurance (3), Local governance (4), Product assurance (6), and its nested Operations group (4). Every selected tab must resolve to an existing named panel. The runner requires all seven named groups and their expected tab counts, not just a total number of results.

A separate controlled fixture covers disabled skipping, wraparound, Home/End, native Enter/Space activation, Tab/Shift+Tab movement, manual activation, external selection, focused-tab disable/removal, and valid-focus preservation. The document-level event observer verifies Up/Down behavior (ArrowUp exercised) and modified ArrowLeft are not prevented or stopped by the tab group. Native browser events reproduced focus loss when disabling a focused tab; the hook now retains ownership through that blur and restores an available tab.

Two markup unit tests failed before the new names, roving tab stops and panel links were implemented. The full frontend suite passes 154 files / 2,603 tests. Build/typecheck and the 48 narrow-layout scans also pass. The Reports direct-render test harness now supplies its own stable `useId` value; real-browser checks exercise React's actual IDs.

Independent review found no Critical or Important issue. Its two Minor findings were addressed: enabling another tab previously reset a still-valid focused tab, reproduced by a failing browser assertion; the fixture now also checks unhandled-key propagation and focused-tab removal. No separate independent re-review of those final changes is claimed.

JSON evidence is generated under ignored `artifacts/keyboard/` and uploaded by CI. Local evidence does not imply GitHub Actions or native platform acceptance passed.

## Remaining scope

The three bespoke Canvas tab groups (lenses, rail panels, and System design/analyze) are separate implementations and remain to be aligned with this behavior. Full keyboard-only creation/editing/export/recovery flows, native WebKit/WebView2 behavior, actual VoiceOver/NVDA sessions, and real beginner observations remain acceptance work. No installed native application was launched for these browser checks.
