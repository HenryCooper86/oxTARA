#!/usr/bin/env bash
# Driver for the oxTARA Tauri desktop app on macOS.
#
# The app is a native window, so there is no Playwright/CDP path -- this
# drives it with `osascript` (System Events) and captures it with
# `screencapture`. Each subcommand is a separate short-lived invocation;
# the app itself keeps running in the background between them.
#
# Usage: driver.sh <command> [args]   ("driver.sh help" for the list)

set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"

# The dev binary is named for the Cargo crate (`tara-agent`), NOT for
# tauri.conf.json's productName (`oxTARA`). System Events addresses the
# process by this name.
PROC="${OXTARA_PROC:-tara-agent}"
LOG="${OXTARA_LOG:-/tmp/oxtara-dev.log}"
SHOT_DIR="${SCREENSHOT_DIR:-/tmp/oxtara-shots}"
LAUNCH_TIMEOUT="${OXTARA_LAUNCH_TIMEOUT:-600}"

mkdir -p "$SHOT_DIR"

running() { pgrep -f "target/debug/$PROC" >/dev/null 2>&1; }

# Window frame as "x y w h", including the title bar.
bounds() {
  osascript -e "tell application \"System Events\" to tell process \"$PROC\" to get {position, size} of window 1" 2>/dev/null \
    | tr -d ' ' | tr ',' ' '
}

focus() { osascript -e "tell application \"System Events\" to tell process \"$PROC\" to set frontmost to true" >/dev/null 2>&1; }

cmd_launch() {
  if running; then echo "already running (pid $(pgrep -f "target/debug/$PROC" | head -1))"; cmd_wait; return; fi
  : > "$LOG"
  ( cd "$ROOT" && nohup npm run tauri dev > "$LOG" 2>&1 & )
  echo "launching; log: $LOG"
  cmd_wait
}

cmd_wait() {
  local deadline=$(( SECONDS + LAUNCH_TIMEOUT ))
  while (( SECONDS < deadline )); do
    # A window can lag the process by a second or two; require both.
    if running && [ -n "$(bounds)" ]; then echo "ready: window at $(bounds)"; return 0; fi
    if grep -qE "^error|error\[E|could not compile" "$LOG" 2>/dev/null; then
      echo "BUILD FAILED -- see $LOG"; grep -nE "^error|error\[E" "$LOG" | head -5; return 1
    fi
    sleep 2
  done
  echo "TIMEOUT after ${LAUNCH_TIMEOUT}s -- see $LOG"; tail -5 "$LOG"; return 1
}

# shot [name] -- full window, retina (2x the point size). Also writes a
# half-scale <name>-view.png, which is the one to actually open: it is
# 1:1 with CSS pixels, so coordinates read off it match the DOM.
cmd_shot() {
  local name="${1:-shot-$(date +%H%M%S)}" b x y w h
  b="$(bounds)"; [ -z "$b" ] && { echo "ERROR: no window -- launch first"; return 1; }
  read -r x y w h <<<"$b"
  focus; sleep 0.4
  screencapture -x -R"$x,$y,$w,$h" "$SHOT_DIR/$name.png" || return 1
  echo "shot: $SHOT_DIR/$name.png"
  if command -v magick >/dev/null 2>&1; then
    magick "$SHOT_DIR/$name.png" -resize 50% "$SHOT_DIR/$name-view.png"
    echo "view: $SHOT_DIR/$name-view.png   (open this one)"
  fi
}

# sidebar [name] -- just the 232pt sidebar column, upscaled to read the
# brand block and nav labels.
cmd_sidebar() {
  local name="${1:-sidebar}"
  cmd_shot "$name" >/dev/null || return 1
  command -v magick >/dev/null 2>&1 || { echo "ERROR: needs ImageMagick"; return 1; }
  magick "$SHOT_DIR/$name.png" -crop 464x0+0+0 +repage "$SHOT_DIR/$name-col.png"
  magick "$SHOT_DIR/$name.png" -crop 520x180+16+72 +repage -resize 180% "$SHOT_DIR/$name-brand.png"
  echo "column: $SHOT_DIR/$name-col.png"
  echo "brand:  $SHOT_DIR/$name-brand.png"
}

cmd_type() { focus; sleep 0.3; osascript -e "tell application \"System Events\" to keystroke \"$1\"" >/dev/null; }
cmd_key()  { focus; sleep 0.2; osascript -e "tell application \"System Events\" to key code $1" >/dev/null; }
cmd_enter(){ cmd_key 36; }
cmd_esc()  { cmd_key 53; }

# palette <query> -- open the command palette, type the query, and
# screenshot it WITHOUT committing. Look at the shot, confirm the
# highlighted row is the command you meant, then run `enter`.
cmd_palette() {
  local q="$*"
  focus; sleep 0.5
  osascript -e "tell application \"System Events\" to keystroke \"k\" using command down" >/dev/null
  sleep 1.0   # the palette mounts and takes focus; typing sooner loses keystrokes to the page
  osascript -e "tell application \"System Events\" to keystroke \"$q\"" >/dev/null
  sleep 0.8
  cmd_shot "palette" >/dev/null
  if command -v magick >/dev/null 2>&1; then
    magick "$SHOT_DIR/palette.png" -crop 1700x700+700+300 +repage -resize 45% "$SHOT_DIR/palette-view.png"
    echo "palette: $SHOT_DIR/palette-view.png  -- check the highlighted row, then: driver.sh enter"
  else
    echo "palette: $SHOT_DIR/palette.png -- check the highlighted row, then: driver.sh enter"
  fi
}

cmd_quit() {
  pkill -f "target/debug/$PROC" 2>/dev/null
  sleep 1
  pkill -f "tauri dev" 2>/dev/null
  pkill -f "vite" 2>/dev/null
  sleep 1
  running && { echo "still running"; return 1; }
  echo "stopped"
}

cmd_help() {
  cat <<'EOF'
launch          start `npm run tauri dev`, wait for the window
wait            wait for an already-starting app (or report the build error)
bounds          print the window frame: x y w h
shot [name]     screenshot the window -> $SHOT_DIR/<name>.png (+ -view.png at 1:1 CSS px)
sidebar [name]  screenshot, then crop the sidebar column and the brand block
palette <query> open the ⌘K palette and type <query>, then SCREENSHOT WITHOUT COMMITTING
enter | esc     commit / dismiss
type <text>     type text into the focused field
key <code>      raw key code (36=return, 53=escape, 48=tab)
quit            stop the app and the dev server
EOF
}

case "${1:-help}" in
  launch) cmd_launch ;;
  wait) cmd_wait ;;
  bounds) bounds ;;
  shot) shift; cmd_shot "${1:-}" ;;
  sidebar) shift; cmd_sidebar "${1:-}" ;;
  palette) shift; cmd_palette "$@" ;;
  enter) cmd_enter ;;
  esc) cmd_esc ;;
  type) shift; cmd_type "$*" ;;
  key) shift; cmd_key "$1" ;;
  quit) cmd_quit ;;
  help|*) cmd_help ;;
esac
