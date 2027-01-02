import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { CompareViewMode } from "@/features/dataset/compare/ImageCompareCanvas";
import type { LoupeMagnification } from "@/features/dataset/compare/ImageCompareLoupe";
import { PhotoConfirmDialogs } from "@/features/dataset/photo-detail/PhotoConfirmDialogs";
import { PhotoDetailTopBar } from "@/features/dataset/photo-detail/PhotoDetailTopBar";
import { PhotoMetadataInspector } from "@/features/dataset/photo-detail/PhotoMetadataInspector";
import { PhotoStageSection } from "@/features/dataset/photo-detail/PhotoStageSection";
import {
  appendTagToCaption,
  countWords,
  parseTags,
  removeTagFromCaption,
} from "@/features/dataset/photo-detail/photoCaptionUtils";
import { useActiveUpscalePreview } from "@/features/dataset/photo-detail/useActiveUpscalePreview";
import { useItemVariants } from "@/features/dataset/upscale/useItemVariants";
import { usePhotoCrop } from "@/features/dataset/photo-detail/usePhotoCrop";
import { usePhotoDetailShortcuts } from "@/features/dataset/photo-detail/usePhotoDetailShortcuts";
import { usePhotoViewport } from "@/features/dataset/photo-detail/usePhotoViewport";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import {
  api,
  type CropBox,
  type DatasetItem,
  type DatasetSummary,
  type ImageTransformRequest,
  resolveApiUrl,
  type TagFrequency,
} from "@/lib/api";
import type { DatasetViewMode } from "@/lib/app/router";
import { useSyncedResizablePanel } from "@/lib/app/workspace-layout";
import { getErrorMessage } from "@/lib/utils";

interface PhotoDetailViewProps {
  dataset: DatasetSummary;
  item: DatasetItem;
  items: DatasetItem[];
  datasetTags: TagFrequency[];
  imageRevision: number;
  imageRevisions?: Record<string, number>;
  isActiveTab: boolean;
  isExternalModalOpen?: boolean;
  initialToolMode?: "view" | "crop";
  returnView?: DatasetViewMode;
  onBack: () => void;
  onSelectPhoto: (itemId: string) => void;
  onSaveCaption: (itemId: string, caption: string) => Promise<boolean>;
  onRenameItem?: (itemId: string, filename: string) => Promise<boolean>;
  onRequestRename?: (item: DatasetItem) => void;
  onToggleIncludeTrigger: (itemId: string, includeTrigger: boolean) => Promise<void>;
  onSaveCrop: (itemId: string, crop: CropBox | null) => Promise<void>;
  onTransformImage: (itemId: string, req: ImageTransformRequest) => Promise<void>;
  onItemUpdated?: (item: DatasetItem) => void;
  onToggleExclude: (item: DatasetItem) => Promise<void>;
  onDeletePhoto: (itemId: string) => Promise<void>;
  onOpenAutotagSingle: (itemId: string) => void;
  onOpenAutoCropSingle?: (itemId: string) => void;
  onOpenUpscaleSingle?: (itemId: string) => void;
}

