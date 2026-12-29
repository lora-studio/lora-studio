import { HardwareReportDialogBase } from "@/components/system/HardwareReportDialogBase";
import { Badge } from "@/components/ui/badge";
import { api, type TrainingJob } from "@/lib/api";
import { formatGb } from "@/lib/format";

interface HardwareReportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  job: TrainingJob;
  autoShareEnabled: boolean;
  onJobUpdated: (job: TrainingJob) => void;
  onAutoShareEnabled: () => void;
}

export function HardwareReportDialog(props: HardwareReportDialogProps) {
  if (!props.open) return null;
  return <HardwareReportDialogContent key={props.job.id} {...props} />;
}

function HardwareReportDialogContent({
  open,
  onOpenChange,
  job,
  autoShareEnabled,
  onJobUpdated,
  onAutoShareEnabled,
}: HardwareReportDialogProps) {
  return (
    <HardwareReportDialogBase
      open={open}
      onOpenChange={onOpenChange}
      title="Share Anonymous Hardware Report"
      description="Review the exact JSON payload before sending it to the community compatibility matrix."
      privacyDescription="No paths, usernames, hostnames, dataset/job names, trigger words, prompts, tokens, or logs are included."
      autoShareSwitchId="hw-report-auto-opt-in"
      acceptedToastFallback="Anonymous hardware report submitted"
      loadPreview={async () => ({
        preview: await api.previewTrainingHardwareReport(job.id),
        autoShareEnabled,
      })}
      isAlreadySubmitted={(preview) =>
        Boolean(
          preview.already_submitted ||
          job.hw_report_status === "submitted" ||
          job.hw_report_status === "duplicate",
        )
      }
      renderSummaryBadges={(payload) => (
        <>
          <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
            {payload.model_id}
          </Badge>
          <Badge variant="outline" className="h-5 px-1.5 text-[10px]">
            {payload.hardware.gpu_name_raw}
          </Badge>
          <Badge variant="outline" className="h-5 px-1.5 text-[10px] tabular-nums">
            {formatGb(payload.hardware.vram_total_mb, 1)} VRAM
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
            {payload.result.steps_completed}/{payload.result.steps_total} steps
          </Badge>
          {payload.result.peak_vram_mb ? (
            <Badge variant="outline" className="h-5 px-1.5 text-[10px] tabular-nums">
              Peak {formatGb(payload.result.peak_vram_mb, 1)}
            </Badge>
          ) : null}
          {payload.result.avg_steps_per_sec ? (
            <Badge variant="outline" className="h-5 px-1.5 text-[10px] tabular-nums">
              {payload.result.avg_steps_per_sec.toFixed(2)} it/s
            </Badge>
          ) : null}
        </>
      )}
      submitReport={() => api.submitTrainingHardwareReport(job.id)}
      onAutoShareEnabled={onAutoShareEnabled}
      onAfterSubmit={async () => {
        const fresh = await api.getTrainingJob(job.id).catch(() => null);
        if (fresh) onJobUpdated(fresh);
        return api.previewTrainingHardwareReport(job.id);
      }}
    />
  );
}
