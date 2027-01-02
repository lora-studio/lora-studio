import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useRuntimeInstallStream } from "@/hooks/useRuntimeInstallStream";
import { api, type RuntimeInstallStatus, type TrainingEngineInstallStatus } from "@/lib/api";
import { type JsonEventSourceHandle, openJsonEventSource } from "@/lib/runtime/sse";
import { getErrorMessage } from "@/lib/utils";

export function isEngineStatusAutoHideable(status: TrainingEngineInstallStatus): boolean {
  return status.status === "ready" || status.stage === "cancelled" || status.error === "Cancelled";
}

export function useRuntimeInstallStreams(onRefresh: () => void) {
  const [installStatus, setInstallStatus] = useState<RuntimeInstallStatus | null>(null);
  const [engineInstallStatus, setEngineInstallStatus] =
    useState<TrainingEngineInstallStatus | null>(null);

  const engineStreamRef = useRef<JsonEventSourceHandle | null>(null);
  const engineFallbackTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const startingVlmRef = useRef(false);
  const startingEngineRef = useRef(false);
  const stoppingEngineRef = useRef(false);
  const onRefreshRef = useRef(onRefresh);

  useEffect(() => {
    onRefreshRef.current = onRefresh;
  });

  const vlmStream = useRuntimeInstallStream({
    onStatus: (status) => setInstallStatus(status),
    onReady: () => onRefreshRef.current(),
    onFailed: () => onRefreshRef.current(),
  });
  const connectVlmStream = vlmStream.connect;
  const closeVlmStream = vlmStream.close;

  const clearEngineFallbackTimer = useCallback(() => {
    if (engineFallbackTimerRef.current !== null) {
      window.clearInterval(engineFallbackTimerRef.current);
      engineFallbackTimerRef.current = null;
    }
  }, []);

  const closeEngineStream = useCallback(() => {
    clearEngineFallbackTimer();
    engineStreamRef.current?.close();
    engineStreamRef.current = null;
  }, [clearEngineFallbackTimer]);

  const syncEngineStatus = useCallback(() => {
    if (!mountedRef.current) return;
    void api
      .getTrainingEngineStatus()
      .then((res) => {
        if (!mountedRef.current) return;
        setEngineInstallStatus(res.install);
        if (res.install.status !== "installing") {
          closeEngineStream();
          onRefreshRef.current();
        }
      })
      .catch(() => {});
  }, [closeEngineStream]);

  const connectEngineStream = useCallback(() => {
    if (!mountedRef.current) return;
    closeEngineStream();
    const handle = openJsonEventSource<{ type: string; status?: TrainingEngineInstallStatus }>(
      "/api/training/engine/stream",
      {
        reconnect: {
          maxRetries: 8,
          baseDelayMs: 1000,
          maxDelayMs: 5000,
          onReconnectExhausted: (current) => {
            if (engineStreamRef.current === current) engineStreamRef.current = null;
            if (!mountedRef.current || engineFallbackTimerRef.current !== null) return;
            engineFallbackTimerRef.current = window.setInterval(syncEngineStatus, 3000);
            syncEngineStatus();
          },
        },
        onMessage: (parsed, current) => {
          if (!mountedRef.current) {
            clearEngineFallbackTimer();
            current.close();
            if (engineStreamRef.current === current) engineStreamRef.current = null;
            return;
          }
          if (!parsed.status) return;
          setEngineInstallStatus(parsed.status);
          if (parsed.status.status !== "installing") {
            clearEngineFallbackTimer();
            current.close();
            if (engineStreamRef.current === current) engineStreamRef.current = null;
            onRefreshRef.current();
          }
        },
        onError: () => {
          syncEngineStatus();
        },
      },
    );
    engineStreamRef.current = handle;
  }, [clearEngineFallbackTimer, closeEngineStream, syncEngineStatus]);

  useEffect(() => {
    let active = true;
    mountedRef.current = true;
    void api
      .getMlRuntimeStatus()
      .then((status) => {
        if (!active) return;
        if (status.status === "installing") {
          setInstallStatus(status);
          connectVlmStream();
        }
      })
      .catch(() => {});

    void api
      .getTrainingEngineStatus()
      .then((res) => {
        if (!active) return;
        if (res.install.status === "installing") {
          setEngineInstallStatus(res.install);
          connectEngineStream();
        }
      })
      .catch(() => {});

    return () => {
      active = false;
      mountedRef.current = false;
      closeVlmStream();
      closeEngineStream();
    };
  }, [closeEngineStream, closeVlmStream, connectEngineStream, connectVlmStream]);

  const handleInstallVlm = useCallback(async () => {
    if (startingVlmRef.current) return;
    startingVlmRef.current = true;
    try {
      const status = await api.installVlmRuntime();
      if (!mountedRef.current) return;
      setInstallStatus(status);
      connectVlmStream();
    } catch (err) {
      if (mountedRef.current) {
        toast.error(getErrorMessage(err, "Failed to start ML runtime install"));
      }
    } finally {
      startingVlmRef.current = false;
    }
  }, [connectVlmStream]);

  const handleInstallTrainingEngine = useCallback(async () => {
    if (startingEngineRef.current) return;
    startingEngineRef.current = true;
    try {
      const status = await api.installTrainingEngine({ update: false });
      if (!mountedRef.current) return;
      setEngineInstallStatus(status);
      connectEngineStream();
    } catch (err) {
      if (mountedRef.current) {
        toast.error(getErrorMessage(err, "Failed to start training engine install"));
      }
    } finally {
      startingEngineRef.current = false;
    }
  }, [connectEngineStream]);

  const handleStopTrainingEngineInstall = useCallback(async () => {
    if (stoppingEngineRef.current) return;
    stoppingEngineRef.current = true;
    try {
      const status = await api.stopTrainingEngineInstall();
      if (!mountedRef.current) return;
      setEngineInstallStatus(status);
      closeEngineStream();
      toast.info("Training engine installation cancelled");
    } catch (err) {
      if (mountedRef.current) {
        toast.error(getErrorMessage(err, "Failed to cancel training engine install"));
      }
    } finally {
      stoppingEngineRef.current = false;
    }
  }, [closeEngineStream]);

  const dismissVlmStatus = useCallback(() => {
    setInstallStatus((prev) => (prev?.status === "ready" ? null : prev));
  }, []);

  const dismissEngineStatus = useCallback(() => {
    setEngineInstallStatus((prev) => (prev && isEngineStatusAutoHideable(prev) ? null : prev));
  }, []);

  return {
    installStatus,
    engineInstallStatus,
    handleInstallVlm,
    handleInstallTrainingEngine,
    handleStopTrainingEngineInstall,
    dismissVlmStatus,
    dismissEngineStatus,
  };
}
