import { Bug } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DiagnosticReportActions, DiagnosticReportBody } from "./DiagnosticReportForm";
import { type DiagnosticReportFormOptions, useDiagnosticReport } from "./useDiagnosticReport";

interface DiagnosticReportDialogProps extends DiagnosticReportFormOptions {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function DiagnosticReportDialog(props: DiagnosticReportDialogProps) {
  if (!props.open) return null;
  return (
    <DiagnosticReportDialogContent
      key={`${props.jobId ?? "nojob"}:${props.datasetRunId ?? "nods"}:${props.initialTitle ?? ""}`}
      {...props}
    />
  );
}

function DiagnosticReportDialogContent({
  open,
  onOpenChange,
  jobId,
  datasetRunId,
  initialTitle,
  initialDescription,
}: DiagnosticReportDialogProps) {
  const state = useDiagnosticReport({
    jobId,
    datasetRunId,
    initialTitle,
    initialDescription,
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
        <DialogHeader className="shrink-0 border-b px-5 py-4 pr-11">
          <DialogTitle className="flex items-center gap-2 text-sm">
            <Bug className="size-4 text-primary" />
            Diagnostics &amp; GitHub Bug Report
          </DialogTitle>
          <DialogDescription className="text-xs">
            Pre-fill a GitHub Issue with your sanitized environment and logs, or export an
            anonymized diagnostic archive.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <DiagnosticReportBody state={state} />
        </div>

        <DialogFooter className="mx-0 mb-0 shrink-0 rounded-none border-t bg-muted/40 px-5 py-3">
          <DiagnosticReportActions state={state} />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
