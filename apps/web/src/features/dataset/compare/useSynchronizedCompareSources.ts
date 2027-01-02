import { useEffect, useRef, useState } from "react";

function preloadAndDecodeImage(url: string): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    let settled = false;

    const finish = (result: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const decodeAndFinish = () => {
      if (typeof img.decode === "function") {
        void img
          .decode()
          .then(() => finish(img))
          .catch(() => finish(img));
      } else {
        finish(img);
      }
    };

    img.onload = decodeAndFinish;
    img.onerror = () => finish(null);
    img.src = url;

    if (img.complete && img.naturalWidth > 0) {
      decodeAndFinish();
    }
  });
}

interface CommittedState<T extends { url: string }> {
  sources: readonly T[];
  urlsKey: string;
  ready: boolean;
}

/**
 * Double-buffer compare image sources so every image in a pair or grid is
 * fetched and decoded before swapping on screen in a single frame.
 */
export function useSynchronizedCompareSources<T extends { url: string }>(sources: readonly T[]) {
  const urlsKey = sources.map((s) => s.url).join("\0");
  const [committed, setCommitted] = useState<CommittedState<T>>(() => ({
    sources,
    urlsKey,
    ready: false,
  }));

  const retainedImagesRef = useRef<HTMLImageElement[]>([]);
  const seqRef = useRef(0);

  // Fast path during render: when all incoming URLs are already decoded in the
  // committed set (e.g. swapping left/right, hiding a grid tile, label edits),
  // reflect the change immediately with no preload delay.
  if (committed.ready && committed.sources !== sources && sources.length > 0) {
    const committedUrlSet = new Set(committed.sources.map((s) => s.url));
    const allAlreadyDecoded = sources.every((s) => committedUrlSet.has(s.url));
    if (allAlreadyDecoded) {
      setCommitted({ sources, urlsKey, ready: true });
    }
  }

  useEffect(() => {
    return () => {
      seqRef.current += 1;
      retainedImagesRef.current = [];
    };
  }, []);

  useEffect(() => {
    if (sources.length === 0) return;

    const seq = ++seqRef.current;
    let cancelled = false;

    const uniqueUrls = Array.from(new Set(sources.map((s) => s.url)));
    void Promise.all(uniqueUrls.map(preloadAndDecodeImage)).then((imgs) => {
      if (cancelled || seq !== seqRef.current) return;
      retainedImagesRef.current = imgs.filter((img): img is HTMLImageElement => img !== null);
      setCommitted((prev) => {
        if (prev.ready && prev.urlsKey === urlsKey && prev.sources === sources) {
          return prev;
        }
        return { sources, urlsKey, ready: true };
      });
    });

    return () => {
      cancelled = true;
    };
  }, [sources, urlsKey]);

  return {
    sources: committed.sources,
    ready: committed.ready,
    isUpdating: committed.ready && committed.urlsKey !== urlsKey,
  };
}
