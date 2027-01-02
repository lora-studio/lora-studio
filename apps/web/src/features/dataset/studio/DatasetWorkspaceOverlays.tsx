import type { ComponentProps, ReactNode } from "react";
import { RenameItemDialog } from "@/features/dataset/shared/RenameItemDialog";
import { ExtractKeyframesDialog } from "@/features/dataset/video/ExtractKeyframesDialog";
import type { SettingsScope } from "@/features/settings/SettingsModal";
import type { DatasetAnalyticsResponse, DatasetItem, DatasetSummary } from "@/lib/api";
import { projectRoute, type StudioRoute } from "@/lib/app/router";
import { DatasetConfirmDialogs } from "./DatasetConfirmDialogs";
import { DatasetModalsHost } from "./DatasetModalsHost";
import { DatasetPhotoRouteView } from "./DatasetPhotoRouteView";
import type { useDatasetData } from "./useDatasetData";
import type { useDatasetImport } from "./useDatasetImport";
import type { useDatasetModalState } from "./useDatasetModalState";
import type { useDatasetMutations } from "./useDatasetMutations";

interface DatasetWorkspaceOverlaysProps {
  dataset: DatasetSummary;
  datasets: DatasetSummary[];
  allItems: DatasetItem[];
  allItemsById: Map<string, DatasetItem>;
  detailItem: DatasetItem | null;
  imageRevisions: Record<string, number>;
  analytics: DatasetAnalyticsResponse | null;
  selectedIds: string[];
  modalState: ReturnType<typeof useDatasetModalState>;
  keyframesItem: DatasetItem | null;
  onCloseKeyframes: () => void;
  onRefreshDatasets: ComponentProps<typeof ExtractKeyframesDialog>["onRefreshDatasets"];
  onOpenDataset: (datasetId: string) => void;
  onRenameItem: (itemId: string, filename: string) => Promise<boolean>;
  onOpenSettings?: (scope?: SettingsScope) => void;
}

export function DatasetWorkspaceOverlays({
  dataset,
  datasets,
  allItems,
  allItemsById,
  detailItem,
  imageRevisions,
  analytics,
  selectedIds,
  modalState,
  keyframesItem,
  onCloseKeyframes,
  onRefreshDatasets,
  onOpenDataset,
  onRenameItem,
  onOpenSettings,
}: DatasetWorkspaceOverlaysProps) {
  return (
    <>
      <DatasetModalsHost
        dataset={dataset}
        items={allItems}
        detailItem={detailItem}
        imageRevisions={imageRevisions}
        analytics={analytics}
        selectedIds={selectedIds}
        exportOpen={modalState.exportOpen}
        duplicatesOpen={modalState.duplicatesOpen}
        autotagOpen={modalState.autotagOpen}
        autoCropOpen={modalState.autoCropOpen}
        upscaleOpen={modalState.upscaleOpen}
        videoSplitOpen={modalState.videoSplitOpen}
        videoFpsOpen={modalState.videoFpsOpen}
        videoCaptionOpen={modalState.videoCaptionOpen}
        autotagOverrideIds={modalState.autotagOverrideIds}
        autoCropOverrideIds={modalState.autoCropOverrideIds}
        upscaleOverrideIds={modalState.upscaleOverrideIds}
        videoSplitOverrideIds={modalState.videoSplitOverrideIds}
        videoFpsOverrideIds={modalState.videoFpsOverrideIds}
        videoCaptionOverrideIds={modalState.videoCaptionOverrideIds}
        onCloseExport={() => modalState.setExportOpen(false)}
        onCloseDuplicates={() => modalState.setDuplicatesOpen(false)}
        onCloseAutotag={modalState.closeAutotag}
        onCloseAutoCrop={modalState.closeAutoCrop}
        onCloseUpscale={modalState.closeUpscale}
        onCloseVideoSplit={modalState.closeVideoSplit}
        onCloseVideoFps={modalState.closeVideoFps}
        onCloseVideoCaption={modalState.closeVideoCaption}
        onOpenSettings={onOpenSettings}
        onItemUpdated={modalState.handleModalItemUpdated}
        onUpscaleItemUpdated={modalState.handleUpscaleModalItemUpdated}
        onCompletedWithDatasets={modalState.handleModalCompletedWithDatasets}
        onCompletedContentsOnly={modalState.handleModalCompletedContentsOnly}
      />
      <ExtractKeyframesDialog
        item={keyframesItem ? (allItemsById.get(keyframesItem.id) ?? keyframesItem) : null}
        datasets={datasets}
        onClose={onCloseKeyframes}
        onRefreshDatasets={onRefreshDatasets}
        onOpenDataset={onOpenDataset}
      />
      <RenameItemDialog
        item={modalState.renameItemTarget}
        onOpenChange={(open) => {
          if (!open) modalState.setRenameItemTarget(null);
        }}
        onRename={onRenameItem}
      />
    </>
  );
}

interface DatasetDialogsHostProps {
  activeDataset: DatasetSummary | null;
  trashEnabled: boolean;
  trashRetentionDays: number;
  modalState: ReturnType<typeof useDatasetModalState>;
  importState: ReturnType<typeof useDatasetImport>;
  mutations: ReturnType<typeof useDatasetMutations>;
  children: ReactNode;
}

