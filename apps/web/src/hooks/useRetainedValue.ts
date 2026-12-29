import { useState } from "react";

/**
 * Retain the last non-nullish value while a dialog or overlay plays its close transition.
 * Returns the live value whenever present, or the most recent non-nullish value after it
 * clears so closing dialogs do not collapse or flash empty placeholders before unmount.
 */
export function useRetainedValue<T>(value: T | null | undefined): T | null {
  const [retained, setRetained] = useState<T | null>(value ?? null);
  if (value !== null && value !== undefined && value !== retained) {
    setRetained(value);
  }
  return value ?? retained;
}