export function PhotoDetailView({
  dataset,
  item,
  items,
  datasetTags,
  imageRevision,
  imageRevisions,
  isActiveTab,
  isExternalModalOpen = false,
  initialToolMode = "view",
  returnView = "gallery",
  onBack,
  onSelectPhoto,
  onSaveCaption,
  onRenameItem,
  onRequestRename,
  onToggleIncludeTrigger,
  onSaveCrop,
  onTransformImage,
  onItemUpdated,
  onToggleExclude,
  onDeletePhoto,
  onOpenAutotagSingle,
  onOpenAutoCropSingle,
  onOpenUpscaleSingle,
}: PhotoDetailViewProps) {
  const isLgUp = useMediaQuery("(min-width: 1024px)", true);
  const [inspectorSheetOpen, setInspectorSheetOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [confirmApplyCropOpen, setConfirmApplyCropOpen] = useState(false);
  const [pendingNavAction, setPendingNavAction] = useState<(() => void) | null>(null);

  const rightPanel = useSyncedResizablePanel({
    side: "right",
    isActive: isActiveTab,
    enabled: isLgUp,
  });

  const [toolMode, setToolMode] = useState<"view" | "crop" | "compare">(initialToolMode);
  const [compareMode, setCompareMode] = useState<CompareViewMode>("slider");
  const [loupeEnabled, setLoupeEnabled] = useState(false);
  const [loupeZoom, setLoupeZoom] = useState<LoupeMagnification>(4);
  const [showCropOverlay, setShowCropOverlay] = useState(true);
  const [showFilmstrip, setShowFilmstrip] = useState(true);

  const activePreview = useActiveUpscalePreview({
    datasetId: dataset.id,
    itemId: item.id,
    isActiveTab,
    isExternalModalOpen,
  });

  const completedPreviewVariantKey = useMemo(() => {
    const candidates = activePreview?.candidates ?? [];
    return candidates
      .filter((c) => c.status === "completed")
      .map((c) => c.variant_id ?? c.model)
      .join(",");
  }, [activePreview?.candidates]);

  const lastSyncedPreviewRef = useRef<{ itemId: string; key: string }>({
    itemId: item.id,
    key: "",
  });
  useEffect(() => {
    if (lastSyncedPreviewRef.current.itemId !== item.id) {
      lastSyncedPreviewRef.current = { itemId: item.id, key: completedPreviewVariantKey };
      return;
    }
    if (
      !completedPreviewVariantKey ||
      completedPreviewVariantKey === lastSyncedPreviewRef.current.key
    ) {
      return;
    }
    lastSyncedPreviewRef.current = { itemId: item.id, key: completedPreviewVariantKey };
    let active = true;
    void api
      .getItem(dataset.id, item.id)
      .then((fresh) => {
        if (active) onItemUpdated?.(fresh);
      })
      .catch(() => {
        // ignore transient refresh errors
      });
    return () => {
      active = false;
    };
  }, [completedPreviewVariantKey, dataset.id, item.id, onItemUpdated]);

  const canCompareOriginal = Boolean(
    (item.has_original_backup && item.original_url) || (item.variant_count ?? 0) > 0,
  );
  const effectiveToolMode: "view" | "crop" | "compare" =
    toolMode === "compare" && !canCompareOriginal ? "view" : toolMode;

  const variants = useItemVariants({
    enabled:
      canCompareOriginal && (effectiveToolMode === "compare" || (item.variant_count ?? 0) > 0),
    datasetId: dataset.id,
    itemId: item.id,
    imageRevision,
    refreshKey: `${completedPreviewVariantKey}:${isExternalModalOpen ? 1 : 0}`,
  });

  const itemSyncKey = `${item.id}:${item.width}x${item.height}:${JSON.stringify(item.crop ?? null)}`;

  const viewport = usePhotoViewport({
    itemSyncKey,
    imageWidth: item.width,
    imageHeight: item.height,
    toolMode: effectiveToolMode,
    showFilmstrip,
  });

  const cropState = usePhotoCrop({
    itemSyncKey,
    itemId: item.id,
    imageWidth: item.width,
    imageHeight: item.height,
    initialCrop: item.crop,
    onSaveCrop,
    onSavedCloseToView: () => setToolMode("view"),
  });

  const [captionDraft, setCaptionDraft] = useState(item.caption);
  const [newTagInput, setNewTagInput] = useState("");
  const [savingCaption, setSavingCaption] = useState(false);
  const [transforming, setTransforming] = useState(false);

  // Track prop changes without calling setState in useEffect
  const captionSyncKey = `${item.id}:${item.caption}`;
  const [prevCaptionSyncKey, setPrevCaptionSyncKey] = useState(captionSyncKey);
  if (captionSyncKey !== prevCaptionSyncKey) {
    setPrevCaptionSyncKey(captionSyncKey);
    setCaptionDraft(item.caption);
  }

  const currentIndex = useMemo(() => items.findIndex((it) => it.id === item.id), [items, item.id]);
  const prevItem = currentIndex > 0 ? items[currentIndex - 1] : null;
  const nextItem =
    currentIndex !== -1 && currentIndex < items.length - 1 ? items[currentIndex + 1] : null;

  const isCaptionDirty = captionDraft !== item.caption;

  const saveCaptionIfDirty = useCallback(async (): Promise<boolean> => {
    if (!isCaptionDirty) return true;
    if (savingCaption) return false;
    setSavingCaption(true);
    try {
      return await onSaveCaption(item.id, captionDraft);
    } finally {
      setSavingCaption(false);
    }
  }, [captionDraft, isCaptionDirty, item.id, onSaveCaption, savingCaption]);

  const handleSaveCaption = useCallback(async () => {
    await saveCaptionIfDirty();
  }, [saveCaptionIfDirty]);

  const handleSaveAndNext = useCallback(async () => {
    if (!(await saveCaptionIfDirty())) return;
    if (nextItem) onSelectPhoto(nextItem.id);
  }, [nextItem, onSelectPhoto, saveCaptionIfDirty]);

  const guardNavigation = useCallback(
    (action: () => void) => {
      if (isCaptionDirty) {
        setPendingNavAction(() => action);
        return;
      }
      action();
    },
    [isCaptionDirty],
  );

  const guardedBack = useCallback(() => guardNavigation(onBack), [guardNavigation, onBack]);
  const guardedSelectPhoto = useCallback(
    (id: string) => guardNavigation(() => onSelectPhoto(id)),
    [guardNavigation, onSelectPhoto],
  );

  const handleSaveAndContinueNav = useCallback(async () => {
    const action = pendingNavAction;
    if (!action || !(await saveCaptionIfDirty())) return;
    setPendingNavAction(null);
    action();
  }, [pendingNavAction, saveCaptionIfDirty]);

  const runTransform = useCallback(
    async (req: ImageTransformRequest) => {
      if (transforming) return;
      setTransforming(true);
      try {
        await onTransformImage(item.id, req);
        if (req.operation === "apply_crop") {
          setToolMode("view");
        }
      } finally {
        setTransforming(false);
      }
    },
    [item.id, onTransformImage, transforming],
  );

  usePhotoDetailShortcuts({
    isActiveTab,
    isModalOpen:
      confirmDeleteOpen || confirmApplyCropOpen || Boolean(pendingNavAction) || isExternalModalOpen,
    toolMode: effectiveToolMode,
    cropOrientation: cropState.cropOrientation,
    item,
    prevItemId: prevItem?.id ?? null,
    nextItemId: nextItem?.id ?? null,
    onSaveCaption: handleSaveCaption,
    onSaveAndNext: handleSaveAndNext,
    onSelectPhoto: guardedSelectPhoto,
    onBack: guardedBack,
    onToggleToolMode: () => setToolMode((m) => (m === "view" ? "crop" : "view")),
    onExitCropMode: () => setToolMode("view"),
    onOpenDeleteConfirm: () => setConfirmDeleteOpen(true),
    onRequestRename: onRequestRename ? () => onRequestRename(item) : undefined,
    onChangeOrientation: cropState.handleOrientationChange,
    onToggleExclude,
    onRunTransform: runTransform,
    onResetZoom: viewport.resetZoom,
    onAdjustZoom: viewport.adjustZoom,
  });

  const imageUrl = useMemo(() => {
    const base = resolveApiUrl(item.image_url);
    return imageRevision > 0 ? `${base}?v=${imageRevision}` : base;
  }, [item.image_url, imageRevision]);

  const originalImageUrl = useMemo(() => {
    if (!item.original_url) return null;
    const base = resolveApiUrl(item.original_url);
    return imageRevision > 0 ? `${base}?v=${imageRevision}` : base;
  }, [item.original_url, imageRevision]);

  const draftTags = useMemo(() => parseTags(captionDraft), [captionDraft]);
  const draftTagSet = useMemo(() => new Set(draftTags.map((t) => t.toLowerCase())), [draftTags]);

  const suggestedTags = useMemo(
    () => datasetTags.filter((t) => !draftTagSet.has(t.tag.toLowerCase())).slice(0, 14),
    [datasetTags, draftTagSet],
  );

  const wordCount = useMemo(() => countWords(captionDraft), [captionDraft]);
  const includeTrigger = item.include_trigger ?? true;

  const cropPxW = Math.round(item.width * cropState.crop.width);
  const cropPxH = Math.round(item.height * cropState.crop.height);

  const stageSection = (
    <PhotoStageSection
      item={item}
      items={items}
      prevItemId={prevItem?.id ?? null}
      nextItemId={nextItem?.id ?? null}
      imageUrl={imageUrl}
      originalImageUrl={originalImageUrl}
      imageRevisions={imageRevisions}
      toolMode={effectiveToolMode}
      canCompareOriginal={canCompareOriginal}
      variantsData={variants.variantsData}
      variantsRevision={variants.variantsRevision}
      busyVariantId={variants.busyVariantId}
      onActivateVariant={(variantId) => {
        void variants
          .activateVariant(variantId)
          .then((updated) => onItemUpdated?.(updated))
          .catch((err) => toast.error(getErrorMessage(err, "Failed to switch image variant")));
      }}
      onActivateOriginal={() => {
        void variants
          .activateOriginal()
          .then((updated) => onItemUpdated?.(updated))
          .catch((err) => toast.error(getErrorMessage(err, "Failed to switch image variant")));
      }}
      compareMode={compareMode}
      loupeEnabled={loupeEnabled}
      loupeZoom={loupeZoom}
      showCropOverlay={showCropOverlay}
      showFilmstrip={showFilmstrip}
      zoom={viewport.zoom}
      pan={viewport.pan}
      transforming={transforming}
      activePreview={activePreview}
      captionDraft={captionDraft}
      stageViewportRef={viewport.stageViewportRef}
      stageTransformRef={viewport.stageTransformRef}
      cropStageRef={cropState.cropStageRef}
      fittedDimensions={viewport.fittedDimensions}
      isPanning={viewport.isPanning}
      crop={cropState.crop}
      cropPxW={cropPxW}
      cropPxH={cropPxH}
      activeAspectFamilyId={cropState.parsedCropAspect.family.id}
      cropOrientation={cropState.cropOrientation}
      cropScale={cropState.cropScale}
      savingCrop={cropState.savingCrop}
      onToolModeChange={setToolMode}
      onCompareModeChange={setCompareMode}
      onToggleLoupe={() => setLoupeEnabled((v) => !v)}
      onLoupeZoomChange={setLoupeZoom}
      onShowCropOverlayChange={setShowCropOverlay}
      onToggleCropOverlay={() => setShowCropOverlay((v) => !v)}
      onToggleFilmstrip={() => setShowFilmstrip((v) => !v)}
      onAdjustZoom={viewport.adjustZoom}
      onSetZoom={viewport.setZoom}
      onSetPan={viewport.setPan}
      onZoomInStep={viewport.zoomInStep}
      onResetZoom={viewport.resetZoom}
      onStageWheel={viewport.onStageWheel}
      onStagePointerDown={viewport.onStagePointerDown}
      onStagePointerMove={viewport.onStagePointerMove}
      onStagePointerUp={viewport.onStagePointerUp}
      onStageDoubleClick={viewport.onStageDoubleClick}
      onSelectPhoto={guardedSelectPhoto}
      onRunTransform={runTransform}
      onOpenAutotagSingle={onOpenAutotagSingle}
      onOpenAutoCropSingle={onOpenAutoCropSingle}
      onOpenUpscaleSingle={onOpenUpscaleSingle}
      onToggleExclude={onToggleExclude}
      onRequestDelete={() => setConfirmDeleteOpen(true)}
      onSelectAspectFamily={(family) => cropState.applyAspectFamily(family)}
      onChangeOrientation={cropState.handleOrientationChange}
      onCenterCrop={cropState.handleCenterCrop}
      onFullCrop={cropState.handleFullCrop}
      onCropScaleChange={cropState.handleCropScaleChange}
      onStartCropMove={cropState.startCropMove}
      onStartCropResize={cropState.startCropResize}
      onCropPointerMove={cropState.onCropPointerMove}
      onCropPointerUp={cropState.onCropPointerUp}
      onClearCropFrame={cropState.handleClearCropFrame}
      onRequestApplyCrop={() => setConfirmApplyCropOpen(true)}
      onSaveCropFrame={cropState.handleSaveCropFrame}
    />
  );

  const metadataInspectorContent = (
    <PhotoMetadataInspector
      item={item}
      triggerWord={dataset.trigger_word}
      captionDraft={captionDraft}
      wordCount={wordCount}
      isCaptionDirty={isCaptionDirty}
      savingCaption={savingCaption}
      hasNextItem={Boolean(nextItem)}
      includeTrigger={includeTrigger}
      newTagInput={newTagInput}
      draftTags={draftTags}
      suggestedTags={suggestedTags}
      onCaptionDraftChange={setCaptionDraft}
      onSaveCaption={handleSaveCaption}
      onSaveAndNext={handleSaveAndNext}
      onRevertCaption={() => setCaptionDraft(item.caption)}
      onToggleIncludeTrigger={(next) => void onToggleIncludeTrigger(item.id, next)}
      onNewTagInputChange={setNewTagInput}
      onAppendTag={(tag) => setCaptionDraft((prev) => appendTagToCaption(prev, tag, draftTagSet))}
      onRemoveTag={(tag) => setCaptionDraft(removeTagFromCaption(draftTags, tag))}
    />
  );

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-background">
      <PhotoDetailTopBar
        item={item}
        currentIndex={currentIndex}
        totalItems={items.length}
        prevItemId={prevItem?.id ?? null}
        nextItemId={nextItem?.id ?? null}
        isInspectorOpen={isLgUp ? rightPanel.isOpen : inspectorSheetOpen}
        returnView={returnView}
        onBack={guardedBack}
        onSelectPhoto={guardedSelectPhoto}
        onRenameItem={onRenameItem ? (filename) => onRenameItem(item.id, filename) : undefined}
        onOpenAutoCropSingle={onOpenAutoCropSingle}
        onOpenUpscaleSingle={onOpenUpscaleSingle}
        onOpenAutotagSingle={onOpenAutotagSingle}
        onToggleExclude={onToggleExclude}
        onRequestDelete={() => setConfirmDeleteOpen(true)}
        onToggleInspector={() => {
          if (isLgUp) rightPanel.toggle();
          else setInspectorSheetOpen((v) => !v);
        }}
      />

      {isLgUp ? (
        <ResizablePanelGroup orientation="horizontal" className="min-h-0 flex-1">
          <ResizablePanel id="photo-stage" minSize="40%" className="min-h-0 overflow-hidden">
            {stageSection}
          </ResizablePanel>
          <ResizableHandle withHandle />
          <ResizablePanel
            id="photo-right-inspector"
            panelRef={rightPanel.panelRef}
            defaultSize={rightPanel.defaultSize}
            minSize={rightPanel.minSize}
            maxSize={rightPanel.maxSize}
            collapsedSize={0}
            collapsible
            groupResizeBehavior="preserve-pixel-size"
            onResize={rightPanel.onResize}
            className="min-h-0 overflow-hidden"
          >
            {metadataInspectorContent}
          </ResizablePanel>
        </ResizablePanelGroup>
      ) : (
        stageSection
      )}

      {!isLgUp && (
        <Sheet open={inspectorSheetOpen} onOpenChange={setInspectorSheetOpen}>
          <SheetContent side="right" className="w-88 gap-0 p-0 sm:max-w-sm" showCloseButton={false}>
            <SheetHeader className="sr-only">
              <SheetTitle>Photo Details</SheetTitle>
            </SheetHeader>
            {metadataInspectorContent}
          </SheetContent>
        </Sheet>
      )}

      <PhotoConfirmDialogs
        filename={item.filename}
        datasetName={dataset.name}
        cropPxW={cropPxW}
        cropPxH={cropPxH}
        confirmApplyCropOpen={confirmApplyCropOpen}
        confirmDeleteOpen={confirmDeleteOpen}
        unsavedCaptionOpen={Boolean(pendingNavAction)}
        savingCaption={savingCaption}
        onConfirmApplyCropOpenChange={setConfirmApplyCropOpen}
        onConfirmDeleteOpenChange={setConfirmDeleteOpen}
        onCancelUnsavedNav={() => setPendingNavAction(null)}
        onDiscardUnsavedNav={() => {
          const action = pendingNavAction;
          setPendingNavAction(null);
          action?.();
        }}
        onSaveAndContinueNav={() => void handleSaveAndContinueNav()}
        onConfirmApplyCrop={() => {
          setConfirmApplyCropOpen(false);
          void runTransform({ operation: "apply_crop", crop: cropState.crop });
        }}
        onConfirmDelete={() => {
          setConfirmDeleteOpen(false);
          void onDeletePhoto(item.id);
        }}
      />
    </div>
  );
}
