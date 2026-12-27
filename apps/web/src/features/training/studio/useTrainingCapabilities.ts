import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
} from "react";
import {
  filterOptionsByCapability,
  indexCapabilities,
  pickRecommendedOption,
  useHardwareCapabilities,
} from "@/hooks/useHardwareCapabilities";
import type { RemoteServerProbeResponse, TrainingConfig, TrainingPresetsResponse } from "@/lib/api";
import {
  buildCommunityPresetConfigPatch,
  partitionCommunityPresetsForModel,
  pickRecommendedCommunityPreset,
} from "./communityPresets";
import {
  applyBaseModelSelection,
  DTYPE_OPTIONS,
  OPTIMIZER_OPTIONS,
  PREVIEW_MODE_OPTIONS,
  resolveCustomModelArch,
} from "./trainingConfigHelpers";
import {
  clampLearningRate,
  clampLoraDimension,
  DEFAULT_LEARNING_RATE,
  resolveLoraDimensionLimits,
} from "./trainingParamLimits";
import {
  buildTrainingPresetOverrides,
  getDefaultTrainingPresetId,
  getQuickTestPresetId,
  isMemoryProfileMatched,
  isPresetForModality,
  resolveModelMemoryProfile,
  resolveModelSafeRankLimit,
  resolveTrainingHardwareContext,
  type TrainingTaskPresetId,
} from "./trainingTaskPresets";

interface UseTrainingCapabilitiesParams {
  isActiveTab: boolean;
  modality: "image" | "video";
  presetsData: TrainingPresetsResponse | null;
  remoteProbe?: RemoteServerProbeResponse | null;
  datasetItemCount?: number;
  config: TrainingConfig;
  setConfig: Dispatch<SetStateAction<TrainingConfig>>;
  activeTaskPresetId: TrainingTaskPresetId | null;
  setActiveTaskPresetId: Dispatch<SetStateAction<TrainingTaskPresetId | null>>;
  setActiveCommunityPresetId: Dispatch<SetStateAction<string | null>>;
  appliedSmartDefaultRef: RefObject<boolean>;
}

