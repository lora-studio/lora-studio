import { Check, SlidersHorizontal, Undo2 } from "lucide-react";
import {
  type PointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type WheelEvent,
} from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { computeCompareGridLayout } from "@/features/dataset/compare/compareGridLayout";
import type { CompareSource } from "@/features/dataset/compare/ImageCompareCanvas";
import {
  type LoupeMagnification,
  SinglePaneLoupe,
} from "@/features/dataset/compare/ImageCompareLoupe";
import { useSynchronizedCompareSources } from "@/features/dataset/compare/useSynchronizedCompareSources";

interface ImageCompareGridProps {
  sources: readonly CompareSource[];
  activeSourceId?: string | null;
  selectedSourceId?: string | null;
  busySourceId?: string | null;
  loupeEnabled: boolean;
  loupeZoom: LoupeMagnification;
  zoom: number;
  pan: { x: number; y: number };
  onAdjustZoom: (delta: number) => void;
  onSetZoom?: (zoom: number) => void;
  onPanChange: (pan: { x: number; y: number }) => void;
  onResetZoom: () => void;
  onSelectSource?: (sourceId: string) => void;
  onActivateSource?: (sourceId: string) => void;
  onInspectPair?: (sourceId: string) => void;
}

interface GridHoverPoint {
  nx: number;
  ny: number;
}

const CLICK_DRAG_THRESHOLD_PX = 4;

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/**
 * Synchronized multi-model comparison grid displaying Original and all selected
 * upscale variants with locked pan, zoom, and multi-tile hover loupe.
 */
