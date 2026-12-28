from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

DEFAULT_MODEL_REGISTRY_URL = "https://lora-studio.github.io/registry/index.json"
DEFAULT_HARDWARE_REPORTS_API_URL = "https://api.lora-studio.rodio.sh"


class AppSettingsResponse(BaseModel):
    hf_token_configured: bool = False
    hf_token_source: Literal["settings", "env", "none"] = "none"
    hf_token_preview: str | None = None
    hf_offline_first: bool = True
    hf_disable_hub_kernels: bool = True
    hide_unsupported_options: bool = True
    model_registry_url: str = DEFAULT_MODEL_REGISTRY_URL
    model_registry_sync_enabled: bool = True
    hardware_reports_enabled: bool = False
    hardware_reports_api_url: str = DEFAULT_HARDWARE_REPORTS_API_URL
    trash_enabled: bool = True
    trash_retention_days: int = Field(default=30, ge=0, le=365)


class HfTokenRevealResponse(BaseModel):
    hf_token: str | None = None
    hf_token_source: Literal["settings", "env", "none"] = "none"


HfTokenValidationStatus = Literal[
    "valid",
    "invalid_format",
    "unauthorized",
    "forbidden",
    "network_error",
    "missing",
]


class HfTokenValidationRequest(BaseModel):
    hf_token: str | None = None


class HfTokenValidationResponse(BaseModel):
    valid: bool
    status: HfTokenValidationStatus
    message: str
    username: str | None = None
    token_type: str | None = None


class AppSettingsUpdate(BaseModel):
    hf_token: str | None = None
    clear_hf_token: bool = False
    hf_offline_first: bool | None = None
    hf_disable_hub_kernels: bool | None = None
    hide_unsupported_options: bool | None = None
    model_registry_url: str | None = None
    model_registry_sync_enabled: bool | None = None
    hardware_reports_enabled: bool | None = None
    hardware_reports_api_url: str | None = None
    trash_enabled: bool | None = None
    trash_retention_days: int | None = Field(default=None, ge=0, le=365)


ActiveTaskKind = Literal[
    "training",
    "comparison",
    "autotag",
    "autocrop",
    "upscale",
    "video_split",
    "video_fps",
    "video_caption",
    "runtime_install",
    "engine_install",
]


class ActiveTaskInfo(BaseModel):
    kind: ActiveTaskKind
    id: str
    label: str
    subtitle: str | None = None
    detail: str = ""
    progress: int | None = None
    current: int | None = None
    total: int | None = None
    dataset_id: str | None = None
    item_id: str | None = None


class ActiveTasksResponse(BaseModel):
    has_active_tasks: bool
    tasks: list[ActiveTaskInfo] = Field(default_factory=list)
