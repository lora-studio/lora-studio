import { useEffect, useMemo, useState } from "react";
import { pickFirstVisibleModel } from "@/features/dataset/shared/modelOptionHelpers";
import {
  readDatasetWorkerPrefs,
  writeDatasetWorkerPrefs,
} from "@/features/dataset/shared/workerPrefsStorage";
import { useHardwareCapabilities } from "@/hooks/useHardwareCapabilities";
import type { AutotagStartRequest, QualitySpeedTier } from "@/lib/api";
import {
  AUTOTAG_TASK_PRESETS,
  type AutotagTaskPresetId,
  isWd14Model,
  resolveAutotagCapabilities,
} from "./autotagOptions";

export function useAutotagSettings(datasetId: string, open: boolean) {
  const savedPrefs = useMemo(() => readDatasetWorkerPrefs(datasetId).autotag, [datasetId]);
  const [qualityTier, setQualityTier] = useState<QualitySpeedTier>(
    savedPrefs?.qualityTier ?? "quality",
  );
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
  const [cleanVlmFiller, setCleanVlmFiller] = useState(savedPrefs?.cleanVlmFiller ?? true);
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
        qualityTier,
        activePresetId,
        manualModel,
        manualQuant,
        promptStyle,
        cleanVlmFiller,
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
    cleanVlmFiller,
    customPrompt,
    datasetId,
    ignoreTraits,
    manualModel,
    manualQuant,
    overwriteExisting,
    promptStyle,
    qualityTier,
    wd14CharacterThreshold,
    wd14GeneralThreshold,
    wd14IncludeCharacterTags,
    wd14IncludeRatingTags,
    wd14ReplaceUnderscores,
  ]);

  const { capabilities, hideUnsupported } = useHardwareCapabilities(open);

  const resolved = useMemo(
    () =>
      resolveAutotagCapabilities({
        capabilities,
        hideUnsupported,
        qualityTier,
        manualModel,
        manualQuant,
      }),
    [capabilities, hideUnsupported, manualModel, manualQuant, qualityTier],
  );

  const hasVlmOption = resolved.filteredModels.visible.some((o) => o.group === "vlm");
  const hasBooruOption = resolved.filteredModels.visible.some((o) => o.group === "booru");

  const handleTierChange = (nextTier: QualitySpeedTier) => {
    setQualityTier(nextTier);
    setManualModel(null);
    setManualQuant(null);
    setActivePresetId(null);
  };

  const handleModeChange = (mode: "vlm" | "booru") => {
    setManualQuant(null);
    if (mode === "booru") {
      const next = pickFirstVisibleModel(
        ["wd14_eva02", "wd14_swinv2"],
        resolved.filteredModels.visible,
      );
      if (next) setManualModel(next);
      setPromptStyle("booru_tags");
      if (activePresetId && activePresetId !== "anime_booru") {
        setActivePresetId(null);
      }
      return;
    }

    const profileModel =
      resolved.activeProfile && !isWd14Model(resolved.activeProfile.model)
        ? (resolved.activeProfile.model as NonNullable<AutotagStartRequest["model"]>)
        : null;
    const preferredVlm: NonNullable<AutotagStartRequest["model"]>[] = [
      ...(profileModel ? [profileModel] : []),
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
    if (activePresetId === "anime_booru") {
      setActivePresetId(null);
    }
  };

  const handleSelectTaskPreset = (id: AutotagTaskPresetId) => {
    if (activePresetId === id) {
      setActivePresetId(null);
      setCustomPrompt("");
      return;
    }
    const preset = AUTOTAG_TASK_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    setActivePresetId(id);
    setPromptStyle(preset.promptStyle);
    setCustomPrompt(preset.customPrompt);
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
        setManualQuant(null);
      }
    }
  };

  return {
    capabilities,
    hideUnsupported,
    resolved,
    hasVlmOption,
    hasBooruOption,
    qualityTier,
    setManualModel,
    setManualQuant,
    promptStyle,
    setPromptStyle,
    overwriteExisting,
    setOverwriteExisting,
    cleanVlmFiller,
    setCleanVlmFiller,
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
    handleTierChange,
    handleModeChange,
    handleSelectTaskPreset,
  };
}
