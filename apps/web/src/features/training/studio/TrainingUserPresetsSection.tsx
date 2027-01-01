import { Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { TrainingCustomPreset } from "./useTrainingEditablePresets";

interface TrainingUserPresetsSectionProps {
  presets: readonly TrainingCustomPreset[];
  activePresetId: string | null;
  availableVramGb: number;
  onApply: (preset: TrainingCustomPreset) => void;
  onDelete: (presetId: string) => void;
}

export function TrainingUserPresetsSection({
  presets,
  activePresetId,
  availableVramGb,
  onApply,
  onDelete,
}: TrainingUserPresetsSectionProps) {
  if (presets.length === 0) return null;

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5">
        <p className="text-xs font-medium text-foreground">Your Presets</p>
        <Badge variant="secondary" className="h-4 px-1.5 text-[10px] tabular-nums">
          {presets.length}
        </Badge>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2">
        {presets.map((preset) => {
          const active = activePresetId === preset.id;
          const o = preset.overrides;
          const vramWarning =
            availableVramGb > 0 && preset.recommendedVramGb > availableVramGb + 1.5;

          return (
            <div
              key={preset.id}
              className={`group relative flex flex-col gap-1.5 rounded-lg border p-3 transition ${
                active
                  ? "border-primary bg-primary/10 ring-1 ring-primary"
                  : vramWarning
                    ? "border-amber-500/40 bg-amber-500/5 hover:border-amber-500/60"
                    : "border-border bg-muted/20 hover:border-foreground/25 hover:bg-muted/40"
              }`}
            >
              <button
                type="button"
                aria-pressed={active}
                onClick={() => onApply(preset)}
                className="flex flex-1 cursor-pointer flex-col gap-1.5 text-left outline-none focus-visible:underline"
              >
                <div className="flex w-full items-start justify-between gap-2 pr-6">
                  <span className="truncate text-xs font-semibold">{preset.name}</span>
                  <Badge
                    variant="outline"
                    className={`h-4 shrink-0 px-1.5 text-[10px] tabular-nums ${
                      vramWarning
                        ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                        : ""
                    }`}
                  >
                    {preset.recommendedVramGb} GB
                  </Badge>
                </div>

                {preset.description && (
                  <p className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                    {preset.description}
                  </p>
                )}

                <div className="mt-auto flex flex-wrap items-center gap-1 pt-0.5">
                  {o.lora_rank != null && (
                    <Badge variant="outline" className="h-4 px-1.5 text-[10px] tabular-nums">
                      r{o.lora_rank}/{o.lora_alpha ?? o.lora_rank}
                    </Badge>
                  )}
                  {o.steps != null && (
                    <Badge variant="outline" className="h-4 px-1.5 text-[10px] tabular-nums">
                      {o.steps} steps
                    </Badge>
                  )}
                  {o.resolution && o.resolution.length > 0 && (
                    <Badge variant="outline" className="h-4 px-1.5 text-[10px] tabular-nums">
                      {o.resolution.join("/")}px
                    </Badge>
                  )}
                </div>
              </button>

              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={`Delete preset ${preset.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(preset.id);
                }}
                className="absolute top-2 right-2 size-6 text-muted-foreground opacity-70 hover:bg-destructive/10 hover:text-destructive hover:opacity-100"
              >
                <Trash2 className="size-3" />
              </Button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
