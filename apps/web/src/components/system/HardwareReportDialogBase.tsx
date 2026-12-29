import { BarChart3, Check, Copy, Send, ShieldCheck } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { CodeBlock, CodeBlockContent } from "@/components/ui/code-block";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SkeletonRegion } from "@/components/SkeletonRegion";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";
import { useDelayedPending } from "@/hooks/useDelayedPending";
import { api } from "@/lib/api";
import { getErrorMessage } from "@/lib/utils";

export interface HardwareReportPreviewBase {
  eligible: boolean;
  ineligible_reason?: string | null;
  already_submitted?: boolean;
  report_id?: string | null;
  submitted_at?: string | null;
  api_url: string;
  payload?: unknown;
}

export interface HardwareReportSubmitResult {
  status: string;
  message?: string | null;
}

interface HardwareReportDialogBaseProps<TPreview extends HardwareReportPreviewBase> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  privacyDescription: string;
  autoShareSwitchId: string;
  acceptedToastFallback: string;
  loadPreview: () => Promise<{ preview: TPreview; autoShareEnabled?: boolean }>;
  isAlreadySubmitted: (preview: TPreview) => boolean;
  renderSummaryBadges: (payload: NonNullable<TPreview["payload"]>) => ReactNode;
  submitReport: () => Promise<HardwareReportSubmitResult>;
  onAutoShareEnabled?: () => void;
  onAfterSubmit?: () => Promise<TPreview | null>;
}

