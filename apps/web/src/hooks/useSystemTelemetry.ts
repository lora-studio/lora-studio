import { useCallback, useEffect, useState } from "react";
import { api, getApiAuthToken, getApiBaseUrl, type SystemInfoResponse } from "@/lib/api";

export function useSystemTelemetry(backendReady: boolean) {
  const [systemInfo, setSystemInfo] = useState<SystemInfoResponse | null>(null);

  const fetchSystemInfo = useCallback(async () => {
    try {
      const info = await api.getSystemInfo();
      setSystemInfo(info);
    } catch {
      // handled via lifecycle status
    }
  }, []);

  // Connect to live WebSocket telemetry when backend is ready, with HTTP polling fallback
  useEffect(() => {
    if (!backendReady) return;

    let ws: WebSocket | null = null;
    let pollTimer: number | null = null;
    let closed = false;

    const loadSystemInfo = async () => {
      try {
        const info = await api.getSystemInfo();
        if (!closed) setSystemInfo(info);
      } catch {
        // handled via lifecycle status
      }
    };

    void loadSystemInfo();

    const startPolling = () => {
      if (pollTimer !== null || closed) return;
      pollTimer = window.setInterval(() => {
        void loadSystemInfo();
      }, 3000);
    };

    try {
      const base = getApiBaseUrl() || window.location.origin;
      const wsBase = `${base.replace(/^http/, "ws")}/api/system/ws`;
      const apiToken = getApiAuthToken();
      const wsUrl = apiToken ? `${wsBase}?token=${encodeURIComponent(apiToken)}` : wsBase;
      ws = new WebSocket(wsUrl);
      ws.onmessage = (event) => {
        try {
          if (!closed) {
            setSystemInfo(JSON.parse(event.data) as SystemInfoResponse);
          }
        } catch {
          // ignore malformed frames
        }
      };
      ws.onerror = () => startPolling();
      ws.onclose = () => startPolling();
    } catch {
      startPolling();
    }

    return () => {
      closed = true;
      ws?.close();
      if (pollTimer !== null) window.clearInterval(pollTimer);
    };
  }, [backendReady]);

  return { systemInfo, fetchSystemInfo };
}
