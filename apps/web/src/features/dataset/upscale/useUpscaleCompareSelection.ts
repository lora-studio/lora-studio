import { useCallback, useMemo, useState } from "react";
import type { UpscalePreviewSessionStatus } from "@/lib/api";
import {
  pickPresetCompareModels,
  UPSCALE_TASK_PRESETS,
  type UpscaleModelOption,
  type UpscaleTaskPresetId,
} from "./upscaleOptions";
import type { UpscaleModelId } from "./useUpscaleSharedSettings";

interface UseUpscaleCompareSelectionParams {
  session: UpscalePreviewSessionStatus | null;
  visibleModels: readonly UpscaleModelOption[];
  activePresetId: UpscaleTaskPresetId | null;
  onActivePresetChange: (presetId: UpscaleTaskPresetId | null) => void;
  effectiveModel: UpscaleModelId;
  onManualScaleChange: (scale: number | null) => void;
}

export function useUpscaleCompareSelection({
  session,
  visibleModels,
  activePresetId,
  onActivePresetChange,
  effectiveModel,
  onManualScaleChange,
}: UseUpscaleCompareSelectionParams) {
  const [selectedModels, setSelectedModels] = useState<UpscaleModelId[]>([]);
  const [hasEditedSelection, setHasEditedSelection] = useState(false);
  const [leftSourceId, setLeftSourceId] = useState<string>("original");
  const [rightSourceId, setRightSourceId] = useState<string>("original");
  const [selectedApplyModel, setSelectedApplyModel] = useState<UpscaleModelId | null>(null);

  const defaultModels = useMemo<UpscaleModelId[]>(() => {
    if (activePresetId) {
      const preset = UPSCALE_TASK_PRESETS.find((p) => p.id === activePresetId);
      if (preset) {
        return pickPresetCompareModels(preset, visibleModels, 3);
      }
    }
    if (visibleModels.some((opt) => opt.value === effectiveModel)) {
      return [effectiveModel];
    }
    if (visibleModels.length > 0) {
      return [visibleModels[0].value];
    }
    return [effectiveModel];
  }, [activePresetId, effectiveModel, visibleModels]);

  const effectiveSelectedModels = useMemo(
    () => (hasEditedSelection ? selectedModels : defaultModels),
    [defaultModels, hasEditedSelection, selectedModels],
  );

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
      onActivePresetChange(null);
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
    [defaultModels, hasEditedSelection, onActivePresetChange],
  );

  const applyPreset = useCallback(
    (presetId: UpscaleTaskPresetId) => {
      if (activePresetId === presetId) {
        onActivePresetChange(null);
        return;
      }
      const preset = UPSCALE_TASK_PRESETS.find((p) => p.id === presetId);
      if (!preset) return;
      onActivePresetChange(presetId);
      onManualScaleChange(null);
      setSelectedModels(pickPresetCompareModels(preset, visibleModels, 3));
      setHasEditedSelection(true);
    },
    [activePresetId, onActivePresetChange, onManualScaleChange, visibleModels],
  );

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
    resetSelectionToDefaults,
    resetCompareSources,
    resetForItemSwitch,
  };
}
