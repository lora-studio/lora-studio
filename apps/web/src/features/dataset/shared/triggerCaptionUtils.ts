export const TRIGGER_PLACEHOLDER = "[trigger]";

const TRIGGER_PLACEHOLDER_RE = /\[trigger\]/gi;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function hasTriggerPlaceholder(caption: string): boolean {
  return /\[trigger\]/i.test(caption);
}

export function hasLeadingTriggerSegment(caption: string, triggerWord: string): boolean {
  const cap = caption.trim();
  const tw = triggerWord.trim();
  if (!cap || !tw) return false;
  return new RegExp(`^${escapeRegExp(tw)}(?:\\s*,|$)`, "i").test(cap);
}

export function hasTrailingTriggerSegment(caption: string, triggerWord: string): boolean {
  const cap = caption.trim();
  const tw = triggerWord.trim();
  if (!cap || !tw) return false;
  return new RegExp(`(?:^|,\\s*)${escapeRegExp(tw)}$`, "i").test(cap);
}

function cleanupAfterPlaceholderRemoval(text: string): string {
  return text
    .replace(/\s*,\s*(?:,\s*)+/g, ", ")
    .replace(/\s+([,.;!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s,;:-]+|[\s,;:-]+$/g, "");
}

export function composeEffectiveCaption(
  caption: string,
  triggerWord: string,
  includeTrigger = true,
  separator = ", ",
): string {
  const cap = caption.trim();
  const tw = triggerWord.trim();

  if (hasTriggerPlaceholder(cap)) {
    if (includeTrigger && tw) {
      return cap
        .replace(TRIGGER_PLACEHOLDER_RE, () => tw)
        .replace(/\s{2,}/g, " ")
        .trim();
    }
    return cleanupAfterPlaceholderRemoval(cap.replace(TRIGGER_PLACEHOLDER_RE, ""));
  }

  if (!includeTrigger || !tw) return cap;
  if (!cap) return tw;
  if (hasLeadingTriggerSegment(cap, tw) || hasTrailingTriggerSegment(cap, tw)) return cap;
  return `${tw}${separator}${cap}`;
}
