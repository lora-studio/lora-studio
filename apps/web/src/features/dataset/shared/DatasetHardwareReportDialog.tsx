import { HardwareReportDialogBase } from "@/components/system/HardwareReportDialogBase";
import { Badge } from "@/components/ui/badge";
import { api } from "@/lib/api";
import { formatGb } from "@/lib/format";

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
  return (
    <HardwareReportDialogBase
      open={open}
      onOpenChange={onOpenChange}
      title="Share Dataset Studio Hardware Report"
      description="Review the exact anonymous JSON payload before sending it to the community compatibility matrix."
      privacyDescription="No paths, usernames, hostnames, dataset names, trigger words, captions, tokens, or logs are included."
      autoShareSwitchId="ds-hw-report-auto-opt-in"
      acceptedToastFallback="Anonymous dataset hardware report submitted"
      loadPreview={async () => {
        const [preview, settings] = await Promise.all([
          api.previewDatasetHardwareReport(runId),
          api.getAppSettings().catch(() => null),
        ]);
        return {
          preview,
          autoShareEnabled: Boolean(settings?.hardware_reports_enabled),
        };
      }}
      isAlreadySubmitted={(preview) => Boolean(preview.already_submitted)}
      renderSummaryBadges={(payload) => (
        <>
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
            {payload.result.items_processed}/{payload.result.items_total} items
          </Badge>
          {payload.result.peak_vram_mb ? (
            <Badge variant="outline" className="h-5 px-1.5 text-[10px] tabular-nums">
              Peak {formatGb(payload.result.peak_vram_mb, 1)}
            </Badge>
          ) : null}
          {payload.result.avg_items_per_sec ? (
            <Badge variant="outline" className="h-5 px-1.5 text-[10px] tabular-nums">
              {payload.result.avg_items_per_sec.toFixed(2)} items/s
            </Badge>
          ) : null}
        </>
      )}
      submitReport={() => api.submitDatasetHardwareReport(runId)}
      onAfterSubmit={() => api.previewDatasetHardwareReport(runId)}
    />
  );
}
