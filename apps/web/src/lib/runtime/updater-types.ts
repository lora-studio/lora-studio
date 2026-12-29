import type { HeadlessUpdateStatus } from "@/lib/api";

export type UpdateStatus =
  | "idle"
  | "unsupported"
  | "checking"
  | "up-to-date"
  | "available"
  | "downloading"
  | "ready-to-restart"
  | "error";

export type UpdaterMode = "desktop" | "headless" | "web";

export interface AvailableUpdateInfo {
  version: string;
  currentVersion: string;
  date?: string;
  body?: string;
  downloadSizeBytes?: number | null;
  releaseUrl?: string;
  releaseInfoLoading?: boolean;
  releaseInfoFailed?: boolean;
}

export interface UpdateDownloadProgress {
  downloaded: number;
  total: number | null;
  percent: number | null;
}

export interface AppUpdaterState {
  mode: UpdaterMode;
  supported: boolean;
  canInstall: boolean;
  installAutoRestarts: boolean;
  unsupportedReason: string | null;
  statusMessage: string | null;
  appVersion: string;
  status: UpdateStatus;
  autoCheckUpdates: boolean;
  lastCheckedAt: string | null;
  availableUpdate: AvailableUpdateInfo | null;
  downloadProgress: UpdateDownloadProgress | null;
  error: string | null;
  setAutoCheckUpdates: (enabled: boolean) => void;
  checkForUpdates: (options?: { silent?: boolean }) => Promise<void>;
  installUpdate: () => Promise<void>;
  restartToApply: () => Promise<void>;
}

export interface UseAppUpdaterOptions {
  fallbackVersion?: string | null;
  backendReady?: boolean;
  onOpenUpdatesSettings?: () => void;
}

export function formatUpdaterError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (!raw || raw === "[object Object]") {
    return "Unable to check for updates right now.";
  }
  return raw;
}

export function mapHeadlessStatus(res: HeadlessUpdateStatus): UpdateStatus {
  if (res.status === "syncing") return "downloading";
  if (res.status === "restarting") return "ready-to-restart";
  return res.status;
}

export function detectInstallAutoRestarts(isDesktop: boolean): boolean {
  if (!isDesktop || typeof navigator === "undefined") return false;
  return /\bWin/i.test(navigator.platform || navigator.userAgent);
}

export function mergeHeadlessAvailableUpdate(
  prev: AvailableUpdateInfo | null,
  snap: HeadlessUpdateStatus,
  fallbackAppVersion: string,
): AvailableUpdateInfo {
  const sameVersion = prev?.version === snap.available_version;
  const nextBody = snap.release_notes ?? (sameVersion ? prev?.body : undefined);
  const nextSize = snap.download_size_bytes ?? (sameVersion ? prev?.downloadSizeBytes : null);
  const hasCompleteReleaseInfo = Boolean(nextBody?.trim()) && nextSize != null;
  return {
    version: snap.available_version!,
    currentVersion: snap.current_version || fallbackAppVersion,
    date: snap.release_date ?? (sameVersion ? prev?.date : undefined),
    body: nextBody,
    downloadSizeBytes: nextSize,
    releaseUrl: sameVersion ? prev?.releaseUrl : undefined,
    releaseInfoLoading: hasCompleteReleaseInfo
      ? false
      : sameVersion
        ? prev?.releaseInfoLoading
        : false,
    releaseInfoFailed: hasCompleteReleaseInfo
      ? false
      : sameVersion
        ? prev?.releaseInfoFailed
        : false,
  };
}
