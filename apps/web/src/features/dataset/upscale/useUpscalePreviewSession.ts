import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRuntimeInstallStream } from "@/hooks/useRuntimeInstallStream";
import {
  api,
  type DatasetItem,
  type OptionCapability,
  type RuntimeInstallStatus,
  type UpscalePreviewSessionStatus,
} from "@/lib/api";
import { notifyActiveJobsChanged, notifyProjectSummaryChanged } from "@/lib/app/jobs-events";
import { type JsonEventSourceHandle, openJsonEventSource } from "@/lib/runtime/sse";
import { getErrorMessage } from "@/lib/utils";
import {
  evaluateItemUpscaleHealth,
  type UpscaleModelOption,
  type UpscaleTaskPreset,
  type UpscaleTaskPresetId,
} from "./upscaleOptions";
import { useUpscaleCompareSelection } from "./useUpscaleCompareSelection";
import type { UpscaleModelId } from "./useUpscaleSharedSettings";

interface UseUpscalePreviewSessionParams {
  open: boolean;
  datasetId: string;
  item: DatasetItem;
  defaultThreshold: number;
  minShortSide: number;
  modelCapMap: Map<string, OptionCapability>;
  visibleModels: readonly UpscaleModelOption[];
  presets: readonly UpscaleTaskPreset[];
  activePresetId: UpscaleTaskPresetId | null;
  onActivePresetChange: (presetId: UpscaleTaskPresetId | null) => void;
  effectiveModel: UpscaleModelId;
  manualScale: number | null;
  onManualScaleChange: (scale: number | null) => void;
  onItemUpdated: (item: DatasetItem) => void;
  onCompleted: () => void;
  onClose: () => void;
}

const TERMINAL_STATUSES = new Set(["completed", "failed", "cancelled"]);

/**
 * Manage multi-upscaler preview generation, presets, auto-scale, SSE progress,
 * fallback polling, item switching, and commit/discard.
 */
