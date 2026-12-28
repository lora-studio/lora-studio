from __future__ import annotations

import time

from fastapi import APIRouter, HTTPException, Request, Response

from backend.config import APP_VERSION, get_data_dir
from backend.system.auth import (
    SESSION_COOKIE_NAME,
    compute_session_cookie_value,
    extract_bearer_token,
    get_configured_api_token,
    is_api_token_valid,
    is_request_secure,
    is_session_cookie_valid,
)
from backend.system.schemas import (
    AuthSessionLoginRequest,
    AuthSessionResponse,
    HealthResponse,
)

router = APIRouter()

_START_TIME = time.monotonic()


@router.get("/api/health", response_model=HealthResponse, operation_id="getHealth")
def get_health() -> HealthResponse:
    return HealthResponse(
        status="ok",
        version=APP_VERSION,
        uptime_seconds=round(time.monotonic() - _START_TIME, 2),
        data_dir=str(get_data_dir()),
        auth_required=bool(get_configured_api_token()),
    )


@router.get("/api/auth/session", response_model=AuthSessionResponse, operation_id="getAuthSession")
def get_auth_session(request: Request, response: Response) -> AuthSessionResponse:
    response.headers["Cache-Control"] = "no-store"
    if get_configured_api_token() is None:
        return AuthSessionResponse(auth_required=False, authenticated=True, cookie_active=False)
    auth_header = request.headers.get("authorization")
    bearer_ok = bool(auth_header and is_api_token_valid(extract_bearer_token(auth_header)))
    cookie_ok = is_session_cookie_valid(request.cookies.get(SESSION_COOKIE_NAME))
    authenticated = bearer_ok if auth_header is not None else cookie_ok
    return AuthSessionResponse(
        auth_required=True,
        authenticated=authenticated,
        cookie_active=cookie_ok,
    )


@router.post(
    "/api/auth/session", response_model=AuthSessionResponse, operation_id="createAuthSession"
)
def create_auth_session(
    request: Request,
    response: Response,
    body: AuthSessionLoginRequest | None = None,
) -> AuthSessionResponse:
    response.headers["Cache-Control"] = "no-store"
    expected = get_configured_api_token()
    if expected is None:
        return AuthSessionResponse(auth_required=False, authenticated=True, cookie_active=False)
    candidate = (body.token if body and body.token else None) or extract_bearer_token(
        request.headers.get("authorization")
    )
    if not is_api_token_valid(candidate):
        raise HTTPException(status_code=401, detail="Invalid or missing API token.")
    secure = is_request_secure(request.url.scheme, request.headers.get("x-forwarded-proto"))
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=compute_session_cookie_value(expected),
        path="/api",
        httponly=True,
        samesite="lax",
        secure=secure,
    )
    return AuthSessionResponse(auth_required=True, authenticated=True, cookie_active=True)


@router.delete(
    "/api/auth/session", response_model=AuthSessionResponse, operation_id="deleteAuthSession"
)
def delete_auth_session(request: Request, response: Response) -> AuthSessionResponse:
    response.headers["Cache-Control"] = "no-store"
    secure = is_request_secure(request.url.scheme, request.headers.get("x-forwarded-proto"))
    response.delete_cookie(
        key=SESSION_COOKIE_NAME,
        path="/api",
        httponly=True,
        samesite="lax",
        secure=secure,
    )
    required = bool(get_configured_api_token())
    return AuthSessionResponse(
        auth_required=required,
        authenticated=not required,
        cookie_active=False,
    )
