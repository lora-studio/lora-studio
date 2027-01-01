import { notifyActiveJobsChanged } from "@/lib/app/jobs-events";
import { request } from "./client";
import type {
  AutoCropJobStatus,
  AutoCropStartRequest,
  AutotagJobStatus,
  AutotagStartRequest,
  DatasetHardwareReportPreviewResponse,
  DatasetItem,
  HardwareReportSubmitResponse,
  ItemVariantsResponse,
  UpscaleJobStatus,
  UpscalePreviewApplyRequest,
  UpscalePreviewSessionStatus,
  UpscalePreviewStartRequest,
  UpscaleStartRequest,
  VariantPruneResponse,
  VideoCaptionJobStatus,
  VideoCaptionStartRequest,
  VideoResampleFpsJobStatus,
  VideoResampleFpsStartRequest,
  VideoSceneSplitJobStatus,
  VideoSceneSplitStartRequest,
} from "./types";

export const datasetWorkersApi = {
  // Auto-tagging
  startAutotag: async (datasetId: string, body: AutotagStartRequest) => {
    const res = await request<AutotagJobStatus>(`/api/datasets/${datasetId}/autotag/start`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    notifyActiveJobsChanged();
    return res;
  },
  getAutotagStatus: (datasetId: string) =>
    request<AutotagJobStatus>(`/api/datasets/${datasetId}/autotag/status`),
  stopAutotag: async (datasetId: string) => {
    const res = await request<AutotagJobStatus>(`/api/datasets/${datasetId}/autotag/stop`, {
      method: "POST",
    });
    notifyActiveJobsChanged();
    return res;
  },

  // Smart Auto-Crop
  startAutoCrop: async (datasetId: string, body: AutoCropStartRequest) => {
    const res = await request<AutoCropJobStatus>(`/api/datasets/${datasetId}/autocrop/start`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    notifyActiveJobsChanged();
    return res;
  },
  getAutoCropStatus: (datasetId: string) =>
    request<AutoCropJobStatus>(`/api/datasets/${datasetId}/autocrop/status`),
  stopAutoCrop: async (datasetId: string) => {
    const res = await request<AutoCropJobStatus>(`/api/datasets/${datasetId}/autocrop/stop`, {
      method: "POST",
    });
    notifyActiveJobsChanged();
    return res;
  },

  // Upscaler
  startUpscale: async (datasetId: string, body: UpscaleStartRequest) => {
    const res = await request<UpscaleJobStatus>(`/api/datasets/${datasetId}/upscale/start`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    notifyActiveJobsChanged();
    return res;
  },
  getUpscaleStatus: (datasetId: string) =>
    request<UpscaleJobStatus>(`/api/datasets/${datasetId}/upscale/status`),
  stopUpscale: async (datasetId: string) => {
    const res = await request<UpscaleJobStatus>(`/api/datasets/${datasetId}/upscale/stop`, {
      method: "POST",
    });
    notifyActiveJobsChanged();
    return res;
  },

  // Single-photo multi-model upscale preview
  getActiveUpscalePreview: (datasetId: string, itemId: string) =>
    request<UpscalePreviewSessionStatus | null>(
      `/api/datasets/${datasetId}/items/${itemId}/upscale-preview/active`,
    ),
  startUpscalePreview: async (
    datasetId: string,
    itemId: string,
    body: UpscalePreviewStartRequest,
  ) => {
    const res = await request<UpscalePreviewSessionStatus>(
      `/api/datasets/${datasetId}/items/${itemId}/upscale-preview/start`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    );
    notifyActiveJobsChanged();
    return res;
  },
  getUpscalePreviewStatus: (datasetId: string, itemId: string, sessionId: string) =>
    request<UpscalePreviewSessionStatus>(
      `/api/datasets/${datasetId}/items/${itemId}/upscale-preview/${sessionId}/status`,
    ),
  stopUpscalePreview: async (datasetId: string, itemId: string, sessionId: string) => {
    const res = await request<UpscalePreviewSessionStatus>(
      `/api/datasets/${datasetId}/items/${itemId}/upscale-preview/${sessionId}/stop`,
      {
        method: "POST",
      },
    );
    notifyActiveJobsChanged();
    return res;
  },
  applyUpscalePreview: async (
    datasetId: string,
    itemId: string,
    sessionId: string,
    body: UpscalePreviewApplyRequest,
  ) => {
    const res = await request<DatasetItem>(
      `/api/datasets/${datasetId}/items/${itemId}/upscale-preview/${sessionId}/apply`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    );
    notifyActiveJobsChanged();
    return res;
  },
  discardUpscalePreview: async (datasetId: string, itemId: string, sessionId: string) => {
    await request<void>(`/api/datasets/${datasetId}/items/${itemId}/upscale-preview/${sessionId}`, {
      method: "DELETE",
    });
    notifyActiveJobsChanged();
  },

  // Persistent upscale variants
  listItemVariants: (datasetId: string, itemId: string) =>
    request<ItemVariantsResponse>(`/api/datasets/${datasetId}/items/${itemId}/variants`),
  activateItemVariant: async (datasetId: string, itemId: string, variantId: string) => {
    const res = await request<DatasetItem>(
      `/api/datasets/${datasetId}/items/${itemId}/variants/${variantId}/activate`,
      { method: "POST" },
    );
    notifyActiveJobsChanged();
    return res;
  },
  activateItemOriginal: async (datasetId: string, itemId: string) => {
    const res = await request<DatasetItem>(
      `/api/datasets/${datasetId}/items/${itemId}/variants/original/activate`,
      { method: "POST" },
    );
    notifyActiveJobsChanged();
    return res;
  },
  deleteItemVariant: async (datasetId: string, itemId: string, variantId: string) => {
    const res = await request<DatasetItem>(
      `/api/datasets/${datasetId}/items/${itemId}/variants/${variantId}`,
      { method: "DELETE" },
    );
    notifyActiveJobsChanged();
    return res;
  },
  pruneInactiveVariants: async (datasetId: string, itemId?: string) => {
    const qs = itemId ? `?item_id=${encodeURIComponent(itemId)}` : "";
    const res = await request<VariantPruneResponse>(
      `/api/datasets/${datasetId}/variants/prune-inactive${qs}`,
      { method: "POST" },
    );
    return res;
  },

  // Video Scene Split
  startVideoSplit: async (datasetId: string, body: VideoSceneSplitStartRequest) => {
    const res = await request<VideoSceneSplitJobStatus>(
      `/api/datasets/${datasetId}/video-split/start`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    );
    notifyActiveJobsChanged();
    return res;
  },
  getVideoSplitStatus: (datasetId: string) =>
    request<VideoSceneSplitJobStatus>(`/api/datasets/${datasetId}/video-split/status`),
  stopVideoSplit: async (datasetId: string) => {
    const res = await request<VideoSceneSplitJobStatus>(
      `/api/datasets/${datasetId}/video-split/stop`,
      {
        method: "POST",
      },
    );
    notifyActiveJobsChanged();
    return res;
  },

  // Video Resample FPS
  startVideoFps: async (datasetId: string, body: VideoResampleFpsStartRequest) => {
    const res = await request<VideoResampleFpsJobStatus>(
      `/api/datasets/${datasetId}/video-fps/start`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    );
    notifyActiveJobsChanged();
    return res;
  },
  getVideoFpsStatus: (datasetId: string) =>
    request<VideoResampleFpsJobStatus>(`/api/datasets/${datasetId}/video-fps/status`),
  stopVideoFps: async (datasetId: string) => {
    const res = await request<VideoResampleFpsJobStatus>(
      `/api/datasets/${datasetId}/video-fps/stop`,
      {
        method: "POST",
      },
    );
    notifyActiveJobsChanged();
    return res;
  },

  // Video Multi-Frame Captioning
  startVideoCaption: async (datasetId: string, body: VideoCaptionStartRequest) => {
    const res = await request<VideoCaptionJobStatus>(
      `/api/datasets/${datasetId}/video-caption/start`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    );
    notifyActiveJobsChanged();
    return res;
  },
  getVideoCaptionStatus: (datasetId: string) =>
    request<VideoCaptionJobStatus>(`/api/datasets/${datasetId}/video-caption/status`),
  stopVideoCaption: async (datasetId: string) => {
    const res = await request<VideoCaptionJobStatus>(
      `/api/datasets/${datasetId}/video-caption/stop`,
      {
        method: "POST",
      },
    );
    notifyActiveJobsChanged();
    return res;
  },

  // Dataset Studio hardware compatibility reports
  previewDatasetHardwareReport: (runId: string) =>
    request<DatasetHardwareReportPreviewResponse>(
      `/api/datasets/worker-runs/${encodeURIComponent(runId)}/hardware-report`,
    ),
  submitDatasetHardwareReport: (runId: string) =>
    request<HardwareReportSubmitResponse>(
      `/api/datasets/worker-runs/${encodeURIComponent(runId)}/hardware-report`,
      { method: "POST" },
    ),
};
