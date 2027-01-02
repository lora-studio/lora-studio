import {
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type WheelEvent,
} from "react";
import { computeFittedStageSize } from "@/features/dataset/photo-detail/photoCropGeometry";

export interface HoverMetrics {
  nx: number;
  ny: number;
  anchorX: number;
  anchorY: number;
  imgWidth: number;
  imgHeight: number;
  containerWidth: number;
  containerHeight: number;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function computeDividerGeometry(
  viewportSize: { width: number; height: number },
  sliderDimensions: { width: number; height: number },
  pan: { x: number; y: number },
  zoom: number,
  splitPct: number,
) {
  const scaledW = sliderDimensions.width * zoom;
  const scaledH = sliderDimensions.height * zoom;
  const boxLeft = viewportSize.width / 2 + pan.x - scaledW / 2;
  const boxTop = viewportSize.height / 2 + pan.y - scaledH / 2;
  const x = boxLeft + (splitPct / 100) * scaledW;
  const visibleTop = Math.max(0, boxTop);
  const visibleBottom = Math.min(viewportSize.height, boxTop + scaledH);
  const height = Math.max(0, visibleBottom - visibleTop);
  const isOffscreenX = x < 8 || x > viewportSize.width - 8;
  return { scaledW, scaledH, boxLeft, boxTop, x, visibleTop, height, isOffscreenX };
}

interface UseCompareCanvasInteractionParams {
  viewMode: "slider" | "side-by-side";
  leftWidth: number;
  leftHeight: number;
  rightWidth: number;
  rightHeight: number;
  loupeEnabled: boolean;
  zoom: number;
  pan: { x: number; y: number };
  onAdjustZoom: (delta: number) => void;
  onSetZoom?: (zoom: number) => void;
  onPanChange: (pan: { x: number; y: number }) => void;
  onResetZoom: () => void;
}

export function useCompareCanvasInteraction({
  viewMode,
  leftWidth,
  leftHeight,
  rightWidth,
  rightHeight,
  loupeEnabled,
  zoom,
  pan,
  onAdjustZoom,
  onSetZoom,
  onPanChange,
  onResetZoom,
}: UseCompareCanvasInteractionParams) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const splitBoxRef = useRef<HTMLDivElement>(null);
  const dividerOverlayRef = useRef<HTMLDivElement>(null);
  const leftPaneOuterRef = useRef<HTMLDivElement>(null);
  const rightPaneOuterRef = useRef<HTMLDivElement>(null);
  const leftPaneRef = useRef<HTMLDivElement>(null);
  const rightPaneRef = useRef<HTMLDivElement>(null);

  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
  const [splitPct, setSplitPct] = useState(50);
  const [draggingSplit, setDraggingSplit] = useState(false);
  const [hoverMetrics, setHoverMetrics] = useState<HoverMetrics | null>(null);
  const [sidePaneOuterSize, setSidePaneOuterSize] = useState({ width: 0, height: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const zoomRef = useRef(zoom);
  const panRef = useRef(pan);
  const splitPctRef = useRef(splitPct);
  const viewportSizeRef = useRef(viewportSize);
  const sliderDimensionsRef = useRef<{ width: number; height: number } | null>(null);
  const prevSliderDimsRef = useRef<{ width: number; height: number } | null>(null);
  const dividerSnapRafRef = useRef<number | null>(null);

  const [prevViewMode, setPrevViewMode] = useState(viewMode);
  if (viewMode !== prevViewMode) {
    setPrevViewMode(viewMode);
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

  const getTransformTargets = useCallback((): HTMLDivElement[] => {
    return [splitBoxRef.current, leftPaneRef.current, rightPaneRef.current].filter(
      (el): el is HTMLDivElement => el !== null,
    );
  }, []);

  const applyDividerOverlay = useCallback(
    (nextPan: { x: number; y: number }, nextZoom: number, nextSplitPct: number) => {
      const overlayEl = dividerOverlayRef.current;
      const dims = sliderDimensionsRef.current;
      const vp = viewportSizeRef.current;
      if (!overlayEl || !dims || vp.width <= 0 || vp.height <= 0) return;
      const geom = computeDividerGeometry(vp, dims, nextPan, nextZoom, nextSplitPct);
      overlayEl.style.transform = `translate3d(${geom.x}px, ${geom.visibleTop}px, 0)`;
      overlayEl.style.height = `${geom.height}px`;
    },
    [],
  );

  const applyCompareTransforms = useCallback(
    (nextPan: { x: number; y: number }, nextZoom: number) => {
      const transform = `translate3d(${nextPan.x}px, ${nextPan.y}px, 0) scale(${nextZoom})`;
      for (const el of getTransformTargets()) {
        el.style.transform = transform;
      }
      applyDividerOverlay(nextPan, nextZoom, splitPctRef.current);
    },
    [applyDividerOverlay, getTransformTargets],
  );

  useLayoutEffect(() => {
    const drag = panDragRef.current;
    if (drag) {
      panDragRef.current = null;
      if (drag.captureEl.hasPointerCapture(drag.pointerId)) {
        drag.captureEl.releasePointerCapture(drag.pointerId);
      }
    }
    for (const el of getTransformTargets()) {
      el.style.transition = "";
      el.style.willChange = "";
    }
    const overlayEl = dividerOverlayRef.current;
    if (overlayEl) {
      overlayEl.style.transition = "";
      overlayEl.style.willChange = "";
    }
  }, [getTransformTargets, viewMode]);

  useLayoutEffect(() => {
    zoomRef.current = zoom;
    splitPctRef.current = splitPct;
    const activePan = panDragRef.current ? panRef.current : pan;
    if (!panDragRef.current) {
      panRef.current = pan;
    }
    applyCompareTransforms(activePan, zoom);
  }, [applyCompareTransforms, pan, splitPct, viewMode, zoom]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      setViewportSize({ width: rect.width, height: rect.height });
      const paneEl = leftPaneOuterRef.current;
      if (paneEl) {
        const paneRect = paneEl.getBoundingClientRect();
        setSidePaneOuterSize({ width: paneRect.width, height: paneRect.height });
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [viewMode]);

  const refWidth = Math.max(leftWidth, rightWidth, 1);
  const refHeight = Math.max(leftHeight, rightHeight, 1);

  const sliderDimensions = useMemo(
    () => computeFittedStageSize(viewportSize.width, viewportSize.height, refWidth, refHeight),
    [viewportSize.width, viewportSize.height, refWidth, refHeight],
  );

  useLayoutEffect(() => {
    viewportSizeRef.current = viewportSize;
    sliderDimensionsRef.current = sliderDimensions;
    const prevDims = prevSliderDimsRef.current;
    const dimsChanged =
      prevDims !== null &&
      sliderDimensions !== null &&
      (prevDims.width !== sliderDimensions.width || prevDims.height !== sliderDimensions.height);
    prevSliderDimsRef.current = sliderDimensions;

    const overlayEl = dividerOverlayRef.current;
    if (dimsChanged && overlayEl) {
      overlayEl.style.transition = "none";
      if (dividerSnapRafRef.current !== null) {
        cancelAnimationFrame(dividerSnapRafRef.current);
      }
      dividerSnapRafRef.current = requestAnimationFrame(() => {
        dividerSnapRafRef.current = null;
        if (dividerOverlayRef.current && !panDragRef.current) {
          dividerOverlayRef.current.style.transition = "";
        }
      });
    }

    const activePan = panDragRef.current ? panRef.current : pan;
    applyDividerOverlay(activePan, zoomRef.current, splitPctRef.current);

    return () => {
      if (dividerSnapRafRef.current !== null) {
        cancelAnimationFrame(dividerSnapRafRef.current);
        dividerSnapRafRef.current = null;
      }
    };
  }, [applyDividerOverlay, pan, sliderDimensions, viewportSize]);

  const hasDividerGeometry = Boolean(
    sliderDimensions && viewportSize.width > 0 && viewportSize.height > 0,
  );

  const isDividerOffscreenX = useMemo(() => {
    if (zoom <= 1 || !sliderDimensions || viewportSize.width <= 0 || viewportSize.height <= 0) {
      return false;
    }
    return computeDividerGeometry(viewportSize, sliderDimensions, pan, zoom, splitPct).isOffscreenX;
  }, [pan, sliderDimensions, splitPct, viewportSize, zoom]);

  const centerSplitInViewport = useCallback(() => {
    const dims = sliderDimensionsRef.current;
    const vp = viewportSizeRef.current;
    if (!dims || vp.width <= 0 || vp.height <= 0) return;
    const geom = computeDividerGeometry(
      vp,
      dims,
      panRef.current,
      zoomRef.current,
      splitPctRef.current,
    );
    if (geom.scaledW <= 0) return;
    const pct = clamp01((vp.width / 2 - geom.boxLeft) / geom.scaledW) * 100;
    setSplitPct(Math.round(pct * 2) / 2);
  }, []);

  const sidePaneDimensions = useMemo(
    () =>
      computeFittedStageSize(
        Math.max(0, (viewportSize.width - 12) / 2),
        viewportSize.height,
        refWidth,
        refHeight,
      ),
    [viewportSize.width, viewportSize.height, refWidth, refHeight],
  );

  const updateSplitFromClientX = useCallback((clientX: number) => {
    const box = splitBoxRef.current;
    if (!box) return;
    const rect = box.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = clamp01((clientX - rect.left) / rect.width) * 100;
    setSplitPct(Math.round(pct * 2) / 2);
  }, []);

  const updateHoverMetrics = useCallback(
    (
      box: HTMLDivElement | null,
      outer: HTMLDivElement | null,
      clientX: number,
      clientY: number,
    ) => {
      if (panDragRef.current) return;
      if (!loupeEnabled || !box || !outer) {
        setHoverMetrics(null);
        return;
      }
      const boxRect = box.getBoundingClientRect();
      const outerRect = outer.getBoundingClientRect();
      if (
        boxRect.width <= 0 ||
        boxRect.height <= 0 ||
        outerRect.width <= 0 ||
        outerRect.height <= 0
      ) {
        return;
      }
      setHoverMetrics({
        nx: clamp01((clientX - boxRect.left) / boxRect.width),
        ny: clamp01((clientY - boxRect.top) / boxRect.height),
        anchorX: clientX - outerRect.left,
        anchorY: clientY - outerRect.top,
        imgWidth: boxRect.width,
        imgHeight: boxRect.height,
        containerWidth: outerRect.width,
        containerHeight: outerRect.height,
      });
    },
    [loupeEnabled],
  );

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

  const startPanDrag = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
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
      for (const el of getTransformTargets()) {
        el.style.transition = "none";
        el.style.willChange = "transform";
      }
      const overlayEl = dividerOverlayRef.current;
      if (overlayEl) {
        overlayEl.style.transition = "none";
        overlayEl.style.willChange = "transform";
      }
      setHoverMetrics(null);
      setIsPanning(true);
    },
    [getTransformTargets],
  );

  const movePanDrag = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      const drag = panDragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      const nextPan = {
        x: drag.origX + (e.clientX - drag.startX),
        y: drag.origY + (e.clientY - drag.startY),
      };
      panRef.current = nextPan;
      applyCompareTransforms(nextPan, zoomRef.current);
    },
    [applyCompareTransforms],
  );

