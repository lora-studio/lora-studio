import type { DatasetItem } from "@/lib/api";

function hasItemMediaChanged(prev: DatasetItem, next: DatasetItem): boolean {
  return (
    prev.width !== next.width ||
    prev.height !== next.height ||
    prev.file_size !== next.file_size ||
    prev.has_original_backup !== next.has_original_backup ||
    prev.active_variant_id !== next.active_variant_id ||
    (prev.variant_count ?? 0) !== (next.variant_count ?? 0) ||
    prev.duration_sec !== next.duration_sec ||
    prev.fps !== next.fps
  );
}

/** Return item IDs whose media properties changed compared to the previous snapshot. */
export function findChangedMediaItemIds(
  previousById: Map<string, DatasetItem>,
  nextItems: DatasetItem[],
): string[] {
  const changed: string[] = [];
  for (const item of nextItems) {
    const prev = previousById.get(item.id);
    if (prev && hasItemMediaChanged(prev, item)) {
      changed.push(item.id);
    }
  }
  return changed;
}
