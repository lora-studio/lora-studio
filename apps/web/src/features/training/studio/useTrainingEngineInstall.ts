import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api, type TrainingEngineHealth, type TrainingEngineInstallStatus } from "@/lib/api";
import { type JsonEventSourceHandle, openJsonEventSource } from "@/lib/runtime/sse";
import { getErrorMessage } from "@/lib/utils";

export const STAGE_LABELS: Record<string, string> = {
  preparing: "Preparing",
  cloning: "Repository",
  creating_venv: "Virtualenv",
  installing_torch: "PyTorch",
  installing_deps: "Dependencies",
  verifying: "Verifying",
  ready: "Ready",
  cancelled: "Cancelled",
  failed: "Failed",
};

interface UseTrainingEngineInstallParams {
  initialHealth: TrainingEngineHealth | null;
  customPath?: string;
  onHealthChanged: (health: TrainingEngineHealth, options?: { fromInstall?: boolean }) => void;
}

export function useTrainingEngineInstall({
  initialHealth,
  customPath,
  onHealthChanged,
}: UseTrainingEngineInstallParams) {
  const [health, setHealth] = useState<TrainingEngineHealth | null>(initialHealth);
  const [install, setInstall] = useState<TrainingEngineInstallStatus | null>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const [showLogs, setShowLogs] = useState(false);
  const [checking, setChecking] = useState(false);
  const [starting, setStarting] = useState(false);
  const [stopping, setStopping] = useState(false);

  const sseRef = useRef<JsonEventSourceHandle | null>(null);
  const fallbackTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const statusSeqRef = useRef(0);
  const startingRef = useRef(false);
  const stoppingRef = useRef(false);
  const logRef = useRef<HTMLPreElement>(null);
  const onHealthChangedRef = useRef(onHealthChanged);
  const engineKindRef = useRef(health?.engine);

  useEffect(() => {
    onHealthChangedRef.current = onHealthChanged;
    engineKindRef.current = health?.engine;
  });

  // Sync initialHealth from parent presets load before first direct engine status poll completes
  const [prevInitialHealth, setPrevInitialHealth] = useState(initialHealth);
  if (initialHealth !== prevInitialHealth) {
    setPrevInitialHealth(initialHealth);
    if (initialHealth && !health) {
      setHealth(initialHealth);
    }
  }

  const clearFallbackTimer = useCallback(() => {
    if (fallbackTimerRef.current !== null) {
      window.clearInterval(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
  }, []);

  const closeStream = useCallback(() => {
    clearFallbackTimer();
    sseRef.current?.close();
    sseRef.current = null;
  }, [clearFallbackTimer]);

  const refreshStatus = useCallback(
    async (options?: { fromInstall?: boolean; silent?: boolean }) => {
      const seq = ++statusSeqRef.current;
      if (!options?.silent) setChecking(true);
      try {
        const res = await api.getTrainingEngineStatus(customPath);
        if (!mountedRef.current || seq !== statusSeqRef.current) return null;
        setHealth(res.health);
        setInstall(res.install);
        onHealthChangedRef.current(res.health, { fromInstall: options?.fromInstall });
        return res;
      } catch (err) {
        if (!mountedRef.current || seq !== statusSeqRef.current) return null;
        if (!options?.silent) {
          toast.error(getErrorMessage(err, "Failed to inspect training engine"));
        }
        return null;
      } finally {
        if (!options?.silent && mountedRef.current && seq === statusSeqRef.current) {
          setChecking(false);
        }
      }
    },
    [customPath],
  );

  const connectStream = useCallback(() => {
    if (!mountedRef.current) return;
    closeStream();
    const handle = openJsonEventSource<{
      type: string;
      status?: TrainingEngineInstallStatus;
      health?: TrainingEngineHealth;
      logs?: string[];
      line?: string;
    }>("/api/training/engine/stream", {
      reconnect: {
        maxRetries: 8,
        baseDelayMs: 1000,
        maxDelayMs: 5000,
        onReconnectExhausted: (current) => {
          if (sseRef.current === current) sseRef.current = null;
          if (!mountedRef.current || fallbackTimerRef.current !== null) return;
          const poll = () => {
            void refreshStatus({ silent: true }).then((res) => {
              if (!res || res.install.status === "installing") return;
              clearFallbackTimer();
              if (res.install.status === "ready") {
                void refreshStatus({ fromInstall: true, silent: true });
              }
            });
          };
          fallbackTimerRef.current = window.setInterval(poll, 3000);
          poll();
        },
      },
      onMessage: (msg, current) => {
        if (!mountedRef.current) {
          clearFallbackTimer();
          current.close();
          if (sseRef.current === current) sseRef.current = null;
          return;
        }
        if (msg.type === "snapshot") {
          if (msg.status) setInstall(msg.status);
          if (msg.logs) setLogs(msg.logs);
          if (msg.status && msg.status.status !== "installing") {
            clearFallbackTimer();
            current.close();
            if (sseRef.current === current) sseRef.current = null;
            void refreshStatus({ fromInstall: msg.status.status === "ready", silent: true });
          }
        } else if (msg.type === "log" && msg.line) {
          const line = msg.line;
          setLogs((prev) => [...prev.slice(-300), line]);
        } else if (msg.type === "status" && msg.status) {
          setInstall(msg.status);
          if (msg.status.status !== "installing") {
            clearFallbackTimer();
            current.close();
            if (sseRef.current === current) sseRef.current = null;
            void refreshStatus({ fromInstall: msg.status.status === "ready", silent: true });
          }
        } else if (msg.type === "done") {
          if (msg.status) setInstall(msg.status);
          clearFallbackTimer();
          current.close();
          if (sseRef.current === current) sseRef.current = null;
          if (msg.health) {
            setHealth(msg.health);
            onHealthChangedRef.current(msg.health, { fromInstall: true });
          } else {
            void refreshStatus({ fromInstall: true, silent: true });
          }
          toast.success(
            (msg.health?.engine ?? engineKindRef.current) === "mflux"
              ? "mflux (Apple MLX) training engine is ready!"
              : "ostris/ai-toolkit training engine is ready!",
          );
        } else if (msg.type === "error") {
          if (msg.status) setInstall(msg.status);
          clearFallbackTimer();
          current.close();
          if (sseRef.current === current) sseRef.current = null;
          void refreshStatus({ silent: true });
        }
      },
      onError: () => {
        void refreshStatus({ silent: true }).then((res) => {
          if (res && res.install.status !== "installing") {
            closeStream();
          }
        });
      },
    });
    sseRef.current = handle;
  }, [clearFallbackTimer, closeStream, refreshStatus]);

  useEffect(() => {
    let cancelled = false;
    statusSeqRef.current += 1;
    const delayMs = customPath?.trim() ? 350 : 0;
    const timer = window.setTimeout(() => {
      const seq = ++statusSeqRef.current;
      void api
        .getTrainingEngineStatus(customPath)
        .then((res) => {
          if (cancelled || !mountedRef.current || seq !== statusSeqRef.current) return;
          setHealth(res.health);
          setInstall(res.install);
          onHealthChangedRef.current(res.health);
          if (res.install.status === "installing") {
            connectStream();
          }
        })
        .catch(() => {
          // handled silently; presets fallback remains visible
        });
    }, delayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      statusSeqRef.current += 1;
    };
  }, [connectStream, customPath]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      statusSeqRef.current += 1;
      closeStream();
    };
  }, [closeStream]);

  useEffect(() => {
    const el = logRef.current;
    if (el && showLogs) {
      el.scrollTop = el.scrollHeight;
    }
  }, [logs, showLogs]);

  const handleStartInstall = async (update = false) => {
    if (startingRef.current) return;
    startingRef.current = true;
    setStarting(true);
    setLogs([]);
    try {
      const status = await api.installTrainingEngine({ update });
      if (!mountedRef.current) return;
      setInstall(status);
      connectStream();
    } catch (err) {
      if (mountedRef.current) {
        toast.error(err instanceof Error ? err.message : "Failed to start engine installation");
      }
    } finally {
      startingRef.current = false;
      if (mountedRef.current) setStarting(false);
    }
  };

  const handleCancelInstall = async () => {
    if (stoppingRef.current) return;
    stoppingRef.current = true;
    setStopping(true);
    try {
      const status = await api.stopTrainingEngineInstall();
      if (!mountedRef.current) return;
      setInstall(status);
      closeStream();
      toast.info("Training engine installation cancelled");
    } catch (err) {
      if (mountedRef.current) {
        toast.error(err instanceof Error ? err.message : "Failed to cancel installation");
      }
    } finally {
      stoppingRef.current = false;
      if (mountedRef.current) setStopping(false);
    }
  };

  return {
    health,
    install,
    logs,
    showLogs,
    setShowLogs,
    checking,
    starting,
    stopping,
    logRef,
    refreshStatus,
    handleStartInstall,
    handleCancelInstall,
  };
}
