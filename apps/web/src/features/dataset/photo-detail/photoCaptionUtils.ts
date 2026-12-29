/**
 * Parse a comma-separated caption string into deduplicated (case-insensitive) ordered tags.
 */
export function parseTags(caption: string): string[] {
  if (!caption.trim()) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of caption.split(",")) {
    const trimmed = raw.trim();
    const key = trimmed.toLowerCase();
    if (trimmed && !seen.has(key)) {
      seen.add(key);
      out.push(trimmed);
    }
  }
  return out;
}

/**
 * Count whitespace-separated words in a caption string.
 */
export function countWords(caption: string): number {
  const trimmed = caption.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

/**
 * Append a tag to a caption if it is non-empty and not already present (case-insensitive).
 */
export function appendTagToCaption(
  caption: string,
  tag: string,
  existingTagSet: Set<string>,
): string {
  const clean = tag.trim();
  if (!clean || existingTagSet.has(clean.toLowerCase())) return caption;
  const trimmed = caption.trim();
  if (!trimmed) return clean;
  return trimmed.endsWith(",") ? `${trimmed} ${clean}` : `${trimmed}, ${clean}`;
}

/**
 * Remove a tag (case-insensitive) from parsed tags and re-join cleanly.
 */
export function removeTagFromCaption(tags: string[], tagToRemove: string): string {
  const lower = tagToRemove.toLowerCase();
  return tags.filter((t) => t.toLowerCase() !== lower).join(", ");
}