export function useUpscalePreviewSession({
  open,
  datasetId,
  item,
  defaultThreshold,
  minShortSide,
  modelCapMap,
  visibleModels,
  presets,
  activePresetId,
  onActivePresetChange,
  effectiveModel,
  manualScale,
  onManualScaleChange,
  onItemUpdated,
  onCompleted,
  onClose,
}: UseUpscalePreviewSessionParams) {
  const [session, setSession] = useState<UpscalePreviewSessionStatus | null>(null);
  const [applying, setApplying] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [runtimeReady, setRuntimeReady] = useState<boolean | null>(null);
  const [installStatus, setInstallStatus] = useState<RuntimeInstallStatus | null>(null);

  const selection = useUpscaleCompareSelection({
    session,
    visibleModels,
    presets,
    activePresetId,
    onActivePresetChange,
    effectiveModel,
    manualScale,
    onManualScaleChange,
  });

  const sseRef = useRef<JsonEventSourceHandle | null>(null);
  const openRef = useRef(open);
  const mountedRef = useRef(true);
  const activeItemKeyRef = useRef(`${datasetId}:${item.id}`);
  const startSeqRef = useRef(0);
  const startingRef = useRef(false);
  const applyingRef = useRef(false);
  const installingRuntimeRef = useRef(false);
  const activeSessionRef = useRef<{ datasetId: string; itemId: string; sessionId: string } | null>(
    null,
  );
  const lastStatusRef = useRef<string | null>(null);
  const onItemUpdatedRef = useRef(onItemUpdated);
  const onCompletedRef = useRef(onCompleted);
  const onCloseRef = useRef(onClose);
  const onManualScaleChangeRef = useRef(onManualScaleChange);

  useEffect(() => {
    openRef.current = open;
    activeItemKeyRef.current = `${datasetId}:${item.id}`;
    onItemUpdatedRef.current = onItemUpdated;
    onCompletedRef.current = onCompleted;
    onCloseRef.current = onClose;
    onManualScaleChangeRef.current = onManualScaleChange;
  });

  const baseHealthEval = useMemo(
    () => evaluateItemUpscaleHealth(item, manualScale ?? 2, minShortSide, defaultThreshold),
    [defaultThreshold, item, manualScale, minShortSide],
  );
  const recommendedScale = baseHealthEval.recommendedScale;
  const effectiveScale = manualScale ?? recommendedScale;
  const healthEval = useMemo(
    () => evaluateItemUpscaleHealth(item, effectiveScale, minShortSide, defaultThreshold),
    [defaultThreshold, effectiveScale, item, minShortSide],
  );

  const setScale = useCallback(
    (nextScale: number) => {
      onManualScaleChange(nextScale === recommendedScale ? null : nextScale);
    },
    [onManualScaleChange, recommendedScale],
  );

  const installStream = useRuntimeInstallStream({
    canConnect: () => mountedRef.current && openRef.current,
    onStatus: (status) => setInstallStatus(status),
    onReady: () => setRuntimeReady(true),
  });
  const connectInstallStream = installStream.connect;
  const closeInstallStream = installStream.close;

  const closeStreams = useCallback(() => {
    sseRef.current?.close();
    sseRef.current = null;
    closeInstallStream();
  }, [closeInstallStream]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      startSeqRef.current += 1;
      closeStreams();
    };
  }, [closeStreams]);

  const applySessionUpdate = useCallback((next: UpscalePreviewSessionStatus) => {
    const prevStatus = lastStatusRef.current;
    lastStatusRef.current = next.status;
    setSession(next);
    if (prevStatus === "running" && TERMINAL_STATUSES.has(next.status)) {
      notifyActiveJobsChanged();
    }
  }, []);

  const syncSessionStatus = useCallback(async () => {
    const active = activeSessionRef.current;
    if (!active || !openRef.current) return;
    try {
      const latest = await api.getUpscalePreviewStatus(
        active.datasetId,
        active.itemId,
        active.sessionId,
      );
      if (!openRef.current) return;
      if (activeSessionRef.current?.sessionId !== active.sessionId) return;
      applySessionUpdate(latest);
      if (TERMINAL_STATUSES.has(latest.status)) {
        sseRef.current?.close();
        sseRef.current = null;
      }
    } catch {
      // ignore transient network errors during fallback sync
    }
  }, [applySessionUpdate]);

  const connectPreviewStream = useCallback(
    (sessionId: string) => {
      if (!mountedRef.current || !openRef.current) return;
      sseRef.current?.close();
      const path = `/api/datasets/${datasetId}/items/${item.id}/upscale-preview/${sessionId}/stream`;
      const handle = openJsonEventSource<{
        type: string;
        status?: UpscalePreviewSessionStatus;
      }>(path, {
        onMessage: (parsed, current) => {
          if (!mountedRef.current || !openRef.current) {
            current.close();
            if (sseRef.current === current) sseRef.current = null;
            return;
          }
          if (!parsed.status) return;
          applySessionUpdate(parsed.status);
          if (
            parsed.type === "done" ||
            parsed.type === "error" ||
            TERMINAL_STATUSES.has(parsed.status.status)
          ) {
            current.close();
            if (sseRef.current === current) sseRef.current = null;
          }
        },
        onError: (current) => {
          if (sseRef.current === current) sseRef.current = null;
          void syncSessionStatus();
        },
      });
      sseRef.current = handle;
    },
    [applySessionUpdate, datasetId, item.id, syncSessionStatus],
  );

  // Reset local preview state during render when switching items while modal is open.
  const itemSyncKey = `${open ? "1" : "0"}:${datasetId}:${item.id}`;
  const [prevItemSyncKey, setPrevItemSyncKey] = useState(itemSyncKey);
  if (itemSyncKey !== prevItemSyncKey) {
    setPrevItemSyncKey(itemSyncKey);
    if (open) {
      setSession(null);
      selection.resetForItemSwitch();
      setError(null);
    }
  }

  const { setSelectedModels, setHasEditedSelection, resetCompareSources } = selection;

  // Load active session and runtime readiness whenever modal opens or item switches.
  useEffect(() => {
    if (!open) {
      closeStreams();
      return;
    }
    let active = true;
    sseRef.current?.close();
    sseRef.current = null;
    activeSessionRef.current = null;
    lastStatusRef.current = null;

    void Promise.all([
      api.getSystemInfo(),
      api.getMlRuntimeStatus(),
      api.getActiveUpscalePreview(datasetId, item.id),
    ])
      .then(([sys, rt, existing]) => {
        if (!active) return;
        setRuntimeReady(
          Boolean(sys.environment.torch_installed && sys.environment.spandrel_installed),
        );
        if (rt.status !== "idle") {
          setInstallStatus(rt);
          if (rt.status === "installing") {
            connectInstallStream();
          }
        }
        if (existing) {
          activeSessionRef.current = {
            datasetId,
            itemId: item.id,
            sessionId: existing.session_id,
          };
          lastStatusRef.current = existing.status;
          setSession(existing);
          onManualScaleChangeRef.current(existing.scale);
          setSelectedModels((existing.candidates ?? []).map((c) => c.model as UpscaleModelId));
          setHasEditedSelection(true);
          if (existing.status === "running") {
            connectPreviewStream(existing.session_id);
          }
        }
      })
      .catch(() => {});

    return () => {
      active = false;
      startSeqRef.current += 1;
      closeStreams();
    };
  }, [
    open,
    datasetId,
    item.id,
    closeStreams,
    connectInstallStream,
    connectPreviewStream,
    setHasEditedSelection,
    setSelectedModels,
  ]);

  // Safety heartbeat polling + focus/visibility resync while a preview run is in progress.
  useEffect(() => {
    if (!open || session?.status !== "running") return;
    const handleResync = () => {
      if (document.visibilityState === "hidden") return;
      void syncSessionStatus();
    };
    const timer = window.setInterval(handleResync, 2000);
    window.addEventListener("focus", handleResync);
    document.addEventListener("visibilitychange", handleResync);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", handleResync);
      document.removeEventListener("visibilitychange", handleResync);
    };
  }, [open, session?.status, syncSessionStatus]);

  const startPreview = useCallback(async () => {
    if (selection.selectedModels.length === 0 || startingRef.current) return;
    startingRef.current = true;
    setStarting(true);
    setError(null);
    const seq = ++startSeqRef.current;
    const reqItemKey = `${datasetId}:${item.id}`;
    try {
      const started = await api.startUpscalePreview(datasetId, item.id, {
        models: selection.selectedModels,
        scale: effectiveScale,
      });
      if (
        !mountedRef.current ||
        !openRef.current ||
        seq !== startSeqRef.current ||
        activeItemKeyRef.current !== reqItemKey
      ) {
        return;
      }
      activeSessionRef.current = {
        datasetId,
        itemId: item.id,
        sessionId: started.session_id,
      };
      lastStatusRef.current = started.status;
      setSession(started);
      resetCompareSources();
      connectPreviewStream(started.session_id);
    } catch (err) {
      if (
        mountedRef.current &&
        seq === startSeqRef.current &&
        activeItemKeyRef.current === reqItemKey
      ) {
        setError(getErrorMessage(err, "Failed to start upscale preview"));
      }
    } finally {
      startingRef.current = false;
      if (mountedRef.current) {
        setStarting(false);
      }
    }
  }, [
    connectPreviewStream,
    datasetId,
    effectiveScale,
    item.id,
    resetCompareSources,
    selection.selectedModels,
  ]);

  const stopPreview = useCallback(async () => {
    const active = activeSessionRef.current;
    if (!active) return;
    try {
      const stopped = await api.stopUpscalePreview(
        active.datasetId,
        active.itemId,
        active.sessionId,
      );
      applySessionUpdate(stopped);
      sseRef.current?.close();
      sseRef.current = null;
      notifyActiveJobsChanged();
    } catch {
      // ignore
    }
  }, [applySessionUpdate]);

  const closeModal = useCallback(() => {
    closeStreams();
    onCloseRef.current();
  }, [closeStreams]);

  const discardSession = useCallback(
    async (closeAfter = false) => {
      sseRef.current?.close();
      sseRef.current = null;
      const active = activeSessionRef.current;
      activeSessionRef.current = null;
      lastStatusRef.current = null;
      setSession(null);
      resetCompareSources();
      if (active) {
        await api
          .discardUpscalePreview(active.datasetId, active.itemId, active.sessionId)
          .catch(() => {});
      }
      if (closeAfter) {
        onCloseRef.current();
      }
    },
    [resetCompareSources],
  );

  const applyCandidate = useCallback(
    async (opts?: { closeAfter?: boolean }): Promise<DatasetItem | null> => {
      const closeAfter = opts?.closeAfter ?? true;
      const active = activeSessionRef.current;
      if (!active || !selection.applyModel || applyingRef.current) return null;
      const reqItemKey = `${active.datasetId}:${active.itemId}`;
      applyingRef.current = true;
      setApplying(true);
      setError(null);
      try {
        const updated = await api.applyUpscalePreview(
          active.datasetId,
          active.itemId,
          active.sessionId,
          { model: selection.applyModel },
        );
        notifyProjectSummaryChanged(active.datasetId);
        if (!mountedRef.current) {
          return updated;
        }
        if (activeItemKeyRef.current === reqItemKey) {
          activeSessionRef.current = null;
          lastStatusRef.current = null;
          sseRef.current?.close();
          sseRef.current = null;
          setSession(null);
          resetCompareSources();
        }
        onItemUpdatedRef.current(updated);
        onCompletedRef.current();
        if (closeAfter) {
          onCloseRef.current();
        }
        return updated;
      } catch (err) {
        if (mountedRef.current && activeItemKeyRef.current === reqItemKey) {
          setError(getErrorMessage(err, "Failed to save upscaled image"));
        }
        return null;
      } finally {
        applyingRef.current = false;
        if (mountedRef.current) {
          setApplying(false);
        }
      }
    },
    [resetCompareSources, selection.applyModel],
  );

  const handleInstallRuntime = useCallback(async () => {
    if (installingRuntimeRef.current) return;
    installingRuntimeRef.current = true;
    setError(null);
    try {
      const status = await api.installVlmRuntime();
      if (!mountedRef.current || !openRef.current) return;
      setInstallStatus(status);
      connectInstallStream();
    } catch (err) {
      if (!mountedRef.current || !openRef.current) return;
      setError(getErrorMessage(err, "Failed to install ML runtime"));
    } finally {
      installingRuntimeRef.current = false;
    }
  }, [connectInstallStream]);

  return {
    modelCapMap,
    selectedModels: selection.selectedModels,
    toggleModel: selection.toggleModel,
    applyPreset: selection.applyPreset,
    revertPreset: selection.revertPreset,
    isPresetModified: selection.isPresetModified,
    resetSelectionToDefaults: selection.resetSelectionToDefaults,
    scale: effectiveScale,
    recommendedScale,
    isAutoScale: manualScale === null,
    healthEval,
    setScale,
    session,
    completedCandidates: selection.completedCandidates,
    leftSourceId: selection.leftSourceId,
    setLeftSourceId: selection.setLeftSourceId,
    rightSourceId: selection.rightSourceId,
    setRightSourceId: selection.setRightSourceId,
    swapSides: selection.swapSides,
    applyModel: selection.applyModel,
    setSelectedApplyModel: selection.setSelectedApplyModel,
    applying,
    starting,
    error,
    runtimeReady,
    installStatus,
    handleInstallRuntime,
    startPreview,
    stopPreview,
    applyCandidate,
    discardSession,
    closeModal,
  };
}
