import type {
  GalleryAspectMode,
  GalleryDisplayMode,
} from "@/features/dataset/gallery/galleryTypes";
import type { PhotoOpenMode } from "@/features/dataset/gallery/VirtualGallery";
import type { DatasetItem, DatasetSummary } from "@/lib/api";
import type { DatasetViewMode } from "@/lib/app/router";
import { DatasetViewport } from "./DatasetViewport";
import type { useDatasetData } from "./useDatasetData";
import type { useDatasetImport } from "./useDatasetImport";
import type { useDatasetModalState } from "./useDatasetModalState";
import type { useDatasetMutations } from "./useDatasetMutations";
import type { useDatasetSelection } from "./useDatasetSelection";

interface DatasetViewportHostProps {
  viewMode: DatasetViewMode;
  activeDataset: DatasetSummary;
  activeDatasetId: string | null;
  data: ReturnType<typeof useDatasetData>;
  selection: ReturnType<typeof useDatasetSelection>;
  unsavedCaptionIds?: Set<string>;
  modalState: ReturnType<typeof useDatasetModalState>;
  importState: ReturnType<typeof useDatasetImport>;
  mutations: ReturnType<typeof useDatasetMutations>;
  hasActiveFilters: boolean;
  keyboardEnabled: boolean;
  tileSize: number;
  displayMode: GalleryDisplayMode;
  aspectMode: GalleryAspectMode;
  onTileSizeChange: (size: number) => void;
  onTrainDataset: (datasetId: string) => void;
  onOpenPhoto: (itemId: string, mode?: PhotoOpenMode) => void;
  onExtractKeyframes: (item: DatasetItem) => void;
  onOpenData: () => void;
  onSwitchToBuckets: () => void;
  onFilterGallery: (filter: string) => void;
}

export function DatasetViewportHost({
  viewMode,
  activeDataset,
  activeDatasetId,
  data,
  selection,
  unsavedCaptionIds,
  modalState,
  importState,
  mutations,
  hasActiveFilters,
  keyboardEnabled,
  tileSize,
  displayMode,
  aspectMode,
  onTileSizeChange,
  onTrainDataset,
  onOpenPhoto,
  onExtractKeyframes,
  onOpenData,
  onSwitchToBuckets,
  onFilterGallery,
}: DatasetViewportHostProps) {
  return (
    <DatasetViewport
      viewMode={viewMode}
      activeDataset={activeDataset}
      items={data.items}
      allItemsById={data.allItemsById}
      onTrainDataset={onTrainDataset}
      selectedIds={selection.selectedIds}
      activeItemId={selection.activeItemId}
      unsavedCaptionIds={unsavedCaptionIds}
      imageRevisions={data.imageRevisions}
      buckets={data.buckets}
      analytics={data.analytics}
      importing={importState.importing}
      loadingItems={data.loadingItems}
      hasActiveFilters={hasActiveFilters}
      onClearFilters={() => data.resetFilters(true)}
      onSelect={selection.handleSelect}
      onOpenPhoto={(item, mode) => onOpenPhoto(item.id, mode)}
      onRenameItem={(item) => modalState.setRenameItemTarget(item)}
      onExtractKeyframes={onExtractKeyframes}
      onSplitScenes={(ids) => modalState.openVideoSplit(ids.length > 0 ? ids : null)}
      onResampleFps={(ids) => modalState.openVideoFps(ids.length > 0 ? ids : null)}
      onCaptionVideos={(ids) => modalState.openVideoCaption(ids.length > 0 ? ids : null)}
      onToggleExclude={(item) => void mutations.handleToggleExclude(item)}
      onToggleExcludeItems={(ids) => void mutations.handleToggleExcludeItems(ids)}
      onTransformImage={(id, req) => void mutations.handleTransformImage(id, req)}
      onAutotagItems={(ids) => modalState.openAutotag(ids.length > 0 ? ids : null)}
      onAutoCropItems={(ids) => modalState.openAutoCrop(ids.length > 0 ? ids : null)}
      onUpscaleItems={(ids) => modalState.openUpscale(ids.length > 0 ? ids : null)}
      onExportDataset={() => modalState.setExportOpen(true)}
      onDeleteItems={(ids) => modalState.setDeleteItemTargets(ids)}
      onSelectAll={() => selection.setSelectedIds(new Set(data.items.map((it) => it.id)))}
      onClearSelection={() => selection.clearSelection()}
      onSetSelection={(ids, activeId) => {
        selection.setSelectedIds(ids);
        if (activeId !== null) selection.setActiveItemId(activeId);
      }}
      keyboardEnabled={keyboardEnabled}
      onRefresh={() => {
        void data.loadDatasets();
        if (activeDatasetId) void data.loadDatasetContents(activeDatasetId);
      }}
      onOpenData={onOpenData}
      onSwitchToBuckets={onSwitchToBuckets}
      onPickFiles={() => importState.fileInputRef.current?.click()}
      onPickFolder={() => importState.folderInputRef.current?.click()}
      onOpenDuplicates={() => modalState.setDuplicatesOpen(true)}
      onOpenUpscaleLowRes={() => modalState.openUpscale(null)}
      onOpenAutoCrop={() => modalState.openAutoCrop(null)}
      onCleanVlmFiller={() =>
        void mutations.handleBatchClean({
          useDefaultBlacklist: true,
          customPhrases: [],
          deduplicateTags: false,
        })
      }
      onFilterGallery={onFilterGallery}
      tileSize={tileSize}
      onTileSizeChange={onTileSizeChange}
      displayMode={displayMode}
      aspectMode={aspectMode}
    />
  );
}
