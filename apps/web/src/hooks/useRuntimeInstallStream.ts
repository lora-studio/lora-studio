import { useCallback, useEffect, useRef } from "react";
import { api, type RuntimeInstallStatus } from "@/lib/api";
import { type JsonEventSourceHandle, openJsonEventSource } from "@/lib/runtime/sse";

interface RuntimeInstallStreamMessage {
  type: string;
  status?: RuntimeInstallStatus;
}

interface UseRuntimeInstallStreamOptions {
  onStatus: (status: RuntimeInstallStatus) => void;
  onReady?: (status: RuntimeInstallStatus) => void;
  onFailed?: (status: RuntimeInstallStatus) => void;
  onError?: () => void;
  canConnect?: () => boolean;
}

export function useRuntimeInstallStream({
  onStatus,
  onReady,
  onFailed,
  onError,
  canConnect,
}: UseRuntimeInstallStreamOptions) {
  const handleRef = useRef<JsonEventSourceHandle | null>(null);
  const fallbackTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const onStatusRef = useRef(onStatus);
  const onReadyRef = useRef(onReady);
  const onFailedRef = useRef(onFailed);
  const onErrorRef = useRef(onError);
  const canConnectRef = useRef(canConnect);

  useEffect(() => {
    onStatusRef.current = onStatus;
    onReadyRef.current = onReady;
    onFailedRef.current = onFailed;
    onErrorRef.current = onError;
    canConnectRef.current = canConnect;
  });

  const clearFallbackTimer = useCallback(() => {
    if (fallbackTimerRef.current !== null) {
      window.clearInterval(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
  }, []);

  const close = useCallback(() => {
    clearFallbackTimer();
    handleRef.current?.close();
    handleRef.current = null;
  }, [clearFallbackTimer]);

  const syncStatus = useCallback(() => {
    if (!mountedRef.current || (canConnectRef.current && !canConnectRef.current())) return;
    void api
      .getMlRuntimeStatus()
      .then((latest) => {
        if (!mountedRef.current || (canConnectRef.current && !canConnectRef.current())) return;
        onStatusRef.current(latest);
        if (latest.status !== "installing") {
          close();
          if (latest.status === "ready") {
            onReadyRef.current?.(latest);
          } else if (latest.status === "failed") {
            onFailedRef.current?.(latest);
          }
        }
      })
      .catch(() => {});
  }, [close]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      close();
    };
  }, [close]);

  const connect = useCallback(() => {
    if (!mountedRef.current) return;
    if (canConnectRef.current && !canConnectRef.current()) return;
    close();

    const handle = openJsonEventSource<RuntimeInstallStreamMessage>("/api/system/runtime/stream", {
      reconnect: {
        maxRetries: 8,
        baseDelayMs: 1000,
        maxDelayMs: 5000,
        onReconnectExhausted: (current) => {
          if (handleRef.current === current) handleRef.current = null;
          if (!mountedRef.current || (canConnectRef.current && !canConnectRef.current())) return;
          if (fallbackTimerRef.current === null) {
            fallbackTimerRef.current = window.setInterval(syncStatus, 3000);
          }
          syncStatus();
        },
      },
      onMessage: (parsed, current) => {
        if (!mountedRef.current || (canConnectRef.current && !canConnectRef.current())) {
          clearFallbackTimer();
          current.close();
          if (handleRef.current === current) handleRef.current = null;
          return;
        }
        if (!parsed.status) return;
        onStatusRef.current(parsed.status);
        if (parsed.status.status === "ready") {
          clearFallbackTimer();
          current.close();
          if (handleRef.current === current) handleRef.current = null;
          onReadyRef.current?.(parsed.status);
        } else if (parsed.status.status === "failed") {
          clearFallbackTimer();
          current.close();
          if (handleRef.current === current) handleRef.current = null;
          onFailedRef.current?.(parsed.status);
        } else if (parsed.status.status === "idle") {
          clearFallbackTimer();
          current.close();
          if (handleRef.current === current) handleRef.current = null;
        }
      },
      onError: () => {
        syncStatus();
        onErrorRef.current?.();
      },
    });
    handleRef.current = handle;
  }, [clearFallbackTimer, close, syncStatus]);

  return { connect, close };
}
