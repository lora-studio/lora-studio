import { useCallback, useEffect, useRef, useState } from "react";
import {
  api,
  type DatasetItem,
  type ItemVariantsResponse,
  type VariantPruneResponse,
} from "@/lib/api";
import { notifyProjectSummaryChanged } from "@/lib/app/jobs-events";

interface UseItemVariantsParams {
  enabled: boolean;
  datasetId: string;
  itemId: string;
  refreshKey?: number | string;
}

/**
 * Load and mutate persistent upscale variants for a single dataset item.
 */
export function useItemVariants({
  enabled,
  datasetId,
  itemId,
  refreshKey = 0,
}: UseItemVariantsParams) {
  const [variantsData, setVariantsData] = useState<ItemVariantsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyVariantId, setBusyVariantId] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const seqRef = useRef(0);
  const activeKeyRef = useRef(`${datasetId}:${itemId}`);

  useEffect(() => {
    activeKeyRef.current = `${datasetId}:${itemId}`;
  });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      seqRef.current += 1;
    };
  }, []);

  const syncKey = `${enabled ? "1" : "0"}:${datasetId}:${itemId}`;
  const [prevSyncKey, setPrevSyncKey] = useState(syncKey);
  if (syncKey !== prevSyncKey) {
    setPrevSyncKey(syncKey);
    setVariantsData(null);
    setBusyVariantId(null);
    setLoading(false);
  }

  const refresh = useCallback(async (): Promise<ItemVariantsResponse | null> => {
    if (!enabled) return null;
    const reqKey = `${datasetId}:${itemId}`;
    const seq = ++seqRef.current;
    setLoading(true);
    try {
      const data = await api.listItemVariants(datasetId, itemId);
      if (mountedRef.current && seq === seqRef.current && activeKeyRef.current === reqKey) {
        setVariantsData(data);
      }
      return data;
    } catch {
      if (mountedRef.current && seq === seqRef.current && activeKeyRef.current === reqKey) {
        setVariantsData(null);
      }
      return null;
    } finally {
      if (mountedRef.current && seq === seqRef.current && activeKeyRef.current === reqKey) {
        setLoading(false);
      }
    }
  }, [datasetId, enabled, itemId]);

  useEffect(() => {
    if (!enabled) return;
    const reqKey = `${datasetId}:${itemId}`;
    const seq = ++seqRef.current;
    let active = true;
    void api
      .listItemVariants(datasetId, itemId)
      .then((data) => {
        if (
          active &&
          mountedRef.current &&
          seq === seqRef.current &&
          activeKeyRef.current === reqKey
        ) {
          setVariantsData(data);
        }
      })
      .catch(() => {
        if (
          active &&
          mountedRef.current &&
          seq === seqRef.current &&
          activeKeyRef.current === reqKey
        ) {
          setVariantsData(null);
        }
      })
      .finally(() => {
        if (
          active &&
          mountedRef.current &&
          seq === seqRef.current &&
          activeKeyRef.current === reqKey
        ) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [datasetId, enabled, itemId, refreshKey]);

  const activateVariant = useCallback(
    async (variantId: string): Promise<DatasetItem> => {
      setBusyVariantId(variantId);
      try {
        const updated = await api.activateItemVariant(datasetId, itemId, variantId);
        notifyProjectSummaryChanged(datasetId);
        await refresh();
        return updated;
      } finally {
        if (mountedRef.current) setBusyVariantId(null);
      }
    },
    [datasetId, itemId, refresh],
  );

  const activateOriginal = useCallback(async (): Promise<DatasetItem> => {
    setBusyVariantId("original");
    try {
      const updated = await api.activateItemOriginal(datasetId, itemId);
      notifyProjectSummaryChanged(datasetId);
      await refresh();
      return updated;
    } finally {
      if (mountedRef.current) setBusyVariantId(null);
    }
  }, [datasetId, itemId, refresh]);

  const deleteVariant = useCallback(
    async (variantId: string): Promise<DatasetItem> => {
      setBusyVariantId(variantId);
      try {
        const updated = await api.deleteItemVariant(datasetId, itemId, variantId);
        notifyProjectSummaryChanged(datasetId);
        await refresh();
        return updated;
      } finally {
        if (mountedRef.current) setBusyVariantId(null);
      }
    },
    [datasetId, itemId, refresh],
  );

  const pruneInactive = useCallback(async (): Promise<VariantPruneResponse> => {
    setBusyVariantId("__prune__");
    try {
      const res = await api.pruneInactiveVariants(datasetId, itemId);
      notifyProjectSummaryChanged(datasetId);
      await refresh();
      return res;
    } finally {
      if (mountedRef.current) setBusyVariantId(null);
    }
  }, [datasetId, itemId, refresh]);

  return {
    variantsData,
    loading,
    busyVariantId,
    refresh,
    activateVariant,
    activateOriginal,
    deleteVariant,
    pruneInactive,
  };
}
