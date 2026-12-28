from __future__ import annotations

import asyncio

from fastapi import APIRouter, HTTPException

from backend.system.models import (
    add_model_path,
    discover_and_scan_model_paths,
    get_model_storage,
    probe_disk_usage,
    remove_model_path,
    scan_all_model_paths,
    set_managed_models_dir,
    toggle_model_path,
)
from backend.system.schemas import (
    DataDirMigrationPrepResponse,
    DiskProbeRequest,
    DiskUsageInfo,
    ModelDiscoveryResponse,
    ModelPathCreateRequest,
    ModelPathToggleRequest,
    ModelStorageResponse,
    ModelStorageUpdateRequest,
)
from backend.system.storage_migration import prepare_data_dir_migration

router = APIRouter()


@router.get(
    "/api/system/models/storage",
    response_model=ModelStorageResponse,
    operation_id="getModelStorage",
)
def read_model_storage() -> ModelStorageResponse:
    return get_model_storage()


@router.post(
    "/api/system/storage/probe-disk",
    response_model=DiskUsageInfo,
    operation_id="probeDiskUsage",
)
def post_probe_disk_usage(body: DiskProbeRequest) -> DiskUsageInfo:
    try:
        return probe_disk_usage(body.path)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post(
    "/api/system/storage/prepare-migration",
    response_model=DataDirMigrationPrepResponse,
    operation_id="prepareDataDirMigration",
)
async def post_prepare_data_dir_migration() -> DataDirMigrationPrepResponse:
    return await asyncio.to_thread(prepare_data_dir_migration)


@router.patch(
    "/api/system/models/storage",
    response_model=ModelStorageResponse,
    operation_id="updateModelStorage",
)
def patch_model_storage(body: ModelStorageUpdateRequest) -> ModelStorageResponse:
    try:
        return set_managed_models_dir(body.managed_models_dir)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post(
    "/api/system/models/paths",
    response_model=ModelStorageResponse,
    operation_id="addModelPath",
)
async def post_add_model_path(body: ModelPathCreateRequest) -> ModelStorageResponse:
    try:
        return await asyncio.to_thread(add_model_path, body.path, body.label, body.source)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.patch(
    "/api/system/models/paths/{path_id}",
    response_model=ModelStorageResponse,
    operation_id="toggleModelPath",
)
async def patch_toggle_model_path(
    path_id: str, body: ModelPathToggleRequest
) -> ModelStorageResponse:
    try:
        return await asyncio.to_thread(toggle_model_path, path_id, body.enabled)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.delete(
    "/api/system/models/paths/{path_id}",
    response_model=ModelStorageResponse,
    operation_id="removeModelPath",
)
def delete_model_path(path_id: str) -> ModelStorageResponse:
    return remove_model_path(path_id)


@router.post(
    "/api/system/models/discover",
    response_model=ModelDiscoveryResponse,
    operation_id="discoverModelPaths",
)
async def post_discover_model_paths() -> ModelDiscoveryResponse:
    return await asyncio.to_thread(discover_and_scan_model_paths)


@router.post(
    "/api/system/models/scan",
    response_model=ModelStorageResponse,
    operation_id="scanModelPaths",
)
async def post_scan_model_paths() -> ModelStorageResponse:
    return await asyncio.to_thread(scan_all_model_paths)
