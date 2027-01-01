import { computeFittedStageSize } from "@/features/dataset/photo-detail/photoCropGeometry";

export const DEFAULT_MAX_GRID_VISIBLE = 6;

export interface CompareGridLayout {
  cols: number;
  rows: number;
  tileWidth: number;
  tileHeight: number;
  cellWidth: number;
  cellHeight: number;
}

/**
 * Choose the column/row grid count (1..4 columns) that maximizes fitted tile area
 * inside the given viewport while keeping every tile the exact same dimensions.
 */
export function computeCompareGridLayout(
  count: number,
  viewportWidth: number,
  viewportHeight: number,
  refWidth: number,
  refHeight: number,
  gap = 12,
  padding = 16,
): CompareGridLayout | null {
  if (count <= 0 || viewportWidth <= 0 || viewportHeight <= 0) {
    return null;
  }

  const availW = Math.max(0, viewportWidth - padding * 2);
  const availH = Math.max(0, viewportHeight - padding * 2);
  if (availW <= 0 || availH <= 0) {
    return null;
  }

  const maxCols = Math.min(count, 4);
  let best: CompareGridLayout | null = null;
  let bestArea = -1;

  for (let cols = 1; cols <= maxCols; cols++) {
    const rows = Math.ceil(count / cols);
    const cellWidth = Math.max(0, (availW - gap * (cols - 1)) / cols);
    const cellHeight = Math.max(0, (availH - gap * (rows - 1)) / rows);
    const fitted = computeFittedStageSize(cellWidth, cellHeight, refWidth, refHeight);
    if (!fitted) continue;

    const area = fitted.width * fitted.height;
    const isTie = best !== null && Math.abs(area - bestArea) < 1;
    const betterBalance =
      best !== null && (rows < best.rows || (rows === best.rows && cols > best.cols));

    if (area > bestArea + 1 || (isTie && betterBalance)) {
      bestArea = area;
      best = {
        cols,
        rows,
        tileWidth: fitted.width,
        tileHeight: fitted.height,
        cellWidth,
        cellHeight,
      };
    }
  }

  return best;
}

/**
 * Resolve which sources are shown in the comparison grid, capping the initial default
 * view to keep memory usage reasonable when many variants exist unless explicitly overridden.
 */
export function resolveVisibleGridSources<T extends { id: string }>(
  allSources: readonly T[],
  hiddenIds: ReadonlySet<string>,
  activeSourceId?: string | null,
  maxDefault = DEFAULT_MAX_GRID_VISIBLE,
  showAllOverride = false,
): { visible: T[]; effectiveHiddenIds: Set<string>; defaultCapped: boolean } {
  if (allSources.length === 0) {
    return { visible: [], effectiveHiddenIds: new Set(), defaultCapped: false };
  }

  const effectiveHiddenIds = new Set<string>();
  let defaultCapped = false;

  if (hiddenIds.size === 0 && !showAllOverride && allSources.length > maxDefault) {
    defaultCapped = true;
    const keepIds = new Set<string>();
    const hasOriginal = allSources.some((s) => s.id === "original");
    if (hasOriginal) keepIds.add("original");
    if (activeSourceId && allSources.some((s) => s.id === activeSourceId)) {
      keepIds.add(activeSourceId);
    }
    for (const src of allSources) {
      if (keepIds.size >= maxDefault) break;
      keepIds.add(src.id);
    }
    for (const src of allSources) {
      if (!keepIds.has(src.id)) {
        effectiveHiddenIds.add(src.id);
      }
    }
  } else {
    for (const src of allSources) {
      if (hiddenIds.has(src.id)) {
        effectiveHiddenIds.add(src.id);
      }
    }
  }

  let visible = allSources.filter((src) => !effectiveHiddenIds.has(src.id));
  if (visible.length === 0) {
    const fallback = allSources[0];
    visible = [fallback];
    effectiveHiddenIds.delete(fallback.id);
  }

  return { visible, effectiveHiddenIds, defaultCapped };
}
