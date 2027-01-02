import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import type { PresetMetaDraft } from "@/features/dataset/shared/PresetEditorDialog";
import { pickFirstVisibleModel } from "@/features/dataset/shared/modelOptionHelpers";
import {
  readDatasetWorkerPrefs,
  writeDatasetWorkerPrefs,
} from "@/features/dataset/shared/workerPrefsStorage";
import { useHardwareCapabilities } from "@/hooks/useHardwareCapabilities";
import { useUserPresets } from "@/hooks/useUserPresets";
import type { AutotagStartRequest } from "@/lib/api";
import {
  AUTOTAG_TASK_PRESETS,
  type AutotagTaskPreset,
  type AutotagTaskPresetId,
  isWd14Model,
  mergeAutotagPresets,
  resolveAutotagCapabilities,
} from "./autotagOptions";

export function useAutotagSettings(datasetId: string, open: boolean) {
  const savedPrefs = useMemo(() => readDatasetWorkerPrefs(datasetId).autotag, [datasetId]);
  const [manualModel, setManualModel] = useState<AutotagStartRequest["model"] | null>(
    savedPrefs?.manualModel ?? null,
  );
  const [manualQuant, setManualQuant] = useState<AutotagStartRequest["quantization"] | null>(
    savedPrefs?.manualQuant ?? null,
  );
  const [promptStyle, setPromptStyle] = useState<AutotagStartRequest["prompt_style"]>(
    savedPrefs?.promptStyle ?? "detailed",
  );
  const [overwriteExisting, setOverwriteExisting] = useState(
    savedPrefs?.overwriteExisting ?? false,
  );
  const [ignoreTraits, setIgnoreTraits] = useState(savedPrefs?.ignoreTraits ?? "");
  const [customPrompt, setCustomPrompt] = useState(savedPrefs?.customPrompt ?? "");
  const [activePresetId, setActivePresetId] = useState<AutotagTaskPresetId | null>(
    savedPrefs?.activePresetId ?? null,
  );
  const [wd14GeneralThreshold, setWd14GeneralThreshold] = useState(
    savedPrefs?.wd14GeneralThreshold ?? 0.35,
  );
  const [wd14CharacterThreshold, setWd14CharacterThreshold] = useState(
    savedPrefs?.wd14CharacterThreshold ?? 0.85,
  );
  const [wd14ReplaceUnderscores, setWd14ReplaceUnderscores] = useState(
    savedPrefs?.wd14ReplaceUnderscores ?? true,
  );
  const [wd14IncludeCharacterTags, setWd14IncludeCharacterTags] = useState(
    savedPrefs?.wd14IncludeCharacterTags ?? true,
  );
  const [wd14IncludeRatingTags, setWd14IncludeRatingTags] = useState(
    savedPrefs?.wd14IncludeRatingTags ?? false,
  );

  useEffect(() => {
    writeDatasetWorkerPrefs(datasetId, {
      autotag: {
        activePresetId,
        manualModel,
        manualQuant,
        promptStyle,
        ignoreTraits,
        customPrompt,
        overwriteExisting,
        wd14GeneralThreshold,
        wd14CharacterThreshold,
        wd14ReplaceUnderscores,
        wd14IncludeCharacterTags,
        wd14IncludeRatingTags,
      },
    });
  }, [
    activePresetId,
    customPrompt,
    datasetId,
    ignoreTraits,
    manualModel,
    manualQuant,
    overwriteExisting,
    promptStyle,
    wd14CharacterThreshold,
    wd14GeneralThreshold,
    wd14IncludeCharacterTags,
    wd14IncludeRatingTags,
    wd14ReplaceUnderscores,
  ]);

  const { capabilities, hideUnsupported } = useHardwareCapabilities(open);
  const userPresetsState = useUserPresets("autotag", open);
  const presets = useMemo(
    () => mergeAutotagPresets(userPresetsState.presets),
    [userPresetsState.presets],
  );
  const activePreset = useMemo(
    () => presets.find((p) => p.id === activePresetId) ?? null,
    [activePresetId, presets],
  );

  const resolved = useMemo(
    () =>
      resolveAutotagCapabilities({
        capabilities,
        hideUnsupported,
        manualModel,
        manualQuant,
      }),
    [capabilities, hideUnsupported, manualModel, manualQuant],
  );

  const hasVlmOption = resolved.filteredModels.visible.some((o) => o.group === "vlm");
  const hasBooruOption = resolved.filteredModels.visible.some((o) => o.group === "booru");

  const applyPresetValues = useCallback(
    (preset: AutotagTaskPreset) => {
      setPromptStyle(preset.promptStyle);
      setCustomPrompt(preset.customPrompt);
      if (preset.ignoreTraits !== undefined) setIgnoreTraits(preset.ignoreTraits);
      if (preset.wd14GeneralThreshold !== undefined) {
        setWd14GeneralThreshold(preset.wd14GeneralThreshold);
      }
      if (preset.wd14CharacterThreshold !== undefined) {
        setWd14CharacterThreshold(preset.wd14CharacterThreshold);
      }
      if (preset.wd14ReplaceUnderscores !== undefined) {
        setWd14ReplaceUnderscores(preset.wd14ReplaceUnderscores);
      }
      if (preset.wd14IncludeCharacterTags !== undefined) {
        setWd14IncludeCharacterTags(preset.wd14IncludeCharacterTags);
      }
      if (preset.wd14IncludeRatingTags !== undefined) {
        setWd14IncludeRatingTags(preset.wd14IncludeRatingTags);
      }

      if (preset.model && resolved.filteredModels.visible.some((o) => o.value === preset.model)) {
        setManualModel(preset.model);
        setManualQuant(preset.quantization ?? null);
        return;
      }

      const currentIsCompatible =
        preset.mode === "booru"
          ? isWd14Model(resolved.effectiveModel)
          : !isWd14Model(resolved.effectiveModel) &&
            resolved.effectiveModel !== "florence2" &&
            resolved.effectiveModel !== "heuristic";
      if (!currentIsCompatible) {
        const next = pickFirstVisibleModel(preset.preferredModels, resolved.filteredModels.visible);
        if (next) {
          setManualModel(next);
          setManualQuant(preset.quantization ?? null);
        }
      }
    },
    [resolved.effectiveModel, resolved.filteredModels.visible],
  );

  const isPresetModified = useMemo(() => {
    if (!activePreset) return false;
    if ((promptStyle ?? "detailed") !== activePreset.promptStyle) return true;
    if (customPrompt !== activePreset.customPrompt) return true;
    if (activePreset.model && resolved.effectiveModel !== activePreset.model) return true;
    if (activePreset.quantization && resolved.effectiveQuant !== activePreset.quantization) {
      return true;
    }
    if (activePreset.ignoreTraits !== undefined && ignoreTraits !== activePreset.ignoreTraits) {
      return true;
    }
    if (
      activePreset.wd14GeneralThreshold !== undefined &&
      wd14GeneralThreshold !== activePreset.wd14GeneralThreshold
    ) {
      return true;
    }
    if (
      activePreset.wd14CharacterThreshold !== undefined &&
      wd14CharacterThreshold !== activePreset.wd14CharacterThreshold
    ) {
      return true;
    }
    if (
      activePreset.wd14ReplaceUnderscores !== undefined &&
      wd14ReplaceUnderscores !== activePreset.wd14ReplaceUnderscores
    ) {
      return true;
    }
    if (
      activePreset.wd14IncludeCharacterTags !== undefined &&
      wd14IncludeCharacterTags !== activePreset.wd14IncludeCharacterTags
    ) {
      return true;
    }
    if (
      activePreset.wd14IncludeRatingTags !== undefined &&
      wd14IncludeRatingTags !== activePreset.wd14IncludeRatingTags
    ) {
      return true;
    }
    return false;
  }, [
    activePreset,
    customPrompt,
    ignoreTraits,
    promptStyle,
    resolved.effectiveModel,
    resolved.effectiveQuant,
    wd14CharacterThreshold,
    wd14GeneralThreshold,
    wd14IncludeCharacterTags,
    wd14IncludeRatingTags,
    wd14ReplaceUnderscores,
  ]);

  const buildCurrentPresetConfig = useCallback(() => {
    const mode: "vlm" | "booru" = resolved.isWd14 ? "booru" : "vlm";
    return {
      mode,
      model: resolved.effectiveModel,
      quantization: resolved.effectiveQuant,
      promptStyle: promptStyle ?? "detailed",
      customPrompt,
      ignoreTraits,
      preferredModels: [resolved.effectiveModel],
      ...(mode === "booru"
        ? {
            wd14GeneralThreshold,
            wd14CharacterThreshold,
            wd14ReplaceUnderscores,
            wd14IncludeCharacterTags,
            wd14IncludeRatingTags,
          }
        : {}),
    };
  }, [
    customPrompt,
    ignoreTraits,
    promptStyle,
    resolved.effectiveModel,
    resolved.effectiveQuant,
    resolved.isWd14,
    wd14CharacterThreshold,
    wd14GeneralThreshold,
    wd14IncludeCharacterTags,
    wd14IncludeRatingTags,
    wd14ReplaceUnderscores,
  ]);

  const handleModeChange = (mode: "vlm" | "booru") => {
    setManualQuant(null);
    if (mode === "booru") {
      const next = pickFirstVisibleModel(
        ["wd14_eva02", "wd14_swinv2"],
        resolved.filteredModels.visible,
      );
      if (next) setManualModel(next);
      setPromptStyle("booru_tags");
      return;
    }

    const preferredVlm: NonNullable<AutotagStartRequest["model"]>[] = [
      "qwen25vl",
      "qwen25vl3b",
      "joycaption_beta1",
      "florence2",
    ];
    const next = pickFirstVisibleModel(preferredVlm, resolved.filteredModels.visible);
    if (next) setManualModel(next);
    if (promptStyle === "booru_tags") {
      setPromptStyle("detailed");
    }
  };

  const handleSelectTaskPreset = (id: AutotagTaskPresetId) => {
    if (activePresetId === id) {
      setActivePresetId(null);
      setCustomPrompt("");
      return;
    }
    const preset = presets.find((p) => p.id === id);
    if (!preset) return;
    setActivePresetId(id);
    applyPresetValues(preset);
  };

  const handleSaveActivePreset = async () => {
    if (!activePreset) return;
    const config = buildCurrentPresetConfig();
    if (activePreset.isCustom) {
      await userPresetsState.updatePreset("autotag", activePreset.id, { config });
    } else {
      await userPresetsState.upsertPreset("autotag", activePreset.id, {
        name: activePreset.label,
        description: activePreset.hint,
        is_builtin_override: true,
        config,
      });
    }
    toast.success(`Saved preset "${activePreset.label}"`);
  };

  const handleRevertActivePreset = () => {
    if (!activePreset) return;
    applyPresetValues(activePreset);
  };

  const handleSaveAsNewPreset = async (meta: PresetMetaDraft) => {
    const created = await userPresetsState.createPreset("autotag", {
      name: meta.name,
      description: meta.description,
      config: buildCurrentPresetConfig(),
    });
    setActivePresetId(created.id);
    toast.success(`Created preset "${created.name}"`);
  };

  const handleRenameActivePreset = async (meta: PresetMetaDraft) => {
    if (!activePreset) return;
    if (activePreset.isCustom || activePreset.isBuiltinOverride) {
      await userPresetsState.updatePreset("autotag", activePreset.id, {
        name: meta.name,
        description: meta.description,
      });
    } else {
      await userPresetsState.upsertPreset("autotag", activePreset.id, {
        name: meta.name,
        description: meta.description,
        is_builtin_override: true,
        config: buildCurrentPresetConfig(),
      });
    }
    toast.success(`Updated preset "${meta.name}"`);
  };

  const handleResetActivePreset = async () => {
    if (!activePreset?.isBuiltinOverride) return;
    const presetId = activePreset.id;
    const presetLabel = activePreset.label;
    await userPresetsState.deletePreset("autotag", presetId);
    const builtinDefault = AUTOTAG_TASK_PRESETS.find((p) => p.id === presetId);
    if (builtinDefault) {
      setPromptStyle(builtinDefault.promptStyle);
      setCustomPrompt(builtinDefault.customPrompt);
      setIgnoreTraits(builtinDefault.ignoreTraits ?? "");
      setWd14GeneralThreshold(builtinDefault.wd14GeneralThreshold ?? 0.35);
      setWd14CharacterThreshold(builtinDefault.wd14CharacterThreshold ?? 0.85);
      setWd14ReplaceUnderscores(builtinDefault.wd14ReplaceUnderscores ?? true);
      setWd14IncludeCharacterTags(builtinDefault.wd14IncludeCharacterTags ?? true);
      setWd14IncludeRatingTags(builtinDefault.wd14IncludeRatingTags ?? false);
      const defaultModel =
        builtinDefault.model &&
        resolved.filteredModels.visible.some((o) => o.value === builtinDefault.model)
          ? builtinDefault.model
          : pickFirstVisibleModel(builtinDefault.preferredModels, resolved.filteredModels.visible);
      setManualModel(defaultModel ?? null);
      setManualQuant(builtinDefault.quantization ?? null);
    }
    toast.success(`Reset "${presetLabel}" to default`);
  };

  const handleDeleteActivePreset = async () => {
    if (!activePreset?.isCustom) return;
    await userPresetsState.deletePreset("autotag", activePreset.id);
    setActivePresetId(null);
    toast.success(`Deleted preset "${activePreset.label}"`);
  };

  return {
    capabilities,
    hideUnsupported,
    resolved,
    presets,
    activePreset,
    isPresetModified,
    savingPreset: userPresetsState.saving,
    hasVlmOption,
    hasBooruOption,
    setManualModel,
    setManualQuant,
    promptStyle,
    setPromptStyle,
    overwriteExisting,
    setOverwriteExisting,
    ignoreTraits,
    setIgnoreTraits,
    customPrompt,
    setCustomPrompt,
    activePresetId,
    setActivePresetId,
    wd14GeneralThreshold,
    setWd14GeneralThreshold,
    wd14CharacterThreshold,
    setWd14CharacterThreshold,
    wd14ReplaceUnderscores,
    setWd14ReplaceUnderscores,
    wd14IncludeCharacterTags,
    setWd14IncludeCharacterTags,
    wd14IncludeRatingTags,
    setWd14IncludeRatingTags,
    handleModeChange,
    handleSelectTaskPreset,
    handleSaveActivePreset,
    handleRevertActivePreset,
    handleSaveAsNewPreset,
    handleRenameActivePreset,
    handleResetActivePreset,
    handleDeleteActivePreset,
  };
}
