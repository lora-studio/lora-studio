from __future__ import annotations

import os
import sys
from pathlib import Path

import psutil

PIN_LIMIT_ENV_VAR = "LORA_STUDIO_MAX_PINNED_RAM_MB"
_SHIM_DIR = Path(__file__).with_name("_win_shim").resolve()


def compute_windows_pin_budget_mb(total_ram_bytes: int) -> int:
    """Compute a conservative pinned host-RAM budget (in MiB) for Windows WDDM."""
    total_mb = total_ram_bytes // (1024 * 1024)
    fraction = 0.25 if total_mb <= 18 * 1024 else 0.35
    return max(512, int(total_mb * fraction))


def apply_windows_pin_memory_guard_env(
    env: dict[str, str],
    *,
    is_amd_rocm: bool = False,
    platform_name: str | None = None,
    total_ram_bytes: int | None = None,
) -> dict[str, str]:
    """Attach the Windows CUDA pin_memory budget shim to subprocess env when appropriate."""
    plat = platform_name or sys.platform
    if plat != "win32" or is_amd_rocm:
        return env

    raw_limit = env.get(PIN_LIMIT_ENV_VAR)
    if raw_limit is not None:
        try:
            if int(raw_limit.strip()) <= 0:
                return env
        except ValueError:
            return env
    else:
        ram_bytes = (
            total_ram_bytes if total_ram_bytes is not None else psutil.virtual_memory().total
        )
        env[PIN_LIMIT_ENV_VAR] = str(compute_windows_pin_budget_mb(ram_bytes))

    shim_str = str(_SHIM_DIR)
    existing_pp = env.get("PYTHONPATH", "")
    if existing_pp:
        parts = existing_pp.split(os.pathsep)
        if shim_str not in parts:
            env["PYTHONPATH"] = f"{shim_str}{os.pathsep}{existing_pp}"
    else:
        env["PYTHONPATH"] = shim_str
    return env
