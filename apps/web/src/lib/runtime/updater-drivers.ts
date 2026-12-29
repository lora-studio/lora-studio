import type { Update } from "@tauri-apps/plugin-updater";
import { api, type HeadlessUpdateStatus } from "@/lib/api";
import { type JsonEventSourceHandle, openJsonEventSource } from "@/lib/runtime/sse";
import type { UpdateDownloadProgress } from "./updater-types";

export async function readDesktopVersion(): Promise<string | null> {
  const { getVersion } = await import("@tauri-apps/api/app");
  return getVersion();
}

export async function checkDesktopUpdate(): Promise<Update | null> {
  const { check } = await import("@tauri-apps/plugin-updater");
  return check();
}

export async function installDesktopUpdate(
  update: Update,
  onProgress: (progress: UpdateDownloadProgress) => void,
): Promise<void> {
  let downloaded = 0;
  let total: number | null = null;
  await update.downloadAndInstall((event) => {
    if (event.event === "Started") {
      total = event.data.contentLength ?? null;
      downloaded = 0;
      onProgress({
        downloaded: 0,
        total,
        percent: total && total > 0 ? 0 : null,
      });
    } else if (event.event === "Progress") {
      downloaded += event.data.chunkLength;
      const percent =
        total && total > 0 ? Math.min(100, Math.round((downloaded / total) * 100)) : null;
      onProgress({ downloaded, total, percent });
    } else if (event.event === "Finished") {
      onProgress({
        downloaded: total ?? downloaded,
        total,
        percent: 100,
      });
    }
  });
}

export async function restartDesktopApp(): Promise<void> {
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("restart_app");
}

interface HeadlessUpdateStreamOptions {
  onMessage: (
    msg: { type: string; status?: HeadlessUpdateStatus },
    handle: JsonEventSourceHandle,
  ) => void;
  onError: (handle: JsonEventSourceHandle) => void;
}

export function openHeadlessUpdateStream(
  options: HeadlessUpdateStreamOptions,
): JsonEventSourceHandle {
  return openJsonEventSource<{ type: string; status?: HeadlessUpdateStatus }>(
    "/api/system/update/stream",
    options,
  );
}

export async function waitForHeadlessRestart(isMounted: () => boolean): Promise<boolean> {
  const deadline = Date.now() + 30_000;
  await new Promise((resolve) => window.setTimeout(resolve, 700));
  while (Date.now() < deadline && isMounted()) {
    try {
      await api.getHealth();
      if (!isMounted()) return false;
      window.location.reload();
      return true;
    } catch {
      await new Promise((resolve) => window.setTimeout(resolve, 600));
    }
  }
  return false;
}
