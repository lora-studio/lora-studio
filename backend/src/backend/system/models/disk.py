from __future__ import annotations

import os
import shutil
import threading
import time
from pathlib import Path
from typing import Literal

from backend.config import get_data_dir
from backend.db import get_conn
from backend.path_safety import resolve_local_user_path
from backend.system.models.settings import get_effective_hf_home
from backend.system.schemas import DiskUsageInfo, StorageBreakdownItem

_LOW_DISK_SPACE_BYTES = 10 * 1024**3
_CACHE_TTL_SECONDS = 30.0

_DATASETS_JOBS_ENTRIES: tuple[str, ...] = (
    "projects",
    "system/lora_studio.db",
    "system/lora_studio.db-wal",
    "system/lora_studio.db-shm",
)
_BACKEND_ENGINES_ENTRIES: tuple[str, ...] = (
    "system/.venv",
    "system/ml-venv",
    "system/engines",
    "system/catalog",
    "system/logs",
)
_CACHE_ENTRIES: tuple[str, ...] = ("system/cache",)

_VIDEO_KEYWORDS: tuple[str, ...] = (
    "wan2",
    "wan-",
    "ltx-video",
    "ltx2",
    "hunyuanvideo",
    "cogvideo",
    "mochi",
    "skyreels",
    "framepack",
)
_HELPER_KEYWORDS: tuple[str, ...] = (
    "wd-",
    "wd14",
    "florence",
    "joycaption",
    "qwen2-vl",
    "qwen2.5-vl",
    "qwen3-vl",
    "yolo",
    "realesrgan",
    "esrgan",
    "swinir",
    "spandrel",
    "upscal",
    "clip",
    "siglip",
    "tagger",
    "caption",
    "birefnet",
    "rmbg",
)
_IMAGE_KEYWORDS: tuple[str, ...] = (
    "flux",
    "sdxl",
    "stable-diffusion",
    "sd3",
    "z-image",
    "qwen-image",
    "chroma",
    "hidream",
    "lumina",
    "auraflow",
    "pixart",
    "kolors",
    "pony",
    "illustrious",
    "noobai",
)

_cache_lock = threading.Lock()
_breakdown_cache: dict[tuple[int, str, str], tuple[float, int, list[StorageBreakdownItem]]] = {}


def invalidate_disk_usage_cache() -> None:
    """Clear the cached per-drive storage breakdown."""
    with _cache_lock:
        _breakdown_cache.clear()


def _drive_label_for_path(probe: Path) -> str:
    if probe.drive:
        return probe.drive.upper()
    if probe.anchor:
        return probe.anchor
    return probe.name or str(probe)


def _volume_dev(path: Path) -> int | None:
    probe = path
    while not probe.exists() and probe.parent != probe:
        probe = probe.parent
    try:
        return os.stat(probe).st_dev
    except OSError:
        return None


def _is_skipped(target: Path, skip_paths: tuple[Path, ...]) -> bool:
    for skip in skip_paths:
        if target == skip:
            return True
        try:
            if target.is_relative_to(skip):
                return True
        except ValueError:
            continue
    return False


def _add_file_size(path: Path, seen_inodes: set[tuple[int, int]]) -> int:
    try:
        st = path.lstat()
    except OSError:
        return 0
    if st.st_ino != 0:
        key = (st.st_dev, st.st_ino)
        if key in seen_inodes:
            return 0
        seen_inodes.add(key)
    return int(st.st_size)


def _dir_size_bytes(
    root: Path,
    seen_inodes: set[tuple[int, int]],
    *,
    skip_paths: tuple[Path, ...] = (),
) -> int:
    """Iteratively sum regular file bytes under root, skipping symlinks and deduping hardlinks."""
    if not root.exists() or root.is_symlink():
        return 0
    if root.is_file():
        return _add_file_size(root, seen_inodes)

    total = 0
    stack: list[Path] = [root]
    while stack:
        current = stack.pop()
        if skip_paths and _is_skipped(current, skip_paths):
            continue
        try:
            with os.scandir(current) as it:
                for entry in it:
                    try:
                        if entry.is_symlink():
                            continue
                        if entry.is_dir(follow_symlinks=False):
                            stack.append(Path(entry.path))
                        elif entry.is_file(follow_symlinks=False):
                            st = entry.stat(follow_symlinks=False)
                            if st.st_ino != 0:
                                key = (st.st_dev, st.st_ino)
                                if key in seen_inodes:
                                    continue
                                seen_inodes.add(key)
                            total += int(st.st_size)
                    except OSError:
                        continue
        except OSError:
            continue
    return total


