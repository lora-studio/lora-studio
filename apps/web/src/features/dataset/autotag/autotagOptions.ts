import { Box, Camera, Palette, Tags, User } from "lucide-react";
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
import type { AutotagStartRequest, HardwareCapabilitiesResponse, UserPreset } from "@/lib/api";
import {
  asRecord,
  mergeTaskPresets,
  pickBoolean,
  pickNumber,
  pickString,
  pickStringArray,
} from "@/features/dataset/shared/presetMergeHelpers";

export type AutotagModelGroup = string;

export interface AutotagModelOption extends DatasetToolModelOption {
  value: NonNullable<AutotagStartRequest["model"]>;
  name: string;
  label: string;
  chips: ModelChip[];
  group: AutotagModelGroup;
}

export const AUTOTAG_GROUP_ORDER: readonly string[] = ["vlm", "booru", "offline"];

export const AUTOTAG_GROUP_LABELS: Record<string, string> = {
  vlm: "Vision-Language Models",
  booru: "Danbooru Taggers (SDXL / Pony / Illustrious)",
  offline: "Offline Fallback",
};

export const MODEL_OPTIONS: AutotagModelOption[] = [
  {
    value: "qwen25vl3b",
    name: "Qwen2.5-VL-3B",
    label: "Qwen2.5-VL-3B (4-bit · Fast 8GB)",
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
    value: "joycaption_beta1",
    name: "JoyCaption Beta One",
    label: "JoyCaption Beta One (Uncensored · Latest)",
    chips: [
      { label: "Uncensored", tone: "amber" },
      { label: "Latest", tone: "primary" },
    ],
    group: "vlm",
    description: "Updated JoyCaption Beta One VLM for detailed, natural-language image captioning.",
    engines: ["transformers"],
    driver: "joycaption",
    offline: false,
    minVramGb: 8,
  },
  {
    value: "joycaption",
    name: "JoyCaption Alpha Two",
    label: "JoyCaption Alpha Two (Legacy)",
    chips: [{ label: "Legacy", tone: "neutral" }],
    group: "vlm",
    description:
      "Llama-based vision-language captioner tuned for descriptive LoRA training datasets.",
    engines: ["transformers"],
    driver: "joycaption",
    offline: false,
    minVramGb: 8,
  },
  {
    value: "wd14_swinv2",
    name: "WD14 SwinV2 v3",
    label: "WD14 SwinV2 v3 (Fast · Danbooru)",
    chips: [
      { label: "Fast", tone: "emerald" },
      { label: "Danbooru", tone: "sky" },
    ],
    group: "booru",
    description: "Fast Danbooru tagger (SwinV2) suitable for anime datasets on GPU or CPU.",
    engines: ["timm"],
    driver: "wd14",
    offline: false,
    minVramGb: 0,
  },
  {
    value: "wd14_eva02",
    name: "WD14 EVA02-Large v3",
    label: "WD14 EVA02-Large v3 (Best · Danbooru)",
    chips: [
      { label: "Best", tone: "primary" },
      { label: "Danbooru", tone: "sky" },
    ],
    group: "booru",
    description: "High-accuracy Danbooru tagger (EVA02-Large) for anime and illustration datasets.",
    engines: ["timm"],
    driver: "wd14",
    offline: false,
    minVramGb: 0,
  },
  {
    value: "heuristic",
    name: "Local Heuristic",
    label: "Local Heuristic (Fallback · No AI)",
    chips: [{ label: "Offline", tone: "neutral" }],
    group: "offline",
    description: "Instant offline Pillow heuristic fallback with zero ML dependencies.",
    engines: [],
    driver: "heuristic",
    offline: true,
    minVramGb: 0,
  },
];

export type AutotagTaskPresetId = string;

export interface AutotagTaskPreset extends WorkerTaskPresetItem<AutotagTaskPresetId> {
  mode: "vlm" | "booru";
  promptStyle: NonNullable<AutotagStartRequest["prompt_style"]>;
  customPrompt: string;
  preferredModels: readonly NonNullable<AutotagStartRequest["model"]>[];
  model?: NonNullable<AutotagStartRequest["model"]>;
  quantization?: NonNullable<AutotagStartRequest["quantization"]>;
  ignoreTraits?: string;
  wd14GeneralThreshold?: number;
  wd14CharacterThreshold?: number;
  wd14ReplaceUnderscores?: boolean;
  wd14IncludeCharacterTags?: boolean;
  wd14IncludeRatingTags?: boolean;
}

