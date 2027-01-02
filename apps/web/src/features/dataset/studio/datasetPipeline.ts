import type { DatasetAnalyticsResponse, DatasetItem, DatasetSummary } from "@/lib/api";
import {
  finalizePipelineSteps,
  type PipelineSummaryBase,
  type RawPipelineStep,
} from "@/features/dataset/shared/pipelineShared";

export type DatasetPipelineStepId = "clean" | "crop" | "upscale" | "caption";

export interface DatasetPipelineSummary extends PipelineSummaryBase<DatasetPipelineStepId> {
  duplicateGroupsCount: number;
  blurryCount: number;
  lowResCount: number;
}

export function buildDatasetPipeline({
  activeDataset,
  analytics,
  allItems,
}: {
  activeDataset: DatasetSummary | null;
  analytics: DatasetAnalyticsResponse | null;
  allItems: DatasetItem[];
}): DatasetPipelineSummary {
  const hasLoadedItems = allItems.length > 0;
  const activeItems = allItems.filter((it) => it.status !== "excluded");
  const fallbackActiveCount =
    activeItems.length > 0
      ? activeItems.length
      : Math.max(0, (activeDataset?.item_count ?? 0) - (activeDataset?.excluded_count ?? 0));
  const activeCount = hasLoadedItems
    ? activeItems.length
    : (analytics?.active_items ?? fallbackActiveCount);

  const duplicateGroupsCount = analytics?.duplicate_groups_count ?? 0;
  const blurryCount = hasLoadedItems
    ? activeItems.filter((it) => it.is_blurry).length
    : (analytics?.blurry_count ?? 0);
  const cleanIssueCount = duplicateGroupsCount + blurryCount;

  const croppedCount = activeItems.filter((it) => Boolean(it.crop)).length;
  const riskyCropCount = hasLoadedItems
    ? activeItems.filter((it) => it.crop_loss_pct >= 15).length
    : (analytics?.high_crop_loss_count ?? 0);
  const lowResCount = hasLoadedItems
    ? activeItems.filter((it) => it.is_low_res).length
    : (analytics?.resolution.low_res_count ?? 0);
  const captionedCount = hasLoadedItems
    ? activeItems.filter((it) => it.caption.trim() !== "").length
    : (analytics?.captions.captioned_count ?? activeDataset?.tagged_count ?? 0);
  const uncaptionedCount = hasLoadedItems
    ? Math.max(0, activeCount - captionedCount)
    : (analytics?.captions.uncaptioned_count ?? Math.max(0, activeCount - captionedCount));

  const cleanShortMetric =
    duplicateGroupsCount > 0 && blurryCount > 0
      ? `${duplicateGroupsCount} dup · ${blurryCount} soft`
      : duplicateGroupsCount > 0
        ? `${duplicateGroupsCount} dup`
        : blurryCount > 0
          ? `${blurryCount} soft`
          : "clean";

  const cleanDetail =
    duplicateGroupsCount > 0 && blurryCount > 0
      ? `${duplicateGroupsCount} duplicate group(s) and ${blurryCount} soft/blurry image(s) — exclude unwanted shots before running GPU tools.`
      : duplicateGroupsCount > 0
        ? `${duplicateGroupsCount} duplicate group(s) detected — clean duplicates before running GPU tools.`
        : blurryCount > 0
          ? `${blurryCount} soft/blurry image(s) detected — review and exclude unwanted shots first.`
          : "No duplicate groups or blurry frames detected.";

  const rawSteps: RawPipelineStep<DatasetPipelineStepId>[] = [
    {
      id: "clean",
      order: 1,
      label: "Clean",
      done: activeCount > 0 && cleanIssueCount === 0,
      shortMetric: cleanShortMetric,
      detail: cleanDetail,
      issueCount: cleanIssueCount,
    },
    {
      id: "crop",
      order: 2,
      label: "Crop",
      done: activeCount > 0 && riskyCropCount === 0,
      shortMetric:
        riskyCropCount > 0
          ? `${riskyCropCount} risky`
          : croppedCount > 0
            ? `${croppedCount}/${activeCount}`
            : "clean",
      detail:
        riskyCropCount > 0
          ? `${riskyCropCount} image(s) have high crop loss — frame subjects before captioning.`
          : croppedCount > 0
            ? `${croppedCount} of ${activeCount} images have saved crop frames.`
            : `All ${activeCount} active images fit buckets with low crop loss.`,
      issueCount: riskyCropCount,
    },
    {
      id: "upscale",
      order: 3,
      label: "Upscale",
      done: activeCount > 0 && lowResCount === 0,
      shortMetric: lowResCount > 0 ? `${lowResCount} low-res` : "HD",
      detail:
        lowResCount > 0
          ? `${lowResCount} image(s) below target resolution — upscale or exclude unwanted ones before captioning.`
          : "All active images meet the resolution target.",
      issueCount: lowResCount,
    },
    {
      id: "caption",
      order: 4,
      label: "Caption",
      done: activeCount > 0 && uncaptionedCount === 0,
      shortMetric: `${captionedCount}/${activeCount}`,
      detail:
        uncaptionedCount > 0
          ? `${uncaptionedCount} image(s) still need captions before training.`
          : `All ${activeCount} active images are captioned.`,
      issueCount: uncaptionedCount,
    },
  ];

  return {
    ...finalizePipelineSteps(rawSteps, activeCount),
    duplicateGroupsCount,
    blurryCount,
    lowResCount,
  };
}
