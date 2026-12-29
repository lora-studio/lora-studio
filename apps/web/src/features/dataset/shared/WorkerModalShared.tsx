import {
  AlertTriangle,
  Ban,
  BarChart3,
  Bug,
  CheckCircle2,
  Download,
  Info,
  KeyRound,
  RotateCcw,
  Square,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { DiagnosticReportDialog } from "@/components/system/DiagnosticReportDialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { DialogFooter } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { DatasetHardwareReportDialog } from "@/features/dataset/shared/DatasetHardwareReportDialog";
import type { WorkerJobStatus } from "@/hooks/useDatasetWorkerJob";
import type { RuntimeInstallStatus } from "@/lib/api";

type DatasetWorkerTaskKind =
  | "autotag"
  | "autocrop"
  | "upscale"
  | "video_caption"
  | "video_split"
  | "video_fps";

const REPORTABLE_TASK_KINDS = new Set<DatasetWorkerTaskKind>([
  "autotag",
  "autocrop",
  "upscale",
  "video_caption",
]);
const NON_REPORTABLE_MODELS = new Set(["heuristic", "lanczos", "custom"]);

interface WorkerRuntimeInstallAlertProps {
  title: string;
  description: ReactNode;
  installStatus: RuntimeInstallStatus | null;
  isInstalling: boolean;
  onInstall: () => void;
  installButtonLabel?: string;
  installingButtonLabel?: string;
}

export function WorkerRuntimeInstallAlert({
  title,
  description,
  installStatus,
  isInstalling,
  onInstall,
  installButtonLabel = "Install / Update ML Runtime",
  installingButtonLabel = "Installing ML Runtime...",
}: WorkerRuntimeInstallAlertProps) {
  return (
    <Alert className="border-amber-500/40 bg-amber-500/10">
      <AlertTriangle className="text-amber-500" />
      <AlertTitle className="text-xs text-amber-700 dark:text-amber-300">{title}</AlertTitle>
      <AlertDescription className="space-y-2.5 text-xs">
        <div>{description}</div>
        {installStatus && installStatus.status !== "idle" && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="truncate pr-2 text-foreground">{installStatus.message}</span>
              <span className="tabular-nums text-muted-foreground">{installStatus.progress}%</span>
            </div>
            <Progress
              value={installStatus.progress}
              className="[&_[data-slot=progress-track]]:h-1.5 [&_[data-slot=progress-indicator]]:bg-amber-400"
            />
          </div>
        )}
        <div>
          <Button
            type="button"
            size="xs"
            variant="secondary"
            disabled={isInstalling}
            onClick={onInstall}
          >
            {isInstalling ? (
              <>
                <Spinner className="size-3.5" />
                {installingButtonLabel}
              </>
            ) : (
              <>
                <Download className="size-3.5" />
                {installButtonLabel}
              </>
            )}
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  );
}

export function WorkerEmptyTargetsNotice({
  message,
  actionLabel,
  onAction,
}: {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <Alert
      variant="warning"
      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
    >
      <div className="flex min-w-0 flex-1 items-start gap-2">
        <Info className="mt-0.5 size-3.5 shrink-0 text-amber-500" />
        <span className="leading-snug">{message}</span>
      </div>
      {actionLabel && onAction && (
        <Button type="button" size="xs" variant="outline" className="shrink-0" onClick={onAction}>
          {actionLabel}
        </Button>
      )}
    </Alert>
  );
}

export interface WorkerDiagnosticReportRequest {
  datasetRunId: string;
  initialTitle: string;
  initialDescription?: string;
}

interface WorkerJobProgressCardProps {
  jobStatus: WorkerJobStatus;
  taskKind?: DatasetWorkerTaskKind;
  runningIndicatorClass?: string;
  onOpenSettings?: () => void;
  onOpenDiagnosticReport?: (request: WorkerDiagnosticReportRequest) => void;
  onOpenHardwareReport?: (runId: string) => void;
}

