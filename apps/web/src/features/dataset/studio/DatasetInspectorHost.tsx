import { DatasetInspector, type InspectorTab } from "@/features/dataset/inspector/DatasetInspector";
import type {
  BatchUndoStatus,
  DatasetItem,
  DatasetSummary,
  TagFrequency,
  TagFrequencyMode,
} from "@/lib/api";
import type { useDatasetMutations } from "./useDatasetMutations";

interface DatasetInspectorHostProps {
  dataset: DatasetSummary;
  inspectorTab: InspectorTab;
  onInspectorTabChange: (tab: InspectorTab) => void;
  activeItem: DatasetItem | null;
  imageRevisions: Record<string, number>;
  captionDraft?: string;
  unsavedDraftCount?: number;
  onCaptionDraftChange: (itemId: string, nextCaption: string, savedCaption: string) => void;
  onRevertCaptionDraft: (itemId: string) => void;
  selectedCount: number;
  tags: TagFrequency[];
  tagMode: TagFrequencyMode;
  onTagModeChange: (mode: TagFrequencyMode) => void;
  activeTagFilter: string | null;
  onToggleTagFilter: (tag: string | null) => void;
  undoStatus: BatchUndoStatus;
  mutations: ReturnType<typeof useDatasetMutations>;
  onOpenPhoto: (itemId: string, mode?: "view" | "crop") => void;
  onUpscaleItem: (itemId: string) => void;
  onExtractKeyframes: (item: DatasetItem) => void;
}

export function DatasetInspectorHost({
  dataset,
  inspectorTab,
  onInspectorTabChange,
  activeItem,
  imageRevisions,
  captionDraft,
  unsavedDraftCount = 0,
  onCaptionDraftChange,
  onRevertCaptionDraft,
  selectedCount,
  tags,
  tagMode,
  onTagModeChange,
  activeTagFilter,
  onToggleTagFilter,
  undoStatus,
  mutations,
  onOpenPhoto,
  onUpscaleItem,
  onExtractKeyframes,
}: DatasetInspectorHostProps) {
  return (
    <DatasetInspector
      modality={dataset.modality}
      inspectorTab={inspectorTab}
      onInspectorTabChange={onInspectorTabChange}
      activeItem={activeItem}
      imageRevision={activeItem ? (imageRevisions[activeItem.id] ?? 0) : 0}
      captionDraft={captionDraft}
      unsavedDraftCount={unsavedDraftCount}
      onCaptionDraftChange={onCaptionDraftChange}
      onRevertCaptionDraft={onRevertCaptionDraft}
      totalItemsCount={dataset.item_count}
      selectedCount={selectedCount}
      defaultTriggerWord={dataset.trigger_word}
      tags={tags}
      tagMode={tagMode}
      onTagModeChange={onTagModeChange}
      activeTagFilter={activeTagFilter}
      onToggleTagFilter={onToggleTagFilter}
      undoStatus={undoStatus}
      onUndoBatch={mutations.handleUndoBatch}
      onOpenPhoto={onOpenPhoto}
      onUpscaleItem={onUpscaleItem}
      onToggleExclude={mutations.handleToggleExclude}
      onRevertOriginal={(id) =>
        mutations.handleTransformImage(id, { operation: "revert_original" })
      }
      onSaveCaption={mutations.handleSaveItemCaption}
      onRenameItem={mutations.handleRenameItem}
      onToggleIncludeTrigger={mutations.handleToggleIncludeTrigger}
      onSaveVideoTrim={mutations.handleSaveVideoTrim}
      onResetVideoTrim={mutations.handleResetVideoTrim}
      onApplyVideoTrim={mutations.handleApplyVideoTrim}
      onRevertVideoOriginal={mutations.handleRevertVideoOriginal}
      onExtractKeyframes={onExtractKeyframes}
      onBatchIncludeTrigger={mutations.handleBatchIncludeTrigger}
      onBatchTrigger={mutations.handleBatchTrigger}
      onBatchReplace={mutations.handleBatchReplace}
      onBatchClean={mutations.handleBatchClean}
    />
  );
}
