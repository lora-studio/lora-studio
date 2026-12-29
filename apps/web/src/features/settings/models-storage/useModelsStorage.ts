import { useEffect, useRef, useState } from "react";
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
    api
      .getModelStorage()
      .then((data) => {
        if (!active || !mountedRef.current || seq !== storageSeqRef.current) return;
        setStorage(data);
        setError(null);
      })
      .catch((err) => {
        if (!active || !mountedRef.current || seq !== storageSeqRef.current) return;
        setError(err instanceof Error ? err.message : "Failed to load model registry");
      })
      .finally(() => {
        if (active && mountedRef.current && seq === storageSeqRef.current) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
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
      toast.error(err instanceof Error ? err.message : "Failed to open folder picker");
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
      if (mountedRef.current && seq === storageSeqRef.current) {
        setStorage(updated);
        setNewPathInput("");
      }
      toast.success("Model folder added and indexed");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to add folder";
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
      const msg = err instanceof Error ? err.message : "Auto-detection failed";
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
      if (mountedRef.current && seq === storageSeqRef.current) {
        setStorage(updated);
      }
      toast.success(`Indexed ${updated.total_models ?? 0} local models`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Rescan failed";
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
      if (mountedRef.current && seq === storageSeqRef.current) {
        setStorage(updated);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update folder");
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
      if (mountedRef.current && seq === storageSeqRef.current) {
        setStorage(updated);
      }
      toast.success("Model folder removed from registry");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to remove folder");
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
