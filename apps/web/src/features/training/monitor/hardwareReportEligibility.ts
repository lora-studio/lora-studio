import type { TrainingJob } from "@/lib/api";

const NON_HARDWARE_DIAGNOSIS_CODES = new Set([
  "hf_gated_repo",
  "hf_rate_limit",
  "disk_full",
  "engine_not_ready",
  "network_error",
  "dataset_error",
  "interrupted",
]);

export function isJobLikelyReportEligible(job: TrainingJob): boolean {
  if (job.status !== "completed" && job.status !== "stopped" && job.status !== "failed") {
    return false;
  }
  if (job.config.dry_run) return false;
  if (job.base_model.toLowerCase() === "custom") return false;
  const totalSteps = job.total_steps || job.config.steps;
  if (totalSteps < 10 || totalSteps > 100_000) return false;
  if (job.status === "completed") {
    return job.current_step >= Math.min(20, totalSteps);
  }
  if (job.status === "stopped") {
    return job.current_step >= 20;
  }
  if (job.diagnosis && NON_HARDWARE_DIAGNOSIS_CODES.has(job.diagnosis.code)) {
    return false;
  }
  return true;
}
