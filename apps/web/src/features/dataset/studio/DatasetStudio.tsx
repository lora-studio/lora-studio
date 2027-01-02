import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DatasetTaskAction } from "@/components/active-jobs/task-dock-helpers";
import type { PhotoOpenMode } from "@/features/dataset/gallery/VirtualGallery";
import type { InspectorTab } from "@/features/dataset/inspector/DatasetInspector";
import { useInspectorCaptionDrafts } from "@/features/dataset/inspector/useInspectorCaptionDrafts";
import { DatasetDragOverlay } from "@/features/dataset/studio/DatasetConfirmDialogs";
import { DatasetInspectorHost } from "@/features/dataset/studio/DatasetInspectorHost";
import { DatasetWorkspaceSkeleton } from "@/features/dataset/studio/DatasetSkeletons";
import { useDelayedPending } from "@/hooks/useDelayedPending";
import {
  DatasetDialogsHost,
  DatasetPhotoRouteHost,
  DatasetWorkspaceOverlays,
} from "@/features/dataset/studio/DatasetWorkspaceOverlays";
import { DatasetHealthToolbar } from "@/features/dataset/studio/DatasetHealthToolbar";
import { DatasetPickerView } from "@/features/dataset/studio/DatasetPickerView";
import { DatasetSubbar } from "@/features/dataset/studio/DatasetSubbar";
import { DatasetToolbar } from "@/features/dataset/studio/DatasetToolbar";
import { DatasetViewportHost } from "@/features/dataset/studio/DatasetViewportHost";
import { DatasetWorkspaceLayout } from "@/features/dataset/studio/DatasetWorkspaceLayout";
import { useDatasetData } from "@/features/dataset/studio/useDatasetData";
import { useDatasetImport } from "@/features/dataset/studio/useDatasetImport";
import { useDatasetLiveStreams } from "@/features/dataset/studio/useDatasetLiveStreams";
import { useDatasetModalState } from "@/features/dataset/studio/useDatasetModalState";
import { useDatasetMutations } from "@/features/dataset/studio/useDatasetMutations";
import { useDatasetSelection } from "@/features/dataset/studio/useDatasetSelection";
import { useGalleryDisplayPrefs } from "@/features/dataset/studio/useGalleryDisplayPrefs";
import type { SettingsScope } from "@/features/settings/SettingsModal";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import type { DatasetItem, DatasetSummary } from "@/lib/api";
import { type DatasetViewMode, projectRoute, type StudioRoute } from "@/lib/app/router";
import { readStoredEnum, UI_STORAGE_KEYS } from "@/lib/app/ui-state";
import { useSyncedResizablePanel } from "@/lib/app/workspace-layout";

interface DatasetStudioProps {
  routeDatasetId: string | null;
  routeItemId: string | null;
  routeStep: "data" | "health";
  isActiveTab: boolean;
  pendingTaskAction?: DatasetTaskAction | null;
  onConsumeTaskAction?: () => void;
  onNavigateRoute: (route: StudioRoute, options?: { replace?: boolean }) => void;
  onTrainDataset: (datasetId: string) => void;
  onOpenSettings?: (scope?: SettingsScope) => void;
  onActiveProjectChange?: (project: DatasetSummary | null) => void;
  onProjectsChange?: (projects: DatasetSummary[]) => void;
}

