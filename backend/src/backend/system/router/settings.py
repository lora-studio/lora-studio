from __future__ import annotations

import asyncio

from fastapi import APIRouter, HTTPException, Response

from backend.system.schemas import (
    AppSettingsResponse,
    AppSettingsUpdate,
    HfTokenRevealResponse,
    HfTokenValidationRequest,
    HfTokenValidationResponse,
)
from backend.system.settings import (
    get_app_settings,
    reveal_hf_token,
    update_app_settings,
    validate_hf_token,
)

router = APIRouter()


@router.get(
    "/api/system/settings",
    response_model=AppSettingsResponse,
    operation_id="getAppSettings",
)
def read_app_settings() -> AppSettingsResponse:
    return get_app_settings()


@router.patch(
    "/api/system/settings",
    response_model=AppSettingsResponse,
    operation_id="updateAppSettings",
)
def patch_app_settings(body: AppSettingsUpdate) -> AppSettingsResponse:
    try:
        return update_app_settings(body)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get(
    "/api/system/settings/hf-token",
    response_model=HfTokenRevealResponse,
    operation_id="revealHfToken",
)
def get_revealed_hf_token(response: Response) -> HfTokenRevealResponse:
    response.headers["Cache-Control"] = "no-store"
    return reveal_hf_token()


@router.post(
    "/api/system/settings/validate-hf-token",
    response_model=HfTokenValidationResponse,
    operation_id="validateHfToken",
)
async def post_validate_hf_token(body: HfTokenValidationRequest) -> HfTokenValidationResponse:
    return await asyncio.to_thread(validate_hf_token, body.hf_token)