export const AUTOTAG_TASK_PRESETS: readonly AutotagTaskPreset[] = [
  {
    id: "portrait",
    label: "Portrait / Character",
    icon: User,
    mode: "vlm",
    promptStyle: "detailed",
    preferredModels: ["qwen25vl", "qwen25vl3b", "joycaption_beta1"],
    customPrompt:
      'Start directly with the subject (e.g., "A woman", "A man") in the present tense. Describe only variable attributes: pose, body orientation, facial expression, gaze direction, clothing, accessories, held objects, background environment, lighting direction and quality, and camera framing (close-up, medium shot, angle). Omit permanent facial features, age, ethnicity, and hair traits unless clearly unusual or altered. Keep the tone factual and objective with no quality buzzwords or filler phrases.',
    hint: "Focuses on pose, outfit, lighting & framing while keeping identity in the trigger word.",
  },
  {
    id: "object",
    label: "Product / Object",
    icon: Box,
    mode: "vlm",
    promptStyle: "detailed",
    preferredModels: ["qwen25vl", "qwen25vl3b", "joycaption_beta1"],
    customPrompt:
      'Start directly with the object in the present tense. Describe its exact shape, materials, surface textures, colors, visible text or branding, placement, orientation, surrounding props, background, lighting, and camera angle. Use plain, factual language without subjective praise or filler phrases like "This photo shows".',
    hint: "Emphasizes material, shape, angle, and studio context for object LoRAs.",
  },
  {
    id: "style",
    label: "Art Style",
    icon: Palette,
    mode: "vlm",
    promptStyle: "detailed",
    preferredModels: ["qwen25vl", "qwen25vl3b", "joycaption_beta1"],
    customPrompt:
      "Start directly with the main subject in the present tense. Describe strictly the concrete content: who or what is present, poses, actions, clothing, setting, spatial layout, dominant colors, and lighting direction. Write in a neutral, literal manner focusing purely on what is depicted, leaving out any description of artistic medium, technique, rendering, or aesthetic mood.",
    hint: "Describes scene content only — omits medium/style words so the LoRA absorbs the style.",
  },
  {
    id: "camera_filter",
    label: "Retro / Camera Look",
    icon: Camera,
    mode: "vlm",
    promptStyle: "detailed",
    preferredModels: ["qwen25vl", "qwen25vl3b", "joycaption_beta1"],
    customPrompt:
      "Start directly with the subject in the present tense. Describe strictly the real-world scene: subjects, actions, clothing, expressions, props, environment, time of day, and framing. Write literally about the objects in front of the lens using plain, factual wording, omitting any commentary on image quality, optical defects, color grading, or equipment.",
    hint: "Omits film grain, blur, noise & camera artifacts to train vintage or bad-camera filter LoRAs.",
  },
  {
    id: "anime_booru",
    label: "Anime / Danbooru",
    icon: Tags,
    mode: "booru",
    promptStyle: "booru_tags",
    preferredModels: ["wd14_eva02", "wd14_swinv2"],
    customPrompt: "",
    hint: "Switches to WD14 Danbooru tagger for SDXL, Pony & Illustrious workflows.",
  },
];

export function isWd14Model(model: string): boolean {
  return model === "wd14_swinv2" || model === "wd14_eva02";
}

function parseAutotagMode(raw: unknown, fallback: "vlm" | "booru"): "vlm" | "booru" {
  return raw === "booru" || raw === "vlm" ? raw : fallback;
}

function parsePromptStyle(
  raw: unknown,
  fallback: NonNullable<AutotagStartRequest["prompt_style"]>,
): NonNullable<AutotagStartRequest["prompt_style"]> {
  return raw === "detailed" || raw === "booru_tags" || raw === "concise" ? raw : fallback;
}

function parseQuantization(
  raw: unknown,
): NonNullable<AutotagStartRequest["quantization"]> | undefined {
  return raw === "4bit" || raw === "bf16" || raw === "fp16" || raw === "none" ? raw : undefined;
}

export function mergeAutotagPresets(userPresets: readonly UserPreset[]): AutotagTaskPreset[] {
  return mergeTaskPresets(AUTOTAG_TASK_PRESETS, userPresets, {
    applyOverride: (builtin, row) => {
      const cfg = asRecord(row.config);
      const model = pickString(cfg, "model") ?? builtin.model;
      const mode = parseAutotagMode(cfg.mode, model && isWd14Model(model) ? "booru" : builtin.mode);
      return {
        ...builtin,
        mode,
        model,
        quantization: parseQuantization(cfg.quantization) ?? builtin.quantization,
        promptStyle: parsePromptStyle(cfg.promptStyle, builtin.promptStyle),
        customPrompt: pickString(cfg, "customPrompt") ?? builtin.customPrompt,
        ignoreTraits: pickString(cfg, "ignoreTraits") ?? builtin.ignoreTraits,
        preferredModels: pickStringArray(cfg, "preferredModels") ?? builtin.preferredModels,
        wd14GeneralThreshold:
          pickNumber(cfg, "wd14GeneralThreshold") ?? builtin.wd14GeneralThreshold,
        wd14CharacterThreshold:
          pickNumber(cfg, "wd14CharacterThreshold") ?? builtin.wd14CharacterThreshold,
        wd14ReplaceUnderscores:
          pickBoolean(cfg, "wd14ReplaceUnderscores") ?? builtin.wd14ReplaceUnderscores,
        wd14IncludeCharacterTags:
          pickBoolean(cfg, "wd14IncludeCharacterTags") ?? builtin.wd14IncludeCharacterTags,
        wd14IncludeRatingTags:
          pickBoolean(cfg, "wd14IncludeRatingTags") ?? builtin.wd14IncludeRatingTags,
      };
    },
    buildCustom: (row, defaultIcon) => {
      const cfg = asRecord(row.config);
      const model = pickString(cfg, "model");
      const mode = parseAutotagMode(cfg.mode, model && isWd14Model(model) ? "booru" : "vlm");
      return {
        id: row.id,
        label: row.name,
        hint: row.description,
        icon: defaultIcon,
        mode,
        model,
        quantization: parseQuantization(cfg.quantization),
        promptStyle: parsePromptStyle(
          cfg.promptStyle,
          mode === "booru" ? "booru_tags" : "detailed",
        ),
        customPrompt: pickString(cfg, "customPrompt") ?? "",
        ignoreTraits: pickString(cfg, "ignoreTraits"),
        preferredModels: pickStringArray(cfg, "preferredModels") ?? (model ? [model] : []),
        wd14GeneralThreshold: pickNumber(cfg, "wd14GeneralThreshold"),
        wd14CharacterThreshold: pickNumber(cfg, "wd14CharacterThreshold"),
        wd14ReplaceUnderscores: pickBoolean(cfg, "wd14ReplaceUnderscores"),
        wd14IncludeCharacterTags: pickBoolean(cfg, "wd14IncludeCharacterTags"),
        wd14IncludeRatingTags: pickBoolean(cfg, "wd14IncludeRatingTags"),
      };
    },
  });
}

