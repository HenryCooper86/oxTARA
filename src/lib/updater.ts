// oxTARA — the update-check wrapper behind Settings → Software updates. Checks are always
// engineer-initiated (no background polling), and every failure is a plain sentence:
// the dev browser has no updater plugin, an unpublished release means "no update available",
// and a network error says so. The private half of the signing key never ships — the app
// verifies update packages against the public key embedded in tauri.conf.json.
import { isTauri } from "./store-context";
import { persistenceErrorMessage } from "./store-helpers";

export type UpdateCheckResult =
  | { ok: true; version: string; body?: string; install: () => Promise<void> }
  | { ok: false; reason: string };

export async function checkForUpdates(): Promise<UpdateCheckResult> {
  if (!isTauri()) {
    return { ok: false, reason: "Update checks run in the desktop app." };
  }
  try {
    const { check } = await import("@tauri-apps/plugin-updater");
    const update = await check();
    if (!update) return { ok: false, reason: "No update available — you are on the latest release." };
    return {
      ok: true,
      version: update.version,
      body: update.body,
      install: async () => {
        // Download, verify against the embedded public key, install and restart.
        await update.downloadAndInstall();
        const { relaunch } = await import("@tauri-apps/plugin-process");
        await relaunch();
      },
    };
  } catch (error) {
    return { ok: false, reason: persistenceErrorMessage("Update check failed", error) };
  }
}
