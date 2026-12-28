"""Shared normalization helpers and constants for hardware compatibility reports."""

from __future__ import annotations

import os
import platform
import re
from dataclasses import dataclass
from typing import Any

from backend.runners.hw_reports.schemas import (
    CpuArchV1,
    FailureCodeV1,
    GpuVendorV1,
    HardwareReportHardware,
    OsFamilyV1,
    RunModeV1,
)
from backend.system.gpu.nvidia import infer_nvidia_architecture

MAX_REPORT_BYTES = 4096

MODEL_ID_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$")
VERSION_RE = re.compile(r"^[a-zA-Z0-9._+-]{1,40}$")
ARCH_RE = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")
PYTHON_MINOR_RE = re.compile(r"^(\d+\.\d{1,2})")

COMMON_NON_HARDWARE_FAILURE_REASONS: dict[str, str] = {
    "hf_gated_repo": "Failed because of Hugging Face gated repository access.",
    "hf_rate_limit": "Failed because of Hugging Face rate limiting.",
    "disk_full": "Failed because of insufficient disk space.",
    "network_error": "Failed because of a network error while downloading files.",
    "interrupted": "Failed because the run was interrupted by a restart.",
}


@dataclass(frozen=True)
class NormalizedHardwareSnapshot:
    hardware: HardwareReportHardware
    cuda_version: str | None
    rocm_version: str | None
    driver_version: str | None
    torch_version: str | None


def detect_run_mode(job_engine: str) -> RunModeV1:
    """Resolve run_mode ('desktop', 'headless', or 'remote') for the report payload."""
    if job_engine == "remote":
        return "remote"
    explicit = os.environ.get("LORA_STUDIO_RUN_MODE", "").strip().lower()
    if explicit in {"desktop", "headless"}:
        return "desktop" if explicit == "desktop" else "headless"
    if (
        os.environ.get("LORA_STUDIO_INSTALL_DIR", "").strip()
        or os.environ.get("LORA_STUDIO_DIST", "").strip()
    ):
        return "headless"
    return "desktop"


def clean_opt_str(value: Any, max_len: int) -> str | None:
    if not isinstance(value, str):
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    return cleaned[:max_len]


def clean_version(value: Any) -> str | None:
    cleaned = clean_opt_str(value, 40)
    if cleaned and VERSION_RE.match(cleaned):
        return cleaned
    return None


def normalize_cpu_arch(raw_machine: Any) -> CpuArchV1:
    val = str(raw_machine or "").strip().lower()
    if val in {"x86_64", "amd64", "x64"}:
        return "x86_64"
    if val in {"arm64", "aarch64"}:
        return "arm64"
    return "other"


def normalize_os_family(os_name: str | None, *, is_wsl: bool = False) -> OsFamilyV1:
    lower = (os_name or platform.system()).strip().lower()
    if lower.startswith("win"):
        return "windows"
    if lower.startswith("darwin") or lower.startswith("mac"):
        return "macos"
    return "wsl2" if is_wsl else "linux"


def extract_python_minor(raw_version: Any) -> str | None:
    if not isinstance(raw_version, str):
        return None
    match = PYTHON_MINOR_RE.match(raw_version.strip())
    return match.group(1) if match else None


def positive_bounded_int(value: Any, maximum: int) -> int | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        parsed = int(value)
    except TypeError, ValueError:
        return None
    if parsed <= 0 or parsed > maximum:
        return None
    return parsed


def normalize_gpu_vendor(raw_vendor: Any) -> GpuVendorV1:
    cleaned = str(raw_vendor or "cpu").strip().lower()
    if cleaned == "nvidia":
        return "nvidia"
    if cleaned == "amd":
        return "amd"
    if cleaned == "apple":
        return "apple"
    if cleaned == "intel":
        return "intel"
    return "cpu"


def map_hardware_failure_code(diag_code: str) -> FailureCodeV1:
    if diag_code == "cuda_oom":
        return "cuda_oom"
    if diag_code == "system_ram_oom":
        return "system_ram_oom"
    if diag_code == "missing_cuda":
        return "missing_cuda"
    if diag_code == "missing_dependency":
        return "missing_dependency"
    return "unknown"


def normalize_hardware_snapshot(
    gpus: list[dict[str, Any]],
    *,
    ram_total_mb: int,
    raw_torch: Any,
    cpu_arch: CpuArchV1,
) -> NormalizedHardwareSnapshot:
    """Normalize primary GPU, system RAM, driver, and PyTorch version fields for reporting."""
    if gpus:
        primary = gpus[0]
        gpu_vendor = normalize_gpu_vendor(primary.get("vendor"))
        gpu_name_raw = clean_opt_str(primary.get("name"), 160) or "Unknown GPU"
        gpu_count = max(1, min(16, len(gpus)))
        vram_total_mb = max(0, min(2_097_152, int(primary.get("vram_total_mb") or 0)))
        gpu_arch = clean_opt_str(primary.get("architecture"), 64)
        compute_capability = clean_opt_str(primary.get("compute_capability"), 16)
        if gpu_vendor == "nvidia" and gpu_arch is None and compute_capability is not None:
            gpu_arch = infer_nvidia_architecture(compute_capability)
        supports_bf16 = bool(primary.get("supports_bf16"))
        supports_fp8 = bool(primary.get("supports_fp8"))
        cuda_version = clean_opt_str(primary.get("cuda_version"), 32)
        rocm_version = clean_opt_str(primary.get("rocm_version"), 32)
        driver_version = clean_opt_str(primary.get("driver_version"), 48)
    else:
        gpu_vendor = "cpu"
        gpu_name_raw = "CPU"
        gpu_count = 1
        vram_total_mb = 0
        gpu_arch = None
        compute_capability = None
        supports_bf16 = False
        supports_fp8 = False
        cuda_version = None
        rocm_version = None
        driver_version = None

    ram_total_gb = max(1, min(4096, int(round(ram_total_mb / 1024.0))))
    torch_version = clean_opt_str(raw_torch, 48)
    if torch_version and torch_version.lower() == "installed":
        torch_version = None

    hardware = HardwareReportHardware(
        gpu_vendor=gpu_vendor,
        gpu_name_raw=gpu_name_raw,
        gpu_count=gpu_count,
        vram_total_mb=vram_total_mb,
        gpu_arch=gpu_arch,
        compute_capability=compute_capability,
        supports_bf16=supports_bf16,
        supports_fp8=supports_fp8,
        ram_total_gb=ram_total_gb,
        cpu_arch=cpu_arch,
    )
    return NormalizedHardwareSnapshot(
        hardware=hardware,
        cuda_version=cuda_version,
        rocm_version=rocm_version,
        driver_version=driver_version,
        torch_version=torch_version,
    )


__all__ = [
    "ARCH_RE",
    "COMMON_NON_HARDWARE_FAILURE_REASONS",
    "MAX_REPORT_BYTES",
    "MODEL_ID_RE",
    "PYTHON_MINOR_RE",
    "VERSION_RE",
    "NormalizedHardwareSnapshot",
    "clean_opt_str",
    "clean_version",
    "detect_run_mode",
    "extract_python_minor",
    "map_hardware_failure_code",
    "normalize_cpu_arch",
    "normalize_gpu_vendor",
    "normalize_hardware_snapshot",
    "normalize_os_family",
    "positive_bounded_int",
]