export function DatasetDialogsHost({
  activeDataset,
  trashEnabled,
  trashRetentionDays,
  modalState,
  importState,
  mutations,
  children,
}: DatasetDialogsHostProps) {
  return (
    <DatasetConfirmDialogs
      activeDatasetName={activeDataset?.name ?? null}
      activeDatasetModality={activeDataset?.modality}
      createOpen={modalState.createOpen}
      onCreateOpenChange={modalState.setCreateOpen}
      onCreateDataset={mutations.handleCreateDataset}
      editDatasetTarget={modalState.editDatasetTarget}
      onDismissEditDataset={() => modalState.setEditDatasetTarget(null)}
      onUpdateDataset={mutations.handleUpdateDataset}
      pendingImportSetup={modalState.pendingImportSetup}
      onDismissPendingImportSetup={() => modalState.setPendingImportSetup(null)}
      onCompleteImportSetup={mutations.handleCompleteImportSetup}
      onDiscardImportSetup={mutations.handleDiscardImportSetup}
      deleteDatasetTarget={modalState.deleteDatasetTarget}
      trashEnabled={trashEnabled}
      trashRetentionDays={trashRetentionDays}
      deleteItemTargets={modalState.deleteItemTargets}
      fileInputRef={importState.fileInputRef}
      folderInputRef={importState.folderInputRef}
      collectionArchiveInputRef={importState.collectionArchiveInputRef}
      collectionFolderInputRef={importState.collectionFolderInputRef}
      onDismissDeleteDataset={() => modalState.setDeleteDatasetTarget(null)}
      onConfirmDeleteDataset={mutations.handleConfirmDeleteDataset}
      onDismissDeleteItems={() => modalState.setDeleteItemTargets(null)}
      onConfirmDeleteItems={mutations.handleConfirmDeleteItems}
      onUploadEntries={importState.handleUploadEntries}
      onImportCollectionEntries={importState.handleImportCollectionEntries}
    >
      {children}
    </DatasetConfirmDialogs>
  );
}

interface DatasetPhotoRouteHostProps {
  dataset: DatasetSummary;
  data: ReturnType<typeof useDatasetData>;
  items: DatasetItem[];
  isActiveTab: boolean;
  isExternalModalOpen: boolean;
  modalState: ReturnType<typeof useDatasetModalState>;
  mutations: ReturnType<typeof useDatasetMutations>;
  onNavigateRoute: (route: StudioRoute, options?: { replace?: boolean }) => void;
  onSelectPhoto: (itemId: string) => void;
  onExtractKeyframes: (item: DatasetItem) => void;
  modalsHostNode: ReactNode;
}

export function DatasetPhotoRouteHost({
  dataset,
  data,
  items,
  isActiveTab,
  isExternalModalOpen,
  modalState,
  mutations,
  onNavigateRoute,
  onSelectPhoto,
  onExtractKeyframes,
  modalsHostNode,
}: DatasetPhotoRouteHostProps) {
  return (
    <DatasetPhotoRouteView
      dataset={dataset}
      detailItem={data.detailItem}
      loadingDirectItem={data.loadingDirectItem}
      items={items}
      tags={data.tags}
      imageRevisions={data.imageRevisions}
      isActiveTab={isActiveTab}
      isExternalModalOpen={isExternalModalOpen}
      initialToolMode={modalState.photoInitialToolMode}
      returnView={modalState.photoReturnView}
      onBack={() => {
        modalState.setPhotoInitialToolMode("view");
        onNavigateRoute(
          projectRoute(dataset.id, modalState.photoReturnView === "buckets" ? "health" : "data"),
        );
      }}
      onSelectPhoto={onSelectPhoto}
      onSaveCaption={mutations.handleSaveItemCaption}
      onRenameItem={mutations.handleRenameItem}
      onRequestRename={(item) => modalState.setRenameItemTarget(item)}
      onToggleIncludeTrigger={mutations.handleToggleIncludeTrigger}
      onSaveCrop={mutations.handleSaveCrop}
      onTransformImage={mutations.handleTransformImage}
      onItemUpdated={(updated) => {
        modalState.handleUpscaleModalItemUpdated(updated);
        void Promise.all([
          data.loadDatasets(),
          data.loadDatasetMeta(dataset.id, data.tagMode),
        ]).catch(() => {});
      }}
      onSaveVideoTrim={mutations.handleSaveVideoTrim}
      onResetVideoTrim={mutations.handleResetVideoTrim}
      onApplyVideoTrim={mutations.handleApplyVideoTrim}
      onRevertVideoOriginal={mutations.handleRevertVideoOriginal}
      onToggleExclude={mutations.handleToggleExclude}
      onDeletePhoto={mutations.handleDeleteSinglePhoto}
      onOpenAutotagSingle={(id) => modalState.openAutotag([id])}
      onOpenAutoCropSingle={(id) => modalState.openAutoCrop([id])}
      onOpenUpscaleSingle={(id) => modalState.openUpscale([id])}
      onExtractKeyframes={onExtractKeyframes}
      onOpenVideoSplitSingle={(id) => modalState.openVideoSplit([id])}
      onOpenVideoFpsSingle={(id) => modalState.openVideoFps([id])}
      onOpenVideoCaptionSingle={(id) => modalState.openVideoCaption([id])}
      modalsHostNode={modalsHostNode}
    />
  );
}
