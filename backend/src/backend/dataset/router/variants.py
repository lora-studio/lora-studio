from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query, Response

from backend.dataset import service
from backend.dataset.router.items import _build_image_response
from backend.dataset.schemas import DatasetItem, ItemVariantsResponse, VariantPruneResponse

router = APIRouter(prefix="/api/datasets")


@router.get(
    "/{dataset_id}/items/{item_id}/variants",
    response_model=ItemVariantsResponse,
    operation_id="listItemVariants",
)
def list_item_variants(dataset_id: str, item_id: str) -> ItemVariantsResponse:
    try:
        return service.list_item_variants(dataset_id, item_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get(
    "/{dataset_id}/items/{item_id}/variants/base/image",
    include_in_schema=False,
)
def get_item_variant_base_image(dataset_id: str, item_id: str) -> Response:
    try:
        path = service.resolve_variant_base_image(dataset_id, item_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except (LookupError, FileNotFoundError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return _build_image_response(path)


@router.get(
    "/{dataset_id}/items/{item_id}/variants/{variant_id}/image",
    include_in_schema=False,
)
def get_item_variant_image(dataset_id: str, item_id: str, variant_id: str) -> Response:
    try:
        path = service.resolve_variant_image(dataset_id, item_id, variant_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except (LookupError, FileNotFoundError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return _build_image_response(path)


@router.post(
    "/{dataset_id}/items/{item_id}/variants/original/activate",
    response_model=DatasetItem,
    operation_id="activateItemOriginal",
)
def activate_item_original(dataset_id: str, item_id: str) -> DatasetItem:
    try:
        return service.activate_item_original(dataset_id, item_id)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post(
    "/{dataset_id}/items/{item_id}/variants/{variant_id}/activate",
    response_model=DatasetItem,
    operation_id="activateItemVariant",
)
def activate_item_variant(dataset_id: str, item_id: str, variant_id: str) -> DatasetItem:
    try:
        return service.activate_item_variant(dataset_id, item_id, variant_id)
    except (LookupError, FileNotFoundError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.delete(
    "/{dataset_id}/items/{item_id}/variants/{variant_id}",
    response_model=DatasetItem,
    operation_id="deleteItemVariant",
)
def delete_item_variant(dataset_id: str, item_id: str, variant_id: str) -> DatasetItem:
    try:
        return service.delete_item_variant(dataset_id, item_id, variant_id)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post(
    "/{dataset_id}/variants/prune-inactive",
    response_model=VariantPruneResponse,
    operation_id="pruneInactiveDatasetVariants",
)
def prune_inactive_dataset_variants(
    dataset_id: str,
    item_id: str | None = Query(default=None),
) -> VariantPruneResponse:
    if service.get_dataset(dataset_id) is None:
        raise HTTPException(status_code=404, detail="Dataset not found")
    try:
        return service.prune_inactive_variants(dataset_id, item_id=item_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
