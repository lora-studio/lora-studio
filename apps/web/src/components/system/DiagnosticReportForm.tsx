import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  FileArchive,
  ShieldCheck,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { SkeletonRegion } from "@/components/SkeletonRegion";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CodeBlock, CodeBlockContent } from "@/components/ui/code-block";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";
import { useDelayedPending } from "@/hooks/useDelayedPending";
import { api, type DiagnosticReportResponse } from "@/lib/api";
import { fetchWithCache, getCachedValue } from "@/lib/app/query-cache";
import { formatFileSize } from "@/lib/format";
import { openExternalUrl } from "@/lib/runtime/external-links";
import { getErrorMessage } from "@/lib/utils";
import {
  DIAGNOSTIC_REPORT_STALE_MS,
  type DiagnosticReportFormOptions,
  getDiagnosticReportCacheKey,
} from "./diagnostic-report-cache";

export type { DiagnosticReportFormOptions };

export function useDiagnosticReport({
  jobId,
  datasetRunId,
  initialTitle,
  initialDescription,
}: DiagnosticReportFormOptions) {
  const idPrefix = useId();
  const initialCacheKey = getDiagnosticReportCacheKey({
    jobId,
    datasetRunId,
    includeJobLogs: true,
    initialTitle,
    initialDescription,
  });
  const initialCached = getCachedValue<DiagnosticReportResponse>(initialCacheKey);
  const [report, setReport] = useState<DiagnosticReportResponse | null>(initialCached ?? null);
  const [loading, setLoading] = useState(() => !initialCached);
  const showSkeleton = useDelayedPending(loading && !report);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState(() => initialTitle ?? initialCached?.suggested_title ?? "");
  const [description, setDescription] = useState(initialDescription ?? "");
  const [includeJobLogs, setIncludeJobLogs] = useState(true);
  const [downloadZipWithIssue, setDownloadZipWithIssue] = useState(() =>
    Boolean(jobId || datasetRunId || initialCached?.url_logs_truncated),
  );
  const zipTouchedRef = useRef(false);
  const handleSetDownloadZipWithIssue = (next: boolean) => {
    zipTouchedRef.current = true;
    setDownloadZipWithIssue(next);
  };
  const [showPreview, setShowPreview] = useState(false);
  const { copied, copy } = useCopyToClipboard({
    resetMs: 2000,
    successMessage: "Sanitized diagnostic report copied to clipboard",
  });
  const [downloading, setDownloading] = useState(false);
  const [openingIssue, setOpeningIssue] = useState(false);

  useEffect(() => {
    let active = true;
    const cacheKey = getDiagnosticReportCacheKey({
      jobId,
      datasetRunId,
      includeJobLogs,
      initialTitle,
      initialDescription,
    });
    void fetchWithCache(
      cacheKey,
      () =>
        api.generateDiagnosticReport({
          job_id: jobId ?? null,
          dataset_run_id: datasetRunId ?? null,
          title: initialTitle || null,
          description: initialDescription || null,
          include_job_logs: includeJobLogs,
          include_dataset_logs: includeJobLogs,
        }),
      { staleMs: DIAGNOSTIC_REPORT_STALE_MS },
    )
      .then((res) => {
        if (!active) return;
        setReport(res);
        setTitle((prev) => (prev.trim() ? prev : res.suggested_title));
        if (res.url_logs_truncated && !zipTouchedRef.current) {
          setDownloadZipWithIssue(true);
        }
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(getErrorMessage(err, "Failed to collect diagnostics"));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [datasetRunId, includeJobLogs, initialDescription, initialTitle, jobId]);

  const buildRequest = () => ({
    job_id: jobId ?? report?.included_job_id ?? null,
    dataset_run_id: datasetRunId ?? report?.included_dataset_run_id ?? null,
    title: title.trim() || null,
    description: description.trim() || null,
    include_job_logs: includeJobLogs,
    include_dataset_logs: includeJobLogs,
  });

  const handleCopyMarkdown = async () => {
    try {
      const fresh = await api.generateDiagnosticReport(buildRequest());
      setReport(fresh);
      await copy(fresh.summary_markdown);
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to copy diagnostic report"));
    }
  };

  const handleDownloadBundle = async () => {
    setDownloading(true);
    try {
      const { filename, size } = await api.downloadDiagnosticBundle(buildRequest());
      toast.success(`Saved ${filename} (${formatFileSize(size)})`);
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to export diagnostic bundle"));
    } finally {
      setDownloading(false);
    }
  };

  const handleOpenGitHubIssue = async () => {
    setOpeningIssue(true);
    try {
      const req = buildRequest();
      const fresh = await api.generateDiagnosticReport(req);
      setReport(fresh);

      let savedZipName: string | null = null;
      if (downloadZipWithIssue) {
        const result = await api.downloadDiagnosticBundle(req);
        savedZipName = result.filename;
      }

      await openExternalUrl(fresh.github_issue_url);
      if (savedZipName) {
        toast.success("Opened pre-filled GitHub Issue", {
          description: `Saved ${savedZipName} — drag and drop it into the issue for full logs.`,
        });
      } else if (fresh.url_logs_truncated) {
        toast.info("Opened pre-filled GitHub Issue", {
          description: "Logs were trimmed to fit URL limits. Download the .zip bundle if needed.",
        });
      } else {
        toast.success("Opened pre-filled GitHub Issue in your browser");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to open GitHub Issue");
    } finally {
      setOpeningIssue(false);
    }
  };

  return {
    ids: {
      title: `${idPrefix}-title`,
      description: `${idPrefix}-description`,
      includeLogs: `${idPrefix}-include-logs`,
      downloadZip: `${idPrefix}-download-zip`,
    },
    report,
    loading,
    showSkeleton,
    error,
    title,
    setTitle,
    description,
    setDescription,
    includeJobLogs,
    setIncludeJobLogs,
    downloadZipWithIssue,
    setDownloadZipWithIssue: handleSetDownloadZipWithIssue,
    showPreview,
    setShowPreview,
    copied,
    downloading,
    openingIssue,
    handleCopyMarkdown,
    handleDownloadBundle,
    handleOpenGitHubIssue,
  };
}

export type DiagnosticReportState = ReturnType<typeof useDiagnosticReport>;

export function DiagnosticReportBody({ state }: { state: DiagnosticReportState }) {
  const {
    ids,
    report,
    loading,
    showSkeleton,
    error,
    title,
    setTitle,
    description,
    setDescription,
    includeJobLogs,
    setIncludeJobLogs,
    downloadZipWithIssue,
    setDownloadZipWithIssue,
    showPreview,
    setShowPreview,
  } = state;

  if (loading && !report) {
    if (!showSkeleton) {
      return <div className="min-h-[420px]" aria-hidden="true" />;
    }
    return (
      <SkeletonRegion label="Collecting sanitized system diagnostics...">
        <FieldGroup className="gap-4">
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg border bg-muted/25 px-3 py-2">
            <Skeleton className="h-5 w-14 rounded-full" />
            <Skeleton className="h-5 w-24 rounded-full" />
            <Skeleton className="h-4 w-48" />
          </div>
          <div className="space-y-1.5 rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-3 py-2.5">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-3.5 w-full" />
          </div>
          <Field>
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-8 w-full rounded-lg" />
          </Field>
          <Field>
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-[74px] w-full rounded-lg" />
          </Field>
          <div className="space-y-2.5 rounded-lg border bg-muted/15 p-3">
            <Field orientation="horizontal" className="items-center justify-between gap-3">
              <FieldContent>
                <Skeleton className="h-4 w-48" />
                <Skeleton className="mt-1 h-3.5 w-11/12" />
              </FieldContent>
              <Skeleton className="h-4 w-7 shrink-0 rounded-full" />
            </Field>
            <Field orientation="horizontal" className="items-center justify-between gap-3">
              <FieldContent>
                <Skeleton className="h-4 w-56" />
                <Skeleton className="mt-1 h-3.5 w-4/5" />
              </FieldContent>
              <Skeleton className="h-4 w-7 shrink-0 rounded-full" />
            </Field>
          </div>
          <div className="flex items-center justify-between rounded-lg border bg-muted/10 px-3 py-2">
            <Skeleton className="h-4 w-56" />
            <Skeleton className="size-3.5 rounded-sm" />
          </div>
        </FieldGroup>
      </SkeletonRegion>
    );
  }

  if (error && !report) {
    return (
      <Alert variant="destructive">
        <AlertDescription className="text-xs">{error}</AlertDescription>
      </Alert>
    );
  }

  if (!report) return null;

  return (
    <FieldGroup className="gap-4">
      {error && (
        <Alert variant="destructive">
          <AlertDescription className="text-xs">{error}</AlertDescription>
        </Alert>
      )}
      {/* Auto-detected environment summary */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-lg border bg-muted/25 px-3 py-2 text-[11px]">
        <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
          v{report.app_version}
        </Badge>
        <Badge variant="outline" className="h-5 px-1.5 text-[10px]">
          {report.os_label}
        </Badge>
        <span className="truncate text-muted-foreground" title={report.gpu_label}>
          {report.gpu_label}
        </span>
      </div>

      {/* Privacy guarantee */}
      <Alert variant="success" className="border-emerald-500/25 bg-emerald-500/5 text-xs">
        <ShieldCheck className="size-4" />
        <AlertTitle className="text-xs text-foreground">
          Nothing is sent automatically — you review everything before posting
        </AlertTitle>
        <AlertDescription className="text-[11px] leading-snug text-muted-foreground">
          Automatically scrubbed: {(report.redacted_items ?? []).join(" · ")}.
        </AlertDescription>
      </Alert>

      <Field>
        <FieldLabel htmlFor={ids.title} className="text-xs">
          Issue Title
        </FieldLabel>
        <Input
          id={ids.title}
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="bug: short description of the problem"
          className="text-xs"
        />
      </Field>

      <Field>
        <FieldLabel htmlFor={ids.description} className="text-xs">
          What happened? (optional)
        </FieldLabel>
        <Textarea
          id={ids.description}
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Briefly describe what you clicked or expected to happen..."
          className="text-xs"
        />
      </Field>

      <div className="space-y-2.5 rounded-lg border bg-muted/15 p-3">
        <Field orientation="horizontal" className="items-center justify-between gap-3">
          <FieldContent>
            <FieldLabel htmlFor={ids.includeLogs} className="text-xs font-medium">
              Include sanitized task / training logs
            </FieldLabel>
            <FieldDescription className="text-[11px]">
              {report.included_dataset_run_id && !report.included_job_id
                ? `Attached Dataset Studio task: ${report.included_dataset_task ?? "worker"} (${report.included_dataset_run_id})`
                : report.included_job_name
                  ? `Attached run: "${report.included_job_name}" (${report.included_job_id})`
                  : "Includes recent failed/latest training and Dataset Studio logs when available."}
            </FieldDescription>
          </FieldContent>
          <Switch
            id={ids.includeLogs}
            size="sm"
            checked={includeJobLogs}
            onCheckedChange={setIncludeJobLogs}
          />
        </Field>

        <Field orientation="horizontal" className="items-center justify-between gap-3">
          <FieldContent>
            <FieldLabel htmlFor={ids.downloadZip} className="text-xs font-medium">
              Also save full .zip bundle when opening GitHub
            </FieldLabel>
            <FieldDescription className="text-[11px]">
              Helpful when logs are long — drag and drop the saved .zip directly onto the GitHub
              issue form.
            </FieldDescription>
          </FieldContent>
          <Switch
            id={ids.downloadZip}
            size="sm"
            checked={downloadZipWithIssue}
            onCheckedChange={setDownloadZipWithIssue}
          />
        </Field>
      </div>

      {/* Collapsible preview */}
      <Collapsible
        open={showPreview}
        onOpenChange={setShowPreview}
        className="min-w-0 overflow-hidden rounded-lg border bg-muted/10"
      >
        <CollapsibleTrigger className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-xs font-medium text-muted-foreground hover:text-foreground">
          <span className="flex items-center gap-1.5">
            <FileArchive className="size-3.5" />
            Inspect sanitized report &amp; bundle contents ({
              (report.bundle_files ?? []).length
            }{" "}
            files)
          </span>
          {showPreview ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
        </CollapsibleTrigger>

        <CollapsibleContent className="min-w-0 space-y-2 border-t px-3 py-2.5">
          <div className="flex flex-wrap gap-1">
            {(report.bundle_files ?? []).map((fname) => (
              <Badge key={fname} variant="outline" className="h-5 px-1.5 font-mono text-[10px]">
                {fname}
              </Badge>
            ))}
          </div>
          <CodeBlock size="sm" className="border-border/60 bg-zinc-950 text-zinc-300">
            <CodeBlockContent className="max-h-48 text-[11px]" wrap>
              {report.summary_markdown}
            </CodeBlockContent>
          </CodeBlock>
        </CollapsibleContent>
      </Collapsible>
    </FieldGroup>
  );
}

export function DiagnosticReportActions({
  state,
  className,
}: {
  state: DiagnosticReportState;
  className?: string;
}) {
  const {
    report,
    loading,
    error,
    copied,
    downloading,
    openingIssue,
    handleCopyMarkdown,
    handleDownloadBundle,
    handleOpenGitHubIssue,
  } = state;
  const unavailable = (loading && !report) || Boolean(error && !report);

  return (
    <div className={className ?? "flex w-full flex-wrap items-center justify-between gap-2"}>
      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={unavailable}
          onClick={() => void handleCopyMarkdown()}
        >
          {copied ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5" />}
          {copied ? "Copied" : "Copy Markdown"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={unavailable || downloading}
          onClick={() => void handleDownloadBundle()}
        >
          {downloading ? <Spinner className="size-3.5" /> : <Download className="size-3.5" />}
          Download .zip
        </Button>
      </div>

      <Button
        type="button"
        size="sm"
        disabled={unavailable || openingIssue}
        onClick={() => void handleOpenGitHubIssue()}
      >
        {openingIssue ? <Spinner className="size-3.5" /> : <ExternalLink className="size-3.5" />}
        Open GitHub Issue
      </Button>
    </div>
  );
}

export function DiagnosticReportPanel(props: DiagnosticReportFormOptions) {
  const state = useDiagnosticReport(props);

  return (
    <div className="space-y-4">
      <DiagnosticReportBody state={state} />
      <div className="border-t pt-3">
        <DiagnosticReportActions state={state} />
      </div>
    </div>
  );
}