export function HardwareReportDialogBase<TPreview extends HardwareReportPreviewBase>({
  open,
  onOpenChange,
  title,
  description,
  privacyDescription,
  autoShareSwitchId,
  acceptedToastFallback,
  loadPreview,
  isAlreadySubmitted,
  renderSummaryBadges,
  submitReport,
  onAutoShareEnabled,
  onAfterSubmit,
}: HardwareReportDialogBaseProps<TPreview>) {
  const [preview, setPreview] = useState<TPreview | null>(null);
  const [autoShareEnabled, setAutoShareEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const showSkeleton = useDelayedPending(loading);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [enableAutoShare, setEnableAutoShare] = useState(false);
  const mountedRef = useRef(true);
  const loadPreviewRef = useRef(loadPreview);

  const { copied, copy } = useCopyToClipboard({
    resetMs: 1800,
    successMessage: "Hardware report JSON copied to clipboard",
    errorMessage: "Failed to copy JSON",
  });

  useEffect(() => {
    loadPreviewRef.current = loadPreview;
  });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void loadPreviewRef
      .current()
      .then((res) => {
        if (!active) return;
        setPreview(res.preview);
        if (typeof res.autoShareEnabled === "boolean") {
          setAutoShareEnabled(res.autoShareEnabled);
        }
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(getErrorMessage(err, "Failed to build hardware report preview"));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const payload = (preview?.payload ?? null) as NonNullable<TPreview["payload"]> | null;
  const payloadJson = payload ? JSON.stringify(payload, null, 2) : "";
  const alreadySubmitted = preview ? isAlreadySubmitted(preview) : false;

  const handleCopyJson = async () => {
    if (!payloadJson) return;
    await copy(payloadJson);
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      const res = await submitReport();
      if (
        enableAutoShare &&
        !autoShareEnabled &&
        (res.status === "accepted" || res.status === "duplicate")
      ) {
        await api
          .updateAppSettings({ clear_hf_token: false, hardware_reports_enabled: true })
          .then(() => {
            if (mountedRef.current) setAutoShareEnabled(true);
            onAutoShareEnabled?.();
          })
          .catch(() => {});
      }

      if (res.status === "accepted") {
        toast.success(res.message || acceptedToastFallback);
      } else if (res.status === "duplicate") {
        toast.info(res.message || "This run was already reported");
      } else {
        toast.error(res.message || "Could not submit hardware report");
      }

      const nextPreview = onAfterSubmit ? await onAfterSubmit().catch(() => null) : null;
      if (mountedRef.current && nextPreview) {
        setPreview(nextPreview);
      }

      if (mountedRef.current && (res.status === "accepted" || res.status === "duplicate")) {
        onOpenChange(false);
      }
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to submit hardware report"));
    } finally {
      if (mountedRef.current) setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
        <DialogHeader className="shrink-0 border-b px-5 py-4 pr-11">
          <DialogTitle className="flex items-center gap-2 text-sm">
            <BarChart3 className="size-4 text-primary" />
            {title}
          </DialogTitle>
          <DialogDescription className="text-xs">{description}</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {loading ? (
            showSkeleton ? (
              <SkeletonRegion
                label="Preparing anonymous compatibility report..."
                className="space-y-4"
              >
                <div className="flex flex-wrap items-center gap-1.5 rounded-lg border bg-muted/25 px-3 py-2">
                  <Skeleton className="h-5 w-20 rounded-full" />
                  <Skeleton className="h-5 w-28 rounded-full" />
                  <Skeleton className="h-5 w-24 rounded-full" />
                </div>
                <div className="space-y-1.5 rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-3 py-2.5">
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-3.5 w-full" />
                  <Skeleton className="h-3.5 w-4/5" />
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Skeleton className="h-4 w-32" />
                    <Skeleton className="h-7 w-24 rounded-lg" />
                  </div>
                  <Skeleton className="h-60 w-full rounded-lg" />
                </div>
                <div className="rounded-lg border bg-muted/15 p-3">
                  <Field orientation="horizontal" className="items-center justify-between gap-3">
                    <FieldContent>
                      <Skeleton className="h-4 w-56" />
                      <Skeleton className="mt-1 h-3.5 w-full" />
                      <Skeleton className="h-3.5 w-3/4" />
                    </FieldContent>
                    <Skeleton className="h-[18px] w-8 shrink-0 rounded-full" />
                  </Field>
                </div>
              </SkeletonRegion>
            ) : (
              <div className="min-h-[400px]" aria-hidden="true" />
            )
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
                  <Alert variant="success" className="text-xs">
                    <Check className="size-4" />
                    <AlertTitle className="text-xs text-foreground">
                      Report already submitted
                    </AlertTitle>
                    <AlertDescription className="text-[11px] text-muted-foreground">
                      {preview.report_id
                        ? `Report ID: ${preview.report_id}`
                        : "Deduplicated on server"}
                      {preview.submitted_at
                        ? ` · ${new Date(preview.submitted_at).toLocaleString()}`
                        : ""}
                    </AlertDescription>
                  </Alert>
                )}

                <div className="flex flex-wrap items-center gap-1.5 rounded-lg border bg-muted/25 px-3 py-2 text-[11px]">
                  {renderSummaryBadges(payload)}
                </div>

                <Alert variant="success" className="border-emerald-500/25 bg-emerald-500/5 text-xs">
                  <ShieldCheck className="size-4" />
                  <AlertTitle className="text-xs text-foreground">
                    Strict anonymous metrics only
                  </AlertTitle>
                  <AlertDescription className="text-[11px] leading-snug text-muted-foreground">
                    {privacyDescription} Destination:{" "}
                    <span className="font-mono">{preview.api_url}</span>
                  </AlertDescription>
                </Alert>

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
                  <CodeBlock size="sm" className="border-border/60 bg-zinc-950 text-zinc-300">
                    <CodeBlockContent className="max-h-60 text-[11px]">
                      {payloadJson}
                    </CodeBlockContent>
                  </CodeBlock>
                </div>

                {!autoShareEnabled && !alreadySubmitted && (
                  <div className="rounded-lg border bg-muted/15 p-3">
                    <Field orientation="horizontal" className="items-center justify-between gap-3">
                      <FieldContent>
                        <FieldLabel htmlFor={autoShareSwitchId} className="text-xs font-medium">
                          Also share future finished runs automatically
                        </FieldLabel>
                        <FieldDescription className="text-[11px]">
                          You can turn this off at any time in Settings → Privacy.
                        </FieldDescription>
                      </FieldContent>
                      <Switch
                        id={autoShareSwitchId}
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
