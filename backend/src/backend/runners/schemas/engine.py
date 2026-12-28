from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from backend.runners.schemas.catalog import (
    BaseModelOption,
    CommunityPreset,
    TrainingEngineKind,
    VramPreset,
)
from backend.system.schemas import GpuVendor


class TrainingEngineHealth(BaseModel):
    engine: TrainingEngineKind = "ai-toolkit"
    installed: bool = False
    ready: bool = False
    is_managed: bool = False
    engine_path: str | None = None
    python_path: str | None = None
    uses_dedicated_venv: bool = False
    git_commit: str | None = None
    git_available: bool = False
    uv_available: bool = False
    torch_installed: bool = False
    torch_version: str | None = None
    torch_cuda_available: bool = False
    torch_rocm_available: bool = False
    diffusers_installed: bool = False
    transformers_installed: bool = False
    peft_installed: bool = False
    accelerate_installed: bool = False
    bitsandbytes_installed: bool = False
    mflux_version: str | None = None
    missing_packages: list[str] = Field(default_factory=list)


class TrainingEngineInstallRequest(BaseModel):
    update: bool = False


class TrainingEngineInstallStatus(BaseModel):
    status: Literal["idle", "installing", "ready", "failed"] = "idle"
    stage: str = ""
    progress: int = 0
    message: str = ""
    error: str | None = None


class TrainingEngineStatusResponse(BaseModel):
    health: TrainingEngineHealth
    install: TrainingEngineInstallStatus


class TrainingPresetsResponse(BaseModel):
    gpu_vendor: GpuVendor = "cpu"
    detected_gpu: str | None
    detected_vram_mb: int
    recommended_tier: str
    supports_bf16: bool
    supports_fp8: bool
    ai_toolkit_installed: bool
    ai_toolkit_path: str | None
    engine_health: TrainingEngineHealth
    models: list[BaseModelOption]
    presets: list[VramPreset]
    community_presets: list[CommunityPreset] = Field(default_factory=list)


class YamlPreviewResponse(BaseModel):
    yaml_content: str
    warnings: list[str] = Field(default_factory=list)