export function useTrainingCapabilities({
  isActiveTab,
  modality,
  presetsData,
  remoteProbe,
  datasetItemCount,
  config,
  setConfig,
  activeTaskPresetId,
  setActiveTaskPresetId,
  setActiveCommunityPresetId,
  appliedSmartDefaultRef,
}: UseTrainingCapabilitiesParams) {
  const { capabilities, hideUnsupported } = useHardwareCapabilities(isActiveTab);

  const isRemoteTarget = config.engine === "remote";
  const effectiveHideUnsupported = hideUnsupported && !isRemoteTarget;

  const supportsBnb = useMemo(
    () =>
      !capabilities?.training.optimizers?.some(
        (o) => o.id === "adamw8bit" && o.support === "unsupported",
      ),
    [capabilities],
  );

  const hardwareContext = useMemo(
    () =>
      resolveTrainingHardwareContext({
        hardware: capabilities?.hardware,
        remoteProbe,
        isRemote: isRemoteTarget,
        supportsBnb,
      }),
    [capabilities?.hardware, isRemoteTarget, remoteProbe, supportsBnb],
  );

  const baseModelCapMap = useMemo(
    () => indexCapabilities(isRemoteTarget ? undefined : capabilities?.training.base_models),
    [capabilities, isRemoteTarget],
  );
  const dtypeCapMap = useMemo(
    () => indexCapabilities(isRemoteTarget ? undefined : capabilities?.training.dtypes),
    [capabilities, isRemoteTarget],
  );
  const optimizerCapMap = useMemo(
    () => indexCapabilities(isRemoteTarget ? undefined : capabilities?.training.optimizers),
    [capabilities, isRemoteTarget],
  );
  const previewModeCapMap = useMemo(
    () => indexCapabilities(isRemoteTarget ? undefined : capabilities?.training.preview_modes),
    [capabilities, isRemoteTarget],
  );

  const filteredModels = useMemo(() => {
    const modalityModels = (presetsData?.models ?? []).filter((m) => {
      const mMod = m.modality ?? "image";
      return mMod === modality || mMod === "both";
    });
    const wrapped = modalityModels.map((m) => ({ ...m, value: m.id }));
    return filterOptionsByCapability(wrapped, baseModelCapMap, effectiveHideUnsupported);
  }, [baseModelCapMap, effectiveHideUnsupported, modality, presetsData?.models]);

  const filteredDtypes = useMemo(
    () => filterOptionsByCapability(DTYPE_OPTIONS, dtypeCapMap, effectiveHideUnsupported),
    [dtypeCapMap, effectiveHideUnsupported],
  );

  const filteredOptimizers = useMemo(
    () => filterOptionsByCapability(OPTIMIZER_OPTIONS, optimizerCapMap, effectiveHideUnsupported),
    [effectiveHideUnsupported, optimizerCapMap],
  );

  const filteredPreviewModes = useMemo(
    () =>
      filterOptionsByCapability(PREVIEW_MODE_OPTIONS, previewModeCapMap, effectiveHideUnsupported),
    [effectiveHideUnsupported, previewModeCapMap],
  );

  const effectiveBaseModel = (
    filteredModels.visible.length === 0 ||
    filteredModels.visible.some((m) => m.id === config.base_model)
      ? config.base_model
      : (pickRecommendedOption(filteredModels.visible, baseModelCapMap) ?? config.base_model)
  ) as NonNullable<TrainingConfig["base_model"]>;

  const effectiveDtype = (
    filteredDtypes.visible.some((d) => d.value === (config.dtype ?? "bf16"))
      ? (config.dtype ?? "bf16")
      : (pickRecommendedOption(filteredDtypes.visible, dtypeCapMap) ?? config.dtype ?? "bf16")
  ) as NonNullable<TrainingConfig["dtype"]>;

  const effectiveOptimizer = (
    filteredOptimizers.visible.some((o) => o.value === (config.optimizer ?? "adamw8bit"))
      ? (config.optimizer ?? "adamw8bit")
      : (pickRecommendedOption(filteredOptimizers.visible, optimizerCapMap) ??
        config.optimizer ??
        "adamw8bit")
  ) as NonNullable<TrainingConfig["optimizer"]>;

  const effectivePreviewMode = (
    filteredPreviewModes.visible.some((m) => m.value === (config.preview_mode ?? "post_training"))
      ? (config.preview_mode ?? "post_training")
      : (pickRecommendedOption(filteredPreviewModes.visible, previewModeCapMap) ??
        config.preview_mode ??
        "post_training")
  ) as NonNullable<TrainingConfig["preview_mode"]>;

  const effectiveCustomModelArch =
    effectiveBaseModel === "custom"
      ? resolveCustomModelArch(config.custom_model_arch, modality)
      : config.custom_model_arch;

  const selectedModelMeta = useMemo(
    () => (presetsData?.models ?? []).find((m) => m.id === effectiveBaseModel),
    [effectiveBaseModel, presetsData?.models],
  );

  const filteredCommunityPresets = useMemo(
    () =>
      partitionCommunityPresetsForModel(presetsData?.community_presets ?? [], {
        modality,
        modelId: effectiveBaseModel,
        modelGroup: selectedModelMeta?.group,
        hw: hardwareContext,
        hideUnsupported: effectiveHideUnsupported,
      }),
    [
      effectiveBaseModel,
      effectiveHideUnsupported,
      hardwareContext,
      modality,
      presetsData?.community_presets,
      selectedModelMeta?.group,
    ],
  );

  const autoManageMemory =
    effectiveHideUnsupported &&
    Boolean(capabilities?.hardware) &&
    (capabilities!.hardware.gpu_vendor === "cpu" ||
      (capabilities!.hardware.gpu_vendor !== "apple" &&
        capabilities!.hardware.vram_total_mb > 0 &&
        capabilities!.hardware.vram_total_mb < 14.5 * 1024) ||
      (capabilities!.hardware.gpu_vendor === "apple" &&
        capabilities!.hardware.ram_total_mb > 0 &&
        capabilities!.hardware.ram_total_mb < 32 * 1024));

  const maxSafeRank = useMemo(
    () =>
      resolveModelSafeRankLimit(
        selectedModelMeta,
        effectiveCustomModelArch,
        modality,
        hardwareContext,
        effectiveHideUnsupported,
      ),
    [
      effectiveCustomModelArch,
      effectiveHideUnsupported,
      hardwareContext,
      modality,
      selectedModelMeta,
    ],
  );

  const loraLimits = useMemo(
    () =>
      resolveLoraDimensionLimits(Boolean(capabilities) && effectiveHideUnsupported, maxSafeRank),
    [capabilities, effectiveHideUnsupported, maxSafeRank],
  );

  const effectiveLoraRank = clampLoraDimension(config.lora_rank ?? 16, loraLimits.rankMax);
  const effectiveLoraAlpha = clampLoraDimension(config.lora_alpha ?? 16, loraLimits.alphaMax);
  const effectiveLearningRate = clampLearningRate(config.learning_rate ?? DEFAULT_LEARNING_RATE);

  const recommendedMemory = useMemo(
    () =>
      resolveModelMemoryProfile(
        selectedModelMeta,
        effectiveCustomModelArch,
        modality,
        hardwareContext,
        activeTaskPresetId === "max_quality",
      ),
    [activeTaskPresetId, effectiveCustomModelArch, hardwareContext, modality, selectedModelMeta],
  );

  const handleSelectTaskPreset = useCallback(
    (presetId: TrainingTaskPresetId, overrideHw = hardwareContext) => {
      const overrides = buildTrainingPresetOverrides({
        presetId,
        model: selectedModelMeta,
        customArch: effectiveCustomModelArch,
        modality,
        hw: overrideHw,
        hideUnsupported: overrideHw.isRemote ? false : hideUnsupported,
        datasetItemCount,
      });
      setActiveCommunityPresetId(null);
      setActiveTaskPresetId(presetId);
      setConfig((prev) => ({ ...prev, ...overrides, preset_id: null }));
    },
    [
      datasetItemCount,
      effectiveCustomModelArch,
      hardwareContext,
      hideUnsupported,
      modality,
      selectedModelMeta,
      setActiveCommunityPresetId,
      setActiveTaskPresetId,
      setConfig,
    ],
  );

  const quickTestPresetId = getQuickTestPresetId(modality);
  const isQuickTestActive = activeTaskPresetId === quickTestPresetId;

  const handleToggleQuickTest = useCallback(() => {
    if (isQuickTestActive) {
      const bestPreset = pickRecommendedCommunityPreset(
        filteredCommunityPresets.visible,
        effectiveBaseModel,
        hardwareContext,
      );
      if (bestPreset) {
        const patch = buildCommunityPresetConfigPatch(bestPreset, {
          modality,
          datasetItemCount,
          recommendedMemory,
          autoTuneMemory: effectiveHideUnsupported,
        });
        setActiveCommunityPresetId(bestPreset.id);
        setActiveTaskPresetId(null);
        setConfig((prev) => ({
          ...prev,
          ...patch,
          lora_rank: clampLoraDimension(
            patch.lora_rank ?? prev.lora_rank ?? 16,
            loraLimits.rankMax,
          ),
          lora_alpha: clampLoraDimension(
            patch.lora_alpha ?? prev.lora_alpha ?? 16,
            loraLimits.alphaMax,
          ),
          preset_id: bestPreset.id,
        }));
      } else {
        handleSelectTaskPreset(getDefaultTrainingPresetId(modality));
      }
      return;
    }
    handleSelectTaskPreset(quickTestPresetId);
  }, [
    datasetItemCount,
    effectiveBaseModel,
    effectiveHideUnsupported,
    filteredCommunityPresets.visible,
    handleSelectTaskPreset,
    hardwareContext,
    isQuickTestActive,
    loraLimits.alphaMax,
    loraLimits.rankMax,
    modality,
    quickTestPresetId,
    recommendedMemory,
    setActiveCommunityPresetId,
    setActiveTaskPresetId,
    setConfig,
  ]);

  const handleAutoTuneMemory = useCallback(() => {
    setConfig((prev) => ({
      ...prev,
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
    }));
  }, [modality, recommendedMemory, setConfig]);

  const handleSelectBaseModel = useCallback(
    (modelId: NonNullable<TrainingConfig["base_model"]>) => {
      appliedSmartDefaultRef.current = true;
      const nextModel = (presetsData?.models ?? []).find((m) => m.id === modelId);
      const nextPartition = partitionCommunityPresetsForModel(
        presetsData?.community_presets ?? [],
        {
          modality,
          modelId,
          modelGroup: nextModel?.group,
          hw: hardwareContext,
          hideUnsupported: effectiveHideUnsupported,
        },
      );
      const bestPreset = pickRecommendedCommunityPreset(
        nextPartition.visible,
        modelId,
        hardwareContext,
      );

      if (bestPreset) {
        setActiveCommunityPresetId(bestPreset.id);
        setActiveTaskPresetId(null);
      } else {
        const fallbackRecipeId =
          activeTaskPresetId && isPresetForModality(activeTaskPresetId, modality)
            ? activeTaskPresetId
            : getDefaultTrainingPresetId(modality);
        setActiveCommunityPresetId(null);
        setActiveTaskPresetId(fallbackRecipeId);
      }

      setConfig((prev) => {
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

        const fallbackRecipeId =
          activeTaskPresetId && isPresetForModality(activeTaskPresetId, modality)
            ? activeTaskPresetId
            : getDefaultTrainingPresetId(modality);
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
      });
    },
    [
      activeTaskPresetId,
      datasetItemCount,
      effectiveHideUnsupported,
      hardwareContext,
      modality,
      presetsData?.community_presets,
      presetsData?.models,
      setActiveCommunityPresetId,
      setActiveTaskPresetId,
      setConfig,
      appliedSmartDefaultRef,
    ],
  );

  // Auto-apply recommended base model + best matching registry preset (or recipe fallback)
  useEffect(() => {
    if (appliedSmartDefaultRef.current || !capabilities || !presetsData) return;
    const defaultPresetId = getDefaultTrainingPresetId(modality);
    const chosenModelId = (pickRecommendedOption(filteredModels.visible, baseModelCapMap) ??
      config.base_model) as NonNullable<TrainingConfig["base_model"]>;
    const chosenModel = presetsData.models.find((m) => m.id === chosenModelId);
    const chosenCustomArch =
      chosenModelId === "custom"
        ? resolveCustomModelArch(config.custom_model_arch, modality)
        : undefined;
    const initialPartition = partitionCommunityPresetsForModel(
      presetsData.community_presets ?? [],
      {
        modality,
        modelId: chosenModelId,
        modelGroup: chosenModel?.group,
        hw: hardwareContext,
        hideUnsupported: effectiveHideUnsupported,
      },
    );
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
    const timer = window.setTimeout(() => {
      appliedSmartDefaultRef.current = true;
      if (bestPreset) {
        setActiveCommunityPresetId(bestPreset.id);
        setActiveTaskPresetId(null);
      } else {
        setActiveCommunityPresetId(null);
        setActiveTaskPresetId(defaultPresetId);
      }
      setConfig((prev) => {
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
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [
    appliedSmartDefaultRef,
    baseModelCapMap,
    capabilities,
    config.base_model,
    config.custom_model_arch,
    datasetItemCount,
    effectiveHideUnsupported,
    filteredModels.visible,
    hardwareContext,
    modality,
    presetsData,
    setActiveCommunityPresetId,
    setActiveTaskPresetId,
    setConfig,
  ]);

  useEffect(() => {
    setConfig((prev) => {
      const lora_rank = clampLoraDimension(prev.lora_rank ?? 16, loraLimits.rankMax);
      const lora_alpha = clampLoraDimension(prev.lora_alpha ?? 16, loraLimits.alphaMax);
      const learning_rate = clampLearningRate(prev.learning_rate ?? DEFAULT_LEARNING_RATE);
      if (
        prev.lora_rank === lora_rank &&
        prev.lora_alpha === lora_alpha &&
        prev.learning_rate === learning_rate
      ) {
        return prev;
      }
      return { ...prev, lora_rank, lora_alpha, learning_rate };
    });
  }, [
    config.lora_alpha,
    config.lora_rank,
    config.learning_rate,
    loraLimits.alphaMax,
    loraLimits.rankMax,
    setConfig,
  ]);

  const effectiveConfig = useMemo<TrainingConfig>(
    () => ({
      ...config,
      base_model: effectiveBaseModel,
      custom_model_arch: effectiveCustomModelArch,
      dtype: effectiveDtype,
      optimizer: effectiveOptimizer,
      preview_mode: effectivePreviewMode,
      lora_rank: effectiveLoraRank,
      lora_alpha: effectiveLoraAlpha,
      learning_rate: effectiveLearningRate,
    }),
    [
      config,
      effectiveBaseModel,
      effectiveCustomModelArch,
      effectiveDtype,
      effectiveOptimizer,
      effectivePreviewMode,
      effectiveLoraRank,
      effectiveLoraAlpha,
      effectiveLearningRate,
    ],
  );

  useEffect(() => {
    if (!autoManageMemory || !appliedSmartDefaultRef.current || !capabilities || !presetsData) {
      return;
    }
    setConfig((prev) => {
      if (isMemoryProfileMatched(prev, recommendedMemory)) return prev;
      return {
        ...prev,
        dtype: recommendedMemory.dtype,
        optimizer: recommendedMemory.optimizer,
        quantize: recommendedMemory.quantize,
        low_vram: recommendedMemory.low_vram,
        gradient_checkpointing: recommendedMemory.gradient_checkpointing,
        cache_text_embeddings: recommendedMemory.cache_text_embeddings,
        batch_size: recommendedMemory.batch_size,
        preview_mode: recommendedMemory.preview_mode,
        ...(modality === "video" && recommendedMemory.video_cache_latents !== undefined
          ? { video_cache_latents: recommendedMemory.video_cache_latents }
          : {}),
      };
    });
  }, [
    appliedSmartDefaultRef,
    autoManageMemory,
    capabilities,
    modality,
    presetsData,
    recommendedMemory,
    setConfig,
  ]);

  const memoryAutoTuned = useMemo(
    () => isMemoryProfileMatched(effectiveConfig, recommendedMemory),
    [effectiveConfig, recommendedMemory],
  );

  const selectedModelCap = baseModelCapMap.get(effectiveBaseModel);
  const selectedDtypeCap = dtypeCapMap.get(effectiveDtype);
  const selectedOptimizerCap = optimizerCapMap.get(effectiveOptimizer);
  const selectedPreviewModeCap = previewModeCapMap.get(effectivePreviewMode);

  const totalHiddenCount =
    filteredModels.hiddenCount +
    filteredCommunityPresets.hiddenCount +
    filteredDtypes.hiddenCount +
    filteredOptimizers.hiddenCount +
    filteredPreviewModes.hiddenCount;
  const totalUnsupportedCount =
    filteredModels.unsupportedCount +
    filteredCommunityPresets.unsupportedCount +
    filteredDtypes.unsupportedCount +
    filteredOptimizers.unsupportedCount +
    filteredPreviewModes.unsupportedCount;

  return {
    capabilities,
    hideUnsupported,
    effectiveHideUnsupported,
    autoManageMemory,
    supportsBnb,
    hardwareContext,
    recommendedMemory,
    memoryAutoTuned,
    isQuickTestActive,
    handleSelectTaskPreset,
    handleToggleQuickTest,
    handleAutoTuneMemory,
    handleSelectBaseModel,
    baseModelCapMap,
    dtypeCapMap,
    optimizerCapMap,
    previewModeCapMap,
    filteredModels,
    filteredCommunityPresets,
    filteredDtypes,
    filteredOptimizers,
    filteredPreviewModes,
    effectiveBaseModel,
    effectiveDtype,
    effectiveOptimizer,
    effectivePreviewMode,
    loraRankMax: loraLimits.rankMax,
    loraAlphaMax: loraLimits.alphaMax,
    effectiveConfig,
    selectedModelCap,
    selectedDtypeCap,
    selectedOptimizerCap,
    selectedPreviewModeCap,
    totalHiddenCount,
    totalUnsupportedCount,
  };
}
