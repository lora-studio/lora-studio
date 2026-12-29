import { lazy, Suspense, useState } from "react";
import type { WorkerDiagnosticReportRequest } from "@/features/dataset/shared/WorkerModalShared";
import type { SettingsScope } from "@/features/settings/SettingsModal";
import type { DatasetAnalyticsResponse, DatasetItem, DatasetSummary } from "@/lib/api";

const AutoCropModal = lazy(() =>
  import("@/features/dataset/autocrop/AutoCropModal").then((m) => ({ default: m.AutoCropModal })),
);
const AutotagModal = lazy(() =>
  import("@/features/dataset/autotag/AutotagModal").then((m) => ({ default: m.AutotagModal })),
);
const DuplicatesModal = lazy(() =>
  import("@/features/dataset/studio/DuplicatesModal").then((m) => ({ default: m.DuplicatesModal })),
);
const ExportDatasetModal = lazy(() =>
  import("@/features/dataset/export/ExportDatasetModal").then((m) => ({
    default: m.ExportDatasetModal,
  })),
);
const UpscaleModal = lazy(() =>
  import("@/features/dataset/upscale/UpscaleModal").then((m) => ({ default: m.UpscaleModal })),
);
const VideoSceneSplitModal = lazy(() =>
  import("@/features/dataset/video/VideoSceneSplitModal").then((m) => ({
    default: m.VideoSceneSplitModal,
  })),
);
const VideoResampleFpsModal = lazy(() =>
  import("@/features/dataset/video/VideoResampleFpsModal").then((m) => ({
    default: m.VideoResampleFpsModal,
  })),
);
const VideoCaptionModal = lazy(() =>
  import("@/features/dataset/video/VideoCaptionModal").then((m) => ({
    default: m.VideoCaptionModal,
  })),
);
const DiagnosticReportDialog = lazy(() =>
  import("@/components/system/DiagnosticReportDialog").then((m) => ({
    default: m.DiagnosticReportDialog,
  })),
);
const DatasetHardwareReportDialog = lazy(() =>
  import("@/features/dataset/shared/DatasetHardwareReportDialog").then((m) => ({
    default: m.DatasetHardwareReportDialog,
  })),
);

interface DatasetModalsHostProps {
  dataset: DatasetSummary;
  items: DatasetItem[];
  detailItem?: DatasetItem | null;
  imageRevisions?: Record<string, number>;
  analytics: DatasetAnalyticsResponse | null;
  selectedIds: string[];
  exportOpen: boolean;
  duplicatesOpen: boolean;
  autotagOpen: boolean;
  autoCropOpen: boolean;
  upscaleOpen: boolean;
  videoSplitOpen: boolean;
  videoFpsOpen: boolean;
  videoCaptionOpen: boolean;
  autotagOverrideIds: string[] | null;
  autoCropOverrideIds: string[] | null;
  upscaleOverrideIds: string[] | null;
  videoSplitOverrideIds: string[] | null;
  videoFpsOverrideIds: string[] | null;
  videoCaptionOverrideIds: string[] | null;
  onCloseExport: () => void;
  onCloseDuplicates: () => void;
  onCloseAutotag: () => void;
  onCloseAutoCrop: () => void;
  onCloseUpscale: () => void;
  onCloseVideoSplit: () => void;
  onCloseVideoFps: () => void;
  onCloseVideoCaption: () => void;
  onOpenSettings?: (scope?: SettingsScope) => void;
  onItemUpdated: (item: DatasetItem) => void;
  onUpscaleItemUpdated: (item: DatasetItem) => void;
  onCompletedWithDatasets: () => void;
  onCompletedContentsOnly: () => void;
}

