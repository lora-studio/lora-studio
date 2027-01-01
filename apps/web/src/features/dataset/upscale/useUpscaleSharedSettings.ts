import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import type { PresetMetaDraft } from "@/features/dataset/shared/PresetEditorDialog";
import { pickFirstVisibleModel } from "@/features/dataset/shared/modelOptionHelpers";
import {
  getUpscaleModelOptions,
  mergeUpscalePresets,
  type UpscaleTaskPresetId,
} from "@/features/dataset/upscale/upscaleOptions";
import {
  readDatasetWorkerPrefs,
  writeDatasetWorkerPrefs,
} from "@/features/dataset/shared/workerPrefsStorage";
import {
  filterOptionsByCapability,
  indexCapabilities,
  pickRecommendedOption,
  useHardwareCapabilities,
} from "@/hooks/useHardwareCapabilities";
import { useUserPresets } from "@/hooks/useUserPresets";
import type { UpscaleStartRequest } from "@/lib/api";

export type UpscaleModelId = NonNullable<UpscaleStartRequest["model"]>;

interface UseUpscaleSharedSettingsParams {
  open: boolean;
  datasetId: string;
  defaultThreshold: number;
}

/**
 * Shared upscale configuration, editable presets, hardware filtering, and
 * per-dataset persistence for both Batch and Compare & Preview modes.
 */
