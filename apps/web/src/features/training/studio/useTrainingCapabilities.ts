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
import { partitionCommunityPresetsForModel } from "./communityPresets";
import {
  buildMemoryProfilePatch,
  computeBaseModelSelectionPlan,
  computeSmartDefaultPlan,
  resolveEffectiveOption,
  shouldAutoManageMemory,
} from "./trainingCapabilityResolver";
import {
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
  isMemoryProfileMatched,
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

  const effectiveDtype = resolveEffectiveOption<NonNullable<TrainingConfig["dtype"]>>(
    filteredDtypes.visible,
    dtypeCapMap,
    config.dtype ?? "bf16",
  );
  const effectiveOptimizer = resolveEffectiveOption<NonNullable<TrainingConfig["optimizer"]>>(
    filteredOptimizers.visible,
    optimizerCapMap,
    config.optimizer ?? "adamw8bit",
  );
  const effectivePreviewMode = resolveEffectiveOption<NonNullable<TrainingConfig["preview_mode"]>>(
    filteredPreviewModes.visible,
    previewModeCapMap,
    config.preview_mode ?? "post_training",
  );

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

  const autoManageMemory = shouldAutoManageMemory(effectiveHideUnsupported, capabilities?.hardware);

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

  const handleAutoTuneMemory = useCallback(() => {
    setConfig((prev) => ({
      ...prev,
      ...buildMemoryProfilePatch(recommendedMemory, modality),
      quantization_precision: "auto",
    }));
  }, [modality, recommendedMemory, setConfig]);

  const handleSelectBaseModel = useCallback(
    (modelId: NonNullable<TrainingConfig["base_model"]>) => {
      appliedSmartDefaultRef.current = true;
      const plan = computeBaseModelSelectionPlan({
        modelId,
        presetsData,
        modality,
        hardwareContext,
        effectiveHideUnsupported,
        activeTaskPresetId,
        datasetItemCount,
      });

      if (plan.bestPreset) {
        setActiveCommunityPresetId(plan.bestPreset.id);
        setActiveTaskPresetId(null);
      } else {
        setActiveCommunityPresetId(null);
        setActiveTaskPresetId(plan.fallbackRecipeId);
      }
      setConfig(plan.applyToConfig);
    },
    [
      activeTaskPresetId,
      appliedSmartDefaultRef,
      datasetItemCount,
      effectiveHideUnsupported,
      hardwareContext,
      modality,
      presetsData,
      setActiveCommunityPresetId,
      setActiveTaskPresetId,
      setConfig,
    ],
  );

  // Auto-apply recommended base model + best matching registry preset (or recipe fallback)
  useEffect(() => {
    if (appliedSmartDefaultRef.current || !capabilities || !presetsData) return;
    const plan = computeSmartDefaultPlan({
      presetsData,
      visibleModels: filteredModels.visible,
      baseModelCapMap,
      configBaseModel: config.base_model,
      configCustomModelArch: config.custom_model_arch,
      modality,
      hardwareContext,
      effectiveHideUnsupported,
      datasetItemCount,
    });
    const timer = window.setTimeout(() => {
      appliedSmartDefaultRef.current = true;
      if (plan.bestPreset) {
        setActiveCommunityPresetId(plan.bestPreset.id);
        setActiveTaskPresetId(null);
      } else {
        setActiveCommunityPresetId(null);
        setActiveTaskPresetId(plan.defaultPresetId);
      }
      setConfig(plan.applyToConfig);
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
      const patch = buildMemoryProfilePatch(recommendedMemory, modality);
      delete patch.gradient_accumulation;
      return { ...prev, ...patch };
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
    handleSelectTaskPreset,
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
    selectedModelCap: baseModelCapMap.get(effectiveBaseModel),
    selectedDtypeCap: dtypeCapMap.get(effectiveDtype),
    selectedOptimizerCap: optimizerCapMap.get(effectiveOptimizer),
    selectedPreviewModeCap: previewModeCapMap.get(effectivePreviewMode),
    totalHiddenCount,
    totalUnsupportedCount,
  };
}
