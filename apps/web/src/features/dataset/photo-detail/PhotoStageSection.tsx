import type { ComponentProps, RefObject } from "react";
import { useMemo, useState } from "react";
import { CompareControlsBar } from "@/features/dataset/compare/CompareControlsBar";
import {
  type CompareSource,
  type CompareViewMode,
  ImageCompareCanvas,
} from "@/features/dataset/compare/ImageCompareCanvas";
import type { LoupeMagnification } from "@/features/dataset/compare/ImageCompareLoupe";
import { PhotoCropCanvas } from "@/features/dataset/photo-detail/PhotoCropCanvas";
import { PhotoCropStrip } from "@/features/dataset/photo-detail/PhotoCropStrip";
import { PhotoStageContextMenu } from "@/features/dataset/photo-detail/PhotoStageContextMenu";
import { PhotoStageToolbar } from "@/features/dataset/photo-detail/PhotoStageToolbar";
import { PhotoVariantCompareBar } from "@/features/dataset/photo-detail/PhotoVariantCompareBar";
import { PhotoViewCanvas } from "@/features/dataset/photo-detail/PhotoViewCanvas";
import { PhotoFilmstrip } from "@/features/dataset/shared/PhotoFilmstrip";
import {
  type CropBox,
  type DatasetItem,
  type ImageTransformRequest,
  type ItemVariantsResponse,
  resolveApiUrl,
  type UpscalePreviewSessionStatus,
} from "@/lib/api";
import { formatFileSize } from "@/lib/format";

interface PhotoStageSectionProps {
  item: DatasetItem;
  items: DatasetItem[];
  prevItemId: string | null;
  nextItemId: string | null;
  imageUrl: string;
  originalImageUrl: string | null;
  imageRevisions?: Record<string, number>;
  toolMode: "view" | "crop" | "compare";
  canCompareOriginal: boolean;
  variantsData?: ItemVariantsResponse | null;
  busyVariantId?: string | null;
  onActivateVariant?: (variantId: string) => void;
  onActivateOriginal?: () => void;
  compareMode: CompareViewMode;
  loupeEnabled: boolean;
  loupeZoom: LoupeMagnification;
  showCropOverlay: boolean;
  showFilmstrip: boolean;
  zoom: number;
  pan: { x: number; y: number };
  transforming: boolean;
  activePreview: UpscalePreviewSessionStatus | null;
  captionDraft: string;
  stageViewportRef: RefObject<HTMLDivElement | null>;
  stageTransformRef: RefObject<HTMLDivElement | null>;
  cropStageRef: RefObject<HTMLDivElement | null>;
  fittedDimensions: { width: number; height: number } | null;
  isPanning: boolean;
  crop: CropBox;
  cropPxW: number;
  cropPxH: number;
  activeAspectFamilyId: string;
  cropOrientation: "landscape" | "portrait";
  cropScale: number;
  savingCrop: boolean;
  onToolModeChange: (mode: "view" | "crop" | "compare") => void;
  onCompareModeChange: (mode: CompareViewMode) => void;
  onToggleLoupe: () => void;
  onLoupeZoomChange: (zoom: LoupeMagnification) => void;
  onShowCropOverlayChange: (show: boolean) => void;
  onToggleCropOverlay: () => void;
  onToggleFilmstrip: () => void;
  onAdjustZoom: (delta: number) => void;
  onSetZoom: (zoom: number) => void;
  onSetPan: (pan: { x: number; y: number }) => void;
  onZoomInStep: () => void;
  onResetZoom: () => void;
  onStageWheel: ComponentProps<typeof PhotoViewCanvas>["onWheel"];
  onStagePointerDown: ComponentProps<typeof PhotoViewCanvas>["onPointerDown"];
  onStagePointerMove: ComponentProps<typeof PhotoViewCanvas>["onPointerMove"];
  onStagePointerUp: ComponentProps<typeof PhotoViewCanvas>["onPointerUp"];
  onStageDoubleClick: ComponentProps<typeof PhotoViewCanvas>["onDoubleClick"];
  onSelectPhoto: (itemId: string) => void;
  onRunTransform: (req: ImageTransformRequest) => Promise<void>;
  onOpenAutotagSingle: (itemId: string) => void;
  onOpenAutoCropSingle?: (itemId: string) => void;
  onOpenUpscaleSingle?: (itemId: string) => void;
  onToggleExclude: (item: DatasetItem) => Promise<void>;
  onRequestDelete: () => void;
  onSelectAspectFamily: ComponentProps<typeof PhotoCropStrip>["onSelectAspectFamily"];
  onChangeOrientation: ComponentProps<typeof PhotoCropStrip>["onChangeOrientation"];
  onCenterCrop: ComponentProps<typeof PhotoCropStrip>["onCenterCrop"];
  onFullCrop: ComponentProps<typeof PhotoCropStrip>["onFullCrop"];
  onCropScaleChange: ComponentProps<typeof PhotoCropStrip>["onCropScaleChange"];
  onStartCropMove: ComponentProps<typeof PhotoCropCanvas>["onStartCropMove"];
  onStartCropResize: ComponentProps<typeof PhotoCropCanvas>["onStartCropResize"];
  onCropPointerMove: ComponentProps<typeof PhotoCropCanvas>["onCropPointerMove"];
  onCropPointerUp: ComponentProps<typeof PhotoCropCanvas>["onCropPointerUp"];
  onClearCropFrame: ComponentProps<typeof PhotoCropCanvas>["onClearCropFrame"];
  onRequestApplyCrop: ComponentProps<typeof PhotoCropCanvas>["onRequestApplyCrop"];
  onSaveCropFrame: ComponentProps<typeof PhotoCropCanvas>["onSaveCropFrame"];
}

