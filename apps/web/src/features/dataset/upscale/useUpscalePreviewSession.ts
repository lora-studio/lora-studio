import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRuntimeInstallStream } from "@/hooks/useRuntimeInstallStream";
import {
  api,
  ApiError,
  type DatasetItem,
  type ItemVariant,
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
import { useItemVariants } from "./useItemVariants";
import { useUpscaleCompareSelection } from "./useUpscaleCompareSelection";
import type { UpscaleModelId } from "./useUpscaleSharedSettings";

interface UseUpscalePreviewSessionParams {
  open: boolean;
  datasetId: string;
  item: DatasetItem;
  imageRevision?: number;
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
 * Manage multi-upscaler preview generation, persistent saved variants,
 * presets, auto-scale against original dimensions, SSE progress, and switching.
 */
export function useUpscalePreviewSession({
  open,
  datasetId,
  item,
  imageRevision = 0,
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
  const [leftId, setLeftId] = useState<string>("original");
  const [rightId, setRightId] = useState<string>("original");
  const [selectedTargetId, setSelectedTargetId] = useState<string | null>(null);

  const [runtimeReady, setRuntimeReady] = useState<boolean | null>(null);
  const [installStatus, setInstallStatus] = useState<RuntimeInstallStatus | null>(null);

  const variants = useItemVariants({
    enabled: open,
    datasetId,
    itemId: item.id,
    imageRevision,
  });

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
  const lastCompletedCountRef = useRef(0);
  const onItemUpdatedRef = useRef(onItemUpdated);
  const onCompletedRef = useRef(onCompleted);
  const onCloseRef = useRef(onClose);
  const onManualScaleChangeRef = useRef(onManualScaleChange);
  const refreshVariantsRef = useRef(variants.refresh);

  useEffect(() => {
    openRef.current = open;
    activeItemKeyRef.current = `${datasetId}:${item.id}`;
    onItemUpdatedRef.current = onItemUpdated;
    onCompletedRef.current = onCompleted;
    onCloseRef.current = onClose;
    onManualScaleChangeRef.current = onManualScaleChange;
    refreshVariantsRef.current = variants.refresh;
  });

  const originalMeta = useMemo(() => {
    const vd = variants.variantsData;
    return {
      width: vd?.original_width ?? item.width,
      height: vd?.original_height ?? item.height,
      fileSize: vd?.original_file_size ?? item.file_size,
      url:
        vd?.original_url ??
        (item.active_variant_id ? (item.original_url ?? item.image_url) : item.image_url),
    };
  }, [
    item.active_variant_id,
    item.file_size,
    item.height,
    item.image_url,
    item.original_url,
    item.width,
    variants.variantsData,
  ]);

  const healthBaseItem = useMemo(
    () => ({
      ...item,
      width: originalMeta.width,
      height: originalMeta.height,
      effective_width: originalMeta.width,
      effective_height: originalMeta.height,
    }),
    [item, originalMeta.height, originalMeta.width],
  );

  const baseHealthEval = useMemo(
    () =>
      evaluateItemUpscaleHealth(healthBaseItem, manualScale ?? 2, minShortSide, defaultThreshold),
    [defaultThreshold, healthBaseItem, manualScale, minShortSide],
  );
  const recommendedScale = baseHealthEval.recommendedScale;
  const effectiveScale = manualScale ?? recommendedScale;
  const healthEval = useMemo(
    () => evaluateItemUpscaleHealth(healthBaseItem, effectiveScale, minShortSide, defaultThreshold),
    [defaultThreshold, effectiveScale, healthBaseItem, minShortSide],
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
    const completedCount = (next.candidates ?? []).filter((c) => c.status === "completed").length;
    const finishedWithResults =
      prevStatus === "running" && TERMINAL_STATUSES.has(next.status) && completedCount > 0;
    if (completedCount > lastCompletedCountRef.current || finishedWithResults) {
      lastCompletedCountRef.current = completedCount;
      void refreshVariantsRef.current();
      onCompletedRef.current();
    } else if (prevStatus === "running" && TERMINAL_STATUSES.has(next.status)) {
      void refreshVariantsRef.current();
    }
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
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.status === 404 &&
        openRef.current &&
        activeSessionRef.current?.sessionId === active.sessionId
      ) {
        sseRef.current?.close();
        sseRef.current = null;
        activeSessionRef.current = null;
        lastStatusRef.current = "failed";
        setSession((prev) =>
          prev && prev.session_id === active.sessionId
            ? {
                ...prev,
                status: "failed",
                message: "Preview session interrupted (backend restarted).",
              }
            : prev,
        );
        setError("Preview session was interrupted. Start a new preview to try again.");
        notifyActiveJobsChanged();
      }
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
        reconnect: {
          maxRetries: 8,
          baseDelayMs: 1000,
          maxDelayMs: 5000,
        },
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
        onError: () => {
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
      setLeftId("original");
      setRightId("original");
      setSelectedTargetId(null);
      setError(null);
    }
  }

  const { setSelectedModels, setHasEditedSelection } = selection;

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
    lastCompletedCountRef.current = 0;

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
          lastCompletedCountRef.current = (existing.candidates ?? []).filter(
            (c) => c.status === "completed",
          ).length;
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

  const savedVariants = useMemo<ItemVariant[]>(
    () => variants.variantsData?.variants ?? [],
    [variants.variantsData],
  );
  const savedVariantIds = useMemo(() => new Set(savedVariants.map((v) => v.id)), [savedVariants]);
  const activeVariantId =
    variants.variantsData?.active_variant_id ?? item.active_variant_id ?? null;

  const effectiveRightSourceId = useMemo(() => {
    if (rightId === "original" || savedVariantIds.has(rightId)) {
      if (rightId === "original" && leftId === "original" && savedVariants.length > 0) {
        return activeVariantId && savedVariantIds.has(activeVariantId)
          ? activeVariantId
          : savedVariants[0].id;
      }
      return rightId;
    }
    if (activeVariantId && savedVariantIds.has(activeVariantId)) return activeVariantId;
    return savedVariants[0]?.id ?? "original";
  }, [activeVariantId, leftId, rightId, savedVariantIds, savedVariants]);

  const effectiveLeftSourceId =
    leftId === "original" || savedVariantIds.has(leftId) ? leftId : "original";

  const selectedSourceId: string | null = useMemo(() => {
    if (selectedTargetId === "original") return "original";
    if (selectedTargetId && savedVariantIds.has(selectedTargetId)) return selectedTargetId;
    if (effectiveRightSourceId !== "original" && savedVariantIds.has(effectiveRightSourceId)) {
      return effectiveRightSourceId;
    }
    if (effectiveLeftSourceId !== "original" && savedVariantIds.has(effectiveLeftSourceId)) {
      return effectiveLeftSourceId;
    }
    return savedVariants[0]?.id ?? null;
  }, [
    effectiveLeftSourceId,
    effectiveRightSourceId,
    savedVariantIds,
    savedVariants,
    selectedTargetId,
  ]);

  const swapSides = useCallback(() => {
    setLeftId(effectiveRightSourceId);
    setRightId(effectiveLeftSourceId);
  }, [effectiveLeftSourceId, effectiveRightSourceId]);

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
      lastCompletedCountRef.current = 0;
      setSession(started);
      connectPreviewStream(started.session_id);
      notifyActiveJobsChanged();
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
  }, [connectPreviewStream, datasetId, effectiveScale, item.id, selection.selectedModels]);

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

  const activateSourceById = useCallback(
    async (targetId: string, opts?: { closeAfter?: boolean }): Promise<DatasetItem | null> => {
      const closeAfter = opts?.closeAfter ?? true;
      if (!targetId || applyingRef.current) return null;
      const reqItemKey = `${datasetId}:${item.id}`;
      applyingRef.current = true;
      setApplying(true);
      setError(null);
      try {
        const updated =
          targetId === "original"
            ? await variants.activateOriginal()
            : await variants.activateVariant(targetId);
        notifyProjectSummaryChanged(datasetId);
        if (!mountedRef.current) return updated;
        onItemUpdatedRef.current(updated);
        onCompletedRef.current();
        if (closeAfter && activeItemKeyRef.current === reqItemKey) {
          onCloseRef.current();
        }
        return updated;
      } catch (err) {
        if (mountedRef.current && activeItemKeyRef.current === reqItemKey) {
          setError(getErrorMessage(err, "Failed to apply selected variant"));
        }
        return null;
      } finally {
        applyingRef.current = false;
        if (mountedRef.current) setApplying(false);
      }
    },
    [datasetId, item.id, variants],
  );

  const applySelectedSource = useCallback(
    async (opts?: { closeAfter?: boolean }): Promise<DatasetItem | null> => {
      if (!selectedSourceId) return null;
      return activateSourceById(selectedSourceId, opts);
    },
    [activateSourceById, selectedSourceId],
  );

  const deleteSavedVariant = useCallback(
    async (variantId: string) => {
      setError(null);
      try {
        const updated = await variants.deleteVariant(variantId);
        onItemUpdatedRef.current(updated);
        onCompletedRef.current();
      } catch (err) {
        setError(getErrorMessage(err, "Failed to delete variant"));
      }
    },
    [variants],
  );

  const pruneInactiveVariants = useCallback(async () => {
    setError(null);
    try {
      const res = await variants.pruneInactive();
      onCompletedRef.current();
      return res;
    } catch (err) {
      setError(getErrorMessage(err, "Failed to clean unused variants"));
      return null;
    }
  }, [variants]);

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
    originalMeta,
    savedVariants,
    variantsRevision: variants.variantsRevision,
    activeVariantId,
    busyVariantId: variants.busyVariantId,
    leftSourceId: effectiveLeftSourceId,
    setLeftSourceId: setLeftId,
    rightSourceId: effectiveRightSourceId,
    setRightSourceId: setRightId,
    swapSides,
    selectedSourceId,
    setSelectedSourceId: setSelectedTargetId,
    applying,
    starting,
    error,
    runtimeReady,
    installStatus,
    handleInstallRuntime,
    startPreview,
    stopPreview,
    activateSourceById,
    applySelectedSource,
    deleteSavedVariant,
    pruneInactiveVariants,
    closeModal,
  };
}
