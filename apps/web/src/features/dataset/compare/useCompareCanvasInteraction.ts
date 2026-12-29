import {
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useEffect,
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
  const leftPaneOuterRef = useRef<HTMLDivElement>(null);
  const rightPaneOuterRef = useRef<HTMLDivElement>(null);
  const leftPaneRef = useRef<HTMLDivElement>(null);
  const rightPaneRef = useRef<HTMLDivElement>(null);

  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
  const [splitPct, setSplitPct] = useState(50);
  const [draggingSplit, setDraggingSplit] = useState(false);
  const [hoverMetrics, setHoverMetrics] = useState<HoverMetrics | null>(null);
  const [sidePaneOuterSize, setSidePaneOuterSize] = useState({ width: 0, height: 0 });

  const panDragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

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
      if (e.button !== 0 || zoom <= 1) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      panDragRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        origX: pan.x,
        origY: pan.y,
      };
    },
    [pan.x, pan.y, zoom],
  );

  const movePanDrag = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      if (!panDragRef.current) return;
      onPanChange({
        x: panDragRef.current.origX + (e.clientX - panDragRef.current.startX),
        y: panDragRef.current.origY + (e.clientY - panDragRef.current.startY),
      });
    },
    [onPanChange],
  );

  const endPanDrag = useCallback(() => {
    panDragRef.current = null;
  }, []);

  const handleSliderKeyDown = useCallback((e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home" || e.key === "End") {
      e.stopPropagation();
    }
  }, []);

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
    updateSplitFromClientX,
    updateHoverMetrics,
    handleWheel,
    handleDoubleClick,
    startPanDrag,
    movePanDrag,
    endPanDrag,
    handleSliderKeyDown,
    handleDividerKeyDown,
  };
}
