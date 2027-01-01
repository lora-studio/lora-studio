from __future__ import annotations

from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile

from backend.dataset import collection_importer, service
from backend.dataset.media.analysis import DEFAULT_VLM_BLACKLIST
from backend.dataset.schemas import (
    BatchDatasetIdsRequest,
    BatchDatasetsActionResponse,
    BatchDeleteDatasetsRequest,
    BatchPinDatasetsRequest,
    BlacklistPresetResponse,
    CollectionImportPathsRequest,
    CollectionImportResult,
    DatasetCreate,
    DatasetSummary,
    DatasetUpdate,
    TrashListResponse,
    TrashPurgeResponse,
)

router = APIRouter(prefix="/api/datasets")


@router.get("", response_model=list[DatasetSummary], operation_id="listDatasets")
def list_datasets() -> list[DatasetSummary]:
    return service.list_datasets()


@router.post("", response_model=DatasetSummary, status_code=201, operation_id="createDataset")
def create_dataset(payload: DatasetCreate) -> DatasetSummary:
    return service.create_dataset(payload)


@router.get(
    "/blacklist-preset",
    response_model=BlacklistPresetResponse,
    operation_id="getBlacklistPreset",
)
def get_blacklist_preset() -> BlacklistPresetResponse:
    return BlacklistPresetResponse(phrases=list(DEFAULT_VLM_BLACKLIST))


@router.post(
    "/import-collection",
    response_model=CollectionImportResult,
    status_code=201,
    operation_id="importDatasetCollection",
)
async def import_dataset_collection(
    files: list[UploadFile] = File(...),  # noqa: B008
    name: str | None = Form(default=None),
) -> CollectionImportResult:
    if not files:
        raise HTTPException(status_code=400, detail="No files provided")
    try:
        return await service.stage_and_import_collection_uploads(
            files,
            explicit_name=name.strip() if name and name.strip() else None,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post(
    "/import-collection-paths",
    response_model=CollectionImportResult,
    status_code=201,
    operation_id="importDatasetCollectionPaths",
)
def import_dataset_collection_paths(
    payload: CollectionImportPathsRequest,
) -> CollectionImportResult:
    try:
        return collection_importer.import_collection_from_paths(
            payload.paths,
            explicit_name=payload.name.strip() if payload.name and payload.name.strip() else None,
        )
    except (ValueError, FileNotFoundError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get(
    "/trash",
    response_model=TrashListResponse,
    operation_id="listTrashedDatasets",
)
def list_trashed_datasets() -> TrashListResponse:
    return service.list_trashed_datasets()


@router.post(
    "/trash/empty",
    response_model=TrashPurgeResponse,
    operation_id="emptyDatasetTrash",
)
def empty_dataset_trash() -> TrashPurgeResponse:
    return service.empty_trash()


@router.post(
    "/batch/pin",
    response_model=BatchDatasetsActionResponse,
    operation_id="batchPinDatasets",
)
def batch_pin_datasets(payload: BatchPinDatasetsRequest) -> BatchDatasetsActionResponse:
    return service.batch_pin_datasets(payload.dataset_ids, pinned=payload.pinned)


@router.post(
    "/batch/delete",
    response_model=BatchDatasetsActionResponse,
    operation_id="batchDeleteDatasets",
)
async def batch_delete_datasets(
    payload: BatchDeleteDatasetsRequest,
) -> BatchDatasetsActionResponse:
    return await service.batch_delete_datasets_with_workers(
        payload.dataset_ids, permanent=payload.permanent
    )


@router.post(
    "/trash/batch/restore",
    response_model=BatchDatasetsActionResponse,
    operation_id="batchRestoreDatasets",
)
def batch_restore_datasets(payload: BatchDatasetIdsRequest) -> BatchDatasetsActionResponse:
    return service.batch_restore_datasets(payload.dataset_ids)


@router.post(
    "/trash/batch/permanent-delete",
    response_model=BatchDatasetsActionResponse,
    operation_id="batchPermanentlyDeleteDatasets",
)
def batch_permanently_delete_datasets(
    payload: BatchDatasetIdsRequest,
) -> BatchDatasetsActionResponse:
    return service.batch_permanently_delete_trashed_datasets(payload.dataset_ids)


@router.get("/{dataset_id}", response_model=DatasetSummary, operation_id="getDataset")
def get_dataset(dataset_id: str) -> DatasetSummary:
    ds = service.get_dataset(dataset_id)
    if ds is None:
        raise HTTPException(status_code=404, detail="Dataset not found")
    return ds


@router.patch("/{dataset_id}", response_model=DatasetSummary, operation_id="updateDataset")
def update_dataset(dataset_id: str, payload: DatasetUpdate) -> DatasetSummary:
    ds = service.update_dataset(dataset_id, payload)
    if ds is None:
        raise HTTPException(status_code=404, detail="Dataset not found")
    return ds


@router.post(
    "/{dataset_id}/restore",
    response_model=DatasetSummary,
    operation_id="restoreDataset",
)
def restore_dataset(dataset_id: str) -> DatasetSummary:
    ds = service.restore_dataset(dataset_id)
    if ds is None:
        raise HTTPException(status_code=404, detail="Trashed dataset not found")
    return ds


@router.delete(
    "/{dataset_id}/permanent",
    response_model=TrashPurgeResponse,
    operation_id="permanentlyDeleteDataset",
)
async def permanently_delete_dataset(dataset_id: str) -> TrashPurgeResponse:
    try:
        freed_bytes = await service.delete_dataset_with_workers(dataset_id, permanent=True)
    except service.DatasetNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except service.DatasetBusyError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return TrashPurgeResponse(purged_count=1, freed_bytes=freed_bytes)


@router.delete("/{dataset_id}", status_code=204, operation_id="deleteDataset")
async def delete_dataset(
    dataset_id: str,
    permanent: bool = Query(default=False),
) -> None:
    try:
        await service.delete_dataset_with_workers(dataset_id, permanent=permanent)
    except service.DatasetNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except service.DatasetBusyError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
