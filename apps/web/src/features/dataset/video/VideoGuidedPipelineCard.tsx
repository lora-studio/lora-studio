import { Gauge, Scissors, Sparkles } from "lucide-react";
import { GuidedPipelineCard } from "@/features/dataset/shared/GuidedPipelineCard";
import type { VideoPipelineStepId, VideoPipelineSummary } from "./videoPipeline";

interface VideoGuidedPipelineCardProps {
  pipeline: VideoPipelineSummary;
  onRunStep: (stepId: VideoPipelineStepId) => void;
  onTrainDataset?: () => void;
}

function renderStepIcon(stepId: VideoPipelineStepId, className: string) {
  if (stepId === "split") return <Scissors className={className} aria-hidden="true" />;
  if (stepId === "fps") return <Gauge className={className} aria-hidden="true" />;
  return <Sparkles className={className} aria-hidden="true" />;
}

export function VideoGuidedPipelineCard({
  pipeline,
  onRunStep,
  onTrainDataset,
}: VideoGuidedPipelineCardProps) {
  return (
    <GuidedPipelineCard
      modality="video"
      pipeline={pipeline}
      gridClassName="sm:grid-cols-3"
      renderStepIcon={renderStepIcon}
      onRunStep={onRunStep}
      onTrainDataset={onTrainDataset}
    />
  );
}
