import { useCallback, useMemo } from "react";
import { toast } from "sonner";
import type { PresetMetaDraft } from "@/features/dataset/shared/PresetEditorDialog";
import {
  asRecord,
  pickBoolean,
  pickNumber,
  pickString,
  pickStringArray,
  sameStringArray,
} from "@/features/dataset/shared/presetMergeHelpers";
import { useUserPresets } from "@/hooks/useUserPresets";
import type { CommunityPreset, TrainingConfig, UserPreset } from "@/lib/api";
import type { EditableCommunityPreset, EditableCommunityPresetOverrides } from "./communityPresets";

export interface TrainingCustomPreset {
  id: string;
  name: string;
  description: string;
  modality: "image" | "video";
  recommendedVramGb: number;
  targetModels: string[];
  overrides: EditableCommunityPresetOverrides;
  raw: UserPreset;
}

function parseModality(raw: unknown, fallback: "image" | "video"): "image" | "video" {
  return raw === "video" || raw === "image" ? raw : fallback;
}

function parseOverrides(raw: unknown): EditableCommunityPresetOverrides {
  const o = asRecord(raw);
  const resArr = Array.isArray(o.resolution)
    ? o.resolution.filter((n): n is number => typeof n === "number" && Number.isFinite(n))
    : undefined;
  const optimizer = pickString(o, "optimizer");
  const dtype = pickString(o, "dtype");
  const previewMode = pickString(o, "preview_mode");
  const qPrec = pickString(o, "quantization_precision");

  return {
    ...(pickNumber(o, "lora_rank") !== undefined ? { lora_rank: pickNumber(o, "lora_rank") } : {}),
    ...(pickNumber(o, "lora_alpha") !== undefined
      ? { lora_alpha: pickNumber(o, "lora_alpha") }
      : {}),
    ...(pickNumber(o, "steps") !== undefined ? { steps: pickNumber(o, "steps") } : {}),
    ...(pickNumber(o, "learning_rate") !== undefined
      ? { learning_rate: pickNumber(o, "learning_rate") }
      : {}),
    ...(pickNumber(o, "batch_size") !== undefined
      ? { batch_size: pickNumber(o, "batch_size") }
      : {}),
    ...(pickNumber(o, "gradient_accumulation") !== undefined
      ? { gradient_accumulation: pickNumber(o, "gradient_accumulation") }
      : {}),
    ...(resArr && resArr.length > 0 ? { resolution: resArr } : {}),
    ...(optimizer === "adamw8bit" || optimizer === "prodigy" || optimizer === "adamw"
      ? { optimizer }
      : {}),
    ...(dtype === "bf16" || dtype === "fp16" ? { dtype } : {}),
    ...(pickBoolean(o, "quantize") !== undefined ? { quantize: pickBoolean(o, "quantize") } : {}),
    ...(qPrec === "auto" || qPrec === "qfloat8" || qPrec === "uint4" || qPrec === "uint3"
      ? { quantization_precision: qPrec }
      : {}),
    ...(pickBoolean(o, "low_vram") !== undefined ? { low_vram: pickBoolean(o, "low_vram") } : {}),
    ...(pickBoolean(o, "gradient_checkpointing") !== undefined
      ? { gradient_checkpointing: pickBoolean(o, "gradient_checkpointing") }
      : {}),
    ...(pickBoolean(o, "cache_text_embeddings") !== undefined
      ? { cache_text_embeddings: pickBoolean(o, "cache_text_embeddings") }
      : {}),
    ...(previewMode === "during" || previewMode === "post_training" || previewMode === "off"
      ? { preview_mode: previewMode }
      : {}),
    ...(pickNumber(o, "checkpoint_count") !== undefined
      ? { checkpoint_count: pickNumber(o, "checkpoint_count") }
      : {}),
    ...(pickNumber(o, "video_num_frames") !== undefined
      ? { video_num_frames: pickNumber(o, "video_num_frames") }
      : {}),
    ...(pickNumber(o, "video_fps") !== undefined ? { video_fps: pickNumber(o, "video_fps") } : {}),
  };
}

