import type { DatasetAnalyticsResponse, DatasetItem, DatasetSummary } from "@/lib/api";
import {
  finalizePipelineSteps,
  type PipelineSummaryBase,
  type RawPipelineStep,
} from "@/features/dataset/shared/pipelineShared";

export type VideoPipelineStepId = "split" | "fps" | "caption";

export interface VideoPipelineSummary extends PipelineSummaryBase<VideoPipelineStepId> {
  tooLongCount: number;
  fpsMismatchCount: number;
  uncaptionedCount: number;
}

export function buildVideoPipeline({
  activeDataset,
  analytics,
  allItems,
}: {
  activeDataset: DatasetSummary | null;
  analytics: DatasetAnalyticsResponse | null;
  allItems: DatasetItem[];
}): VideoPipelineSummary {
  const hasLoadedItems = allItems.length > 0;
  const activeItems = allItems.filter((it) => it.status !== "excluded");
  const fallbackActiveCount =
    activeItems.length > 0
      ? activeItems.length
      : Math.max(0, (activeDataset?.item_count ?? 0) - (activeDataset?.excluded_count ?? 0));
  const activeCount = hasLoadedItems
    ? activeItems.length
    : (analytics?.active_items ?? fallbackActiveCount);

  const videoStats = analytics?.video ?? null;
  const tooLongCount = hasLoadedItems
    ? activeItems.filter((it) => (it.effective_duration_sec ?? it.duration_sec ?? 0) > 10).length
    : (videoStats?.too_long_count ?? 0);
  const fpsMismatchCount = videoStats?.fps_mismatch_count ?? 0;
  const dominantFps = videoStats?.dominant_fps ?? null;

  const captionedCount = hasLoadedItems
    ? activeItems.filter((it) => it.caption.trim() !== "").length
    : (analytics?.captions.captioned_count ?? activeDataset?.tagged_count ?? 0);
  const uncaptionedCount = hasLoadedItems
    ? Math.max(0, activeCount - captionedCount)
    : (analytics?.captions.uncaptioned_count ?? Math.max(0, activeCount - captionedCount));

  const rawSteps: RawPipelineStep<VideoPipelineStepId>[] = [
    {
      id: "split",
      order: 1,
      label: "Scene Split",
      done: activeCount > 0 && tooLongCount === 0,
      shortMetric: tooLongCount > 0 ? `${tooLongCount} long` : "clean",
      detail:
        tooLongCount > 0
          ? `${tooLongCount} clip(s) longer than 10s — split into focused scenes before training.`
          : "All active clips are within recommended clip duration.",
      issueCount: tooLongCount,
    },
    {
      id: "fps",
      order: 2,
      label: "Resample FPS",
      done: activeCount > 0 && fpsMismatchCount === 0,
      shortMetric:
        fpsMismatchCount > 0
          ? `${fpsMismatchCount} mismatch`
          : dominantFps
            ? `${Math.round(dominantFps)} fps`
            : "ready",
      detail:
        fpsMismatchCount > 0
          ? `${fpsMismatchCount} clip(s) differ from dominant ${dominantFps ? `${Math.round(dominantFps * 10) / 10} fps` : "FPS"} — normalize frame rate for Video LoRA.`
          : dominantFps
            ? `All active clips match ${dominantFps} fps.`
            : "Frame rates are consistent across clips.",
      issueCount: fpsMismatchCount,
    },
    {
      id: "caption",
      order: 3,
      label: "Video Caption",
      done: activeCount > 0 && uncaptionedCount === 0,
      shortMetric: `${captionedCount}/${activeCount}`,
      detail:
        uncaptionedCount > 0
          ? `${uncaptionedCount} clip(s) still need multi-frame motion captions.`
          : `All ${activeCount} active clips are captioned.`,
      issueCount: uncaptionedCount,
    },
  ];

  return {
    ...finalizePipelineSteps(rawSteps, activeCount),
    tooLongCount,
    fpsMismatchCount,
    uncaptionedCount,
  };
}
