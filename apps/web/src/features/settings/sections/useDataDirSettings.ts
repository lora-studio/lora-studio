import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  api,
  type DataDirMigrationPrepResponse,
  type DiskUsageInfo,
  type HealthResponse,
} from "@/lib/api";
import { isTauriRuntime } from "@/lib/backend-lifecycle";
import {
  changeDataDir,
  cleanupPreviousDataDir,
  type DataDirInfo,
  type DataDirMigrationMode,
  type DataDirMigrationProgress,
  dismissPreviousDataDir,
  getDataDirInfo,
  listenDataDirMigrationProgress,
} from "@/lib/data-dir";
import { formatFileSize } from "@/lib/format";

interface UseDataDirSettingsOptions {
  health: HealthResponse | null;
  backendReady: boolean;
}

export function useDataDirSettings({ health, backendReady }: UseDataDirSettingsOptions) {
  const isDesktop = isTauriRuntime();
  const [dataDirInfo, setDataDirInfo] = useState<DataDirInfo | null>(null);
  const [diskUsage, setDiskUsage] = useState<DiskUsageInfo | null>(null);
  const [loadingDisk, setLoadingDisk] = useState(false);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [prep, setPrep] = useState<DataDirMigrationPrepResponse | null>(null);
  const [migrating, setMigrating] = useState(false);
  const [progress, setProgress] = useState<DataDirMigrationProgress | null>(null);
  const [migrationError, setMigrationError] = useState<string | null>(null);

  const [cleaningUp, setCleaningUp] = useState(false);
  const [dismissing, setDismissing] = useState(false);

  const refreshDataDirInfo = useCallback(async () => {
    if (!isDesktop) return;
    try {
      const info = await getDataDirInfo();
      setDataDirInfo(info);
    } catch {
      // keep existing state if Tauri command fails transiently
    }
  }, [isDesktop]);

  useEffect(() => {
    if (!isDesktop) return;
    void refreshDataDirInfo();
  }, [isDesktop, backendReady, refreshDataDirInfo]);

  const activeDataDir = dataDirInfo?.currentDir ?? health?.data_dir ?? null;

  useEffect(() => {
    if (!backendReady || !activeDataDir) {
      setDiskUsage(null);
      return;
    }
    let active = true;
    setLoadingDisk(true);
    api
      .probeDiskUsage({ path: activeDataDir })
      .then((usage) => {
        if (active) setDiskUsage(usage);
      })
      .catch(() => {
        if (active) setDiskUsage(null);
      })
      .finally(() => {
        if (active) setLoadingDisk(false);
      });
    return () => {
      active = false;
    };
  }, [backendReady, activeDataDir]);

  const openChangeDialog = useCallback(async () => {
    if (!isDesktop || !backendReady) return;
    setDialogOpen(true);
    setPreparing(true);
    setMigrationError(null);
    setProgress(null);
    setPrep(null);
    try {
      const [info, prepRes] = await Promise.all([getDataDirInfo(), api.prepareDataDirMigration()]);
      setDataDirInfo(info);
      setPrep(prepRes);
    } catch (err) {
      setMigrationError(err instanceof Error ? err.message : "Failed to prepare migration");
    } finally {
      setPreparing(false);
    }
  }, [isDesktop, backendReady]);

  const runMigration = useCallback(
    async (targetDir: string, mode: DataDirMigrationMode) => {
      setMigrating(true);
      setMigrationError(null);
      setProgress({
        phase: "validating",
        message: "Preparing migration...",
        copiedBytes: 0,
        totalBytes: prep?.estimated_copy_bytes ?? 0,
        percent: 5,
      });

      const unlisten = await listenDataDirMigrationProgress((ev) => {
        setProgress(ev);
      });

      try {
        const result = await changeDataDir(targetDir, mode);
        await refreshDataDirInfo();
        if (result.requiresManualDevRestart) {
          toast.info(
            "Data Directory updated. Restart your dev backend with the new LORA_STUDIO_DATA_DIR.",
          );
        } else {
          toast.success(
            mode === "move"
              ? "Data Directory moved. Restarting local engine..."
              : "Data Directory switched. Restarting local engine...",
          );
        }
        setDialogOpen(false);
        setProgress(null);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setMigrationError(msg);
        toast.error(msg);
      } finally {
        unlisten();
        setMigrating(false);
      }
    },
    [prep?.estimated_copy_bytes, refreshDataDirInfo],
  );

  const handleCleanupPrevious = useCallback(async () => {
    setCleaningUp(true);
    try {
      const reclaimed = await cleanupPreviousDataDir();
      await refreshDataDirInfo();
      toast.success(`Freed ${formatFileSize(reclaimed)} from previous Data Directory`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to clean up previous folder");
    } finally {
      setCleaningUp(false);
    }
  }, [refreshDataDirInfo]);

  const handleDismissPrevious = useCallback(async () => {
    setDismissing(true);
    try {
      await dismissPreviousDataDir();
      await refreshDataDirInfo();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to dismiss notice");
    } finally {
      setDismissing(false);
    }
  }, [refreshDataDirInfo]);

  return {
    isDesktop,
    dataDirInfo,
    activeDataDir,
    diskUsage,
    loadingDisk,
    dialogOpen,
    setDialogOpen,
    preparing,
    prep,
    migrating,
    progress,
    migrationError,
    cleaningUp,
    dismissing,
    openChangeDialog,
    runMigration,
    handleCleanupPrevious,
    handleDismissPrevious,
  };
}