export function ImageCompareGrid({
  sources,
  activeSourceId = null,
  selectedSourceId = null,
  busySourceId = null,
  loupeEnabled,
  loupeZoom,
  zoom,
  pan,
  onAdjustZoom,
  onSetZoom,
  onPanChange,
  onResetZoom,
  onSelectSource,
  onActivateSource,
  onInspectPair,
}: ImageCompareGridProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const tileOuterRefs = useRef(new Map<string, HTMLDivElement>());
  const tileTransformRefs = useRef(new Map<string, HTMLDivElement>());
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
  const [hoverPoint, setHoverPoint] = useState<GridHoverPoint | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const zoomRef = useRef(zoom);
  const panRef = useRef(pan);

  const panDragRef = useRef<{
    pointerId: number;
    captureEl: HTMLDivElement;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  const clickDownRef = useRef<{
    pointerId: number;
    sourceId: string;
    startX: number;
    startY: number;
  } | null>(null);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      setViewportSize({ width: rect.width, height: rect.height });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const synced = useSynchronizedCompareSources(sources);
  const displaySources = synced.sources;
  const refWidth = useMemo(
    () => Math.max(...displaySources.map((s) => s.width), 1),
    [displaySources],
  );
  const refHeight = useMemo(
    () => Math.max(...displaySources.map((s) => s.height), 1),
    [displaySources],
  );

  const layout = useMemo(
    () =>
      computeCompareGridLayout(
        displaySources.length,
        viewportSize.width,
        viewportSize.height,
        refWidth,
        refHeight,
        12,
        16,
      ),
    [displaySources.length, viewportSize.width, viewportSize.height, refWidth, refHeight],
  );

  const applyTransforms = useCallback((nextPan: { x: number; y: number }, nextZoom: number) => {
    const transform = `translate3d(${nextPan.x}px, ${nextPan.y}px, 0) scale(${nextZoom})`;
    for (const el of tileTransformRefs.current.values()) {
      el.style.transform = transform;
    }
  }, []);

  useLayoutEffect(() => {
    zoomRef.current = zoom;
    const activePan = panDragRef.current ? panRef.current : pan;
    if (!panDragRef.current) {
      panRef.current = pan;
    }
    applyTransforms(activePan, zoom);
  }, [applyTransforms, displaySources, pan, zoom]);

  const handleWheel = useCallback(
    (e: WheelEvent<HTMLDivElement>) => {
      if (!e.ctrlKey && Math.abs(e.deltaY) < 4) return;
      onAdjustZoom(e.deltaY < 0 ? 0.15 : -0.15);
    },
    [onAdjustZoom],
  );

  const handleDoubleClick = useCallback(() => {
    if (zoom === 1 && onSetZoom) {
      onSetZoom(2);
    } else if (zoom === 1) {
      onAdjustZoom(1);
    } else {
      onResetZoom();
    }
  }, [onAdjustZoom, onResetZoom, onSetZoom, zoom]);

  const handleTilePointerDown = useCallback((sourceId: string, e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    clickDownRef.current = {
      pointerId: e.pointerId,
      sourceId,
      startX: e.clientX,
      startY: e.clientY,
    };
    if (zoomRef.current <= 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    panDragRef.current = {
      pointerId: e.pointerId,
      captureEl: e.currentTarget,
      startX: e.clientX,
      startY: e.clientY,
      origX: panRef.current.x,
      origY: panRef.current.y,
      moved: false,
    };
    for (const el of tileTransformRefs.current.values()) {
      el.style.transition = "none";
      el.style.willChange = "transform";
    }
    setHoverPoint(null);
    setIsPanning(true);
  }, []);

  const handleViewportPointerMove = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      const drag = panDragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (Math.hypot(dx, dy) > CLICK_DRAG_THRESHOLD_PX) {
        drag.moved = true;
      }
      const nextPan = { x: drag.origX + dx, y: drag.origY + dy };
      panRef.current = nextPan;
      applyTransforms(nextPan, zoomRef.current);
    },
    [applyTransforms],
  );

  const endPanDrag = useCallback(
    (e?: PointerEvent<HTMLDivElement>) => {
      const clickDown = clickDownRef.current;
      if (clickDown && (!e || e.pointerId === clickDown.pointerId)) {
        const moved = e
          ? Math.hypot(e.clientX - clickDown.startX, e.clientY - clickDown.startY) >
            CLICK_DRAG_THRESHOLD_PX
          : true;
        if (!moved && e && e.type === "pointerup") {
          onSelectSource?.(clickDown.sourceId);
        }
        clickDownRef.current = null;
      }

      const drag = panDragRef.current;
      if (!drag) return;
      if (e && drag.pointerId !== e.pointerId) return;
      panDragRef.current = null;
      if (drag.captureEl.hasPointerCapture(drag.pointerId)) {
        drag.captureEl.releasePointerCapture(drag.pointerId);
      }
      for (const el of tileTransformRefs.current.values()) {
        el.style.willChange = "";
        el.style.transition = "";
      }
      setIsPanning(false);
      const finalPan = panRef.current;
      if (finalPan.x !== pan.x || finalPan.y !== pan.y) {
        onPanChange({ x: finalPan.x, y: finalPan.y });
      }
    },
    [onPanChange, onSelectSource, pan.x, pan.y],
  );

  const handleTileImagePointerMove = useCallback(
    (sourceId: string, e: PointerEvent<HTMLDivElement>) => {
      if (panDragRef.current) return;
      if (!loupeEnabled) {
        if (hoverPoint !== null) setHoverPoint(null);
        return;
      }
      const box = tileTransformRefs.current.get(sourceId);
      if (!box) return;
      const rect = box.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      setHoverPoint({
        nx: clamp01((e.clientX - rect.left) / rect.width),
        ny: clamp01((e.clientY - rect.top) / rect.height),
      });
    },
    [hoverPoint, loupeEnabled],
  );

  const loupeSize = displaySources.length >= 4 ? 128 : 156;
  const cols = layout?.cols ?? Math.min(Math.max(displaySources.length, 1), 2);
  const rows = layout?.rows ?? Math.ceil(displaySources.length / Math.max(cols, 1));

  return (
    <div
      ref={viewportRef}
      className={`relative grid min-h-0 flex-1 gap-3 overflow-hidden bg-muted/55 p-4 select-none motion-safe:transition-opacity motion-safe:duration-150 dark:bg-zinc-950/90 ${
        synced.ready ? "opacity-100" : "opacity-0"
      } ${zoom > 1 ? "touch-none" : ""} ${isPanning ? "cursor-grabbing" : ""}`}
      style={{
        gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
        gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
      }}
      onWheel={handleWheel}
      onPointerMove={handleViewportPointerMove}
      onPointerUp={endPanDrag}
      onPointerCancel={endPanDrag}
      onLostPointerCapture={endPanDrag}
      onPointerLeave={() => setHoverPoint(null)}
      onDoubleClick={handleDoubleClick}
    >
      {displaySources.map((source) => {
        const isActive = source.id === activeSourceId;
        const isSelected = source.id === selectedSourceId;
        const isBusy = busySourceId === source.id;
        const outerW = layout?.cellWidth ?? 0;
        const outerH = layout?.cellHeight ?? 0;
        const loupeImgW = (layout?.tileWidth ?? 0) * zoom;
        const loupeImgH = (layout?.tileHeight ?? 0) * zoom;
        const syncedAnchorX = hoverPoint
          ? outerW / 2 + pan.x + (hoverPoint.nx - 0.5) * loupeImgW
          : 0;
        const syncedAnchorY = hoverPoint
          ? outerH / 2 + pan.y + (hoverPoint.ny - 0.5) * loupeImgH
          : 0;

        return (
          <div
            key={source.id}
            ref={(el) => {
              if (el) tileOuterRefs.current.set(source.id, el);
              else tileOuterRefs.current.delete(source.id);
            }}
            style={{ contain: "layout style paint" }}
            onPointerDown={(e) => handleTilePointerDown(source.id, e)}
            className={`relative flex min-h-0 min-w-0 items-center justify-center overflow-clip rounded-lg border bg-muted/40 transition-colors dark:bg-zinc-950/70 ${
              isSelected
                ? "border-primary ring-1 ring-primary/60"
                : isActive
                  ? "border-emerald-500/50"
                  : "border-border/60 dark:border-white/10"
            } ${isPanning ? "cursor-grabbing" : zoom > 1 ? "cursor-grab" : "cursor-pointer"}`}
          >
            <div
              ref={(el) => {
                if (el) tileTransformRefs.current.set(source.id, el);
                else tileTransformRefs.current.delete(source.id);
              }}
              onPointerMove={(e) => handleTileImagePointerMove(source.id, e)}
              className={`relative overflow-hidden rounded shadow-lg ring-1 ring-border/50 dark:shadow-2xl dark:ring-white/10 ${
                isPanning ? "" : "motion-safe:transition-transform motion-safe:duration-75"
              } ${
                isPanning
                  ? "cursor-grabbing"
                  : zoom > 1
                    ? "cursor-grab"
                    : loupeEnabled
                      ? "cursor-crosshair"
                      : "cursor-pointer"
              }`}
              style={{
                width: layout ? `${layout.tileWidth}px` : undefined,
                height: layout ? `${layout.tileHeight}px` : undefined,
              }}
            >
              <img
                src={source.url}
                alt={source.label}
                draggable={false}
                decoding="async"
                className="sdr-image block size-full object-contain"
              />
            </div>

            {loupeEnabled &&
              hoverPoint &&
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
                  nx={hoverPoint.nx}
                  ny={hoverPoint.ny}
                  loupeZoom={loupeZoom}
                  size={loupeSize}
                />
              )}

            <div className="pointer-events-none absolute inset-x-2 top-2 z-10 flex items-start justify-between gap-2">
              <Badge
                title={source.sublabel ? `${source.label} (${source.sublabel})` : source.label}
                className="pointer-events-none min-w-0 max-w-full border border-white/15 bg-black/75 text-[11px] font-medium text-white backdrop-blur-xs"
              >
                <span className="truncate">{source.label}</span>
                {isActive && (
                  <span className="ml-1 shrink-0 rounded bg-emerald-500/25 px-1 text-[9px] text-emerald-300">
                    Active
                  </span>
                )}
                {source.sublabel && (
                  <span className="ml-1.5 hidden truncate text-[10px] text-zinc-300 tabular-nums sm:inline">
                    {source.sublabel}
                  </span>
                )}
              </Badge>

              {(onInspectPair || (onActivateSource && !isActive)) && (
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  onDoubleClick={(e) => e.stopPropagation()}
                  className="pointer-events-auto flex shrink-0 items-center gap-1"
                >
                  {onInspectPair && source.id !== "original" && (
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="secondary"
                      aria-label={`Compare ${source.label} against Original in Slider`}
                      title="Compare vs Original in Slider"
                      onClick={() => onInspectPair(source.id)}
                      className="border border-white/15 bg-black/75 text-white hover:bg-black/90"
                    >
                      <SlidersHorizontal className="size-3" />
                    </Button>
                  )}
                  {onActivateSource && !isActive && (
                    <Button
                      type="button"
                      size="xs"
                      variant="secondary"
                      disabled={busySourceId !== null}
                      onClick={() => onActivateSource(source.id)}
                      className="h-6 border border-white/15 bg-black/75 px-2 text-[10px] font-medium text-white hover:bg-primary hover:text-primary-foreground"
                    >
                      {isBusy ? (
                        <Spinner className="size-3" />
                      ) : source.id === "original" ? (
                        <Undo2 className="size-3" />
                      ) : (
                        <Check className="size-3" />
                      )}
                      {source.id === "original" ? "Use Original" : "Use"}
                    </Button>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
