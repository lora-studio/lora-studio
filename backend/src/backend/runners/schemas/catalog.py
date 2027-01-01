from __future__ import annotations

import re
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from backend.system.schemas.dataset_models import (
    DatasetModelChip,
    DatasetModelChipTone,
    DatasetModelDriver,
    DatasetModelEngine,
    DatasetModelOption,
    DatasetModelRuntime,
    DatasetModelTask,
)

BaseModelId = str
BaseModelModality = Literal["image", "video", "both"]
BaseModelGroup = str
BaseModelMemoryClass = Literal["light", "medium", "heavy", "video"]
BaseModelDomain = Literal["general", "photorealism", "anime", "video", "custom"]
RecommendedCaptioner = Literal["vlm", "wd14"]
OptimizerType = Literal["adamw8bit", "prodigy", "adamw"]
PrecisionType = Literal["bf16", "fp16"]
QuantizationPrecision = Literal["auto", "qfloat8", "uint4", "uint3"]
TrainingPreviewMode = Literal["during", "post_training", "off"]
TrainingEngineKind = Literal["ai-toolkit", "mflux", "remote"]

_MODEL_ID_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$")
_GROUP_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
_SCHEDULER_RE = re.compile(r"^[a-zA-Z0-9_.-]{1,64}$")
_CUSTOM_ARCH_RE = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")

__all__ = [
    "DatasetModelChip",
    "DatasetModelChipTone",
    "DatasetModelDriver",
    "DatasetModelEngine",
    "DatasetModelOption",
    "DatasetModelRuntime",
    "DatasetModelTask",
]


class ToolkitModelTemplate(BaseModel):
    model_kwargs: dict[str, Any] = Field(default_factory=dict)
    train_kwargs: dict[str, Any] = Field(default_factory=dict)
    network_kwargs: dict[str, Any] = Field(default_factory=dict)
    dataset_kwargs: dict[str, Any] = Field(default_factory=dict)
    sample_kwargs: dict[str, Any] = Field(default_factory=dict)
    qtype: str | None = None
    quantize_te: bool = False
    qtype_te: str | None = None
    noise_scheduler: str = "ddpm"
    sampler: str = "euler_a"
    guidance_scale: float = 7.0
    sample_steps: int = 20
    supports_layer_offloading: bool = False
    supports_text_embedding_cache: bool = True
    supports_text_embedding_cache_when_sampling_disabled: bool = False
    default_sample_prompts: list[str] = Field(default_factory=list)
    default_num_frames: int | None = None
    default_fps: int | None = None
    default_sample_num_frames: int | None = None
    default_sample_fps: int | None = None
    default_sample_width: int | None = None
    default_sample_height: int | None = None

    @field_validator("noise_scheduler", "sampler")
    @classmethod
    def _validate_scheduler_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not _SCHEDULER_RE.match(cleaned):
            raise ValueError(
                "Scheduler/sampler name may only contain letters, digits, dots, underscores, "
                "and hyphens."
            )
        return cleaned


