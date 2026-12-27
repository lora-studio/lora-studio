import { Check, Cpu, Zap } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { SettingsScope } from "@/features/settings/SettingsModal";
import type { CommunityPreset, TrainingConfig } from "@/lib/api";
import type { EvaluatedCommunityPreset } from "./communityPresets";
import { CommunityPresetsSection } from "./CommunityPresetsSection";
import type { TrainingTaskPresetId } from "./trainingTaskPresets";

interface TrainingProfileCardProps {
  modality: "image" | "video";
  effectiveHideUnsupported: boolean;
  activeTaskPresetId: TrainingTaskPresetId | null;
  isQuickTestActive: boolean;
  onToggleQuickTest: () => void;
  communityPresets: readonly EvaluatedCommunityPreset[];
  hiddenCommunityPresetsCount: number;
  hiddenCommunityVramSummary: string | null;
  activeCommunityPresetId: string | null;
  onApplyCommunityPreset: (preset: CommunityPreset) => void;
  onOpenSettings?: (scope: SettingsScope) => void;
  autoManageMemory: boolean;
  memoryAutoTuned: boolean;
  onAutoTuneMemory: () => void;
  targetLabel: string;
  selectedBaseModelName?: string;
  effectiveBaseModel: NonNullable<TrainingConfig["base_model"]>;
  effectiveDtype: NonNullable<TrainingConfig["dtype"]>;
  effectiveOptimizer: NonNullable<TrainingConfig["optimizer"]>;
  effectivePreviewMode: NonNullable<TrainingConfig["preview_mode"]>;
  config: TrainingConfig;
  headerNotice?: ReactNode;
}

export function TrainingProfileCard({
  modality,
  effectiveHideUnsupported,
  activeTaskPresetId,
  isQuickTestActive,
  onToggleQuickTest,
  communityPresets,
  hiddenCommunityPresetsCount,
  hiddenCommunityVramSummary,
  activeCommunityPresetId,
  onApplyCommunityPreset,
  onOpenSettings,
  autoManageMemory,
  memoryAutoTuned,
  onAutoTuneMemory,
  targetLabel,
  selectedBaseModelName,
  effectiveBaseModel,
  effectiveDtype,
  effectiveOptimizer,
  effectivePreviewMode,
  config,
  headerNotice,
}: TrainingProfileCardProps) {
  const modelLabel = selectedBaseModelName ?? effectiveBaseModel;
  const resolutionLabel =
    modality === "video"
      ? `${(config.resolution ?? []).join(" / ")}px · ${config.video_num_frames ?? 49}f @ ${config.video_fps ?? 16}fps`
      : `${(config.resolution ?? []).join(" / ")}px`;

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="text-sm">Training Preset</CardTitle>
            {activeTaskPresetId === null && activeCommunityPresetId === null && (
              <Badge variant="outline" className="h-5 px-1.5 text-[10px] font-medium">
                Custom
              </Badge>
            )}
          </div>
          {headerNotice}
        </div>
        <CardDescription className="text-xs">
          Tuned for <span className="font-medium text-foreground">{modelLabel}</span> on{" "}
          {targetLabel}. Presets adjust training depth &amp; memory without changing your base
          model.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-3.5">
        <CommunityPresetsSection
          presets={communityPresets}
          activeCommunityPresetId={activeCommunityPresetId}
          selectedModelLabel={modelLabel}
          hiddenCount={hiddenCommunityPresetsCount}
          hiddenVramSummary={hiddenCommunityVramSummary}
          hideUnsupported={effectiveHideUnsupported}
          onApplyCommunityPreset={onApplyCommunityPreset}
          onOpenSettings={onOpenSettings}
        />

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/20 px-3 py-2">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <Badge variant="outline" className="h-5 px-2 text-[10px] tabular-nums">
              Rank {config.lora_rank ?? 16}/{config.lora_alpha ?? 16}
            </Badge>
            <Badge variant="outline" className="h-5 px-2 text-[10px] tabular-nums">
              {config.steps ?? 1000} steps
            </Badge>
            <Badge variant="outline" className="h-5 px-2 text-[10px] tabular-nums">
              {resolutionLabel}
            </Badge>
            <Badge variant="outline" className="h-5 px-2 text-[10px]">
              {effectiveDtype} · {effectiveOptimizer}
            </Badge>
            <Badge variant="secondary" className="h-5 px-2 text-[10px]">
              {config.quantize ? "Quantized" : "Full precision"}
            </Badge>
            {config.low_vram && (
              <Badge variant="secondary" className="h-5 px-2 text-[10px]">
                Low-VRAM offload
              </Badge>
            )}
            <Badge variant="outline" className="h-5 px-2 text-[10px]">
              {effectivePreviewMode === "during"
                ? "Live previews"
                : effectivePreviewMode === "off"
                  ? "No previews"
                  : "Post-train"}
            </Badge>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="xs"
              variant="outline"
              aria-pressed={isQuickTestActive}
              title={
                isQuickTestActive
                  ? "Click to restore full preset defaults."
                  : "Fast draft run (~50% steps, rank 8, lower resolution) to verify dataset, captions, and trigger word."
              }
              onClick={onToggleQuickTest}
              className={`h-6 gap-1 px-2 text-[10px] ${
                isQuickTestActive
                  ? "border-primary/50 bg-primary/15 text-primary hover:bg-primary/20"
                  : ""
              }`}
            >
              <Zap className="size-3" aria-hidden="true" />
              {modality === "video" ? "Fast Draft" : "Quick Test"}
            </Button>

            {memoryAutoTuned || autoManageMemory ? (
              <Badge
                variant="outline"
                title="Quantization, offloading, precision, and batch size are automatically tuned for your detected GPU."
                className="h-5 gap-1 border-emerald-500/30 bg-emerald-500/10 px-2 text-[10px] font-medium text-emerald-700 dark:text-emerald-300"
              >
                <Check className="size-2.5" aria-hidden="true" />
                Memory auto-tuned
              </Badge>
            ) : (
              <Button
                type="button"
                size="xs"
                variant="outline"
                title="Restore recommended quantization, offloading, precision, and batch size for this GPU."
                onClick={onAutoTuneMemory}
                className="h-6 gap-1 px-2 text-[10px]"
              >
                <Cpu className="size-3" aria-hidden="true" />
                Reset memory
              </Button>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
