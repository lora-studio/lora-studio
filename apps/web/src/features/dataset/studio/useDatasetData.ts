import type { RefObject } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { InspectorTab } from "@/features/dataset/inspector/DatasetInspector";
import {
  api,
  type BatchUndoStatus,
  type BucketDistributionResponse,
  type DatasetAnalyticsResponse,
  type DatasetItem,
  type DatasetSummary,
  type TagFrequency,
  type TagFrequencyMode,
  type TrashListResponse,
} from "@/lib/api";
import { PROJECT_SUMMARY_CHANGED_EVENT } from "@/lib/app/jobs-events";
import { CACHE_KEYS, fetchWithCache } from "@/lib/app/query-cache";
import type { DatasetViewMode, StudioRoute } from "@/lib/app/router";
import { findChangedMediaItemIds } from "./datasetMediaSync";
import { useDatasetFilters } from "./useDatasetFilters";
import { useDatasetRouteSync } from "./useDatasetRouteSync";

interface UseDatasetDataParams {
  routeDatasetId: string | null;
  routeItemId: string | null;
  viewMode: DatasetViewMode;
  inspectorTab: InspectorTab;
  isActiveTab: boolean;
  onNavigateRoute: (route: StudioRoute, options?: { replace?: boolean }) => void;
  onPruneSelectionRef: RefObject<((validIds: Set<string>) => void) | null>;
}

/**
 * Manage dataset list, filtered items, deep-linked item fetch, metadata, filters, and storage sync.
 */
