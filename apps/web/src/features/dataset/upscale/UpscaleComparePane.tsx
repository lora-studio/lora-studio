import { ArrowLeftRight, Check, ChevronDown, Layers, Square, Undo2 } from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { CompareControlsBar } from "@/features/dataset/compare/CompareControlsBar";
import { CompareGridSourceFilter } from "@/features/dataset/compare/CompareGridSourceFilter";
import {
  DEFAULT_MAX_GRID_VISIBLE,
  resolveVisibleGridSources,
} from "@/features/dataset/compare/compareGridLayout";
import {
  type CompareSource,
  type CompareViewMode,
  ImageCompareCanvas,
} from "@/features/dataset/compare/ImageCompareCanvas";
import { ImageCompareGrid } from "@/features/dataset/compare/ImageCompareGrid";
import type { LoupeMagnification } from "@/features/dataset/compare/ImageCompareLoupe";
import type { PresetMetaDraft } from "@/features/dataset/shared/PresetEditorDialog";
import { UpscaleModelPickerPanel } from "@/features/dataset/upscale/UpscaleModelPickerPanel";
import { UpscaleVariantStrip } from "@/features/dataset/upscale/UpscaleVariantStrip";
import {
  getUpscaleModelOptions,
  type UpscaleTaskPreset,
  type UpscaleTaskPresetId,
} from "@/features/dataset/upscale/upscaleOptions";
import type { UpscaleModelId } from "@/features/dataset/upscale/useUpscaleSharedSettings";
import type { SettingsScope } from "@/features/settings/SettingsModal";
import { type DatasetItem, resolveApiUrl } from "@/lib/api";
import { formatFileSize } from "@/lib/format";
import type { useUpscalePreviewSession } from "./useUpscalePreviewSession";

interface UpscaleComparePaneProps {
  item: DatasetItem;
  imageRevision?: number;
  remainingBatchCount: number;
  capabilities: Parameters<typeof UpscaleModelPickerPanel>[0]["capabilities"];
  hideUnsupported: boolean;
  presets: readonly UpscaleTaskPreset[];
  activePresetId: UpscaleTaskPresetId | null;
  savingPreset?: boolean;
  onSaveActivePreset?: () => Promise<void> | void;
  onSaveAsNewPreset?: (meta: PresetMetaDraft) => Promise<void> | void;
  onRenameActivePreset?: (meta: PresetMetaDraft) => Promise<void> | void;
  onResetActivePreset?: () => Promise<void> | void;
  onDeleteActivePreset?: () => Promise<void> | void;
  preview: ReturnType<typeof useUpscalePreviewSession>;
  onOpenSettings?: (scope?: SettingsScope) => void;
  onApplyAndSave: (closeAfter: boolean) => void;
  onApplyAndBatch: (model: UpscaleModelId, scale: number) => void;
  onUseInBatch: (model: UpscaleModelId, scale: number) => void;
}

/**
 * Interactive single-photo upscaler comparison pane displaying Original
 * alongside all persisted upscale variants from both Batch and Compare runs.
 */
