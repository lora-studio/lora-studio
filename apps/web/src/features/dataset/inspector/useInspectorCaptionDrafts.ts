import { useCallback, useMemo, useState } from "react";
import type { DatasetItem } from "@/lib/api";

interface DraftEntry {
  draft: string;
  baseCaption: string;
}

/**
 * Keeps unsaved right-inspector caption drafts in memory per item id.
 * Entries are keyed with the server caption they started from so external updates
 * (Auto-Tag, batch replace/clean, PhotoDetailView save) automatically invalidate stale drafts.
 */
export function useInspectorCaptionDrafts(
  activeDatasetId: string | null,
  allItemsById: Map<string, DatasetItem>,
) {
  const [drafts, setDrafts] = useState<Record<string, DraftEntry>>({});
  const [prevDatasetId, setPrevDatasetId] = useState<string | null>(activeDatasetId);

  if (activeDatasetId !== prevDatasetId) {
    setPrevDatasetId(activeDatasetId);
    setDrafts({});
  }

  const unsavedItemIds = useMemo(() => {
    const next = new Set<string>();
    for (const [itemId, entry] of Object.entries(drafts)) {
      const item = allItemsById.get(itemId);
      if (item && item.caption === entry.baseCaption && entry.draft !== item.caption) {
        next.add(itemId);
      }
    }
    return next;
  }, [allItemsById, drafts]);

  const getDraft = useCallback(
    (item: DatasetItem): string | undefined => {
      const entry = drafts[item.id];
      if (!entry) return undefined;
      if (item.caption !== entry.baseCaption || entry.draft === item.caption) {
        return undefined;
      }
      return entry.draft;
    },
    [drafts],
  );

  const setDraft = useCallback((itemId: string, nextDraft: string, savedCaption: string) => {
    setDrafts((prev) => {
      if (nextDraft === savedCaption) {
        if (!(itemId in prev)) return prev;
        const copy = { ...prev };
        delete copy[itemId];
        return copy;
      }
      return {
        ...prev,
        [itemId]: { draft: nextDraft, baseCaption: savedCaption },
      };
    });
  }, []);

  const clearDraft = useCallback((itemId: string) => {
    setDrafts((prev) => {
      if (!(itemId in prev)) return prev;
      const copy = { ...prev };
      delete copy[itemId];
      return copy;
    });
  }, []);

  return {
    getDraft,
    setDraft,
    clearDraft,
    unsavedItemIds,
  };
}
