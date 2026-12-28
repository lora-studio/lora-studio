import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  api,
  type CacheCleanupTarget,
  type CleanJobArtifactsRequest,
  type StorageOverviewResponse,
} from "@/lib/api";
import { formatFileSize } from "@/lib/format";
import { notifyProjectSummaryChanged } from "@/lib/jobs-events";

export function useStorageOverview(backendReady: boolean) {
  const [overview, setOverview] = useState<StorageOverviewResponse | null>(null);
  const [loading, setLoading] = useState(backendReady);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const loadOverview = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const data = await api.getStorageOverview();
      setOverview(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load storage overview");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!backendReady) return;
    void loadOverview(false);
  }, [backendReady, loadOverview]);

  const refresh = useCallback(() => loadOverview(true), [loadOverview]);

  const cleanCaches = useCallback(
    async (targets: CacheCleanupTarget[]) => {
      if (targets.length === 0) return;
      setBusyAction("caches");
      try {
        const res = await api.cleanStorageCaches({ targets });
        const deletedCount = res.deleted_count ?? 0;
        const skippedItems = res.skipped_items ?? [];
        if (deletedCount > 0) {
          toast.success(`Freed ${formatFileSize(res.freed_bytes ?? 0)} from caches`);
        } else if (skippedItems.length > 0) {
          toast.warning(skippedItems[0]);
        } else {
          toast.info("Selected caches are already empty");
        }
        await loadOverview(true);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to clean caches");
      } finally {
        setBusyAction(null);
      }
    },
    [loadOverview],
  );

  const cleanJobArtifacts = useCallback(
    async (req: CleanJobArtifactsRequest) => {
      setBusyAction("jobs");
      try {
        const res = await api.cleanJobArtifacts(req);
        const deletedCount = res.deleted_count ?? 0;
        const skippedItems = res.skipped_items ?? [];
        if (deletedCount > 0) {
          toast.success(`Freed ${formatFileSize(res.freed_bytes ?? 0)} from completed runs`);
        } else if (skippedItems.length > 0) {
          toast.warning(skippedItems[0]);
        } else {
          toast.info("No matching run artifacts to clean");
        }
        await loadOverview(true);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to clean run artifacts");
      } finally {
        setBusyAction(null);
      }
    },
    [loadOverview],
  );

  const deleteModels = useCallback(
    async (repoIds: string[]) => {
      if (repoIds.length === 0) return false;
      setBusyAction("models");
      try {
        const res = await api.deleteCachedModels({ repo_ids: repoIds });
        const deletedCount = res.deleted_count ?? 0;
        const skippedItems = res.skipped_items ?? [];
        if (deletedCount > 0) {
          toast.success(
            `Removed ${deletedCount} model${deletedCount === 1 ? "" : "s"} (${formatFileSize(res.freed_bytes ?? 0)})`,
          );
        }
        if (skippedItems.length > 0) {
          toast.warning(`Skipped ${skippedItems.length}: ${skippedItems[0]}`);
        }
        await loadOverview(true);
        return deletedCount > 0;
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to delete cached models");
        return false;
      } finally {
        setBusyAction(null);
      }
    },
    [loadOverview],
  );

  const emptyTrash = useCallback(async () => {
    setBusyAction("trash");
    try {
      const res = await api.emptyDatasetTrash();
      notifyProjectSummaryChanged();
      if (res.purged_count > 0) {
        toast.success(
          `Emptied Trash (${res.purged_count} project${res.purged_count === 1 ? "" : "s"}, freed ${formatFileSize(res.freed_bytes)})`,
        );
      } else {
        toast.info("Project Trash is already empty");
      }
      await loadOverview(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to empty Trash");
    } finally {
      setBusyAction(null);
    }
  }, [loadOverview]);

  return {
    overview,
    loading,
    refreshing,
    error,
    busyAction,
    refresh,
    cleanCaches,
    cleanJobArtifacts,
    deleteModels,
    emptyTrash,
  };
}