function sameNumberArray(
  a: readonly number[] | null | undefined,
  b: readonly number[] | null | undefined,
): boolean {
  const left = a ?? [];
  const right = b ?? [];
  if (left.length !== right.length) return false;
  return left.every((val, idx) => val === right[idx]);
}

export function buildTrainingPresetSnapshot(
  config: TrainingConfig,
  modality: "image" | "video",
  effectiveBaseModel: string,
  availableVramMb: number,
) {
  const recVramGb = availableVramMb > 0 ? Math.max(4, Math.round(availableVramMb / 1024)) : 12;
  return {
    modality,
    target_models: [effectiveBaseModel],
    recommended_vram_gb: recVramGb,
    overrides: {
      lora_rank: config.lora_rank ?? 16,
      lora_alpha: config.lora_alpha ?? 16,
      steps: config.steps ?? 1000,
      learning_rate: config.learning_rate ?? 0.0001,
      batch_size: config.batch_size ?? 1,
      gradient_accumulation: config.gradient_accumulation ?? 1,
      resolution: [...(config.resolution ?? [512, 768, 1024])],
      optimizer: config.optimizer ?? "adamw8bit",
      dtype: config.dtype ?? "bf16",
      quantize: Boolean(config.quantize),
      quantization_precision: config.quantization_precision ?? "auto",
      low_vram: Boolean(config.low_vram),
      gradient_checkpointing: Boolean(config.gradient_checkpointing),
      cache_text_embeddings: Boolean(config.cache_text_embeddings),
      preview_mode: config.preview_mode ?? "post_training",
      checkpoint_count: config.checkpoint_count ?? 4,
      ...(modality === "video"
        ? {
            video_num_frames: config.video_num_frames ?? 49,
            video_fps: config.video_fps ?? 16,
          }
        : {}),
    },
  };
}

