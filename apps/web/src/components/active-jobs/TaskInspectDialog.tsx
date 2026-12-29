import { useState } from "react";
import { ArrowUpRight, CheckCircle2, Square } from "lucide-react";
import { TaskIcon } from "@/components/TaskIcon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { useRetainedValue } from "@/hooks/useRetainedValue";
import type { ActiveTaskInfo } from "@/lib/api";
import { taskKindLabel } from "@/lib/task-utils";
import { formatInspectCounter, progressBarClass, taskDestinationLabel } from "./task-dock-helpers";

interface TaskInspectDialogProps {
  open: boolean;
  task: ActiveTaskInfo | null;
  isFinished: boolean;
  isStopping: boolean;
  onClose: () => void;
  onCloseComplete?: () => void;
  onNavigate: (task: ActiveTaskInfo) => void;
  onStop: (task: ActiveTaskInfo) => void;
}

export function TaskInspectDialog({
  open,
  task,
  isFinished,
  isStopping,
  onClose,
  onCloseComplete,
  onNavigate,
  onStop,
}: TaskInspectDialogProps) {
  const displayTask = useRetainedValue(task);
  const [retainedFinished, setRetainedFinished] = useState(isFinished);
  if (open && retainedFinished !== isFinished) {
    setRetainedFinished(isFinished);
  }
  const displayFinished = open ? isFinished : retainedFinished;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      onOpenChangeComplete={(next) => {
        if (!next) onCloseComplete?.();
      }}
    >
      {displayTask && (
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <TaskIcon kind={displayTask.kind} className="size-4" />
              <span>{taskKindLabel(displayTask.kind)}</span>
              {displayTask.subtitle && (
                <Badge variant="outline" className="h-5 px-1.5 text-[11px] font-normal">
                  {displayTask.subtitle}
                </Badge>
              )}
            </DialogTitle>
            <DialogDescription className="truncate">{displayTask.label}</DialogDescription>
          </DialogHeader>

          <div
            className={`space-y-2.5 rounded-lg border p-3 ${
              displayFinished
                ? "border-emerald-500/40 bg-emerald-500/10"
                : "border-border bg-muted/25"
            }`}
          >
            <div className="flex items-center justify-between text-xs">
              <Badge
                variant="secondary"
                className={`gap-1 ${
                  displayFinished
                    ? "border-emerald-500/40 bg-emerald-500/20 text-emerald-600 dark:text-emerald-300"
                    : ""
                }`}
              >
                {displayFinished ? (
                  <>
                    <CheckCircle2 className="size-3" />
                    Completed
                  </>
                ) : (
                  <>
                    <Spinner className="size-3" />
                    Running
                  </>
                )}
              </Badge>
              <span className="tabular-nums text-muted-foreground">
                {formatInspectCounter(displayTask, displayFinished)}
              </span>
            </div>

            <Progress
              value={
                displayFinished
                  ? 100
                  : displayTask.progress !== null && displayTask.progress !== undefined
                    ? Math.max(2, displayTask.progress)
                    : 18
              }
              className={
                displayFinished
                  ? "[&_[data-slot=progress-track]]:h-2 [&_[data-slot=progress-indicator]]:bg-emerald-500"
                  : progressBarClass(
                      displayTask.kind,
                      displayTask.progress === null || displayTask.progress === undefined,
                    )
              }
            />

            <p
              className={`text-xs ${
                displayFinished
                  ? "font-medium text-emerald-700 dark:text-emerald-300"
                  : "text-muted-foreground"
              }`}
            >
              {displayFinished
                ? `${taskKindLabel(displayTask.kind)} finished. VRAM released.`
                : displayTask.detail || "Running in isolated background worker..."}
            </p>
          </div>

          <DialogFooter className="sm:justify-between">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                onClose();
                if (task) onNavigate(task);
              }}
            >
              <ArrowUpRight className="size-3.5" />
              {taskDestinationLabel(displayTask)}
            </Button>

            <div className="flex items-center gap-2">
              {displayFinished ? (
                <Button type="button" size="sm" onClick={onClose}>
                  <CheckCircle2 className="size-3.5" />
                  Done
                </Button>
              ) : (
                <>
                  <Button type="button" size="sm" variant="ghost" onClick={onClose}>
                    Hide
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={isStopping}
                    onClick={() => {
                      if (task) onStop(task);
                      onClose();
                    }}
                  >
                    <Square className="size-3.5" />
                    Stop
                  </Button>
                </>
              )}
            </div>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}
