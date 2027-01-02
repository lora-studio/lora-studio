import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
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
