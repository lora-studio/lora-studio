import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api, type BaseModelOption, type IndexedModelInfo } from "@/lib/api";
import { isWeightFilePath, normalizeComparablePath } from "./localCheckpointHelpers";

interface UseLocalModelAutoDetectParams {
  modelNotDownloaded: boolean;
  selectedBaseModel?: BaseModelOption;
  onModelStorageUpdated?: (models: IndexedModelInfo[]) => void;
  onSelectCustomPath: (path: string) => void;
}

export function useLocalModelAutoDetect({
  modelNotDownloaded,
  selectedBaseModel,
  onModelStorageUpdated,
  onSelectCustomPath,
}: UseLocalModelAutoDetectParams) {
  const [discovering, setDiscovering] = useState(false);
  const [addingPath, setAddingPath] = useState(false);
  const [pathError, setPathError] = useState<string | null>(null);

  const autoDetectedRef = useRef(false);
  const discoverInFlightRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!modelNotDownloaded || autoDetectedRef.current || discoverInFlightRef.current) {
      return;
    }

    autoDetectedRef.current = true;
    discoverInFlightRef.current = true;
    setDiscovering(true);

    void api
      .discoverModelPaths()
      .then((res) => {
        if (!mountedRef.current) return;
        onModelStorageUpdated?.(res.storage.models ?? []);
      })
      .catch(() => {
        // Silent background discovery; user can retry via manual Auto-detect & Scan.
      })
      .finally(() => {
        discoverInFlightRef.current = false;
        if (mountedRef.current) {
          setDiscovering(false);
        }
      });
  }, [modelNotDownloaded, onModelStorageUpdated]);

  const handleRescan = useCallback(async () => {
    if (discoverInFlightRef.current) return;
    discoverInFlightRef.current = true;
    setDiscovering(true);
    setPathError(null);
    try {
      const res = await api.discoverModelPaths();
      if (!mountedRef.current) return;
      onModelStorageUpdated?.(res.storage.models ?? []);
      const addedPaths = res.added_paths ?? 0;
      const scannedModels = res.scanned_models ?? 0;
      if (addedPaths > 0) {
        toast.success(
          `Found ${addedPaths} new folder${addedPaths === 1 ? "" : "s"} (${scannedModels} models indexed)`,
        );
      } else {
        toast.info(`Scan complete (${scannedModels} models indexed)`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Auto-detection failed";
      if (mountedRef.current) {
        toast.error(msg);
      }
    } finally {
      discoverInFlightRef.current = false;
      if (mountedRef.current) {
        setDiscovering(false);
      }
    }
  }, [onModelStorageUpdated]);

  const handleSubmitLocalPath = useCallback(
    async (rawInput: string): Promise<boolean> => {
      const trimmed = rawInput.trim();
      if (!trimmed) return false;
      setPathError(null);

      if (isWeightFilePath(trimmed)) {
        onSelectCustomPath(trimmed);
        return true;
      }

      setAddingPath(true);
      try {
        const storage = await api.addModelPath({ path: trimmed, source: "manual" });
        if (!mountedRef.current) return false;
        const models = storage.models ?? [];
        onModelStorageUpdated?.(models);

        const targetNorm = normalizeComparablePath(trimmed);
        const exactDiffusers = models.find(
          (m) => m.format === "diffusers" && normalizeComparablePath(m.path) === targetNorm,
        );
        const repoMatchesSelected =
          exactDiffusers?.hf_repo &&
          selectedBaseModel?.hf_repo &&
          exactDiffusers.hf_repo.trim().toLowerCase() ===
            selectedBaseModel.hf_repo.trim().toLowerCase();

        if (exactDiffusers && !repoMatchesSelected) {
          onSelectCustomPath(exactDiffusers.path);
          toast.success("Folder indexed and local model selected");
        } else {
          toast.success(`Folder added and scanned (${storage.total_models ?? 0} models indexed)`);
        }
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to add model folder";
        if (mountedRef.current) {
          setPathError(msg);
        }
        return false;
      } finally {
        if (mountedRef.current) {
          setAddingPath(false);
        }
      }
    },
    [onModelStorageUpdated, onSelectCustomPath, selectedBaseModel],
  );

  return {
    discovering,
    addingPath,
    pathError,
    setPathError,
    handleRescan,
    handleSubmitLocalPath,
  };
}
