import { MoveHorizontal } from "lucide-react";
import { useId } from "react";
import { Badge } from "@/components/ui/badge";
import { Slider } from "@/components/ui/slider";
import {
  DualSplitLoupe,
  type LoupeMagnification,
  SinglePaneLoupe,
} from "@/features/dataset/compare/ImageCompareLoupe";
import { useCompareCanvasInteraction } from "@/features/dataset/compare/useCompareCanvasInteraction";

export type CompareViewMode = "slider" | "side-by-side" | "grid";

export interface CompareSource {
  id: string;
  label: string;
  sublabel?: string;
  url: string;
  width: number;
  height: number;
}

interface ImageCompareCanvasProps {
  left: CompareSource;
  right: CompareSource;
  viewMode: Exclude<CompareViewMode, "grid">;
  loupeEnabled: boolean;
  loupeZoom: LoupeMagnification;
  zoom: number;
  pan: { x: number; y: number };
  onAdjustZoom: (delta: number) => void;
  onSetZoom?: (zoom: number) => void;
  onPanChange: (pan: { x: number; y: number }) => void;
  onResetZoom: () => void;
  /** Show the range control under the split image. Defaults to true. */
  showSliderControl?: boolean;
}

/**
 * Side-by-side and split-slider comparison canvas with synchronized zoom, pan, and loupe.
 */
