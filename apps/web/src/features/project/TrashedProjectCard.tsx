import { cn } from "cn";
import { Clock, RotateCcw, Trash2 } from "lucide-react";
import { ModalityBadge } from "@/components/ModalityBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { Spinner } from "@/components/ui/spinner";
import type { TrashedDatasetSummary } from "@/lib/api";
import { formatFileSize, formatRelativeDate } from "@/lib/format";

function formatExpiryLabel(item: TrashedDatasetSummary): string {
  if (item.days_remaining === null || item.days_remaining === undefined) {
    return "Never expires";
  }
  if (item.days_remaining <= 0) {
    return "Expires today";
  }
  return item.days_remaining === 1 ? "Expires in 1 day" : `Expires in ${item.days_remaining} days`;
}

interface TrashedProjectCardProps {
  item: TrashedDatasetSummary;
  isBusy: boolean;
  disabled: boolean;
  isSelected: boolean;
  hasAnySelection: boolean;
  isMultiSelected: boolean;
  selectedCount: number;
  onSelect: (id: string, opts: { multi: boolean; range: boolean }) => void;
  onRestore: (item: TrashedDatasetSummary) => void;
  onDeleteForever: (item: TrashedDatasetSummary) => void;
  onBatchRestore: () => void;
  onBatchDeleteForever: () => void;
}

export function TrashedProjectCard({
  item,
  isBusy,
  disabled,
  isSelected,
  hasAnySelection,
  isMultiSelected,
  selectedCount,
  onSelect,
  onRestore,
  onDeleteForever,
  onBatchRestore,
  onBatchDeleteForever,
}: TrashedProjectCardProps) {
  const deletedLabel = formatRelativeDate(item.deleted_at);
  const runCount = item.run_count ?? 0;
  const itemUnit = item.modality === "video" ? "clips" : "images";

  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={
          <Card
            size="sm"
            data-project-card-id={item.id}
            aria-selected={isSelected}
            onClick={(e) => {
              const target = e.target as HTMLElement | null;
              if (target?.closest("button, [data-marquee-ignore]")) return;
              if (e.shiftKey) {
                onSelect(item.id, { multi: false, range: true });
              } else if (e.ctrlKey || e.metaKey || hasAnySelection) {
                onSelect(item.id, { multi: true, range: false });
              } else {
                onSelect(item.id, { multi: false, range: false });
              }
            }}
            className={cn(
              "group relative h-full cursor-pointer gap-3 overflow-visible py-4 transition select-none",
              isSelected
                ? "ring-2 ring-primary ring-offset-2 ring-offset-background"
                : "hover:ring-foreground/25",
            )}
          />
        }
      >
        <div
          data-marquee-ignore="true"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className={cn(
            "absolute -top-2 -left-2 z-20 transition-opacity duration-150",
            isSelected || hasAnySelection
              ? "opacity-100"
              : "opacity-0 group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100",
          )}
        >
          <Checkbox
            aria-label={`Select ${item.name}`}
            checked={isSelected}
            onCheckedChange={() => onSelect(item.id, { multi: true, range: false })}
            className="size-5 rounded-full border-[1.5px] border-border bg-background/95 shadow-sm transition-all duration-150 hover:scale-105 hover:border-primary/70 focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/60 data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground"
          />
        </div>

        <CardHeader className="flex flex-col items-stretch gap-2.5 px-4 pb-0">
          <div className="flex items-center justify-between gap-2">
            <ModalityBadge modality={item.modality} />
            <Badge
              variant="outline"
              className="h-5 gap-1 px-1.5 text-[10px] tabular-nums text-muted-foreground"
            >
              <Clock className="size-3" aria-hidden="true" />
              {formatExpiryLabel(item)}
            </Badge>
          </div>
          <div className="min-w-0 space-y-1">
            <CardTitle title={item.name} className="truncate text-sm leading-snug font-semibold">
              {item.name}
            </CardTitle>
            <CardDescription
              title={item.description || undefined}
              className={cn(
                "line-clamp-1 h-4 text-xs leading-4",
                !item.description && "text-muted-foreground/65",
              )}
            >
              {item.description || `${item.target_resolution}px target`}
            </CardDescription>
          </div>
        </CardHeader>

        <CardContent className="flex flex-1 flex-col gap-3 px-4 pt-0">
          <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums text-muted-foreground">
            <span className="min-w-0 truncate">
              {item.item_count} {itemUnit} · {runCount} runs
            </span>
            <span className="shrink-0 font-medium text-foreground">
              {formatFileSize(item.size_bytes)}
            </span>
          </div>

          <div className="mt-auto space-y-2.5">
            {deletedLabel && (
              <div className="text-[11px] text-muted-foreground/85" title={item.deleted_at}>
                Moved to Trash {deletedLabel}
              </div>
            )}

            <div
              data-marquee-ignore="true"
              className="flex items-center gap-2 border-t border-border/50 pt-2.5"
            >
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="flex-1 text-xs"
                disabled={isBusy || disabled}
                onClick={(e) => {
                  e.stopPropagation();
                  onRestore(item);
                }}
              >
                {isBusy ? <Spinner className="size-3.5" /> : <RotateCcw className="size-3.5" />}
                Restore
              </Button>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                className="text-xs"
                disabled={isBusy || disabled}
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteForever(item);
                }}
              >
                <Trash2 className="size-3.5" />
                Delete Forever
              </Button>
            </div>
          </div>
        </CardContent>
      </ContextMenuTrigger>

      <ContextMenuContent className="w-56">
        {isMultiSelected ? (
          <>
            <ContextMenuItem disabled={disabled} onClick={onBatchRestore}>
              <RotateCcw />
              Restore {selectedCount} Projects
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem
              variant="destructive"
              disabled={disabled}
              onClick={onBatchDeleteForever}
            >
              <Trash2 />
              Delete {selectedCount} Forever...
            </ContextMenuItem>
          </>
        ) : (
          <>
            <ContextMenuItem disabled={isBusy || disabled} onClick={() => onRestore(item)}>
              <RotateCcw />
              Restore Project
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem
              variant="destructive"
              disabled={isBusy || disabled}
              onClick={() => onDeleteForever(item)}
            >
              <Trash2 />
              Delete Forever...
            </ContextMenuItem>
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}