export function DatasetModalsHost({
  dataset,
  items,
  detailItem,
  imageRevisions,
  analytics,
  selectedIds,
  exportOpen,
  duplicatesOpen,
  autotagOpen,
  autoCropOpen,
  upscaleOpen,
  videoSplitOpen,
  videoFpsOpen,
  videoCaptionOpen,
  autotagOverrideIds,
  autoCropOverrideIds,
  upscaleOverrideIds,
  videoSplitOverrideIds,
  videoFpsOverrideIds,
  videoCaptionOverrideIds,
  onCloseExport,
  onCloseDuplicates,
  onCloseAutotag,
  onCloseAutoCrop,
  onCloseUpscale,
  onCloseVideoSplit,
  onCloseVideoFps,
  onCloseVideoCaption,
  onOpenSettings,
  onItemUpdated,
  onUpscaleItemUpdated,
  onCompletedWithDatasets,
  onCompletedContentsOnly,
}: DatasetModalsHostProps) {
  const [diagnosticRequest, setDiagnosticRequest] = useState<WorkerDiagnosticReportRequest | null>(
    null,
  );
  const [hwReportRunId, setHwReportRunId] = useState<string | null>(null);

  const handoff = (closeModal: () => void) => ({
    onOpenSettings: onOpenSettings
      ? (scope?: SettingsScope) => {
          closeModal();
          onOpenSettings(scope);
        }
      : undefined,
    onOpenDiagnosticReport: (req: WorkerDiagnosticReportRequest) => {
      closeModal();
      setDiagnosticRequest(req);
    },
    onOpenHardwareReport: (runId: string) => {
      closeModal();
      setHwReportRunId(runId);
    },
  });

  const singleUpscaleId =
    upscaleOverrideIds && upscaleOverrideIds.length === 1 ? upscaleOverrideIds[0] : null;
  const singleUpscaleItem = singleUpscaleId
    ? (items.find((it) => it.id === singleUpscaleId) ??
      (detailItem?.id === singleUpscaleId ? detailItem : null))
    : null;
  const sampleCompareItem =
    (selectedIds.length > 0 ? items.find((it) => it.id === selectedIds[0]) : undefined) ??
    items.find((it) => it.is_low_res && it.status !== "excluded") ??
    items[0] ??
    null;

  return (
    <Suspense fallback={null}>
      {exportOpen && (
        <ExportDatasetModal
          key={`export-${dataset.id}`}
          open={exportOpen}
          dataset={dataset}
          items={items}
          analytics={analytics}
          selectedIds={selectedIds}
          onClose={onCloseExport}
        />
      )}

      {duplicatesOpen && (
        <DuplicatesModal
          key={`dups-${dataset.id}`}
          open={duplicatesOpen}
          datasetId={dataset.id}
          onClose={onCloseDuplicates}
          onChanged={onCompletedWithDatasets}
        />
      )}

      {autoCropOpen && (
        <AutoCropModal
          key={`autocrop-${dataset.id}`}
          open={autoCropOpen}
          datasetId={dataset.id}
          items={items}
          selectedIds={autoCropOverrideIds ?? selectedIds}
          defaultOnlySelected={Boolean(autoCropOverrideIds && autoCropOverrideIds.length > 0)}
          onClose={onCloseAutoCrop}
          {...handoff(onCloseAutoCrop)}
          onItemUpdated={onItemUpdated}
          onCompleted={onCompletedContentsOnly}
        />
      )}

      {upscaleOpen && (
        <UpscaleModal
          key={`upscale-${dataset.id}-${singleUpscaleItem?.id ?? "batch"}`}
          open={upscaleOpen}
          datasetId={dataset.id}
          items={items}
          detailItem={detailItem}
          imageRevisions={imageRevisions}
          defaultThreshold={analytics?.resolution.low_res_threshold ?? 768}
          lowResCount={analytics?.resolution.low_res_count ?? 0}
          selectedIds={upscaleOverrideIds ?? selectedIds}
          defaultOnlySelected={Boolean(upscaleOverrideIds && upscaleOverrideIds.length > 0)}
          initialMode={singleUpscaleItem ? "compare" : "batch"}
          initialCompareItemId={singleUpscaleItem?.id ?? sampleCompareItem?.id ?? null}
          onClose={onCloseUpscale}
          {...handoff(onCloseUpscale)}
          onItemUpdated={onUpscaleItemUpdated}
          onCompleted={onCompletedWithDatasets}
        />
      )}

      {autotagOpen && (
        <AutotagModal
          key={`autotag-${dataset.id}`}
          open={autotagOpen}
          datasetId={dataset.id}
          items={items}
          defaultTriggerWord={dataset.trigger_word}
          selectedIds={autotagOverrideIds ?? selectedIds}
          defaultOnlySelected={Boolean(autotagOverrideIds && autotagOverrideIds.length > 0)}
          onClose={onCloseAutotag}
          {...handoff(onCloseAutotag)}
          onItemUpdated={onItemUpdated}
          onCompleted={onCompletedWithDatasets}
        />
      )}

      {dataset.modality === "video" && videoSplitOpen && (
        <VideoSceneSplitModal
          key={`vsplit-${dataset.id}`}
          open={videoSplitOpen}
          datasetId={dataset.id}
          items={items}
          selectedIds={videoSplitOverrideIds ?? selectedIds}
          defaultOnlySelected={Boolean(videoSplitOverrideIds && videoSplitOverrideIds.length > 0)}
          onClose={onCloseVideoSplit}
          onOpenDiagnosticReport={handoff(onCloseVideoSplit).onOpenDiagnosticReport}
          onOpenHardwareReport={handoff(onCloseVideoSplit).onOpenHardwareReport}
          onItemUpdated={onItemUpdated}
          onCompleted={onCompletedWithDatasets}
        />
      )}

      {dataset.modality === "video" && videoFpsOpen && (
        <VideoResampleFpsModal
          key={`vfps-${dataset.id}`}
          open={videoFpsOpen}
          datasetId={dataset.id}
          items={items}
          selectedIds={videoFpsOverrideIds ?? selectedIds}
          defaultOnlySelected={Boolean(videoFpsOverrideIds && videoFpsOverrideIds.length > 0)}
          onClose={onCloseVideoFps}
          onOpenDiagnosticReport={handoff(onCloseVideoFps).onOpenDiagnosticReport}
          onOpenHardwareReport={handoff(onCloseVideoFps).onOpenHardwareReport}
          onItemUpdated={onUpscaleItemUpdated}
          onCompleted={onCompletedWithDatasets}
        />
      )}

      {dataset.modality === "video" && videoCaptionOpen && (
        <VideoCaptionModal
          key={`vcap-${dataset.id}`}
          open={videoCaptionOpen}
          datasetId={dataset.id}
          items={items}
          defaultTriggerWord={dataset.trigger_word}
          selectedIds={videoCaptionOverrideIds ?? selectedIds}
          defaultOnlySelected={Boolean(
            videoCaptionOverrideIds && videoCaptionOverrideIds.length > 0,
          )}
          onClose={onCloseVideoCaption}
          {...handoff(onCloseVideoCaption)}
          onItemUpdated={onItemUpdated}
          onCompleted={onCompletedWithDatasets}
        />
      )}

      {diagnosticRequest && (
        <DiagnosticReportDialog
          open
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setDiagnosticRequest(null);
          }}
          datasetRunId={diagnosticRequest.datasetRunId}
          initialTitle={diagnosticRequest.initialTitle}
          initialDescription={diagnosticRequest.initialDescription}
        />
      )}

      {hwReportRunId && (
        <DatasetHardwareReportDialog
          open
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setHwReportRunId(null);
          }}
          runId={hwReportRunId}
        />
      )}
    </Suspense>
  );
}
