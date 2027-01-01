import { Box, Film, PersonStanding, Sparkles, User } from "lucide-react";
import {
  type DatasetToolModelOption,
  getDatasetTaskModelOptions,
} from "@/features/dataset/shared/datasetModelOptions";
import type { ModelChip } from "@/features/dataset/shared/modelOptionHelpers";
import type { WorkerTaskPresetItem } from "@/features/dataset/shared/WorkerTaskPresets";
import {
  asRecord,
  mergeTaskPresets,
  pickNumber,
  pickString,
  pickStringArray,
} from "@/features/dataset/shared/presetMergeHelpers";
import type { AutoCropStartRequest, HardwareCapabilitiesResponse, UserPreset } from "@/lib/api";

export type AutoCropModelGroup = string;

export interface AutoCropModelOption extends DatasetToolModelOption {
  value: NonNullable<AutoCropStartRequest["model"]>;
  name: string;
  label: string;
  chips: ModelChip[];
  group: AutoCropModelGroup;
  description: string;
}

export const AUTOCROP_GROUP_ORDER: readonly string[] = ["yolo", "vlm", "offline"];

export const AUTOCROP_GROUP_LABELS: Record<string, string> = {
  yolo: "YOLO Face & Person (Fast ONNX · CPU/GPU)",
  vlm: "Vision-Language Grounding (GPU)",
  offline: "Offline Fallback",
};

export const AUTOCROP_MODEL_OPTIONS: AutoCropModelOption[] = [
  {
    value: "yolo_face",
    name: "YOLOv11s Face",
    label: "YOLOv11s Face (Photo / General)",
    chips: [
      { label: "Photo", tone: "sky" },
      { label: "Fast ONNX", tone: "emerald" },
      { label: "No VRAM", tone: "neutral" },
    ],
    group: "yolo",
    description:
      "Fast face detector for precise headshot, upper-body, and portrait centering without GPU VRAM.",
    engines: ["onnxruntime"],
    driver: "yolo",
    offline: false,
    minVramGb: 0,
  },
  {
    value: "yolo_person",
    name: "YOLOv11s Person",
    label: "YOLOv11s Person (Photo / General)",
    chips: [
      { label: "Photo", tone: "sky" },
      { label: "Full Body", tone: "primary" },
      { label: "Fast ONNX", tone: "emerald" },
    ],
    group: "yolo",
    description: "Detects full human silhouettes for upper-body or full-body photo LoRA framing.",
    engines: ["onnxruntime"],
    driver: "yolo",
    offline: false,
    minVramGb: 0,
  },
  {
    value: "yolo_anime_face",
    name: "YOLOv8s Anime Face",
    label: "YOLOv8s Anime Face v1.4",
    chips: [
      { label: "Anime", tone: "amber" },
      { label: "Face", tone: "sky" },
      { label: "ONNX", tone: "emerald" },
    ],
    group: "yolo",
    description: "Tuned for anime and 2D illustration faces with accurate headshot/bust framing.",
    engines: ["onnxruntime"],
    driver: "yolo",
    offline: false,
    minVramGb: 0,
  },
  {
    value: "yolo_anime_person",
    name: "YOLOv8s Anime Person",
    label: "YOLOv8s Anime Person v1.3",
    chips: [
      { label: "Anime", tone: "amber" },
      { label: "Full Body", tone: "primary" },
      { label: "ONNX", tone: "emerald" },
    ],
    group: "yolo",
    description: "Detects full anime/illustration characters for body-aware cropping.",
    engines: ["onnxruntime"],
    driver: "yolo",
    offline: false,
    minVramGb: 0,
  },
  {
    value: "florence2",
    name: "Florence-2 Grounding",
    label: "Florence-2 Subject Grounding (AI · GPU)",
    chips: [
      { label: "Any Object", tone: "primary" },
      { label: "GPU", tone: "sky" },
    ],
    group: "vlm",
    description: "Open-vocabulary subject grounding for arbitrary objects, scenes, or prompts.",
    engines: ["transformers"],
    driver: "florence2",
    offline: false,
    minVramGb: 2,
  },
  {
    value: "heuristic",
    name: "Local Saliency",
    label: "Fast Local Saliency (Offline · No GPU)",
    chips: [
      { label: "Offline", tone: "neutral" },
      { label: "Instant", tone: "emerald" },
    ],
    group: "offline",
    description: "Instant Pillow edge-saliency framing with zero ML dependencies.",
    engines: [],
    driver: "heuristic",
    offline: true,
    minVramGb: 0,
  },
];

export function getAutoCropModelOptions(
  capabilities: HardwareCapabilitiesResponse | null | undefined,
): AutoCropModelOption[] {
  return getDatasetTaskModelOptions(capabilities, "autocrop", AUTOCROP_MODEL_OPTIONS);
}

export function isYoloAutoCropModel(model: string): boolean {
  return model.startsWith("yolo_");
}

export const FRAMING_PRESET_OPTIONS: Array<{
  value: NonNullable<AutoCropStartRequest["framing_preset"]>;
  label: string;
}> = [
  { value: "auto", label: "Auto (Tight Subject)" },
  { value: "headshot", label: "Headshot (Face & Hair)" },
  { value: "upper_body", label: "Upper Body (Bust / Torso)" },
  { value: "full_body", label: "Full Body (Full Silhouette)" },
];

