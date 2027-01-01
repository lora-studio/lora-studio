import { Activity, Camera, Palette, User } from "lucide-react";
import {
  type DatasetToolModelOption,
  getDatasetTaskModelOptions,
} from "@/features/dataset/shared/datasetModelOptions";
import type { ModelChip } from "@/features/dataset/shared/modelOptionHelpers";
import type { WorkerTaskPresetItem } from "@/features/dataset/shared/WorkerTaskPresets";
import {
  filterOptionsByCapability,
  indexCapabilities,
  pickRecommendedOption,
} from "@/hooks/useHardwareCapabilities";
import type { HardwareCapabilitiesResponse, UserPreset, VideoCaptionStartRequest } from "@/lib/api";
import {
  asRecord,
  mergeTaskPresets,
  pickNumber,
  pickString,
} from "@/features/dataset/shared/presetMergeHelpers";

export type VideoCaptionModel = NonNullable<VideoCaptionStartRequest["model"]>;
export type VideoCaptionQuant = NonNullable<VideoCaptionStartRequest["quantization"]>;
export type VideoCaptionStyle = NonNullable<VideoCaptionStartRequest["prompt_style"]>;

export interface VideoCaptionModelOption extends DatasetToolModelOption {
  value: VideoCaptionModel;
  name: string;
  label: string;
  chips: ModelChip[];
}

export const VIDEO_CAPTION_MODEL_OPTIONS: VideoCaptionModelOption[] = [
  {
    value: "qwen25vl3b",
    name: "Qwen2.5-VL-3B",
    label: "Qwen2.5-VL-3B (4-bit · Multi-Frame)",
    chips: [
      { label: "4-bit", tone: "sky" },
      { label: "Fast 8GB", tone: "emerald" },
    ],
    group: "vlm",
    description:
      "Compact 3B vision-language model for detailed image and multi-frame video captioning.",
    engines: ["transformers", "mlx-vlm"],
    driver: "qwen25vl",
    offline: false,
    minVramGb: 6,
  },
  {
    value: "qwen25vl",
    name: "Qwen2.5-VL-7B",
    label: "Qwen2.5-VL-7B (4-bit · Best)",
    chips: [
      { label: "4-bit", tone: "sky" },
      { label: "Best", tone: "primary" },
    ],
    group: "vlm",
    description:
      "High-quality 7B vision-language model for rich image and multi-frame video descriptions.",
    engines: ["transformers", "mlx-vlm"],
    driver: "qwen25vl",
    offline: false,
    minVramGb: 8,
  },
  {
    value: "florence2",
    name: "Florence-2",
    label: "Florence-2 (Ultra-Fast · Low VRAM)",
    chips: [
      { label: "Ultra-Fast", tone: "emerald" },
      { label: "Low VRAM", tone: "neutral" },
    ],
    group: "vlm",
    description:
      "Fast, lightweight vision-language model for image/video captioning and phrase-grounding auto-crop.",
    engines: ["transformers"],
    driver: "florence2",
    offline: false,
    minVramGb: 2,
  },
  {
    value: "heuristic",
    name: "Local Heuristic",
    label: "Local Heuristic (Offline · No AI)",
    chips: [{ label: "Offline", tone: "neutral" }],
    group: "offline",
    description: "Instant offline Pillow heuristic fallback with zero ML dependencies.",
    engines: [],
    driver: "heuristic",
    offline: true,
    minVramGb: 0,
  },
];

export const VIDEO_CAPTION_QUANT_OPTIONS: Array<{ value: VideoCaptionQuant; label: string }> = [
  { value: "4bit", label: "4-bit NF4 (bitsandbytes)" },
  { value: "bf16", label: "bfloat16" },
  { value: "fp16", label: "float16" },
  { value: "none", label: "None (CPU / Full)" },
];

export const VIDEO_CAPTION_STYLE_OPTIONS: Array<{ value: VideoCaptionStyle; label: string }> = [
  { value: "detailed", label: "Detailed Scene + Motion" },
  { value: "motion_focus", label: "Motion & Camera Focus" },
  { value: "concise", label: "Concise One-Sentence" },
];

export type VideoCaptionPresetId = string;

export interface VideoCaptionPreset extends WorkerTaskPresetItem<VideoCaptionPresetId> {
  promptStyle: VideoCaptionStyle;
  customPrompt: string;
  model?: VideoCaptionModel;
  quantization?: VideoCaptionQuant;
  ignoreTraits?: string;
  frameCount?: number;
  samplingStrategy?: "uniform" | "scene";
}

export const VIDEO_CAPTION_PRESETS: readonly VideoCaptionPreset[] = [
  {
    id: "action_motion",
    label: "Action / Motion",
    icon: Activity,
    promptStyle: "motion_focus",
    customPrompt:
      "Start directly with the subject performing the action in the present tense. Describe the chronological progression across the frames: starting position, exact movement, speed (slow, sudden, steady), direction, interactions with objects, and how the camera moves relative to the subject. Keep the wording literal and objective without introductory phrases.",
    hint: "Emphasizes temporal progression, action verbs, and motion speed.",
  },
  {
    id: "character_video",
    label: "Character Video",
    icon: User,
    promptStyle: "detailed",
    customPrompt:
      "Start directly with the subject in the present tense. Describe clothing, pose changes, actions, shifting facial expressions, gaze, environment, lighting, and camera framing across the clip. Focus on what changes over time and omit permanent identity traits. Avoid introductory phrases and subjective adjectives.",
    hint: "Keeps appearance & action descriptive while preserving trigger-word identity.",
  },
  {
    id: "camera_movement",
    label: "Camera Work",
    icon: Camera,
    promptStyle: "motion_focus",
    customPrompt:
      "Start directly with the shot type and camera behavior in the present tense. Explicitly specify the camera motion (static, slow pan left/right, tilt up/down, dolly in/out, tracking shot, handheld shake, zoom), speed, focal plane shifts, and how the framing of the main subject evolves from start to finish. Keep descriptions factual and concise.",
    hint: "Ideal for training cinematic camera motion or lens LoRAs.",
  },
  {
    id: "style_video",
    label: "Video Style",
    icon: Palette,
    promptStyle: "detailed",
    customPrompt:
      "Start directly with the scene in the present tense. Describe strictly the concrete subjects, their actions, motion progression, environment, lighting direction, and camera movement from beginning to end. Use plain, literal phrasing focused solely on the scene content rather than visual styling or rendering.",
    hint: "Omits medium/style terms so the LoRA absorbs the visual aesthetic.",
  },
];

