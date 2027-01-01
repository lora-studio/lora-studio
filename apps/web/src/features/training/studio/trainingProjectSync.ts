import type {
  DatasetSummary,
  IndexedModelInfo,
  TrainingConfig,
  TrainingPresetsResponse,
} from "@/lib/api";

type TrainingModelInfo = TrainingPresetsResponse["models"][number];
import { applyBaseModelSelection, resolveCustomModelArch } from "./trainingConfigHelpers";

const TRAINABLE_COMPONENTS = new Set(["checkpoint", "transformer", "unet"]);

const CYRILLIC_MAP: Record<string, string> = {
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  д: "d",
  е: "e",
  ё: "yo",
  ж: "zh",
  з: "z",
  и: "i",
  й: "y",
  к: "k",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ф: "f",
  х: "kh",
  ц: "ts",
  ч: "ch",
  ш: "sh",
  щ: "shch",
  ъ: "",
  ы: "y",
  ь: "",
  э: "e",
  ю: "yu",
  я: "ya",
  і: "i",
  ї: "yi",
  є: "ye",
  ґ: "g",
};

const WINDOWS_RESERVED_NAME_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const VERSION_SUFFIX_RE = /^(.*?)-v(\d+)$/i;

export function filterTrainableIndexedModels(models: IndexedModelInfo[]): IndexedModelInfo[] {
  return models.filter(
    (m) => m.format === "diffusers" || TRAINABLE_COMPONENTS.has(m.component ?? ""),
  );
}

export function slugifyProjectRunBase(projectName: string | null | undefined): string {
  const trimmed = (projectName ?? "").trim();
  if (!trimmed) return "";

  const translit = trimmed
    .toLowerCase()
    .split("")
    .map((ch) => (ch in CYRILLIC_MAP ? CYRILLIC_MAP[ch] : ch))
    .join("");

  const cleaned = translit
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");

  if (!cleaned) return "";
  if (WINDOWS_RESERVED_NAME_RE.test(cleaned)) {
    return `${cleaned}-lora`;
  }
  return cleaned;
}

export function buildDefaultRunName(params: {
  projectName?: string | null;
  modality: "image" | "video";
  existingRunNames?: readonly string[];
}): string {
  const { projectName, modality, existingRunNames = [] } = params;
  const rawBase =
    slugifyProjectRunBase(projectName) || (modality === "video" ? "video-lora" : "photo-lora");
  const versionMatch = VERSION_SUFFIX_RE.exec(rawBase);
  const stem = versionMatch && versionMatch[1] ? versionMatch[1] : rawBase;
  const startVersion = versionMatch && versionMatch[1] ? Math.max(1, Number(versionMatch[2])) : 1;

  const used = new Set(existingRunNames.map((n) => n.trim().toLowerCase()).filter(Boolean));
  let version = startVersion;
  const maxVersion = startVersion + 1000;
  while (version < maxVersion && used.has(`${stem}-v${version}`)) {
    version += 1;
  }
  return `${stem}-v${version}`;
}

export function incrementRunNameVersion(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "photo-lora-v2";
  const match = VERSION_SUFFIX_RE.exec(trimmed);
  if (match && match[1]) {
    return `${match[1]}-v${Number(match[2]) + 1}`;
  }
  return `${trimmed}-v2`;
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
  existingRunNames?: readonly string[];
  preserveCustomName?: boolean;
}): TrainingConfig {
  const {
    prev,
    projectId,
    chosenDs,
    models,
    modalityChanged,
    clearPresetOnSwitch = false,
    existingRunNames,
    preserveCustomName = false,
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
  const nextName =
    preserveCustomName && prev.name.trim().length > 0
      ? prev.name
      : buildDefaultRunName({
          projectName: chosenDs?.name,
          modality: targetModality,
          existingRunNames,
        });
  return {
    ...updated,
    name: nextName,
    dataset_id: projectId,
    trigger_word: chosenDs
      ? chosenDs.trigger_word
      : clearPresetOnSwitch
        ? ""
        : (prev.trigger_word ?? ""),
    ...(clearPresetOnSwitch && needsModelSwitch ? { preset_id: null } : {}),
  };
}
