import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { hasOpenPopupOverlay } from "@/lib/app/dom-overlays";

interface UseCardGridSelectionParams {
  orderedIds: readonly string[];
  enabled: boolean;
  hasBlockingModal?: boolean;
}

/**
 * Reusable single/multi/range card selection with Ctrl+A and Escape shortcuts.
 * Derives visible selection from `orderedIds` so filtered-out or deleted items
 * never remain selected without synchronizing state inside an effect.
 */
export function useCardGridSelection({
  orderedIds,
  enabled,
  hasBlockingModal = false,
}: UseCardGridSelectionParams) {
  const [rawSelectedIds, setRawSelectedIds] = useState<Set<string>>(() => new Set());
  const lastClickedRef = useRef<string | null>(null);

  const selectedIds = useMemo(() => {
    if (rawSelectedIds.size === 0 || orderedIds.length === 0) {
      return new Set<string>();
    }
    const valid = new Set(orderedIds);
    const next = new Set<string>();
    for (const id of rawSelectedIds) {
      if (valid.has(id)) next.add(id);
    }
    return next;
  }, [orderedIds, rawSelectedIds]);

  const setSelection = useCallback((next: Set<string>, anchorId?: string | null) => {
    setRawSelectedIds(new Set(next));
    if (anchorId !== undefined) {
      lastClickedRef.current = anchorId;
    }
  }, []);

  const clearSelection = useCallback(() => {
    setRawSelectedIds(new Set());
    lastClickedRef.current = null;
  }, []);

  const selectAll = useCallback(() => {
    setRawSelectedIds(new Set(orderedIds));
    if (orderedIds.length > 0) {
      lastClickedRef.current = orderedIds[orderedIds.length - 1];
    }
  }, [orderedIds]);

  const handleSelect = useCallback(
    (id: string, opts: { multi: boolean; range: boolean }) => {
      if (opts.range && lastClickedRef.current) {
        const idxA = orderedIds.indexOf(lastClickedRef.current);
        const idxB = orderedIds.indexOf(id);
        if (idxA !== -1 && idxB !== -1) {
          const [start, end] = idxA < idxB ? [idxA, idxB] : [idxB, idxA];
          const valid = new Set(orderedIds);
          setRawSelectedIds((prev) => {
            const next = new Set<string>();
            for (const existing of prev) {
              if (valid.has(existing)) next.add(existing);
            }
            for (let i = start; i <= end; i++) {
              next.add(orderedIds[i]);
            }
            return next;
          });
          return;
        }
      }

      if (opts.multi) {
        const valid = new Set(orderedIds);
        setRawSelectedIds((prev) => {
          const next = new Set<string>();
          for (const existing of prev) {
            if (valid.has(existing)) next.add(existing);
          }
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return next;
        });
        lastClickedRef.current = id;
        return;
      }

      setRawSelectedIds(new Set([id]));
      lastClickedRef.current = id;
    },
    [orderedIds],
  );

  useEffect(() => {
    if (!enabled || hasBlockingModal) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === "TEXTAREA" || target.tagName === "INPUT" || target.isContentEditable);
      if (isEditable) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
        if (orderedIds.length === 0) return;
        e.preventDefault();
        setRawSelectedIds(new Set(orderedIds));
        lastClickedRef.current = orderedIds[orderedIds.length - 1];
      } else if (e.key === "Escape" && selectedIds.size > 0) {
        if (hasOpenPopupOverlay()) return;
        e.preventDefault();
        setRawSelectedIds(new Set());
        lastClickedRef.current = null;
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [enabled, hasBlockingModal, orderedIds, selectedIds.size]);

  return {
    selectedIds,
    setSelection,
    clearSelection,
    selectAll,
    handleSelect,
  };
}
