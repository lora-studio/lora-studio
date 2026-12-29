import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import {
  api,
  type RuntimeInstallStatus,
  resolveApiUrl,
  type TrainingEngineInstallStatus,
} from "@/lib/api";

export function isEngineStatusAutoHideable(status: TrainingEngineInstallStatus): boolean {
  return status.status === "ready" || status.stage === "cancelled" || status.error === "Cancelled";
}

export function useRuntimeInstallStreams(onRefresh: () => void) {
  const [installStatus, setInstallStatus] = useState<RuntimeInstallStatus | null>(null);
  const [engineInstallStatus, setEngineInstallStatus] =
    useState<TrainingEngineInstallStatus | null>(null);

  const sseRef = useRef<EventSource | null>(null);
  const engineSseRef = useRef<EventSource | null>(null);
  const mountedRef = useRef(true);
  const startingVlmRef = useRef(false);
  const startingEngineRef = useRef(false);
  const stoppingEngineRef = useRef(false);
  const onRefreshRef = useRef(onRefresh);

  useEffect(() => {
    onRefreshRef.current = onRefresh;
  });

  const connectInstallStream = useCallback(
    <T extends { status: string }>(
      path: string,
      ref: RefObject<EventSource | null>,
      setStatus: Dispatch<SetStateAction<T | null>>,
    ) => {
      if (!mountedRef.current) return;
      ref.current?.close();
      const es = new EventSource(resolveApiUrl(path));
      ref.current = es;
      es.onmessage = (event) => {
        if (!mountedRef.current) {
          es.close();
          if (ref.current === es) ref.current = null;
          return;
        }
        try {
          const parsed = JSON.parse(event.data) as {
            type: string;
            status?: T;
          };
          if (parsed.status) {
            setStatus(parsed.status);
            if (parsed.status.status === "ready" || parsed.status.status === "failed") {
              es.close();
              ref.current = null;
              onRefreshRef.current();
            }
          }
        } catch {
          // ignore keepalive
        }
      };
      es.onerror = () => {
        es.close();
        ref.current = null;
      };
    },
    [],
  );

  const connectVlmStream = useCallback(() => {
    connectInstallStream("/api/system/runtime/stream", sseRef, setInstallStatus);
  }, [connectInstallStream]);

  const connectEngineStream = useCallback(() => {
    connectInstallStream("/api/training/engine/stream", engineSseRef, setEngineInstallStatus);
  }, [connectInstallStream]);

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
      sseRef.current?.close();
      sseRef.current = null;
      engineSseRef.current?.close();
      engineSseRef.current = null;
    };
  }, [connectEngineStream, connectVlmStream]);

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
        toast.error(err instanceof Error ? err.message : "Failed to start ML runtime install");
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
        toast.error(err instanceof Error ? err.message : "Failed to start training engine install");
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
      engineSseRef.current?.close();
      engineSseRef.current = null;
      toast.info("Training engine installation cancelled");
    } catch (err) {
      if (mountedRef.current) {
        toast.error(
          err instanceof Error ? err.message : "Failed to cancel training engine install",
        );
      }
    } finally {
      stoppingEngineRef.current = false;
    }
  }, []);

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
