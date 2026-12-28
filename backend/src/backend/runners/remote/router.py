from __future__ import annotations

import asyncio

from fastapi import APIRouter, HTTPException, Response

from backend.runners.remote.client import (
    RemoteApiError,
    probe_remote_server,
    trigger_remote_server_update,
)
from backend.runners.remote.config import (
    get_host_access_status,
    get_remote_server_config,
    reveal_host_access_token,
    reveal_remote_server_token,
    update_remote_server_config,
)
from backend.runners.remote.schemas import (
    HostAccessRotateResponse,
    HostAccessStatusResponse,
    HostAccessTokenRevealResponse,
    RemoteServerConfigResponse,
    RemoteServerConfigUpdate,
    RemoteServerProbeRequest,
    RemoteServerProbeResponse,
    RemoteServerUpdateRequest,
    RemoteServerUpdateResponse,
    RemoteTokenRevealResponse,
)
from backend.system.auth import generate_host_api_token, revoke_host_api_token

router = APIRouter(tags=["system"])


@router.get(
    "/api/system/remote",
    response_model=RemoteServerConfigResponse,
    operation_id="getRemoteServerConfig",
)
def read_remote_server_config() -> RemoteServerConfigResponse:
    return get_remote_server_config()


@router.patch(
    "/api/system/remote",
    response_model=RemoteServerConfigResponse,
    operation_id="updateRemoteServerConfig",
)
def patch_remote_server_config(body: RemoteServerConfigUpdate) -> RemoteServerConfigResponse:
    try:
        return update_remote_server_config(body)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get(
    "/api/system/remote/token",
    response_model=RemoteTokenRevealResponse,
    operation_id="revealRemoteServerToken",
)
def get_revealed_remote_server_token(response: Response) -> RemoteTokenRevealResponse:
    response.headers["Cache-Control"] = "no-store"
    return reveal_remote_server_token()


@router.get(
    "/api/system/remote/host",
    response_model=HostAccessStatusResponse,
    operation_id="getHostAccessStatus",
)
def read_host_access_status() -> HostAccessStatusResponse:
    return get_host_access_status()


@router.get(
    "/api/system/remote/host/reveal",
    response_model=HostAccessTokenRevealResponse,
    operation_id="revealHostAccessToken",
)
def get_revealed_host_access_token(response: Response) -> HostAccessTokenRevealResponse:
    response.headers["Cache-Control"] = "no-store"
    return reveal_host_access_token()


@router.post(
    "/api/system/remote/host/token",
    response_model=HostAccessRotateResponse,
    operation_id="rotateHostAccessToken",
)
def post_rotate_host_access_token(response: Response) -> HostAccessRotateResponse:
    response.headers["Cache-Control"] = "no-store"
    try:
        new_token = generate_host_api_token()
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return HostAccessRotateResponse(status=get_host_access_status(), token=new_token)


@router.delete(
    "/api/system/remote/host/token",
    response_model=HostAccessStatusResponse,
    operation_id="revokeHostAccessToken",
)
def delete_host_access_token() -> HostAccessStatusResponse:
    try:
        revoke_host_api_token()
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return get_host_access_status()


@router.post(
    "/api/system/remote/probe",
    response_model=RemoteServerProbeResponse,
    operation_id="probeRemoteServer",
)
async def post_probe_remote_server(
    body: RemoteServerProbeRequest | None = None,
) -> RemoteServerProbeResponse:
    try:
        return await asyncio.to_thread(
            probe_remote_server,
            body.url if body else None,
            body.token if body else None,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post(
    "/api/system/remote/update",
    response_model=RemoteServerUpdateResponse,
    operation_id="updateRemoteServer",
)
async def post_update_remote_server(
    body: RemoteServerUpdateRequest | None = None,
) -> RemoteServerUpdateResponse:
    req = body or RemoteServerUpdateRequest()
    try:
        return await asyncio.to_thread(
            trigger_remote_server_update,
            req.action,
            req.url,
            req.token,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except RemoteApiError as exc:
        raise HTTPException(status_code=exc.status_code or 502, detail=exc.detail) from exc
