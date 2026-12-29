import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

interface UseCopyToClipboardOptions {
  resetMs?: number;
  successMessage?: string;
  errorMessage?: string;
}

interface CopyCallOptions {
  key?: string;
  successMessage?: string;
  errorMessage?: string;
  onCopied?: () => void;
}

export function useCopyToClipboard({
  resetMs = 1800,
  successMessage,
  errorMessage,
}: UseCopyToClipboardOptions = {}) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearTimer();
    };
  }, [clearTimer]);

  const reset = useCallback(() => {
    clearTimer();
    if (mountedRef.current) {
      setCopiedKey(null);
    }
  }, [clearTimer]);

  const copy = useCallback(
    async (text: string, options?: CopyCallOptions): Promise<boolean> => {
      const targetKey = options?.key ?? "__default__";
      const okMsg = options?.successMessage ?? successMessage;
      const errMsg = options?.errorMessage ?? errorMessage;
      try {
        await navigator.clipboard.writeText(text);
        if (!mountedRef.current) return true;
        setCopiedKey(targetKey);
        if (okMsg) toast.success(okMsg);
        options?.onCopied?.();
        clearTimer();
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          if (mountedRef.current) {
            setCopiedKey(null);
          }
        }, resetMs);
        return true;
      } catch {
        if (mountedRef.current && errMsg) {
          toast.error(errMsg);
        }
        return false;
      }
    },
    [clearTimer, errorMessage, resetMs, successMessage],
  );

  return {
    copied: copiedKey !== null,
    copiedKey,
    copy,
    reset,
  };
}
