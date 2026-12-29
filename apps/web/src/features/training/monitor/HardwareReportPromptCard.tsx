import { BarChart3 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { api, type TrainingJob } from "@/lib/api";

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

interface HardwareReportPromptCardProps {
  job: TrainingJob;
  onReviewAndShare: () => void;
  onAlwaysShareComplete: (updatedJob: TrainingJob | null) => void;
  onDismiss: () => void;
}

export function HardwareReportPromptCard({
  job,
  onReviewAndShare,
  onAlwaysShareComplete,
  onDismiss,
}: HardwareReportPromptCardProps) {
  const [enabling, setEnabling] = useState(false);
  const mountedRef = useRef(true);
  const enablingRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleAlwaysShare = async () => {
    if (enablingRef.current) return;
    enablingRef.current = true;
    setEnabling(true);
    try {
      await api.updateAppSettings({
        clear_hf_token: false,
        hardware_reports_enabled: true,
      });
      const res = await api.submitTrainingHardwareReport(job.id);
      if (res.status === "accepted") {
        toast.success("Auto-sharing enabled and anonymous report submitted");
      } else if (res.status === "duplicate") {
        toast.info("Auto-sharing enabled (this run was already reported)");
      } else {
        toast.info("Auto-sharing enabled for future eligible runs");
      }
      const fresh = await api.getTrainingJob(job.id).catch(() => null);
      if (mountedRef.current) {
        onAlwaysShareComplete(fresh);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to enable hardware reporting");
    } finally {
      enablingRef.current = false;
      if (mountedRef.current) {
        setEnabling(false);
      }
    }
  };

  return (
    <Card size="sm" className="border-primary/25 bg-primary/5">
      <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-2.5">
          <BarChart3 className="mt-0.5 size-4 shrink-0 text-primary" />
          <div className="space-y-0.5">
            <div className="text-xs font-medium text-foreground">
              Help improve the LoRA Studio compatibility matrix?
            </div>
            <p className="text-[11px] leading-snug text-muted-foreground">
              Share anonymous hardware &amp; performance metrics from this run (no paths, prompts,
              or dataset info).
            </p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <Button type="button" size="sm" variant="default" onClick={onReviewAndShare}>
            Review &amp; Share
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={enabling}
            onClick={() => void handleAlwaysShare()}
          >
            {enabling && <Spinner className="size-3.5" />}
            Always Share
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={onDismiss}>
            Don&apos;t ask again
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