export function WorkerJobProgressCard({
  jobStatus,
  taskKind,
  runningIndicatorClass = "[&_[data-slot=progress-indicator]]:bg-primary",
  onOpenSettings,
  onOpenDiagnosticReport,
  onOpenHardwareReport,
}: WorkerJobProgressCardProps) {
  const [diagOpen, setDiagOpen] = useState(false);
  const [hwReportOpen, setHwReportOpen] = useState(false);
  const isCompleted = jobStatus.status === "completed";
  const isEmptyResult = isCompleted && jobStatus.total === 0;
  const isCancelled = jobStatus.status === "cancelled";
  const isFailed = jobStatus.status === "failed";
  const canReportIssue = isFailed && Boolean(jobStatus.job_id);
  const canShareHwReport = Boolean(
    jobStatus.job_id &&
    taskKind &&
    REPORTABLE_TASK_KINDS.has(taskKind) &&
    jobStatus.model &&
    !NON_REPORTABLE_MODELS.has(jobStatus.model.toLowerCase()) &&
    (isFailed || (isCompleted && jobStatus.total > 0) || (isCancelled && jobStatus.processed > 0)),
  );
  const pct = jobStatus.total > 0 ? Math.round((jobStatus.processed / jobStatus.total) * 100) : 0;
  const stagePctMatch =
    jobStatus.status === "running" && jobStatus.processed === 0 && jobStatus.message
      ? /(\d{1,3})%/.exec(jobStatus.message)
      : null;
  const stagePct = stagePctMatch ? Math.max(0, Math.min(100, Number(stagePctMatch[1]))) : null;
  const barPct = isCompleted ? 100 : (stagePct ?? pct);

  return (
    <Card
      size="sm"
      className={
        isEmptyResult
          ? "border-amber-500/35 bg-amber-500/5"
          : isCompleted
            ? "border-emerald-500/40 bg-emerald-500/10"
            : isCancelled
              ? "border-amber-500/35 bg-amber-500/5"
              : isFailed
                ? "border-destructive/40 bg-destructive/5"
                : "bg-background/60"
      }
    >
      <CardContent className="space-y-2">
        <div className="flex items-center justify-between text-xs">
          <Badge
            variant={isFailed ? "destructive" : "secondary"}
            className={`gap-1 ${isEmptyResult ? "" : "capitalize"} ${
              isEmptyResult
                ? "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                : isCompleted
                  ? "border-emerald-500/40 bg-emerald-500/20 text-emerald-600 dark:text-emerald-300"
                  : isCancelled
                    ? "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                    : ""
            }`}
          >
            {isEmptyResult && <Info className="size-3" />}
            {isCompleted && !isEmptyResult && <CheckCircle2 className="size-3" />}
            {isCancelled && <Ban className="size-3" />}
            {isEmptyResult
              ? "No matching images"
              : stagePct !== null
                ? "Loading model"
                : jobStatus.status}
          </Badge>
          <span className="tabular-nums text-muted-foreground">
            {isEmptyResult ? "0 / 0" : `${jobStatus.processed} / ${jobStatus.total} (${barPct}%)`}
          </span>
        </div>
        {!isEmptyResult && (
          <Progress
            value={barPct}
            className={`[&_[data-slot=progress-track]]:h-2 ${
              isFailed
                ? "[&_[data-slot=progress-indicator]]:bg-destructive"
                : isCompleted
                  ? "[&_[data-slot=progress-indicator]]:bg-emerald-500"
                  : isCancelled
                    ? "[&_[data-slot=progress-indicator]]:bg-amber-500/75"
                    : runningIndicatorClass
            }`}
          />
        )}
        {jobStatus.message && (
          <p
            className={`text-xs break-words ${
              isFailed
                ? "text-destructive"
                : isEmptyResult
                  ? "text-amber-700 dark:text-amber-300"
                  : isCompleted
                    ? "font-medium text-emerald-700 dark:text-emerald-300"
                    : isCancelled
                      ? "text-amber-700 dark:text-amber-300"
                      : "text-muted-foreground"
            }`}
          >
            {jobStatus.message}
          </p>
        )}
        {jobStatus.error && jobStatus.error !== jobStatus.message && (
          <p className="text-xs break-words text-destructive">{jobStatus.error}</p>
        )}
        {(canReportIssue || canShareHwReport || (isFailed && onOpenSettings)) && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {isFailed &&
              onOpenSettings &&
              /hf_token|hugging face|rate limit|429|401|403/i.test(
                `${jobStatus.message ?? ""} ${jobStatus.error ?? ""}`,
              ) && (
                <Button type="button" size="xs" variant="outline" onClick={onOpenSettings}>
                  <KeyRound className="size-3.5" />
                  Open Settings (HF_TOKEN)
                </Button>
              )}
            {canReportIssue && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => {
                  if (onOpenDiagnosticReport && jobStatus.job_id) {
                    onOpenDiagnosticReport({
                      datasetRunId: jobStatus.job_id,
                      initialTitle: `bug: ${taskKind ?? "dataset"} failed${jobStatus.model ? ` (${jobStatus.model})` : ""}`,
                      initialDescription: jobStatus.error || jobStatus.message || undefined,
                    });
                  } else {
                    setDiagOpen(true);
                  }
                }}
              >
                <Bug className="size-3.5" />
                Report Issue
              </Button>
            )}
            {canShareHwReport && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => {
                  if (onOpenHardwareReport && jobStatus.job_id) {
                    onOpenHardwareReport(jobStatus.job_id);
                  } else {
                    setHwReportOpen(true);
                  }
                }}
              >
                <BarChart3 className="size-3.5" />
                Share HW Report
              </Button>
            )}
          </div>
        )}
      </CardContent>
      {!onOpenDiagnosticReport && canReportIssue && jobStatus.job_id && (
        <DiagnosticReportDialog
          open={diagOpen}
          onOpenChange={setDiagOpen}
          datasetRunId={jobStatus.job_id}
          initialTitle={`bug: ${taskKind ?? "dataset"} failed${jobStatus.model ? ` (${jobStatus.model})` : ""}`}
          initialDescription={jobStatus.error || jobStatus.message || undefined}
        />
      )}
      {!onOpenHardwareReport && canShareHwReport && jobStatus.job_id && (
        <DatasetHardwareReportDialog
          open={hwReportOpen}
          onOpenChange={setHwReportOpen}
          runId={jobStatus.job_id}
        />
      )}
    </Card>
  );
}

