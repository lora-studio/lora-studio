import type { PointerEvent, WheelEvent } from "react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { computeFittedStageSize } from "@/features/dataset/photo-detail/photoCropGeometry";

interface UsePhotoViewportParams {
  itemSyncKey: string;
  imageWidth: number;
  imageHeight: number;
  toolMode: "view" | "crop" | "compare";
  showFilmstrip: boolean;
}

/**
 * Manage stage viewport sizing (ResizeObserver) plus view-mode zoom and pan interactions.
 */
export function usePhotoViewport({
  itemSyncKey,
  imageWidth,
  imageHeight,
  toolMode,
  showFilmstrip,
}: UsePhotoViewportParams) {
  const stageViewportRef = useRef<HTMLDivElement>(null);
  const stageTransformRef = useRef<HTMLDivElement>(null);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const el = stageViewportRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      setStageSize({ width: rect.width, height: rect.height });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [toolMode, showFilmstrip]);

  const fittedDimensions = useMemo(
    () => computeFittedStageSize(stageSize.width, stageSize.height, imageWidth, imageHeight),
    [stageSize.width, stageSize.height, imageWidth, imageHeight],
  );

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const zoomRef = useRef(zoom);
  const panRef = useRef(pan);
  const prevSyncKeyRef = useRef(itemSyncKey);

  const [prevSyncKey, setPrevSyncKey] = useState(itemSyncKey);
  if (itemSyncKey !== prevSyncKey) {
    setPrevSyncKey(itemSyncKey);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setIsPanning(false);
  }

  const panDragRef = useRef<{
    pointerId: number;
    captureEl: HTMLDivElement;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const applyStageTransform = useCallback((nextPan: { x: number; y: number }, nextZoom: number) => {
    const el = stageTransformRef.current;
    if (!el) return;
    el.style.transform = `translate3d(${nextPan.x}px, ${nextPan.y}px, 0) scale(${nextZoom})`;
  }, []);

  const cancelActiveDrag = useCallback(() => {
    const drag = panDragRef.current;
    if (drag) {
      panDragRef.current = null;
      if (drag.captureEl.hasPointerCapture(drag.pointerId)) {
        drag.captureEl.releasePointerCapture(drag.pointerId);
      }
    }
    const el = stageTransformRef.current;
    if (el) {
      el.style.transition = "";
      el.style.willChange = "";
    }
  }, []);

  useLayoutEffect(() => {
    if (prevSyncKeyRef.current !== itemSyncKey) {
      prevSyncKeyRef.current = itemSyncKey;
      zoomRef.current = 1;
      panRef.current = { x: 0, y: 0 };
    }
    cancelActiveDrag();
  }, [cancelActiveDrag, itemSyncKey, toolMode]);

  useLayoutEffect(() => {
    zoomRef.current = zoom;
    const activePan = panDragRef.current ? panRef.current : pan;
    if (!panDragRef.current) {
      panRef.current = pan;
    }
    applyStageTransform(activePan, zoom);
  }, [applyStageTransform, pan, toolMode, zoom]);

  const setZoomExact = useCallback(
    (nextZoom: number) => {
      const clamped = Math.max(0.25, Math.min(4, Number(nextZoom.toFixed(2))));
      zoomRef.current = clamped;
      setZoom(clamped);
      if (clamped <= 1) {
        cancelActiveDrag();
        panRef.current = { x: 0, y: 0 };
        setIsPanning(false);
        setPan({ x: 0, y: 0 });
      }
    },
    [cancelActiveDrag],
  );

  const adjustZoom = useCallback(
    (delta: number) => {
      setZoomExact(zoomRef.current + delta);
    },
    [setZoomExact],
  );

  const zoomInStep = useCallback(() => {
    adjustZoom(0.25);
  }, [adjustZoom]);

  const resetZoom = useCallback(() => {
    setZoomExact(1);
  }, [setZoomExact]);

  const onStageWheel = useCallback(
    (e: WheelEvent<HTMLDivElement>) => {
      if (!e.ctrlKey && Math.abs(e.deltaY) < 4) return;
      adjustZoom(e.deltaY < 0 ? 0.15 : -0.15);
    },
    [adjustZoom],
  );

  const onStagePointerDown = useCallback((e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || zoomRef.current <= 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    panDragRef.current = {
      pointerId: e.pointerId,
      captureEl: e.currentTarget,
      startX: e.clientX,
      startY: e.clientY,
      origX: panRef.current.x,
      origY: panRef.current.y,
    };
    const el = stageTransformRef.current;
    if (el) {
      el.style.transition = "none";
      el.style.willChange = "transform";
    }
    setIsPanning(true);
  }, []);

  const onStagePointerMove = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      const drag = panDragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      const nextPan = {
        x: drag.origX + (e.clientX - drag.startX),
        y: drag.origY + (e.clientY - drag.startY),
      };
      panRef.current = nextPan;
      applyStageTransform(nextPan, zoomRef.current);
    },
    [applyStageTransform],
  );

  const onStagePointerUp = useCallback((e: PointerEvent<HTMLDivElement>) => {
    const drag = panDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    panDragRef.current = null;
    if (drag.captureEl.hasPointerCapture(drag.pointerId)) {
      drag.captureEl.releasePointerCapture(drag.pointerId);
    }
    const el = stageTransformRef.current;
    if (el) {
      el.style.willChange = "";
      el.style.transition = "";
    }
    setIsPanning(false);
    const finalPan = panRef.current;
    setPan((prev) =>
      prev.x === finalPan.x && prev.y === finalPan.y ? prev : { x: finalPan.x, y: finalPan.y },
    );
  }, []);

  const onStageDoubleClick = useCallback(() => {
    if (zoomRef.current === 1) {
      setZoomExact(2);
    } else {
      resetZoom();
    }
  }, [resetZoom, setZoomExact]);

  return {
    stageViewportRef,
    stageTransformRef,
    fittedDimensions,
    zoom,
    setZoom: setZoomExact,
    pan,
    setPan,
    isPanning: toolMode === "view" && isPanning,
    adjustZoom,
    zoomInStep,
    resetZoom,
    onStageWheel,
    onStagePointerDown,
    onStagePointerMove,
    onStagePointerUp,
    onStageDoubleClick,
  };
}
