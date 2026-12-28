from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from backend.system.schemas import DiskUsageInfo

CacheCleanupTarget = Literal[
    "uv_cache",
    "pip_cache",
    "upscale_previews",
    "hf_incomplete",
    "orphaned_jobs",
]

ModelCacheCategory = Literal["image_models", "video_models", "helper_models"]


class CachedHfModelInfo(BaseModel):
    repo_id: str
    cache_dir_name: str
    category: ModelCacheCategory
    size_bytes: int
    incomplete_bytes: int = 0
    last_used_at: str | None = None
    last_modified_at: str
    effective_last_used_at: str
    days_since_used: int
    use_count: int = 0
    last_context: str | None = None
    in_use: bool = False
    referenced_by_jobs: int = 0


class CleanableCacheItem(BaseModel):
    id: CacheCleanupTarget
    label: str
    description: str
    bytes: int
    item_count: int
    blocked_reason: str | None = None


class CleanableJobArtifactItem(BaseModel):
    job_id: str
    job_name: str
    dataset_name: str
    base_model: str
    finished_at: str | None = None
    export_bytes: int = 0
    intermediate_checkpoint_bytes: int = 0
    intermediate_checkpoint_count: int = 0


class StorageOverviewSummary(BaseModel):
    models_cache_bytes: int = 0
    models_count: int = 0
    projects_active_bytes: int = 0
    projects_active_count: int = 0
    projects_trash_bytes: int = 0
    projects_trash_count: int = 0
    engines_runtimes_bytes: int = 0
    reclaimable_caches_bytes: int = 0
    reclaimable_job_exports_bytes: int = 0
    reclaimable_job_exports_count: int = 0
    reclaimable_intermediate_checkpoints_bytes: int = 0
    reclaimable_intermediate_checkpoints_count: int = 0
    total_reclaimable_bytes: int = 0


class StorageOverviewResponse(BaseModel):
    data_dir: str
    effective_hf_home: str
    drives: list[DiskUsageInfo] = Field(default_factory=list)
    summary: StorageOverviewSummary
    cleanable_caches: list[CleanableCacheItem] = Field(default_factory=list)
    cleanable_jobs: list[CleanableJobArtifactItem] = Field(default_factory=list)
    cached_models: list[CachedHfModelInfo] = Field(default_factory=list)


class CleanCachesRequest(BaseModel):
    targets: list[CacheCleanupTarget] = Field(default_factory=list)


class CleanJobArtifactsRequest(BaseModel):
    include_dataset_exports: bool = False
    include_intermediate_checkpoints: bool = False
    job_ids: list[str] | None = None


class DeleteCachedModelsRequest(BaseModel):
    repo_ids: list[str] = Field(min_length=1)


class StorageCleanupResult(BaseModel):
    freed_bytes: int = 0
    deleted_count: int = 0
    deleted_items: list[str] = Field(default_factory=list)
    skipped_items: list[str] = Field(default_factory=list)
