import { CACHE_KEYS, invalidateCache } from "./query-cache";

export const ACTIVE_JOBS_CHANGED_EVENT = "lora-studio:active-jobs-changed";
export const PROJECT_SUMMARY_CHANGED_EVENT = "lora-studio:project-summary-changed";
export const MODEL_CATALOG_CHANGED_EVENT = "lora-studio:model-catalog-changed";

export interface ProjectSummaryChangedDetail {
  projectId?: string;
}

export function notifyActiveJobsChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(ACTIVE_JOBS_CHANGED_EVENT));
}

export function notifyProjectSummaryChanged(projectId?: string): void {
  invalidateCache(CACHE_KEYS.datasets);
  if (projectId) {
    invalidateCache(CACHE_KEYS.projectExportJobs(projectId));
  } else {
    invalidateCache(CACHE_KEYS.projectExportJobsPrefix);
  }
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<ProjectSummaryChangedDetail>(PROJECT_SUMMARY_CHANGED_EVENT, {
      detail: { projectId },
    }),
  );
}

export function notifyModelCatalogChanged(): void {
  invalidateCache(CACHE_KEYS.trainingPresets);
  invalidateCache(CACHE_KEYS.hardwareCapabilities);
  invalidateCache(CACHE_KEYS.catalogStatus);
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(MODEL_CATALOG_CHANGED_EVENT));
}
