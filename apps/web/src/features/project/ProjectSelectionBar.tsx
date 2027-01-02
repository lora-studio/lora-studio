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
 * Floating bottom action bar displayed over project or trash grids whenever
 * one or more cards are selected, avoiding vertical layout shift.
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
      role="region"
      aria-label="Selection actions"
      className="pointer-events-none absolute inset-x-0 bottom-4 z-20 flex justify-center px-4 sm:px-6"
    >
      <div className="pointer-events-auto flex w-fit max-w-full flex-wrap items-center justify-center gap-2 rounded-xl border border-primary/35 bg-card/95 px-3 py-1.5 text-xs shadow-lg ring-1 ring-primary/10 backdrop-blur-md select-none">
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

        <span className="mx-0.5 hidden h-4 w-px bg-border sm:inline-block" aria-hidden="true" />

        <div className="flex flex-wrap items-center gap-1.5">{actions}</div>
      </div>
    </div>
  );
}
