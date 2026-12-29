import { Gauge, Scissors, Sparkles } from "lucide-react";
import { PipelineStrip } from "@/features/dataset/shared/PipelineStrip";
import type { VideoPipelineStepId, VideoPipelineSummary } from "./videoPipeline";

interface VideoPipelineStripProps {
  pipeline: VideoPipelineSummary;
  disabled: boolean;
  onRunStep: (stepId: VideoPipelineStepId) => void;
}

function renderVideoStepIcon(stepId: VideoPipelineStepId, className: string) {
  if (stepId === "split") return <Scissors className={className} aria-hidden="true" />;
  if (stepId === "fps") return <Gauge className={className} aria-hidden="true" />;
  return <Sparkles className={className} aria-hidden="true" />;
}

export function VideoPipelineStrip({ pipeline, disabled, onRunStep }: VideoPipelineStripProps) {
  return (
    <PipelineStrip
      pipeline={pipeline}
      disabled={disabled}
      ariaLabel="Video preparation pipeline"
      menuLabel="Video Pipeline"
      renderStepIcon={renderVideoStepIcon}
      onRunStep={onRunStep}
    />
  );
}