class BaseModelOption(BaseModel):
    schema_version: int = Field(default=1, ge=1)
    id: str
    name: str
    hf_repo: str = ""
    arch: str
    modality: BaseModelModality = "image"
    group: BaseModelGroup = "sdxl"
    domain: BaseModelDomain = "general"
    memory_class: BaseModelMemoryClass = "medium"
    supports_in_training_sampling: bool = True
    default_quantize: bool = True
    min_ai_toolkit_commit: str | None = None
    recommended_captioner: RecommendedCaptioner = "vlm"
    captioner_hint: str = ""
    min_vram_gb: int
    min_ram_gb: int = 16
    approx_size_gb: float = 0.0
    gated: bool = False
    default_steps: int
    default_lr: float
    default_resolution: list[int]
    description: str
    toolkit: ToolkitModelTemplate = Field(default_factory=ToolkitModelTemplate)

    @field_validator("id")
    @classmethod
    def _validate_model_id(cls, value: str) -> str:
        cleaned = value.strip()
        if not _MODEL_ID_RE.match(cleaned):
            raise ValueError(
                "Model id may only contain letters, digits, dots, underscores, and hyphens."
            )
        return cleaned

    @field_validator("arch")
    @classmethod
    def _validate_arch(cls, value: str) -> str:
        cleaned = value.strip()
        if not _CUSTOM_ARCH_RE.match(cleaned):
            raise ValueError(
                "Model arch may only contain letters, digits, underscores, and hyphens."
            )
        return cleaned

    @field_validator("group")
    @classmethod
    def _validate_group(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if not _GROUP_RE.match(cleaned):
            raise ValueError(
                "Model group may only contain lowercase letters, digits, underscores, and hyphens."
            )
        return cleaned


class VramPresetOverrides(BaseModel):
    lora_rank: int
    lora_alpha: int
    batch_size: int
    gradient_accumulation: int
    resolution: list[int]
    optimizer: OptimizerType
    dtype: PrecisionType
    quantize: bool
    low_vram: bool
    gradient_checkpointing: bool
    cache_text_embeddings: bool
    preview_mode: TrainingPreviewMode = "during"


class VramPreset(BaseModel):
    id: str
    label: str
    vram_gb: int
    recommended: bool
    description: str
    overrides: VramPresetOverrides


class CommunityPresetOverrides(BaseModel):
    model_config = ConfigDict(extra="ignore")

    lora_rank: int | None = Field(default=None, ge=4, le=128)
    lora_alpha: int | None = Field(default=None, ge=4, le=128)
    steps: int | None = Field(default=None, ge=10, le=50000)
    learning_rate: float | None = Field(default=None, ge=1e-5, le=1.0)
    batch_size: int | None = Field(default=None, ge=1, le=16)
    gradient_accumulation: int | None = Field(default=None, ge=1, le=32)
    resolution: list[int] | None = Field(default=None, min_length=1)
    optimizer: OptimizerType | None = None
    dtype: PrecisionType | None = None
    quantize: bool | None = None
    low_vram: bool | None = None
    gradient_checkpointing: bool | None = None
    cache_text_embeddings: bool | None = None
    preview_mode: TrainingPreviewMode | None = None
    video_num_frames: int | None = Field(default=None, ge=1, le=257)
    video_fps: int | None = Field(default=None, ge=1, le=60)

    @field_validator("resolution")
    @classmethod
    def _validate_resolution(cls, value: list[int] | None) -> list[int] | None:
        if value is None:
            return None
        for item in value:
            if item < 64 or item > 4096:
                raise ValueError("Resolution values must be between 64 and 4096.")
        return value


class CommunityPreset(BaseModel):
    model_config = ConfigDict(extra="ignore")

    schema_version: int = Field(default=1, ge=1)
    id: str
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(min_length=1, max_length=600)
    modality: Literal["image", "video"]
    target_models: list[str] = Field(default_factory=list)
    target_groups: list[str] = Field(default_factory=list)
    recommended_vram_gb: int = Field(ge=1, le=512)
    tags: list[str] = Field(default_factory=list)
    author: str = Field(default="", max_length=80)
    overrides: CommunityPresetOverrides = Field(default_factory=CommunityPresetOverrides)

    @field_validator("id")
    @classmethod
    def _validate_preset_id(cls, value: str) -> str:
        cleaned = value.strip()
        if not _MODEL_ID_RE.match(cleaned):
            raise ValueError(
                "Preset id may only contain letters, digits, dots, underscores, and hyphens."
            )
        return cleaned


CatalogSyncStatus = Literal["updated", "not_modified", "offline_fallback", "disabled"]


class CatalogCustomPackInfo(BaseModel):
    filename: str
    model_ids: list[str] = Field(default_factory=list)
    model_count: int = 0
    preset_ids: list[str] = Field(default_factory=list)
    preset_count: int = 0
    dataset_model_ids: list[str] = Field(default_factory=list)
    dataset_model_count: int = 0
    updated_at: str


class CatalogCustomImportRequest(BaseModel):
    filename: str = Field(min_length=1, max_length=120)
    content: str = Field(min_length=2, max_length=1_048_576)


class CatalogCustomImportResponse(BaseModel):
    filename: str
    imported_models: int = 0
    skipped_models: int = 0
    model_ids: list[str] = Field(default_factory=list)
    total_models: int = 0
    imported_presets: int = 0
    skipped_presets: int = 0
    preset_ids: list[str] = Field(default_factory=list)
    total_presets: int = 0
    imported_dataset_models: int = 0
    skipped_dataset_models: int = 0
    dataset_model_ids: list[str] = Field(default_factory=list)
    total_dataset_models: int = 0


class CatalogStatusResponse(BaseModel):
    schema_version: int
    registry_url: str
    sync_enabled: bool
    bundled_count: int
    remote_count: int
    custom_count: int
    total_count: int
    remote_presets_count: int = 0
    custom_presets_count: int = 0
    total_presets_count: int = 0
    bundled_dataset_models_count: int = 0
    remote_dataset_models_count: int = 0
    custom_dataset_models_count: int = 0
    total_dataset_models_count: int = 0
    custom_dir: str
    custom_packs: list[CatalogCustomPackInfo] = Field(default_factory=list)
    etag: str | None = None
    last_synced_at: str | None = None


class CatalogSyncResponse(BaseModel):
    status: CatalogSyncStatus
    message: str
    registry_url: str
    etag: str | None = None
    synced_models: int = 0
    skipped_models: int = 0
    total_models: int = 0
    synced_presets: int = 0
    skipped_presets: int = 0
    total_presets: int = 0
    synced_dataset_models: int = 0
    skipped_dataset_models: int = 0
    total_dataset_models: int = 0
    last_synced_at: str | None = None
