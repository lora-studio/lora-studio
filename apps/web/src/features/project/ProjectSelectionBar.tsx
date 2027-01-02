import { CheckSquare, X } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface ProjectSelectionBarProps {
  selectedCount: number;
  totalCount: number;
  allSelected: boolean;
  meta?: ReactNode;
  actions: ReactNode;
  onSelectAll: () => void;
  onClear: () => void;
}

/**
 * Compact inline action bar displayed above project or trash grids whenever
 * one or more cards are selected.
 */
export function ProjectSelectionBar({
  selectedCount,
  totalCount,
  allSelected,
  meta,
  actions,
  onSelectAll,
  onClear,
}: ProjectSelectionBarProps) {
  if (selectedCount <= 0) return null;

  return (
    <div
      data-marquee-ignore="true"
      className="flex min-h-10 flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary/8 px-3 py-1.5 text-xs select-none"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant="default" className="h-5 px-2 text-[11px] tabular-nums">
          {selectedCount} selected
        </Badge>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-7 gap-1 px-2 text-xs"
          onClick={allSelected ? onClear : onSelectAll}
        >
          <CheckSquare className="size-3.5" />
          {allSelected ? "Deselect all" : `Select all (${totalCount})`}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
          onClick={onClear}
        >
          <X className="size-3.5" />
          Clear
        </Button>
        {meta && (
          <>
            <span className="mx-0.5 h-4 w-px bg-primary/20" aria-hidden="true" />
            {meta}
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">{actions}</div>
    </div>
  );
}
