from __future__ import annotations

import asyncio

from fastapi import APIRouter
from fastapi.responses import StreamingResponse

from backend.sse import sse_response
from backend.system.ml_runtime import ml_runtime_manager
from backend.system.profiler import collect_system_info
from backend.system.schemas import ActiveTasksResponse, RuntimeInstallStatus
from backend.system.tasks import collect_active_tasks, stop_all_active_tasks

router = APIRouter()


@router.get(
    "/api/system/runtime/status",
    response_model=RuntimeInstallStatus,
    operation_id="getMlRuntimeStatus",
)
def get_ml_runtime_status() -> RuntimeInstallStatus:
    return ml_runtime_manager.get_status()


@router.post(
    "/api/system/runtime/install-vlm",
    response_model=RuntimeInstallStatus,
    operation_id="installVlmRuntime",
)
async def install_vlm_runtime() -> RuntimeInstallStatus:
    sys_info = await asyncio.to_thread(collect_system_info)
    primary_gpu = sys_info.gpus[0] if sys_info.gpus else None
    gpu_vendor = primary_gpu.vendor if primary_gpu else "cpu"
    return await ml_runtime_manager.start_vlm_install(
        has_nvidia_gpu=gpu_vendor == "nvidia",
        gpu_vendor=gpu_vendor,
        cuda_version=primary_gpu.cuda_version if primary_gpu else None,
        compute_capability=primary_gpu.compute_capability if primary_gpu else None,
        rocm_version=primary_gpu.rocm_version if primary_gpu else None,
        gpu_architecture=primary_gpu.architecture if primary_gpu else None,
    )


@router.post(
    "/api/system/runtime/stop",
    response_model=RuntimeInstallStatus,
    operation_id="stopVlmRuntimeInstall",
)
async def stop_vlm_runtime_install() -> RuntimeInstallStatus:
    await ml_runtime_manager.stop_install()
    return ml_runtime_manager.get_status()


@router.get("/api/system/runtime/stream", include_in_schema=False)
async def stream_ml_runtime() -> StreamingResponse:
    return sse_response(ml_runtime_manager.subscribe())


@router.get(
    "/api/system/active-tasks",
    response_model=ActiveTasksResponse,
    operation_id="getActiveTasks",
)
def get_active_tasks() -> ActiveTasksResponse:
    return collect_active_tasks()


@router.post(
    "/api/system/stop-active-tasks",
    response_model=ActiveTasksResponse,
    operation_id="stopActiveTasks",
)
async def stop_active_tasks() -> ActiveTasksResponse:
    return await stop_all_active_tasks()
