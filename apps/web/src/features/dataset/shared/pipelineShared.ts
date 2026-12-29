export type PipelineStepState = "done" | "current" | "pending";

export interface PipelineStep<TId extends string = string> {
  id: TId;
  order: number;
  label: string;
  shortMetric: string;
  detail: string;
  state: PipelineStepState;
  issueCount: number;
}

export interface RawPipelineStep<TId extends string = string> extends Omit<
  PipelineStep<TId>,
  "state"
> {
  done: boolean;
}

export interface PipelineSummaryBase<TId extends string = string> {
  steps: PipelineStep<TId>[];
  completedCount: number;
  totalSteps: number;
  progressPct: number;
  nextStep: PipelineStep<TId> | null;
  allDone: boolean;
}

export function finalizePipelineSteps<TId extends string>(
  rawSteps: RawPipelineStep<TId>[],
  activeCount: number,
): PipelineSummaryBase<TId> {
  let assignedCurrent = false;
  let completedCount = 0;
  let nextStep: PipelineStep<TId> | null = null;

  const steps: PipelineStep<TId>[] = rawSteps.map(({ done, ...rest }) => {
    let state: PipelineStepState;
    if (done) {
      state = "done";
      completedCount += 1;
    } else if (!assignedCurrent) {
      state = "current";
      assignedCurrent = true;
    } else {
      state = "pending";
    }
    const step: PipelineStep<TId> = { ...rest, state };
    if (state === "current") {
      nextStep = step;
    }
    return step;
  });

  const totalSteps = steps.length;
  return {
    steps,
    completedCount,
    totalSteps,
    progressPct: Math.round((completedCount / totalSteps) * 100),
    nextStep,
    allDone: activeCount > 0 && completedCount === totalSteps,
  };
}
