# Releasing oxTARA (and the updater)

One-time secrets (GitHub → Settings → Secrets and variables → Actions):

| Secret | What it is |
|---|---|
| `TAURI_SIGNING_PRIVATE_KEY` | Contents of `secrets/oxtara-updater.key` (generated 2026-09-22, git-ignored). Rotate with `npx tauri signer generate -w secrets/oxtara-updater.key` and update the pubkey in `src-tauri/tauri.conf.json` — rotation invalidates updates for already-shipped builds, so do it before wide distribution if the key may have leaked. |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Empty for the generated key; set if you rotate with a password. |
| `APPLE_CERTIFICATE` / `APPLE_CERTIFICATE_PASSWORD` / `APPLE_SIGNING_IDENTITY` | Apple Developer certificate (base64 .p12) — see [Tauri macOS code signing](https://tauri.app/distribute/sign/macos/). |
| `APPLE_ID` / `APPLE_PASSWORD` / `APPLE_TEAM_ID` | Notarization (app-specific password). |
| Windows certificate secrets | Optional; without them Windows builds ship unsigned (SmartScreen warning). |

All Apple and Windows signing secrets are optional. Without the Apple ones, release.yml leaves them
out of the build environment entirely, the app is ad-hoc signed, and notarization is skipped, so
macOS shows a Gatekeeper warning on first launch.

Cutting a release: bump `version` in `package.json`, the root entries in `package-lock.json`,
`src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, and the app entry in `src-tauri/Cargo.lock`, commit,
then `git tag vX.Y.Z && git push origin vX.Y.Z`.

A tag builds nothing by itself: `release.yml` first asserts the tag matches every declared
version (a partial bump fails with the offending file named), then runs the full CI suite
on the tagged commit — the same reusable jobs `ci.yml` uses. Only when both gates pass does
the signing matrix run, so a tag on untested or inconsistently versioned code cannot ship.
The matrix then builds both macOS targets and Windows, signs/notarizes with the secrets, and
attaches installers **and** `latest.json` to a draft release — publish the draft, and the
in-app updater (Settings → Software updates) starts offering it. Until the first release
exists, the card truthfully reports "no update available".

Local verification: `npm run tauri build` produces updater artifacts when
`createUpdaterArtifacts` is true (already set) and `TAURI_SIGNING_PRIVATE_KEY` is exported.
