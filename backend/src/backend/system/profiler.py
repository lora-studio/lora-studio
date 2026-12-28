from __future__ import annotations

import importlib.metadata
import importlib.util
import platform
import sys
import threading
import time
from datetime import UTC, datetime

import psutil

from backend.system.gpu.amd import collect_amd_gpus, is_wsl_environment
from backend.system.gpu.apple import collect_apple_gpus
from backend.system.gpu.nvidia import collect_nvidia_gpus as _collect_nvidia_gpus
from backend.system.ml_runtime import detect_torch_accelerator, detect_torch_mps, inspect_ml_venv
from backend.system.schemas import (
    CpuInfo,
    EnvironmentInfo,
    GpuInfo,
    MemoryInfo,
    SystemInfoResponse,
    VramTier,
)

_ENV_CACHE_LOCK = threading.Lock()
_ENV_CACHE: tuple[float, EnvironmentInfo] | None = None
_ENV_CACHE_TTL_SECONDS = 15.0


def invalidate_environment_cache() -> None:
    global _ENV_CACHE
    with _ENV_CACHE_LOCK:
        _ENV_CACHE = None


def _collect_environment() -> EnvironmentInfo:
    global _ENV_CACHE
    now = time.monotonic()
    with _ENV_CACHE_LOCK:
        if _ENV_CACHE is not None and (now - _ENV_CACHE[0]) < _ENV_CACHE_TTL_SECONDS:
            return _ENV_CACHE[1]

    ml_info = inspect_ml_venv()

    torch_installed = bool(ml_info["torch_installed"])
    torch_version: str | None = ml_info["torch_version"]
    torch_cuda = bool(ml_info["torch_cuda_available"])
    torch_rocm = bool(ml_info.get("torch_rocm_available", False))
    torch_mps = bool(ml_info.get("torch_mps_available", False))
    transformers_installed = bool(ml_info["transformers_installed"])
    bitsandbytes_installed = bool(ml_info["bitsandbytes_installed"])
    mlx_vlm_installed = bool(ml_info.get("mlx_vlm_installed", False))
    spandrel_installed = bool(ml_info["spandrel_installed"])
    onnxruntime_installed = bool(ml_info.get("onnxruntime_installed", False))

    if not torch_installed and importlib.util.find_spec("torch") is not None:
        torch_installed = True
        try:
            torch_version = importlib.metadata.version("torch")
            torch_cuda, torch_rocm = detect_torch_accelerator(torch_version)
            torch_mps = detect_torch_mps(torch_version)
        except importlib.metadata.PackageNotFoundError:
            torch_version = "installed"
            torch_cuda = False
            torch_rocm = False
            torch_mps = False

    if not transformers_installed:
        transformers_installed = importlib.util.find_spec("transformers") is not None
    if not bitsandbytes_installed:
        bitsandbytes_installed = importlib.util.find_spec("bitsandbytes") is not None
    if not mlx_vlm_installed:
        mlx_vlm_installed = importlib.util.find_spec("mlx_vlm") is not None
    if not spandrel_installed:
        spandrel_installed = importlib.util.find_spec("spandrel") is not None
    if not onnxruntime_installed:
        onnxruntime_installed = importlib.util.find_spec("onnxruntime") is not None

    from backend.dataset.media.video_media import resolve_ffmpeg_binaries
    from backend.runners.engine_installer import inspect_ai_toolkit_engine
    from backend.runners.mflux import inspect_mflux_engine

    engine_health = inspect_ai_toolkit_engine()
    mflux_health = inspect_mflux_engine()
    ffmpeg_exe, _, ffmpeg_source = resolve_ffmpeg_binaries()

    env_info = EnvironmentInfo(
        os_name=platform.system(),
        os_version=platform.release(),
        python_version=platform.python_version(),
        is_wsl=is_wsl_environment(),
        torch_installed=torch_installed,
        torch_version=torch_version,
        torch_cuda_available=torch_cuda,
        torch_rocm_available=torch_rocm,
        torch_mps_available=torch_mps,
        transformers_installed=transformers_installed,
        bitsandbytes_installed=bitsandbytes_installed,
        mlx_vlm_installed=mlx_vlm_installed,
        spandrel_installed=spandrel_installed,
        onnxruntime_installed=onnxruntime_installed,
        ml_venv_path=ml_info["python_path"],
        ai_toolkit_installed=engine_health.installed,
        ai_toolkit_ready=engine_health.ready,
        ai_toolkit_path=engine_health.engine_path,
        mflux_installed=mflux_health.installed,
        mflux_ready=mflux_health.ready,
        mflux_path=mflux_health.engine_path,
        ffmpeg_available=bool(ffmpeg_exe),
        ffmpeg_source=ffmpeg_source,
    )
    with _ENV_CACHE_LOCK:
        _ENV_CACHE = (now, env_info)
    return env_info


def _collect_gpus() -> tuple[list[GpuInfo], str | None]:
    if sys.platform == "darwin":
        apple_gpus, _ = collect_apple_gpus()
        if apple_gpus:
            return apple_gpus, None

    nvidia_gpus, _ = _collect_nvidia_gpus()
    if nvidia_gpus:
        return nvidia_gpus, None

    amd_gpus, _ = collect_amd_gpus()
    if amd_gpus:
        return amd_gpus, None

    return [], "No NVIDIA (NVML), AMD (ROCm), or Apple Silicon (Metal) GPU detected"


def compute_vram_tier(gpus: list[GpuInfo]) -> VramTier:
    if not gpus:
        return "cpu"
    max_vram_mb = max(gpu.vram_total_mb for gpu in gpus)
    if max_vram_mb >= 22_000:
        return "24gb_plus"
    if max_vram_mb >= 14_500:
        return "16gb"
    if max_vram_mb >= 10_500:
        return "12gb"
    return "8gb"


def collect_system_info() -> SystemInfoResponse:
    gpus, gpu_error = _collect_gpus()
    vm = psutil.virtual_memory()
    cpu = CpuInfo(
        physical_cores=psutil.cpu_count(logical=False) or 1,
        logical_cores=psutil.cpu_count(logical=True) or 1,
        usage_pct=float(psutil.cpu_percent(interval=None)),
    )
    memory = MemoryInfo(
        total_mb=int(vm.total // (1024 * 1024)),
        used_mb=int(vm.used // (1024 * 1024)),
        available_mb=int(vm.available // (1024 * 1024)),
        usage_pct=float(vm.percent),
    )
    return SystemInfoResponse(
        gpus=gpus,
        gpu_error=gpu_error,
        cpu=cpu,
        memory=memory,
        environment=_collect_environment(),
        recommended_vram_tier=compute_vram_tier(gpus),
        timestamp=datetime.now(UTC).isoformat(),
    )
