import { Layers } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { CompareSource } from "@/features/dataset/compare/ImageCompareCanvas";

interface CompareGridSourceFilterProps {
  sources: readonly CompareSource[];
  visibleIds: ReadonlySet<string>;
  activeSourceId?: string | null;
  onToggleSource: (id: string) => void;
  onShowAll: () => void;
}

/**
 * Compact multi-select dropdown for choosing which sources (Original + upscale variants)
 * appear in the synchronized All-models comparison grid.
 */
export function CompareGridSourceFilter({
  sources,
  visibleIds,
  activeSourceId,
  onToggleSource,
  onShowAll,
}: CompareGridSourceFilterProps) {
  const visibleCount = sources.reduce((acc, s) => acc + (visibleIds.has(s.id) ? 1 : 0), 0);
  const allVisible = visibleCount === sources.length;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button type="button" size="xs" variant="outline" className="h-7 gap-1.5 text-[11px]" />
        }
      >
        <Layers className="size-3 text-muted-foreground" />
        <span>
          {allVisible
            ? `All ${sources.length} models`
            : `Showing ${visibleCount}/${sources.length}`}
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={6} className="w-72">
        <DropdownMenuGroup>
          <div className="flex items-center justify-between gap-2 px-1.5 py-1">
            <DropdownMenuLabel className="p-0 text-[11px]">Visible in grid</DropdownMenuLabel>
            {!allVisible && (
              <button
                type="button"
                onClick={onShowAll}
                className="cursor-pointer text-[11px] font-medium text-primary hover:underline"
              >
                Show all
              </button>
            )}
          </div>
          <DropdownMenuSeparator />
          {sources.map((src) => {
            const isChecked = visibleIds.has(src.id);
            const isActive = src.id === activeSourceId;
            const isLastVisible = isChecked && visibleCount <= 1;
            return (
              <DropdownMenuCheckboxItem
                key={src.id}
                checked={isChecked}
                closeOnClick={false}
                disabled={isLastVisible}
                onCheckedChange={() => onToggleSource(src.id)}
                className="items-start py-1.5 text-xs"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-0.5 pr-1">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate font-medium">{src.label}</span>
                    {isActive && (
                      <Badge
                        variant="secondary"
                        className="h-4 shrink-0 bg-emerald-500/15 px-1 text-[9px] text-emerald-700 dark:text-emerald-300"
                      >
                        Active
                      </Badge>
                    )}
                  </div>
                  {src.sublabel && (
                    <span className="truncate text-[10px] text-muted-foreground tabular-nums">
                      {src.sublabel}
                    </span>
                  )}
                </div>
              </DropdownMenuCheckboxItem>
            );
          })}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
