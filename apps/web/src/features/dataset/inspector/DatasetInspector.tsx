import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type {
  BatchPreviewSample,
  BatchUndoStatus,
  DatasetItem,
  TagFrequency,
  TagFrequencyMode,
} from "@/lib/api";
import { InspectorBatchTab } from "./InspectorBatchTab";
import { InspectorItemTab } from "./InspectorItemTab";
import { InspectorTagsTab } from "./InspectorTagsTab";
import { escapeRegexLiteral } from "./inspectorUtils";
import { useInspectorBatchState } from "./useInspectorBatchState";

export type InspectorTab = "item" | "batch" | "tags";

interface DatasetInspectorProps {
  modality?: "image" | "video";
  inspectorTab: InspectorTab;
  onInspectorTabChange: (tab: InspectorTab) => void;
  activeItem: DatasetItem | null;
  imageRevision: number;
  captionDraft?: string;
  unsavedDraftCount?: number;
  onCaptionDraftChange: (itemId: string, nextCaption: string, savedCaption: string) => void;
  onRevertCaptionDraft: (itemId: string) => void;
  totalItemsCount: number;
  selectedCount: number;
  defaultTriggerWord: string;
  tags: TagFrequency[];
  tagMode: TagFrequencyMode;
  onTagModeChange: (mode: TagFrequencyMode) => void;
  activeTagFilter: string | null;
  onToggleTagFilter: (tag: string | null) => void;
  undoStatus: BatchUndoStatus;
  onUndoBatch: () => Promise<void>;
  onOpenPhoto: (itemId: string, mode?: "view" | "crop") => void;
  onUpscaleItem?: (itemId: string) => void;
  onToggleExclude: (item: DatasetItem) => Promise<void>;
  onRevertOriginal: (itemId: string) => Promise<void>;
  onSaveCaption: (itemId: string, caption: string) => Promise<boolean | void>;
  onRenameItem: (itemId: string, filename: string) => Promise<boolean>;
  onToggleIncludeTrigger: (itemId: string, includeTrigger: boolean) => Promise<void>;
  onSaveVideoTrim: (itemId: string, startSec: number, endSec: number) => Promise<void>;
  onResetVideoTrim: (itemId: string) => Promise<void>;
  onApplyVideoTrim: (itemId: string, startSec: number, endSec: number) => Promise<void>;
  onRevertVideoOriginal: (itemId: string) => Promise<void>;
  onExtractKeyframes: (item: DatasetItem) => void;
  onBatchIncludeTrigger: (includeTrigger: boolean) => Promise<void>;
  onBatchTrigger: (
    action: "prepend" | "append" | "remove",
    triggerWord: string,
    separator: string,
  ) => Promise<void>;
  onBatchReplace: (
    find: string,
    replace: string,
    opts: { caseSensitive: boolean; useRegex: boolean; dryRun?: boolean },
  ) => Promise<{ matched_count: number; preview_samples: BatchPreviewSample[] } | undefined>;
  onBatchClean: (opts: {
    useDefaultBlacklist: boolean;
    customPhrases: string[];
    deduplicateTags: boolean;
    dryRun?: boolean;
  }) => Promise<{ matched_count: number; preview_samples: BatchPreviewSample[] } | undefined>;
}

