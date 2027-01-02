from __future__ import annotations

import contextlib
import os
import shutil
import subprocess
import sys
from collections.abc import Mapping
from pathlib import Path

_RDNA2_GFX_OVERRIDE_ARCHES = frozenset({"gfx1031", "gfx1032", "gfx1034", "gfx1035", "gfx1036"})


def is_wsl_environment(
    *,
    platform_name: str | None = None,
    env: Mapping[str, str] | None = None,
    proc_version_path: Path = Path("/proc/version"),
    dxg_path: Path = Path("/dev/dxg"),
) -> bool:
    """Return True when running inside Windows Subsystem for Linux (WSL/WSL2)."""
    if not (platform_name or sys.platform).lower().startswith("linux"):
        return False
    cur_env = os.environ if env is None else env
    if cur_env.get("WSL_DISTRO_NAME", "").strip() or cur_env.get("WSL_INTEROP", "").strip():
        return True
    if dxg_path.exists():
        return True
    with contextlib.suppress(OSError):
        if "microsoft" in proc_version_path.read_text(encoding="utf-8", errors="ignore").lower():
            return True
    return False


def resolve_rocm_tool(tool_name: str) -> str | None:
    """Locate a ROCm CLI binary on PATH or under ``$ROCM_PATH/bin`` / ``/opt/rocm/bin``."""
    found = shutil.which(tool_name)
    if found:
        return found
    if sys.platform.startswith("linux"):
        for base in (Path(os.environ.get("ROCM_PATH", "/opt/rocm")), Path("/opt/rocm")):
            candidate = base / "bin" / tool_name
            if candidate.is_file():
                return str(candidate)
    return None


def run_text_cli(args: list[str], timeout: float = 3.0) -> str | None:
    """Run a short-lived CLI tool and return stdout on exit code 0."""
    creationflags = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0
    try:
        proc = subprocess.run(
            args,
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout,
            creationflags=creationflags,
            check=False,
        )
    except OSError, subprocess.SubprocessError:
        return None
    if proc.returncode != 0 or not proc.stdout.strip():
        return None
    return proc.stdout


def resolve_linux_rocm_gfx_override(gpu_architecture: str | None) -> str | None:
    """Return HSA_OVERRIDE_GFX_VERSION for RDNA 2 sub-architectures on native Linux."""
    if not gpu_architecture:
        return None
    norm = gpu_architecture.strip().lower()
    return "10.3.0" if norm in _RDNA2_GFX_OVERRIDE_ARCHES else None


def apply_rocm_runtime_env(
    env: dict[str, str],
    *,
    is_amd_rocm: bool,
    gpu_architecture: str | None = None,
    platform_name: str | None = None,
    is_wsl: bool | None = None,
) -> dict[str, str]:
    """Set safe AMD ROCm defaults for PyTorch without overriding explicit user env."""
    if not is_amd_rocm:
        return env
    env.setdefault("TORCH_ROCM_AOTRITON_ENABLE_EXPERIMENTAL", "1")
    plat = (platform_name if platform_name is not None else sys.platform).lower()
    if plat.startswith("linux") and gpu_architecture:
        wsl = is_wsl_environment() if is_wsl is None else is_wsl
        if not wsl:
            override = resolve_linux_rocm_gfx_override(gpu_architecture)
            if override:
                env.setdefault("HSA_OVERRIDE_GFX_VERSION", override)
    return env


__all__ = [
    "apply_rocm_runtime_env",
    "is_wsl_environment",
    "resolve_linux_rocm_gfx_override",
    "resolve_rocm_tool",
    "run_text_cli",
]