export function ImageCompareCanvas({
  left,
  right,
  viewMode,
  loupeEnabled,
  loupeZoom,
  zoom,
  pan,
  onAdjustZoom,
  onSetZoom,
  onPanChange,
  onResetZoom,
  showSliderControl = true,
}: ImageCompareCanvasProps) {
  const sliderInputId = useId();
  const interaction = useCompareCanvasInteraction({
    viewMode,
    leftWidth: left.width,
    leftHeight: left.height,
    rightWidth: right.width,
    rightHeight: right.height,
    loupeEnabled,
    zoom,
    pan,
    onAdjustZoom,
    onSetZoom,
    onPanChange,
    onResetZoom,
  });

  const {
    viewportRef,
    splitBoxRef,
    dividerOverlayRef,
    leftPaneOuterRef,
    rightPaneOuterRef,
    leftPaneRef,
    rightPaneRef,
    splitPct,
    setSplitPct,
    draggingSplit,
    setDraggingSplit,
    hoverMetrics,
    setHoverMetrics,
    sidePaneOuterSize,
    sliderDimensions,
    sidePaneDimensions,
    hasDividerGeometry,
    isDividerOffscreenX,
    centerSplitInViewport,
    isPanning,
    updateSplitFromClientX,
    updateHoverMetrics,
    handleWheel,
    handleDoubleClick,
    startPanDrag,
    movePanDrag,
    endPanDrag,
    handleSliderKeyDown,
    handleDividerKeyDown,
  } = interaction;

  if (viewMode === "side-by-side") {
    return (
      <div
        ref={viewportRef}
        className={`relative grid min-h-0 flex-1 grid-cols-2 gap-3 overflow-hidden bg-muted/55 p-4 select-none dark:bg-zinc-950/90 ${
          zoom > 1 ? "touch-none" : ""
        } ${isPanning ? "cursor-grabbing" : ""}`}
        onWheel={handleWheel}
        onPointerMove={movePanDrag}
        onPointerUp={endPanDrag}
        onPointerCancel={endPanDrag}
        onLostPointerCapture={endPanDrag}
        onPointerLeave={() => setHoverMetrics(null)}
        onDoubleClick={handleDoubleClick}
      >
        {[
          { key: "left", source: left, ref: leftPaneRef, outerRef: leftPaneOuterRef },
          { key: "right", source: right, ref: rightPaneRef, outerRef: rightPaneOuterRef },
        ].map(({ key, source, ref, outerRef }) => {
          const outerW = hoverMetrics?.containerWidth ?? sidePaneOuterSize.width;
          const outerH = hoverMetrics?.containerHeight ?? sidePaneOuterSize.height;
          const loupeImgW = hoverMetrics?.imgWidth ?? (sidePaneDimensions?.width ?? 0) * zoom;
          const loupeImgH = hoverMetrics?.imgHeight ?? (sidePaneDimensions?.height ?? 0) * zoom;
          const syncedAnchorX = hoverMetrics
            ? outerW / 2 + pan.x + (hoverMetrics.nx - 0.5) * loupeImgW
            : 0;
          const syncedAnchorY = hoverMetrics
            ? outerH / 2 + pan.y + (hoverMetrics.ny - 0.5) * loupeImgH
            : 0;

          return (
            <div
              key={key}
              ref={outerRef}
              className={`relative flex min-h-0 items-center justify-center overflow-hidden rounded-lg border border-border/60 bg-muted/40 dark:border-white/10 dark:bg-zinc-950/70 ${
                isPanning ? "cursor-grabbing" : zoom > 1 ? "cursor-grab" : ""
              }`}
              onPointerDown={startPanDrag}
            >
              <div
                ref={ref}
                onPointerMove={(e) =>
                  updateHoverMetrics(ref.current, outerRef.current, e.clientX, e.clientY)
                }
                className={`relative overflow-hidden rounded shadow-lg ring-1 ring-border/50 dark:shadow-2xl dark:ring-white/10 ${
                  isPanning ? "" : "motion-safe:transition-transform motion-safe:duration-75"
                } ${isPanning ? "cursor-grabbing" : zoom > 1 ? "cursor-grab" : "cursor-crosshair"}`}
                style={{
                  width: sidePaneDimensions ? `${sidePaneDimensions.width}px` : undefined,
                  height: sidePaneDimensions ? `${sidePaneDimensions.height}px` : undefined,
                }}
              >
                <img
                  src={source.url}
                  alt={source.label}
                  draggable={false}
                  className="sdr-image block size-full object-contain"
                />
              </div>

              {loupeEnabled &&
                hoverMetrics &&
                outerW > 0 &&
                outerH > 0 &&
                loupeImgW > 0 &&
                loupeImgH > 0 && (
                  <SinglePaneLoupe
                    src={source.url}
                    containerWidth={outerW}
                    containerHeight={outerH}
                    anchorX={syncedAnchorX}
                    anchorY={syncedAnchorY}
                    imgWidth={loupeImgW}
                    imgHeight={loupeImgH}
                    nx={hoverMetrics.nx}
                    ny={hoverMetrics.ny}
                    loupeZoom={loupeZoom}
                  />
                )}

              <Badge className="pointer-events-none absolute top-2.5 left-2.5 border border-white/15 bg-black/75 text-[11px] font-medium text-white backdrop-blur-xs">
                <span>{source.label}</span>
                {source.sublabel && (
                  <span className="ml-1.5 text-[10px] text-zinc-300 tabular-nums">
                    {source.sublabel}
                  </span>
                )}
              </Badge>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div
      ref={viewportRef}
      className={`relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-muted/55 p-4 select-none dark:bg-zinc-950/90 ${
        zoom > 1 ? "touch-none" : ""
      } ${isPanning ? "cursor-grabbing" : zoom > 1 ? "cursor-grab" : ""}`}
      onWheel={handleWheel}
      onPointerDown={startPanDrag}
      onPointerMove={movePanDrag}
      onPointerUp={(e) => {
        endPanDrag(e);
        setDraggingSplit(false);
      }}
      onPointerCancel={(e) => {
        endPanDrag(e);
        setDraggingSplit(false);
      }}
      onLostPointerCapture={(e) => {
        endPanDrag(e);
        setDraggingSplit(false);
      }}
      onPointerLeave={() => setHoverMetrics(null)}
      onDoubleClick={handleDoubleClick}
    >
      <div
        ref={splitBoxRef}
        onPointerDown={(e) => {
          if (e.button !== 0 || zoom > 1) return;
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          setDraggingSplit(true);
          updateSplitFromClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (draggingSplit) {
            updateSplitFromClientX(e.clientX);
          }
          updateHoverMetrics(splitBoxRef.current, viewportRef.current, e.clientX, e.clientY);
        }}
        onPointerUp={(e) => {
          if (!draggingSplit) return;
          e.stopPropagation();
          setDraggingSplit(false);
        }}
        onLostPointerCapture={() => setDraggingSplit(false)}
        className={`relative overflow-hidden rounded shadow-lg ring-1 ring-border/50 dark:shadow-2xl dark:ring-white/10 ${
          isPanning ? "" : "motion-safe:transition-transform motion-safe:duration-75"
        } ${isPanning ? "cursor-grabbing" : zoom > 1 ? "cursor-grab" : "cursor-ew-resize"}`}
        style={{
          width: sliderDimensions ? `${sliderDimensions.width}px` : undefined,
          height: sliderDimensions ? `${sliderDimensions.height}px` : undefined,
        }}
      >
        <img
          src={left.url}
          alt={left.label}
          draggable={false}
          className="sdr-image block size-full object-contain"
        />
        <img
          src={right.url}
          alt={right.label}
          draggable={false}
          className="sdr-image pointer-events-none absolute inset-0 block size-full object-contain"
          style={{ clipPath: `inset(0 0 0 ${splitPct}%)` }}
        />
      </div>

      {hasDividerGeometry && (
        <div
          ref={dividerOverlayRef}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.stopPropagation();
            e.currentTarget.setPointerCapture(e.pointerId);
            setDraggingSplit(true);
            updateSplitFromClientX(e.clientX);
          }}
          onPointerMove={(e) => {
            if (draggingSplit) {
              e.stopPropagation();
              updateSplitFromClientX(e.clientX);
            }
            updateHoverMetrics(splitBoxRef.current, viewportRef.current, e.clientX, e.clientY);
          }}
          onPointerUp={(e) => {
            if (!draggingSplit) return;
            e.stopPropagation();
            setDraggingSplit(false);
          }}
          onPointerCancel={() => setDraggingSplit(false)}
          onLostPointerCapture={() => setDraggingSplit(false)}
          onDoubleClick={(e) => {
            e.stopPropagation();
            setSplitPct(50);
          }}
          className={`absolute top-0 left-0 z-20 -ml-3 w-6 touch-none select-none ${
            isPanning || draggingSplit
              ? ""
              : "motion-safe:transition-transform motion-safe:duration-75"
          } ${draggingSplit ? "cursor-grabbing" : "cursor-ew-resize"}`}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-white/95 shadow-[0_0_8px_rgba(0,0,0,0.85)]"
          />

          <button
            type="button"
            aria-label="Drag comparison divider. Use arrow keys to adjust."
            onKeyDown={handleDividerKeyDown}
            className={`absolute top-1/2 left-1/2 flex size-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/80 bg-zinc-950/90 text-white shadow-lg transition-transform select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
              draggingSplit ? "scale-110 cursor-grabbing" : "cursor-grab hover:scale-105"
            }`}
            style={{ WebkitUserSelect: "none" }}
          >
            <MoveHorizontal className="size-4" />
          </button>
        </div>
      )}

      {isDividerOffscreenX && (
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={centerSplitInViewport}
          className={`absolute left-1/2 z-20 inline-flex -translate-x-1/2 cursor-pointer items-center gap-1.5 rounded-full border border-white/20 bg-black/80 px-3 py-1 text-[11px] font-medium text-white shadow-lg backdrop-blur-xs transition-colors hover:bg-black/95 ${
            showSliderControl ? "bottom-12" : "bottom-3"
          }`}
        >
          <MoveHorizontal className="size-3.5" />
          <span>Bring divider here</span>
        </button>
      )}

      {loupeEnabled && hoverMetrics && (
        <DualSplitLoupe
          left={{ label: left.label, url: left.url }}
          right={{ label: right.label, url: right.url }}
          containerWidth={hoverMetrics.containerWidth}
          containerHeight={hoverMetrics.containerHeight}
          anchorX={hoverMetrics.anchorX}
          anchorY={hoverMetrics.anchorY}
          imgWidth={hoverMetrics.imgWidth}
          imgHeight={hoverMetrics.imgHeight}
          nx={hoverMetrics.nx}
          ny={hoverMetrics.ny}
          loupeZoom={loupeZoom}
        />
      )}

      <Badge className="pointer-events-none absolute top-3 left-3 border border-white/15 bg-black/75 text-[11px] font-medium text-white backdrop-blur-xs">
        <span>{left.label}</span>
        {left.sublabel && (
          <span className="ml-1.5 text-[10px] text-zinc-300 tabular-nums">{left.sublabel}</span>
        )}
      </Badge>

      <Badge className="pointer-events-none absolute top-3 right-3 border border-white/15 bg-black/75 text-[11px] font-medium text-white backdrop-blur-xs">
        <span>{right.label}</span>
        {right.sublabel && (
          <span className="ml-1.5 text-[10px] text-zinc-300 tabular-nums">{right.sublabel}</span>
        )}
      </Badge>

      {showSliderControl && (
        <div className="absolute bottom-3 left-1/2 z-20 flex w-64 max-w-[80%] -translate-x-1/2 items-center gap-2 rounded-full border border-white/15 bg-black/75 px-3 py-1 backdrop-blur-xs">
          <label htmlFor={sliderInputId} className="sr-only">
            Comparison split position
          </label>
          <Slider
            id={sliderInputId}
            min={0}
            max={100}
            step={0.5}
            value={[splitPct]}
            aria-label="Comparison split position"
            aria-valuetext={`${Math.round(splitPct)}% ${left.label}, ${Math.round(100 - splitPct)}% ${right.label}`}
            onValueChange={(next) => {
              const val = Array.isArray(next) ? next[0] : next;
              if (typeof val === "number") setSplitPct(val);
            }}
            onKeyDown={handleSliderKeyDown}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            className="w-full"
          />
          <span className="w-9 shrink-0 text-right text-[10px] font-medium tabular-nums text-zinc-200">
            {Math.round(splitPct)}%
          </span>
        </div>
      )}
    </div>
  );
}
