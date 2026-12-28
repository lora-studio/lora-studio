from __future__ import annotations

import asyncio
from typing import Literal

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import StreamingResponse

from backend.sse import sse_response
from backend.system.schemas import (
    HeadlessRestartResponse,
    HeadlessUpdateStatus,
    ReleaseInfoResponse,
)
from backend.system.updater import fetch_release_info, headless_update_manager

router = APIRouter()


@router.get(
    "/api/system/update/status",
    response_model=HeadlessUpdateStatus,
    operation_id="getHeadlessUpdateStatus",
)
def get_headless_update_status() -> HeadlessUpdateStatus:
    return headless_update_manager.get_status()


@router.post(
    "/api/system/update/check",
    response_model=HeadlessUpdateStatus,
    operation_id="checkHeadlessUpdate",
)
async def check_headless_update() -> HeadlessUpdateStatus:
    return await asyncio.to_thread(headless_update_manager.check_for_updates_sync)


@router.post(
    "/api/system/update/install",
    response_model=HeadlessUpdateStatus,
    operation_id="installHeadlessUpdate",
)
async def install_headless_update() -> HeadlessUpdateStatus:
    try:
        return await headless_update_manager.start_install()
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@router.get("/api/system/update/stream", include_in_schema=False)
async def stream_headless_update() -> StreamingResponse:
    return sse_response(headless_update_manager.subscribe())


@router.post(
    "/api/system/update/restart",
    response_model=HeadlessRestartResponse,
    operation_id="restartForHeadlessUpdate",
)
def restart_for_headless_update() -> HeadlessRestartResponse:
    return headless_update_manager.request_restart()


@router.get(
    "/api/system/update/release-info",
    response_model=ReleaseInfoResponse,
    operation_id="getUpdateReleaseInfo",
)
async def get_update_release_info(
    tag: str = Query(..., min_length=1, max_length=64),
    mode: Literal["desktop", "headless", "web"] = Query("desktop"),
) -> ReleaseInfoResponse:
    try:
        return await asyncio.to_thread(fetch_release_info, tag=tag, mode=mode)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
