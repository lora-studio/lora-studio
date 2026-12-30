import { cn } from "cn";
import { AlertTriangle, HardDrive } from "lucide-react";
import { useState } from "react";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { DiskSpaceBadgeSkeleton } from "@/features/settings/SettingsSkeletons";
import type { DiskUsageInfo, StorageCategoryId } from "@/lib/api";
import { formatFileSize } from "@/lib/format";
import { STORAGE_CATEGORY_STYLES } from "./storage-bar-theme";

interface CompactDiskPillProps {
  disk: DiskUsageInfo | null | undefined;
  loading?: boolean;
  className?: string;
}

export function CompactDiskPill({ disk, loading = false, className }: CompactDiskPillProps) {
  if (loading && !disk) {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1 rounded-full border border-border/60 bg-background/70 px-1.5 py-0.5 text-[10px] text-muted-foreground",
          className,
        )}
      >
        <Spinner className="size-2.5" />
      </span>
    );
  }

  if (!disk) return null;

  const isLow = Boolean(disk.low_space);

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium tabular-nums",
              isLow
                ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                : "border-border/70 bg-background/80 text-muted-foreground",
              className,
            )}
          />
        }
      >
        {isLow ? (
          <AlertTriangle className="size-2.5 shrink-0 text-amber-500" aria-hidden="true" />
        ) : (
          <HardDrive className="size-2.5 shrink-0" aria-hidden="true" />
        )}
        <span>
          {disk.drive_label ? `${disk.drive_label} · ` : ""}
          {formatFileSize(disk.free_bytes)} free
        </span>
        {loading && <Spinner className="size-2.5" />}
      </TooltipTrigger>
      <TooltipContent side="top" className="text-[11px]">
        {formatFileSize(disk.free_bytes)} free of {formatFileSize(disk.total_bytes)} (
        {disk.percent_used}% used)
        {isLow ? " — less than 10 GB free" : ""}
      </TooltipContent>
    </Tooltip>
  );
}

interface DiskSpaceBadgeProps {
  disk: DiskUsageInfo | null | undefined;
  label: string;
  loading?: boolean;
}

