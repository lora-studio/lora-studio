import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api, type DiskUsageInfo, type ModelStorageResponse } from "@/lib/api";
import {
  CACHE_KEYS,
  fetchWithCache,
  getCachedValue,
  invalidateCache,
  setCachedValue,
} from "@/lib/app/query-cache";
import { pickNativeFolder } from "@/lib/runtime/folder-picker";
import { getErrorMessage } from "@/lib/utils";

interface UseManagedModelsDirOptions {
  backendReady: boolean;
  onSaved?: () => void;
}

export function useManagedModelsDir({ backendReady, onSaved }: UseManagedModelsDirOptions) {
  const [storage, setStorage] = useState<ModelStorageResponse | null>(
    () => getCachedValue<ModelStorageResponse>(CACHE_KEYS.modelStorage) ?? null,
  );
  const [loading, setLoading] = useState(
    () => backendReady && !getCachedValue(CACHE_KEYS.modelStorage),
  );
  const [error, setError] = useState<string | null>(null);

  const [managedInput, setManagedInput] = useState(
    () => getCachedValue<ModelStorageResponse>(CACHE_KEYS.modelStorage)?.managed_models_dir ?? "",
  );
  const [savingManaged, setSavingManaged] = useState(false);
  const [probedResult, setProbedResult] = useState<{
    path: string;
    info: DiskUsageInfo | null;
  } | null>(null);
  const [probingPath, setProbingPath] = useState<string | null>(null);

  useEffect(() => {
    if (!backendReady) return;
    let active = true;
    fetchWithCache(CACHE_KEYS.modelStorage, () => api.getModelStorage(), { staleMs: 10_000 })
      .then((data) => {
        if (!active) return;
        setStorage(data);
        setManagedInput(data.managed_models_dir ?? "");
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(getErrorMessage(err, "Failed to load model cache settings"));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [backendReady]);

  const managedDirty =
    storage !== null && managedInput.trim() !== (storage.managed_models_dir ?? "").trim();
  const trimmedManaged = managedInput.trim();
  const probedDisk =
    managedDirty && probedResult?.path === trimmedManaged ? probedResult.info : null;
  const probingDisk = managedDirty && Boolean(trimmedManaged) && probingPath === trimmedManaged;

  useEffect(() => {
    if (!backendReady || !managedDirty || !trimmedManaged) {
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      setProbingPath(trimmedManaged);
      api
        .probeDiskUsage({ path: trimmedManaged })
        .then((info) => {
          if (!cancelled) setProbedResult({ path: trimmedManaged, info });
        })
        .catch(() => {
          if (!cancelled) setProbedResult({ path: trimmedManaged, info: null });
        })
        .finally(() => {
          if (!cancelled) setProbingPath(null);
        });
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [backendReady, managedDirty, trimmedManaged]);

  const handleBrowseManagedDir = async () => {
    try {
      const selected = await pickNativeFolder({
        title: "Select Managed Model Cache Folder",
        defaultPath: managedInput.trim() || storage?.effective_hf_home,
      });
      if (selected) {
        setManagedInput(selected);
      }
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to open folder picker"));
    }
  };

  const handleSaveManagedDir = async () => {
    setSavingManaged(true);
    setError(null);
    try {
      const updated = await api.updateModelStorage({
        managed_models_dir: managedInput.trim() || null,
      });
      setCachedValue(CACHE_KEYS.modelStorage, updated);
      invalidateCache(CACHE_KEYS.storageOverview);
      invalidateCache(CACHE_KEYS.diskUsagePrefix);
      setStorage(updated);
      setManagedInput(updated.managed_models_dir ?? "");
      onSaved?.();
      toast.success(
        updated.managed_models_dir
          ? "Managed model cache updated"
          : "Managed model cache reset to system HF cache",
      );
    } catch (err) {
      const msg = getErrorMessage(err, "Failed to update managed model cache");
      setError(msg);
      toast.error(msg);
    } finally {
      setSavingManaged(false);
    }
  };

  const handleResetManagedDir = async () => {
    setSavingManaged(true);
    setError(null);
    try {
      const updated = await api.updateModelStorage({ managed_models_dir: null });
      setCachedValue(CACHE_KEYS.modelStorage, updated);
      invalidateCache(CACHE_KEYS.storageOverview);
      invalidateCache(CACHE_KEYS.diskUsagePrefix);
      setStorage(updated);
      setManagedInput("");
      onSaved?.();
      toast.success("Using system Hugging Face cache");
    } catch (err) {
      const msg = getErrorMessage(err, "Failed to reset managed model cache");
      setError(msg);
      toast.error(msg);
    } finally {
      setSavingManaged(false);
    }
  };

  return {
    managedModelsDir: storage?.managed_models_dir ?? null,
    effectiveHfHome: storage?.effective_hf_home ?? null,
    diskUsage: storage?.disk_usage ?? null,
    loading,
    error,
    managedInput,
    setManagedInput,
    savingManaged,
    managedDirty,
    probedDisk,
    probingDisk,
    handleBrowseManagedDir,
    handleSaveManagedDir,
    handleResetManagedDir,
  };
}
