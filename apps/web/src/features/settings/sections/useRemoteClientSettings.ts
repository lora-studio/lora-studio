import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { notifyRemoteServerChanged } from "@/hooks/useRemoteServerStatus";
import { api, type RemoteServerConfigResponse, type RemoteServerProbeResponse } from "@/lib/api";
import { CACHE_KEYS, fetchWithCache, getCachedValue, setCachedValue } from "@/lib/app/query-cache";
import { parsePairingInput } from "./remote-pairing";
import { formatMaskedToken } from "./settings-helpers";
import { useTokenSpoiler } from "./useTokenSpoiler";
import { getErrorMessage } from "@/lib/utils";

export function useRemoteClientSettings(backendReady: boolean) {
  const [config, setConfig] = useState<RemoteServerConfigResponse | null>(
    () => getCachedValue<RemoteServerConfigResponse>(CACHE_KEYS.remoteConfig) ?? null,
  );
  const [enabled, setEnabled] = useState(
    () => getCachedValue<RemoteServerConfigResponse>(CACHE_KEYS.remoteConfig)?.enabled ?? false,
  );
  const [urlInput, setUrlInput] = useState(
    () => getCachedValue<RemoteServerConfigResponse>(CACHE_KEYS.remoteConfig)?.url ?? "",
  );
  const [nameInput, setNameInput] = useState(
    () => getCachedValue<RemoteServerConfigResponse>(CACHE_KEYS.remoteConfig)?.name ?? "",
  );
  const [tokenInput, setTokenInput] = useState("");
  const [editingToken, setEditingToken] = useState(false);
  const [showNewToken, setShowNewToken] = useState(false);
  const [pairingInput, setPairingInput] = useState("");
  const [loading, setLoading] = useState(
    () => backendReady && !getCachedValue(CACHE_KEYS.remoteConfig),
  );
  const [saving, setSaving] = useState(false);
  const [togglingEnabled, setTogglingEnabled] = useState(false);
  const [probing, setProbing] = useState(false);
  const [updatingRemote, setUpdatingRemote] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [confirmRemoveOpen, setConfirmRemoveOpen] = useState(false);
  const [probe, setProbe] = useState<RemoteServerProbeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const postUpdateTimerRef = useRef<number | null>(null);
  const probeSeqRef = useRef(0);
  const togglingEnabledRef = useRef(false);
  const latestTestConnectionRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      probeSeqRef.current += 1;
      if (postUpdateTimerRef.current !== null) {
        window.clearTimeout(postUpdateTimerRef.current);
        postUpdateTimerRef.current = null;
      }
    };
  }, []);

  const spoiler = useTokenSpoiler({
    fetchToken: async () => {
      const res = await api.revealRemoteServerToken();
      return res.token ?? null;
    },
    copiedToast: "Remote API token copied",
  });
  const { reset: resetSpoiler } = spoiler;

  const syncFromConfig = useCallback((res: RemoteServerConfigResponse) => {
    setConfig(res);
    setEnabled(res.enabled);
    setUrlInput(res.url ?? "");
    setNameInput(res.name ?? "");
  }, []);

  useEffect(() => {
    if (!backendReady) return;
    let active = true;
    fetchWithCache(CACHE_KEYS.remoteConfig, () => api.getRemoteServerConfig(), { staleMs: 10_000 })
      .then((res) => {
        if (!active || !mountedRef.current) return;
        syncFromConfig(res);
        if (res.url) {
          const probeSeq = ++probeSeqRef.current;
          void api
            .probeRemoteServer({})
            .then((p) => {
              if (active && mountedRef.current && probeSeq === probeSeqRef.current) {
                setProbe(p);
              }
            })
            .catch(() => {});
        }
      })
      .catch((err) => {
        if (active && mountedRef.current) {
          setError(getErrorMessage(err, "Failed to load remote server settings"));
        }
      })
      .finally(() => {
        if (active && mountedRef.current) setLoading(false);
      });
    return () => {
      active = false;
      probeSeqRef.current += 1;
    };
  }, [backendReady, syncFromConfig]);

  const handleToggleEnabled = async (nextEnabled: boolean) => {
    if (togglingEnabledRef.current) return;
    togglingEnabledRef.current = true;
    setTogglingEnabled(true);
    setEnabled(nextEnabled);
    setError(null);
    try {
      const updated = await api.updateRemoteServerConfig({
        enabled: nextEnabled,
        clear_token: false,
      });
      setCachedValue(CACHE_KEYS.remoteConfig, updated);
      if (!mountedRef.current) return;
      setConfig(updated);
      notifyRemoteServerChanged();
    } catch (err) {
      if (!mountedRef.current) return;
      setEnabled(!nextEnabled);
      setError(getErrorMessage(err, "Failed to update setting"));
    } finally {
      togglingEnabledRef.current = false;
      if (mountedRef.current) setTogglingEnabled(false);
    }
  };

  const saveAndProbe = async (overrides?: {
    enabled?: boolean;
    url?: string;
    name?: string;
    token?: string;
    clear_token?: boolean;
  }) => {
    const nextEnabled = overrides?.enabled ?? enabled;
    const nextUrl = (overrides?.url ?? urlInput).trim();
    const nextName = (overrides?.name ?? nameInput).trim();
    const nextToken = (overrides?.token ?? tokenInput).trim();
    const nextClearToken = Boolean(overrides?.clear_token);

    setError(null);
    setSaving(true);
    try {
      const updated = await api.updateRemoteServerConfig({
        enabled: nextEnabled,
        url: nextUrl,
        name: nextName,
        clear_token: nextClearToken,
        ...(nextToken ? { token: nextToken } : {}),
      });
      setCachedValue(CACHE_KEYS.remoteConfig, updated);
      if (!mountedRef.current) {
        notifyRemoteServerChanged();
        return;
      }
      syncFromConfig(updated);
      setTokenInput("");
      setEditingToken(false);
      setShowNewToken(false);
      resetSpoiler();
      notifyRemoteServerChanged();

      if (updated.url) {
        const probeSeq = ++probeSeqRef.current;
        const probeRes = await api.probeRemoteServer({});
        if (!mountedRef.current || probeSeq !== probeSeqRef.current) return;
        setProbe(probeRes);
        if (probeRes.reachable && probeRes.auth_ok) {
          toast.success(`Saved and connected to ${updated.name || probeRes.url}`);
        } else {
          toast.warning(probeRes.error ?? "Settings saved, but remote check failed");
        }
      } else {
        probeSeqRef.current += 1;
        setProbe(null);
        toast.success("Remote GPU settings saved");
      }
    } catch (err) {
      if (mountedRef.current) {
        setError(getErrorMessage(err, "Failed to save remote server settings"));
      }
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  };

  const applyPairingPayload = async (rawText: string) => {
    setError(null);
    try {
      const bundle = parsePairingInput(rawText);
      setEnabled(true);
      setUrlInput(bundle.url);
      if (bundle.name !== undefined) setNameInput(bundle.name);
      if (bundle.token) setTokenInput(bundle.token);
      setPairingInput("");
      await saveAndProbe({
        enabled: true,
        url: bundle.url,
        name: bundle.name ?? nameInput,
        token: bundle.token,
        clear_token: !bundle.token,
      });
    } catch (err) {
      setError(getErrorMessage(err, "Failed to import pairing config"));
    }
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    await applyPairingPayload(await file.text());
  };

  const handleClearToken = async () => {
    setError(null);
    setSaving(true);
    try {
      const updated = await api.updateRemoteServerConfig({ clear_token: true });
      setCachedValue(CACHE_KEYS.remoteConfig, updated);
      setConfig(updated);
      setTokenInput("");
      setEditingToken(false);
      setShowNewToken(false);
      resetSpoiler();
      setConfirmClearOpen(false);
      notifyRemoteServerChanged();
      toast.info("Cleared saved remote API token");
    } catch (err) {
      setError(getErrorMessage(err, "Failed to clear token"));
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveServer = async () => {
    setError(null);
    setSaving(true);
    try {
      const updated = await api.updateRemoteServerConfig({
        enabled: false,
        url: "",
        name: "",
        clear_token: true,
      });
      setCachedValue(CACHE_KEYS.remoteConfig, updated);
      probeSeqRef.current += 1;
      notifyRemoteServerChanged();
      if (!mountedRef.current) return;
      syncFromConfig(updated);
      setTokenInput("");
      setEditingToken(false);
      setShowNewToken(false);
      setPairingInput("");
      setProbe(null);
      resetSpoiler();
      setConfirmRemoveOpen(false);
      toast.success("Remote GPU configuration removed");
    } catch (err) {
      if (mountedRef.current) {
        setError(getErrorMessage(err, "Failed to remove remote configuration"));
      }
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    const trimmedUrl = urlInput.trim();
    if (!trimmedUrl && !config?.url) {
      setError("Enter a remote server URL or import a pairing config first.");
      return;
    }
    const probeSeq = ++probeSeqRef.current;
    setError(null);
    setProbing(true);
    try {
      const res = await api.probeRemoteServer({
        ...(trimmedUrl ? { url: trimmedUrl } : {}),
        ...(tokenInput.trim() ? { token: tokenInput.trim() } : {}),
      });
      if (!mountedRef.current || probeSeq !== probeSeqRef.current) return;
      setProbe(res);
      if (res.reachable && res.auth_ok) {
        toast.success(`Connected to ${res.url}`);
      } else {
        toast.error(res.error ?? "Remote connection check failed");
      }
    } catch (err) {
      if (!mountedRef.current || probeSeq !== probeSeqRef.current) return;
      const msg = getErrorMessage(err, "Failed to probe remote server");
      setError(msg);
      toast.error(msg);
    } finally {
      if (mountedRef.current && probeSeq === probeSeqRef.current) {
        setProbing(false);
      }
    }
  };

  useEffect(() => {
    latestTestConnectionRef.current = handleTestConnection;
  });

  const handleRemoteUpdate = async (action: "install" | "restart") => {
    const trimmedUrl = urlInput.trim();
    setUpdatingRemote(true);
    setError(null);
    try {
      const res = await api.updateRemoteServer({
        action,
        ...(trimmedUrl ? { url: trimmedUrl } : {}),
        ...(tokenInput.trim() ? { token: tokenInput.trim() } : {}),
      });
      toast.success(res.message);
      if (!mountedRef.current) return;
      if (postUpdateTimerRef.current !== null) {
        window.clearTimeout(postUpdateTimerRef.current);
      }
      postUpdateTimerRef.current = window.setTimeout(
        () => {
          postUpdateTimerRef.current = null;
          if (mountedRef.current) {
            void latestTestConnectionRef.current();
          }
        },
        action === "restart" ? 3000 : 1200,
      );
    } catch (err) {
      const msg = getErrorMessage(err, "Failed to update remote server");
      if (mountedRef.current) setError(msg);
      toast.error(msg);
    } finally {
      if (mountedRef.current) setUpdatingRemote(false);
    }
  };

  const hasSavedToken = Boolean(config?.token_configured);
  const hasSavedConfig = Boolean(
    config?.url || config?.name || config?.token_configured || config?.enabled,
  );
  const hasUnsavedChanges =
    Boolean(tokenInput.trim()) ||
    urlInput.trim() !== (config?.url ?? "") ||
    nameInput.trim() !== (config?.name ?? "");

  return {
    config,
    enabled,
    urlInput,
    setUrlInput,
    nameInput,
    setNameInput,
    tokenInput,
    setTokenInput,
    editingToken,
    setEditingToken,
    showNewToken,
    setShowNewToken,
    pairingInput,
    setPairingInput,
    loading,
    saving,
    togglingEnabled,
    probing,
    updatingRemote,
    confirmClearOpen,
    setConfirmClearOpen,
    confirmRemoveOpen,
    setConfirmRemoveOpen,
    probe,
    error,
    spoiler,
    hasSavedToken,
    hasSavedConfig,
    hasUnsavedChanges,
    maskedToken: formatMaskedToken(config?.token_preview, "lsr_"),
    handleToggleEnabled,
    saveAndProbe,
    applyPairingPayload,
    handleImportFile,
    handleClearToken,
    handleRemoveServer,
    handleTestConnection,
    handleRemoteUpdate,
  };
}
