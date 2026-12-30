import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  api,
  type DataDirMigrationPrepResponse,
  type DiskUsageInfo,
  type HealthResponse,
} from "@/lib/api";
import { isTauriRuntime } from "@/lib/runtime/backend-lifecycle";
import {
  changeDataDir,
  cleanupPreviousDataDir,
  type DataDirInfo,
  type DataDirMigrationMode,
  type DataDirMigrationProgress,
  dismissPreviousDataDir,
  getDataDirInfo,
  listenDataDirMigrationProgress,
} from "@/lib/runtime/data-dir";
import { CACHE_KEYS, fetchWithCache, getCachedValue, invalidateCache } from "@/lib/app/query-cache";
import { formatFileSize } from "@/lib/format";
import { getErrorMessage } from "@/lib/utils";

interface UseDataDirSettingsOptions {
  health: HealthResponse | null;
  backendReady: boolean;
  onDialogOpenChange?: (open: boolean, apply: () => void) => void;
}

export function useDataDirSettings({
  health,
  backendReady,
  onDialogOpenChange,
}: UseDataDirSettingsOptions) {
  const isDesktop = isTauriRuntime();
  const [dataDirInfo, setDataDirInfo] = useState<DataDirInfo | null>(null);
  const [diskProbeState, setDiskProbeState] = useState<{
    path: string;
    usage: DiskUsageInfo | null;
  } | null>(() => {
    const path = health?.data_dir;
    if (!path) return null;
    const cached = getCachedValue<DiskUsageInfo>(CACHE_KEYS.diskUsage(path));
    return cached ? { path, usage: cached } : null;
  });

  const [dialogOpen, setDialogOpen] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [prep, setPrep] = useState<DataDirMigrationPrepResponse | null>(null);
  const [migrating, setMigrating] = useState(false);
  const [progress, setProgress] = useState<DataDirMigrationProgress | null>(null);
  const [migrationError, setMigrationError] = useState<string | null>(null);

  const [cleaningUp, setCleaningUp] = useState(false);
  const [dismissing, setDismissing] = useState(false);

  const mountedRef = useRef(true);
  const prepSeqRef = useRef(0);
  const migratingRef = useRef(false);
  const migrationUnlistenRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      prepSeqRef.current += 1;
      migrationUnlistenRef.current?.();
      migrationUnlistenRef.current = null;
    };
  }, []);

  const refreshDataDirInfo = useCallback(async () => {
    if (!isDesktop) return;
    try {
      const info = await getDataDirInfo();
      if (mountedRef.current) setDataDirInfo(info);
    } catch {
      // keep existing state if Tauri command fails transiently
    }
  }, [isDesktop]);

  useEffect(() => {
    if (!isDesktop) return;
    let active = true;
    void getDataDirInfo()
      .then((info) => {
        if (active && mountedRef.current) setDataDirInfo(info);
      })
      .catch(() => {
        // keep existing state if Tauri command fails transiently
      });
    return () => {
      active = false;
    };
  }, [isDesktop, backendReady]);

  const activeDataDir = dataDirInfo?.currentDir ?? health?.data_dir ?? null;
  const diskUsage =
    backendReady && activeDataDir && diskProbeState?.path === activeDataDir
      ? diskProbeState.usage
      : null;
  const loadingDisk = Boolean(
    backendReady && activeDataDir && diskProbeState?.path !== activeDataDir,
  );

  useEffect(() => {
    if (!backendReady || !activeDataDir) {
      return;
    }
    let active = true;
    fetchWithCache(
      CACHE_KEYS.diskUsage(activeDataDir),
      () => api.probeDiskUsage({ path: activeDataDir }),
      { staleMs: 20_000 },
    )
      .then((usage) => {
        if (active) setDiskProbeState({ path: activeDataDir, usage });
      })
      .catch(() => {
        if (active) setDiskProbeState({ path: activeDataDir, usage: null });
      });
    return () => {
      active = false;
    };
  }, [backendReady, activeDataDir]);

  const openChangeDialog = useCallback(async () => {
    if (!isDesktop || !backendReady) return;
    const seq = ++prepSeqRef.current;
    const openSync = () => {
      setDialogOpen(true);
      setPreparing(true);
      setMigrationError(null);
      setProgress(null);
      setPrep(null);
    };
    if (onDialogOpenChange) {
      onDialogOpenChange(true, openSync);
    } else {
      openSync();
    }
    try {
      const [info, prepRes] = await Promise.all([getDataDirInfo(), api.prepareDataDirMigration()]);
      if (!mountedRef.current || seq !== prepSeqRef.current) return;
      setDataDirInfo(info);
      setPrep(prepRes);
    } catch (err) {
      if (mountedRef.current && seq === prepSeqRef.current) {
        setMigrationError(getErrorMessage(err, "Failed to prepare migration"));
      }
    } finally {
      if (mountedRef.current && seq === prepSeqRef.current) {
        setPreparing(false);
      }
    }
  }, [isDesktop, backendReady, onDialogOpenChange]);

  const closeChangeDialog = useCallback(() => {
    if (migratingRef.current) return;
    const closeSync = () => {
      setDialogOpen(false);
      setProgress(null);
    };
    if (onDialogOpenChange) {
      onDialogOpenChange(false, closeSync);
    } else {
      closeSync();
    }
  }, [onDialogOpenChange]);

  const runMigration = useCallback(
    async (targetDir: string, mode: DataDirMigrationMode) => {
      if (migratingRef.current) return;
      migratingRef.current = true;
      setMigrating(true);
      setMigrationError(null);
      setProgress({
        phase: "validating",
        message: "Preparing migration...",
        copiedBytes: 0,
        totalBytes: prep?.estimated_copy_bytes ?? 0,
        percent: 5,
      });

      let unlisten: (() => void) | null = null;
      try {
        unlisten = await listenDataDirMigrationProgress((ev) => {
          if (mountedRef.current) setProgress(ev);
        });
        if (!mountedRef.current) {
          unlisten();
          unlisten = null;
          return;
        }
        migrationUnlistenRef.current = unlisten;

        const result = await changeDataDir(targetDir, mode);
        invalidateCache(CACHE_KEYS.diskUsagePrefix);
        invalidateCache(CACHE_KEYS.storageOverview);
        await refreshDataDirInfo();
        if (!mountedRef.current) return;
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
        const closeSync = () => {
          setDialogOpen(false);
          setProgress(null);
        };
        if (onDialogOpenChange) {
          onDialogOpenChange(false, closeSync);
        } else {
          closeSync();
        }
      } catch (err) {
        if (!mountedRef.current) return;
        const msg = err instanceof Error ? err.message : String(err);
        setMigrationError(msg);
        toast.error(msg);
      } finally {
        if (unlisten) {
          unlisten();
          if (migrationUnlistenRef.current === unlisten) {
            migrationUnlistenRef.current = null;
          }
        }
        migratingRef.current = false;
        if (mountedRef.current) setMigrating(false);
      }
    },
    [prep?.estimated_copy_bytes, refreshDataDirInfo, onDialogOpenChange],
  );

  const handleCleanupPrevious = useCallback(async () => {
    setCleaningUp(true);
    try {
      const reclaimed = await cleanupPreviousDataDir();
      invalidateCache(CACHE_KEYS.diskUsagePrefix);
      invalidateCache(CACHE_KEYS.storageOverview);
      await refreshDataDirInfo();
      toast.success(`Freed ${formatFileSize(reclaimed)} from previous Data Directory`);
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to clean up previous folder"));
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
      toast.error(getErrorMessage(err, "Failed to dismiss notice"));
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
    closeChangeDialog,
    runMigration,
    handleCleanupPrevious,
    handleDismissPrevious,
  };
}
