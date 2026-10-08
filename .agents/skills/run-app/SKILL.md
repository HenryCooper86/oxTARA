---
name: run-app
description: Run and drive the oxTARA Tauri desktop app on macOS -- launch it, screenshot the window or the sidebar, and drive its UI by keyboard. Use when asked to start the app, take a screenshot of it, or confirm a change in the real app rather than in tests.
---

oxTARA is a **Tauri v2** desktop app: a Rust shell around a native
WKWebView. There is no CDP/Playwright attach point and no xvfb -- on
macOS it is driven with `osascript` (System Events) and captured with
`screencapture`. `.agents/skills/run-app/driver.sh` wraps both.

Each subcommand is a separate short-lived call; the app keeps running
in the background between them, so there is no REPL to hold open.

```bash
./.agents/skills/run-app/driver.sh launch
./.agents/skills/run-app/driver.sh sidebar brand
./.agents/skills/run-app/driver.sh quit
```

## Prerequisites

- **macOS.** This driver is macOS-only. On Linux/CI, fall back to the
  browser path below -- it covers anything that is purely frontend.
- **Two TCC permissions** for whichever terminal runs the driver:
  Screen Recording (for `screencapture`) and Accessibility (for System
  Events). Without them you get an empty PNG or an osascript error, not
  a clear message. Grant them in System Settings > Privacy & Security.
- **ImageMagick** (`magick`) for the crops and the half-scale views.
  Without it, `shot` still works; `sidebar` does not.

## Commands

| command | what it does |
|---|---|
| `launch` | `npm run tauri dev`, then wait for the window |
| `wait` | wait on an already-starting app, or report the build error |
| `bounds` | print the app window frame as `x y w h`, or nothing if there is none |
| `windows` | list every window the process owns -- for diagnosing a missing one |
| `shot [name]` | capture the window -> `$SHOT_DIR/<name>.png`, plus `<name>-view.png` |
| `sidebar [name]` | capture, then crop the sidebar column and the brand block |
| `palette <query>` | open ⌘K, type the query, screenshot it **without committing** |
| `enter` / `esc` | commit / dismiss |
| `type <text>` | type into the focused field |
| `key <code>` | raw key code (36 return, 53 escape, 48 tab) |
| `quit` | force-stop the app and the dev server for recovery |

Screenshots land in `/tmp/oxtara-shots` (override with `SCREENSHOT_DIR`).
The dev log goes to `/tmp/oxtara-dev.log` (override with `OXTARA_LOG`).

Use the app's **Quit** menu or `⌘Q` for a normal exit, which flushes pending analysis edits.
The driver's `quit` command kills processes and is only for recovery after testing; it
does not run the app's save handler.

**Open the `-view.png`, not the raw one.** `screencapture` returns
retina pixels, so a 1440x900pt window is a 2880x1800px file. The
half-scale copy is 1:1 with CSS pixels, so coordinates read off it match
the DOM.

## Driving the UI

**Clicking by coordinate does not work here.** `System Events ... click
at {x, y}` fails with `-25208` on this machine. Drive by keyboard
instead -- everything reachable in the app is reachable that way:

- `⌘K` command palette, then a fuzzy query -- the general path. Its
  matcher is a strict subsequence matcher, so type words in the order
  the command label uses them.
- `⌘1`..`⌘8` jump to the eight workspaces, `⌘F` search, `⌘\` the AI
  assistant, `?` the shortcut sheet. The table lives in
  `src/lib/shortcuts.ts`; the palette's command set in
  `src/lib/commands.ts`.

`palette <query>` deliberately stops before committing: look at the
screenshot, confirm the highlighted row is the command you meant, then
run `enter`. See Gotchas for why.

## Leave no trace

**The dev build writes to the real user data directory** --
`~/Library/Application Support/com.oxtara.taraagent/` (`projects/`,
`settings.json`). It is the same store the installed app uses, because
Tauri derives it from the bundle identifier, not from the build profile.
Driving the app is not a sandbox:

- Don't create or delete analyses to "test" something. The portfolio
  count on the Command center is the quick check that you didn't.
- **Theme and density are persisted settings.** Note what they were
  before you toggle one, and cycle back afterwards. The theme cycle is
  `light -> dark -> system`, so returning from `dark` takes two
  toggles, not one.

## Human path

```bash
npm run tauri dev     # opens the window; ⌘Q to quit
```

## Browser path (frontend-only, works anywhere)

`npm run dev` serves the frontend at http://localhost:1420 with no Rust
shell -- fine for layout, styling and brand checks, and the only option
off macOS. `npm run tauri dev` already starts this as its
`beforeDevCommand`, so the port is taken while the desktop app runs.

The catch: with no Tauri backend the store falls back to `localStorage`
(`tara-agent.*` keys, see `src/lib/store.tsx`), so this path does **not**
exercise desktop persistence, file dialogs, or anything in
`src-tauri/src/lib.rs`. Use the desktop path when the change touches
those.

## Gotchas

- **The dev binary is `tara-agent`, not `oxTARA`.** It is named for the
  Cargo crate, while `productName` in `tauri.conf.json` is the brand.
  `pgrep -f target/debug/tara-agent` and System Events' `process
  "tara-agent"` both want the crate name. Only a bundled release build
  is called `oxTARA.app`.
- **The window frame includes the ~28pt title bar.** System Events'
  `position` is the frame origin, so a capture of `{position, size}`
  starts at the title bar and web content begins 28pt lower. The crop
  offsets in `sidebar` assume the default 1440x900 window.
- **A live process does not mean a live window.** The app window can go
  away -- closed, or mid-relaunch after an HMR invalidation -- while the
  process stays up owning only the 1728x33 menu bar. `bounds` used to
  read `window 1` and hand that back as a perfectly plausible frame,
  which produced a 33pt-tall "screenshot" and surfaced two commands
  later as an ImageMagick *geometry does not contain image* error. It
  now skips anything under 400x300 (`OXTARA_MIN_W` / `OXTARA_MIN_H`),
  well below the app's own 1080x680 minimum, so an absent window reads
  as absent. Trust the empty output: it means there is nothing to
  capture, not that the check failed.
- **A first `⌘K` right after launch once landed a stray "Start a new
  TARA" dialog** alongside the command it ran. It did not reproduce on a
  later attempt with the same key sequence, so treat it as a timing race
  while the app is still settling rather than a rule about the palette.
  It is why `palette` screenshots instead of committing: check, then
  `enter`. If a dialog does appear, `esc` dismisses it without saving.
- **Launch time depends on what changed.** First-ever build: minutes.
  After a `src-tauri/` edit: ~30s. Relaunch with no Rust change: ~5s,
  measured. `launch` waits up to 600s (`OXTARA_LAUNCH_TIMEOUT`) and
  fails early if cargo reports an error.

## Troubleshooting

- **Empty or black PNG** -> Screen Recording permission not granted to
  this terminal.
- **`osascript` error -1728 / no window** -> the app is not running or
  has no window yet; `driver.sh wait`.
- **`shot` says the process owns no window >= 400x300** -> the window
  went away but the process did not. `driver.sh windows` shows what is
  left (a lone `0 0 1728 33` is the menu bar). `quit` then `launch`.
- **A screenshot that is a thin strip, or a crop error about geometry**
  -> an older driver captured a non-app window. Re-check with
  `driver.sh bounds`; it now refuses to return one.
- **`launch` reports BUILD FAILED** -> read `/tmp/oxtara-dev.log`; the
  first five cargo errors are printed.
- **Port 1420 in use** -> a previous `tauri dev` or `vite` survived.
  `driver.sh quit` kills both.
