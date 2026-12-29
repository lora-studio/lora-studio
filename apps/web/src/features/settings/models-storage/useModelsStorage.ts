import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api, type ModelStorageResponse } from "@/lib/api";
import {
  CACHE_KEYS,
  fetchWithCache,
  getCachedValue,
  setCachedValue,
  subscribeCacheKey,
} from "@/lib/app/query-cache";
import { pickNativeFolder } from "@/lib/runtime/folder-picker";
import { getErrorMessage } from "@/lib/utils";

export function useModelsStorage(backendReady: boolean) {
  const [storage, setStorage] = useState<ModelStorageResponse | null>(
    () => getCachedValue<ModelStorageResponse>(CACHE_KEYS.modelStorage) ?? null,
  );
  const [loading, setLoading] = useState(
    () => backendReady && !getCachedValue(CACHE_KEYS.modelStorage),
  );
  const [error, setError] = useState<string | null>(null);

  const [newPathInput, setNewPathInput] = useState("");
  const [addingPath, setAddingPath] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [busyPathIds, setBusyPathIds] = useState<Set<string>>(() => new Set());

  const mountedRef = useRef(true);
  const storageSeqRef = useRef(0);
  const addingPathRef = useRef(false);
  const discoveringRef = useRef(false);
  const scanningRef = useRef(false);
  const busyPathIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      storageSeqRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (!backendReady) return;
    let active = true;
    const seq = ++storageSeqRef.current;
    const unsubscribe = subscribeCacheKey<ModelStorageResponse>(CACHE_KEYS.modelStorage, (data) => {
      if (mountedRef.current) {
        setStorage(data);
      }
    });
    fetchWithCache(CACHE_KEYS.modelStorage, () => api.getModelStorage(), { staleMs: 10_000 })
      .then((data) => {
        if (!active || !mountedRef.current || seq !== storageSeqRef.current) return;
        setStorage(data);
        setError(null);
      })
      .catch((err) => {
        if (!active || !mountedRef.current || seq !== storageSeqRef.current) return;
        setError(getErrorMessage(err, "Failed to load model registry"));
      })
      .finally(() => {
        if (active && mountedRef.current && seq === storageSeqRef.current) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
      unsubscribe();
      storageSeqRef.current += 1;
    };
  }, [backendReady]);

  const handleBrowseExternalPath = async () => {
    try {
      const selected = await pickNativeFolder({
        title: "Select External Model Folder",
        defaultPath: newPathInput.trim() || undefined,
      });
      if (selected && mountedRef.current) {
        setNewPathInput(selected);
      }
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to open folder picker"));
    }
  };

  const handleAddPath = async () => {
    const trimmed = newPathInput.trim();
    if (!trimmed || addingPathRef.current) return;
    addingPathRef.current = true;
    const seq = ++storageSeqRef.current;
    setAddingPath(true);
    setError(null);
    try {
      const updated = await api.addModelPath({ path: trimmed, source: "manual" });
      setCachedValue(CACHE_KEYS.modelStorage, updated);
      if (mountedRef.current && seq === storageSeqRef.current) {
        setStorage(updated);
        setNewPathInput("");
      }
      toast.success("Model folder added and indexed");
    } catch (err) {
      const msg = getErrorMessage(err, "Failed to add folder");
      if (mountedRef.current) setError(msg);
      toast.error(msg);
    } finally {
      addingPathRef.current = false;
      if (mountedRef.current) setAddingPath(false);
    }
  };

  const handleDiscover = async () => {
    if (discoveringRef.current) return;
    discoveringRef.current = true;
    const seq = ++storageSeqRef.current;
    setDiscovering(true);
    setError(null);
    try {
      const res = await api.discoverModelPaths();
      setCachedValue(CACHE_KEYS.modelStorage, res.storage);
      if (mountedRef.current && seq === storageSeqRef.current) {
        setStorage(res.storage);
      }
      if ((res.added_paths ?? 0) > 0) {
        toast.success(
          `Found ${res.added_paths} new folder${res.added_paths === 1 ? "" : "s"} (${res.scanned_models ?? 0} models indexed)`,
        );
      } else {
        toast.info(`No new folders found (${res.scanned_models ?? 0} models indexed)`);
      }
    } catch (err) {
      const msg = getErrorMessage(err, "Auto-detection failed");
      if (mountedRef.current) setError(msg);
      toast.error(msg);
    } finally {
      discoveringRef.current = false;
      if (mountedRef.current) setDiscovering(false);
    }
  };

  const handleRescan = async () => {
    if (scanningRef.current) return;
    scanningRef.current = true;
    const seq = ++storageSeqRef.current;
    setScanning(true);
    setError(null);
    try {
      const updated = await api.scanModelPaths();
      setCachedValue(CACHE_KEYS.modelStorage, updated);
      if (mountedRef.current && seq === storageSeqRef.current) {
        setStorage(updated);
      }
      toast.success(`Indexed ${updated.total_models ?? 0} local models`);
    } catch (err) {
      const msg = getErrorMessage(err, "Rescan failed");
      if (mountedRef.current) setError(msg);
      toast.error(msg);
    } finally {
      scanningRef.current = false;
      if (mountedRef.current) setScanning(false);
    }
  };

  const handleTogglePath = async (pathId: string, enabled: boolean) => {
    if (busyPathIdsRef.current.has(pathId)) return;
    busyPathIdsRef.current.add(pathId);
    setBusyPathIds((prev) => new Set(prev).add(pathId));
    const seq = ++storageSeqRef.current;
    try {
      const updated = await api.toggleModelPath(pathId, { enabled });
      setCachedValue(CACHE_KEYS.modelStorage, updated);
      if (mountedRef.current && seq === storageSeqRef.current) {
        setStorage(updated);
      }
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to update folder"));
    } finally {
      busyPathIdsRef.current.delete(pathId);
      if (mountedRef.current) {
        setBusyPathIds((prev) => {
          const next = new Set(prev);
          next.delete(pathId);
          return next;
        });
      }
    }
  };

  const handleRemovePath = async (pathId: string) => {
    if (busyPathIdsRef.current.has(pathId)) return;
    busyPathIdsRef.current.add(pathId);
    setBusyPathIds((prev) => new Set(prev).add(pathId));
    const seq = ++storageSeqRef.current;
    try {
      const updated = await api.removeModelPath(pathId);
      setCachedValue(CACHE_KEYS.modelStorage, updated);
      if (mountedRef.current && seq === storageSeqRef.current) {
        setStorage(updated);
      }
      toast.success("Model folder removed from registry");
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to remove folder"));
    } finally {
      busyPathIdsRef.current.delete(pathId);
      if (mountedRef.current) {
        setBusyPathIds((prev) => {
          const next = new Set(prev);
          next.delete(pathId);
          return next;
        });
      }
    }
  };

  return {
    storage,
    loading,
    error,
    newPathInput,
    setNewPathInput,
    addingPath,
    discovering,
    scanning,
    busyPathIds,
    handleBrowseExternalPath,
    handleAddPath,
    handleDiscover,
    handleRescan,
    handleTogglePath,
    handleRemovePath,
  };
}
