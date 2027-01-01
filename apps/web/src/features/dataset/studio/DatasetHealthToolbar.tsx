import { Film, HeartPulse, Images, RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";
import { ModalityBadge } from "@/components/ModalityBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { DatasetAnalyticsResponse, DatasetItem, DatasetSummary } from "@/lib/api";
import { buildVideoPipeline } from "../video/videoPipeline";
import { buildDatasetPipeline } from "./datasetPipeline";

interface DatasetHealthToolbarProps {
  activeDataset: DatasetSummary;
  analytics: DatasetAnalyticsResponse | null;
  allItems: DatasetItem[];
  onOpenData: () => void;
  onRescanQuality: () => Promise<void>;
  onTrainDataset: (datasetId: string) => void;
}

export function DatasetHealthToolbar({
  activeDataset,
  analytics,
  allItems,
  onOpenData,
  onRescanQuality,
  onTrainDataset,
}: DatasetHealthToolbarProps) {
  const [rescanning, setRescanning] = useState(false);
  const isVideo = activeDataset.modality === "video";

  const pipeline = useMemo(
    () => buildDatasetPipeline({ activeDataset, analytics, allItems }),
    [activeDataset, analytics, allItems],
  );
  const videoPipeline = useMemo(
    () => buildVideoPipeline({ activeDataset, analytics, allItems }),
    [activeDataset, analytics, allItems],
  );
  const allPrepared = isVideo ? videoPipeline.allDone : pipeline.allDone;

  const statusBadge = useMemo(() => {
    if (activeDataset.item_count === 0) {
      return (
        <Badge variant="outline" className="h-5 px-1.5 text-[10px] text-muted-foreground">
          Empty
        </Badge>
      );
    }
    if (!analytics) return null;

    let errorCount = 0;
    let warningCount = 0;
    let infoCount = 0;
    for (const w of analytics.warnings) {
      if (w.severity === "error") errorCount += 1;
      else if (w.severity === "warning") warningCount += 1;
      else infoCount += 1;
    }

    if (errorCount > 0) {
      return (
        <Badge
          variant="secondary"
          className="h-5 bg-destructive/15 px-1.5 text-[10px] tabular-nums text-destructive"
        >
          {errorCount} {errorCount === 1 ? "blocker" : "blockers"}
        </Badge>
      );
    }
    if (warningCount > 0) {
      return (
        <Badge
          variant="secondary"
          className="h-5 bg-amber-500/15 px-1.5 text-[10px] tabular-nums text-amber-700 dark:text-amber-300"
        >
          {warningCount} {warningCount === 1 ? "warning" : "warnings"}
        </Badge>
      );
    }
    if (infoCount > 0) {
      return (
        <Badge variant="outline" className="h-5 px-1.5 text-[10px] tabular-nums">
          {infoCount} {infoCount === 1 ? "tip" : "tips"}
        </Badge>
      );
    }
    return (
      <Badge
        variant="secondary"
        className="h-5 bg-emerald-500/15 px-1.5 text-[10px] text-emerald-700 dark:text-emerald-300"
      >
        Ready to train
      </Badge>
    );
  }, [activeDataset.item_count, analytics]);

  const activeItems =
    analytics?.active_items ?? Math.max(0, activeDataset.item_count - activeDataset.excluded_count);

  const handleRescan = async () => {
    if (rescanning) return;
    setRescanning(true);
    try {
      await onRescanQuality();
    } finally {
      setRescanning(false);
    }
  };

  return (
    <div className="@container flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border bg-background/80 px-3 select-none sm:px-4">
      <div className="flex min-w-0 items-center gap-2">
        <HeartPulse className="size-4 shrink-0 text-primary" aria-hidden="true" />
        <span className="truncate text-xs font-semibold text-foreground">Dataset Health</span>
        <ModalityBadge modality={activeDataset.modality} short />
        {statusBadge}
        <span className="hidden truncate text-[11px] tabular-nums text-muted-foreground @[760px]:inline">
          {activeItems} {isVideo ? "clips" : "images"} · {activeDataset.target_resolution}px
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-1.5 @[640px]:gap-2">
        <Button type="button" size="sm" variant="outline" onClick={onOpenData}>
          {isVideo ? (
            <Film className="size-3.5" aria-hidden="true" />
          ) : (
            <Images className="size-3.5" aria-hidden="true" />
          )}
          <span className="hidden @[560px]:inline">Open in Data</span>
          <span className="@[560px]:hidden">Data</span>
        </Button>

        {!isVideo && activeDataset.item_count > 0 && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={rescanning}
            onClick={() => void handleRescan()}
          >
            {rescanning ? (
              <Spinner className="size-3.5" />
            ) : (
              <RefreshCw className="size-3.5" aria-hidden="true" />
            )}
            <span className="hidden @[640px]:inline">
              {rescanning ? "Scanning..." : "Rescan Quality"}
            </span>
          </Button>
        )}

        <Button
          type="button"
          size="sm"
          variant={allPrepared ? "default" : "secondary"}
          onClick={() => onTrainDataset(activeDataset.id)}
          disabled={activeDataset.item_count === 0}
        >
          <span className="hidden @[640px]:inline">Train LoRA →</span>
          <span className="@[640px]:hidden">Train</span>
        </Button>
      </div>
    </div>
  );
}
