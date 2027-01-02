import { lazy, Suspense } from "react";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  DatasetGallerySkeleton,
  DatasetHealthSkeleton,
} from "@/features/dataset/studio/DatasetSkeletons";
import { useDelayedPending } from "@/hooks/useDelayedPending";
import { type PhotoOpenMode, VirtualGallery } from "@/features/dataset/gallery/VirtualGallery";
import type {
  GalleryAspectMode,
  GalleryDisplayMode,
} from "@/features/dataset/gallery/galleryTypes";
import type {
  BucketDistributionResponse,
  DatasetAnalyticsResponse,
  DatasetItem,
  DatasetSummary,
  ImageTransformRequest,
} from "@/lib/api";
import type { DatasetViewMode } from "@/lib/app/router";

const BucketVisualizer = lazy(() =>
  import("@/features/dataset/buckets/BucketVisualizer").then((m) => ({
    default: m.BucketVisualizer,
  })),
);
const VideoHealthView = lazy(() =>
  import("@/features/dataset/video/VideoHealthView").then((m) => ({ default: m.VideoHealthView })),
);

interface DatasetViewportProps {
  viewMode: DatasetViewMode;
  activeDataset: DatasetSummary | null;
  items: DatasetItem[];
  allItemsById: Map<string, DatasetItem>;
  onTrainDataset: (datasetId: string) => void;
  selectedIds: Set<string>;
  activeItemId: string | null;
  unsavedCaptionIds?: Set<string>;
  imageRevisions: Record<string, number>;
  buckets: BucketDistributionResponse | null;
  analytics: DatasetAnalyticsResponse | null;
  importing: boolean;
  loadingItems?: boolean;
  hasActiveFilters?: boolean;
  onClearFilters?: () => void;
  onSelect: (itemId: string, opts: { multi: boolean; range: boolean }) => void;
  onOpenPhoto: (item: DatasetItem, mode?: PhotoOpenMode) => void;
  onRenameItem?: (item: DatasetItem) => void;
  onExtractKeyframes?: (item: DatasetItem) => void;
  onSplitScenes?: (itemIds: string[]) => void;
  onResampleFps?: (itemIds: string[]) => void;
  onCaptionVideos?: (itemIds: string[]) => void;
  onToggleExclude: (item: DatasetItem) => void;
  onToggleExcludeItems?: (itemIds: string[]) => void;
  onTransformImage: (id: string, req: ImageTransformRequest) => void;
  onAutotagItems: (ids: string[]) => void;
  onAutoCropItems: (ids: string[]) => void;
  onUpscaleItems: (ids: string[]) => void;
  onExportDataset: () => void;
  onDeleteItems: (ids: string[]) => void;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onSetSelection?: (ids: Set<string>, activeId: string | null) => void;
  keyboardEnabled?: boolean;
  onRefresh: () => void;
  onOpenData?: () => void;
  onSwitchToBuckets: () => void;
  onPickFiles: () => void;
  onPickFolder: () => void;
  onOpenDuplicates: () => void;
  onOpenUpscaleLowRes: () => void;
  onOpenAutoCrop: () => void;
  onCleanVlmFiller: () => void;
  onFilterGallery: (filter: string) => void;
  tileSize: number;
  onTileSizeChange: (size: number) => void;
  displayMode: GalleryDisplayMode;
  aspectMode: GalleryAspectMode;
}

