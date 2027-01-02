import {
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { hasOpenPopupOverlay } from "@/lib/app/dom-overlays";

export interface CardMarqueeRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface UseCardMarqueeSelectionParams {
  contentRef: RefObject<HTMLDivElement | null>;
  cardSelector?: string;
  cardIdAttr?: string;
  selectedIds: Set<string>;
  onSetSelection: (ids: Set<string>, anchorId?: string | null) => void;
  onClearSelection: () => void;
  enabled?: boolean;
}

const DRAG_THRESHOLD_PX = 4;
const AUTOSCROLL_EDGE_PX = 36;
const AUTOSCROLL_SPEED_PX = 12;

function setsEqual(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false;
  for (const id of a) {
    if (!b.has(id)) return false;
  }
  return true;
}

/**
 * DOM-based rubber-band (marquee) selection for non-virtualized multi-section
 * card grids inside a Base UI ScrollArea.
 */
export function useCardMarqueeSelection({
  contentRef,
  cardSelector = "[data-project-card-id]",
  cardIdAttr = "data-project-card-id",
  selectedIds,
  onSetSelection,
  onClearSelection,
  enabled = true,
}: UseCardMarqueeSelectionParams) {
  const [marqueeRect, setMarqueeRect] = useState<CardMarqueeRect | null>(null);
  const lastSelectionRef = useRef<Set<string>>(selectedIds);
  const activeDragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    lastSelectionRef.current = selectedIds;
  }, [selectedIds]);

  useEffect(() => {
    return () => {
      activeDragCleanupRef.current?.();
      activeDragCleanupRef.current = null;
    };
  }, []);

  const computeAndApplyHits = useCallback(
    (contentEl: HTMLDivElement, rect: CardMarqueeRect, baseIds: Set<string>) => {
      const contentBounds = contentEl.getBoundingClientRect();
      const boxLeft = contentBounds.left + rect.left;
      const boxTop = contentBounds.top + rect.top;
      const boxRight = boxLeft + rect.width;
      const boxBottom = boxTop + rect.height;

      const nextIds = new Set<string>(baseIds);
      let lastHitId: string | null = null;
      const cards = contentEl.querySelectorAll<HTMLElement>(cardSelector);
      for (const card of cards) {
        const cardId = card.getAttribute(cardIdAttr);
        if (!cardId) continue;
        const cr = card.getBoundingClientRect();
        if (cr.right < boxLeft || cr.left > boxRight || cr.bottom < boxTop || cr.top > boxBottom) {
          continue;
        }
        nextIds.add(cardId);
        lastHitId = cardId;
      }

      if (!setsEqual(nextIds, lastSelectionRef.current)) {
        lastSelectionRef.current = nextIds;
        onSetSelection(nextIds, lastHitId);
      }
    },
    [cardIdAttr, cardSelector, onSetSelection],
  );

  const onCanvasPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!enabled || e.button !== 0) return;
      const contentEl = contentRef.current;
      if (!contentEl) return;

      const target = e.target;
      // Ignore synthetic events bubbled from React portals (e.g., card context/dropdown
      // menus mounted in document.body) and clicks while a popup overlay is open.
      if (!(target instanceof Element) || !contentEl.contains(target)) {
        return;
      }
      if (hasOpenPopupOverlay()) {
        return;
      }
      if (
        target.closest(cardSelector) ||
        target.closest("[data-marquee-ignore]") ||
        target.closest("button, a, input, textarea, select, [role='menuitem']")
      ) {
        return;
      }

      const scrollEl = contentEl.closest<HTMLElement>("[data-slot='scroll-area-viewport']");
      if (scrollEl) {
        const scrollRect = scrollEl.getBoundingClientRect();
        if (e.clientX >= scrollRect.left + scrollEl.clientWidth) return;
      }

      activeDragCleanupRef.current?.();
      activeDragCleanupRef.current = null;

      const startContentRect = contentEl.getBoundingClientRect();
      const anchorX = e.clientX - startContentRect.left;
      const anchorY = e.clientY - startContentRect.top;
      const additive = e.ctrlKey || e.metaKey || e.shiftKey;
      const baseIds = additive ? new Set(lastSelectionRef.current) : new Set<string>();

      let isDragging = false;
      let latestClientX = e.clientX;
      let latestClientY = e.clientY;
      let rafId: number | null = null;

      const updateBox = () => {
        const currentContentRect = contentEl.getBoundingClientRect();
        const currX = Math.max(
          0,
          Math.min(currentContentRect.width, latestClientX - currentContentRect.left),
        );
        const currY = Math.max(
          0,
          Math.min(currentContentRect.height, latestClientY - currentContentRect.top),
        );

        const rect: CardMarqueeRect = {
          left: Math.min(anchorX, currX),
          top: Math.min(anchorY, currY),
          width: Math.abs(currX - anchorX),
          height: Math.abs(currY - anchorY),
        };
        setMarqueeRect(rect);
        computeAndApplyHits(contentEl, rect, baseIds);
      };

      const stepAutoScroll = () => {
        if (!scrollEl) {
          rafId = null;
          return;
        }
        const sr = scrollEl.getBoundingClientRect();
        let dy = 0;
        if (latestClientY < sr.top + AUTOSCROLL_EDGE_PX) {
          dy = -AUTOSCROLL_SPEED_PX;
        } else if (latestClientY > sr.bottom - AUTOSCROLL_EDGE_PX) {
          dy = AUTOSCROLL_SPEED_PX;
        }
        if (dy !== 0) {
          const prev = scrollEl.scrollTop;
          scrollEl.scrollTop += dy;
          if (scrollEl.scrollTop !== prev) {
            updateBox();
          }
          rafId = requestAnimationFrame(stepAutoScroll);
        } else {
          rafId = null;
        }
      };

      const onPointerMove = (moveEvent: PointerEvent) => {
        latestClientX = moveEvent.clientX;
        latestClientY = moveEvent.clientY;
        if (!isDragging) {
          const dx = Math.abs(latestClientX - e.clientX);
          const dy = Math.abs(latestClientY - e.clientY);
          if (dx <= DRAG_THRESHOLD_PX && dy <= DRAG_THRESHOLD_PX) return;
          isDragging = true;
        }
        updateBox();
        if (rafId === null) {
          rafId = requestAnimationFrame(stepAutoScroll);
        }
      };

      const detachListeners = () => {
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerup", finish);
        window.removeEventListener("pointercancel", finish);
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
      };

      const cancelDrag = () => {
        detachListeners();
        setMarqueeRect(null);
        if (activeDragCleanupRef.current === cancelDrag) {
          activeDragCleanupRef.current = null;
        }
      };

      const finish = () => {
        detachListeners();
        if (activeDragCleanupRef.current === cancelDrag) {
          activeDragCleanupRef.current = null;
        }
        setMarqueeRect(null);
        if (!isDragging && !additive) {
          onClearSelection();
        }
      };

      activeDragCleanupRef.current = cancelDrag;
      window.addEventListener("pointermove", onPointerMove);
      window.addEventListener("pointerup", finish);
      window.addEventListener("pointercancel", finish);
    },
    [cardSelector, computeAndApplyHits, contentRef, enabled, onClearSelection],
  );

  return { marqueeRect, onCanvasPointerDown };
}