def _get_known_model_modalities() -> dict[str, str]:
    modalities: dict[str, str] = {}
    try:
        from backend.runners.catalog.registry import get_base_models

        for opt in get_base_models().values():
            if opt.hf_repo:
                modalities[opt.hf_repo.lower()] = opt.modality
    except Exception:
        return modalities
    return modalities


def _get_indexed_architectures() -> dict[str, str]:
    arches: dict[str, str] = {}
    try:
        with get_conn() as conn:
            rows = conn.execute(
                "SELECT hf_repo, architecture FROM indexed_models WHERE hf_repo IS NOT NULL"
            ).fetchall()
        for row in rows:
            repo = str(row["hf_repo"]).strip().lower()
            if repo:
                arches[repo] = str(row["architecture"]).strip().lower()
    except Exception:
        return arches
    return arches


def _classify_hf_repo_modality(
    repo_id: str,
    known_modalities: dict[str, str],
    indexed_arches: dict[str, str],
) -> Literal["image_models", "video_models", "helper_models"]:
    low = repo_id.lower()
    modality = known_modalities.get(low)
    if modality == "video":
        return "video_models"
    if modality == "image":
        return "image_models"

    arch = indexed_arches.get(low)
    if arch == "wan":
        return "video_models"
    if arch in {"flux", "sdxl", "sd35", "sd15", "qwen"}:
        return "image_models"
    if arch == "vlm":
        return "helper_models"

    if any(kw in low for kw in _VIDEO_KEYWORDS):
        return "video_models"
    if any(kw in low for kw in _HELPER_KEYWORDS):
        return "helper_models"
    if any(kw in low for kw in _IMAGE_KEYWORDS):
        return "image_models"
    return "helper_models"


def _scan_hf_cache_by_modality(
    hf_home: Path,
    seen_inodes: set[tuple[int, int]],
) -> tuple[int, int, int]:
    known_modalities = _get_known_model_modalities()
    indexed_arches = _get_indexed_architectures()

    image_bytes = 0
    video_bytes = 0
    helper_bytes = 0

    scan_roots: list[Path] = []
    hub_dir = hf_home / "hub"
    if hub_dir.is_dir():
        scan_roots.append(hub_dir)
    scan_roots.append(hf_home)

    scanned_dirs: list[Path] = []
    for root in scan_roots:
        try:
            with os.scandir(root) as it:
                for entry in it:
                    if not entry.name.startswith("models--"):
                        continue
                    try:
                        if entry.is_symlink() or not entry.is_dir(follow_symlinks=False):
                            continue
                    except OSError:
                        continue
                    repo_dir = Path(entry.path)
                    scanned_dirs.append(repo_dir)
                    repo_id = entry.name[len("models--") :].replace("--", "/", 1)
                    size = _dir_size_bytes(repo_dir, seen_inodes)
                    bucket = _classify_hf_repo_modality(repo_id, known_modalities, indexed_arches)
                    if bucket == "video_models":
                        video_bytes += size
                    elif bucket == "image_models":
                        image_bytes += size
                    else:
                        helper_bytes += size
        except OSError:
            continue

    # Capture any remaining non-model cache files (e.g. direct downloads) into helper_bytes
    skip_paths = tuple(p.resolve() for p in scanned_dirs)
    helper_bytes += _dir_size_bytes(hf_home, seen_inodes, skip_paths=skip_paths)

    return image_bytes, video_bytes, helper_bytes


def _sum_entries(
    base_dir: Path,
    entries: tuple[str, ...],
    seen_inodes: set[tuple[int, int]],
    *,
    skip_paths: tuple[Path, ...] = (),
) -> int:
    total = 0
    for name in entries:
        target = base_dir / name
        if not target.exists() or target.is_symlink():
            continue
        if skip_paths and _is_skipped(target.resolve(), skip_paths):
            continue
        total += _dir_size_bytes(target, seen_inodes, skip_paths=skip_paths)
    return total


