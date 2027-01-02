import { resolveApiUrl } from "@/lib/api";

export interface JsonEventSourceHandle {
  close: () => void;
  readonly closed: boolean;
}

export interface SseReconnectOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  onReconnectExhausted?: (handle: JsonEventSourceHandle) => void;
}

interface OpenJsonEventSourceHandlers<T> {
  onMessage: (data: T, handle: JsonEventSourceHandle) => void;
  onError?: (handle: JsonEventSourceHandle) => void;
  isTerminal?: (data: T) => boolean;
  reconnect?: boolean | SseReconnectOptions;
}

export function openJsonEventSource<T>(
  path: string,
  { onMessage, onError, isTerminal, reconnect }: OpenJsonEventSourceHandlers<T>,
): JsonEventSourceHandle {
  const reconnectConfig: SseReconnectOptions | null = reconnect
    ? typeof reconnect === "object"
      ? reconnect
      : {}
    : null;
  const maxRetries = reconnectConfig?.maxRetries ?? 8;
  const baseDelayMs = reconnectConfig?.baseDelayMs ?? 1000;
  const maxDelayMs = reconnectConfig?.maxDelayMs ?? 5000;

  let es: EventSource | null = null;
  let closed = false;
  let retryTimer: number | null = null;
  let attempt = 0;

  const clearRetryTimer = () => {
    if (retryTimer !== null) {
      window.clearTimeout(retryTimer);
      retryTimer = null;
    }
  };

  const handle: JsonEventSourceHandle = {
    close() {
      if (closed) return;
      closed = true;
      clearRetryTimer();
      es?.close();
      es = null;
    },
    get closed() {
      return closed;
    },
  };

  const connect = () => {
    if (closed) return;
    const currentEs = new EventSource(resolveApiUrl(path));
    es = currentEs;

    currentEs.onopen = () => {
      if (!closed && es === currentEs) {
        attempt = 0;
      }
    };

    currentEs.onmessage = (event) => {
      if (closed || es !== currentEs) return;
      attempt = 0;
      let parsed: T;
      try {
        parsed = JSON.parse(event.data) as T;
      } catch {
        // ignore keepalive / malformed frames
        return;
      }
      onMessage(parsed, handle);
      if (!closed && isTerminal?.(parsed)) {
        handle.close();
      }
    };

    currentEs.onerror = () => {
      if (closed || es !== currentEs) return;
      currentEs.close();
      es = null;

      if (!reconnectConfig) {
        closed = true;
        onError?.(handle);
        return;
      }

      onError?.(handle);
      if (closed) return;

      attempt += 1;
      if (attempt > maxRetries) {
        closed = true;
        reconnectConfig.onReconnectExhausted?.(handle);
        return;
      }

      const delay = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
      clearRetryTimer();
      retryTimer = window.setTimeout(() => {
        retryTimer = null;
        if (!closed) connect();
      }, delay);
    };
  };

  connect();
  return handle;
}
