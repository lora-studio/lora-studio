"""GPU detection and telemetry providers (NVIDIA, AMD, Apple Silicon)."""

from __future__ import annotations

from backend.system.gpu.amd import (
    apply_rocm_runtime_env,
    collect_amd_gpus,
    get_primary_amd_architecture,
    is_wsl_environment,
)
from backend.system.gpu.apple import collect_apple_gpus
from backend.system.gpu.nvidia import collect_nvidia_gpus, infer_nvidia_architecture

__all__ = [
    "apply_rocm_runtime_env",
    "collect_amd_gpus",
    "collect_apple_gpus",
    "collect_nvidia_gpus",
    "get_primary_amd_architecture",
    "infer_nvidia_architecture",
    "is_wsl_environment",
]
