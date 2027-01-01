from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from backend.system.schemas.core import GpuVendor, VramTier
from backend.system.schemas.dataset_models import DatasetModelOption


class DiagnosticReportRequest(BaseModel):
    job_id: str | None = None
    dataset_run_id: str | None = None
    title: str | None = None
    description: str | None = None
    include_job_logs: bool = True
    include_dataset_logs: bool = True


class DiagnosticReportResponse(BaseModel):
    generated_at: str
    app_version: str
    os_label: str
    gpu_label: str
    suggested_title: str
    summary_markdown: str
    github_issue_url: str
    url_logs_truncated: bool = False
    included_job_id: str | None = None
    included_job_name: str | None = None
    included_dataset_run_id: str | None = None
    included_dataset_task: str | None = None
    bundle_files: list[str] = Field(default_factory=list)
    redacted_items: list[str] = Field(default_factory=list)


CapabilitySupport = Literal["supported", "warning", "unsupported"]
CapabilityReasonCode = Literal[
    "ok",
    "no_gpu",
    "insufficient_vram",
    "insufficient_ram",
    "no_bf16",
    "no_fp8",
    "no_cuda_quantization",
    "cpu_slow",
    "irrational",
]
QualitySpeedTier = Literal["fast", "balanced", "quality"]


class OptionCapability(BaseModel):
    id: str
    support: CapabilitySupport
    reason_code: CapabilityReasonCode = "ok"
    reason: str | None = None
    recommended: bool = False


class AutotagProfilePreset(BaseModel):
    tier: QualitySpeedTier
    label: str
    description: str
    model: str
    quantization: str


class AutocropProfilePreset(BaseModel):
    tier: QualitySpeedTier
    label: str
    description: str
    model: str


class UpscaleProfilePreset(BaseModel):
    tier: QualitySpeedTier
    label: str
    description: str
    model: str
    scale: int


class TrainingProfilePreset(BaseModel):
    tier: QualitySpeedTier
    label: str
    description: str
    base_model: str
    preset_id: str
    lora_rank: int
    lora_alpha: int
    steps: int
    batch_size: int
    gradient_accumulation: int
    resolution: list[int]
    optimizer: str
    dtype: str
    quantize: bool
    low_vram: bool
    gradient_checkpointing: bool
    cache_text_embeddings: bool
    preview_mode: Literal["during", "post_training", "off"] = "during"


class HardwareProfile(BaseModel):
    gpu_vendor: GpuVendor
    gpu_name: str | None = None
    vram_total_mb: int = 0
    ram_total_mb: int = 0
    recommended_vram_tier: VramTier
    has_cuda: bool = False
    has_rocm: bool = False
    has_mps: bool = False
    has_mlx: bool = False
    supports_bf16: bool = False
    supports_fp8: bool = False
    cuda_version: str | None = None
    rocm_version: str | None = None
    compute_capability: str | None = None
    gpu_architecture: str | None = None


class DatasetCapabilities(BaseModel):
    models: list[DatasetModelOption] = Field(default_factory=list)
    autotag_models: list[OptionCapability] = Field(default_factory=list)
    autotag_quantizations: list[OptionCapability] = Field(default_factory=list)
    autotag_model_quantizations: dict[str, list[OptionCapability]] = Field(default_factory=dict)
    autotag_profiles: list[AutotagProfilePreset] = Field(default_factory=list)
    autocrop_models: list[OptionCapability] = Field(default_factory=list)
    autocrop_profiles: list[AutocropProfilePreset] = Field(default_factory=list)
    upscale_models: list[OptionCapability] = Field(default_factory=list)
    upscale_profiles: list[UpscaleProfilePreset] = Field(default_factory=list)


class TrainingCapabilities(BaseModel):
    base_models: list[OptionCapability] = Field(default_factory=list)
    vram_presets: list[OptionCapability] = Field(default_factory=list)
    dtypes: list[OptionCapability] = Field(default_factory=list)
    optimizers: list[OptionCapability] = Field(default_factory=list)
    preview_modes: list[OptionCapability] = Field(default_factory=list)
    profiles: list[TrainingProfilePreset] = Field(default_factory=list)


class HardwareCapabilitiesResponse(BaseModel):
    hardware: HardwareProfile
    hide_unsupported_options: bool = True
    dataset: DatasetCapabilities
    training: TrainingCapabilities
