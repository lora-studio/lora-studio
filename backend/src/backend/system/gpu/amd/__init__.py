"""AMD GPU detection, ROCm environment helpers, and Windows telemetry."""

from __future__ import annotations

from backend.system.gpu.amd.collector import (
    apply_rocm_runtime_env,
    collect_amd_gpus,
    collect_amd_gpus_rocminfo,
    collect_amd_gpus_sysfs,
    detect_rocm_version,
    get_primary_amd_architecture,
    infer_amd_gpu_capabilities,
    is_wsl_environment,
    kfd_gfx_version_to_arch,
    parse_amd_smi_output,
    parse_rocm_smi_output,
    parse_rocminfo_output,
    reset_amd_telemetry_cache,
    resolve_linux_rocm_gfx_override,
)

__all__ = [
    "apply_rocm_runtime_env",
    "collect_amd_gpus",
    "collect_amd_gpus_rocminfo",
    "collect_amd_gpus_sysfs",
    "detect_rocm_version",
    "get_primary_amd_architecture",
    "infer_amd_gpu_capabilities",
    "is_wsl_environment",
    "kfd_gfx_version_to_arch",
    "parse_amd_smi_output",
    "parse_rocm_smi_output",
    "parse_rocminfo_output",
    "reset_amd_telemetry_cache",
    "resolve_linux_rocm_gfx_override",
]
