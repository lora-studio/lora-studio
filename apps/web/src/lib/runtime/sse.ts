import { resolveApiUrl } from "@/lib/api";

export interface JsonEventSourceHandle {
  close: () => void;
  readonly closed: boolean;
}

interface OpenJsonEventSourceHandlers<T> {
  onMessage: (data: T, handle: JsonEventSourceHandle) => void;
  onError?: (handle: JsonEventSourceHandle) => void;
  isTerminal?: (data: T) => boolean;
}

export function openJsonEventSource<T>(
  path: string,
  { onMessage, onError, isTerminal }: OpenJsonEventSourceHandlers<T>,
): JsonEventSourceHandle {
  const es = new EventSource(resolveApiUrl(path));
  let closed = false;

  const handle: JsonEventSourceHandle = {
    close() {
      if (closed) return;
      closed = true;
      es.close();
    },
    get closed() {
      return closed;
    },
  };

  es.onmessage = (event) => {
    if (closed) return;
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

  es.onerror = () => {
    if (closed) return;
    handle.close();
    onError?.(handle);
  };

  return handle;
}
