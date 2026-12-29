import { cn } from "cn";
import {
  BarChart3,
  Check,
  Download,
  FileCode2,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Square,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardAction, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { resolveApiUrl, type TrainingJob } from "@/lib/api";

interface TrainingMonitorHeaderCardProps {
  job: TrainingJob;
  statusBadgeLabel: string;
  isRunning: boolean;
  canResume: boolean;
  stopping?: boolean;
  resuming: boolean;
  onResume: () => void;
  onStop: () => void;
  onOpenYaml: () => void;
  onShareReport?: () => void;
  onEditConfig?: (job: TrainingJob) => void;
  onRequestDelete?: (job: TrainingJob) => void;
}

export function TrainingMonitorHeaderCard({
  job,
  statusBadgeLabel,
  isRunning,
  canResume,
  stopping = false,
  resuming,
  onResume,
  onStop,
  onOpenYaml,
  onShareReport,
  onEditConfig,
  onRequestDelete,
}: TrainingMonitorHeaderCardProps) {
  const canShowReportButton =
    !isRunning && !job.config.dry_run && job.base_model.toLowerCase() !== "custom" && onShareReport;
  const reportShared = job.hw_report_status === "submitted" || job.hw_report_status === "duplicate";
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <CardTitle className="text-lg">{job.name}</CardTitle>
          <Badge
            variant={job.status === "failed" ? "destructive" : "secondary"}
            className={
              job.status === "running"
                ? "bg-sky-500/15 text-sky-500 uppercase dark:text-sky-400"
                : job.status === "completed"
                  ? "bg-emerald-500/15 text-emerald-500 uppercase dark:text-emerald-400"
                  : "uppercase"
            }
          >
            {statusBadgeLabel}
          </Badge>
        </div>
        <CardDescription className="text-xs">
          Engine: {job.engine} · Base: {job.base_model} · Rank {job.config.lora_rank}/
          {job.config.lora_alpha} · LR {job.config.learning_rate}
          {(job.checkpoints?.length ?? 0) > 1 ? ` · ${job.checkpoints?.length} checkpoints` : ""}
          {(job.checkpoints?.length ?? 0) > 1 ? ` · ${job.checkpoints?.length} checkpoints` : ""}
        </CardDescription>
        <CardAction>
          <div className="flex flex-wrap items-center gap-2">
            {canResume && (
              <Button type="button" size="sm" disabled={resuming} onClick={onResume}>
                {resuming ? (
                  <Spinner className="size-3.5" />
                ) : job.has_artifact ? (
                  <Play className="size-3.5" />
                ) : (
                  <RotateCcw className="size-3.5" />
                )}
                {job.has_artifact ? "Resume" : "Re-run"}
              </Button>
            )}
            {!isRunning && onEditConfig && (
              <Button type="button" size="sm" variant="outline" onClick={() => onEditConfig(job)}>
                <SlidersHorizontal className="size-3.5" />
                Edit &amp; Re-run
              </Button>
            )}
            <Button type="button" size="sm" variant="outline" onClick={onOpenYaml}>
              <FileCode2 className="size-3.5" />
              YAML Config
            </Button>
            {canShowReportButton && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onShareReport}
                className={
                  reportShared
                    ? "border-emerald-500/35 text-emerald-600 hover:bg-emerald-500/10 dark:text-emerald-400"
                    : undefined
                }
              >
                {reportShared ? <Check className="size-3.5" /> : <BarChart3 className="size-3.5" />}
                {reportShared ? "Report Shared" : "Share Report"}
              </Button>
            )}
            {isRunning && (
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={stopping}
                onClick={onStop}
              >
                {stopping ? <Spinner className="size-3.5" /> : <Square className="size-3.5" />}
                {stopping ? "Stopping..." : "Stop Early"}
              </Button>
            )}
            {job.has_artifact && (
              <a
                href={resolveApiUrl(`/api/training/jobs/${job.id}/export`)}
                download={job.artifact_filename ?? `${job.name}.safetensors`}
                className={cn(
                  buttonVariants({ size: "sm" }),
                  "bg-emerald-600 text-white hover:bg-emerald-500",
                )}
              >
                <Download className="size-3.5" />
                Export .safetensors
              </a>
            )}
            {!isRunning && onRequestDelete && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label={`Delete run ${job.name}`}
                className="text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
                onClick={() => onRequestDelete(job)}
              >
                <Trash2 className="size-3.5" />
                Delete
              </Button>
            )}
          </div>
        </CardAction>
      </CardHeader>
    </Card>
  );
}
