# Distribution: auto-updater + release pipeline — delivery evidence (2026-09-22)

Increment: `docs/superpowers/specs/2026-09-22-distribution-design.md`. The final roadmap
item: manual in-app update checks, updater signing, and a signed/notarized release pipeline.

## What shipped

- **Updater wired end to end**: `tauri-plugin-updater` (+ `plugin-process` for the post-install
  relaunch) registered in Rust and permitted in capabilities; `createUpdaterArtifacts: true`;
  a generated updater keypair — public key embedded in `tauri.conf.json`, private key at
  `secrets/oxtara-updater.key` (git-ignored; rotation documented in `docs/release.md`).
- **Settings → Software updates**: engineer-initiated Check → download → verified install →
  relaunch, with honest messages for every failure mode. Verified in the dev browser:
  the card reports "Update checks run in the desktop app." (`ui-software-updates.png`);
  with no release published yet, the desktop path reports "No update available".
- **`release.yml`**: on `v*` tags builds both macOS targets and Windows via `tauri-action`,
  signs/notarizes from repo secrets, attaches installers + the updater `latest.json` to a
  draft GitHub release. `docs/release.md` lists every required secret, the key-rotation rule
  and the local verification command.

## Gates

`npx tsc --noEmit` · `npm run lint:styles` · full suite **116 files / 2,115 tests passed**
(1 new) · `npm run build` · `cargo check` with both new plugins.

Runtime prerequisites remain user-owned (Apple Developer credentials, optional Windows
certificate, private key as a repo secret) — documented in `docs/release.md`.
