import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { api, type DatasetSummary, type DatasetUpdate } from "@/lib/api";
import { notifyProjectSummaryChanged } from "@/lib/app/jobs-events";
import type { StudioRoute } from "@/lib/app/router";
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
      toast.success(
        result.purged_count === 1
          ? "Emptied Trash (1 project removed)"
          : `Emptied Trash (${result.purged_count} projects removed)`,
      );
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to empty Trash"));
    }
  }, [loadDatasets, loadTrash]);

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
    handleEmptyTrash,
    handleConfirmDeleteDataset,
  };
}
