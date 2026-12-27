import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import type { CommunityPreset, TrainingConfig } from "@/lib/api";
import { recommendCheckpointCount } from "./trainingConfigHelpers";

export function filterCommunityPresetsForModel(
  presets: readonly CommunityPreset[],
  modality: "image" | "video",
  modelId: string,
  modelGroup: string | undefined,
): CommunityPreset[] {
  const matching = presets.filter((preset) => {
    if (preset.modality !== modality) return false;
    const targetModels = preset.target_models ?? [];
    const targetGroups = preset.target_groups ?? [];
    if (targetModels.length === 0 && targetGroups.length === 0) return true;
    if (targetModels.includes(modelId)) return true;
    return Boolean(modelGroup) && targetGroups.includes(modelGroup ?? "");
  });

  return matching.toSorted((a, b) => {
    const aExact = (a.target_models ?? []).includes(modelId) ? 0 : 1;
    const bExact = (b.target_models ?? []).includes(modelId) ? 0 : 1;
    if (aExact !== bExact) return aExact - bExact;
    if (a.recommended_vram_gb !== b.recommended_vram_gb) {
      return a.recommended_vram_gb - b.recommended_vram_gb;
    }
    return a.name.localeCompare(b.name);
  });
}

export function buildCommunityPresetConfigPatch(
  preset: CommunityPreset,
  modality: "image" | "video",
  datasetItemCount?: number,
): Partial<TrainingConfig> {
  const o = preset.overrides ?? {};
  const patch: Partial<TrainingConfig> = {};
  if (o.lora_rank != null) patch.lora_rank = o.lora_rank;
  if (o.lora_alpha != null) patch.lora_alpha = o.lora_alpha;
  if (o.steps != null) {
    patch.steps = o.steps;
    patch.checkpoint_count = recommendCheckpointCount(datasetItemCount, o.steps);
  }
  if (o.learning_rate != null) patch.learning_rate = o.learning_rate;
  if (o.batch_size != null) patch.batch_size = o.batch_size;
  if (o.gradient_accumulation != null) patch.gradient_accumulation = o.gradient_accumulation;
  if (o.resolution != null && o.resolution.length > 0) patch.resolution = [...o.resolution];
  if (o.optimizer != null) patch.optimizer = o.optimizer;
  if (o.dtype != null) patch.dtype = o.dtype;
  if (o.quantize != null) patch.quantize = o.quantize;
  if (o.low_vram != null) patch.low_vram = o.low_vram;
  if (o.gradient_checkpointing != null) patch.gradient_checkpointing = o.gradient_checkpointing;
  if (o.cache_text_embeddings != null) patch.cache_text_embeddings = o.cache_text_embeddings;
  if (o.preview_mode != null) patch.preview_mode = o.preview_mode;
  if (o.video_num_frames != null) patch.video_num_frames = o.video_num_frames;
  if (o.video_fps != null) {
    patch.video_fps = o.video_fps;
    if (modality === "video") patch.sample_fps = o.video_fps;
  }
  return patch;
}

interface CommunityPresetsSectionProps {
  presets: readonly CommunityPreset[];
  activeCommunityPresetId: string | null;
  selectedModelLabel: string;
  availableVramMb: number;
  isRemoteTarget: boolean;
  onApplyCommunityPreset: (preset: CommunityPreset) => void;
}

export function CommunityPresetsSection({
  presets,
  activeCommunityPresetId,
  selectedModelLabel,
  availableVramMb,
  isRemoteTarget,
  onApplyCommunityPreset,
}: CommunityPresetsSectionProps) {
  if (presets.length === 0) return null;

  const detectedVramGb = availableVramMb > 0 ? availableVramMb / 1024 : 0;

  return (
    <>
      <Separator />
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5">
              <p className="text-xs font-medium text-foreground">Community Presets</p>
              <Badge variant="secondary" className="h-4 px-1.5 text-[10px] tabular-nums">
                {presets.length}
              </Badge>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Curated presets synced from the registry matching {selectedModelLabel}.
            </p>
          </div>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2">
          {presets.map((preset) => {
            const active = activeCommunityPresetId === preset.id;
            const exceedsVram =
              !isRemoteTarget &&
              detectedVramGb > 0 &&
              detectedVramGb + 0.5 < preset.recommended_vram_gb;
            const o = preset.overrides ?? {};
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={active}
                onClick={() => onApplyCommunityPreset(preset)}
                className={`flex cursor-pointer flex-col gap-1.5 rounded-lg border p-3 text-left transition outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  active
                    ? "border-primary bg-primary/10 ring-1 ring-primary"
                    : "border-border bg-muted/20 hover:border-foreground/25 hover:bg-muted/40"
                }`}
              >
                <div className="flex w-full items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-xs font-semibold">{preset.name}</span>
                    {preset.author && (
                      <span className="ml-1.5 text-[10px] text-muted-foreground">
                        by {preset.author}
                      </span>
                    )}
                  </div>
                  <Badge
                    variant="outline"
                    className={`h-4 shrink-0 px-1.5 text-[10px] tabular-nums ${
                      exceedsVram
                        ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                        : ""
                    }`}
                  >
                    {preset.recommended_vram_gb} GB
                  </Badge>
                </div>

                <p className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                  {preset.description}
                </p>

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
      </div>
    </>
  );
}
