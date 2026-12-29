import { useCallback, useEffect, useRef } from "react";
import type { RuntimeInstallStatus } from "@/lib/api";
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

  const close = useCallback(() => {
    handleRef.current?.close();
    handleRef.current = null;
  }, []);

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
    handleRef.current?.close();

    const handle = openJsonEventSource<RuntimeInstallStreamMessage>("/api/system/runtime/stream", {
      onMessage: (parsed, current) => {
        if (!mountedRef.current || (canConnectRef.current && !canConnectRef.current())) {
          current.close();
          if (handleRef.current === current) handleRef.current = null;
          return;
        }
        if (!parsed.status) return;
        onStatusRef.current(parsed.status);
        if (parsed.status.status === "ready") {
          current.close();
          if (handleRef.current === current) handleRef.current = null;
          onReadyRef.current?.(parsed.status);
        } else if (parsed.status.status === "failed") {
          current.close();
          if (handleRef.current === current) handleRef.current = null;
          onFailedRef.current?.(parsed.status);
        }
      },
      onError: (current) => {
        if (handleRef.current === current) handleRef.current = null;
        onErrorRef.current?.();
      },
    });
    handleRef.current = handle;
  }, []);

  return { connect, close };
}
