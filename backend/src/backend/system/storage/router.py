from __future__ import annotations

import asyncio

from fastapi import APIRouter

from backend.system.storage.cleanup import clean_job_artifacts, clean_storage_caches
from backend.system.storage.hf_cache import delete_managed_hf_models
from backend.system.storage.overview import get_storage_overview
from backend.system.storage.schemas import (
    CleanCachesRequest,
    CleanJobArtifactsRequest,
    DeleteCachedModelsRequest,
    StorageCleanupResult,
    StorageOverviewResponse,
)

storage_router = APIRouter(tags=["system"])


@storage_router.get(
    "/api/system/storage/overview",
    response_model=StorageOverviewResponse,
    operation_id="getStorageOverview",
)
async def read_storage_overview() -> StorageOverviewResponse:
    return await asyncio.to_thread(get_storage_overview)


@storage_router.post(
    "/api/system/storage/clean-caches",
    response_model=StorageCleanupResult,
    operation_id="cleanStorageCaches",
)
async def post_clean_storage_caches(body: CleanCachesRequest) -> StorageCleanupResult:
    return await asyncio.to_thread(clean_storage_caches, body.targets or None)


@storage_router.post(
    "/api/system/storage/clean-job-artifacts",
    response_model=StorageCleanupResult,
    operation_id="cleanJobArtifacts",
)
async def post_clean_job_artifacts(body: CleanJobArtifactsRequest) -> StorageCleanupResult:
    return await asyncio.to_thread(
        clean_job_artifacts,
        include_dataset_exports=body.include_dataset_exports,
        include_intermediate_checkpoints=body.include_intermediate_checkpoints,
        job_ids=body.job_ids,
    )


@storage_router.post(
    "/api/system/storage/models/delete",
    response_model=StorageCleanupResult,
    operation_id="deleteCachedModels",
)
async def post_delete_cached_models(body: DeleteCachedModelsRequest) -> StorageCleanupResult:
    return await asyncio.to_thread(delete_managed_hf_models, body.repo_ids)
