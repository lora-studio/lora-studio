import { useEffect } from "react";
import { api, type DatasetItem, type ProjectModality } from "@/lib/api";
import {
  ACTIVE_JOBS_CHANGED_EVENT,
  notifyActiveJobsChanged,
  PROJECT_SUMMARY_CHANGED_EVENT,
  type ProjectSummaryChangedDetail,
} from "@/lib/app/jobs-events";
import { type JsonEventSourceHandle, openJsonEventSource } from "@/lib/runtime/sse";

type StreamKind =
  | "autotag"
  | "autocrop"
  | "upscale"
  | "video-split"
  | "video-fps"
  | "video-caption";

interface WorkerStatusLike {
  status?: string;
  job_id?: string | null;
}

const IMAGE_STREAM_KINDS: readonly StreamKind[] = ["autotag", "autocrop", "upscale"];
const VIDEO_STREAM_KINDS: readonly StreamKind[] = ["video-split", "video-fps", "video-caption"];

function isTerminalStatus(status?: string): boolean {
  return status === "completed" || status === "cancelled" || status === "failed";
}

function fetchStatusByKind(kind: StreamKind, datasetId: string): Promise<WorkerStatusLike> {
  switch (kind) {
    case "autotag":
      return api.getAutotagStatus(datasetId);
    case "autocrop":
      return api.getAutoCropStatus(datasetId);
    case "upscale":
      return api.getUpscaleStatus(datasetId);
    case "video-split":
      return api.getVideoSplitStatus(datasetId);
    case "video-fps":
      return api.getVideoFpsStatus(datasetId);
    case "video-caption":
      return api.getVideoCaptionStatus(datasetId);
  }
}

interface UseDatasetLiveStreamsParams {
  activeDatasetId: string | null;
  modality?: ProjectModality;
  isActiveTab: boolean;
  applyLiveItemUpdate: (datasetId: string, updated: DatasetItem) => void;
  bumpImageRevision: (itemId: string) => void;
  loadDatasets: () => Promise<void>;
  loadDatasetContents: (datasetId: string) => Promise<void>;
}

/**
 * Keep background dataset worker SSE streams synchronized with the active project.
 */