export function useDatasetData({
  routeDatasetId,
  routeItemId,
  viewMode,
  inspectorTab,
  isActiveTab,
  onNavigateRoute,
  onPruneSelectionRef,
}: UseDatasetDataParams) {
  const [datasets, setDatasets] = useState<DatasetSummary[]>([]);
  const [datasetsLoaded, setDatasetsLoaded] = useState(false);
  const [trash, setTrash] = useState<TrashListResponse | null>(null);

  const [items, setItems] = useState<DatasetItem[]>([]);
  const [allItems, setAllItems] = useState<DatasetItem[]>([]);
  const [loadedDatasetId, setLoadedDatasetId] = useState<string | null>(null);
  const [loadedAllItemsDatasetId, setLoadedAllItemsDatasetId] = useState<string | null>(null);
  const [loadingItems, setLoadingItems] = useState(false);
  const [directItem, setDirectItem] = useState<DatasetItem | null>(null);
  const [loadingDirectItem, setLoadingDirectItem] = useState(false);
  const [tags, setTags] = useState<TagFrequency[]>([]);
  const [tagMode, setTagMode] = useState<TagFrequencyMode>("tags");
  const [buckets, setBuckets] = useState<BucketDistributionResponse | null>(null);
  const [analytics, setAnalytics] = useState<DatasetAnalyticsResponse | null>(null);
  const [undoStatus, setUndoStatus] = useState<BatchUndoStatus>({
    can_undo: false,
    label: "",
    affected_count: 0,
  });
  const [imageRevisions, setImageRevisions] = useState<Record<string, number>>({});

  const filters = useDatasetFilters();

  const [prevRouteDatasetId, setPrevRouteDatasetId] = useState<string | null>(routeDatasetId);
  if (routeDatasetId !== prevRouteDatasetId) {
    setPrevRouteDatasetId(routeDatasetId);
    setItems([]);
    setAllItems([]);
    setDirectItem(null);
    setTags([]);
    setBuckets(null);
    setAnalytics(null);
    setUndoStatus({ can_undo: false, label: "", affected_count: 0 });
    setLoadedDatasetId(null);
    setLoadedAllItemsDatasetId(null);
    setLoadingItems(Boolean(routeDatasetId));
    filters.resetFiltersImmediate();
  }

  const activeDataset = useMemo(
    () => datasets.find((d) => d.id === routeDatasetId) ?? null,
    [datasets, routeDatasetId],
  );

  const itemsById = useMemo(() => new Map(items.map((it) => [it.id, it])), [items]);
  const allItemsById = useMemo(() => new Map(allItems.map((it) => [it.id, it])), [allItems]);
  const itemsByIdRef = useRef<Map<string, DatasetItem>>(new Map());
  const allItemsByIdRef = useRef<Map<string, DatasetItem>>(new Map());
  useEffect(() => {
    itemsByIdRef.current = itemsById;
  }, [itemsById]);
  useEffect(() => {
    allItemsByIdRef.current = allItemsById;
  }, [allItemsById]);

  const lastLiveDatasetSyncRef = useRef(0);
  const wasActiveTabRef = useRef(isActiveTab);

  const detailItem = useMemo(() => {
    if (!routeItemId) return null;
    return (
      itemsById.get(routeItemId) ??
      allItemsById.get(routeItemId) ??
      (directItem?.id === routeItemId ? directItem : null)
    );
  }, [routeItemId, itemsById, allItemsById, directItem]);

  const bumpImageRevision = useCallback((itemId: string) => {
    setImageRevisions((prev) => ({ ...prev, [itemId]: (prev[itemId] ?? 0) + 1 }));
  }, []);

  const bumpChangedMediaRevisions = useCallback((nextItems: DatasetItem[]) => {
    const changed = findChangedMediaItemIds(allItemsByIdRef.current, nextItems);
    if (changed.length === 0) return;
    setImageRevisions((prev) => {
      const next = { ...prev };
      for (const id of changed) next[id] = (next[id] ?? 0) + 1;
      return next;
    });
  }, []);

  const pruneValidItems = useCallback(
    (validList: DatasetItem[]) => {
      const validIds = new Set(validList.map((it) => it.id));
      onPruneSelectionRef.current?.(validIds);
      setDirectItem((prev) => (prev && !validIds.has(prev.id) ? null : prev));
    },
    [onPruneSelectionRef],
  );

  const replaceUpdatedItem = useCallback((updated: DatasetItem) => {
    setItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
    setAllItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
    setDirectItem((prev) => (prev?.id === updated.id ? updated : prev));
  }, []);

  const mountedRef = useRef(true);
  const activeDatasetIdRef = useRef<string | null>(routeDatasetId);
  const datasetsReqIdRef = useRef(0);
  const trashReqIdRef = useRef(0);
  const allItemsReqIdRef = useRef(0);
  const itemsReqIdRef = useRef(0);
  const metaReqIdRef = useRef(0);

  useEffect(() => {
    activeDatasetIdRef.current = routeDatasetId;
  }, [routeDatasetId]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      datasetsReqIdRef.current += 1;
      trashReqIdRef.current += 1;
      allItemsReqIdRef.current += 1;
      itemsReqIdRef.current += 1;
      metaReqIdRef.current += 1;
    };
  }, []);

  const loadDatasets = useCallback(async (options?: { force?: boolean }) => {
    const reqId = ++datasetsReqIdRef.current;
    try {
      const list = await fetchWithCache(CACHE_KEYS.datasets, () => api.listDatasets(), {
        force: options?.force ?? true,
      });
      if (!mountedRef.current || reqId !== datasetsReqIdRef.current) return;
      setDatasets(list);
      setDatasetsLoaded(true);
    } catch {
      // handled by global connection status
    }
  }, []);

  const loadTrash = useCallback(async () => {
    const reqId = ++trashReqIdRef.current;
    try {
      const data = await api.listTrashedDatasets();
      if (!mountedRef.current || reqId !== trashReqIdRef.current) return;
      setTrash(data);
    } catch {
      // ignore transient error
    }
  }, []);

  const queryRef = useRef({
    debouncedSearch: filters.debouncedSearch,
    activeTagFilter: filters.activeTagFilter,
    qualityFilter: filters.qualityFilter,
    sortBy: filters.sortBy,
    tagMode,
    loadedAllItemsDatasetId,
  });
  useEffect(() => {
    queryRef.current = {
      debouncedSearch: filters.debouncedSearch,
      activeTagFilter: filters.activeTagFilter,
      qualityFilter: filters.qualityFilter,
      sortBy: filters.sortBy,
      tagMode,
      loadedAllItemsDatasetId,
    };
  });

  const loadDatasetItems = useCallback(
    async (datasetId: string) => {
      const reqId = ++itemsReqIdRef.current;
      const {
        debouncedSearch: qSearch,
        activeTagFilter: qTag,
        qualityFilter: qQuality,
        sortBy: qSort,
        loadedAllItemsDatasetId: cachedAllId,
      } = queryRef.current;
      const hasFilters = Boolean(qSearch.trim() || qTag || qQuality !== "all");
      if (cachedAllId !== datasetId) {
        setLoadingItems(true);
      }
      try {
        const itemList = await api.listItems(datasetId, {
          search: qSearch.trim() || undefined,
          tag: qTag ?? undefined,
          quality_filter: qQuality !== "all" ? qQuality : undefined,
          sort_by: qSort !== "default" ? qSort : undefined,
        });
        if (
          !mountedRef.current ||
          reqId !== itemsReqIdRef.current ||
          activeDatasetIdRef.current !== datasetId
        ) {
          return;
        }
        if (cachedAllId === datasetId) {
          bumpChangedMediaRevisions(itemList);
        }
        setItems(itemList);
        if (!hasFilters) {
          setAllItems(itemList);
          setLoadedAllItemsDatasetId(datasetId);
          pruneValidItems(itemList);
        } else if (cachedAllId !== datasetId) {
          const unfiltered = await api.listItems(datasetId);
          if (
            !mountedRef.current ||
            reqId !== itemsReqIdRef.current ||
            activeDatasetIdRef.current !== datasetId
          ) {
            return;
          }
          setAllItems(unfiltered);
          setLoadedAllItemsDatasetId(datasetId);
          pruneValidItems(unfiltered);
        }
        setLoadedDatasetId(datasetId);
      } catch {
        // ignore transient error
      } finally {
        if (mountedRef.current && reqId === itemsReqIdRef.current) {
          setLoadingItems(false);
        }
      }
    },
    [bumpChangedMediaRevisions, pruneValidItems],
  );

  const loadDatasetMeta = useCallback(async (datasetId: string, mode: TagFrequencyMode) => {
    const reqId = ++metaReqIdRef.current;
    try {
      const [tagList, bucketDist, analyticsData, undoState] = await Promise.all([
        api.getDatasetTags(datasetId, mode),
        api.getDatasetBuckets(datasetId),
        api.getDatasetAnalytics(datasetId),
        api.getBatchUndoStatus(datasetId),
      ]);
      if (
        !mountedRef.current ||
        reqId !== metaReqIdRef.current ||
        activeDatasetIdRef.current !== datasetId
      ) {
        return;
      }
      setTags(tagList);
      setBuckets(bucketDist);
      setAnalytics(analyticsData);
      setUndoStatus(undoState);
    } catch {
      // ignore transient error
    }
  }, []);

  const loadDatasetContents = useCallback(
    async (datasetId: string) => {
      const {
        debouncedSearch: qSearch,
        activeTagFilter: qTag,
        qualityFilter: qQuality,
      } = queryRef.current;
      const hasFilters = Boolean(qSearch.trim() || qTag || qQuality !== "all");
      const allReqId = hasFilters ? ++allItemsReqIdRef.current : 0;
      await Promise.all([
        loadDatasetItems(datasetId),
        loadDatasetMeta(datasetId, queryRef.current.tagMode),
        hasFilters
          ? api
              .listItems(datasetId)
              .then((unfiltered) => {
                if (
                  mountedRef.current &&
                  allReqId === allItemsReqIdRef.current &&
                  activeDatasetIdRef.current === datasetId &&
                  queryRef.current.loadedAllItemsDatasetId === datasetId
                ) {
                  bumpChangedMediaRevisions(unfiltered);
                  setAllItems(unfiltered);
                  pruneValidItems(unfiltered);
                }
              })
              .catch(() => {})
          : Promise.resolve(),
      ]);
    },
    [bumpChangedMediaRevisions, loadDatasetItems, loadDatasetMeta, pruneValidItems],
  );

  const hasItemInList = Boolean(
    routeItemId &&
    (itemsById.has(routeItemId) || allItemsById.has(routeItemId) || directItem?.id === routeItemId),
  );

  // Fetch deep-linked photo directly if it isn't in the current items list yet
  useEffect(() => {
    if (!routeDatasetId || !routeItemId || hasItemInList) {
      return;
    }
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) setLoadingDirectItem(true);
    });
    void api
      .getItem(routeDatasetId, routeItemId)
      .then((fetched) => {
        if (!cancelled) setDirectItem(fetched);
      })
      .catch(() => {
        if (!cancelled) setDirectItem(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingDirectItem(false);
      });
    return () => {
      cancelled = true;
      setLoadingDirectItem(false);
    };
  }, [routeDatasetId, routeItemId, hasItemInList]);

  useDatasetRouteSync({
    isActiveTab,
    datasetsLoaded,
    datasets,
    routeDatasetId,
    routeItemId,
    activeDataset,
    detailItem,
    viewMode,
    inspectorTab,
    onNavigateRoute,
  });

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadDatasets();
      void loadTrash();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadDatasets, loadTrash]);

  useEffect(() => {
    const handleProjectSummaryChanged = () => {
      void loadDatasets({ force: false });
      void loadTrash();
    };
    window.addEventListener(PROJECT_SUMMARY_CHANGED_EVENT, handleProjectSummaryChanged);
    return () => {
      window.removeEventListener(PROJECT_SUMMARY_CHANGED_EVENT, handleProjectSummaryChanged);
    };
  }, [loadDatasets, loadTrash]);

  useEffect(() => {
    const wasActive = wasActiveTabRef.current;
    wasActiveTabRef.current = isActiveTab;
    if (!isActiveTab || wasActive) return;
    void loadDatasets({ force: true });
    void loadTrash();
    if (routeDatasetId && queryRef.current.loadedAllItemsDatasetId === routeDatasetId) {
      void loadDatasetContents(routeDatasetId);
    }
  }, [isActiveTab, loadDatasets, loadTrash, loadDatasetContents, routeDatasetId]);

  useEffect(() => {
    if (!routeDatasetId) return;
    const id = window.setTimeout(() => {
      void loadDatasetMeta(routeDatasetId, tagMode);
    }, 0);
    return () => {
      window.clearTimeout(id);
      metaReqIdRef.current += 1;
    };
  }, [routeDatasetId, tagMode, loadDatasetMeta]);

  useEffect(() => {
    if (!routeDatasetId) return;
    const id = window.setTimeout(() => {
      void loadDatasetItems(routeDatasetId);
    }, 0);
    return () => {
      window.clearTimeout(id);
      itemsReqIdRef.current += 1;
    };
  }, [
    routeDatasetId,
    filters.debouncedSearch,
    filters.activeTagFilter,
    filters.qualityFilter,
    filters.sortBy,
    loadDatasetItems,
  ]);

  const applyLiveItemUpdate = useCallback(
    (datasetId: string, updated: DatasetItem) => {
      const existing = itemsByIdRef.current.get(updated.id);
      const isTagged = updated.caption.trim() !== "" && updated.status !== "excluded";

      // Update ref synchronously so duplicate SSE events from modal + background stream don't double-count
      const nextMap = new Map(itemsByIdRef.current);
      nextMap.set(updated.id, updated);
      itemsByIdRef.current = nextMap;
      const nextAllMap = new Map(allItemsByIdRef.current);
      nextAllMap.set(updated.id, updated);
      allItemsByIdRef.current = nextAllMap;

      setItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
      setAllItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
      setDirectItem((prev) => (prev?.id === updated.id ? updated : prev));

      if (existing) {
        const wasTagged = existing.caption.trim() !== "" && existing.status !== "excluded";
        const delta = (isTagged ? 1 : 0) - (wasTagged ? 1 : 0);
        if (delta !== 0) {
          setDatasets((prev) =>
            prev.map((ds) =>
              ds.id === datasetId
                ? {
                    ...ds,
                    tagged_count: Math.max(0, Math.min(ds.item_count, ds.tagged_count + delta)),
                  }
                : ds,
            ),
          );
        }
      } else {
        const now = Date.now();
        if (now - lastLiveDatasetSyncRef.current >= 1200) {
          lastLiveDatasetSyncRef.current = now;
          void loadDatasets();
        }
      }
    },
    [loadDatasets],
  );

  const clearDatasetContents = useCallback(() => {
    itemsReqIdRef.current += 1;
    metaReqIdRef.current += 1;
    allItemsReqIdRef.current += 1;
    setItems([]);
    setAllItems([]);
    setDirectItem(null);
    setTags([]);
    setBuckets(null);
    setAnalytics(null);
    setUndoStatus({ can_undo: false, label: "", affected_count: 0 });
    setLoadedDatasetId(null);
    setLoadedAllItemsDatasetId(null);
    setLoadingItems(false);
  }, []);

  return {
    datasets,
    datasetsLoaded,
    trash,
    activeDataset,
    items,
    allItems,
    itemsById,
    allItemsById,
    loadedDatasetId,
    loadingItems,
    detailItem,
    loadingDirectItem,
    tags,
    tagMode,
    setTagMode,
    buckets,
    analytics,
    undoStatus,
    imageRevisions,
    search: filters.search,
    setSearch: filters.setSearch,
    activeTagFilter: filters.activeTagFilter,
    setActiveTagFilter: filters.setActiveTagFilter,
    qualityFilter: filters.qualityFilter,
    setQualityFilter: filters.setQualityFilter,
    sortBy: filters.sortBy,
    setSortBy: filters.setSortBy,
    setTags,
    setBuckets,
    setAnalytics,
    bumpImageRevision,
    replaceUpdatedItem,
    loadDatasets,
    loadTrash,
    loadDatasetMeta,
    loadDatasetContents,
    applyLiveItemUpdate,
    resetFilters: filters.resetFilters,
    clearDatasetContents,
  };
}
