import { useEffect, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { SettingsScope } from "@/features/settings/SettingsModal";
import {
  type TrainingQuickFix,
  TrainingTroubleshootingCard,
} from "@/features/training/TrainingTroubleshootingCard";
import { YamlCodeBlock } from "@/features/training/YamlCodeBlock";
import { api, type TrainingJob } from "@/lib/api";
import { readStoredBoolean, UI_STORAGE_KEYS, writeStoredBoolean } from "@/lib/ui-state";
import { HardwareReportDialog } from "./monitor/HardwareReportDialog";
import {
  HardwareReportPromptCard,
  isJobLikelyReportEligible,
} from "./monitor/HardwareReportPromptCard";
import { TrainingCheckpointsCard } from "./monitor/TrainingCheckpointsCard";
import { TrainingComparisonCard } from "./monitor/TrainingComparisonCard";
import { TrainingConsoleCard } from "./monitor/TrainingConsoleCard";
import { TrainingMonitorHeaderCard } from "./monitor/TrainingMonitorHeaderCard";
import { deriveMonitorViewState } from "./monitor/trainingMonitorHelpers";
import { TrainingSampleGalleryCard } from "./monitor/TrainingSampleGalleryCard";
import { TrainingTelemetryCard } from "./monitor/TrainingTelemetryCard";
import { useTrainingJobStream } from "./monitor/useTrainingJobStream";

interface TrainingMonitorProps {
  job: TrainingJob;
  onJobUpdated: (job: TrainingJob) => void;
  onEditConfig?: (job: TrainingJob) => void;
  onApplyQuickFix?: (job: TrainingJob, fix: TrainingQuickFix) => void;
  onOpenSettings?: (scope: SettingsScope) => void;
  onRequestDelete?: (job: TrainingJob) => void;
}

export function TrainingMonitor({
  job,
  onJobUpdated,
  onEditConfig,
  onApplyQuickFix,
  onOpenSettings,
  onRequestDelete,
}: TrainingMonitorProps) {
  const { liveJob, setLiveJob, logs, stopping, resuming, handleStop, handleResume } =
    useTrainingJobStream(job, onJobUpdated);
  const handleLocalJobUpdated = (fresh: TrainingJob) => {
    setLiveJob(fresh);
    onJobUpdated(fresh);
  };
  const [yamlOpen, setYamlOpen] = useState(false);
  const [hwReportDialogOpen, setHwReportDialogOpen] = useState(false);
  const [hwAutoShareEnabled, setHwAutoShareEnabled] = useState<boolean | null>(null);
  const [promptDismissed, setPromptDismissed] = useState<boolean>(() =>
    readStoredBoolean(UI_STORAGE_KEYS.hardwareReportPromptDismissed, false),
  );

  useEffect(() => {
    let active = true;
    void api
      .getAppSettings()
      .then((res) => {
        if (active) setHwAutoShareEnabled(Boolean(res.hardware_reports_enabled));
      })
      .catch(() => {
        if (active) setHwAutoShareEnabled(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const viewState = deriveMonitorViewState(liveJob);
  const reportAlreadyShared =
    liveJob.hw_report_status === "submitted" || liveJob.hw_report_status === "duplicate";
  const showHwReportPrompt =
    !viewState.isRunning &&
    hwAutoShareEnabled === false &&
    !promptDismissed &&
    !reportAlreadyShared &&
    isJobLikelyReportEligible(liveJob);

  return (
    <div className="space-y-5">
      <TrainingMonitorHeaderCard
        job={liveJob}
        statusBadgeLabel={viewState.statusBadgeLabel}
        isRunning={viewState.isRunning}
        canResume={viewState.canResume}
        stopping={stopping}
        resuming={resuming}
        onResume={() => void handleResume()}
        onStop={() => void handleStop()}
        onOpenYaml={() => setYamlOpen(true)}
        onShareReport={() => setHwReportDialogOpen(true)}
        onEditConfig={onEditConfig}
        onRequestDelete={onRequestDelete}
      />

      {showHwReportPrompt && (
        <HardwareReportPromptCard
          job={liveJob}
          onReviewAndShare={() => setHwReportDialogOpen(true)}
          onAlwaysShareComplete={(fresh) => {
            setHwAutoShareEnabled(true);
            if (fresh) handleLocalJobUpdated(fresh);
          }}
          onDismiss={() => {
            writeStoredBoolean(UI_STORAGE_KEYS.hardwareReportPromptDismissed, true);
            setPromptDismissed(true);
          }}
        />
      )}

      {liveJob.diagnosis ? (
        <TrainingTroubleshootingCard
          job={liveJob}
          diagnosis={liveJob.diagnosis}
          logs={logs}
          onRetry={viewState.canResume ? () => void handleResume() : undefined}
          onOpenSettings={onOpenSettings}
          onApplyQuickFix={onApplyQuickFix}
        />
      ) : (
        liveJob.error_message && (
          <Alert variant="destructive">
            <AlertDescription className="text-xs">{liveJob.error_message}</AlertDescription>
          </Alert>
        )
      )}

      <TrainingTelemetryCard job={liveJob} viewState={viewState} />

      <TrainingComparisonCard job={liveJob} />

      <TrainingCheckpointsCard
        jobId={liveJob.id}
        jobName={liveJob.name}
        checkpoints={liveJob.checkpoints ?? []}
      />

      {((liveJob.samples?.length ?? 0) > 0 ||
        liveJob.config.preview_mode === "during" ||
        viewState.isRunning) && (
        <TrainingSampleGalleryCard
          samples={liveJob.samples ?? []}
          sampleEvery={liveJob.config.sample_every ?? 250}
          previewMode={liveJob.config.preview_mode}
        />
      )}

      <TrainingConsoleCard
        jobId={liveJob.id}
        jobName={liveJob.name}
        status={liveJob.status}
        hasLog={Boolean(liveJob.has_log)}
        logs={logs}
      />

      {/* YAML Modal */}
      <Dialog open={yamlOpen} onOpenChange={setYamlOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Generated Training Config</DialogTitle>
            <DialogDescription>Saved to {liveJob.work_dir}</DialogDescription>
          </DialogHeader>
          <YamlCodeBlock value={liveJob.yaml_config} className="max-h-[65vh]" />
        </DialogContent>
      </Dialog>

      <HardwareReportDialog
        open={hwReportDialogOpen}
        onOpenChange={setHwReportDialogOpen}
        job={liveJob}
        autoShareEnabled={Boolean(hwAutoShareEnabled)}
        onJobUpdated={handleLocalJobUpdated}
        onAutoShareEnabled={() => setHwAutoShareEnabled(true)}
      />
    </div>
  );
}