  const endPanDrag = useCallback(
    (e?: PointerEvent<HTMLDivElement>) => {
      const drag = panDragRef.current;
      if (!drag) return;
      if (e && drag.pointerId !== e.pointerId) return;
      panDragRef.current = null;
      if (drag.captureEl.hasPointerCapture(drag.pointerId)) {
        drag.captureEl.releasePointerCapture(drag.pointerId);
      }
      for (const el of getTransformTargets()) {
        el.style.willChange = "";
        el.style.transition = "";
      }
      const overlayEl = dividerOverlayRef.current;
      if (overlayEl) {
        overlayEl.style.willChange = "";
        overlayEl.style.transition = "";
      }
      setIsPanning(false);
      const finalPan = panRef.current;
      if (finalPan.x !== pan.x || finalPan.y !== pan.y) {
        onPanChange({ x: finalPan.x, y: finalPan.y });
      }
    },
    [getTransformTargets, onPanChange, pan.x, pan.y],
  );

  const handleDividerKeyDown = useCallback((e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      setSplitPct((v) => Math.max(0, Math.round((v - 5) * 2) / 2));
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      setSplitPct((v) => Math.min(100, Math.round((v + 5) * 2) / 2));
    } else if (e.key === "Home") {
      e.preventDefault();
      setSplitPct(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setSplitPct(100);
    }
  }, []);

  return {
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
    handleDividerKeyDown,
  };
}