export function useDatasetLiveStreams({
  activeDatasetId,
  modality = "image",
  isActiveTab,
  applyLiveItemUpdate,
  bumpImageRevision,
  loadDatasets,
  loadDatasetContents,
}: UseDatasetLiveStreamsParams) {
  useEffect(() => {
    if (!activeDatasetId || !isActiveTab) return;
    let active = true;
    const activeKinds = modality === "video" ? VIDEO_STREAM_KINDS : IMAGE_STREAM_KINDS;
    const streams: Partial<Record<StreamKind, JsonEventSourceHandle | null>> = {};
    const runningKinds = new Set<StreamKind>();
    const handledTerminalJobIds: Partial<Record<StreamKind, string>> = {};
    const baselineReady = new Set<StreamKind>();
    const reconnectNotBefore: Partial<Record<StreamKind, number>> = {};

    const triggerRefresh = () => {
      if (!active) return;
      notifyActiveJobsChanged();
      void loadDatasets();
      void loadDatasetContents(activeDatasetId);
    };

    const markTerminalHandled = (kind: StreamKind, jobId?: string | null) => {
      runningKinds.delete(kind);
      if (jobId) {
        handledTerminalJobIds[kind] = jobId;
      }
      baselineReady.add(kind);
    };

    const checkKind = (kind: StreamKind, { isInitial }: { isInitial: boolean }) => {
      if (!active || streams[kind]) return;
      void fetchStatusByKind(kind, activeDatasetId)
        .then((st) => handleStatusSnapshot(kind, st, { isInitial }))
        .catch(() => {});
    };

    const attachKind = (kind: StreamKind) => {
      if (!active || streams[kind]) return;
      const handle = openJsonEventSource<{
        type: string;
        status?: WorkerStatusLike;
        item?: DatasetItem | null;
      }>(`/api/datasets/${activeDatasetId}/${kind}/stream`, {
        onMessage: (parsed, current) => {
          if (!active) {
            current.close();
            streams[kind] = null;
            return;
          }
          if (parsed.type === "item" && parsed.item) {
            applyLiveItemUpdate(activeDatasetId, parsed.item);
            if (kind === "upscale" || kind === "video-fps") {
              bumpImageRevision(parsed.item.id);
            }
          }
          if (
            parsed.type === "done" ||
            parsed.type === "error" ||
            isTerminalStatus(parsed.status?.status)
          ) {
            current.close();
            streams[kind] = null;
            const jobId = parsed.status?.job_id ?? null;
            const alreadyHandled = Boolean(
              jobId && handledTerminalJobIds[kind] === jobId && !runningKinds.has(kind),
            );
            markTerminalHandled(kind, jobId);
            if (!alreadyHandled) {
              triggerRefresh();
            }
          }
        },
        onError: () => {
          streams[kind] = null;
          reconnectNotBefore[kind] = Date.now() + 1500;
          checkKind(kind, { isInitial: false });
        },
      });
      streams[kind] = handle;
    };

    const handleStatusSnapshot = (
      kind: StreamKind,
      st: WorkerStatusLike,
      { isInitial }: { isInitial: boolean },
    ) => {
      if (!active) return;
      if (st.status === "running") {
        baselineReady.add(kind);
        runningKinds.add(kind);
        if (!streams[kind] && Date.now() >= (reconnectNotBefore[kind] ?? 0)) {
          attachKind(kind);
        }
        return;
      }
      if (isTerminalStatus(st.status)) {
        const jobId = st.job_id ?? null;
        if (isInitial && !baselineReady.has(kind)) {
          baselineReady.add(kind);
          if (jobId) {
            handledTerminalJobIds[kind] = jobId;
          }
          return;
        }
        baselineReady.add(kind);
        const wasRunning = runningKinds.has(kind);
        const isNewTerminalJob = Boolean(jobId && handledTerminalJobIds[kind] !== jobId);
        if (wasRunning || isNewTerminalJob) {
          markTerminalHandled(kind, jobId);
          triggerRefresh();
        }
        return;
      }
      baselineReady.add(kind);
      if (runningKinds.delete(kind)) {
        triggerRefresh();
      }
    };

    const pollRunning = (isInitial = false) => {
      for (const kind of activeKinds) {
        checkKind(kind, { isInitial });
      }
    };

    const handleActiveJobsChanged = () => {
      for (const kind of activeKinds) {
        baselineReady.add(kind);
      }
      pollRunning(false);
    };

    const handleProjectSummaryChanged = (ev: Event) => {
      if (ev instanceof CustomEvent) {
        const detail = ev.detail as ProjectSummaryChangedDetail | undefined;
        if (detail?.projectId && detail.projectId !== activeDatasetId) {
          return;
        }
      }
      pollRunning(false);
    };

    pollRunning(true);
    const timer = window.setInterval(() => pollRunning(false), 3000);
    window.addEventListener(ACTIVE_JOBS_CHANGED_EVENT, handleActiveJobsChanged);
    window.addEventListener(PROJECT_SUMMARY_CHANGED_EVENT, handleProjectSummaryChanged);

    return () => {
      active = false;
      for (const es of Object.values(streams)) {
        es?.close();
      }
      window.clearInterval(timer);
      window.removeEventListener(ACTIVE_JOBS_CHANGED_EVENT, handleActiveJobsChanged);
      window.removeEventListener(PROJECT_SUMMARY_CHANGED_EVENT, handleProjectSummaryChanged);
    };
  }, [
    activeDatasetId,
    applyLiveItemUpdate,
    bumpImageRevision,
    isActiveTab,
    loadDatasetContents,
    loadDatasets,
    modality,
  ]);
}