interface WorkerModalFooterProps {
  isRunning: boolean;
  isCompleted: boolean;
  isStarting?: boolean;
  startDisabled: boolean;
  startIcon: ReactNode;
  startLabel: string;
  runAgainLabel?: string;
  stopLabel: string;
  className?: string;
  onClose: () => void;
  onStart: () => void;
  onStop: () => void;
}

export function WorkerModalFooter({
  isRunning,
  isCompleted,
  isStarting = false,
  startDisabled,
  startIcon,
  startLabel,
  runAgainLabel = "Run Again",
  stopLabel,
  className,
  onClose,
  onStart,
  onStop,
}: WorkerModalFooterProps) {
  const actionDisabled = startDisabled || isStarting;

  return (
    <DialogFooter className={className}>
      {isRunning ? (
        <>
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            Run in Background
          </Button>
          <Button type="button" variant="destructive" size="sm" onClick={onStop}>
            <Square className="size-3.5" />
            {stopLabel}
          </Button>
        </>
      ) : isCompleted ? (
        <>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onStart}
            disabled={actionDisabled}
          >
            {isStarting ? (
              <>
                <Spinner className="size-3.5" />
                Starting...
              </>
            ) : (
              <>
                <RotateCcw className="size-3.5" />
                {runAgainLabel}
              </>
            )}
          </Button>
          <Button type="button" size="sm" onClick={onClose}>
            <CheckCircle2 className="size-3.5" />
            Done
          </Button>
        </>
      ) : (
        <>
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            Close
          </Button>
          <Button type="button" size="sm" onClick={onStart} disabled={actionDisabled}>
            {isStarting ? (
              <>
                <Spinner className="size-3.5" />
                Starting...
              </>
            ) : (
              <>
                {startIcon}
                {startLabel}
              </>
            )}
          </Button>
        </>
      )}
    </DialogFooter>
  );
}
