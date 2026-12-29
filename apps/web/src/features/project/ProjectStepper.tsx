import { cn } from "cn";
import { CheckCircle2, ChevronRight, Flame, Images, PackageCheck, Sparkles } from "lucide-react";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import type { DatasetSummary } from "@/lib/api";

export type ProjectStep = "data" | "prepare" | "train" | "export";

interface ProjectStepperProps {
  activeStep: ProjectStep;
  project: DatasetSummary | null;
  onSelectStep: (step: ProjectStep) => void;
  onPrefetchStep?: (step: ProjectStep) => void;
}

interface StepDef {
  id: ProjectStep;
  order: number;
  label: string;
  icon: typeof Images;
}

const STEPS: readonly StepDef[] = [
  { id: "data", order: 1, label: "Data", icon: Images },
  { id: "prepare", order: 2, label: "Prepare", icon: Sparkles },
  { id: "train", order: 3, label: "Train", icon: Flame },
  { id: "export", order: 4, label: "Test / Export", icon: PackageCheck },
];

interface IndicatorMetrics {
  left: number;
  width: number;
  animate: boolean;
}

export function ProjectStepper({
  activeStep,
  project,
  onSelectStep,
  onPrefetchStep,
}: ProjectStepperProps) {
  const itemCount = project?.item_count ?? 0;
  const activeItems = Math.max(0, itemCount - (project?.excluded_count ?? 0));
  const taggedCount = project?.tagged_count ?? 0;
  const artifactCount = project?.artifact_count ?? 0;
  const activeRunCount = project?.active_run_count ?? 0;

  const navRef = useRef<HTMLElement | null>(null);
  const buttonRefs = useRef<Partial<Record<ProjectStep, HTMLButtonElement | null>>>({});
  const prevStepRef = useRef<ProjectStep | null>(null);
  const [indicator, setIndicator] = useState<IndicatorMetrics | null>(null);

  const measureIndicator = useCallback(
    (animate: boolean) => {
      const navEl = navRef.current;
      const activeBtn = buttonRefs.current[activeStep];
      if (!navEl || !activeBtn) return;

      const navRect = navEl.getBoundingClientRect();
      const btnRect = activeBtn.getBoundingClientRect();
      const left = btnRect.left - navRect.left - navEl.clientLeft;
      const width = btnRect.width;

      setIndicator((prev) => {
        if (prev && Math.abs(prev.left - left) < 0.5 && Math.abs(prev.width - width) < 0.5) {
          return prev;
        }
        return { left, width, animate };
      });
    },
    [activeStep],
  );

  useLayoutEffect(() => {
    const stepChanged = prevStepRef.current !== null && prevStepRef.current !== activeStep;
    prevStepRef.current = activeStep;
    measureIndicator(stepChanged);
  }, [activeStep, artifactCount, measureIndicator]);

  useLayoutEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    const navEl = navRef.current;
    const activeBtn = buttonRefs.current[activeStep];
    if (!navEl) return;

    const observer = new ResizeObserver(() => {
      measureIndicator(false);
    });
    observer.observe(navEl);
    if (activeBtn) {
      observer.observe(activeBtn);
    }
    return () => {
      observer.disconnect();
    };
  }, [activeStep, measureIndicator]);

  const isDone: Record<ProjectStep, boolean> = {
    data: itemCount > 0,
    prepare: activeItems > 0 && taggedCount >= activeItems,
    train: artifactCount > 0,
    export: artifactCount > 0,
  };

  return (
    <nav
      ref={navRef}
      aria-label="Project workflow steps"
      className="relative inline-flex min-w-0 items-center gap-0.5 rounded-lg border border-border/80 bg-muted/40 p-0.5 select-none"
    >
      {indicator && (
        <span
          aria-hidden="true"
          data-slot="stepper-indicator"
          style={{
            transform: `translate3d(${indicator.left}px, 0, 0)`,
            width: `${indicator.width}px`,
          }}
          className={cn(
            "pointer-events-none absolute top-0.5 bottom-0.5 left-0 z-0 rounded-md bg-background shadow-xs dark:bg-input/30 dark:ring-1 dark:ring-inset dark:ring-input",
            indicator.animate
              ? "transition-[transform,width] duration-200 ease-out motion-reduce:transition-none"
              : "transition-none",
          )}
        />
      )}
      {STEPS.map((step, idx) => {
        const Icon = step.icon;
        const active = activeStep === step.id;
        const done = isDone[step.id];
        const isTrainingActive = step.id === "train" && activeRunCount > 0;

        return (
          <div key={step.id} className="inline-flex items-center gap-0.5">
            {idx > 0 && (
              <ChevronRight
                className="hidden size-3 shrink-0 text-muted-foreground/45 md:block"
                aria-hidden="true"
              />
            )}
            <button
              ref={(el) => {
                buttonRefs.current[step.id] = el;
              }}
              type="button"
              aria-current={active ? "step" : undefined}
              onPointerEnter={() => onPrefetchStep?.(step.id)}
              onFocus={() => onPrefetchStep?.(step.id)}
              onClick={() => onSelectStep(step.id)}
              className={cn(
                "relative z-10 inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                active
                  ? cn("text-foreground", !indicator && "bg-background shadow-xs")
                  : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
              )}
            >
              {isTrainingActive ? (
                <span
                  className="size-2 shrink-0 animate-pulse rounded-full bg-sky-500"
                  aria-hidden="true"
                />
              ) : done && step.id !== "export" ? (
                <CheckCircle2 className="size-3.5 shrink-0 text-emerald-500" aria-hidden="true" />
              ) : (
                <Icon
                  className={cn("size-3.5 shrink-0", active && "text-primary")}
                  aria-hidden="true"
                />
              )}
              <span className={active ? "inline" : "hidden sm:inline"}>
                {step.order}. {step.label}
              </span>
              {step.id === "export" && artifactCount > 0 && (
                <Badge
                  variant="secondary"
                  className="h-4 bg-emerald-500/15 px-1 text-[10px] tabular-nums text-emerald-700 dark:text-emerald-300"
                >
                  {artifactCount}
                </Badge>
              )}
            </button>
          </div>
        );
      })}
    </nav>
  );
}
