import { BarChart3, Check, Copy, Send, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { api, type DatasetHardwareReportPreviewResponse } from "@/lib/api";

interface DatasetHardwareReportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  runId: string;
}

export function DatasetHardwareReportDialog(props: DatasetHardwareReportDialogProps) {
  if (!props.open) return null;
  return <DatasetHardwareReportDialogContent key={props.runId} {...props} />;
}

function DatasetHardwareReportDialogContent({
  open,
  onOpenChange,
  runId,
}: DatasetHardwareReportDialogProps) {
  const [preview, setPreview] = useState<DatasetHardwareReportPreviewResponse | null>(null);
  const [autoShareEnabled, setAutoShareEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [enableAutoShare, setEnableAutoShare] = useState(false);

  useEffect(() => {
    let active = true;
    void Promise.all([
      api.previewDatasetHardwareReport(runId),
      api.getAppSettings().catch(() => null),
    ])
      .then(([res, settings]) => {
        if (!active) return;
        setPreview(res);
        setAutoShareEnabled(Boolean(settings?.hardware_reports_enabled));
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to build hardware report preview");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [runId]);

  const payload = preview?.payload ?? null;
  const payloadJson = payload ? JSON.stringify(payload, null, 2) : "";
  const alreadySubmitted = Boolean(preview?.already_submitted);

  const handleCopyJson = async () => {
    if (!payloadJson) return;
    try {
      await navigator.clipboard.writeText(payloadJson);
      setCopied(true);
      toast.success("Hardware report JSON copied to clipboard");
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Failed to copy JSON");
    }
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      const res = await api.submitDatasetHardwareReport(runId);
      if (
        enableAutoShare &&
        !autoShareEnabled &&
        (res.status === "accepted" || res.status === "duplicate")
      ) {
        await api
          .updateAppSettings({ clear_hf_token: false, hardware_reports_enabled: true })
          .then(() => setAutoShareEnabled(true))
          .catch(() => {});
      }

      if (res.status === "accepted") {
        toast.success(res.message || "Anonymous dataset hardware report submitted");
      } else if (res.status === "duplicate") {
        toast.info(res.message || "This run was already reported");
      } else {
        toast.error(res.message || "Could not submit hardware report");
      }

      const nextPreview = await api.previewDatasetHardwareReport(runId).catch(() => null);
      if (nextPreview) setPreview(nextPreview);

      if (res.status === "accepted" || res.status === "duplicate") {
        onOpenChange(false);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to submit hardware report");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
        <DialogHeader className="shrink-0 border-b px-5 py-4 pr-11">
          <DialogTitle className="flex items-center gap-2 text-sm">
            <BarChart3 className="size-4 text-primary" />
            Share Dataset Studio Hardware Report
          </DialogTitle>
          <DialogDescription className="text-xs">
            Review the exact anonymous JSON payload before sending it to the community compatibility
            matrix.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {loading ? (
            <div className="flex items-center justify-center py-12 text-xs text-muted-foreground">
              <Spinner className="mr-2 size-4" />
              Preparing anonymous compatibility report...
            </div>
          ) : error ? (
            <Alert variant="destructive">
              <AlertDescription className="text-xs">{error}</AlertDescription>
            </Alert>
          ) : preview && !preview.eligible ? (
            <Alert>
              <AlertDescription className="text-xs">
                {preview.ineligible_reason || "This run is not eligible for hardware reporting."}
              </AlertDescription>
            </Alert>
          ) : (
            preview &&
            payload && (
              <>
                {alreadySubmitted && (
                  <div className="flex items-start gap-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-xs">
                    <Check className="mt-0.5 size-4 shrink-0 text-emerald-500" />
                    <div className="space-y-0.5">
                      <div className="font-medium text-foreground">Report already submitted</div>
                      <p className="text-[11px] text-muted-foreground">
                        {preview.report_id
                          ? `Report ID: ${preview.report_id}`
                          : "Deduplicated on server"}
                        {preview.submitted_at
                          ? ` · ${new Date(preview.submitted_at).toLocaleString()}`
                          : ""}
                      </p>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-1.5 rounded-lg border bg-muted/25 px-3 py-2 text-[11px]">
                  <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
                    {payload.task}
                  </Badge>
                  <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
                    {payload.model_id}
                  </Badge>
                  <Badge variant="outline" className="h-5 px-1.5 text-[10px]">
                    {payload.hardware.gpu_name_raw}
                  </Badge>
                  <Badge variant="outline" className="h-5 px-1.5 text-[10px] tabular-nums">
                    {(payload.hardware.vram_total_mb / 1024).toFixed(1)} GB VRAM
                  </Badge>
                  <Badge variant="outline" className="h-5 px-1.5 text-[10px]">
                    {payload.system.os_label}
                  </Badge>
                  <Badge variant="outline" className="h-5 px-1.5 text-[10px]">
                    {payload.engine}
                  </Badge>
                  <Badge variant="outline" className="h-5 px-1.5 text-[10px] uppercase">
                    {payload.result.outcome}
                  </Badge>
                  <Badge variant="outline" className="h-5 px-1.5 text-[10px] tabular-nums">
                    {payload.result.items_processed}/{payload.result.items_total} items
                  </Badge>
                  {payload.result.peak_vram_mb ? (
                    <Badge variant="outline" className="h-5 px-1.5 text-[10px] tabular-nums">
                      Peak {(payload.result.peak_vram_mb / 1024).toFixed(1)} GB
                    </Badge>
                  ) : null}
                  {payload.result.avg_items_per_sec ? (
                    <Badge variant="outline" className="h-5 px-1.5 text-[10px] tabular-nums">
                      {payload.result.avg_items_per_sec.toFixed(2)} items/s
                    </Badge>
                  ) : null}
                </div>

                <div className="flex items-start gap-2.5 rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-3 py-2.5 text-xs">
                  <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-500" />
                  <div className="space-y-0.5">
                    <div className="font-medium text-foreground">Strict anonymous metrics only</div>
                    <p className="text-[11px] leading-snug text-muted-foreground">
                      No paths, usernames, hostnames, dataset names, trigger words, captions,
                      tokens, or logs are included. Destination:{" "}
                      <span className="font-mono">{preview.api_url}</span>
                    </p>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-muted-foreground">
                      Exact JSON Payload
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 gap-1.5 px-2 text-xs"
                      onClick={() => void handleCopyJson()}
                    >
                      {copied ? (
                        <Check className="size-3 text-emerald-500" />
                      ) : (
                        <Copy className="size-3" />
                      )}
                      {copied ? "Copied" : "Copy JSON"}
                    </Button>
                  </div>
                  <pre className="max-h-60 w-full overflow-auto rounded-md border border-border/60 bg-zinc-950 p-3 font-mono text-[11px] leading-relaxed text-zinc-300">
                    {payloadJson}
                  </pre>
                </div>

                {!autoShareEnabled && !alreadySubmitted && (
                  <div className="rounded-lg border bg-muted/15 p-3">
                    <Field orientation="horizontal" className="items-center justify-between gap-3">
                      <FieldContent>
                        <FieldLabel
                          htmlFor="ds-hw-report-auto-opt-in"
                          className="text-xs font-medium"
                        >
                          Also share future finished runs automatically
                        </FieldLabel>
                        <FieldDescription className="text-[11px]">
                          You can turn this off at any time in Settings → Privacy.
                        </FieldDescription>
                      </FieldContent>
                      <Switch
                        id="ds-hw-report-auto-opt-in"
                        size="sm"
                        checked={enableAutoShare}
                        onCheckedChange={setEnableAutoShare}
                      />
                    </Field>
                  </div>
                )}
              </>
            )
          )}
        </div>

        <DialogFooter className="mx-0 mb-0 shrink-0 gap-2 rounded-none border-t bg-muted/40 px-5 py-3 sm:justify-between">
          <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          {preview?.eligible && !alreadySubmitted && (
            <Button
              type="button"
              size="sm"
              disabled={submitting}
              onClick={() => void handleSubmit()}
            >
              {submitting ? <Spinner className="size-3.5" /> : <Send className="size-3.5" />}
              Send Anonymous Report
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
