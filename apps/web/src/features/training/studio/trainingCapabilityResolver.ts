import { pickRecommendedOption } from "@/hooks/useHardwareCapabilities";
import type {
  HardwareCapabilitiesResponse,
  OptionCapability,
  TrainingConfig,
  TrainingPresetsResponse,
} from "@/lib/api";

type TrainingModelInfo = TrainingPresetsResponse["models"][number];
import {
  buildCommunityPresetConfigPatch,
  partitionCommunityPresetsForModel,
  pickRecommendedCommunityPreset,
} from "./communityPresets";
import { applyBaseModelSelection, resolveCustomModelArch } from "./trainingConfigHelpers";
import type { ModelMemoryProfile } from "./trainingMemoryProfile";
import { clampLoraDimension } from "./trainingParamLimits";
import {
  buildTrainingPresetOverrides,
  getDefaultTrainingPresetId,
  isPresetForModality,
  resolveModelMemoryProfile,
  resolveModelSafeRankLimit,
  type TrainingHardwareContext,
  type TrainingTaskPresetId,
} from "./trainingTaskPresets";

export function shouldAutoManageMemory(
  effectiveHideUnsupported: boolean,
  hardware: HardwareCapabilitiesResponse["hardware"] | undefined,
): boolean {
  if (!effectiveHideUnsupported || !hardware) return false;
  return (
    hardware.gpu_vendor === "cpu" ||
    (hardware.gpu_vendor !== "apple" &&
      hardware.vram_total_mb > 0 &&
      hardware.vram_total_mb < 14.5 * 1024) ||
    (hardware.gpu_vendor === "apple" &&
      hardware.ram_total_mb > 0 &&
      hardware.ram_total_mb < 32 * 1024)
  );
}

export function resolveEffectiveOption<T extends string>(
  visible: ReadonlyArray<{ value: string }>,
  capMap: Map<string, OptionCapability>,
  current: T,
): T {
  if (visible.some((item) => item.value === current)) {
    return current;
  }
  return (pickRecommendedOption(visible, capMap) ?? current) as T;
}

export function buildMemoryProfilePatch(
  recommendedMemory: ModelMemoryProfile,
  modality: "image" | "video",
): Partial<TrainingConfig> {
  return {
    dtype: recommendedMemory.dtype,
    optimizer: recommendedMemory.optimizer,
    quantize: recommendedMemory.quantize,
    low_vram: recommendedMemory.low_vram,
    gradient_checkpointing: recommendedMemory.gradient_checkpointing,
    cache_text_embeddings: recommendedMemory.cache_text_embeddings,
    batch_size: recommendedMemory.batch_size,
    gradient_accumulation: recommendedMemory.gradient_accumulation,
    preview_mode: recommendedMemory.preview_mode,
    ...(modality === "video" && recommendedMemory.video_cache_latents !== undefined
      ? { video_cache_latents: recommendedMemory.video_cache_latents }
      : {}),
  };
}

interface ComputeBaseModelSelectionPlanParams {
  modelId: NonNullable<TrainingConfig["base_model"]>;
  presetsData: TrainingPresetsResponse | null;
  modality: "image" | "video";
  hardwareContext: TrainingHardwareContext;
  effectiveHideUnsupported: boolean;
  activeTaskPresetId: TrainingTaskPresetId | null;
  datasetItemCount?: number;
}

