import { useEffect, useState } from "react";

/**
 * Delay showing a loading indicator/skeleton so fast local responses do not flash.
 * Always call unconditionally at the top of a component.
 */
export function useDelayedPending(pending: boolean, delayMs = 130): boolean {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!pending) {
      return;
    }
    const timer = window.setTimeout(() => {
      setVisible(true);
    }, delayMs);
    return () => {
      window.clearTimeout(timer);
      setVisible(false);
    };
  }, [pending, delayMs]);

  return pending && visible;
}
