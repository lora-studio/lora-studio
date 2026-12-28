from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from backend.system.schemas.settings import ActiveTaskInfo

ModelPathSource = Literal[
    "manual",
    "hf_cache",
    "comfyui",
    "stability_matrix",
    "a1111",
    "forge",
]
ModelFormat = Literal["single_file", "diffusers", "transformers"]
ModelArchitecture = Literal["flux", "sdxl", "sd35", "sd15", "wan", "qwen", "vlm", "unknown"]
ModelComponent = Literal[
    "checkpoint",
    "transformer",
    "unet",
    "vae",
    "text_encoder",
    "lora",
    "diffusers_pipeline",
    "vlm",
    "unknown",
]
ModelPrecision = Literal["fp8", "bf16", "fp16", "fp32", "mixed", "unknown"]


class ModelSearchPath(BaseModel):
    id: str
    path: str
    label: str
    source: ModelPathSource = "manual"
    enabled: bool = True
    exists: bool = True
    model_count: int = 0
    created_at: str


class IndexedModelInfo(BaseModel):
    id: str
    path: str
    filename: str
    source_path_id: str
    format: ModelFormat
    architecture: ModelArchitecture
    component: ModelComponent
    precision: ModelPrecision
    size_bytes: int
    hf_repo: str | None = None
    indexed_at: str


StorageCategoryId = Literal[
    "image_models",
    "video_models",
    "helper_models",
    "datasets_and_jobs",
    "backend_and_engines",
    "caches",
    "other",
]


class StorageBreakdownItem(BaseModel):
    category: StorageCategoryId
    label: str
    bytes: int
    is_app: bool = True


class DiskUsageInfo(BaseModel):
    path: str
    probe_path: str
    drive_label: str = ""
    total_bytes: int
    used_bytes: int
    free_bytes: int
    percent_used: float
    low_space: bool = False
    lora_studio_bytes: int = 0
    breakdown: list[StorageBreakdownItem] = Field(default_factory=list)


class DiskProbeRequest(BaseModel):
    path: str


class DataDirMigrationPrepResponse(BaseModel):
    ready: bool
    data_dir: str
    estimated_copy_bytes: int = 0
    required_target_bytes: int = 0
    has_ml_venv: bool = False
    has_ai_toolkit: bool = False
    has_mflux: bool = False
    block_reason: str | None = None
    active_tasks: list[ActiveTaskInfo] = Field(default_factory=list)


class ModelStorageResponse(BaseModel):
    managed_models_dir: str | None = None
    effective_hf_home: str
    disk_usage: DiskUsageInfo | None = None
    paths: list[ModelSearchPath] = Field(default_factory=list)
    models: list[IndexedModelInfo] = Field(default_factory=list)
    total_models: int = 0
    total_size_bytes: int = 0


class ModelStorageUpdateRequest(BaseModel):
    managed_models_dir: str | None = None


class ModelPathCreateRequest(BaseModel):
    path: str
    label: str | None = None
    source: ModelPathSource = "manual"


class ModelPathToggleRequest(BaseModel):
    enabled: bool


class ModelDiscoveryResponse(BaseModel):
    added_paths: int = 0
    scanned_models: int = 0
    storage: ModelStorageResponse
