import type { Update } from "@tauri-apps/plugin-updater";

// Tauri otherwise reuses the short manifest request timeout for the entire archive.
const DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000;

export async function installSignedUpdate(
  update: Pick<Update, "downloadAndInstall">,
  report: (percent: number | null) => void,
) {
  let total = 0;
  let downloaded = 0;
  await update.downloadAndInstall((event) => {
    if (event.event === "Started") {
      total = event.data.contentLength ?? 0;
      downloaded = 0;
      report(total ? 0 : null);
    } else if (event.event === "Progress") {
      downloaded += event.data.chunkLength;
      if (total) report(Math.min(99, Math.round(downloaded / total * 100)));
    } else if (event.event === "Finished") {
      // Transfer completion precedes signature verification and installation.
      report(100);
    }
  }, { timeout: DOWNLOAD_TIMEOUT_MS });
}
