from __future__ import annotations

import shutil
from pathlib import Path

from backend.path_safety import resolve_local_user_path
from backend.system.schemas import DiskUsageInfo

_LOW_DISK_SPACE_BYTES = 10 * 1024**3


def probe_disk_usage(raw_path: str) -> DiskUsageInfo:
    """Inspect free and total disk space for a validated local filesystem path."""
    resolved = resolve_local_user_path(raw_path)
    probe = resolved
    while not probe.exists() and probe.parent != probe:
        probe = probe.parent

    try:
        usage = shutil.disk_usage(probe)
    except OSError as exc:
        raise ValueError(f"Unable to inspect disk space for {resolved}: {exc}") from exc

    percent_used = round((usage.used / usage.total) * 100.0, 1) if usage.total > 0 else 0.0
    return DiskUsageInfo(
        path=str(resolved),
        probe_path=str(probe),
        total_bytes=int(usage.total),
        used_bytes=int(usage.used),
        free_bytes=int(usage.free),
        percent_used=percent_used,
        low_space=usage.free < _LOW_DISK_SPACE_BYTES,
    )


def get_disk_usage_safe(raw_path: str | Path) -> DiskUsageInfo | None:
    """Return disk usage for a path, or None if the drive is unavailable."""
    try:
        return probe_disk_usage(str(raw_path))
    except ValueError, OSError:
        return None
