import { useCallback, useEffect, useRef, useState } from "react";
import { useRuntimeInstallStream } from "@/hooks/useRuntimeInstallStream";
import {
  api,
  type AutotagJobStatus,
  type DatasetItem,
  type RuntimeInstallStatus,
  type SystemInfoResponse,
} from "@/lib/api";
import { type JsonEventSourceHandle, openJsonEventSource } from "@/lib/runtime/sse";
import { getErrorMessage } from "@/lib/utils";

export type WorkerJobStatus = AutotagJobStatus;

interface UseDatasetWorkerJobOptions {
  open: boolean;
  datasetId: string;
  streamPath: string;
  getStatus: (datasetId: string) => Promise<WorkerJobStatus>;
  stopJob: (datasetId: string) => Promise<WorkerJobStatus>;
  isRuntimeReady: (sys: SystemInfoResponse) => boolean;
  onRuntimeDetected?: (ready: boolean) => void;
  onItemUpdated: (item: DatasetItem) => void;
  onCompleted: () => void;
  pollStatusOnStreamError?: boolean;
}

export function useDatasetWorkerJob({
  open,
  datasetId,
  streamPath,
  getStatus,
  stopJob,
  isRuntimeReady,
  onRuntimeDetected,
  onItemUpdated,
  onCompleted,
  pollStatusOnStreamError = true,
}: UseDatasetWorkerJobOptions) {
  const [jobStatus, setJobStatus] = useState<WorkerJobStatus | null>(null);
  const [systemInfo, setSystemInfo] = useState<SystemInfoResponse | null>(null);
  const [runtimeReady, setRuntimeReady] = useState<boolean | null>(null);
  const [installStatus, setInstallStatus] = useState<RuntimeInstallStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  const sseRef = useRef<JsonEventSourceHandle | null>(null);
  const fallbackTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const datasetIdRef = useRef(datasetId);
  const installingRef = useRef(false);
  const stoppingRef = useRef(false);
  const openRef = useRef(open);
  const getStatusRef = useRef(getStatus);
  const stopJobRef = useRef(stopJob);
  const isRuntimeReadyRef = useRef(isRuntimeReady);
  const onRuntimeDetectedRef = useRef(onRuntimeDetected);
  const onItemUpdatedRef = useRef(onItemUpdated);
  const onCompletedRef = useRef(onCompleted);

  useEffect(() => {
    openRef.current = open;
    datasetIdRef.current = datasetId;
    getStatusRef.current = getStatus;
    stopJobRef.current = stopJob;
    isRuntimeReadyRef.current = isRuntimeReady;
    onRuntimeDetectedRef.current = onRuntimeDetected;
    onItemUpdatedRef.current = onItemUpdated;
    onCompletedRef.current = onCompleted;
  });

  const installStream = useRuntimeInstallStream({
    canConnect: () => mountedRef.current && openRef.current,
    onStatus: (status) => setInstallStatus(status),
    onReady: () => {
      setRuntimeReady(true);
      void api
        .getSystemInfo()
        .then((freshSys) => {
          if (mountedRef.current && openRef.current) setSystemInfo(freshSys);
        })
        .catch(() => {});
    },
  });
  const connectInstallStream = installStream.connect;
  const closeInstallStream = installStream.close;

  const clearFallbackTimer = useCallback(() => {
    if (fallbackTimerRef.current !== null) {
      window.clearInterval(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
  }, []);

  const closeStreams = useCallback(() => {
    clearFallbackTimer();
    sseRef.current?.close();
    sseRef.current = null;
    closeInstallStream();
  }, [clearFallbackTimer, closeInstallStream]);

  const syncWorkerStatus = useCallback(
    (reqDatasetId: string) => {
      if (!mountedRef.current || !openRef.current || datasetIdRef.current !== reqDatasetId) return;
      void getStatusRef
        .current(reqDatasetId)
        .then((latest) => {
          if (!mountedRef.current || !openRef.current || datasetIdRef.current !== reqDatasetId) {
            return;
          }
          setJobStatus(latest.status !== "idle" ? latest : null);
          if (latest.status !== "running") {
            clearFallbackTimer();
            sseRef.current?.close();
            sseRef.current = null;
            onCompletedRef.current();
          }
        })
        .catch(() => {});
    },
    [clearFallbackTimer],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      closeStreams();
    };
  }, [closeStreams]);

  const connectStream = useCallback(() => {
    if (!mountedRef.current || !openRef.current) return;
    clearFallbackTimer();
    sseRef.current?.close();
    const handle = openJsonEventSource<{
      type: string;
      status?: WorkerJobStatus;
      item?: DatasetItem | null;
    }>(streamPath, {
      reconnect: {
        maxRetries: 8,
        baseDelayMs: 1000,
        maxDelayMs: 5000,
        onReconnectExhausted: (current) => {
          if (sseRef.current === current) sseRef.current = null;
          if (!pollStatusOnStreamError || !mountedRef.current || !openRef.current) return;
          if (fallbackTimerRef.current === null) {
            fallbackTimerRef.current = window.setInterval(() => syncWorkerStatus(datasetId), 3000);
          }
          syncWorkerStatus(datasetId);
        },
      },
      onMessage: (parsed, current) => {
        if (!mountedRef.current || !openRef.current) {
          clearFallbackTimer();
          current.close();
          if (sseRef.current === current) sseRef.current = null;
          return;
        }
        if (parsed.status) {
          setJobStatus(parsed.status.status !== "idle" ? parsed.status : null);
        }
        if (parsed.type === "item" && parsed.item) {
          onItemUpdatedRef.current(parsed.item);
        }
        if (
          parsed.type === "done" ||
          parsed.type === "error" ||
          parsed.status?.status === "idle" ||
          parsed.status?.status === "completed" ||
          parsed.status?.status === "cancelled" ||
          parsed.status?.status === "failed"
        ) {
          clearFallbackTimer();
          current.close();
          if (sseRef.current === current) sseRef.current = null;
          onCompletedRef.current();
        }
      },
      onError: () => {
        if (pollStatusOnStreamError && mountedRef.current && openRef.current) {
          syncWorkerStatus(datasetId);
        }
      },
    });
    sseRef.current = handle;
  }, [clearFallbackTimer, datasetId, pollStatusOnStreamError, streamPath, syncWorkerStatus]);

  useEffect(() => {
    if (!open) {
      closeStreams();
      return;
    }

    let active = true;
    void Promise.all([
      api.getSystemInfo(),
      api.getMlRuntimeStatus(),
      getStatusRef.current(datasetId),
    ])
      .then(([sys, rt, st]) => {
        if (!active) return;
        setSystemInfo(sys);
        const ready = isRuntimeReadyRef.current(sys);
        setRuntimeReady(ready);
        onRuntimeDetectedRef.current?.(ready);
        if (rt.status !== "idle") {
          setInstallStatus(rt);
          if (rt.status === "installing") {
            connectInstallStream();
          }
        }
        setJobStatus(st.status !== "idle" ? st : null);
        if (st.status === "running") {
          connectStream();
        }
      })
      .catch(() => {});

    return () => {
      active = false;
      closeStreams();
    };
  }, [open, datasetId, connectStream, connectInstallStream, closeStreams]);

  const handleInstallRuntime = useCallback(
    async (fallbackErr = "Failed to start ML runtime install") => {
      if (installingRef.current) return;
      installingRef.current = true;
      setError(null);
      try {
        const status = await api.installVlmRuntime();
        if (!mountedRef.current || !openRef.current) return;
        setInstallStatus(status);
        connectInstallStream();
      } catch (err) {
        if (!mountedRef.current || !openRef.current) return;
        setError(getErrorMessage(err, fallbackErr));
      } finally {
        installingRef.current = false;
      }
    },
    [connectInstallStream],
  );

  const handleStop = useCallback(async () => {
    if (stoppingRef.current) return;
    stoppingRef.current = true;
    const reqDatasetId = datasetId;
    try {
      const status = await stopJobRef.current(reqDatasetId);
      if (!mountedRef.current || !openRef.current || datasetIdRef.current !== reqDatasetId) {
        return;
      }
      setJobStatus(status);
      sseRef.current?.close();
      sseRef.current = null;
      onCompletedRef.current();
    } catch {
      // ignore
    } finally {
      stoppingRef.current = false;
    }
  }, [datasetId]);

  return {
    jobStatus,
    setJobStatus,
    systemInfo,
    runtimeReady,
    installStatus,
    error,
    setError,
    handleInstallRuntime,
    handleStop,
  };
}
