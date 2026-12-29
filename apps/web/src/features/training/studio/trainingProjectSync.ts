import type {
  DatasetSummary,
  IndexedModelInfo,
  TrainingConfig,
  TrainingPresetsResponse,
} from "@/lib/api";

type TrainingModelInfo = TrainingPresetsResponse["models"][number];
import { applyBaseModelSelection, resolveCustomModelArch } from "./trainingConfigHelpers";

const TRAINABLE_COMPONENTS = new Set(["checkpoint", "transformer", "unet"]);

export function filterTrainableIndexedModels(models: IndexedModelInfo[]): IndexedModelInfo[] {
  return models.filter(
    (m) => m.format === "diffusers" || TRAINABLE_COMPONENTS.has(m.component ?? ""),
  );
}

export function resolveDefaultRunName(name: string, targetModality: "image" | "video"): string {
  if (targetModality === "video" && name === "my-photo-lora-v1") return "my-video-lora-v1";
  if (targetModality === "image" && name === "my-video-lora-v1") return "my-photo-lora-v1";
  return name;
}

export function resolveModalityFallbackModel(
  models: TrainingModelInfo[],
  targetModality: "image" | "video",
): TrainingModelInfo | undefined {
  return targetModality === "video"
    ? (models.find((m) => m.id === "wan21-1.3b") ?? models.find((m) => m.modality === "video"))
    : (models.find((m) => m.id === "sdxl") ??
        models.find((m) => (m.modality ?? "image") === "image"));
}

export function buildProjectSwitchConfigUpdate(params: {
  prev: TrainingConfig;
  projectId: string;
  chosenDs: DatasetSummary | undefined;
  models: TrainingModelInfo[];
  modalityChanged: boolean;
  clearPresetOnSwitch?: boolean;
}): TrainingConfig {
  const {
    prev,
    projectId,
    chosenDs,
    models,
    modalityChanged,
    clearPresetOnSwitch = false,
  } = params;
  const targetModality = chosenDs?.modality ?? "image";
  const curModel = models.find((m) => m.id === prev.base_model);
  const needsModelSwitch =
    modalityChanged ||
    (Boolean(curModel) &&
      curModel?.modality !== "both" &&
      (curModel?.modality ?? "image") !== targetModality);
  const fallbackModel = needsModelSwitch
    ? resolveModalityFallbackModel(models, targetModality)
    : undefined;
  const updated = fallbackModel
    ? applyBaseModelSelection(prev, fallbackModel, fallbackModel.id, targetModality)
    : prev.base_model === "custom"
      ? {
          ...prev,
          custom_model_arch: resolveCustomModelArch(prev.custom_model_arch, targetModality),
        }
      : prev;
  return {
    ...updated,
    name: resolveDefaultRunName(prev.name, targetModality),
    dataset_id: projectId,
    trigger_word: chosenDs
      ? chosenDs.trigger_word
      : clearPresetOnSwitch
        ? ""
        : (prev.trigger_word ?? ""),
    ...(clearPresetOnSwitch && needsModelSwitch ? { preset_id: null } : {}),
  };
}