export function UpscaleComparePane({
  item,
  imageRevision = 0,
  remainingBatchCount,
  capabilities,
  hideUnsupported,
  presets,
  activePresetId,
  savingPreset,
  onSaveActivePreset,
  onSaveAsNewPreset,
  onRenameActivePreset,
  onResetActivePreset,
  onDeleteActivePreset,
  preview,
  onOpenSettings,
  onApplyAndSave,
  onApplyAndBatch,
  onUseInBatch,
}: UpscaleComparePaneProps) {
  const [viewMode, setViewMode] = useState<CompareViewMode>("slider");
  const [loupeEnabled, setLoupeEnabled] = useState(false);
  const [loupeZoom, setLoupeZoom] = useState<LoupeMagnification>(4);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [hiddenGridIds, setHiddenGridIds] = useState<Set<string>>(() => new Set());
  const [showAllGrid, setShowAllGrid] = useState(false);
  const zoomRef = useRef(zoom);

  const [prevItemId, setPrevItemId] = useState(item.id);
  if (item.id !== prevItemId) {
    setPrevItemId(item.id);
    setHiddenGridIds(new Set());
    setShowAllGrid(false);
  }

  const adjustZoom = useCallback((delta: number) => {
    const next = Math.max(0.25, Math.min(4, Number((zoomRef.current + delta).toFixed(2))));
    zoomRef.current = next;
    setZoom(next);
    if (next <= 1) setPan({ x: 0, y: 0 });
  }, []);

  const setZoomExact = useCallback((nextZoom: number) => {
    zoomRef.current = nextZoom;
    setZoom(nextZoom);
    if (nextZoom <= 1) setPan({ x: 0, y: 0 });
  }, []);

  const resetZoom = useCallback(() => {
    zoomRef.current = 1;
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const modelLabelMap = useMemo(
    () =>
      new Map<string, string>(
        getUpscaleModelOptions(capabilities).map((opt) => [opt.value, opt.label]),
      ),
    [capabilities],
  );

  const effectiveRev = preview.savedVariants.length > 0 ? preview.variantsRevision : imageRevision;

  const originalUrl = useMemo(() => {
    const base = resolveApiUrl(preview.originalMeta.url);
    return effectiveRev > 0 ? `${base}?v=${effectiveRev}` : base;
  }, [effectiveRev, preview.originalMeta.url]);

  const sourcesById = useMemo(() => {
    const map = new Map<string, CompareSource>();
    map.set("original", {
      id: "original",
      label: "Original",
      sublabel: `${preview.originalMeta.width}×${preview.originalMeta.height} · ${formatFileSize(preview.originalMeta.fileSize)}`,
      url: originalUrl,
      width: preview.originalMeta.width,
      height: preview.originalMeta.height,
    });
    for (const v of preview.savedVariants) {
      const variantUrl = resolveApiUrl(v.image_url);
      map.set(v.id, {
        id: v.id,
        label: `${modelLabelMap.get(v.model) ?? v.model} · ${v.scale}×`,
        sublabel: `${v.width}×${v.height} · ${formatFileSize(v.file_size)}`,
        url: effectiveRev > 0 ? `${variantUrl}?v=${effectiveRev}` : variantUrl,
        width: v.width,
        height: v.height,
      });
    }
    return map;
  }, [
    effectiveRev,
    modelLabelMap,
    originalUrl,
    preview.originalMeta.fileSize,
    preview.originalMeta.height,
    preview.originalMeta.width,
    preview.savedVariants,
  ]);

  const pendingCandidates = useMemo(() => {
    const sessionCands = preview.session?.candidates ?? [];
    return sessionCands.filter((c) => c.status !== "completed");
  }, [preview.session?.candidates]);

  const hasSavedVariants = preview.savedVariants.length > 0;
  const leftSource = sourcesById.get(preview.leftSourceId) ?? sourcesById.get("original")!;
  const rightSource = sourcesById.get(preview.rightSourceId) ?? sourcesById.get("original")!;
  const selectedVariant = preview.savedVariants.find((v) => v.id === preview.selectedSourceId);
  const isOriginalSelected = preview.selectedSourceId === "original";
  const isSelectedAlreadyActive = isOriginalSelected
    ? preview.activeVariantId === null
    : selectedVariant?.id === preview.activeVariantId;
  const isRunning = preview.session?.status === "running";
  const sourceOptions = Array.from(sourcesById.values());
  const effectiveViewMode: CompareViewMode =
    viewMode === "grid" && !hasSavedVariants ? "slider" : viewMode;
  const activeGridId = preview.activeVariantId ?? "original";
  const gridResolution = useMemo(
    () =>
      resolveVisibleGridSources(
        sourceOptions,
        hiddenGridIds,
        activeGridId,
        DEFAULT_MAX_GRID_VISIBLE,
        showAllGrid,
      ),
    [activeGridId, hiddenGridIds, showAllGrid, sourceOptions],
  );
  const visibleGridIds = useMemo(
    () => new Set(gridResolution.visible.map((s) => s.id)),
    [gridResolution.visible],
  );
  const toggleGridSource = useCallback(
    (id: string) => {
      setHiddenGridIds((prev) => {
        const next = prev.size === 0 ? new Set(gridResolution.effectiveHiddenIds) : new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
    },
    [gridResolution.effectiveHiddenIds],
  );
  const showAllGridSources = useCallback(() => {
    setHiddenGridIds(new Set());
    setShowAllGrid(true);
  }, []);

  const handlePruneInactive = useCallback(async () => {
    const res = await preview.pruneInactiveVariants();
    if (res && res.deleted_count > 0) {
      toast.success(
        `Removed ${res.deleted_count} unused variant(s) (${formatFileSize(res.freed_bytes)} freed)`,
      );
    }
  }, [preview]);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <UpscaleModelPickerPanel
          capabilities={capabilities}
          hideUnsupported={hideUnsupported}
          presets={presets}
          activePresetId={activePresetId}
          onSelectPreset={preview.applyPreset}
          isPresetModified={preview.isPresetModified}
          savingPreset={savingPreset}
          onSaveActivePreset={onSaveActivePreset}
          onRevertActivePreset={preview.revertPreset}
          onSaveAsNewPreset={onSaveAsNewPreset}
          onRenameActivePreset={onRenameActivePreset}
          onResetActivePreset={onResetActivePreset}
          onDeleteActivePreset={onDeleteActivePreset}
          modelCapMap={preview.modelCapMap}
          selectedModels={preview.selectedModels}
          onToggleModel={preview.toggleModel}
          scale={preview.scale}
          recommendedScale={preview.recommendedScale}
          isAutoScale={preview.isAutoScale}
          healthEval={preview.healthEval}
          onScaleChange={preview.setScale}
          session={preview.session}
          runtimeReady={preview.runtimeReady}
          installStatus={preview.installStatus}
          error={preview.error}
          onInstallRuntime={() => void preview.handleInstallRuntime()}
          onOpenSettings={onOpenSettings}
          starting={preview.starting}
          onStartPreview={() => void preview.startPreview()}
          onStopPreview={() => void preview.stopPreview()}
        />

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-muted/40 dark:bg-zinc-950/60">
          <CompareControlsBar
            viewMode={effectiveViewMode}
            onViewModeChange={setViewMode}
            showGridMode={hasSavedVariants}
            gridSourcesCount={sourceOptions.length}
            loupeEnabled={loupeEnabled}
            onToggleLoupe={() => setLoupeEnabled((v) => !v)}
            loupeZoom={loupeZoom}
            onLoupeZoomChange={setLoupeZoom}
            zoom={zoom}
            onAdjustZoom={adjustZoom}
            onZoomInStep={() => adjustZoom(0.25)}
            onResetZoom={resetZoom}
            leftSlot={
              hasSavedVariants ? (
                effectiveViewMode === "grid" ? (
                  <CompareGridSourceFilter
                    sources={sourceOptions}
                    visibleIds={visibleGridIds}
                    activeSourceId={activeGridId}
                    onToggleSource={toggleGridSource}
                    onShowAll={showAllGridSources}
                  />
                ) : (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Select
                      value={leftSource.id}
                      onValueChange={(val) => val && preview.setLeftSourceId(val)}
                    >
                      <SelectTrigger size="sm" className="min-w-40 text-[11px] data-[size=sm]:h-7">
                        <SelectValue>{leftSource.label}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {sourceOptions.map((src) => (
                          <SelectItem key={src.id} value={src.id}>
                            {src.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label="Swap left and right images"
                      onClick={preview.swapSides}
                    >
                      <ArrowLeftRight className="size-3" />
                    </Button>

                    <Select
                      value={rightSource.id}
                      onValueChange={(val) => {
                        if (!val) return;
                        preview.setRightSourceId(val);
                        preview.setSelectedSourceId(val);
                      }}
                    >
                      <SelectTrigger size="sm" className="min-w-40 text-[11px] data-[size=sm]:h-7">
                        <SelectValue>{rightSource.label}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {sourceOptions.map((src) => (
                          <SelectItem key={src.id} value={src.id}>
                            {src.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )
              ) : null
            }
          />

          {hasSavedVariants ? (
            effectiveViewMode === "grid" ? (
              <ImageCompareGrid
                sources={gridResolution.visible}
                activeSourceId={activeGridId}
                selectedSourceId={preview.selectedSourceId}
                busySourceId={preview.busyVariantId}
                loupeEnabled={loupeEnabled}
                loupeZoom={loupeZoom}
                zoom={zoom}
                pan={pan}
                onAdjustZoom={adjustZoom}
                onSetZoom={setZoomExact}
                onPanChange={setPan}
                onResetZoom={resetZoom}
                onSelectSource={(id) => preview.setSelectedSourceId(id)}
                onActivateSource={(id) =>
                  void preview.activateSourceById(id, { closeAfter: false })
                }
                onInspectPair={(id) => {
                  preview.setLeftSourceId("original");
                  preview.setRightSourceId(id);
                  preview.setSelectedSourceId(id);
                  setViewMode("slider");
                }}
              />
            ) : (
              <ImageCompareCanvas
                left={leftSource}
                right={rightSource}
                viewMode={effectiveViewMode}
                loupeEnabled={loupeEnabled}
                loupeZoom={loupeZoom}
                zoom={zoom}
                pan={pan}
                onAdjustZoom={adjustZoom}
                onSetZoom={setZoomExact}
                onPanChange={setPan}
                onResetZoom={resetZoom}
              />
            )
          ) : (
            <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-hidden bg-muted/55 p-6 dark:bg-zinc-950/90">
              <img
                src={originalUrl}
                alt={item.filename}
                className="max-h-[70%] max-w-[80%] rounded object-contain shadow-xl ring-1 ring-border/50"
              />
              <div className="flex items-center gap-2 rounded-full border border-border bg-background/90 px-3.5 py-1.5 text-xs text-foreground shadow-xs backdrop-blur-xs">
                {preview.session?.status === "running" ? (
                  <>
                    <Spinner className="size-3.5 text-primary" />
                    <span>{preview.session.message}</span>
                  </>
                ) : (
                  <span className="text-muted-foreground">
                    Pick a preset or up to 4 upscalers on the left and click Generate Previews.
                  </span>
                )}
              </div>
            </div>
          )}

          {(hasSavedVariants || pendingCandidates.length > 0) && (
            <UpscaleVariantStrip
              originalWidth={preview.originalMeta.width}
              originalHeight={preview.originalMeta.height}
              originalFileSize={preview.originalMeta.fileSize}
              activeVariantId={preview.activeVariantId}
              selectedSourceId={preview.selectedSourceId}
              savedVariants={preview.savedVariants}
              pendingCandidates={pendingCandidates}
              modelLabelMap={modelLabelMap}
              busyVariantId={preview.busyVariantId}
              isRunning={isRunning}
              onSelectSource={(sourceId) => {
                if (
                  effectiveViewMode === "grid" &&
                  gridResolution.effectiveHiddenIds.has(sourceId)
                ) {
                  setHiddenGridIds((prev) => {
                    const next =
                      prev.size === 0 ? new Set(gridResolution.effectiveHiddenIds) : new Set(prev);
                    next.delete(sourceId);
                    return next;
                  });
                }
                if (sourceId !== "original") {
                  preview.setRightSourceId(sourceId);
                } else {
                  preview.setLeftSourceId("original");
                }
                preview.setSelectedSourceId(sourceId);
              }}
              onDeleteVariant={(id) => void preview.deleteSavedVariant(id)}
              onPruneInactive={() => void handlePruneInactive()}
            />
          )}
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/50 px-4 py-3">
        <div className="text-xs text-muted-foreground">
          {selectedVariant ? (
            <span>
              Selected:{" "}
              <strong className="font-medium text-foreground">
                {modelLabelMap.get(selectedVariant.model) ?? selectedVariant.model} ·{" "}
                {selectedVariant.scale}×
              </strong>{" "}
              ({selectedVariant.width}×{selectedVariant.height} ·{" "}
              {formatFileSize(selectedVariant.file_size)})
              {selectedVariant.id === preview.activeVariantId ? " · Active" : ""}
            </span>
          ) : isOriginalSelected ? (
            <span>
              Selected: <strong className="font-medium text-foreground">Original</strong> (
              {preview.originalMeta.width}×{preview.originalMeta.height} ·{" "}
              {formatFileSize(preview.originalMeta.fileSize)})
              {preview.activeVariantId === null ? " · Active" : ""}
            </span>
          ) : (
            <span>Generate at least one preview to apply and save.</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isRunning ? (
            <>
              <Button type="button" variant="outline" size="sm" onClick={preview.closeModal}>
                Run in Background
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => void preview.stopPreview()}
              >
                <Square className="size-3.5" />
                Stop
              </Button>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={preview.applying}
                onClick={preview.closeModal}
              >
                Close
              </Button>

              {selectedVariant && remainingBatchCount > 0 && (
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={preview.applying}
                        onClick={() =>
                          onApplyAndBatch(
                            selectedVariant.model as UpscaleModelId,
                            selectedVariant.scale,
                          )
                        }
                      />
                    }
                  >
                    <Layers className="size-3.5" />
                    Apply &amp; Batch ({remainingBatchCount} left)
                  </TooltipTrigger>
                  <TooltipContent>
                    Activate this variant (keeping all others saved) and load this model for the
                    remaining {remainingBatchCount} image(s).
                  </TooltipContent>
                </Tooltip>
              )}

              {isOriginalSelected && !isSelectedAlreadyActive ? (
                <Button
                  type="button"
                  size="sm"
                  disabled={preview.applying}
                  onClick={() => onApplyAndSave(true)}
                >
                  {preview.applying ? (
                    <Spinner className="size-3.5" />
                  ) : (
                    <Undo2 className="size-3.5" />
                  )}
                  Use Original
                </Button>
              ) : selectedVariant ? (
                <ButtonGroup>
                  <Button
                    type="button"
                    size="sm"
                    disabled={preview.applying || isSelectedAlreadyActive}
                    onClick={() => onApplyAndSave(true)}
                  >
                    {preview.applying ? (
                      <Spinner className="size-3.5" />
                    ) : (
                      <Check className="size-3.5" />
                    )}
                    {isSelectedAlreadyActive ? "Active" : "Apply & Save"}
                  </Button>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button
                          type="button"
                          size="sm"
                          disabled={preview.applying}
                          aria-label="More apply actions"
                          className="border-l border-primary-foreground/20 px-1.5"
                        />
                      }
                    >
                      <ChevronDown className="size-3.5" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" sideOffset={6} className="w-64">
                      {!isSelectedAlreadyActive && (
                        <DropdownMenuItem onClick={() => onApplyAndSave(false)}>
                          <Check className="size-3.5" />
                          Apply &amp; Keep Open
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem
                        onClick={() =>
                          onUseInBatch(
                            selectedVariant.model as UpscaleModelId,
                            selectedVariant.scale,
                          )
                        }
                      >
                        <Layers className="size-3.5" />
                        Use Model in Batch (Don&apos;t Change Active)
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </ButtonGroup>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
