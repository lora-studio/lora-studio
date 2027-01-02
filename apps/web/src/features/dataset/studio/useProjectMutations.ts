import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { api, type DatasetSummary, type DatasetUpdate } from "@/lib/api";
import { notifyProjectSummaryChanged } from "@/lib/app/jobs-events";
import { CACHE_KEYS, invalidateCache } from "@/lib/app/query-cache";
import type { StudioRoute } from "@/lib/app/router";

function invalidateStorageCaches(): void {
  invalidateCache(CACHE_KEYS.storageOverview);
  invalidateCache(CACHE_KEYS.diskUsagePrefix);
}
import { formatFileSize } from "@/lib/format";
import { getErrorMessage } from "@/lib/utils";

interface UseProjectMutationsParams {
  activeDatasetId: string | null;
  deleteDatasetTarget: DatasetSummary | null;
  setDeleteDatasetTarget: (target: DatasetSummary | null) => void;
  setSelectedIds: (updater: Set<string> | ((prev: Set<string>) => Set<string>)) => void;
  setActiveItemId: (id: string | null) => void;
  clearDatasetContents: () => void;
  trashEnabled: boolean;
  loadDatasets: () => Promise<void>;
  loadTrash: () => Promise<void>;
  loadDatasetContents: (datasetId: string) => Promise<void>;
  navigateToDataset: (datasetId: string) => void;
  onNavigateRoute: (route: StudioRoute, options?: { replace?: boolean }) => void;
}

