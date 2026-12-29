import { useCallback, useEffect, useRef, useState } from "react";
import {
  API_UNAUTHORIZED_EVENT,
  api,
  getApiAuthToken,
  getApiBaseUrl,
  setApiAuthToken,
  setApiBaseUrl,
} from "@/lib/api";

export interface BackendLifecycleStatus {
  state: "starting" | "bootstrapping" | "auth_required" | "ready" | "error";
  mode: "dev" | "prod" | "web";
  baseUrl: string | null;
  message: string;
  progress: number | null;
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function isHeadlessWebRuntime(): boolean {
  return !isTauriRuntime() && !import.meta.env.DEV;
}

export function useBackendLifecycle() {
  const [status, setStatus] = useState<BackendLifecycleStatus>({
    state: "starting",
    mode: isTauriRuntime() ? "prod" : "web",
    baseUrl: getApiBaseUrl(),
    message: "Connecting to LoRA Studio backend...",
    progress: 15,
  });
  const checkingAuthRef = useRef(false);
  const mountedRef = useRef(true);
  const probeSeqRef = useRef(0);
  const probingRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      probeSeqRef.current += 1;
      probingRef.current = false;
    };
  }, []);

  const probeHealth = useCallback(
    async ({ force = false }: { force?: boolean } = {}): Promise<"ok" | "error" | "stale"> => {
      if (!force && probingRef.current) {
        return "stale";
      }
      const seq = ++probeSeqRef.current;
      probingRef.current = true;
      try {
        const health = await api.getHealth();
        if (!mountedRef.current || seq !== probeSeqRef.current) return "stale";
        if (health.auth_required) {
          const session = await api.getAuthSession();
          if (!mountedRef.current || seq !== probeSeqRef.current) return "stale";
          if (session.authenticated) {
            const localToken = getApiAuthToken();
            if (!session.cookie_active && localToken) {
              await api.createAuthSession(localToken).catch(() => {});
              if (!mountedRef.current || seq !== probeSeqRef.current) return "stale";
            }
            setStatus((prev) => ({
              ...prev,
              state: "ready",
              baseUrl: getApiBaseUrl(),
              message: "Connected",
              progress: 100,
            }));
            return "ok";
          }
          setApiAuthToken(null);
          setStatus((prev) => ({
            ...prev,
            state: "auth_required",
            baseUrl: getApiBaseUrl(),
            message: "Enter the server API token to unlock this LoRA Studio instance.",
            progress: null,
          }));
          return "ok";
        }

        setStatus((prev) => ({
          ...prev,
          state: "ready",
          baseUrl: getApiBaseUrl(),
          message: "Connected",
          progress: 100,
        }));
        return "ok";
      } catch {
        if (!mountedRef.current || seq !== probeSeqRef.current) return "stale";
        return "error";
      } finally {
        if (seq === probeSeqRef.current) {
          probingRef.current = false;
        }
      }
    },
    [],
  );

  const unlock = useCallback(async (token: string) => {
    const trimmed = token.trim();
    if (!trimmed) {
      throw new Error("Enter an API token.");
    }
    await api.createAuthSession(trimmed);
    setApiAuthToken(trimmed);
    if (!mountedRef.current) return;
    setStatus((prev) => ({
      ...prev,
      state: "ready",
      baseUrl: getApiBaseUrl(),
      message: "Connected",
      progress: 100,
    }));
  }, []);

  const retry = useCallback(async () => {
    probeSeqRef.current += 1;
    probingRef.current = false;
    if (isTauriRuntime()) {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const next = await invoke<BackendLifecycleStatus>("restart_backend");
        if (!mountedRef.current) return;
        probeSeqRef.current += 1;
        probingRef.current = false;
        if (next.baseUrl) setApiBaseUrl(next.baseUrl);
        setStatus(next);
        return;
      } catch {
        // fall through to HTTP probe
      }
    }
    if (!mountedRef.current) return;
    setStatus((prev) => ({
      ...prev,
      state: "starting",
      message: "Reconnecting to backend...",
      progress: 40,
    }));
    const result = await probeHealth({ force: true });
    if (!mountedRef.current) return;
    if (result === "error") {
      setStatus((prev) => ({
        ...prev,
        state: "error",
        message: "Backend server unreachable. Run `pnpm run dev:backend` on port 8000.",
        progress: null,
      }));
    }
  }, [probeHealth]);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;

    async function init() {
      if (isTauriRuntime()) {
        try {
          const [{ invoke }, { listen }] = await Promise.all([
            import("@tauri-apps/api/core"),
            import("@tauri-apps/api/event"),
          ]);
          if (!active) return;

          let receivedEvent = false;
          const stop = await listen<BackendLifecycleStatus>("backend-status", (event) => {
            if (!active) return;
            receivedEvent = true;
            probeSeqRef.current += 1;
            probingRef.current = false;
            if (event.payload.baseUrl) setApiBaseUrl(event.payload.baseUrl);
            setStatus(event.payload);
          });
          if (!active) {
            stop();
            return;
          }
          unlisten = stop;

          const initial = await invoke<BackendLifecycleStatus>("get_backend_status");
          if (active && !receivedEvent) {
            probeSeqRef.current += 1;
            probingRef.current = false;
            if (initial.baseUrl) setApiBaseUrl(initial.baseUrl);
            setStatus(initial);
          }
          return;
        } catch {
          // fallback to direct HTTP probing
        }
      }

      const result = await probeHealth({ force: true });
      if (!active) return;
      if (result === "error") {
        setStatus({
          state: "error",
          mode: "web",
          baseUrl: getApiBaseUrl(),
          message: "Backend server unreachable. Start it with `pnpm run dev:backend`.",
          progress: null,
        });
      }
    }

    void init();
    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, [probeHealth]);

  // Recover cleanly when a server token is enabled or rotated mid-session
  useEffect(() => {
    const onUnauthorized = () => {
      if (checkingAuthRef.current) return;
      checkingAuthRef.current = true;
      void api
        .getAuthSession()
        .then((session) => {
          if (!mountedRef.current) return;
          if (session.auth_required && !session.authenticated) {
            setApiAuthToken(null);
            setStatus((prev) => ({
              ...prev,
              state: "auth_required",
              baseUrl: getApiBaseUrl(),
              message: "Session expired or API token rotated. Enter the server API token.",
              progress: null,
            }));
          }
        })
        .catch(() => {})
        .finally(() => {
          checkingAuthRef.current = false;
        });
    };
    window.addEventListener(API_UNAUTHORIZED_EVENT, onUnauthorized);
    return () => {
      window.removeEventListener(API_UNAUTHORIZED_EVENT, onUnauthorized);
    };
  }, []);

  // Keep polling periodically when in error state (dev/web) so starting the backend auto-recovers
  useEffect(() => {
    if (
      status.state !== "error" ||
      status.mode === "prod" ||
      (status.mode !== "web" && !status.baseUrl)
    ) {
      return;
    }
    const id = window.setInterval(() => {
      void probeHealth();
    }, 3000);
    return () => {
      window.clearInterval(id);
    };
  }, [status.state, status.mode, status.baseUrl, probeHealth]);

  return { status, retry, unlock };
}
