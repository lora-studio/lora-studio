import { useCallback, useMemo, useState } from "react";
import { sameStringArray } from "@/features/dataset/shared/presetMergeHelpers";
import type { UpscalePreviewSessionStatus } from "@/lib/api";
import {
  pickPresetCompareModels,
  type UpscaleModelOption,
  type UpscaleTaskPreset,
  type UpscaleTaskPresetId,
} from "./upscaleOptions";
import type { UpscaleModelId } from "./useUpscaleSharedSettings";

interface UseUpscaleCompareSelectionParams {
  session: UpscalePreviewSessionStatus | null;
  visibleModels: readonly UpscaleModelOption[];
  presets: readonly UpscaleTaskPreset[];
  activePresetId: UpscaleTaskPresetId | null;
  onActivePresetChange: (presetId: UpscaleTaskPresetId | null) => void;
  effectiveModel: UpscaleModelId;
  manualScale: number | null;
  onManualScaleChange: (scale: number | null) => void;
}

export function useUpscaleCompareSelection({
  session,
  visibleModels,
  presets,
  activePresetId,
  onActivePresetChange,
  effectiveModel,
  manualScale,
  onManualScaleChange,
}: UseUpscaleCompareSelectionParams) {
  const [selectedModels, setSelectedModels] = useState<UpscaleModelId[]>([]);
  const [hasEditedSelection, setHasEditedSelection] = useState(false);
  const [leftSourceId, setLeftSourceId] = useState<string>("original");
  const [rightSourceId, setRightSourceId] = useState<string>("original");
  const [selectedApplyModel, setSelectedApplyModel] = useState<UpscaleModelId | null>(null);

  const activePreset = useMemo(
    () => presets.find((p) => p.id === activePresetId) ?? null,
    [activePresetId, presets],
  );

  const resolvePresetModels = useCallback(
    (preset: UpscaleTaskPreset): UpscaleModelId[] => {
      if (preset.models && preset.models.length > 0) {
        const visible = preset.models.filter((m) => visibleModels.some((opt) => opt.value === m));
        if (visible.length > 0) return visible.slice(0, 4);
      }
      return pickPresetCompareModels(preset, visibleModels, 3);
    },
    [visibleModels],
  );

  const defaultModels = useMemo<UpscaleModelId[]>(() => {
    if (activePreset) {
      return resolvePresetModels(activePreset);
    }
    if (visibleModels.some((opt) => opt.value === effectiveModel)) {
      return [effectiveModel];
    }
    if (visibleModels.length > 0) {
      return [visibleModels[0].value];
    }
    return [effectiveModel];
  }, [activePreset, effectiveModel, resolvePresetModels, visibleModels]);

  const effectiveSelectedModels = useMemo(
    () => (hasEditedSelection ? selectedModels : defaultModels),
    [defaultModels, hasEditedSelection, selectedModels],
  );

  const isPresetModified = useMemo(() => {
    if (!activePreset) return false;
    const expectedModels = resolvePresetModels(activePreset);
    if (!sameStringArray(effectiveSelectedModels, expectedModels)) return true;
    if (
      activePreset.scale !== undefined &&
      (manualScale ?? null) !== (activePreset.scale ?? null)
    ) {
      return true;
    }
    return false;
  }, [activePreset, effectiveSelectedModels, manualScale, resolvePresetModels]);

  const completedCandidates = useMemo(
    () => (session?.candidates ?? []).filter((c) => c.status === "completed"),
    [session],
  );

  const completedSet = useMemo(
    () => new Set(completedCandidates.map((c) => c.model)),
    [completedCandidates],
  );

  const effectiveRightSourceId =
    rightSourceId === "original" || completedSet.has(rightSourceId as UpscaleModelId)
      ? rightSourceId === "original" &&
        completedCandidates.length > 0 &&
        leftSourceId === "original"
        ? completedCandidates[0].model
        : rightSourceId
      : (completedCandidates[0]?.model ?? "original");

  const effectiveLeftSourceId =
    leftSourceId === "original" || completedSet.has(leftSourceId as UpscaleModelId)
      ? leftSourceId
      : "original";

  const effectiveApplyModel: UpscaleModelId | null = useMemo(() => {
    if (selectedApplyModel && completedSet.has(selectedApplyModel)) {
      return selectedApplyModel;
    }
    if (
      effectiveRightSourceId !== "original" &&
      completedSet.has(effectiveRightSourceId as UpscaleModelId)
    ) {
      return effectiveRightSourceId as UpscaleModelId;
    }
    if (
      effectiveLeftSourceId !== "original" &&
      completedSet.has(effectiveLeftSourceId as UpscaleModelId)
    ) {
      return effectiveLeftSourceId as UpscaleModelId;
    }
    return completedCandidates[0]?.model ?? null;
  }, [
    completedCandidates,
    completedSet,
    effectiveLeftSourceId,
    effectiveRightSourceId,
    selectedApplyModel,
  ]);

  const resetCompareSources = useCallback(() => {
    setLeftSourceId("original");
    setRightSourceId("original");
    setSelectedApplyModel(null);
  }, []);

  const resetForItemSwitch = () => {
    setLeftSourceId("original");
    setRightSourceId("original");
    setSelectedApplyModel(null);
    setHasEditedSelection(false);
  };

  const toggleModel = useCallback(
    (model: UpscaleModelId) => {
      setHasEditedSelection(true);
      setSelectedModels((prev) => {
        const base = hasEditedSelection ? prev : defaultModels;
        if (base.includes(model)) {
          return base.filter((m) => m !== model);
        }
        if (base.length >= 4) return base;
        return [...base, model];
      });
    },
    [defaultModels, hasEditedSelection],
  );

  const applyPreset = useCallback(
    (presetId: UpscaleTaskPresetId) => {
      if (activePresetId === presetId) {
        onActivePresetChange(null);
        return;
      }
      const preset = presets.find((p) => p.id === presetId);
      if (!preset) return;
      onActivePresetChange(presetId);
      onManualScaleChange(preset.scale ?? null);
      setSelectedModels(resolvePresetModels(preset));
      setHasEditedSelection(true);
    },
    [activePresetId, onActivePresetChange, onManualScaleChange, presets, resolvePresetModels],
  );

  const revertPreset = useCallback(() => {
    if (!activePreset) return;
    onManualScaleChange(activePreset.scale ?? null);
    setSelectedModels(resolvePresetModels(activePreset));
    setHasEditedSelection(true);
  }, [activePreset, onManualScaleChange, resolvePresetModels]);

  const resetSelectionToDefaults = useCallback(() => {
    setHasEditedSelection(false);
    setSelectedModels([]);
  }, []);

  const swapSides = useCallback(() => {
    setLeftSourceId(effectiveRightSourceId);
    setRightSourceId(effectiveLeftSourceId);
  }, [effectiveLeftSourceId, effectiveRightSourceId]);

  return {
    selectedModels: effectiveSelectedModels,
    setSelectedModels,
    setHasEditedSelection,
    isPresetModified,
    completedCandidates,
    leftSourceId: effectiveLeftSourceId,
    setLeftSourceId,
    rightSourceId: effectiveRightSourceId,
    setRightSourceId,
    swapSides,
    applyModel: effectiveApplyModel,
    setSelectedApplyModel,
    toggleModel,
    applyPreset,
    revertPreset,
    resetSelectionToDefaults,
    resetCompareSources,
    resetForItemSwitch,
  };
}
