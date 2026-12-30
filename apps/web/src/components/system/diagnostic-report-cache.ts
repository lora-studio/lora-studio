import { api } from "@/lib/api";
import { CACHE_KEYS, fetchWithCache } from "@/lib/app/query-cache";

export const DIAGNOSTIC_REPORT_STALE_MS = 15_000;

export interface DiagnosticReportFormOptions {
  jobId?: string | null;
  datasetRunId?: string | null;
  initialTitle?: string;
  initialDescription?: string;
}

export function getDiagnosticReportCacheKey(
  options?: DiagnosticReportFormOptions & { includeJobLogs?: boolean },
): string {
  const jobId = options?.jobId ?? null;
  const datasetRunId = options?.datasetRunId ?? null;
  const initialTitle = options?.initialTitle ?? "";
  const initialDescription = options?.initialDescription ?? "";
  const includeJobLogs = options?.includeJobLogs ?? true;

  if (!jobId && !datasetRunId && !initialTitle && !initialDescription) {
    return CACHE_KEYS.diagnosticReport(includeJobLogs ? "default:logs" : "default:no-logs");
  }

  return CACHE_KEYS.diagnosticReport(
    JSON.stringify([jobId, datasetRunId, includeJobLogs, initialTitle, initialDescription]),
  );
}

export function prefetchDefaultDiagnosticReport(): void {
  void fetchWithCache(
    getDiagnosticReportCacheKey(),
    () =>
      api.generateDiagnosticReport({
        job_id: null,
        dataset_run_id: null,
        title: null,
        description: null,
        include_job_logs: true,
        include_dataset_logs: true,
      }),
    { staleMs: DIAGNOSTIC_REPORT_STALE_MS },
  ).catch(() => {});
}