export function PhotoStageSection({
  item,
  items,
  prevItemId,
  nextItemId,
  imageUrl,
  originalImageUrl,
  imageRevisions,
  toolMode,
  canCompareOriginal,
  variantsData = null,
  busyVariantId = null,
  onActivateVariant,
  onActivateOriginal,
  compareMode,
  loupeEnabled,
  loupeZoom,
  showCropOverlay,
  showFilmstrip,
  zoom,
  pan,
  transforming,
  activePreview,
  captionDraft,
  stageViewportRef,
  stageTransformRef,
  cropStageRef,
  fittedDimensions,
  isPanning,
  crop,
  cropPxW,
  cropPxH,
  activeAspectFamilyId,
  cropOrientation,
  cropScale,
  savingCrop,
  onToolModeChange,
  onCompareModeChange,
  onToggleLoupe,
  onLoupeZoomChange,
  onShowCropOverlayChange,
  onToggleCropOverlay,
  onToggleFilmstrip,
  onAdjustZoom,
  onSetZoom,
  onSetPan,
  onZoomInStep,
  onResetZoom,
  onStageWheel,
  onStagePointerDown,
  onStagePointerMove,
  onStagePointerUp,
  onStageDoubleClick,
  onSelectPhoto,
  onRunTransform,
  onOpenAutotagSingle,
  onOpenAutoCropSingle,
  onOpenUpscaleSingle,
  onToggleExclude,
  onRequestDelete,
  onSelectAspectFamily,
  onChangeOrientation,
  onCenterCrop,
  onFullCrop,
  onCropScaleChange,
  onStartCropMove,
  onStartCropResize,
  onCropPointerMove,
  onCropPointerUp,
  onClearCropFrame,
  onRequestApplyCrop,
  onSaveCropFrame,
}: PhotoStageSectionProps) {
  const [leftCompareId, setLeftCompareId] = useState<string>("original");
  const [rightCompareId, setRightCompareId] = useState<string>("__default__");

  const variantSources = useMemo<CompareSource[]>(() => {
    const saved = variantsData?.variants ?? [];
    if (saved.length === 0 || !variantsData) return [];
    const list: CompareSource[] = [
      {
        id: "original",
        label: "Original",
        sublabel: `${variantsData.original_width}×${variantsData.original_height} · ${formatFileSize(variantsData.original_file_size)}`,
        url: resolveApiUrl(variantsData.original_url),
        width: variantsData.original_width,
        height: variantsData.original_height,
      },
    ];
    for (const v of saved) {
      list.push({
        id: v.id,
        label: `${v.model} · ${v.scale}×`,
        sublabel: `${v.width}×${v.height} · ${formatFileSize(v.file_size)}`,
        url: resolveApiUrl(v.image_url),
        width: v.width,
        height: v.height,
      });
    }
    return list;
  }, [variantsData]);

  const hasVariantCompare = variantSources.length > 1;
  const effectiveLeftSource = useMemo(() => {
    if (!hasVariantCompare) return null;
    return variantSources.find((s) => s.id === leftCompareId) ?? variantSources[0];
  }, [hasVariantCompare, leftCompareId, variantSources]);

  const effectiveRightSource = useMemo(() => {
    if (!hasVariantCompare) return null;
    if (rightCompareId !== "__default__") {
      const explicit = variantSources.find((s) => s.id === rightCompareId);
      if (explicit) return explicit;
    }
    const activeId = variantsData?.active_variant_id;
    if (activeId) {
      const activeSrc = variantSources.find((s) => s.id === activeId);
      if (activeSrc) return activeSrc;
    }
    return variantSources[1] ?? variantSources[0];
  }, [hasVariantCompare, rightCompareId, variantSources, variantsData?.active_variant_id]);

  return (
    <section className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-muted/20">
      <PhotoStageToolbar
        toolMode={toolMode}
        hasCrop={Boolean(item.crop)}
        hasOriginalBackup={canCompareOriginal}
        variantCount={item.variant_count ?? 0}
        showCropOverlay={showCropOverlay}
        showFilmstrip={showFilmstrip}
        hasMultipleItems={items.length > 1}
        zoom={zoom}
        transforming={transforming}
        activePreview={activePreview}
        onOpenUpscale={onOpenUpscaleSingle ? () => onOpenUpscaleSingle(item.id) : undefined}
        onToolModeChange={onToolModeChange}
        onRunTransform={onRunTransform}
        onToggleCropOverlay={onToggleCropOverlay}
        onAdjustZoom={onAdjustZoom}
        onZoomInStep={onZoomInStep}
        onResetZoom={onResetZoom}
        onToggleFilmstrip={onToggleFilmstrip}
      />

      {toolMode === "crop" && (
        <PhotoCropStrip
          activeAspectFamilyId={activeAspectFamilyId}
          cropOrientation={cropOrientation}
          cropScale={cropScale}
          onSelectAspectFamily={onSelectAspectFamily}
          onChangeOrientation={onChangeOrientation}
          onCenterCrop={onCenterCrop}
          onFullCrop={onFullCrop}
          onCropScaleChange={onCropScaleChange}
        />
      )}

      {toolMode === "compare" && canCompareOriginal && (
        <CompareControlsBar
          viewMode={compareMode}
          onViewModeChange={onCompareModeChange}
          loupeEnabled={loupeEnabled}
          onToggleLoupe={onToggleLoupe}
          loupeZoom={loupeZoom}
          onLoupeZoomChange={onLoupeZoomChange}
          zoom={zoom}
          onAdjustZoom={onAdjustZoom}
          onZoomInStep={onZoomInStep}
          onResetZoom={onResetZoom}
          leftSlot={
            hasVariantCompare && effectiveLeftSource && effectiveRightSource ? (
              <PhotoVariantCompareBar
                sourceOptions={variantSources}
                leftSource={effectiveLeftSource}
                rightSource={effectiveRightSource}
                activeVariantId={variantsData?.active_variant_id ?? item.active_variant_id ?? null}
                busyVariantId={busyVariantId}
                onSelectLeft={setLeftCompareId}
                onSelectRight={setRightCompareId}
                onSwap={() => {
                  const prevLeft = effectiveLeftSource.id;
                  setLeftCompareId(effectiveRightSource.id);
                  setRightCompareId(prevLeft);
                }}
                onActivateVariant={(id) => onActivateVariant?.(id)}
                onActivateOriginal={() => onActivateOriginal?.()}
              />
            ) : undefined
          }
        />
      )}

      <PhotoStageContextMenu
        item={item}
        toolMode={toolMode}
        showCropOverlay={showCropOverlay}
        zoom={zoom}
        pan={pan}
        transforming={transforming}
        captionDraft={captionDraft}
        onToggleToolMode={() => onToolModeChange(toolMode === "view" ? "crop" : "view")}
        onEnterCompareMode={canCompareOriginal ? () => onToolModeChange("compare") : undefined}
        onShowCropOverlayChange={onShowCropOverlayChange}
        onZoomInStep={onZoomInStep}
        onAdjustZoom={onAdjustZoom}
        onResetZoom={onResetZoom}
        onRunTransform={onRunTransform}
        onOpenAutoCropSingle={onOpenAutoCropSingle}
        onOpenUpscaleSingle={onOpenUpscaleSingle}
        onOpenAutotagSingle={onOpenAutotagSingle}
        onToggleExclude={onToggleExclude}
        onRequestDelete={onRequestDelete}
      >
        {toolMode === "view" ? (
          <PhotoViewCanvas
            stageViewportRef={stageViewportRef}
            stageTransformRef={stageTransformRef}
            fittedDimensions={fittedDimensions}
            imageUrl={imageUrl}
            item={item}
            zoom={zoom}
            isPanning={isPanning}
            showCropOverlay={showCropOverlay}
            prevItemId={prevItemId}
            nextItemId={nextItemId}
            onSelectPhoto={onSelectPhoto}
            onWheel={onStageWheel}
            onPointerDown={onStagePointerDown}
            onPointerMove={onStagePointerMove}
            onPointerUp={onStagePointerUp}
            onDoubleClick={onStageDoubleClick}
          />
        ) : toolMode === "compare" ? (
          effectiveLeftSource && effectiveRightSource ? (
            <ImageCompareCanvas
              left={effectiveLeftSource}
              right={effectiveRightSource}
              viewMode={compareMode}
              loupeEnabled={loupeEnabled}
              loupeZoom={loupeZoom}
              zoom={zoom}
              pan={pan}
              onAdjustZoom={onAdjustZoom}
              onSetZoom={onSetZoom}
              onPanChange={onSetPan}
              onResetZoom={onResetZoom}
            />
          ) : originalImageUrl ? (
            <ImageCompareCanvas
              left={{
                id: "original",
                label: "Original",
                url: originalImageUrl,
                width: item.width,
                height: item.height,
              }}
              right={{
                id: "current",
                label: "Current",
                sublabel: `${item.width}×${item.height}`,
                url: imageUrl,
                width: item.width,
                height: item.height,
              }}
              viewMode={compareMode}
              loupeEnabled={loupeEnabled}
              loupeZoom={loupeZoom}
              zoom={zoom}
              pan={pan}
              onAdjustZoom={onAdjustZoom}
              onSetZoom={onSetZoom}
              onPanChange={onSetPan}
              onResetZoom={onResetZoom}
            />
          ) : null
        ) : (
          <PhotoCropCanvas
            stageViewportRef={stageViewportRef}
            cropStageRef={cropStageRef}
            fittedDimensions={fittedDimensions}
            imageUrl={imageUrl}
            item={item}
            crop={crop}
            cropPxW={cropPxW}
            cropPxH={cropPxH}
            savingCrop={savingCrop}
            transforming={transforming}
            onStartCropMove={onStartCropMove}
            onStartCropResize={onStartCropResize}
            onCropPointerMove={onCropPointerMove}
            onCropPointerUp={onCropPointerUp}
            onClearCropFrame={onClearCropFrame}
            onRequestApplyCrop={onRequestApplyCrop}
            onSaveCropFrame={onSaveCropFrame}
          />
        )}
      </PhotoStageContextMenu>

      {showFilmstrip && (
        <PhotoFilmstrip
          items={items}
          activeItemId={item.id}
          imageRevisions={imageRevisions}
          onSelectPhoto={onSelectPhoto}
        />
      )}
    </section>
  );
}
