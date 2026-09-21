# Distribution: auto-updater, release pipeline, signing — design

Date: 2026-09-22. The last roadmap item: make oxTARA a friction-free daily install.

**In-session (code, tests, evidence):** the Tauri v2 updater is fully wired — plugin
registered, updater keypair generated (private key git-ignored, public key embedded),
`createUpdaterArtifacts` enabled, a **Software updates** card in Settings with
Check for updates → download → install → restart and honest failure messages (no release
published yet, offline, or dev browser). A `release.yml` workflow builds signed, notarized
installers for macOS + Windows on `v*` tags via `tauri-action`, uploads the installers plus
the updater `latest.json` manifest to the GitHub release, and a `docs/release.md` checklist
names every secret it consumes.

**Runtime prerequisites (documented, user-owned):** Apple Developer certificate + notary
credentials, a Windows code-signing certificate (optional), and the updater signing key as
repo secrets. Until a release is tagged, the updater card reports "no update available"
truthfully — the failure path is part of the shipped, tested surface.

**Non-goals:** Linux packaging changes, nightly channels, delta updates, forced updates
(checks are always engineer-initiated).