export function useUpscaleSharedSettings({
  open,
  datasetId,
  defaultThreshold,
}: UseUpscaleSharedSettingsParams) {
  const savedPrefs = useMemo(() => readDatasetWorkerPrefs(datasetId).upscale, [datasetId]);
  const [manualModel, setManualModel] = useState<UpscaleModelId | null>(
    savedPrefs?.manualModel ?? null,
  );
  const [manualScale, setManualScale] = useState<number | null>(savedPrefs?.manualScale ?? null);
  const [minShortSide, setMinShortSide] = useState<number>(
    savedPrefs?.customMinShortSide ?? defaultThreshold,
  );
  const [activePresetId, setActivePresetId] = useState<UpscaleTaskPresetId | null>(
    savedPrefs?.activePresetId ?? null,
  );

  useEffect(() => {
    writeDatasetWorkerPrefs(datasetId, {
      upscale: {
        activePresetId,
        manualModel,
        manualScale,
        customMinShortSide: minShortSide === defaultThreshold ? null : minShortSide,
      },
    });
  }, [activePresetId, datasetId, defaultThreshold, manualModel, manualScale, minShortSide]);

  const { capabilities, hideUnsupported } = useHardwareCapabilities(open);
  const userPresetsState = useUserPresets("upscale", open);
  const presets = useMemo(
    () => mergeUpscalePresets(userPresetsState.presets),
    [userPresetsState.presets],
  );
  const activePreset = useMemo(
    () => presets.find((p) => p.id === activePresetId) ?? null,
    [activePresetId, presets],
  );

  const allModels = useMemo(() => getUpscaleModelOptions(capabilities), [capabilities]);
  const modelCapMap = useMemo(
    () => indexCapabilities(capabilities?.dataset.upscale_models),
    [capabilities],
  );
  const filteredModels = useMemo(
    () => filterOptionsByCapability(allModels, modelCapMap, hideUnsupported),
    [allModels, hideUnsupported, modelCapMap],
  );

  const recommendedModel = pickRecommendedOption(filteredModels.visible, modelCapMap);
  const desiredModel = (manualModel ?? recommendedModel ?? "realesrgan_x2") as UpscaleModelId;
  const effectiveModel = (
    filteredModels.visible.some((o) => o.value === desiredModel)
      ? desiredModel
      : (recommendedModel ?? desiredModel)
  ) as UpscaleModelId;

  const applyBatchPresetValues = useCallback(
    (presetId: UpscaleTaskPresetId) => {
      const preset = presets.find((p) => p.id === presetId);
      if (!preset) return;
      if (preset.model && filteredModels.visible.some((o) => o.value === preset.model)) {
        setManualModel(preset.model);
      } else {
        const nextModel = pickFirstVisibleModel(preset.preferredModels, filteredModels.visible);
        if (nextModel) setManualModel(nextModel);
      }
      setManualScale(preset.scale ?? null);
    },
    [filteredModels.visible, presets],
  );

  const selectBatchPreset = useCallback(
    (id: UpscaleTaskPresetId) => {
      if (activePresetId === id) {
        setActivePresetId(null);
        return;
      }
      setActivePresetId(id);
      applyBatchPresetValues(id);
    },
    [activePresetId, applyBatchPresetValues],
  );

  const isBatchPresetModified = useMemo(() => {
    if (!activePreset) return false;
    const expectedModel = activePreset.model ?? null;
    if (expectedModel && effectiveModel !== expectedModel) return true;
    if (
      activePreset.scale !== undefined &&
      (manualScale ?? null) !== (activePreset.scale ?? null)
    ) {
      return true;
    }
    return false;
  }, [activePreset, effectiveModel, manualScale]);

  const saveActivePreset = useCallback(
    async (config: {
      model: string | null;
      models: string[];
      preferredModels: string[];
      scale: number | null;
    }) => {
      if (!activePreset) return;
      if (activePreset.isCustom) {
        await userPresetsState.updatePreset("upscale", activePreset.id, { config });
      } else {
        await userPresetsState.upsertPreset("upscale", activePreset.id, {
          name: activePreset.label,
          description: activePreset.hint,
          is_builtin_override: true,
          config,
        });
      }
      toast.success(`Saved preset "${activePreset.label}"`);
    },
    [activePreset, userPresetsState],
  );

  const saveAsNewPreset = useCallback(
    async (
      meta: PresetMetaDraft,
      config: {
        model: string | null;
        models: string[];
        preferredModels: string[];
        scale: number | null;
      },
    ) => {
      const created = await userPresetsState.createPreset("upscale", {
        name: meta.name,
        description: meta.description,
        config,
      });
      setActivePresetId(created.id);
      toast.success(`Created preset "${created.name}"`);
    },
    [userPresetsState],
  );

  const renameActivePreset = useCallback(
    async (
      meta: PresetMetaDraft,
      fallbackConfig: {
        model: string | null;
        models: string[];
        preferredModels: string[];
        scale: number | null;
      },
    ) => {
      if (!activePreset) return;
      if (activePreset.isCustom || activePreset.isBuiltinOverride) {
        await userPresetsState.updatePreset("upscale", activePreset.id, {
          name: meta.name,
          description: meta.description,
        });
      } else {
        await userPresetsState.upsertPreset("upscale", activePreset.id, {
          name: meta.name,
          description: meta.description,
          is_builtin_override: true,
          config: fallbackConfig,
        });
      }
      toast.success(`Updated preset "${meta.name}"`);
    },
    [activePreset, userPresetsState],
  );

  const resetActivePreset = useCallback(async () => {
    if (!activePreset?.isBuiltinOverride) return;
    await userPresetsState.deletePreset("upscale", activePreset.id);
    toast.success(`Reset "${activePreset.label}" to default`);
  }, [activePreset, userPresetsState]);

  const deleteActivePreset = useCallback(async () => {
    if (!activePreset?.isCustom) return;
    await userPresetsState.deletePreset("upscale", activePreset.id);
    setActivePresetId(null);
    toast.success(`Deleted preset "${activePreset.label}"`);
  }, [activePreset, userPresetsState]);

  const adoptFromCompare = useCallback(
    (model: UpscaleModelId, scale: number, batchRecommendedScale: number) => {
      setManualModel(model);
      setManualScale(scale === batchRecommendedScale ? null : scale);
    },
    [],
  );

  return {
    presets,
    activePreset,
    activePresetId,
    setActivePresetId,
    isBatchPresetModified,
    savingPreset: userPresetsState.saving,
    manualModel,
    setManualModel,
    manualScale,
    setManualScale,
    minShortSide,
    setMinShortSide,
    capabilities,
    hideUnsupported,
    allModels,
    modelCapMap,
    filteredModels,
    effectiveModel,
    selectBatchPreset,
    revertBatchPreset: () => activePresetId && applyBatchPresetValues(activePresetId),
    saveActivePreset,
    saveAsNewPreset,
    renameActivePreset,
    resetActivePreset,
    deleteActivePreset,
    adoptFromCompare,
  };
}
