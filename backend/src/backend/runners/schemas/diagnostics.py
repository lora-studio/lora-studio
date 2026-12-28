from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

PreflightStatus = Literal["ok", "warning", "blocker"]
PreflightActionKind = Literal[
    "open_dataset",
    "open_hf_settings",
    "open_models_settings",
    "open_remote_settings",
    "open_hf_repo",
    "install_engine",
    "switch_sdxl",
    "enable_low_vram",
]


class TrainingPreflightCheck(BaseModel):
    id: str
    status: PreflightStatus
    title: str
    detail: str
    action: PreflightActionKind | None = None
    action_label: str | None = None
    action_url: str | None = None


class BaseModelCacheStatus(BaseModel):
    hf_repo: str
    gated: bool = False
    approx_size_gb: float = 0.0
    local_path: str | None = None
    cached_locally: bool = False
    hf_token_configured: bool = False


class TrainingPreflightResponse(BaseModel):
    can_start: bool
    model_status: BaseModelCacheStatus
    active_dataset_images: int = 0
    captioned_dataset_images: int = 0
    free_disk_gb: float = 0.0
    checks: list[TrainingPreflightCheck] = Field(default_factory=list)


DiagnosisCode = Literal[
    "cuda_oom",
    "system_ram_oom",
    "hf_gated_repo",
    "hf_rate_limit",
    "disk_full",
    "missing_cuda",
    "missing_dependency",
    "engine_not_ready",
    "network_error",
    "dataset_error",
    "interrupted",
    "unknown",
]
DiagnosisActionKind = Literal[
    "open_hf_settings",
    "open_models_settings",
    "open_hf_repo",
    "apply_lower_vram",
    "switch_sdxl",
    "repair_engine",
    "retry_run",
]


class DiagnosisAction(BaseModel):
    kind: DiagnosisActionKind
    label: str
    url: str | None = None


class TrainingDiagnosis(BaseModel):
    code: DiagnosisCode
    title: str
    summary: str
    steps: list[str] = Field(default_factory=list)
    actions: list[DiagnosisAction] = Field(default_factory=list)
    matched_line: str | None = None