export function DatasetInspector({
  modality = "image",
  inspectorTab,
  onInspectorTabChange,
  activeItem,
  imageRevision,
  captionDraft,
  unsavedDraftCount = 0,
  onCaptionDraftChange,
  onRevertCaptionDraft,
  totalItemsCount,
  selectedCount,
  defaultTriggerWord,
  tags,
  tagMode,
  onTagModeChange,
  activeTagFilter,
  onToggleTagFilter,
  undoStatus,
  onUndoBatch,
  onOpenPhoto,
  onUpscaleItem,
  onToggleExclude,
  onRevertOriginal,
  onSaveCaption,
  onRenameItem,
  onToggleIncludeTrigger,
  onSaveVideoTrim,
  onResetVideoTrim,
  onApplyVideoTrim,
  onRevertVideoOriginal,
  onExtractKeyframes,
  onBatchIncludeTrigger,
  onBatchTrigger,
  onBatchReplace,
  onBatchClean,
}: DatasetInspectorProps) {
  const batch = useInspectorBatchState({
    onBatchReplace,
    onBatchClean,
  });

  const handleRemoveTagEverywhere = async (tagText: string): Promise<boolean> => {
    const escaped = escapeRegexLiteral(tagText);
    const res = await onBatchReplace(escaped, "", {
      caseSensitive: false,
      useRegex: true,
      dryRun: false,
    });
    if (!res) return false;
    if (activeTagFilter === tagText) {
      onToggleTagFilter(null);
    }
    return true;
  };

  const handleSendTagToReplace = (tagText: string) => {
    batch.prefillFindTerm(tagText);
    onInspectorTabChange("batch");
  };

  return (
    <aside aria-label="Dataset inspector" className="flex h-full min-h-0 flex-1 flex-col">
      <Tabs
        value={inspectorTab}
        onValueChange={(v) => onInspectorTabChange(v as InspectorTab)}
        className="flex h-full min-h-0 flex-1 flex-col gap-0"
      >
        <div className="flex h-11 shrink-0 items-center border-b border-border bg-background/60 px-1.5">
          <TabsList
            variant="line"
            aria-label="Dataset inspector sections"
            className="grid h-full min-w-0 flex-1 grid-cols-3 rounded-none border-0 p-0"
          >
            <TabsTrigger
              value="item"
              className="h-full min-w-0 gap-1 rounded-none px-1.5 text-xs group-data-horizontal/tabs:after:bottom-0"
            >
              <span className="truncate">Inspector</span>
              {unsavedDraftCount > 0 && (
                <span
                  className="size-1.5 shrink-0 rounded-full bg-amber-500"
                  title={`${unsavedDraftCount} unsaved caption draft${unsavedDraftCount === 1 ? "" : "s"}`}
                  aria-label={`${unsavedDraftCount} unsaved caption draft${unsavedDraftCount === 1 ? "" : "s"}`}
                />
              )}
            </TabsTrigger>
            <TabsTrigger
              value="batch"
              className="h-full min-w-0 gap-1 rounded-none px-1.5 text-xs group-data-horizontal/tabs:after:bottom-0"
            >
              <span className="truncate">Batch</span>
              {selectedCount > 0 && (
                <Badge
                  variant="secondary"
                  className="h-4 shrink-0 bg-primary/15 px-1 text-[10px] tabular-nums text-primary"
                >
                  {selectedCount}
                </Badge>
              )}
            </TabsTrigger>
            <TabsTrigger
              value="tags"
              className="h-full min-w-0 gap-1 rounded-none px-1.5 text-xs group-data-horizontal/tabs:after:bottom-0"
            >
              <span className="truncate">Tags</span>
              {tags.length > 0 && (
                <Badge variant="secondary" className="h-4 shrink-0 px-1 text-[10px] tabular-nums">
                  {tags.length}
                </Badge>
              )}
            </TabsTrigger>
          </TabsList>
        </div>

        <ScrollArea className="min-h-0 flex-1">
          <div className="min-w-0 p-3.5">
            <TabsContent value="item">
              <InspectorItemTab
                activeItem={activeItem}
                triggerWord={defaultTriggerWord}
                imageRevision={imageRevision}
                captionDraft={captionDraft}
                onCaptionDraftChange={onCaptionDraftChange}
                onRevertCaptionDraft={onRevertCaptionDraft}
                onOpenPhoto={onOpenPhoto}
                onUpscaleItem={onUpscaleItem}
                onToggleExclude={onToggleExclude}
                onRevertOriginal={onRevertOriginal}
                onSaveCaption={onSaveCaption}
                onRenameItem={onRenameItem}
                onToggleIncludeTrigger={onToggleIncludeTrigger}
                onSaveVideoTrim={onSaveVideoTrim}
                onResetVideoTrim={onResetVideoTrim}
                onApplyVideoTrim={onApplyVideoTrim}
                onRevertVideoOriginal={onRevertVideoOriginal}
                onExtractKeyframes={onExtractKeyframes}
              />
            </TabsContent>

            <TabsContent value="batch">
              <InspectorBatchTab
                modality={modality}
                selectedCount={selectedCount}
                totalItemsCount={totalItemsCount}
                defaultTriggerWord={defaultTriggerWord}
                undoStatus={undoStatus}
                onUndoBatch={onUndoBatch}
                onBatchIncludeTrigger={onBatchIncludeTrigger}
                onBatchTrigger={onBatchTrigger}
                batch={batch}
              />
            </TabsContent>

            <TabsContent value="tags">
              <InspectorTagsTab
                tags={tags}
                tagMode={tagMode}
                onTagModeChange={onTagModeChange}
                activeTagFilter={activeTagFilter}
                onToggleTagFilter={onToggleTagFilter}
                onSendTagToReplace={handleSendTagToReplace}
                onRemoveTagEverywhere={handleRemoveTagEverywhere}
              />
            </TabsContent>
          </div>
        </ScrollArea>
      </Tabs>
    </aside>
  );
}
