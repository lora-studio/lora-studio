import { flushSync } from "react-dom";

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** Run a DOM state update inside a directional View Transition with graceful fallback. */
export function runDirectionalViewTransition(update: () => void, types: string[]): void {
  if (
    typeof document === "undefined" ||
    prefersReducedMotion() ||
    typeof document.startViewTransition !== "function"
  ) {
    update();
    return;
  }

  let updated = false;
  const runUpdate = () => {
    if (updated) return;
    updated = true;
    flushSync(update);
  };

  try {
    const transition = document.startViewTransition({ update: runUpdate, types });
    void transition.ready.catch(() => {});
    void transition.finished.catch(() => {});
  } catch {
    if (updated) return;
    try {
      const transition = document.startViewTransition(runUpdate);
      void transition.ready.catch(() => {});
      void transition.finished.catch(() => {});
    } catch {
      if (!updated) {
        update();
      }
    }
  }
}