export const ASPECT_OPTIONS: Array<{
  value: NonNullable<AutoCropStartRequest["aspect"]>;
  label: string;
}> = [
  { value: "auto_bucket", label: "Auto (Closest Trainer Bucket)" },
  { value: "1:1", label: "1:1 Square" },
  { value: "4:5", label: "4:5 Portrait" },
  { value: "3:4", label: "3:4 Portrait" },
  { value: "2:3", label: "2:3 Portrait" },
  { value: "9:16", label: "9:16 Vertical" },
  { value: "5:4", label: "5:4 Landscape" },
  { value: "4:3", label: "4:3 Landscape" },
  { value: "3:2", label: "3:2 Landscape" },
  { value: "16:9", label: "16:9 Widescreen" },
];

export type AutoCropTaskPresetId = string;

export interface AutoCropTaskPreset extends WorkerTaskPresetItem<AutoCropTaskPresetId> {
  preferredModels: readonly NonNullable<AutoCropStartRequest["model"]>[];
  model?: NonNullable<AutoCropStartRequest["model"]>;
  framing: NonNullable<AutoCropStartRequest["framing_preset"]>;
  aspect: NonNullable<AutoCropStartRequest["aspect"]>;
  padding: number;
  subjectPrompt?: string;
}

export const AUTOCROP_TASK_PRESETS: readonly AutoCropTaskPreset[] = [
  {
    id: "portrait_photo",
    label: "Photo Portrait",
    icon: User,
    preferredModels: ["yolo_face", "florence2", "heuristic"],
    framing: "headshot",
    aspect: "auto_bucket",
    padding: 0.22,
    hint: "YOLOv11s Face · Headshot framing · 22% breathing room",
  },
  {
    id: "full_body",
    label: "Full Body",
    icon: PersonStanding,
    preferredModels: ["yolo_person", "florence2", "heuristic"],
    framing: "full_body",
    aspect: "2:3",
    padding: 0.14,
    hint: "YOLOv11s Person · Full silhouette · 2:3 vertical",
  },
  {
    id: "anime_character",
    label: "Anime Character",
    icon: Sparkles,
    preferredModels: ["yolo_anime_face", "yolo_anime_person", "florence2"],
    framing: "upper_body",
    aspect: "auto_bucket",
    padding: 0.2,
    hint: "YOLOv8s Anime Face · Upper body · Closest bucket",
  },
  {
    id: "product_object",
    label: "Product / Object",
    icon: Box,
    preferredModels: ["florence2", "heuristic"],
    framing: "auto",
    aspect: "1:1",
    subjectPrompt: "main object, product",
    padding: 0.16,
    hint: "Florence-2 Grounding · 1:1 square · Object-centered",
  },
  {
    id: "wide_scene",
    label: "Wide / Scene",
    icon: Film,
    preferredModels: ["heuristic", "florence2"],
    framing: "auto",
    aspect: "16:9",
    padding: 0.08,
    hint: "Fast Saliency · 16:9 widescreen · Minimal crop",
  },
];

function parseFraming(
  raw: unknown,
  fallback: NonNullable<AutoCropStartRequest["framing_preset"]>,
): NonNullable<AutoCropStartRequest["framing_preset"]> {
  return raw === "auto" || raw === "headshot" || raw === "upper_body" || raw === "full_body"
    ? raw
    : fallback;
}

function parseAspect(
  raw: unknown,
  fallback: NonNullable<AutoCropStartRequest["aspect"]>,
): NonNullable<AutoCropStartRequest["aspect"]> {
  const valid = new Set(ASPECT_OPTIONS.map((o) => o.value));
  return typeof raw === "string" && valid.has(raw as NonNullable<AutoCropStartRequest["aspect"]>)
    ? (raw as NonNullable<AutoCropStartRequest["aspect"]>)
    : fallback;
}

export function mergeAutoCropPresets(userPresets: readonly UserPreset[]): AutoCropTaskPreset[] {
  return mergeTaskPresets(AUTOCROP_TASK_PRESETS, userPresets, {
    applyOverride: (builtin, row) => {
      const cfg = asRecord(row.config);
      return {
        ...builtin,
        model: pickString(cfg, "model") ?? builtin.model,
        preferredModels: pickStringArray(cfg, "preferredModels") ?? builtin.preferredModels,
        framing: parseFraming(cfg.framing, builtin.framing),
        aspect: parseAspect(cfg.aspect, builtin.aspect),
        padding: pickNumber(cfg, "padding") ?? builtin.padding,
        subjectPrompt: pickString(cfg, "subjectPrompt") ?? builtin.subjectPrompt,
      };
    },
    buildCustom: (row, defaultIcon) => {
      const cfg = asRecord(row.config);
      const model = pickString(cfg, "model");
      return {
        id: row.id,
        label: row.name,
        hint: row.description,
        icon: defaultIcon,
        model,
        preferredModels: pickStringArray(cfg, "preferredModels") ?? (model ? [model] : []),
        framing: parseFraming(cfg.framing, "auto"),
        aspect: parseAspect(cfg.aspect, "auto_bucket"),
        padding: pickNumber(cfg, "padding") ?? 0.18,
        subjectPrompt: pickString(cfg, "subjectPrompt"),
      };
    },
  });
}