export function computeBaseModelSelectionPlan({
  modelId,
  presetsData,
  modality,
  hardwareContext,
  effectiveHideUnsupported,
  activeTaskPresetId,
  datasetItemCount,
}: ComputeBaseModelSelectionPlanParams) {
  const nextModel = (presetsData?.models ?? []).find((m) => m.id === modelId);
  const nextPartition = partitionCommunityPresetsForModel(presetsData?.community_presets ?? [], {
    modality,
    modelId,
    modelGroup: nextModel?.group,
    hw: hardwareContext,
    hideUnsupported: effectiveHideUnsupported,
  });
  const bestPreset = pickRecommendedCommunityPreset(
    nextPartition.visible,
    modelId,
    hardwareContext,
  );
  const fallbackRecipeId =
    activeTaskPresetId && isPresetForModality(activeTaskPresetId, modality)
      ? activeTaskPresetId
      : getDefaultTrainingPresetId(modality);

  const applyToConfig = (prev: TrainingConfig): TrainingConfig => {
    const withModel = applyBaseModelSelection(prev, nextModel, modelId, modality);
    const nextArch =
      modelId === "custom"
        ? resolveCustomModelArch(withModel.custom_model_arch, modality)
        : withModel.custom_model_arch;

    if (bestPreset) {
      const nextMemory = resolveModelMemoryProfile(
        nextModel,
        nextArch,
        modality,
        hardwareContext,
        false,
      );
      const nextRankCap = resolveModelSafeRankLimit(
        nextModel,
        nextArch,
        modality,
        hardwareContext,
        effectiveHideUnsupported,
      );
      const patch = buildCommunityPresetConfigPatch(bestPreset, {
        modality,
        datasetItemCount,
        recommendedMemory: nextMemory,
        autoTuneMemory: effectiveHideUnsupported,
      });
      const merged = { ...withModel, ...patch, preset_id: bestPreset.id };
      return {
        ...merged,
        lora_rank: clampLoraDimension(merged.lora_rank ?? 16, nextRankCap),
        lora_alpha: clampLoraDimension(merged.lora_alpha ?? 16, nextRankCap),
      };
    }

    const overrides = buildTrainingPresetOverrides({
      presetId: fallbackRecipeId,
      model: nextModel,
      customArch: nextArch,
      modality,
      hw: hardwareContext,
      hideUnsupported: effectiveHideUnsupported,
      datasetItemCount,
    });
    return { ...withModel, ...overrides, preset_id: null };
  };

  return { bestPreset, fallbackRecipeId, applyToConfig };
}

interface ComputeSmartDefaultPlanParams {
  presetsData: TrainingPresetsResponse;
  visibleModels: ReadonlyArray<TrainingModelInfo & { value: string }>;
  baseModelCapMap: Map<string, OptionCapability>;
  configBaseModel: TrainingConfig["base_model"];
  configCustomModelArch: TrainingConfig["custom_model_arch"];
  modality: "image" | "video";
  hardwareContext: TrainingHardwareContext;
  effectiveHideUnsupported: boolean;
  datasetItemCount?: number;
}

export function computeSmartDefaultPlan({
  presetsData,
  visibleModels,
  baseModelCapMap,
  configBaseModel,
  configCustomModelArch,
  modality,
  hardwareContext,
  effectiveHideUnsupported,
  datasetItemCount,
}: ComputeSmartDefaultPlanParams) {
  const defaultPresetId = getDefaultTrainingPresetId(modality);
  const chosenModelId = (pickRecommendedOption(visibleModels, baseModelCapMap) ??
    configBaseModel) as NonNullable<TrainingConfig["base_model"]>;
  const chosenModel = presetsData.models.find((m) => m.id === chosenModelId);
  const chosenCustomArch =
    chosenModelId === "custom"
      ? resolveCustomModelArch(configCustomModelArch, modality)
      : undefined;
  const initialPartition = partitionCommunityPresetsForModel(presetsData.community_presets ?? [], {
    modality,
    modelId: chosenModelId,
    modelGroup: chosenModel?.group,
    hw: hardwareContext,
    hideUnsupported: effectiveHideUnsupported,
  });
  const bestPreset = pickRecommendedCommunityPreset(
    initialPartition.visible,
    chosenModelId,
    hardwareContext,
  );
  const initialMemory = resolveModelMemoryProfile(
    chosenModel,
    chosenCustomArch,
    modality,
    hardwareContext,
    false,
  );
  const initialRankCap = resolveModelSafeRankLimit(
    chosenModel,
    chosenCustomArch,
    modality,
    hardwareContext,
    effectiveHideUnsupported,
  );
  const patch = bestPreset
    ? buildCommunityPresetConfigPatch(bestPreset, {
        modality,
        datasetItemCount,
        recommendedMemory: initialMemory,
        autoTuneMemory: effectiveHideUnsupported,
      })
    : buildTrainingPresetOverrides({
        presetId: defaultPresetId,
        model: chosenModel,
        customArch: chosenCustomArch,
        modality,
        hw: hardwareContext,
        hideUnsupported: effectiveHideUnsupported,
        datasetItemCount,
      });

  return {
    defaultPresetId,
    bestPreset,
    applyToConfig: (prev: TrainingConfig): TrainingConfig => {
      const merged = {
        ...applyBaseModelSelection(prev, chosenModel, chosenModelId, modality),
        ...(chosenModelId === "custom" ? { custom_model_arch: chosenCustomArch } : {}),
        ...patch,
        preset_id: bestPreset ? bestPreset.id : null,
      };
      if (bestPreset) {
        return {
          ...merged,
          lora_rank: clampLoraDimension(merged.lora_rank ?? 16, initialRankCap),
          lora_alpha: clampLoraDimension(merged.lora_alpha ?? 16, initialRankCap),
        };
      }
      return merged;
    },
  };
}
