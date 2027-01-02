import { useCallback } from "react";
import { toast } from "sonner";
import { TRANSFORM_SUCCESS_LABELS } from "@/features/dataset/studio/datasetStudioConstants";
import {
  api,
  type CropBox,
  type DatasetItem,
  type DatasetSummary,
  type ImageTransformRequest,
  type TagFrequencyMode,
} from "@/lib/api";
import { notifyActiveJobsChanged, notifyProjectSummaryChanged } from "@/lib/app/jobs-events";
import { CACHE_KEYS, invalidateCache } from "@/lib/app/query-cache";
import { projectRoute, type StudioRoute } from "@/lib/app/router";
import { getErrorMessage } from "@/lib/utils";
import { useBatchCaptionMutations } from "./useBatchCaptionMutations";
import { useProjectMutations } from "./useProjectMutations";

interface UseDatasetMutationsParams {
  activeDatasetId: string | null;
  items: DatasetItem[];
  selectedIds: Set<string>;
  activeItemId: string | null;
  tagMode: TagFrequencyMode;
  deleteDatasetTarget: DatasetSummary | null;
  deleteItemTargets: string[] | null;
  setDeleteDatasetTarget: (target: DatasetSummary | null) => void;
  setDeleteItemTargets: (targets: string[] | null) => void;
  setSelectedIds: (updater: Set<string> | ((prev: Set<string>) => Set<string>)) => void;
  setActiveItemId: (id: string | null) => void;
  replaceUpdatedItem: (item: DatasetItem) => void;
  bumpImageRevision: (itemId: string) => void;
  clearDatasetContents: () => void;
  trashEnabled: boolean;
  loadDatasets: () => Promise<void>;
  loadTrash: () => Promise<void>;
  loadDatasetMeta: (datasetId: string, mode: TagFrequencyMode) => Promise<void>;
  loadDatasetContents: (datasetId: string) => Promise<void>;
  navigateToDataset: (datasetId: string) => void;
  onNavigateRoute: (route: StudioRoute, options?: { replace?: boolean }) => void;
}

/**
 * Encapsulate dataset/item CRUD, transforms, caption editing, and batch cleanup API actions.
 */
