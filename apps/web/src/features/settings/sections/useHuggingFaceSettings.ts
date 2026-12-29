import { useCallback, useState } from "react";
import { toast } from "sonner";
import { type AppSettingsResponse, api } from "@/lib/api";
import { getErrorMessage } from "@/lib/utils";
import { formatMaskedToken, validateTokenFormat } from "./settings-helpers";
import { useTokenSpoiler } from "./useTokenSpoiler";

interface UseHuggingFaceSettingsParams {
  settings: AppSettingsResponse | null;
  onSettingsChange: (updated: AppSettingsResponse) => void;
}

export function useHuggingFaceSettings({
  settings,
  onSettingsChange,
}: UseHuggingFaceSettingsParams) {
  const [tokenInput, setTokenInput] = useState("");
  const [showNewToken, setShowNewToken] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [offlineFirst, setOfflineFirst] = useState(() =>
    Boolean(settings?.hf_offline_first ?? true),
  );
  const [disableHubKernels, setDisableHubKernels] = useState(() =>
    Boolean(settings?.hf_disable_hub_kernels ?? true),
  );
  const [validating, setValidating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [tokenServerError, setTokenServerError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const spoiler = useTokenSpoiler({
    fetchToken: async () => {
      const res = await api.revealHfToken();
      return res.hf_token ?? null;
    },
    copiedToast: "Hugging Face token copied",
  });

  const hasSavedToken = Boolean(settings?.hf_token_configured);
  const maskedSavedToken = formatMaskedToken(settings?.hf_token_preview, "hf_");
  const tokenFormatError = !hasSavedToken ? validateTokenFormat(tokenInput) : null;
  const tokenError = !hasSavedToken ? (tokenFormatError ?? tokenServerError) : null;

  const hasUnsavedHfChanges =
    Boolean(tokenInput.trim()) ||
    (settings !== null &&
      (offlineFirst !== Boolean(settings.hf_offline_first ?? true) ||
        disableHubKernels !== Boolean(settings.hf_disable_hub_kernels ?? true)));

  const syncFromSettings = useCallback((data: AppSettingsResponse) => {
    setOfflineFirst(Boolean(data.hf_offline_first ?? true));
    setDisableHubKernels(Boolean(data.hf_disable_hub_kernels ?? true));
  }, []);

  const handleRevealToken = spoiler.handleReveal;
  const handleCopyToken = spoiler.handleCopy;

  const handleSaveHfSettings = async () => {
    const trimmedToken = tokenInput.trim();
    if (!hasSavedToken && trimmedToken) {
      const formatErr = validateTokenFormat(trimmedToken);
      if (formatErr) {
        setTokenServerError(formatErr);
        return;
      }
    }

    setError(null);
    setTokenServerError(null);

    let verifiedUsername: string | null = null;
    let offlineVerification = false;

    if (!hasSavedToken && trimmedToken) {
      setValidating(true);
      try {
        const check = await api.validateHfToken({ hf_token: trimmedToken });
        if (!check.valid) {
          if (check.status === "network_error") {
            offlineVerification = true;
          } else {
            setTokenServerError(check.message);
            return;
          }
        } else {
          verifiedUsername = check.username ?? null;
        }
      } catch (err) {
        setTokenServerError(getErrorMessage(err, "Failed to validate token"));
        return;
      } finally {
        setValidating(false);
      }
    }

    setSaving(true);
    try {
      const updated = await api.updateAppSettings({
        ...(trimmedToken ? { hf_token: trimmedToken } : {}),
        clear_hf_token: false,
        hf_offline_first: offlineFirst,
        hf_disable_hub_kernels: disableHubKernels,
      });
      onSettingsChange(updated);
      setTokenInput("");
      setShowNewToken(false);
      if (offlineVerification) {
        toast.warning("Hugging Face settings saved — could not verify token online");
      } else if (verifiedUsername) {
        toast.success(`Hugging Face settings saved (verified as @${verifiedUsername})`);
      } else {
        toast.success("Hugging Face settings saved");
      }
    } catch (err) {
      setError(getErrorMessage(err, "Failed to save settings"));
    } finally {
      setSaving(false);
    }
  };

  const handleDiscardHfChanges = () => {
    setTokenInput("");
    setShowNewToken(false);
    setTokenServerError(null);
    setError(null);
    if (settings) {
      setOfflineFirst(Boolean(settings.hf_offline_first ?? true));
      setDisableHubKernels(Boolean(settings.hf_disable_hub_kernels ?? true));
    }
  };

  const handleClearToken = async () => {
    setSaving(true);
    setError(null);
    try {
      const updated = await api.updateAppSettings({ clear_hf_token: true });
      onSettingsChange(updated);
      setTokenInput("");
      setShowNewToken(false);
      spoiler.reset();
      setConfirmClearOpen(false);
      toast.success("Saved Hugging Face token removed");
    } catch (err) {
      setError(getErrorMessage(err, "Failed to clear token"));
    } finally {
      setSaving(false);
    }
  };

  return {
    tokenInput,
    setTokenInput,
    showNewToken,
    setShowNewToken,
    revealedToken: spoiler.revealedToken,
    tokenRevealed: spoiler.revealed,
    copied: spoiler.copied,
    confirmClearOpen,
    setConfirmClearOpen,
    offlineFirst,
    setOfflineFirst,
    disableHubKernels,
    setDisableHubKernels,
    validating,
    saving,
    tokenServerError,
    setTokenServerError,
    error,
    hasSavedToken,
    maskedSavedToken,
    tokenFormatError,
    tokenError,
    hasUnsavedHfChanges,
    syncFromSettings,
    handleRevealToken,
    handleCopyToken,
    handleSaveHfSettings,
    handleDiscardHfChanges,
    handleClearToken,
  };
}