export function DatasetViewport({
  viewMode,
  activeDataset,
  items,
  allItemsById,
  onTrainDataset,
  selectedIds,
  activeItemId,
  unsavedCaptionIds,
  imageRevisions,
  buckets,
  analytics,
  importing,
  loadingItems = false,
  hasActiveFilters = false,
  onClearFilters,
  onSelect,
  onOpenPhoto,
  onRenameItem,
  onExtractKeyframes,
  onSplitScenes,
  onResampleFps,
  onCaptionVideos,
  onToggleExclude,
  onToggleExcludeItems,
  onTransformImage,
  onAutotagItems,
  onAutoCropItems,
  onUpscaleItems,
  onExportDataset,
  onDeleteItems,
  onSelectAll,
  onClearSelection,
  onSetSelection,
  keyboardEnabled = true,
  onRefresh,
  onOpenData,
  onSwitchToBuckets,
  onPickFiles,
  onPickFolder,
  onOpenDuplicates,
  onOpenUpscaleLowRes,
  onOpenAutoCrop,
  onCleanVlmFiller,
  onFilterGallery,
  tileSize,
  onTileSizeChange,
  displayMode,
  aspectMode,
}: DatasetViewportProps) {
  const showItemsSkeleton = useDelayedPending(loadingItems && items.length === 0);

  if (loadingItems && items.length === 0) {
    if (!showItemsSkeleton) {
      return <div className="min-h-0 flex-1" />;
    }
    if (viewMode === "gallery") {
      return (
        <DatasetGallerySkeleton
          modality={activeDataset?.modality ?? "image"}
          tileSize={tileSize}
          displayMode={displayMode}
        />
      );
    }
    return (
      <ScrollArea className="h-full">
        <div className="mx-auto w-full max-w-6xl p-4 sm:p-6">
          <DatasetHealthSkeleton />
        </div>
      </ScrollArea>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-hidden">
      {viewMode === "gallery" ? (
        <VirtualGallery
          modality={activeDataset?.modality ?? "image"}
          triggerWord={activeDataset?.trigger_word}
          items={items}
          selectedIds={selectedIds}
          activeItemId={activeItemId}
          unsavedCaptionIds={unsavedCaptionIds}
          imageRevisions={imageRevisions}
          onSelect={onSelect}
          onOpenPhoto={onOpenPhoto}
          onRenameItem={onRenameItem}
          onExtractKeyframes={onExtractKeyframes}
          onSplitScenes={onSplitScenes}
          onResampleFps={onResampleFps}
          onCaptionVideos={onCaptionVideos}
          onToggleExclude={onToggleExclude}
          onToggleExcludeItems={onToggleExcludeItems}
          onTransformImage={onTransformImage}
          onAutotagItems={onAutotagItems}
          onAutoCropItems={onAutoCropItems}
          onUpscaleItems={onUpscaleItems}
          onExportDataset={onExportDataset}
          onDeleteItems={onDeleteItems}
          onSelectAll={onSelectAll}
          onClearSelection={onClearSelection}
          onSetSelection={onSetSelection}
          keyboardEnabled={keyboardEnabled}
          onRefresh={onRefresh}
          onSwitchToBuckets={onSwitchToBuckets}
          onPickFiles={onPickFiles}
          onPickFolder={onPickFolder}
          importing={importing}
          hasActiveFilters={hasActiveFilters}
          onClearFilters={onClearFilters}
          tileSize={tileSize}
          onTileSizeChange={onTileSizeChange}
          displayMode={displayMode}
          aspectMode={aspectMode}
        />
      ) : (
        <ScrollArea className="h-full">
          <div className="mx-auto w-full max-w-6xl p-4 sm:p-6">
            <Suspense fallback={<DatasetHealthSkeleton />}>
              {activeDataset?.modality === "video" ? (
                <VideoHealthView
                  activeDataset={activeDataset}
                  distribution={buckets}
                  analytics={analytics}
                  itemsById={allItemsById}
                  onTrainDataset={onTrainDataset}
                  onOpenData={onOpenData}
                  onPlayVideo={(item) => onOpenPhoto(item, "view")}
                  onOpenVideoSplit={() => onSplitScenes?.([])}
                  onOpenVideoFps={() => onResampleFps?.([])}
                  onOpenVideoCaption={() => onCaptionVideos?.([])}
                  onCleanVlmFiller={onCleanVlmFiller}
                  onFilterGallery={onFilterGallery}
                />
              ) : (
                <BucketVisualizer
                  activeDataset={activeDataset}
                  distribution={buckets}
                  analytics={analytics}
                  itemsById={allItemsById}
                  onOpenData={onOpenData}
                  onOpenPhotoView={(item) => onOpenPhoto(item, "view")}
                  onOpenPhotoCrop={(item) => onOpenPhoto(item, "crop")}
                  onUpscalePhoto={(itemId) => onUpscaleItems([itemId])}
                  onOpenAutotag={() => onAutotagItems([])}
                  onOpenDuplicates={onOpenDuplicates}
                  onOpenUpscaleLowRes={onOpenUpscaleLowRes}
                  onOpenAutoCrop={onOpenAutoCrop}
                  onCleanVlmFiller={onCleanVlmFiller}
                  onFilterGallery={onFilterGallery}
                />
              )}
            </Suspense>
          </div>
        </ScrollArea>
      )}
    </div>
  );
}
