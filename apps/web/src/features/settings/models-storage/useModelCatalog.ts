import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api, type CatalogStatusResponse } from "@/lib/api";
import { notifyModelCatalogChanged } from "@/lib/app/jobs-events";
import { CACHE_KEYS, fetchWithCache, getCachedValue, setCachedValue } from "@/lib/app/query-cache";
import { getErrorMessage } from "@/lib/utils";

const MAX_IMPORT_BYTES = 1_048_576;

export function useModelCatalog(backendReady: boolean) {
  const [catalog, setCatalog] = useState<CatalogStatusResponse | null>(
    () => getCachedValue<CatalogStatusResponse>(CACHE_KEYS.catalogStatus) ?? null,
  );
  const [loading, setLoading] = useState(
    () => backendReady && !getCachedValue(CACHE_KEYS.catalogStatus),
  );
  const [syncing, setSyncing] = useState(false);
  const [savingUrl, setSavingUrl] = useState(false);
  const [togglingSync, setTogglingSync] = useState(false);
  const [importing, setImporting] = useState(false);
  const [deletingFilenames, setDeletingFilenames] = useState<Set<string>>(() => new Set());
  const [registryUrlInput, setRegistryUrlInput] = useState(
    () => getCachedValue<CatalogStatusResponse>(CACHE_KEYS.catalogStatus)?.registry_url ?? "",
  );
  const [error, setError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const deletingFilenamesRef = useRef<Set<string>>(new Set());
  const urlDirtyRef = useRef(false);

  const urlDirty = catalog !== null && registryUrlInput.trim() !== catalog.registry_url;

  useEffect(() => {
    urlDirtyRef.current = urlDirty;
  });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
    };
  }, []);

  const loadCatalog = useCallback(
    async ({ syncUrlInput = false }: { syncUrlInput?: boolean } = {}) => {
      const seq = ++loadSeqRef.current;
      try {
        const data = await fetchWithCache(
          CACHE_KEYS.catalogStatus,
          () => api.getTrainingCatalogStatus(),
          { force: true },
        );
        if (!mountedRef.current || seq !== loadSeqRef.current) return;
        setCatalog(data);
        if (syncUrlInput || !urlDirtyRef.current) {
          setRegistryUrlInput(data.registry_url);
        }
        setError(null);
      } catch (err) {
        if (!mountedRef.current || seq !== loadSeqRef.current) return;
        setError(getErrorMessage(err, "Failed to load model catalog status."));
      } finally {
        if (mountedRef.current && seq === loadSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    if (!backendReady) return;
    let active = true;
    const seq = ++loadSeqRef.current;
    void fetchWithCache(CACHE_KEYS.catalogStatus, () => api.getTrainingCatalogStatus(), {
      staleMs: 10_000,
    })
      .then((data) => {
        if (!active || !mountedRef.current || seq !== loadSeqRef.current) return;
        setCatalog(data);
        if (!urlDirtyRef.current) {
          setRegistryUrlInput(data.registry_url);
        }
        setError(null);
      })
      .catch((err) => {
        if (!active || !mountedRef.current || seq !== loadSeqRef.current) return;
        setError(getErrorMessage(err, "Failed to load model catalog status."));
      })
      .finally(() => {
        if (active && mountedRef.current && seq === loadSeqRef.current) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
      loadSeqRef.current += 1;
    };
  }, [backendReady]);

  const handleSyncNow = useCallback(async () => {
    setSyncing(true);
    setError(null);
    try {
      const res = await api.syncTrainingCatalog();
      if (res.status === "updated") {
        toast.success(res.message);
        notifyModelCatalogChanged();
      } else if (res.status === "not_modified") {
        toast.info("Model catalog is already up to date.");
      } else if (res.status === "disabled") {
        toast.info(res.message);
      } else {
        toast.warning(res.message);
      }
      await loadCatalog({ syncUrlInput: false });
    } catch (err) {
      const msg = getErrorMessage(err, "Catalog sync failed.");
      if (mountedRef.current) setError(msg);
      toast.error(msg);
    } finally {
      if (mountedRef.current) setSyncing(false);
    }
  }, [loadCatalog]);

  const handleToggleSyncEnabled = useCallback(
    async (enabled: boolean) => {
      setTogglingSync(true);
      setError(null);
      try {
        const updatedSettings = await api.updateAppSettings({
          clear_hf_token: false,
          model_registry_sync_enabled: enabled,
        });
        setCachedValue(CACHE_KEYS.appSettings, updatedSettings);
        await loadCatalog({ syncUrlInput: false });
      } catch (err) {
        const msg = getErrorMessage(err, "Failed to update sync setting.");
        if (mountedRef.current) setError(msg);
        toast.error(msg);
      } finally {
        if (mountedRef.current) setTogglingSync(false);
      }
    },
    [loadCatalog],
  );

  const handleSaveRegistryUrl = useCallback(async () => {
    setSavingUrl(true);
    setError(null);
    try {
      const updatedSettings = await api.updateAppSettings({
        clear_hf_token: false,
        model_registry_url: registryUrlInput.trim(),
      });
      setCachedValue(CACHE_KEYS.appSettings, updatedSettings);
      toast.success("Model registry URL updated.");
      await loadCatalog({ syncUrlInput: true });
    } catch (err) {
      const msg = getErrorMessage(err, "Invalid registry URL.");
      if (mountedRef.current) setError(msg);
      toast.error(msg);
    } finally {
      if (mountedRef.current) setSavingUrl(false);
    }
  }, [loadCatalog, registryUrlInput]);

  const handleResetRegistryUrl = useCallback(async () => {
    setSavingUrl(true);
    setError(null);
    try {
      const updatedSettings = await api.updateAppSettings({
        clear_hf_token: false,
        model_registry_url: "",
      });
      setCachedValue(CACHE_KEYS.appSettings, updatedSettings);
      toast.success("Reset model registry URL to default.");
      await loadCatalog({ syncUrlInput: true });
    } catch (err) {
      const msg = getErrorMessage(err, "Failed to reset registry URL.");
      if (mountedRef.current) setError(msg);
      toast.error(msg);
    } finally {
      if (mountedRef.current) setSavingUrl(false);
    }
  }, [loadCatalog]);

  const handleImportJsonFile = useCallback(
    async (file: File) => {
      if (file.size > MAX_IMPORT_BYTES) {
        const msg = "JSON file is too large (max 1 MB).";
        setError(msg);
        toast.error(msg);
        return;
      }
      setImporting(true);
      setError(null);
      try {
        const content = await file.text();
        const res = await api.importCustomCatalogPack({ filename: file.name, content });
        const parts: string[] = [];
        if ((res.imported_models ?? 0) > 0) {
          parts.push(`${res.imported_models} model${res.imported_models === 1 ? "" : "s"}`);
        }
        if ((res.imported_presets ?? 0) > 0) {
          parts.push(`${res.imported_presets} preset${res.imported_presets === 1 ? "" : "s"}`);
        }
        toast.success(`Imported ${parts.join(" and ")} from ${res.filename}.`);
        notifyModelCatalogChanged();
        await loadCatalog({ syncUrlInput: false });
      } catch (err) {
        const msg = getErrorMessage(err, "Failed to import custom JSON pack.");
        if (mountedRef.current) setError(msg);
        toast.error(msg);
      } finally {
        if (mountedRef.current) setImporting(false);
      }
    },
    [loadCatalog],
  );

  const handleDeleteCustomPack = useCallback(async (filename: string) => {
    if (deletingFilenamesRef.current.has(filename)) return;
    deletingFilenamesRef.current.add(filename);
    setDeletingFilenames((prev) => new Set(prev).add(filename));
    setError(null);
    const seq = ++loadSeqRef.current;
    try {
      const updated = await api.deleteCustomCatalogPack(filename);
      setCachedValue(CACHE_KEYS.catalogStatus, updated);
      if (mountedRef.current && seq === loadSeqRef.current) {
        setCatalog(updated);
      }
      toast.success(`Removed ${filename}.`);
      notifyModelCatalogChanged();
    } catch (err) {
      const msg = getErrorMessage(err, "Failed to remove custom JSON pack.");
      if (mountedRef.current) setError(msg);
      toast.error(msg);
    } finally {
      deletingFilenamesRef.current.delete(filename);
      if (mountedRef.current) {
        setDeletingFilenames((prev) => {
          const next = new Set(prev);
          next.delete(filename);
          return next;
        });
      }
    }
  }, []);

  return {
    catalog,
    loading,
    syncing,
    savingUrl,
    togglingSync,
    importing,
    deletingFilenames,
    registryUrlInput,
    setRegistryUrlInput,
    urlDirty,
    error,
    handleSyncNow,
    handleToggleSyncEnabled,
    handleSaveRegistryUrl,
    handleResetRegistryUrl,
    handleImportJsonFile,
    handleDeleteCustomPack,
  };
}
