from __future__ import annotations

import asyncio

from fastapi import APIRouter, Response, WebSocket, WebSocketDisconnect

from backend.system.capabilities import build_hardware_capabilities
from backend.system.diagnostics import build_diagnostic_bundle, build_diagnostic_report
from backend.system.profiler import collect_system_info
from backend.system.schemas import (
    DiagnosticReportRequest,
    DiagnosticReportResponse,
    HardwareCapabilitiesResponse,
    SystemInfoResponse,
)

router = APIRouter()


@router.get("/api/system/info", response_model=SystemInfoResponse, operation_id="getSystemInfo")
def get_system_info() -> SystemInfoResponse:
    return collect_system_info()


@router.get(
    "/api/system/capabilities",
    response_model=HardwareCapabilitiesResponse,
    operation_id="getHardwareCapabilities",
)
def get_hardware_capabilities() -> HardwareCapabilitiesResponse:
    return build_hardware_capabilities()


@router.post(
    "/api/system/diagnostics/report",
    response_model=DiagnosticReportResponse,
    operation_id="generateDiagnosticReport",
)
async def post_diagnostic_report(
    body: DiagnosticReportRequest | None = None,
) -> DiagnosticReportResponse:
    return await asyncio.to_thread(build_diagnostic_report, body)


@router.post("/api/system/diagnostics/bundle", include_in_schema=False)
async def post_diagnostic_bundle(
    body: DiagnosticReportRequest | None = None,
) -> Response:
    zip_bytes, filename = await asyncio.to_thread(build_diagnostic_bundle, body)
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )


@router.websocket("/api/system/ws")
async def system_telemetry_ws(websocket: WebSocket) -> None:
    await websocket.accept()
    try:
        while True:
            info = await asyncio.to_thread(collect_system_info)
            await websocket.send_json(info.model_dump())
            await asyncio.sleep(2.0)
    except WebSocketDisconnect, RuntimeError, OSError:
        return