export function DatasetStudio({
  routeDatasetId,
  routeItemId,
  routeStep,
  isActiveTab,
  pendingTaskAction,
  onConsumeTaskAction,
  onNavigateRoute,
  onTrainDataset,
  onOpenSettings,
  onActiveProjectChange,
  onProjectsChange,
}: DatasetStudioProps) {
  const isXlUp = useMediaQuery("(min-width: 1280px)", true);

  const activeDatasetId = routeDatasetId;
  const viewMode: DatasetViewMode = routeStep === "health" ? "buckets" : "gallery";

  const [inspectorTab, setInspectorTab] = useState<InspectorTab>(() =>
    readStoredEnum(UI_STORAGE_KEYS.datasetInspectorTab, ["item", "batch", "tags"] as const, "item"),
  );
  const [inspectorSheetOpen, setInspectorSheetOpen] = useState(false);
  const [keyframesItem, setKeyframesItem] = useState<DatasetItem | null>(null);

  const isGalleryView = !routeItemId;
  const onPruneSelectionRef = useRef<((validIds: Set<string>) => void) | null>(null);

  const data = useDatasetData({
    routeDatasetId,
    routeItemId,
    viewMode,
    inspectorTab,
    isActiveTab,
    onNavigateRoute,
    onPruneSelectionRef,
  });

  const activeModality = data.activeDataset?.modality ?? "image";
  const galleryPrefs = useGalleryDisplayPrefs(activeModality);

  const showInspector = Boolean(data.activeDataset) && viewMode === "gallery";

  const rightPanel = useSyncedResizablePanel({
    side: "right",
    isActive: isActiveTab && isGalleryView && viewMode === "gallery",
    enabled: isXlUp && showInspector,
  });

  const modalState = useDatasetModalState({
    activeDatasetId,
    routeItemId,
    loadedDatasetId: data.loadedDatasetId,
    detailItem: data.detailItem,
    allItemsById: data.allItemsById,
    pendingTaskAction,
    onConsumeTaskAction,
    applyLiveItemUpdate: data.applyLiveItemUpdate,
    bumpImageRevision: data.bumpImageRevision,
    loadDatasets: data.loadDatasets,
    loadDatasetContents: data.loadDatasetContents,
  });

  const { requestDatasetModal } = modalState;
  const hasBlockingModal = modalState.hasBlockingModal || Boolean(keyframesItem);

  const selection = useDatasetSelection({
    activeDatasetId,
    items: data.items,
    isActiveTab,
    isGalleryView,
    viewMode,
    hasBlockingModal,
  });

  const captionDrafts = useInspectorCaptionDrafts(activeDatasetId, data.allItemsById);

  useEffect(() => {
    onPruneSelectionRef.current = selection.pruneSelection;
  }, [selection.pruneSelection]);

  const activeItem = selection.activeItemId
    ? (data.itemsById.get(selection.activeItemId) ?? null)
    : null;

  useEffect(() => {
    if (!isActiveTab) return;
    onActiveProjectChange?.(data.activeDataset);
  }, [isActiveTab, data.activeDataset, onActiveProjectChange]);

  useEffect(() => {
    onProjectsChange?.(data.datasets);
  }, [data.datasets, onProjectsChange]);

  useDatasetLiveStreams({
    activeDatasetId,
    modality: data.activeDataset?.modality,
    isActiveTab,
    applyLiveItemUpdate: data.applyLiveItemUpdate,
    bumpImageRevision: data.bumpImageRevision,
    loadDatasets: data.loadDatasets,
    loadDatasetContents: data.loadDatasetContents,
  });

  const { clearDatasetContents, resetFilters } = data;
  const { clearSelection } = selection;

  const navigateToDataset = useCallback(
    (datasetId: string, nextView: DatasetViewMode = "gallery") => {
      if (datasetId !== activeDatasetId) {
        clearDatasetContents();
        clearSelection();
        resetFilters(true);
      }
      onNavigateRoute(projectRoute(datasetId, nextView === "buckets" ? "health" : "data"));
    },
    [activeDatasetId, clearDatasetContents, clearSelection, onNavigateRoute, resetFilters],
  );

  const navigateDatasetView = useCallback(
    (view: DatasetViewMode) => {
      if (activeDatasetId) {
        onNavigateRoute(projectRoute(activeDatasetId, view === "buckets" ? "health" : "data"));
      }
    },
    [activeDatasetId, onNavigateRoute],
  );

  const navigateToPhoto = useCallback(
    (
      itemId: string,
      mode: PhotoOpenMode = "view",
      opts?: { returnView?: DatasetViewMode; replace?: boolean },
    ) => {
      if (!activeDatasetId) return;
      modalState.setPhotoInitialToolMode(mode);
      modalState.setPhotoReturnView(opts?.returnView ?? viewMode);
      selection.setActiveItemId(itemId);
      selection.setSelectedIds(new Set([itemId]));
      setInspectorSheetOpen(false);
      onNavigateRoute(projectRoute(activeDatasetId, "data", { itemId }), {
        replace: opts?.replace,
      });
    },
    [activeDatasetId, modalState, onNavigateRoute, selection, viewMode],
  );

  const handleToggleTagFilter = useCallback(
    (tag: string | null) => {
      data.setActiveTagFilter(tag);
      if (tag !== null && viewMode !== "gallery") {
        navigateDatasetView("gallery");
      }
    },
    [data, navigateDatasetView, viewMode],
  );

  const handleFilterGallery = useCallback(
    (filter: string) => {
      data.setSearch("");
      data.setActiveTagFilter(null);
      data.setQualityFilter(filter);
      navigateDatasetView("gallery");
    },
    [data, navigateDatasetView],
  );

  const hasActiveFilters = Boolean(
    data.search.trim() || data.activeTagFilter || data.qualityFilter !== "all",
  );

  const importState = useDatasetImport({
    activeDatasetId,
    isActiveTab,
    isGalleryView: isGalleryView && viewMode === "gallery",
    loadDatasets: data.loadDatasets,
    loadDatasetContents: data.loadDatasetContents,
    navigateToDataset,
    onRequireImportSetup: modalState.setPendingImportSetup,
  });

  const photoRouteItems = modalState.photoReturnView === "buckets" ? data.allItems : data.items;

  const mutations = useDatasetMutations({
    activeDatasetId,
    items: routeItemId ? photoRouteItems : data.items,
    selectedIds: selection.selectedIds,
    activeItemId: selection.activeItemId,
    tagMode: data.tagMode,
    deleteDatasetTarget: modalState.deleteDatasetTarget,
    deleteItemTargets: modalState.deleteItemTargets,
    setDeleteDatasetTarget: modalState.setDeleteDatasetTarget,
    setDeleteItemTargets: modalState.setDeleteItemTargets,
    setSelectedIds: selection.setSelectedIds,
    setActiveItemId: selection.setActiveItemId,
    loadDatasetMeta: data.loadDatasetMeta,
    replaceUpdatedItem: data.replaceUpdatedItem,
    bumpImageRevision: data.bumpImageRevision,
    clearDatasetContents: data.clearDatasetContents,
    trashEnabled: data.trash?.trash_enabled ?? true,
    loadDatasets: data.loadDatasets,
    loadTrash: data.loadTrash,
    loadDatasetContents: data.loadDatasetContents,
    navigateToDataset,
    onNavigateRoute,
  });

  const activeModalSelectedIds = useMemo(
    () => (routeItemId ? [routeItemId] : Array.from(selection.selectedIds)),
    [routeItemId, selection.selectedIds],
  );

  const modalsHostNode = data.activeDataset ? (
    <DatasetWorkspaceOverlays
      dataset={data.activeDataset}
      datasets={data.datasets}
      allItems={data.allItems}
      allItemsById={data.allItemsById}
      detailItem={data.detailItem}
      imageRevisions={data.imageRevisions}
      analytics={data.analytics}
      selectedIds={activeModalSelectedIds}
      modalState={modalState}
      keyframesItem={keyframesItem}
      onCloseKeyframes={() => setKeyframesItem(null)}
      onRefreshDatasets={data.loadDatasets}
      onOpenDataset={(id) => navigateToDataset(id)}
      onRenameItem={mutations.handleRenameItem}
      onOpenSettings={onOpenSettings}
    />
  ) : null;

  const showInitialWorkspaceSkeleton = useDelayedPending(
    Boolean(routeDatasetId && !data.datasetsLoaded),
  );

  if (routeDatasetId && !data.datasetsLoaded) {
    return showInitialWorkspaceSkeleton ? <DatasetWorkspaceSkeleton /> : <div className="h-full" />;
  }

  if (routeItemId && data.activeDataset) {
    return (
      <DatasetPhotoRouteHost
        dataset={data.activeDataset}
        data={data}
        items={photoRouteItems}
        isActiveTab={isActiveTab}
        isExternalModalOpen={hasBlockingModal}
        modalState={modalState}
        mutations={mutations}
        onNavigateRoute={onNavigateRoute}
        onSelectPhoto={(id) =>
          navigateToPhoto(id, "view", { returnView: modalState.photoReturnView, replace: true })
        }
        onExtractKeyframes={(item) => setKeyframesItem(item)}
        modalsHostNode={modalsHostNode}
      />
    );
  }

  const inspectorPanelNode = data.activeDataset ? (
    <DatasetInspectorHost
      dataset={data.activeDataset}
      inspectorTab={inspectorTab}
      onInspectorTabChange={setInspectorTab}
      activeItem={activeItem}
      imageRevisions={data.imageRevisions}
      captionDraft={activeItem ? captionDrafts.getDraft(activeItem) : undefined}
      unsavedDraftCount={captionDrafts.unsavedItemIds.size}
      onCaptionDraftChange={captionDrafts.setDraft}
      onRevertCaptionDraft={captionDrafts.clearDraft}
      selectedCount={selection.selectedIds.size}
      tags={data.tags}
      tagMode={data.tagMode}
      onTagModeChange={data.setTagMode}
      activeTagFilter={data.activeTagFilter}
      onToggleTagFilter={handleToggleTagFilter}
      undoStatus={data.undoStatus}
      mutations={mutations}
      onOpenPhoto={(itemId, mode) => navigateToPhoto(itemId, mode)}
      onUpscaleItem={(id) => modalState.openUpscale([id])}
      onExtractKeyframes={(item) => setKeyframesItem(item)}
    />
  ) : null;

  const workspaceMain = (
    <section
      className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
      {...(!data.activeDataset || viewMode === "gallery" ? importState.dragHandlers : {})}
    >
      {importState.isDragging && (
        <DatasetDragOverlay
          activeDatasetName={data.activeDataset?.name ?? null}
          modality={data.activeDataset?.modality}
        />
      )}

      {!data.activeDataset ? (
        <DatasetPickerView
          datasets={data.datasets}
          trash={data.trash}
          loading={!data.datasetsLoaded}
          importing={importState.importing}
          pinningIds={mutations.pinningIds}
          onTogglePinDataset={(ds) => void mutations.handleTogglePinDataset(ds)}
          onOpenProject={(id, step) => {
            if (step === "train") {
              onTrainDataset(id);
            } else if (step === "export") {
              onNavigateRoute(projectRoute(id, "export"));
            } else {
              navigateToDataset(id, step === "health" ? "buckets" : "gallery");
            }
          }}
          onEditDataset={modalState.setEditDatasetTarget}
          onDeleteDataset={modalState.setDeleteDatasetTarget}
          onOpenExportArchive={(id) => {
            navigateToDataset(id);
            requestDatasetModal({ datasetId: id, modal: "export" });
          }}
          onRefreshDatasets={() => {
            void data.loadDatasets();
            void data.loadTrash();
          }}
          onRefreshTrash={() => void data.loadTrash()}
          onRestoreDataset={mutations.handleRestoreDataset}
          onPermanentDeleteDataset={mutations.handlePermanentDeleteDataset}
          onBatchPinDatasets={mutations.handleBatchPinDatasets}
          onBatchDeleteDatasets={mutations.handleBatchDeleteDatasets}
          onBatchRestoreDatasets={mutations.handleBatchRestoreDatasets}
          onBatchPermanentDeleteDatasets={mutations.handleBatchPermanentDeleteDatasets}
          onEmptyTrash={mutations.handleEmptyTrash}
          onCreateDataset={() => modalState.setCreateOpen(true)}
          onImportCollectionArchive={() => importState.collectionArchiveInputRef.current?.click()}
          onImportCollectionFolder={() => importState.collectionFolderInputRef.current?.click()}
        />
      ) : (
        <>
          {viewMode === "gallery" ? (
            <DatasetToolbar
              activeDataset={data.activeDataset}
              analytics={data.analytics}
              allItems={data.allItems}
              importing={importState.importing}
              isInspectorActive={isXlUp ? rightPanel.isOpen : inspectorSheetOpen}
              onPickFiles={() => importState.fileInputRef.current?.click()}
              onPickFolder={() => importState.folderInputRef.current?.click()}
              onOpenExport={() => modalState.setExportOpen(true)}
              onOpenAutoCrop={() => modalState.openAutoCrop(null)}
              onOpenUpscale={() => modalState.openUpscale(null)}
              onOpenAutotag={() => modalState.openAutotag(null)}
              onOpenVideoSplit={() => modalState.openVideoSplit(null)}
              onOpenVideoFps={() => modalState.openVideoFps(null)}
              onOpenVideoCaption={() => modalState.openVideoCaption(null)}
              onOpenDuplicates={() => modalState.setDuplicatesOpen(true)}
              onFilterGallery={handleFilterGallery}
              onRescanQuality={() => void mutations.handleRescanQuality()}
              onTrainDataset={onTrainDataset}
              onToggleInspector={() => {
                if (isXlUp) rightPanel.toggle();
                else setInspectorSheetOpen((v) => !v);
              }}
            />
          ) : (
            <DatasetHealthToolbar
              activeDataset={data.activeDataset}
              analytics={data.analytics}
              allItems={data.allItems}
              onOpenData={() => navigateDatasetView("gallery")}
              onRescanQuality={mutations.handleRescanQuality}
              onTrainDataset={onTrainDataset}
            />
          )}

          {viewMode === "gallery" && (
            <DatasetSubbar
              modality={data.activeDataset.modality}
              triggerWord={data.activeDataset.trigger_word}
              itemCount={data.items.length}
              totalDatasetCount={data.activeDataset.item_count}
              selectedCount={selection.selectedIds.size}
              search={data.search}
              qualityFilter={data.qualityFilter}
              activeTagFilter={data.activeTagFilter}
              hasActiveFilters={hasActiveFilters}
              sortBy={data.sortBy}
              onEditDataset={() => modalState.setEditDatasetTarget(data.activeDataset)}
              onToggleSelectAll={() =>
                selection.setSelectedIds(
                  selection.selectedIds.size === data.items.length
                    ? new Set()
                    : new Set(data.items.map((it) => it.id)),
                )
              }
              onRemoveSelected={() =>
                modalState.setDeleteItemTargets(Array.from(selection.selectedIds))
              }
              onSearchChange={data.setSearch}
              onQualityFilterChange={data.setQualityFilter}
              onClearTagFilter={() => data.setActiveTagFilter(null)}
              onClearAllFilters={() => data.resetFilters(true)}
              onSortByChange={data.setSortBy}
              tileSize={galleryPrefs.currentTileSize}
              onTileSizeChange={galleryPrefs.setCurrentTileSize}
              displayMode={galleryPrefs.galleryDisplayMode}
              onDisplayModeChange={galleryPrefs.setGalleryDisplayMode}
              aspectMode={galleryPrefs.galleryAspectMode}
              onAspectModeChange={galleryPrefs.setGalleryAspectMode}
            />
          )}

          <DatasetViewportHost
            viewMode={viewMode}
            activeDataset={data.activeDataset}
            activeDatasetId={activeDatasetId}
            data={data}
            selection={selection}
            unsavedCaptionIds={captionDrafts.unsavedItemIds}
            modalState={modalState}
            importState={importState}
            mutations={mutations}
            hasActiveFilters={hasActiveFilters}
            keyboardEnabled={
              isActiveTab && isGalleryView && viewMode === "gallery" && !hasBlockingModal
            }
            tileSize={galleryPrefs.currentTileSize}
            displayMode={galleryPrefs.galleryDisplayMode}
            aspectMode={galleryPrefs.galleryAspectMode}
            onTileSizeChange={galleryPrefs.setCurrentTileSize}
            onTrainDataset={onTrainDataset}
            onOpenPhoto={(itemId, mode) => navigateToPhoto(itemId, mode)}
            onExtractKeyframes={(item) => setKeyframesItem(item)}
            onOpenData={() => navigateDatasetView("gallery")}
            onSwitchToBuckets={() => navigateDatasetView("buckets")}
            onFilterGallery={handleFilterGallery}
          />
        </>
      )}
    </section>
  );

  return (
    <DatasetWorkspaceLayout
      isXlUp={isXlUp}
      showInspector={showInspector}
      rightPanel={rightPanel}
      inspectorSheetOpen={inspectorSheetOpen}
      onInspectorSheetOpenChange={setInspectorSheetOpen}
      workspaceMain={workspaceMain}
      inspectorPanelNode={showInspector ? inspectorPanelNode : null}
      dialogsAndModals={
        <DatasetDialogsHost
          activeDataset={data.activeDataset}
          trashEnabled={data.trash?.trash_enabled ?? true}
          trashRetentionDays={data.trash?.retention_days ?? 30}
          modalState={modalState}
          importState={importState}
          mutations={mutations}
        >
          {modalsHostNode}
        </DatasetDialogsHost>
      }
    />
  );
}