export const QUANT_OPTIONS: Array<{
  value: NonNullable<AutotagStartRequest["quantization"]>;
  label: string;
}> = [
  { value: "4bit", label: "4-bit NF4 (bitsandbytes)" },
  { value: "bf16", label: "bfloat16" },
  { value: "fp16", label: "float16" },
  { value: "none", label: "None (CPU / Full)" },
];

export const STYLE_OPTIONS: Array<{
  value: NonNullable<AutotagStartRequest["prompt_style"]>;
  label: string;
}> = [
  { value: "detailed", label: "Detailed Natural (Flux / SD3.5)" },
  { value: "booru_tags", label: "Comma Tags (SDXL)" },
  { value: "concise", label: "Concise One-Sentence" },
];

export function resolveAutotagCapabilities({
  capabilities,
  hideUnsupported,
  manualModel,
  manualQuant,
}: {
  capabilities: HardwareCapabilitiesResponse | null;
  hideUnsupported: boolean;
  manualModel: AutotagStartRequest["model"] | null;
  manualQuant: AutotagStartRequest["quantization"] | null;
}) {
  const allModels = getDatasetTaskModelOptions(capabilities, "autotag", MODEL_OPTIONS);
  const modelCapMap = indexCapabilities(capabilities?.dataset.autotag_models);
  const filteredModels = filterOptionsByCapability(allModels, modelCapMap, hideUnsupported);

  const recommendedModel = pickRecommendedOption(filteredModels.visible, modelCapMap);
  const desiredModel = (manualModel ?? recommendedModel ?? "qwen25vl3b") as NonNullable<
    AutotagStartRequest["model"]
  >;
  const effectiveModel = (
    filteredModels.visible.some((o) => o.value === desiredModel)
      ? desiredModel
      : (recommendedModel ?? desiredModel)
  ) as NonNullable<AutotagStartRequest["model"]>;

  const quantCapMap = indexCapabilities(
    capabilities?.dataset.autotag_model_quantizations?.[effectiveModel] ??
      capabilities?.dataset.autotag_quantizations,
  );
  const filteredQuants = filterOptionsByCapability(QUANT_OPTIONS, quantCapMap, hideUnsupported);

  const recommendedQuant = pickRecommendedOption(filteredQuants.visible, quantCapMap);
  const desiredQuant = (manualQuant ?? recommendedQuant ?? "4bit") as NonNullable<
    AutotagStartRequest["quantization"]
  >;

  const effectiveQuant = (
    filteredQuants.visible.some((o) => o.value === desiredQuant)
      ? desiredQuant
      : (recommendedQuant ?? desiredQuant)
  ) as NonNullable<AutotagStartRequest["quantization"]>;

  const selectedModelOption = allModels.find((o) => o.value === effectiveModel);
  const selectedModelCap = modelCapMap.get(effectiveModel);
  const selectedQuantCap = quantCapMap.get(effectiveQuant);
  const isWd14 =
    selectedModelOption?.driver === "wd14" ||
    Boolean(selectedModelOption?.engines.includes("timm")) ||
    isWd14Model(effectiveModel);
  const isOffline = Boolean(selectedModelOption?.offline) || effectiveModel === "heuristic";
  const showQuantField = !hideUnsupported || (!isOffline && !isWd14);
  const countQuants = showQuantField && !isOffline;
  const totalHiddenCount =
    filteredModels.hiddenCount + (countQuants ? filteredQuants.hiddenCount : 0);
  const totalUnsupportedCount =
    filteredModels.unsupportedCount + (countQuants ? filteredQuants.unsupportedCount : 0);

  return {
    allModels,
    modelCapMap,
    filteredModels,
    effectiveModel,
    isWd14,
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
