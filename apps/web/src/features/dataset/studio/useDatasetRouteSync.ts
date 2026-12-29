import { useEffect } from "react";
import type { InspectorTab } from "@/features/dataset/inspector/DatasetInspector";
import type { DatasetItem, DatasetSummary } from "@/lib/api";
import type { DatasetViewMode, StudioRoute } from "@/lib/app/router";
import { UI_STORAGE_KEYS, writeStoredString } from "@/lib/app/ui-state";

interface UseDatasetRouteSyncParams {
  isActiveTab: boolean;
  datasetsLoaded: boolean;
  datasets: DatasetSummary[];
  routeDatasetId: string | null;
  routeItemId: string | null;
  activeDataset: DatasetSummary | null;
  detailItem: DatasetItem | null;
  viewMode: DatasetViewMode;
  inspectorTab: InspectorTab;
  onNavigateRoute: (route: StudioRoute, options?: { replace?: boolean }) => void;
}

export function useDatasetRouteSync({
  isActiveTab,
  datasetsLoaded,
  datasets,
  routeDatasetId,
  routeItemId,
  activeDataset,
  detailItem,
  viewMode,
  inspectorTab,
  onNavigateRoute,
}: UseDatasetRouteSyncParams) {
  // Only reset URL to /projects if the currently requested datasetId no longer exists
  useEffect(() => {
    if (!isActiveTab || !datasetsLoaded || routeDatasetId === null) return;
    const exists = datasets.some((d) => d.id === routeDatasetId);
    if (!exists) {
      onNavigateRoute({ view: "projects" }, { replace: true });
    }
  }, [isActiveTab, datasetsLoaded, datasets, routeDatasetId, onNavigateRoute]);

  useEffect(() => {
    if (!isActiveTab) return;
    if (routeItemId && activeDataset && detailItem) {
      document.title = `${detailItem.filename} — ${activeDataset.name} — LoRA Studio`;
    } else if (activeDataset && viewMode === "buckets") {
      document.title = `${activeDataset.name} · Health — LoRA Studio`;
    } else if (activeDataset) {
      document.title = `${activeDataset.name} — LoRA Studio`;
    } else {
      document.title = "Dataset Studio — LoRA Studio";
    }
  }, [isActiveTab, routeItemId, activeDataset, detailItem, viewMode]);

  useEffect(() => {
    writeStoredString(UI_STORAGE_KEYS.datasetId, routeDatasetId);
  }, [routeDatasetId]);

  useEffect(() => {
    writeStoredString(UI_STORAGE_KEYS.datasetViewMode, viewMode);
  }, [viewMode]);

  useEffect(() => {
    writeStoredString(UI_STORAGE_KEYS.datasetInspectorTab, inspectorTab);
  }, [inspectorTab]);
}
