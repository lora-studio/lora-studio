import { Play, RefreshCw, Shuffle, Square } from "lucide-react";
import { useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { TrainingJob } from "@/lib/api";
import { formatCheckpointLabel } from "./trainingMonitorHelpers";
import { TrainingComparisonGrid } from "./TrainingComparisonGrid";
import { useTrainingComparison } from "./useTrainingComparison";

const VIDEO_MODELS = new Set(["wan21-1.3b", "wan21-14b", "ltx-video", "hunyuan-video"]);

function isVideoJob(job: TrainingJob): boolean {
  if (VIDEO_MODELS.has(job.base_model)) return true;
  if (job.base_model === "custom") {
    const arch = (job.config.custom_model_arch ?? "").toLowerCase();
    return arch.startsWith("wan") || arch.startsWith("ltx") || arch.startsWith("hunyuan");
  }
  return false;
}

interface TrainingComparisonCardProps {
  job: TrainingJob;
}

export function TrainingComparisonCard({ job }: TrainingComparisonCardProps) {
  const cmp = useTrainingComparison(job);
  const [lightboxId, setLightboxId] = useState<string | null>(null);
  const videoMode = isVideoJob(job);
  const trainingBusy =
    job.status === "pending" || job.status === "exporting" || job.status === "running";
  const checkpoints = job.checkpoints ?? [];
  const items = cmp.state?.items ?? [];

  const canRun =
    !trainingBusy &&
    !cmp.isRunning &&
    !cmp.starting &&
    (cmp.includeBase || cmp.selectedCheckpoints.length > 0);
  const hasPreviousResults = items.length > 0;

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="text-sm">Post-Training Checkpoint Comparison</CardTitle>
          {cmp.state && cmp.state.status !== "idle" && (
            <Badge
              variant={cmp.state.status === "failed" ? "destructive" : "secondary"}
              className={
                cmp.state.status === "running"
                  ? "bg-sky-500/15 text-sky-500 uppercase"
                  : cmp.state.status === "completed"
                    ? "bg-emerald-500/15 text-emerald-500 uppercase"
                    : "uppercase"
              }
            >
              {cmp.state.status}
            </Badge>
          )}
        </div>
        <CardDescription className="text-xs">
          Compare saved LoRA steps side by side with identical seeds. Edit prompts freely and
          regenerate previews to find the best checkpoint.
        </CardDescription>
        <CardAction>
          <div className="flex items-center gap-2">
            {cmp.isRunning ? (
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={cmp.stopping}
                onClick={() => void cmp.handleStop()}
              >
                {cmp.stopping ? <Spinner className="size-3.5" /> : <Square className="size-3.5" />}
                Stop
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                disabled={!canRun}
                onClick={() => void cmp.handleGenerate()}
              >
                {cmp.starting ? (
                  <Spinner className="size-3.5" />
                ) : hasPreviousResults ? (
                  <RefreshCw className="size-3.5" />
                ) : (
                  <Play className="size-3.5" />
                )}
                {hasPreviousResults ? "Regenerate Previews" : "Generate Previews"}
              </Button>
            )}
          </div>
        </CardAction>
      </CardHeader>

      <CardContent className="space-y-4">
        {trainingBusy && (
          <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            Available as soon as the training run finishes so comparison does not compete for VRAM.
          </p>
        )}

        <Field>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <FieldLabel htmlFor={`cmp-prompts-${job.id}`} className="text-xs">
              Comparison Prompts (one per line)
            </FieldLabel>
            <div className="flex items-center gap-2">
              {job.config.trigger_word?.trim() && (
                <Badge variant="secondary" className="h-5 px-1.5 font-mono text-[10px]">
                  trigger: {job.config.trigger_word.trim()}
                </Badge>
              )}
              <button
                type="button"
                onClick={cmp.handleResetPrompts}
                className="cursor-pointer text-[11px] font-medium text-primary hover:underline"
              >
                Reset to run prompts
              </button>
            </div>
          </div>
          <Textarea
            id={`cmp-prompts-${job.id}`}
            rows={3}
            value={cmp.promptsText}
            onChange={(e) => cmp.setPromptsText(e.target.value)}
            disabled={cmp.isRunning}
            placeholder="Enter one prompt per line..."
            className="text-xs"
          />
        </Field>

        <div className="space-y-1.5">
          <p className="text-xs font-medium text-foreground">Checkpoints to Compare</p>
          <ToggleGroup
            multiple
            variant="outline"
            size="sm"
            spacing={1.5}
            aria-label="Checkpoints to compare"
            value={[...(cmp.includeBase ? ["__base__"] : []), ...cmp.selectedCheckpoints]}
            onValueChange={(next) => {
              const nextIncludeBase = next.includes("__base__");
              if (nextIncludeBase !== cmp.includeBase) {
                cmp.setIncludeBase(nextIncludeBase);
              }
              const nextSet = new Set(next.filter((v) => v !== "__base__"));
              for (const cp of checkpoints) {
                const wasSelected = cmp.selectedCheckpoints.includes(cp.filename);
                const isSelected = nextSet.has(cp.filename);
                if (wasSelected !== isSelected) {
                  cmp.toggleCheckpoint(cp.filename);
                }
              }
            }}
            className="w-full flex-wrap"
          >
            <ToggleGroupItem
              value="__base__"
              disabled={cmp.isRunning}
              className={`h-auto rounded-md border px-2.5 py-1 text-[11px] font-medium ${
                cmp.includeBase
                  ? "border-primary bg-primary/15 text-primary hover:bg-primary/20 hover:text-primary aria-pressed:bg-primary/15 aria-pressed:text-primary"
                  : "border-border bg-muted/30 text-muted-foreground hover:text-foreground"
              }`}
            >
              Base (No LoRA)
            </ToggleGroupItem>
            {checkpoints.map((cp) => {
              const active = cmp.selectedCheckpoints.includes(cp.filename);
              return (
                <ToggleGroupItem
                  key={cp.filename}
                  value={cp.filename}
                  disabled={cmp.isRunning}
                  className={`h-auto rounded-md border px-2.5 py-1 text-[11px] font-medium ${
                    active
                      ? "border-primary bg-primary/15 text-primary hover:bg-primary/20 hover:text-primary aria-pressed:bg-primary/15 aria-pressed:text-primary"
                      : "border-border bg-muted/30 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {formatCheckpointLabel(cp)}
                </ToggleGroupItem>
              );
            })}
          </ToggleGroup>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <Field>
            <div className="flex items-center justify-between gap-1">
              <FieldLabel htmlFor={`cmp-seed-${job.id}`} className="text-[11px]">
                Seed
              </FieldLabel>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                disabled={cmp.isRunning}
                aria-label="Randomize seed"
                onClick={() => cmp.setSeed(Math.floor(Math.random() * 1_000_000))}
                className="size-5 text-muted-foreground hover:text-foreground"
              >
                <Shuffle className="size-3" />
              </Button>
            </div>
            <Input
              id={`cmp-seed-${job.id}`}
              type="number"
              value={cmp.seed}
              disabled={cmp.isRunning}
              onChange={(e) => cmp.setSeed(Math.trunc(Number(e.target.value) || 0))}
              className="h-8 text-xs tabular-nums"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`cmp-steps-${job.id}`} className="text-[11px]">
              Steps
            </FieldLabel>
            <Input
              id={`cmp-steps-${job.id}`}
              type="number"
              min={1}
              max={100}
              value={cmp.sampleSteps}
              disabled={cmp.isRunning}
              onChange={(e) =>
                cmp.setSampleSteps(
                  Math.max(1, Math.min(100, Math.trunc(Number(e.target.value) || 20))),
                )
              }
              className="h-8 text-xs tabular-nums"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`cmp-cfg-${job.id}`} className="text-[11px]">
              Guidance
            </FieldLabel>
            <Input
              id={`cmp-cfg-${job.id}`}
              type="number"
              min={0}
              max={30}
              step={0.5}
              value={cmp.guidanceScale}
              disabled={cmp.isRunning}
              onChange={(e) =>
                cmp.setGuidanceScale(Math.max(0, Math.min(30, Number(e.target.value) || 0)))
              }
              className="h-8 text-xs tabular-nums"
            />
          </Field>
          {videoMode && (
            <>
              <Field>
                <FieldLabel htmlFor={`cmp-frames-${job.id}`} className="text-[11px]">
                  Frames
                </FieldLabel>
                <Input
                  id={`cmp-frames-${job.id}`}
                  type="number"
                  min={1}
                  max={257}
                  value={cmp.numFrames}
                  disabled={cmp.isRunning}
                  onChange={(e) =>
                    cmp.setNumFrames(
                      Math.max(1, Math.min(257, Math.trunc(Number(e.target.value) || 41))),
                    )
                  }
                  className="h-8 text-xs tabular-nums"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`cmp-fps-${job.id}`} className="text-[11px]">
                  FPS
                </FieldLabel>
                <Input
                  id={`cmp-fps-${job.id}`}
                  type="number"
                  min={1}
                  max={60}
                  value={cmp.fps}
                  disabled={cmp.isRunning}
                  onChange={(e) =>
                    cmp.setFps(Math.max(1, Math.min(60, Math.trunc(Number(e.target.value) || 16))))
                  }
                  className="h-8 text-xs tabular-nums"
                />
              </Field>
            </>
          )}
        </div>

        {cmp.isRunning && cmp.state && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span>{cmp.state.message || "Generating comparison previews..."}</span>
              <span className="tabular-nums">
                {cmp.state.completed_items}/{cmp.state.total_items} ({cmp.state.progress}%)
              </span>
            </div>
            <Progress value={cmp.state.progress} />
          </div>
        )}

        {cmp.state?.error && (
          <Alert variant="destructive" className="rounded-md px-3 py-2 text-xs">
            <AlertDescription className="text-xs text-destructive">
              {cmp.state.error}
            </AlertDescription>
          </Alert>
        )}

        <TrainingComparisonGrid
          items={items}
          checkpoints={checkpoints}
          lightboxId={lightboxId}
          onSelectLightbox={setLightboxId}
        />
      </CardContent>
    </Card>
  );
}
