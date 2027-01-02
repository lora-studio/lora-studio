import type { CommunityPreset, TrainingConfig } from "@/lib/api";
import { recommendCheckpointCount, recommendStepsForDataset } from "./trainingConfigHelpers";
import type { ModelMemoryProfile, TrainingHardwareContext } from "./trainingMemoryProfile";

export type EditableCommunityPresetOverrides = NonNullable<CommunityPreset["overrides"]> & {
  quantization_precision?: TrainingConfig["quantization_precision"];
  checkpoint_count?: number;
};

export type EditableCommunityPreset = Omit<CommunityPreset, "overrides"> & {
  overrides?: EditableCommunityPresetOverrides;
};

export interface EvaluatedCommunityPreset {
  preset: EditableCommunityPreset;
  support: "supported" | "unsupported";
  reason?: string;
}

function evaluateCommunityPresetSupport(
  preset: CommunityPreset,
  hw: TrainingHardwareContext,
): { support: "supported" | "unsupported"; reason?: string } {
  if (hw.isRemote) {
    return { support: "supported" };
  }
  if (hw.isAppleMflux) {
    const requiredGb = Math.max(24, preset.recommended_vram_gb);
    if (hw.ramGb < requiredGb) {
      return {
        support: "unsupported",
        reason: `Requires ≥${requiredGb} GB Unified Memory (detected ${hw.ramGb.toFixed(1)} GB).`,
      };
    }
    return { support: "supported" };
  }
  if (!hw.hasGpu) {
    if (preset.recommended_vram_gb > 8) {
      return {
        support: "unsupported",
        reason: `Requires a GPU with ≥${preset.recommended_vram_gb} GB VRAM.`,
      };
    }
    return { support: "supported" };
  }

  const thresholdGb = Math.max(preset.recommended_vram_gb - 1.5, 4.5);
  if (hw.vramGb > 0 && hw.vramGb < thresholdGb) {
    return {
      support: "unsupported",
      reason: `Requires ≥${preset.recommended_vram_gb} GB VRAM (detected ${hw.vramGb.toFixed(1)} GB).`,
    };
  }
  return { support: "supported" };
}

export function partitionCommunityPresetsForModel(
  presets: readonly CommunityPreset[],
  {
    modality,
    modelId,
    modelGroup,
    hw,
    hideUnsupported,
  }: {
    modality: "image" | "video";
    modelId: string;
    modelGroup?: string;
    hw: TrainingHardwareContext;
    hideUnsupported: boolean;
  },
): {
  visible: EvaluatedCommunityPreset[];
  hiddenCount: number;
  unsupportedCount: number;
  hiddenVramSummary: string | null;
} {
  const matching = presets.filter((preset) => {
    if (preset.modality !== modality) return false;
    const targetModels = preset.target_models ?? [];
    const targetGroups = preset.target_groups ?? [];
    if (targetModels.length === 0 && targetGroups.length === 0) return true;
    if (targetModels.includes(modelId)) return true;
    return Boolean(modelGroup) && targetGroups.includes(modelGroup ?? "");
  });

  const sorted = matching.toSorted((a, b) => {
    const aExact = (a.target_models ?? []).includes(modelId) ? 0 : 1;
    const bExact = (b.target_models ?? []).includes(modelId) ? 0 : 1;
    if (aExact !== bExact) return aExact - bExact;
    if (a.recommended_vram_gb !== b.recommended_vram_gb) {
      return a.recommended_vram_gb - b.recommended_vram_gb;
    }
    return a.name.localeCompare(b.name);
  });

  const evaluated: EvaluatedCommunityPreset[] = sorted.map((preset) => ({
    preset,
    ...evaluateCommunityPresetSupport(preset, hw),
  }));

  const unsupportedCount = evaluated.filter((item) => item.support === "unsupported").length;
  const visible = hideUnsupported
    ? evaluated.filter((item) => item.support !== "unsupported")
    : evaluated;
  const hidden = hideUnsupported ? evaluated.filter((item) => item.support === "unsupported") : [];
  const hiddenCount = hidden.length;

  let hiddenVramSummary: string | null = null;
  if (hiddenCount > 0) {
    const vrams = Array.from(new Set(hidden.map((item) => item.preset.recommended_vram_gb))).sort(
      (a, b) => a - b,
    );
    if (vrams.length === 1) {
      hiddenVramSummary = `${vrams[0]} GB`;
    } else if (vrams.length > 1) {
      hiddenVramSummary = `${vrams[0]}–${vrams[vrams.length - 1]} GB`;
    }
  }

  return { visible, hiddenCount, unsupportedCount, hiddenVramSummary };
}

