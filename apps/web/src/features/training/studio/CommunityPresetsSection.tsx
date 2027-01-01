import { EyeOff } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { SettingsScope } from "@/features/settings/SettingsModal";
import type { CommunityPreset } from "@/lib/api";
import type { EvaluatedCommunityPreset } from "./communityPresets";
import { recommendStepsForDataset } from "./trainingConfigHelpers";

interface CommunityPresetsSectionProps {
  presets: readonly EvaluatedCommunityPreset[];
  activeCommunityPresetId: string | null;
  overriddenPresetIds?: ReadonlySet<string>;
  selectedModelLabel: string;
  modality?: "image" | "video";
  datasetItemCount?: number;
  hiddenCount: number;
  hiddenVramSummary: string | null;
  hideUnsupported: boolean;
  onApplyCommunityPreset: (preset: CommunityPreset) => void;
  onOpenSettings?: (scope: SettingsScope) => void;
}

export function CommunityPresetsSection({
  presets,
  activeCommunityPresetId,
  overriddenPresetIds,
  selectedModelLabel,
  modality = "image",
  datasetItemCount,
  hiddenCount,
  hiddenVramSummary,
  hideUnsupported,
  onApplyCommunityPreset,
  onOpenSettings,
}: CommunityPresetsSectionProps) {
  if (presets.length === 0 && hiddenCount === 0) return null;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5">
            <p className="text-xs font-medium text-foreground">Registry Presets</p>
            <Badge variant="secondary" className="h-4 px-1.5 text-[10px] tabular-nums">
              {presets.length}
            </Badge>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Curated presets synced from the registry matching {selectedModelLabel}.
          </p>
        </div>

        {hideUnsupported && hiddenCount > 0 && (
          <button
            type="button"
            title={`Showing presets compatible with your GPU. ${hiddenCount} higher-VRAM ${hiddenCount === 1 ? "preset is" : "presets are"} hidden${hiddenVramSummary ? ` (${hiddenVramSummary})` : ""}. Click to open Settings → Advanced Mode.`}
            onClick={() => onOpenSettings?.("general")}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded px-1 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <EyeOff className="size-3 shrink-0" aria-hidden="true" />
            <span>
              {hiddenCount} hidden{hiddenVramSummary ? ` (${hiddenVramSummary})` : ""} · Advanced →
            </span>
          </button>
        )}
      </div>

      {presets.length === 0 && hiddenCount > 0 ? (
        <div className="rounded-lg border border-border/70 bg-muted/20 px-3 py-2.5 text-[11px] leading-snug text-muted-foreground">
          No registry presets match your GPU VRAM for {selectedModelLabel}. Auto-tuned defaults are
          active below, or enable Advanced Mode to view {hiddenCount} higher-VRAM{" "}
          {hiddenCount === 1 ? "preset" : "presets"}
          {hiddenVramSummary ? ` (${hiddenVramSummary})` : ""}.
        </div>
      ) : (
        <div className="grid gap-2.5 sm:grid-cols-2">
          {presets.map(({ preset, support, reason }) => {
            const active = activeCommunityPresetId === preset.id;
            const isUnsupported = support === "unsupported";
            const o = preset.overrides ?? {};
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={active}
                title={reason}
                onClick={() => onApplyCommunityPreset(preset)}
                className={`flex cursor-pointer flex-col gap-1.5 rounded-lg border p-3 text-left transition outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  active
                    ? "border-primary bg-primary/10 ring-1 ring-primary"
                    : isUnsupported
                      ? "border-amber-500/40 bg-amber-500/5 opacity-85 hover:border-amber-500/60"
                      : "border-border bg-muted/20 hover:border-foreground/25 hover:bg-muted/40"
                }`}
              >
                <div className="flex w-full items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-xs font-semibold">{preset.name}</span>
                    {overriddenPresetIds?.has(preset.id) && (
                      <Badge
                        variant="outline"
                        className="ml-1.5 h-4 border-amber-500/40 bg-amber-500/10 px-1 text-[9px] font-medium text-amber-700 dark:text-amber-300"
                      >
                        Edited
                      </Badge>
                    )}
                    {preset.author && (
                      <span className="ml-1.5 text-[10px] text-muted-foreground">
                        by {preset.author}
                      </span>
                    )}
                  </div>
                  <Badge
                    variant="outline"
                    className={`h-4 shrink-0 px-1.5 text-[10px] tabular-nums ${
                      isUnsupported
                        ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                        : ""
                    }`}
                  >
                    {preset.recommended_vram_gb} GB
                  </Badge>
                </div>

                <p className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                  {isUnsupported && reason ? reason : preset.description}
                </p>

                <div className="mt-auto flex flex-wrap items-center gap-1 pt-0.5">
                  {o.lora_rank != null && (
                    <Badge variant="outline" className="h-4 px-1.5 text-[10px] tabular-nums">
                      r{o.lora_rank}/{o.lora_alpha ?? o.lora_rank}
                    </Badge>
                  )}
                  {o.steps != null &&
                    (() => {
                      const displaySteps =
                        modality === "image" && datasetItemCount && datasetItemCount > 0
                          ? recommendStepsForDataset(datasetItemCount, o.steps)
                          : o.steps;
                      return (
                        <Badge
                          variant="outline"
                          title={
                            displaySteps !== o.steps
                              ? `Auto-scaled for ${datasetItemCount} images (preset base: ${o.steps} steps)`
                              : undefined
                          }
                          className="h-4 px-1.5 text-[10px] tabular-nums"
                        >
                          {displaySteps} steps
                        </Badge>
                      );
                    })()}
                  {o.resolution != null && o.resolution.length > 0 && (
                    <Badge variant="outline" className="h-4 px-1.5 text-[10px] tabular-nums">
                      {o.resolution.join("/")}px
                    </Badge>
                  )}
                  {(preset.tags ?? []).slice(0, 2).map((tag) => (
                    <Badge key={tag} variant="secondary" className="h-4 px-1.5 text-[10px]">
                      {tag}
                    </Badge>
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