export function useTrainingEditablePresets({
  isActiveTab,
  modality,
  effectiveBaseModel,
  availableVramMb,
  config,
  communityPresets,
  activeCommunityPresetId,
  setActiveCommunityPresetId,
  isPresetDirty,
  setIsPresetDirty,
}: {
  isActiveTab: boolean;
  modality: "image" | "video";
  effectiveBaseModel: string;
  availableVramMb: number;
  config: TrainingConfig;
  communityPresets: readonly CommunityPreset[];
  activeCommunityPresetId: string | null;
  setActiveCommunityPresetId: (id: string | null) => void;
  isPresetDirty: boolean;
  setIsPresetDirty: (dirty: boolean) => void;
}) {
  const userPresetsState = useUserPresets("training", isActiveTab);

  const overrideMap = useMemo(() => {
    const map = new Map<string, UserPreset>();
    for (const row of userPresetsState.presets) {
      if (row.is_builtin_override) {
        map.set(row.id, row);
      }
    }
    return map;
  }, [userPresetsState.presets]);

  const mergedCommunityPresets = useMemo<EditableCommunityPreset[]>(() => {
    return communityPresets.map((preset) => {
      const ov = overrideMap.get(preset.id);
      if (!ov) return preset;
      const cfg = asRecord(ov.config);
      const parsedOv = parseOverrides(cfg.overrides);
      return {
        ...preset,
        name: ov.name || preset.name,
        description: ov.description || preset.description,
        overrides: {
          ...preset.overrides,
          ...parsedOv,
        },
      };
    });
  }, [communityPresets, overrideMap]);

  const overriddenCommunityIds = useMemo(() => new Set(overrideMap.keys()), [overrideMap]);

  const customPresets = useMemo<TrainingCustomPreset[]>(() => {
    const list: TrainingCustomPreset[] = [];
    for (const row of userPresetsState.presets) {
      if (row.is_builtin_override) continue;
      const cfg = asRecord(row.config);
      const presetModality = parseModality(cfg.modality, modality);
      if (presetModality !== modality) continue;
      list.push({
        id: row.id,
        name: row.name,
        description: row.description,
        modality: presetModality,
        recommendedVramGb: pickNumber(cfg, "recommended_vram_gb") ?? 8,
        targetModels: pickStringArray(cfg, "target_models") ?? [],
        overrides: parseOverrides(cfg.overrides),
        raw: row,
      });
    }
    return list;
  }, [modality, userPresetsState.presets]);

  const activeCustomPreset = useMemo(
    () => customPresets.find((p) => p.id === activeCommunityPresetId) ?? null,
    [activeCommunityPresetId, customPresets],
  );

  const activeCommunityPreset = useMemo(
    () => mergedCommunityPresets.find((p) => p.id === activeCommunityPresetId) ?? null,
    [activeCommunityPresetId, mergedCommunityPresets],
  );

  const isActiveOverridden = Boolean(
    activeCommunityPreset && overriddenCommunityIds.has(activeCommunityPreset.id),
  );

  const hasUnsavedPresetChanges = useMemo(() => {
    if (!isPresetDirty) return false;
    if (activeCustomPreset) {
      const o = activeCustomPreset.overrides;
      return (
        (o.lora_rank !== undefined && config.lora_rank !== o.lora_rank) ||
        (o.lora_alpha !== undefined && config.lora_alpha !== o.lora_alpha) ||
        (o.steps !== undefined && config.steps !== o.steps) ||
        (o.learning_rate !== undefined && config.learning_rate !== o.learning_rate) ||
        (o.batch_size !== undefined && config.batch_size !== o.batch_size) ||
        (o.gradient_accumulation !== undefined &&
          config.gradient_accumulation !== o.gradient_accumulation) ||
        (o.resolution !== undefined && !sameNumberArray(config.resolution, o.resolution)) ||
        (o.optimizer !== undefined && config.optimizer !== o.optimizer) ||
        (o.dtype !== undefined && config.dtype !== o.dtype) ||
        (o.quantize !== undefined && Boolean(config.quantize) !== o.quantize) ||
        (o.quantization_precision !== undefined &&
          (config.quantization_precision ?? "auto") !== o.quantization_precision) ||
        (o.low_vram !== undefined && Boolean(config.low_vram) !== o.low_vram) ||
        (o.gradient_checkpointing !== undefined &&
          Boolean(config.gradient_checkpointing) !== o.gradient_checkpointing) ||
        (o.cache_text_embeddings !== undefined &&
          Boolean(config.cache_text_embeddings) !== o.cache_text_embeddings) ||
        (o.preview_mode !== undefined && config.preview_mode !== o.preview_mode) ||
        (o.checkpoint_count !== undefined && config.checkpoint_count !== o.checkpoint_count) ||
        (modality === "video" &&
          ((o.video_num_frames !== undefined && config.video_num_frames !== o.video_num_frames) ||
            (o.video_fps !== undefined && config.video_fps !== o.video_fps)))
      );
    }
    return Boolean(activeCommunityPreset);
  }, [activeCommunityPreset, activeCustomPreset, config, isPresetDirty, modality]);

  const handleSaveAsNew = useCallback(
    async (meta: PresetMetaDraft) => {
      const snapshot = buildTrainingPresetSnapshot(
        config,
        modality,
        effectiveBaseModel,
        availableVramMb,
      );
      const created = await userPresetsState.createPreset("training", {
        name: meta.name,
        description: meta.description,
        config: snapshot,
      });
      setActiveCommunityPresetId(created.id);
      setIsPresetDirty(false);
      toast.success(`Saved training preset "${created.name}"`);
    },
    [
      availableVramMb,
      config,
      effectiveBaseModel,
      modality,
      setActiveCommunityPresetId,
      setIsPresetDirty,
      userPresetsState,
    ],
  );

  const handleSaveActive = useCallback(async () => {
    const snapshot = buildTrainingPresetSnapshot(
      config,
      modality,
      effectiveBaseModel,
      availableVramMb,
    );
    if (activeCustomPreset) {
      await userPresetsState.updatePreset("training", activeCustomPreset.id, {
        config: {
          ...snapshot,
          target_models: sameStringArray(activeCustomPreset.targetModels, snapshot.target_models)
            ? activeCustomPreset.targetModels
            : snapshot.target_models,
        },
      });
      setIsPresetDirty(false);
      toast.success(`Updated preset "${activeCustomPreset.name}"`);
      return;
    }
    if (activeCommunityPreset) {
      await userPresetsState.upsertPreset("training", activeCommunityPreset.id, {
        name: activeCommunityPreset.name,
        description: activeCommunityPreset.description,
        is_builtin_override: true,
        config: {
          ...snapshot,
          target_models: activeCommunityPreset.target_models,
          recommended_vram_gb: activeCommunityPreset.recommended_vram_gb,
        },
      });
      setIsPresetDirty(false);
      toast.success(`Saved edits to "${activeCommunityPreset.name}"`);
    }
  }, [
    activeCommunityPreset,
    activeCustomPreset,
    availableVramMb,
    config,
    effectiveBaseModel,
    modality,
    setIsPresetDirty,
    userPresetsState,
  ]);

  const handleRenameActive = useCallback(
    async (meta: PresetMetaDraft) => {
      if (activeCustomPreset) {
        await userPresetsState.updatePreset("training", activeCustomPreset.id, {
          name: meta.name,
          description: meta.description,
        });
        toast.success(`Updated preset "${meta.name}"`);
      } else if (activeCommunityPreset) {
        const snapshot = buildTrainingPresetSnapshot(
          config,
          modality,
          effectiveBaseModel,
          availableVramMb,
        );
        if (overriddenCommunityIds.has(activeCommunityPreset.id)) {
          await userPresetsState.updatePreset("training", activeCommunityPreset.id, {
            name: meta.name,
            description: meta.description,
          });
        } else {
          await userPresetsState.upsertPreset("training", activeCommunityPreset.id, {
            name: meta.name,
            description: meta.description,
            is_builtin_override: true,
            config: {
              ...snapshot,
              target_models: activeCommunityPreset.target_models,
              recommended_vram_gb: activeCommunityPreset.recommended_vram_gb,
            },
          });
        }
        toast.success(`Updated preset "${meta.name}"`);
      }
    },
    [
      activeCommunityPreset,
      activeCustomPreset,
      availableVramMb,
      config,
      effectiveBaseModel,
      modality,
      overriddenCommunityIds,
      userPresetsState,
    ],
  );

  const handleResetCommunityPreset = useCallback(
    async (presetId: string): Promise<CommunityPreset | null> => {
      const defaultPreset = communityPresets.find((p) => p.id === presetId) ?? null;
      await userPresetsState.deletePreset("training", presetId);
      setIsPresetDirty(false);
      toast.success("Reset preset to registry default");
      return defaultPreset;
    },
    [communityPresets, setIsPresetDirty, userPresetsState],
  );

  const handleDeleteCustomPreset = useCallback(
    async (presetId: string) => {
      await userPresetsState.deletePreset("training", presetId);
      if (activeCommunityPresetId === presetId) {
        setActiveCommunityPresetId(null);
        setIsPresetDirty(false);
      }
      toast.success("Deleted custom preset");
    },
    [activeCommunityPresetId, setActiveCommunityPresetId, setIsPresetDirty, userPresetsState],
  );

  return {
    saving: userPresetsState.saving,
    mergedCommunityPresets,
    overriddenCommunityIds,
    customPresets,
    activeCustomPreset,
    activeCommunityPreset,
    isActiveOverridden,
    hasUnsavedPresetChanges,
    handleSaveAsNew,
    handleSaveActive,
    handleRenameActive,
    handleResetCommunityPreset,
    handleDeleteCustomPreset,
  };
}