export function useProjectMutations({
  activeDatasetId,
  deleteDatasetTarget,
  setDeleteDatasetTarget,
  setSelectedIds,
  setActiveItemId,
  clearDatasetContents,
  trashEnabled,
  loadDatasets,
  loadTrash,
  loadDatasetContents,
  navigateToDataset,
  onNavigateRoute,
}: UseProjectMutationsParams) {
  const [pinningIds, setPinningIds] = useState<Set<string>>(() => new Set());
  const pinningIdsRef = useRef<Set<string>>(new Set());

  const handleTogglePinDataset = useCallback(
    async (dataset: DatasetSummary) => {
      if (pinningIdsRef.current.has(dataset.id)) return;
      pinningIdsRef.current.add(dataset.id);
      setPinningIds(new Set(pinningIdsRef.current));
      try {
        const updated = await api.updateDataset(dataset.id, { pinned: !dataset.pinned });
        await loadDatasets();
        notifyProjectSummaryChanged(dataset.id);
        toast.success(updated.pinned ? `Pinned "${updated.name}"` : `Unpinned "${updated.name}"`);
      } catch (err) {
        toast.error(getErrorMessage(err, "Failed to update project pin state"));
      } finally {
        pinningIdsRef.current.delete(dataset.id);
        setPinningIds(new Set(pinningIdsRef.current));
      }
    },
    [loadDatasets],
  );

  const handleCreateDataset = async (payload: {
    name: string;
    trigger_word: string;
    target_resolution: number;
    description?: string;
    modality?: "image" | "video";
  }) => {
    try {
      const created = await api.createDataset({
        ...payload,
        description: payload.description ?? "",
        modality: payload.modality ?? "image",
      });
      await loadDatasets();
      notifyProjectSummaryChanged(created.id);
      invalidateStorageCaches();
      navigateToDataset(created.id);
      toast.success(`Created dataset "${created.name}"`);
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to create dataset"));
      throw err;
    }
  };

  const handleCompleteImportSetup = async (
    datasetId: string,
    payload: DatasetUpdate,
    importedCount: number,
  ) => {
    try {
      const updated = await api.updateDataset(datasetId, payload);
      await loadDatasets();
      notifyProjectSummaryChanged(updated.id);
      invalidateStorageCaches();
      navigateToDataset(updated.id);
      toast.success(`Imported "${updated.name}" · ${importedCount} image(s)`);
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to save collection metadata"));
      throw err;
    }
  };

  const handleDiscardImportSetup = async (datasetId: string) => {
    try {
      await api.deleteDataset(datasetId, { permanent: true });
      await loadDatasets();
      notifyProjectSummaryChanged(datasetId);
      invalidateStorageCaches();
      toast.info("Discarded collection import");
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to discard collection import"));
      throw err;
    }
  };

  const handleUpdateDataset = async (datasetId: string, payload: DatasetUpdate) => {
    try {
      const updated = await api.updateDataset(datasetId, payload);
      await loadDatasets();
      notifyProjectSummaryChanged(datasetId);
      if (datasetId === activeDatasetId) {
        await loadDatasetContents(datasetId);
      }
      toast.success(`Updated dataset "${updated.name}"`);
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to update dataset"));
      throw err;
    }
  };

  const handleRestoreDataset = useCallback(
    async (datasetId: string, name: string) => {
      try {
        await api.restoreDataset(datasetId);
        await Promise.all([loadDatasets(), loadTrash()]);
        notifyProjectSummaryChanged(datasetId);
        invalidateStorageCaches();
        toast.success(`Restored "${name}"`);
      } catch (err) {
        toast.error(getErrorMessage(err, "Failed to restore project"));
      }
    },
    [loadDatasets, loadTrash],
  );

  const handlePermanentDeleteDataset = useCallback(
    async (datasetId: string, name: string) => {
      try {
        await api.permanentlyDeleteDataset(datasetId);
        await Promise.all([loadDatasets(), loadTrash()]);
        notifyProjectSummaryChanged(datasetId);
        invalidateStorageCaches();
        toast.success(`Permanently deleted "${name}"`);
      } catch (err) {
        toast.error(getErrorMessage(err, "Failed to permanently delete project"));
      }
    },
    [loadDatasets, loadTrash],
  );

  const handleEmptyTrash = useCallback(async () => {
    try {
      const result = await api.emptyDatasetTrash();
      await Promise.all([loadDatasets(), loadTrash()]);
      notifyProjectSummaryChanged();
      invalidateStorageCaches();
      toast.success(
        result.purged_count === 1
          ? "Emptied Trash (1 project removed)"
          : `Emptied Trash (${result.purged_count} projects removed)`,
      );
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to empty Trash"));
    }
  }, [loadDatasets, loadTrash]);

  const handleBatchPinDatasets = useCallback(
    async (datasetIds: string[], pinned: boolean) => {
      if (datasetIds.length === 0) return;
      for (const id of datasetIds) pinningIdsRef.current.add(id);
      setPinningIds(new Set(pinningIdsRef.current));
      try {
        const res = await api.batchPinDatasets({ dataset_ids: datasetIds, pinned });
        const succeeded = res.succeeded_ids ?? [];
        const failed = res.failed ?? [];
        await loadDatasets();
        notifyProjectSummaryChanged();
        if (succeeded.length > 0) {
          toast.success(
            pinned
              ? `Pinned ${succeeded.length} project(s)`
              : `Unpinned ${succeeded.length} project(s)`,
          );
        }
        if (failed.length > 0) {
          toast.warning(`Skipped ${failed.length} project(s): ${failed[0].reason}`);
        }
      } catch (err) {
        toast.error(getErrorMessage(err, "Failed to update selected projects"));
      } finally {
        for (const id of datasetIds) pinningIdsRef.current.delete(id);
        setPinningIds(new Set(pinningIdsRef.current));
      }
    },
    [loadDatasets],
  );

  const handleBatchRestoreDatasets = useCallback(
    async (datasetIds: string[]) => {
      if (datasetIds.length === 0) return;
      try {
        const res = await api.batchRestoreDatasets(datasetIds);
        const succeeded = res.succeeded_ids ?? [];
        const failed = res.failed ?? [];
        await Promise.all([loadDatasets(), loadTrash()]);
        notifyProjectSummaryChanged();
        invalidateStorageCaches();
        if (succeeded.length > 0) {
          toast.success(`Restored ${succeeded.length} project(s)`);
        }
        if (failed.length > 0) {
          toast.warning(`Skipped ${failed.length} project(s): ${failed[0].reason}`);
        }
      } catch (err) {
        toast.error(getErrorMessage(err, "Failed to restore selected projects"));
      }
    },
    [loadDatasets, loadTrash],
  );

  const handleBatchDeleteDatasets = useCallback(
    async (datasetIds: string[]) => {
      if (datasetIds.length === 0) return;
      try {
        const res = await api.batchDeleteDatasets({ dataset_ids: datasetIds, permanent: false });
        const succeeded = res.succeeded_ids ?? [];
        const failed = res.failed ?? [];
        const freedBytes = res.freed_bytes ?? 0;
        await Promise.all([loadDatasets(), loadTrash()]);
        notifyProjectSummaryChanged();
        invalidateStorageCaches();
        if (succeeded.length > 0) {
          const count = succeeded.length;
          if (trashEnabled) {
            toast.success(`Moved ${count} project(s) to Trash`, {
              action: {
                label: "Undo",
                onClick: () => void handleBatchRestoreDatasets(succeeded),
              },
            });
          } else {
            toast.success(
              freedBytes > 0
                ? `Deleted ${count} project(s) (${formatFileSize(freedBytes)} freed)`
                : `Deleted ${count} project(s) permanently`,
            );
          }
        }
        if (failed.length > 0) {
          toast.warning(`Skipped ${failed.length} project(s): ${failed[0].reason}`);
        }
      } catch (err) {
        toast.error(getErrorMessage(err, "Failed to delete selected projects"));
      }
    },
    [handleBatchRestoreDatasets, loadDatasets, loadTrash, trashEnabled],
  );

  const handleBatchPermanentDeleteDatasets = useCallback(
    async (datasetIds: string[]) => {
      if (datasetIds.length === 0) return;
      try {
        const res = await api.batchPermanentlyDeleteDatasets(datasetIds);
        const succeeded = res.succeeded_ids ?? [];
        const failed = res.failed ?? [];
        const freedBytes = res.freed_bytes ?? 0;
        await Promise.all([loadDatasets(), loadTrash()]);
        notifyProjectSummaryChanged();
        invalidateStorageCaches();
        if (succeeded.length > 0) {
          toast.success(
            freedBytes > 0
              ? `Permanently deleted ${succeeded.length} project(s) (${formatFileSize(freedBytes)} freed)`
              : `Permanently deleted ${succeeded.length} project(s)`,
          );
        }
        if (failed.length > 0) {
          toast.warning(`Skipped ${failed.length} project(s): ${failed[0].reason}`);
        }
      } catch (err) {
        toast.error(getErrorMessage(err, "Failed to permanently delete selected projects"));
      }
    },
    [loadDatasets, loadTrash],
  );

  const handleConfirmDeleteDataset = async () => {
    if (!deleteDatasetTarget) return;
    const id = deleteDatasetTarget.id;
    const name = deleteDatasetTarget.name;
    setDeleteDatasetTarget(null);
    try {
      await api.deleteDataset(id);
      setSelectedIds(new Set());
      setActiveItemId(null);
      await Promise.all([loadDatasets(), loadTrash()]);
      notifyProjectSummaryChanged(id);
      invalidateStorageCaches();
      if (activeDatasetId === id) {
        clearDatasetContents();
        onNavigateRoute({ view: "projects" }, { replace: true });
      }
      if (trashEnabled) {
        toast.success(`Moved "${name}" to Trash`, {
          action: {
            label: "Undo",
            onClick: () => void handleRestoreDataset(id, name),
          },
        });
      } else {
        toast.success(`Deleted project "${name}" permanently`);
      }
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to delete project"));
    }
  };

  return {
    pinningIds,
    handleTogglePinDataset,
    handleCreateDataset,
    handleUpdateDataset,
    handleCompleteImportSetup,
    handleDiscardImportSetup,
    handleRestoreDataset,
    handlePermanentDeleteDataset,
    handleBatchPinDatasets,
    handleBatchDeleteDatasets,
    handleBatchRestoreDatasets,
    handleBatchPermanentDeleteDatasets,
    handleEmptyTrash,
    handleConfirmDeleteDataset,
  };
}
