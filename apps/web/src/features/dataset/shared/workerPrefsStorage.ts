import type {
  AutoCropStartRequest,
  AutotagStartRequest,
  KeyframeStrategy,
  UpscaleStartRequest,
  VideoCaptionStartRequest,
} from "@/lib/api";
import { readStoredString, writeStoredString } from "@/lib/app/ui-state";

interface UpscaleDatasetPrefs {
  activePresetId?: string | null;
  manualModel?: NonNullable<UpscaleStartRequest["model"]> | null;
  manualScale?: number | null;
  customMinShortSide?: number | null;
}

interface AutoCropDatasetPrefs {
  activePresetId?: string | null;
  manualModel?: NonNullable<AutoCropStartRequest["model"]> | null;
  aspect?: NonNullable<AutoCropStartRequest["aspect"]>;
  framingPreset?: NonNullable<AutoCropStartRequest["framing_preset"]>;
  subjectPrompt?: string;
  padding?: number;
  overwriteExisting?: boolean;
}

interface AutotagDatasetPrefs {
  activePresetId?: string | null;
  manualModel?: AutotagStartRequest["model"] | null;
  manualQuant?: AutotagStartRequest["quantization"] | null;
  promptStyle?: AutotagStartRequest["prompt_style"];
  cleanVlmFiller?: boolean;
  ignoreTraits?: string;
  customPrompt?: string;
  overwriteExisting?: boolean;
  wd14GeneralThreshold?: number;
  wd14CharacterThreshold?: number;
  wd14ReplaceUnderscores?: boolean;
  wd14IncludeCharacterTags?: boolean;
  wd14IncludeRatingTags?: boolean;
}

interface VideoCaptionDatasetPrefs {
  activePresetId?: string | null;
  manualModel?: NonNullable<VideoCaptionStartRequest["model"]> | null;
  manualQuant?: NonNullable<VideoCaptionStartRequest["quantization"]> | null;
  promptStyle?: NonNullable<VideoCaptionStartRequest["prompt_style"]>;
  frameCount?: number;
  samplingStrategy?: KeyframeStrategy;
  useTrimRange?: boolean;
  cleanVlmFiller?: boolean;
  ignoreTraits?: string;
  customPrompt?: string;
  overwriteExisting?: boolean;
}

export interface DatasetWorkerPrefs {
  upscale?: UpscaleDatasetPrefs;
  autocrop?: AutoCropDatasetPrefs;
  autotag?: AutotagDatasetPrefs;
  videoCaption?: VideoCaptionDatasetPrefs;
}

const STORAGE_PREFIX = "lora-studio:dataset-worker-prefs:";

const SAFE_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
const AUTOCROP_ASPECTS: readonly NonNullable<AutoCropStartRequest["aspect"]>[] = [
  "auto_bucket",
  "1:1",
  "4:5",
  "5:4",
  "3:4",
  "4:3",
  "2:3",
  "3:2",
  "9:16",
  "16:9",
];
const AUTOCROP_FRAMINGS: readonly NonNullable<AutoCropStartRequest["framing_preset"]>[] = [
  "auto",
  "headshot",
  "upper_body",
  "full_body",
];
const AUTOTAG_QUANTS: readonly NonNullable<AutotagStartRequest["quantization"]>[] = [
  "4bit",
  "bf16",
  "fp16",
  "none",
];
const AUTOTAG_STYLES: readonly NonNullable<AutotagStartRequest["prompt_style"]>[] = [
  "detailed",
  "booru_tags",
  "concise",
];
const VIDEO_CAPTION_STYLES: readonly NonNullable<VideoCaptionStartRequest["prompt_style"]>[] = [
  "detailed",
  "motion_focus",
  "concise",
];
const KEYFRAME_STRATEGIES: readonly KeyframeStrategy[] = ["uniform", "scene"];

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asOneOf<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : undefined;
}

function asNullableOneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
): T | null | undefined {
  if (value === null) return null;
  return asOneOf(value, allowed);
}

function asNullableSafeId(value: unknown): string | null | undefined {
  if (value === null) return null;
  if (typeof value === "string" && SAFE_ID_RE.test(value)) {
    return value;
  }
  return undefined;
}

function asFiniteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function asBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function sanitizeUpscalePrefs(raw: unknown): UpscaleDatasetPrefs | undefined {
  if (!isPlainRecord(raw)) return undefined;
  const manualScale =
    raw.manualScale === null
      ? null
      : typeof raw.manualScale === "number" && [2, 3, 4].includes(raw.manualScale)
        ? raw.manualScale
        : undefined;
  const customMinShortSide =
    raw.customMinShortSide === null
      ? null
      : typeof raw.customMinShortSide === "number" &&
          Number.isFinite(raw.customMinShortSide) &&
          raw.customMinShortSide >= 256 &&
          raw.customMinShortSide <= 2048
        ? raw.customMinShortSide
        : undefined;
  return {
    activePresetId: asNullableSafeId(raw.activePresetId),
    manualModel: asNullableSafeId(raw.manualModel),
    manualScale,
    customMinShortSide,
  };
}

