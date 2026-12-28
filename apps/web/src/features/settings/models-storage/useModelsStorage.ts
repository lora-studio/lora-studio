import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api, type ModelStorageResponse } from "@/lib/api";
import { pickNativeFolder } from "@/lib/folder-picker";

export function useModelsStorage(backendReady: boolean) {
  const [storage, setStorage] = useState<ModelStorageResponse | null>(null);
  const [loading, setLoading] = useState(backendReady);
  const [error, setError] = useState<string | null>(null);

  const [newPathInput, setNewPathInput] = useState("");
  const [addingPath, setAddingPath] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [busyPathId, setBusyPathId] = useState<string | null>(null);

  useEffect(() => {
    if (!backendReady) return;
    let active = true;
    api
      .getModelStorage()
      .then((data) => {
        if (!active) return;
        setStorage(data);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load model registry");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [backendReady]);

  const handleBrowseExternalPath = async () => {
    try {
      const selected = await pickNativeFolder({
        title: "Select External Model Folder",
        defaultPath: newPathInput.trim() || undefined,
      });
      if (selected) {
        setNewPathInput(selected);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to open folder picker");
    }
  };

  const handleAddPath = async () => {
    const trimmed = newPathInput.trim();
    if (!trimmed) return;
    setAddingPath(true);
    setError(null);
    try {
      const updated = await api.addModelPath({ path: trimmed, source: "manual" });
      setStorage(updated);
      setNewPathInput("");
      toast.success("Model folder added and indexed");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to add folder";
      setError(msg);
      toast.error(msg);
    } finally {
      setAddingPath(false);
    }
  };

  const handleDiscover = async () => {
    setDiscovering(true);
    setError(null);
    try {
      const res = await api.discoverModelPaths();
      setStorage(res.storage);
      if ((res.added_paths ?? 0) > 0) {
        toast.success(
          `Found ${res.added_paths} new folder${res.added_paths === 1 ? "" : "s"} (${res.scanned_models ?? 0} models indexed)`,
        );
      } else {
        toast.info(`No new folders found (${res.scanned_models ?? 0} models indexed)`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Auto-detection failed";
      setError(msg);
      toast.error(msg);
    } finally {
      setDiscovering(false);
    }
  };

  const handleRescan = async () => {
    setScanning(true);
    setError(null);
    try {
      const updated = await api.scanModelPaths();
      setStorage(updated);
      toast.success(`Indexed ${updated.total_models ?? 0} local models`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Rescan failed";
      setError(msg);
      toast.error(msg);
    } finally {
      setScanning(false);
    }
  };

  const handleTogglePath = async (pathId: string, enabled: boolean) => {
    setBusyPathId(pathId);
    try {
      const updated = await api.toggleModelPath(pathId, { enabled });
      setStorage(updated);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update folder");
    } finally {
      setBusyPathId(null);
    }
  };

  const handleRemovePath = async (pathId: string) => {
    setBusyPathId(pathId);
    try {
      const updated = await api.removeModelPath(pathId);
      setStorage(updated);
      toast.success("Model folder removed from registry");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to remove folder");
    } finally {
      setBusyPathId(null);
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
    busyPathId,
    handleBrowseExternalPath,
    handleAddPath,
    handleDiscover,
    handleRescan,
    handleTogglePath,
    handleRemovePath,
  };
}