def _compute_drive_breakdown(target_dev: int) -> tuple[int, list[StorageBreakdownItem]]:
    hf_home = Path(get_effective_hf_home()).resolve()
    data_dir = get_data_dir().resolve()
    cache_key = (target_dev, str(data_dir), str(hf_home))

    now = time.monotonic()
    with _cache_lock:
        cached = _breakdown_cache.get(cache_key)
        if cached is not None and (now - cached[0]) < _CACHE_TTL_SECONDS:
            return cached[1], list(cached[2])

    seen_inodes: set[tuple[int, int]] = set()
    image_bytes = 0
    video_bytes = 0
    helper_bytes = 0
    datasets_jobs_bytes = 0
    backend_engines_bytes = 0
    caches_bytes = 0

    hf_on_drive = _volume_dev(hf_home) == target_dev and hf_home.is_dir()
    if hf_on_drive:
        image_bytes, video_bytes, helper_bytes = _scan_hf_cache_by_modality(hf_home, seen_inodes)

    skip_hf = (hf_home,) if hf_on_drive else ()
    if _volume_dev(data_dir) == target_dev and data_dir.is_dir():
        datasets_jobs_bytes = _sum_entries(
            data_dir, _DATASETS_JOBS_ENTRIES, seen_inodes, skip_paths=skip_hf
        )
        backend_engines_bytes = _sum_entries(
            data_dir, _BACKEND_ENGINES_ENTRIES, seen_inodes, skip_paths=skip_hf
        )
        caches_bytes = _sum_entries(data_dir, _CACHE_ENTRIES, seen_inodes, skip_paths=skip_hf)

    raw_items: tuple[tuple[StorageCategoryIdType, str, int], ...] = (
        ("image_models", "Image Models", image_bytes),
        ("video_models", "Video Models", video_bytes),
        ("helper_models", "VLM & Tools", helper_bytes),
        ("datasets_and_jobs", "Datasets & Runs", datasets_jobs_bytes),
        ("backend_and_engines", "Backend & Engines", backend_engines_bytes),
        ("caches", "Caches", caches_bytes),
    )
    items = [
        StorageBreakdownItem(category=cat, label=label, bytes=size, is_app=True)
        for cat, label, size in raw_items
        if size > 0
    ]
    lora_studio_bytes = sum(item.bytes for item in items)

    with _cache_lock:
        _breakdown_cache[cache_key] = (now, lora_studio_bytes, items)

    return lora_studio_bytes, list(items)


StorageCategoryIdType = Literal[
    "image_models",
    "video_models",
    "helper_models",
    "datasets_and_jobs",
    "backend_and_engines",
    "caches",
]


def probe_disk_usage(raw_path: str) -> DiskUsageInfo:
    """Inspect free/total disk space and categorized LoRA Studio usage for a local path."""
    resolved = resolve_local_user_path(raw_path)
    probe = resolved
    while not probe.exists() and probe.parent != probe:
        probe = probe.parent

    try:
        usage = shutil.disk_usage(probe)
    except OSError as exc:
        raise ValueError(f"Unable to inspect disk space for {resolved}: {exc}") from exc

    total_bytes = int(usage.total)
    used_bytes = int(usage.used)
    free_bytes = int(usage.free)
    percent_used = round((used_bytes / total_bytes) * 100.0, 1) if total_bytes > 0 else 0.0

    target_dev = _volume_dev(probe)
    lora_studio_bytes = 0
    breakdown: list[StorageBreakdownItem] = []
    if target_dev is not None:
        lora_studio_bytes, breakdown = _compute_drive_breakdown(target_dev)

    lora_studio_bytes = min(lora_studio_bytes, used_bytes)
    other_bytes = max(0, used_bytes - lora_studio_bytes)
    if other_bytes > 0:
        breakdown.append(
            StorageBreakdownItem(
                category="other",
                label="Other Files",
                bytes=other_bytes,
                is_app=False,
            )
        )

    return DiskUsageInfo(
        path=str(resolved),
        probe_path=str(probe),
        drive_label=_drive_label_for_path(probe),
        total_bytes=total_bytes,
        used_bytes=used_bytes,
        free_bytes=free_bytes,
        percent_used=percent_used,
        low_space=free_bytes < _LOW_DISK_SPACE_BYTES,
        lora_studio_bytes=lora_studio_bytes,
        breakdown=breakdown,
    )


def get_disk_usage_safe(raw_path: str | Path) -> DiskUsageInfo | None:
    """Return disk usage for a path, or None if the drive is unavailable."""
    try:
        return probe_disk_usage(str(raw_path))
    except ValueError, OSError:
        return None
