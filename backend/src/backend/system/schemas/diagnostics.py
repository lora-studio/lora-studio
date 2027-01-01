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


class OptionCapability(BaseModel):
    id: str
    support: CapabilitySupport
    reason_code: CapabilityReasonCode = "ok"
    reason: str | None = None
    recommended: bool = False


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
    autocrop_models: list[OptionCapability] = Field(default_factory=list)
    upscale_models: list[OptionCapability] = Field(default_factory=list)


class TrainingCapabilities(BaseModel):
    base_models: list[OptionCapability] = Field(default_factory=list)
    vram_presets: list[OptionCapability] = Field(default_factory=list)
    dtypes: list[OptionCapability] = Field(default_factory=list)
    optimizers: list[OptionCapability] = Field(default_factory=list)
    preview_modes: list[OptionCapability] = Field(default_factory=list)


class HardwareCapabilitiesResponse(BaseModel):
    hardware: HardwareProfile
    hide_unsupported_options: bool = True
    dataset: DatasetCapabilities
    training: TrainingCapabilities
