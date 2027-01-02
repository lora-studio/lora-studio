import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  api,
  type CacheCleanupTarget,
  type CleanJobArtifactsRequest,
  type StorageOverviewResponse,
} from "@/lib/api";
import { formatFileSize } from "@/lib/format";
import { notifyProjectSummaryChanged } from "@/lib/app/jobs-events";
import { CACHE_KEYS, fetchWithCache, getCachedValue, invalidateCache } from "@/lib/app/query-cache";
import { getErrorMessage } from "@/lib/utils";

export function useStorageOverview(backendReady: boolean) {
  const [overview, setOverview] = useState<StorageOverviewResponse | null>(
    () => getCachedValue<StorageOverviewResponse>(CACHE_KEYS.storageOverview) ?? null,
  );
  const [loading, setLoading] = useState(
    () => backendReady && !getCachedValue(CACHE_KEYS.storageOverview),
  );
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
    };
  }, []);

  const loadOverview = useCallback(async (isRefresh = false) => {
    const seq = ++loadSeqRef.current;
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const data = await fetchWithCache(
        CACHE_KEYS.storageOverview,
        () => api.getStorageOverview(),
        {
          force: true,
        },
      );
      if (!mountedRef.current || seq !== loadSeqRef.current) return;
      setOverview(data);
    } catch (err) {
      if (!mountedRef.current || seq !== loadSeqRef.current) return;
      setError(getErrorMessage(err, "Failed to load storage overview"));
    } finally {
      if (mountedRef.current && seq === loadSeqRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!backendReady) return;
    let active = true;
    const seq = ++loadSeqRef.current;
    void fetchWithCache(CACHE_KEYS.storageOverview, () => api.getStorageOverview(), {
      staleMs: 15_000,
    })
      .then((data) => {
        if (!active || !mountedRef.current || seq !== loadSeqRef.current) return;
        setOverview(data);
        setError(null);
      })
      .catch((err) => {
        if (!active || !mountedRef.current || seq !== loadSeqRef.current) return;
        setError(getErrorMessage(err, "Failed to load storage overview"));
      })
      .finally(() => {
        if (active && mountedRef.current && seq === loadSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      });
    return () => {
      active = false;
      loadSeqRef.current += 1;
    };
  }, [backendReady]);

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
        invalidateCache(CACHE_KEYS.diskUsagePrefix);
        await loadOverview(true);
      } catch (err) {
        toast.error(getErrorMessage(err, "Failed to clean caches"));
      } finally {
        if (mountedRef.current) setBusyAction(null);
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
          notifyProjectSummaryChanged();
        } else if (skippedItems.length > 0) {
          toast.warning(skippedItems[0]);
        } else {
          toast.info("No matching run artifacts to clean");
        }
        invalidateCache(CACHE_KEYS.diskUsagePrefix);
        await loadOverview(true);
      } catch (err) {
        toast.error(getErrorMessage(err, "Failed to clean run artifacts"));
      } finally {
        if (mountedRef.current) setBusyAction(null);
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
          invalidateCache(CACHE_KEYS.modelStorage);
          toast.success(
            `Removed ${deletedCount} model${deletedCount === 1 ? "" : "s"} (${formatFileSize(res.freed_bytes ?? 0)})`,
          );
        }
        if (skippedItems.length > 0) {
          toast.warning(`Skipped ${skippedItems.length}: ${skippedItems[0]}`);
        }
        invalidateCache(CACHE_KEYS.diskUsagePrefix);
        await loadOverview(true);
        return deletedCount > 0;
      } catch (err) {
        toast.error(getErrorMessage(err, "Failed to delete cached models"));
        return false;
      } finally {
        if (mountedRef.current) setBusyAction(null);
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
      invalidateCache(CACHE_KEYS.diskUsagePrefix);
      await loadOverview(true);
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to empty Trash"));
    } finally {
      if (mountedRef.current) setBusyAction(null);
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
