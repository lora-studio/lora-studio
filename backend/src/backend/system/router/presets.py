from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, HTTPException, Query

from backend.system.presets import (
    PresetScope,
    UserPreset,
    UserPresetCreate,
    UserPresetListResponse,
    UserPresetUpdate,
    UserPresetUpsert,
    create_preset,
    delete_preset,
    list_presets,
    update_preset,
    upsert_preset,
)

router = APIRouter(prefix="/api/system/presets")


@router.get("", response_model=UserPresetListResponse, operation_id="listUserPresets")
def list_user_presets(
    scope: Annotated[PresetScope | None, Query()] = None,
) -> UserPresetListResponse:
    return UserPresetListResponse(presets=list_presets(scope=scope))


@router.post(
    "/{scope}",
    response_model=UserPreset,
    status_code=201,
    operation_id="createUserPreset",
)
def create_user_preset(scope: PresetScope, payload: UserPresetCreate) -> UserPreset:
    try:
        return create_preset(scope, payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.put(
    "/{scope}/{preset_id}",
    response_model=UserPreset,
    operation_id="upsertUserPreset",
)
def upsert_user_preset(
    scope: PresetScope,
    preset_id: str,
    payload: UserPresetUpsert,
) -> UserPreset:
    try:
        return upsert_preset(scope, preset_id, payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.patch(
    "/{scope}/{preset_id}",
    response_model=UserPreset,
    operation_id="updateUserPreset",
)
def update_user_preset(
    scope: PresetScope,
    preset_id: str,
    payload: UserPresetUpdate,
) -> UserPreset:
    try:
        updated = update_preset(scope, preset_id, payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if updated is None:
        raise HTTPException(status_code=404, detail="Preset not found")
    return updated


@router.delete(
    "/{scope}/{preset_id}",
    status_code=204,
    operation_id="deleteUserPreset",
)
def delete_user_preset(scope: PresetScope, preset_id: str) -> None:
    try:
        deleted = delete_preset(scope, preset_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not deleted:
        raise HTTPException(status_code=404, detail="Preset not found")
