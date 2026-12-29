import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";
import { getErrorMessage } from "@/lib/utils";
import { AUTO_HIDE_AFTER_COPY_MS, AUTO_HIDE_REVEALED_MS } from "./settings-helpers";

interface UseTokenSpoilerOptions {
  fetchToken: () => Promise<string | null>;
  copiedToast?: string;
}

export function useTokenSpoiler({
  fetchToken,
  copiedToast = "API token copied",
}: UseTokenSpoilerOptions) {
  const [revealedToken, setRevealedToken] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [revealing, setRevealing] = useState(false);
  const {
    copied,
    copy: copyToClipboard,
    reset: resetCopied,
  } = useCopyToClipboard({
    resetMs: 2000,
    successMessage: copiedToast,
    errorMessage: "Failed to copy token to clipboard",
  });

  const fetchTokenRef = useRef(fetchToken);
  const hideTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    fetchTokenRef.current = fetchToken;
  });

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleHide = useCallback(
    (delayMs: number) => {
      clearHideTimer();
      hideTimerRef.current = window.setTimeout(() => {
        setRevealed(false);
        resetCopied();
        hideTimerRef.current = null;
      }, delayMs);
    },
    [clearHideTimer, resetCopied],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearHideTimer();
    };
  }, [clearHideTimer]);

  const reset = useCallback(() => {
    clearHideTimer();
    setRevealedToken(null);
    setRevealed(false);
    resetCopied();
  }, [clearHideTimer, resetCopied]);

  const prime = useCallback(
    (token: string | null) => {
      clearHideTimer();
      setRevealedToken(token);
      setRevealed(false);
      resetCopied();
    },
    [clearHideTimer, resetCopied],
  );

  const handleReveal = async () => {
    if (revealed || revealing) return;
    if (revealedToken) {
      setRevealed(true);
      scheduleHide(AUTO_HIDE_REVEALED_MS);
      return;
    }
    setRevealing(true);
    try {
      const value = await fetchTokenRef.current();
      if (!mountedRef.current) return;
      if (value) {
        setRevealedToken(value);
        setRevealed(true);
        scheduleHide(AUTO_HIDE_REVEALED_MS);
      } else {
        toast.error("No saved token available to reveal");
      }
    } catch (err) {
      if (!mountedRef.current) return;
      toast.error(getErrorMessage(err, "Failed to reveal token"));
    } finally {
      if (mountedRef.current) setRevealing(false);
    }
  };

  const handleCopy = async () => {
    if (!revealedToken) return;
    await copyToClipboard(revealedToken, {
      onCopied: () => scheduleHide(AUTO_HIDE_AFTER_COPY_MS),
    });
  };

  return {
    revealedToken,
    revealed,
    copied,
    reset,
    prime,
    handleReveal,
    handleCopy,
  };
}