export function useDatasetMutations({
  activeDatasetId,
  items,
  selectedIds,
  activeItemId,
  tagMode,
  deleteDatasetTarget,
  deleteItemTargets,
  setDeleteDatasetTarget,
  setDeleteItemTargets,
  setSelectedIds,
  setActiveItemId,
  replaceUpdatedItem,
  bumpImageRevision,
  clearDatasetContents,
  trashEnabled,
  loadDatasets,
  loadTrash,
  loadDatasetMeta,
  loadDatasetContents,
  navigateToDataset,
  onNavigateRoute,
}: UseDatasetMutationsParams) {
  const projectMutations = useProjectMutations({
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
  });

  const batchMutations = useBatchCaptionMutations({
    activeDatasetId,
    selectedIds,
    loadDatasets,
    loadDatasetContents,
  });

  const handleSaveItemCaption = useCallback(
    async (itemId: string, caption: string): Promise<boolean> => {
      if (!activeDatasetId) return false;
      try {
        const updated = await api.updateItem(activeDatasetId, itemId, {
          caption,
          clear_crop: false,
          reset_trim: false,
        });
        replaceUpdatedItem(updated);
        invalidateCache(CACHE_KEYS.datasets);
        void Promise.all([loadDatasetMeta(activeDatasetId, tagMode), loadDatasets()]).catch(
          () => {},
        );
        toast.success("Caption saved");
        return true;
      } catch (err) {
        toast.error(getErrorMessage(err, "Failed to save caption"));
        return false;
      }
    },
    [activeDatasetId, loadDatasetMeta, loadDatasets, replaceUpdatedItem, tagMode],
  );

  const handleRenameItem = useCallback(
    async (itemId: string, filename: string): Promise<boolean> => {
      if (!activeDatasetId) return false;
      try {
        const updated = await api.updateItem(activeDatasetId, itemId, {
          filename,
          clear_crop: false,
          reset_trim: false,
        });
        replaceUpdatedItem(updated);
        invalidateCache(CACHE_KEYS.datasets);
        void Promise.all([loadDatasetMeta(activeDatasetId, tagMode), loadDatasets()]).catch(
          () => {},
        );
        toast.success(`Renamed to "${updated.filename}"`);
        return true;
      } catch (err) {
        toast.error(getErrorMessage(err, "Failed to rename item"));
        return false;
      }
    },
    [activeDatasetId, loadDatasetMeta, loadDatasets, replaceUpdatedItem, tagMode],
  );

  const handleToggleIncludeTrigger = useCallback(
    async (itemId: string, includeTrigger: boolean): Promise<void> => {
      if (!activeDatasetId) return;
      try {
        const updated = await api.updateItem(activeDatasetId, itemId, {
          include_trigger: includeTrigger,
          clear_crop: false,
          reset_trim: false,
        });
        replaceUpdatedItem(updated);
        void loadDatasetMeta(activeDatasetId, tagMode).catch(() => {});
      } catch (err) {
        toast.error(getErrorMessage(err, "Failed to update trigger setting"));
      }
    },
    [activeDatasetId, loadDatasetMeta, replaceUpdatedItem, tagMode],
  );

  const handleToggleExclude = async (item: DatasetItem) => {
    if (!activeDatasetId) return;
    try {
      const nextStatus =
        item.status === "excluded" ? (item.caption ? "tagged" : "ready") : "excluded";
      const updated = await api.updateItem(activeDatasetId, item.id, {
        status: nextStatus,
        clear_crop: false,
        reset_trim: false,
      });
      replaceUpdatedItem(updated);
      invalidateCache(CACHE_KEYS.datasets);
      void Promise.all([loadDatasets(), loadDatasetMeta(activeDatasetId, tagMode)]).catch(() => {});
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to update image status"));
    }
  };

  const handleToggleExcludeItems = async (targetIds: string[]) => {
    if (!activeDatasetId || targetIds.length === 0) return;
    const targets = targetIds
      .map((id) => items.find((it) => it.id === id))
      .filter((it): it is DatasetItem => Boolean(it));
    if (targets.length === 0) return;
    if (targets.length === 1) {
      await handleToggleExclude(targets[0]);
      return;
    }

    const allExcluded = targets.every((it) => it.status === "excluded");
    try {
      if (!allExcluded) {
        await api.batchSetItemStatus(activeDatasetId, {
          item_ids: targets.map((it) => it.id),
          status: "excluded",
        });
        toast.success(`Excluded ${targets.length} item(s)`);
      } else {
        const taggedIds = targets.filter((it) => Boolean(it.caption)).map((it) => it.id);
        const readyIds = targets.filter((it) => !it.caption).map((it) => it.id);
        const calls: Promise<unknown>[] = [];
        if (taggedIds.length > 0) {
          calls.push(
            api.batchSetItemStatus(activeDatasetId, { item_ids: taggedIds, status: "tagged" }),
          );
        }
        if (readyIds.length > 0) {
          calls.push(
            api.batchSetItemStatus(activeDatasetId, { item_ids: readyIds, status: "ready" }),
          );
        }
        await Promise.all(calls);
        toast.success(`Included ${targets.length} item(s)`);
      }
      invalidateCache(CACHE_KEYS.datasets);
      await Promise.all([loadDatasets(), loadDatasetContents(activeDatasetId)]);
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to update item status"));
    }
  };

  const handleSaveCrop = async (itemId: string, crop: CropBox | null) => {
    if (!activeDatasetId) return;
    try {
      const updated = await api.updateItem(
        activeDatasetId,
        itemId,
        crop
          ? { crop, clear_crop: false, reset_trim: false }
          : { clear_crop: true, reset_trim: false },
      );
      replaceUpdatedItem(updated);
      void loadDatasetMeta(activeDatasetId, tagMode);
      toast.success(crop ? "Crop frame saved" : "Crop cleared");
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to save crop frame"));
    }
  };

  const handleSaveVideoTrim = async (itemId: string, startSec: number, endSec: number) => {
    if (!activeDatasetId) return;
    try {
      const updated = await api.updateItem(activeDatasetId, itemId, {
        trim_start_sec: startSec,
        trim_end_sec: endSec,
        clear_crop: false,
        reset_trim: false,
      });
      replaceUpdatedItem(updated);
      void loadDatasetMeta(activeDatasetId, tagMode);
      toast.success("Trim range saved");
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to save trim range"));
    }
  };

  const handleResetVideoTrim = async (itemId: string) => {
    if (!activeDatasetId) return;
    try {
      const updated = await api.updateItem(activeDatasetId, itemId, {
        reset_trim: true,
        clear_crop: false,
      });
      replaceUpdatedItem(updated);
      void loadDatasetMeta(activeDatasetId, tagMode);
      toast.success("Trim range reset");
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to reset trim range"));
    }
  };

  const handleApplyVideoTrim = async (itemId: string, startSec: number, endSec: number) => {
    if (!activeDatasetId) return;
    try {
      const updated = await api.applyVideoTrim(activeDatasetId, itemId, {
        trim_start_sec: startSec,
        trim_end_sec: endSec,
      });
      replaceUpdatedItem(updated);
      bumpImageRevision(itemId);
      invalidateCache(CACHE_KEYS.storageOverview);
      invalidateCache(CACHE_KEYS.diskUsagePrefix);
      void loadDatasetMeta(activeDatasetId, tagMode);
      toast.success("Clip trimmed permanently (original backed up)");
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to apply video trim"));
    }
  };

  const handleRevertVideoOriginal = async (itemId: string) => {
    if (!activeDatasetId) return;
    try {
      const updated = await api.revertVideoOriginal(activeDatasetId, itemId);
      replaceUpdatedItem(updated);
      bumpImageRevision(itemId);
      invalidateCache(CACHE_KEYS.storageOverview);
      invalidateCache(CACHE_KEYS.diskUsagePrefix);
      void loadDatasetMeta(activeDatasetId, tagMode);
      toast.success("Reverted to original clip");
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to revert video clip"));
    }
  };

  const handleTransformImage = async (itemId: string, req: ImageTransformRequest) => {
    if (!activeDatasetId) return;
    try {
      const updated = await api.transformItem(activeDatasetId, itemId, req);
      replaceUpdatedItem(updated);
      bumpImageRevision(itemId);
      notifyProjectSummaryChanged(activeDatasetId);
      notifyActiveJobsChanged();
      invalidateCache(CACHE_KEYS.storageOverview);
      invalidateCache(CACHE_KEYS.diskUsagePrefix);
      void loadDatasetMeta(activeDatasetId, tagMode);
      toast.success(TRANSFORM_SUCCESS_LABELS[req.operation]);
    } catch (err) {
      toast.error(getErrorMessage(err, "Image transform failed"));
    }
  };

  const handleConfirmDeleteItems = async () => {
    if (!activeDatasetId || !deleteItemTargets || deleteItemTargets.length === 0) return;
    const ids = deleteItemTargets;
    const idSet = new Set(ids);
    setDeleteItemTargets(null);
    try {
      const res = await api.deleteItems(activeDatasetId, ids);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of ids) next.delete(id);
        return next;
      });
      if (activeItemId && idSet.has(activeItemId)) {
        setActiveItemId(null);
      }
      invalidateCache(CACHE_KEYS.datasets);
      invalidateCache(CACHE_KEYS.storageOverview);
      invalidateCache(CACHE_KEYS.diskUsagePrefix);
      await Promise.all([loadDatasets(), loadDatasetContents(activeDatasetId)]);
      toast.success(`Removed ${res.updated_count} image(s)`);
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to remove images"));
    }
  };

  const handleDeleteSinglePhoto = async (itemId: string) => {
    if (!activeDatasetId) return;
    const idx = items.findIndex((it) => it.id === itemId);
    const deletedItem = idx >= 0 ? items[idx] : null;
    const nextPhoto = items[idx + 1] ?? items[idx - 1] ?? null;
    try {
      await api.deleteItems(activeDatasetId, [itemId]);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(itemId);
        return next;
      });
      if (activeItemId === itemId) setActiveItemId(null);
      invalidateCache(CACHE_KEYS.datasets);
      invalidateCache(CACHE_KEYS.storageOverview);
      invalidateCache(CACHE_KEYS.diskUsagePrefix);
      await Promise.all([loadDatasets(), loadDatasetContents(activeDatasetId)]);
      toast.success(
        deletedItem?.media_type === "video"
          ? "Removed clip from dataset"
          : "Removed photo from dataset",
      );
      onNavigateRoute(
        nextPhoto
          ? projectRoute(activeDatasetId, "data", { itemId: nextPhoto.id })
          : projectRoute(activeDatasetId, "data"),
        { replace: true },
      );
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to remove image"));
    }
  };

  return {
    ...projectMutations,
    ...batchMutations,
    handleSaveItemCaption,
    handleRenameItem,
    handleToggleIncludeTrigger,
    handleToggleExclude,
    handleToggleExcludeItems,
    handleSaveCrop,
    handleSaveVideoTrim,
    handleResetVideoTrim,
    handleApplyVideoTrim,
    handleRevertVideoOriginal,
    handleTransformImage,
    handleConfirmDeleteItems,
    handleDeleteSinglePhoto,
  };
}
