import { cn } from "cn";
import { AlertTriangle, HardDrive } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import type { DiskUsageInfo } from "@/lib/api";
import { formatFileSize } from "@/lib/format";

interface DiskSpaceBadgeProps {
  disk: DiskUsageInfo | null | undefined;
  label: string;
  loading?: boolean;
}

export function DiskSpaceBadge({ disk, label, loading = false }: DiskSpaceBadgeProps) {
  if (loading && !disk) {
    return (
      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <Spinner className="size-3" />
        <span>Checking free space...</span>
      </div>
    );
  }

  if (!disk) return null;

  const pct = Math.min(100, Math.max(0, disk.percent_used));
  const isLow = Boolean(disk.low_space);

  return (
    <div
      className={cn(
        "space-y-1.5 rounded-md border px-2.5 py-2 text-[11px]",
        isLow
          ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
          : "border-border/70 bg-muted/20 text-muted-foreground",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 font-medium text-foreground">
          {isLow ? (
            <AlertTriangle className="size-3.5 text-amber-500" />
          ) : (
            <HardDrive className="size-3.5 text-muted-foreground" />
          )}
          {label}
          {loading && <Spinner className="size-3" />}
        </span>
        <span className="tabular-nums">
          <strong className={cn(isLow ? "text-amber-600 dark:text-amber-300" : "text-foreground")}>
            {formatFileSize(disk.free_bytes)} free
          </strong>{" "}
          of {formatFileSize(disk.total_bytes)}
        </span>
      </div>

      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <div
          className={cn(
            "h-full rounded-full transition-all",
            isLow ? "bg-amber-500" : "bg-primary/70",
          )}
          style={{ width: `${pct}%` }}
        />
      </div>

      {isLow && (
        <p className="text-[11px] leading-snug">
          Less than 10 GB free on this drive. Choose another drive to avoid failed model downloads.
        </p>
      )}
    </div>
  );
}
