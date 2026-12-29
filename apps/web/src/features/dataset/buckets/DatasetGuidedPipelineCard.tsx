import { Crop, Maximize2, ScanSearch, Sparkles } from "lucide-react";
import { GuidedPipelineCard } from "@/features/dataset/shared/GuidedPipelineCard";
import type { DatasetPipelineStepId, DatasetPipelineSummary } from "../studio/datasetPipeline";

interface DatasetGuidedPipelineCardProps {
  pipeline: DatasetPipelineSummary;
  onRunStep: (stepId: DatasetPipelineStepId) => void;
  onTrainDataset?: () => void;
}

function renderStepIcon(stepId: DatasetPipelineStepId, className: string) {
  if (stepId === "clean") return <ScanSearch className={className} aria-hidden="true" />;
  if (stepId === "crop") return <Crop className={className} aria-hidden="true" />;
  if (stepId === "upscale") return <Maximize2 className={className} aria-hidden="true" />;
  return <Sparkles className={className} aria-hidden="true" />;
}

export function DatasetGuidedPipelineCard({
  pipeline,
  onRunStep,
  onTrainDataset,
}: DatasetGuidedPipelineCardProps) {
  return (
    <GuidedPipelineCard
      modality="image"
      pipeline={pipeline}
      gridClassName="sm:grid-cols-2 lg:grid-cols-4"
      renderStepIcon={renderStepIcon}
      onRunStep={onRunStep}
      onTrainDataset={onTrainDataset}
    />
  );
}
