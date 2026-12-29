import { isTauriRuntime } from "@/lib/runtime/backend-lifecycle";

export type DataDirMigrationMode = "move" | "switch";

export interface DataDirInfo {
  currentDir: string;
  defaultDir: string;
  isCustom: boolean;
  envOverride: boolean;
  isDevMode: boolean;
  previousDataDir: string | null;
  previousDataSizeBytes: number;
}

export interface DataDirMigrationProgress {
  phase: "validating" | "stopping" | "copying" | "switching" | "restarting" | "done" | "error";
  message: string;
  copiedBytes: number;
  totalBytes: number;
  percent: number;
}

export interface DataDirMigrationResult {
  newDataDir: string;
  previousDataDir: string | null;
  previousDataSizeBytes: number;
  mode: DataDirMigrationMode;
  requiresManualDevRestart: boolean;
}

const DATA_DIR_MIGRATION_PROGRESS_EVENT = "data-dir-migration-progress";

export async function getDataDirInfo(): Promise<DataDirInfo | null> {
  if (!isTauriRuntime()) return null;
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<DataDirInfo>("get_data_dir_info");
}

export async function changeDataDir(
  targetDir: string,
  mode: DataDirMigrationMode,
): Promise<DataDirMigrationResult> {
  if (!isTauriRuntime()) {
    throw new Error("Changing Data Directory is only available in the desktop app.");
  }
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<DataDirMigrationResult>("change_data_dir", { targetDir, mode });
}

export async function cleanupPreviousDataDir(): Promise<number> {
  if (!isTauriRuntime()) return 0;
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<number>("cleanup_previous_data_dir");
}

export async function dismissPreviousDataDir(): Promise<void> {
  if (!isTauriRuntime()) return;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("dismiss_previous_data_dir");
}

export async function listenDataDirMigrationProgress(
  handler: (progress: DataDirMigrationProgress) => void,
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const { listen } = await import("@tauri-apps/api/event");
  return listen<DataDirMigrationProgress>(DATA_DIR_MIGRATION_PROGRESS_EVENT, (event) => {
    handler(event.payload);
  });
}