function sanitizeAutoCropPrefs(raw: unknown): AutoCropDatasetPrefs | undefined {
  if (!isPlainRecord(raw)) return undefined;
  return {
    activePresetId: asNullableSafeId(raw.activePresetId),
    manualModel: asNullableSafeId(raw.manualModel),
    aspect: asOneOf(raw.aspect, AUTOCROP_ASPECTS),
    framingPreset: asOneOf(raw.framingPreset, AUTOCROP_FRAMINGS),
    subjectPrompt: asString(raw.subjectPrompt),
    padding: asFiniteNumber(raw.padding),
    overwriteExisting: asBoolean(raw.overwriteExisting),
  };
}

function sanitizeAutotagPrefs(raw: unknown): AutotagDatasetPrefs | undefined {
  if (!isPlainRecord(raw)) return undefined;
  return {
    activePresetId: asNullableSafeId(raw.activePresetId),
    manualModel: asNullableSafeId(raw.manualModel),
    manualQuant: asNullableOneOf(raw.manualQuant, AUTOTAG_QUANTS),
    promptStyle: asOneOf(raw.promptStyle, AUTOTAG_STYLES),
    cleanVlmFiller: asBoolean(raw.cleanVlmFiller),
    ignoreTraits: asString(raw.ignoreTraits),
    customPrompt: asString(raw.customPrompt),
    overwriteExisting: asBoolean(raw.overwriteExisting),
    wd14GeneralThreshold: asFiniteNumber(raw.wd14GeneralThreshold),
    wd14CharacterThreshold: asFiniteNumber(raw.wd14CharacterThreshold),
    wd14ReplaceUnderscores: asBoolean(raw.wd14ReplaceUnderscores),
    wd14IncludeCharacterTags: asBoolean(raw.wd14IncludeCharacterTags),
    wd14IncludeRatingTags: asBoolean(raw.wd14IncludeRatingTags),
  };
}

function sanitizeVideoCaptionPrefs(raw: unknown): VideoCaptionDatasetPrefs | undefined {
  if (!isPlainRecord(raw)) return undefined;
  const frameCount =
    typeof raw.frameCount === "number" && [4, 6, 8].includes(raw.frameCount)
      ? raw.frameCount
      : undefined;
  return {
    activePresetId: asNullableSafeId(raw.activePresetId),
    manualModel: asNullableSafeId(raw.manualModel),
    manualQuant: asNullableOneOf(raw.manualQuant, AUTOTAG_QUANTS),
    promptStyle: asOneOf(raw.promptStyle, VIDEO_CAPTION_STYLES),
    frameCount,
    samplingStrategy: asOneOf(raw.samplingStrategy, KEYFRAME_STRATEGIES),
    useTrimRange: asBoolean(raw.useTrimRange),
    cleanVlmFiller: asBoolean(raw.cleanVlmFiller),
    ignoreTraits: asString(raw.ignoreTraits),
    customPrompt: asString(raw.customPrompt),
    overwriteExisting: asBoolean(raw.overwriteExisting),
  };
}

export function readDatasetWorkerPrefs(datasetId: string): DatasetWorkerPrefs {
  const raw = readStoredString(`${STORAGE_PREFIX}${datasetId}`);
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainRecord(parsed)) return {};
    return {
      upscale: sanitizeUpscalePrefs(parsed.upscale),
      autocrop: sanitizeAutoCropPrefs(parsed.autocrop),
      autotag: sanitizeAutotagPrefs(parsed.autotag),
      videoCaption: sanitizeVideoCaptionPrefs(parsed.videoCaption),
    };
  } catch {
    return {};
  }
}

export function writeDatasetWorkerPrefs(
  datasetId: string,
  patch: Partial<DatasetWorkerPrefs>,
): void {
  const current = readDatasetWorkerPrefs(datasetId);
  const next: DatasetWorkerPrefs = {
    upscale: patch.upscale !== undefined ? patch.upscale : current.upscale,
    autocrop: patch.autocrop !== undefined ? patch.autocrop : current.autocrop,
    autotag: patch.autotag !== undefined ? patch.autotag : current.autotag,
    videoCaption: patch.videoCaption !== undefined ? patch.videoCaption : current.videoCaption,
  };
  writeStoredString(`${STORAGE_PREFIX}${datasetId}`, JSON.stringify(next));
}
