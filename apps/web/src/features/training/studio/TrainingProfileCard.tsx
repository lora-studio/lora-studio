import { Check, Cpu, MoreHorizontal, Pencil, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import {
  PresetEditorDialog,
  type PresetMetaDraft,
} from "@/features/dataset/shared/PresetEditorDialog";
import type { SettingsScope } from "@/features/settings/SettingsModal";
import type { TrainingConfig } from "@/lib/api";
import type { EditableCommunityPreset, EvaluatedCommunityPreset } from "./communityPresets";
import { CommunityPresetsSection } from "./CommunityPresetsSection";
import { formatQuantizationBadgeLabel } from "./trainingConfigHelpers";
import type { TrainingTaskPresetId } from "./trainingTaskPresets";
import { TrainingUserPresetsSection } from "./TrainingUserPresetsSection";
import type { TrainingCustomPreset } from "./useTrainingEditablePresets";

interface TrainingProfileCardProps {
  modality: "image" | "video";
  datasetItemCount?: number;
  effectiveHideUnsupported: boolean;
  activeTaskPresetId: TrainingTaskPresetId | null;
  communityPresets: readonly EvaluatedCommunityPreset[];
  overriddenCommunityIds?: ReadonlySet<string>;
  hiddenCommunityPresetsCount: number;
  hiddenCommunityVramSummary: string | null;
  activeCommunityPresetId: string | null;
  customPresets: readonly TrainingCustomPreset[];
  availableVramGb: number;
  hasUnsavedPresetChanges: boolean;
  savingPreset: boolean;
  isActiveCustomPreset: boolean;
  isActiveOverridden: boolean;
  activePresetName?: string;
  activePresetDescription?: string;
  onApplyCommunityPreset: (preset: EditableCommunityPreset) => void;
  onApplyCustomPreset: (preset: TrainingCustomPreset) => void;
  onSaveActivePreset: () => Promise<void>;
  onSaveAsNewPreset: (meta: PresetMetaDraft) => Promise<void>;
  onRenameActivePreset: (meta: PresetMetaDraft) => Promise<void>;
  onResetActivePreset: () => Promise<void>;
  onDeleteCustomPreset: (presetId: string) => Promise<void>;
  onOpenSettings?: (scope: SettingsScope) => void;
  autoManageMemory: boolean;
  memoryAutoTuned: boolean;
  onAutoTuneMemory: () => void;
  targetLabel: string;
  selectedBaseModelName?: string;
  selectedBaseModelQtype?: string | null;
  effectiveBaseModel: NonNullable<TrainingConfig["base_model"]>;
  effectiveDtype: NonNullable<TrainingConfig["dtype"]>;
  effectiveOptimizer: NonNullable<TrainingConfig["optimizer"]>;
  effectivePreviewMode: NonNullable<TrainingConfig["preview_mode"]>;
  config: TrainingConfig;
  headerNotice?: ReactNode;
}

export function TrainingProfileCard({
  modality,
  datasetItemCount,
  effectiveHideUnsupported,
  activeTaskPresetId,
  communityPresets,
  overriddenCommunityIds,
  hiddenCommunityPresetsCount,
  hiddenCommunityVramSummary,
  activeCommunityPresetId,
  customPresets,
  availableVramGb,
  hasUnsavedPresetChanges,
  savingPreset,
  isActiveCustomPreset,
  isActiveOverridden,
  activePresetName,
  activePresetDescription,
  onApplyCommunityPreset,
  onApplyCustomPreset,
  onSaveActivePreset,
  onSaveAsNewPreset,
  onRenameActivePreset,
  onResetActivePreset,
  onDeleteCustomPreset,
  onOpenSettings,
  autoManageMemory,
  memoryAutoTuned,
  onAutoTuneMemory,
  targetLabel,
  selectedBaseModelName,
  selectedBaseModelQtype,
  effectiveBaseModel,
  effectiveDtype,
  effectiveOptimizer,
  effectivePreviewMode,
  config,
  headerNotice,
}: TrainingProfileCardProps) {
  const [editorMode, setEditorMode] = useState<"create" | "edit" | null>(null);
  const modelLabel = selectedBaseModelName ?? effectiveBaseModel;
  const resolutionLabel =
    modality === "video"
      ? `${(config.resolution ?? []).join(" / ")}px · ${config.video_num_frames ?? 49}f @ ${config.video_fps ?? 16}fps`
      : `${(config.resolution ?? []).join(" / ")}px`;
  const hasSelectedPreset = Boolean(activeCommunityPresetId && activePresetName);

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
            {hasSelectedPreset && hasUnsavedPresetChanges && (
              <Badge
                variant="outline"
                className="h-5 border-amber-500/40 bg-amber-500/10 px-1.5 text-[10px] font-medium text-amber-700 dark:text-amber-300"
              >
                Modified
              </Badge>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {headerNotice}
            {hasSelectedPreset && hasUnsavedPresetChanges && (
              <Button
                type="button"
                size="xs"
                variant="secondary"
                disabled={savingPreset}
                onClick={() => void onSaveActivePreset()}
                className="h-6 gap-1 px-2 text-[11px]"
              >
                {savingPreset ? <Spinner className="size-3" /> : <Save className="size-3" />}
                Save
              </Button>
            )}
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={savingPreset}
              onClick={() => setEditorMode("create")}
              className="h-6 gap-1 px-2 text-[11px]"
            >
              <Plus className="size-3" />
              Save New
            </Button>
            {hasSelectedPreset && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      disabled={savingPreset}
                      aria-label="Training preset actions"
                      className="size-6"
                    />
                  }
                >
                  <MoreHorizontal className="size-3.5" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuItem onClick={() => setEditorMode("edit")}>
                    <Pencil className="size-3.5" />
                    Edit name &amp; description...
                  </DropdownMenuItem>
                  {isActiveOverridden && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => void onResetActivePreset()}>
                        <RotateCcw className="size-3.5" />
                        Reset to default
                      </DropdownMenuItem>
                    </>
                  )}
                  {isActiveCustomPreset && activeCommunityPresetId && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        variant="destructive"
                        onClick={() => void onDeleteCustomPreset(activeCommunityPresetId)}
                      >
                        <Trash2 className="size-3.5" />
                        Delete preset
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
        <CardDescription className="text-xs">
          Tuned for <span className="font-medium text-foreground">{modelLabel}</span> on{" "}
          {targetLabel}. Save custom presets or edit any registry preset directly.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-3.5">
        <TrainingUserPresetsSection
          presets={customPresets}
          activePresetId={activeCommunityPresetId}
          availableVramGb={availableVramGb}
          onApply={onApplyCustomPreset}
          onDelete={(id) => void onDeleteCustomPreset(id)}
        />

        <CommunityPresetsSection
          presets={communityPresets}
          activeCommunityPresetId={activeCommunityPresetId}
          overriddenPresetIds={overriddenCommunityIds}
          selectedModelLabel={modelLabel}
          modality={modality}
          datasetItemCount={datasetItemCount}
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
              {formatQuantizationBadgeLabel(
                config.quantize,
                config.quantization_precision,
                selectedBaseModelQtype,
              )}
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
      </CardContent>

      {editorMode && (
        <PresetEditorDialog
          open
          mode={editorMode}
          saving={savingPreset}
          initialName={editorMode === "edit" ? (activePresetName ?? "") : ""}
          initialDescription={editorMode === "edit" ? (activePresetDescription ?? "") : ""}
          onClose={() => setEditorMode(null)}
          onSubmit={async (meta) => {
            if (editorMode === "create") {
              await onSaveAsNewPreset(meta);
            } else {
              await onRenameActivePreset(meta);
            }
          }}
        />
      )}
    </Card>
  );
}