export function pickRecommendedCommunityPreset(
  visible: readonly EvaluatedCommunityPreset[],
  modelId: string,
  hw: TrainingHardwareContext,
): CommunityPreset | null {
  const supported = visible.filter((item) => item.support === "supported");
  if (supported.length === 0) return null;

  const exactMatches = supported.filter((item) =>
    (item.preset.target_models ?? []).includes(modelId),
  );
  let candidates = exactMatches.length > 0 ? exactMatches : supported;

  if (hw.isRemote && hw.vramGb > 0) {
    const fitting = candidates.filter((item) => item.preset.recommended_vram_gb <= hw.vramGb + 1.5);
    if (fitting.length === 0) {
      const lowest = candidates.reduce((best, cur) =>
        cur.preset.recommended_vram_gb < best.preset.recommended_vram_gb ? cur : best,
      );
      return lowest.preset;
    }
    candidates = fitting;
  }

  const best = candidates.reduce((top, cur) =>
    cur.preset.recommended_vram_gb > top.preset.recommended_vram_gb ? cur : top,
  );
  return best.preset;
}

export function buildCommunityPresetConfigPatch(
  preset: EditableCommunityPreset,
  options: {
    modality: "image" | "video";
    datasetItemCount?: number;
    recommendedMemory?: ModelMemoryProfile;
    autoTuneMemory?: boolean;
  },
): Partial<TrainingConfig> {
  const o = preset.overrides ?? {};
  const patch: Partial<TrainingConfig> = {};
  if (o.lora_rank != null) patch.lora_rank = o.lora_rank;
  if (o.lora_alpha != null) patch.lora_alpha = o.lora_alpha;
  if (o.steps != null) {
    const effectiveSteps =
      options.modality === "image" && options.datasetItemCount && options.datasetItemCount > 0
        ? recommendStepsForDataset(options.datasetItemCount, o.steps)
        : o.steps;
    patch.steps = effectiveSteps;
    patch.checkpoint_count = recommendCheckpointCount(options.datasetItemCount, effectiveSteps);
  }
  if (o.checkpoint_count != null) patch.checkpoint_count = o.checkpoint_count;
  if (o.learning_rate != null) patch.learning_rate = o.learning_rate;
  if (o.batch_size != null) patch.batch_size = o.batch_size;
  if (o.gradient_accumulation != null) patch.gradient_accumulation = o.gradient_accumulation;
  if (o.resolution != null && o.resolution.length > 0) patch.resolution = [...o.resolution];
  if (o.optimizer != null) patch.optimizer = o.optimizer;
  if (o.dtype != null) patch.dtype = o.dtype;
  if (o.quantize != null) patch.quantize = o.quantize;
  patch.quantization_precision = o.quantization_precision ?? "auto";
  if (o.low_vram != null) patch.low_vram = o.low_vram;
  if (o.gradient_checkpointing != null) patch.gradient_checkpointing = o.gradient_checkpointing;
  if (o.cache_text_embeddings != null) patch.cache_text_embeddings = o.cache_text_embeddings;
  if (o.preview_mode != null) patch.preview_mode = o.preview_mode;
  if (o.video_num_frames != null) patch.video_num_frames = o.video_num_frames;
  if (o.video_fps != null) {
    patch.video_fps = o.video_fps;
    if (options.modality === "video") patch.sample_fps = o.video_fps;
  }

  if (options.autoTuneMemory && options.recommendedMemory) {
    const m = options.recommendedMemory;
    patch.dtype = m.dtype;
    patch.optimizer = m.optimizer;
    patch.quantize = m.quantize;
    patch.low_vram = m.low_vram;
    patch.gradient_checkpointing = m.gradient_checkpointing;
    patch.cache_text_embeddings = m.cache_text_embeddings;
    patch.batch_size = m.batch_size;
    patch.preview_mode = m.preview_mode;
    if (options.modality === "video" && m.video_cache_latents !== undefined) {
      patch.video_cache_latents = m.video_cache_latents;
    }
  }

  return patch;
}