export function DiskSpaceBadge({ disk, label, loading = false }: DiskSpaceBadgeProps) {
  const [hoveredCategory, setHoveredCategory] = useState<StorageCategoryId | null>(null);

  if (loading && !disk) {
    return <DiskSpaceBadgeSkeleton />;
  }

  if (!disk) return null;

  const totalBytes = Math.max(1, disk.total_bytes);
  const isLow = Boolean(disk.low_space);
  const loraStudioBytes = disk.lora_studio_bytes ?? 0;
  const breakdown = (disk.breakdown ?? []).filter((item) => item.bytes > 0);
  const appItems = breakdown.filter((item) => item.is_app);
  const otherItems = breakdown.filter((item) => !item.is_app);

  return (
    <div
      className={cn(
        "space-y-2 rounded-lg border px-3 py-2.5 text-[11px]",
        isLow
          ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
          : "border-border/70 bg-muted/20 text-muted-foreground",
      )}
    >
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="flex items-center gap-1.5 font-medium text-foreground">
            {isLow ? (
              <AlertTriangle className="size-3.5 text-amber-500" />
            ) : (
              <HardDrive className="size-3.5 text-muted-foreground" />
            )}
            {label}
            {disk.drive_label ? ` (${disk.drive_label})` : ""}
            {loading && <Spinner className="size-3" />}
          </span>
          {loraStudioBytes > 0 && (
            <span className="rounded-full bg-background/80 px-2 py-0.5 text-[10px] font-medium text-foreground/90 ring-1 ring-border/70 tabular-nums">
              LoRA Studio · {formatFileSize(loraStudioBytes)}
            </span>
          )}
        </div>
        <span className="tabular-nums">
          <strong className={cn(isLow ? "text-amber-600 dark:text-amber-300" : "text-foreground")}>
            {formatFileSize(disk.free_bytes)} free
          </strong>{" "}
          of {formatFileSize(disk.total_bytes)}
        </span>
      </div>

      {/* macOS-style segmented storage bar */}
      <div
        className="flex h-2.5 w-full items-stretch gap-px overflow-hidden rounded-full bg-muted/90 p-px ring-1 ring-border/40"
        onMouseLeave={() => setHoveredCategory(null)}
      >
        {breakdown.length > 0 ? (
          breakdown.map((item) => {
            const style = STORAGE_CATEGORY_STYLES[item.category];
            const pct = (item.bytes / totalBytes) * 100;
            const isDimmed = hoveredCategory !== null && hoveredCategory !== item.category;
            const isActive = hoveredCategory === item.category;
            return (
              <Tooltip key={item.category}>
                <TooltipTrigger
                  render={
                    <div
                      aria-label={`${item.label}: ${formatFileSize(item.bytes)}`}
                      className={cn(
                        "h-full transition-all duration-150 first:rounded-l-full last:rounded-r-full",
                        style.barClass,
                        item.is_app ? "min-w-[4px] shrink-0" : "min-w-0 shrink",
                        isDimmed && "opacity-40",
                        isActive && "brightness-110",
                      )}
                      style={{ width: `${Math.max(pct, item.is_app ? 0.6 : 0)}%` }}
                      onMouseEnter={() => setHoveredCategory(item.category)}
                    />
                  }
                />
                <TooltipContent side="top" className="max-w-60 space-y-0.5 text-[11px]">
                  <div className="flex items-center justify-between gap-3 font-medium">
                    <span className="flex items-center gap-1.5">
                      <span className={cn("size-2 rounded-full", style.dotClass)} />
                      {item.label}
                    </span>
                    <span className="tabular-nums">
                      {formatFileSize(item.bytes)} ({pct < 0.1 ? "<0.1" : pct.toFixed(1)}%)
                    </span>
                  </div>
                  <p className="text-[10px] opacity-80">{style.description}</p>
                </TooltipContent>
              </Tooltip>
            );
          })
        ) : (
          <Progress
            value={Math.min(100, Math.max(0, disk.percent_used))}
            className="h-full w-full"
            trackClassName="h-full"
            indicatorClassName={isLow ? "bg-amber-500" : "bg-primary/70"}
          />
        )}
      </div>

      {/* Compact interactive legend */}
      {breakdown.length > 0 && (
        <div
          className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px]"
          onMouseLeave={() => setHoveredCategory(null)}
        >
          {appItems.map((item) => {
            const style = STORAGE_CATEGORY_STYLES[item.category];
            const isDimmed = hoveredCategory !== null && hoveredCategory !== item.category;
            return (
              <span
                key={item.category}
                className={cn(
                  "flex cursor-default items-center gap-1.5 transition-opacity duration-150",
                  isDimmed && "opacity-45",
                )}
                onMouseEnter={() => setHoveredCategory(item.category)}
              >
                <span className={cn("size-2 shrink-0 rounded-full", style.dotClass)} />
                <span className="text-foreground/90">{item.label}</span>
                <span className="text-muted-foreground tabular-nums">
                  {formatFileSize(item.bytes)}
                </span>
              </span>
            );
          })}

          {appItems.length > 0 && (
            <span className="text-border select-none" aria-hidden="true">
              |
            </span>
          )}

          {otherItems.map((item) => {
            const style = STORAGE_CATEGORY_STYLES[item.category];
            const isDimmed = hoveredCategory !== null && hoveredCategory !== item.category;
            return (
              <span
                key={item.category}
                className={cn(
                  "flex cursor-default items-center gap-1.5 transition-opacity duration-150",
                  isDimmed && "opacity-45",
                )}
                onMouseEnter={() => setHoveredCategory(item.category)}
              >
                <span className={cn("size-2 shrink-0 rounded-full", style.dotClass)} />
                <span>{item.label}</span>
                <span className="tabular-nums">{formatFileSize(item.bytes)}</span>
              </span>
            );
          })}

          <span className="flex items-center gap-1.5">
            <span className="size-2 shrink-0 rounded-full border border-border bg-muted-foreground/15" />
            <span>Free</span>
            <span className="tabular-nums">{formatFileSize(disk.free_bytes)}</span>
          </span>
        </div>
      )}

      {isLow && (
        <p className="text-[11px] leading-snug">
          Less than 10 GB free on this drive. Choose another drive to avoid failed model downloads.
        </p>
      )}
    </div>
  );
}