function parseVideoStyle(raw: unknown, fallback: VideoCaptionStyle): VideoCaptionStyle {
  return raw === "detailed" || raw === "motion_focus" || raw === "concise" ? raw : fallback;
}

function parseVideoQuant(raw: unknown): VideoCaptionQuant | undefined {
  return raw === "4bit" || raw === "bf16" || raw === "fp16" || raw === "none" ? raw : undefined;
}

function parseSamplingStrategy(raw: unknown): "uniform" | "scene" | undefined {
  return raw === "uniform" || raw === "scene" ? raw : undefined;
}

export function mergeVideoCaptionPresets(userPresets: readonly UserPreset[]): VideoCaptionPreset[] {
  return mergeTaskPresets(VIDEO_CAPTION_PRESETS, userPresets, {
    applyOverride: (builtin, row) => {
      const cfg = asRecord(row.config);
      return {
        ...builtin,
        model: pickString(cfg, "model") ?? builtin.model,
        quantization: parseVideoQuant(cfg.quantization) ?? builtin.quantization,
        promptStyle: parseVideoStyle(cfg.promptStyle, builtin.promptStyle),
        customPrompt: pickString(cfg, "customPrompt") ?? builtin.customPrompt,
        ignoreTraits: pickString(cfg, "ignoreTraits") ?? builtin.ignoreTraits,
        frameCount: pickNumber(cfg, "frameCount") ?? builtin.frameCount,
        samplingStrategy: parseSamplingStrategy(cfg.samplingStrategy) ?? builtin.samplingStrategy,
      };
    },
    buildCustom: (row, defaultIcon) => {
      const cfg = asRecord(row.config);
      return {
        id: row.id,
        label: row.name,
        hint: row.description,
        icon: defaultIcon,
        model: pickString(cfg, "model"),
        quantization: parseVideoQuant(cfg.quantization),
        promptStyle: parseVideoStyle(cfg.promptStyle, "detailed"),
        customPrompt: pickString(cfg, "customPrompt") ?? "",
        ignoreTraits: pickString(cfg, "ignoreTraits"),
        frameCount: pickNumber(cfg, "frameCount"),
        samplingStrategy: parseSamplingStrategy(cfg.samplingStrategy),
      };
    },
  });
}

export function resolveVideoCaptionCapabilities({
  capabilities,
  hideUnsupported,
  manualModel,
  manualQuant,
}: {
  capabilities: HardwareCapabilitiesResponse | null;
  hideUnsupported: boolean;
  manualModel: VideoCaptionModel | null;
  manualQuant: VideoCaptionQuant | null;
}) {
  const allModels = getDatasetTaskModelOptions(
    capabilities,
    "video_caption",
    VIDEO_CAPTION_MODEL_OPTIONS,
  );
  const modelCapMap = indexCapabilities(capabilities?.dataset.autotag_models);
  const filteredModels = filterOptionsByCapability(allModels, modelCapMap, hideUnsupported);

  const recommendedModel = pickRecommendedOption(filteredModels.visible, modelCapMap);
  const desiredModel = (manualModel ?? recommendedModel ?? "qwen25vl3b") as VideoCaptionModel;
  const effectiveModel = (
    filteredModels.visible.some((o) => o.value === desiredModel)
      ? desiredModel
      : (recommendedModel ?? desiredModel)
  ) as VideoCaptionModel;

  const quantCapMap = indexCapabilities(
    capabilities?.dataset.autotag_model_quantizations?.[effectiveModel] ??
      capabilities?.dataset.autotag_quantizations,
  );
  const filteredQuants = filterOptionsByCapability(
    VIDEO_CAPTION_QUANT_OPTIONS,
    quantCapMap,
    hideUnsupported,
  );

  const recommendedQuant = pickRecommendedOption(filteredQuants.visible, quantCapMap);
  const desiredQuant = (manualQuant ?? recommendedQuant ?? "4bit") as VideoCaptionQuant;
  const effectiveQuant = (
    filteredQuants.visible.some((o) => o.value === desiredQuant)
      ? desiredQuant
      : (recommendedQuant ?? desiredQuant)
  ) as VideoCaptionQuant;

  const selectedModelCap = modelCapMap.get(effectiveModel);
  const selectedQuantCap = quantCapMap.get(effectiveQuant);
  const showQuantField = !hideUnsupported || effectiveModel !== "heuristic";
  const totalHiddenCount =
    filteredModels.hiddenCount + (showQuantField ? filteredQuants.hiddenCount : 0);
  const totalUnsupportedCount =
    filteredModels.unsupportedCount + (showQuantField ? filteredQuants.unsupportedCount : 0);

  return {
    modelCapMap,
    filteredModels,
    effectiveModel,
    quantCapMap,
    filteredQuants,
    effectiveQuant,
    selectedModelCap,
    selectedQuantCap,
    showQuantField,
    totalHiddenCount,
    totalUnsupportedCount,
  };
}
