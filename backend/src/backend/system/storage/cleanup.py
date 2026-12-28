from __future__ import annotations

import os
import shutil
from pathlib import Path

from backend.config import (
    get_data_dir,
    get_jobs_dir,
    get_pip_cache_dir,
    get_upscale_previews_dir,
    get_uv_cache_dir,
)
from backend.db import get_conn
from backend.runners.ai_toolkit.storage import _scan_checkpoints
from backend.system.models.disk import _dir_size_bytes, invalidate_disk_usage_cache
from backend.system.models.settings import get_effective_hf_home
from backend.system.storage.overview import (
    collect_hf_incomplete_files,
    collect_orphaned_job_dirs,
    get_cache_blocked_reasons,
)
from backend.system.storage.schemas import CacheCleanupTarget, StorageCleanupResult
from backend.system.tasks import collect_active_tasks

_ALL_CACHE_TARGETS: tuple[CacheCleanupTarget, ...] = (
    "uv_cache",
    "pip_cache",
    "upscale_previews",
    "hf_incomplete",
    "orphaned_jobs",
)


def _clear_directory_contents(target_dir: Path, containment_root: Path) -> tuple[int, int]:
    """Delete all direct children inside target_dir while keeping target_dir itself."""
    resolved_target = target_dir.resolve()
    resolved_root = containment_root.resolve()
    if resolved_target == resolved_root or not resolved_target.is_relative_to(resolved_root):
        return 0, 0
    if not resolved_target.is_dir() or target_dir.is_symlink():
        return 0, 0

    freed = 0
    count = 0
    seen_inodes: set[tuple[int, int]] = set()
    try:
        entries = list(os.scandir(resolved_target))
    except OSError:
        return 0, 0

    for entry in entries:
        try:
            if entry.is_symlink():
                continue
            child = Path(entry.path).resolve()
            if child == resolved_target or not child.is_relative_to(resolved_target):
                continue
            size = _dir_size_bytes(child, seen_inodes)
            if child.is_dir():
                shutil.rmtree(child)
            elif child.is_file():
                child.unlink()
            else:
                continue
            freed += size
            count += 1
        except OSError:
            continue
    return freed, count


def clean_storage_caches(
    targets: list[CacheCleanupTarget] | None = None,
) -> StorageCleanupResult:
    """Safely remove selected temporary/package caches, incomplete blobs, and orphaned job dirs."""
    selected: list[CacheCleanupTarget] = []
    for t in targets or list(_ALL_CACHE_TARGETS):
        if t not in selected:
            selected.append(t)

    data_dir = get_data_dir().resolve()
    hf_home = Path(get_effective_hf_home()).resolve()
    jobs_root = get_jobs_dir().resolve()
    active_tasks = collect_active_tasks().tasks
    blocked_map = get_cache_blocked_reasons(active_tasks)

    freed_bytes = 0
    deleted_count = 0
    deleted_items: list[str] = []
    skipped_items: list[str] = []

    dir_targets: dict[CacheCleanupTarget, Path] = {
        "uv_cache": get_uv_cache_dir(),
        "pip_cache": get_pip_cache_dir(),
        "upscale_previews": get_upscale_previews_dir(),
    }

    for target in selected:
        reason = blocked_map.get(target)
        if reason:
            skipped_items.append(f"{target}: {reason}")
            continue

        if target in dir_targets:
            t_freed, t_count = _clear_directory_contents(dir_targets[target], data_dir)
            if t_count > 0:
                freed_bytes += t_freed
                deleted_count += t_count
                deleted_items.append(target)
        elif target == "hf_incomplete":
            _, files = collect_hf_incomplete_files(hf_home)
            t_count = 0
            for path in files:
                try:
                    if path.is_symlink():
                        continue
                    resolved = path.resolve()
                    if not resolved.is_relative_to(hf_home) or not resolved.is_file():
                        continue
                    size = resolved.stat().st_size
                    resolved.unlink()
                    freed_bytes += size
                    t_count += 1
                except OSError:
                    continue
            if t_count > 0:
                deleted_count += t_count
                deleted_items.append(target)
        elif target == "orphaned_jobs":
            _, orphans = collect_orphaned_job_dirs()
            t_count = 0
            seen_inodes: set[tuple[int, int]] = set()
            for orphan in orphans:
                try:
                    resolved = orphan.resolve()
                    if resolved == jobs_root or not resolved.is_relative_to(jobs_root):
                        continue
                    size = _dir_size_bytes(resolved, seen_inodes)
                    shutil.rmtree(resolved)
                    freed_bytes += size
                    t_count += 1
                except OSError:
                    continue
            if t_count > 0:
                deleted_count += t_count
                deleted_items.append(target)

    if deleted_count > 0:
        invalidate_disk_usage_cache()

    return StorageCleanupResult(
        freed_bytes=freed_bytes,
        deleted_count=deleted_count,
        deleted_items=deleted_items,
        skipped_items=skipped_items,
    )


def _find_checkpoint_file(work_dir: Path, filename: str) -> Path | None:
    scan_root = (work_dir / "output") if (work_dir / "output").is_dir() else work_dir
    for path in scan_root.rglob("*.safetensors"):
        if path.name != filename or path.is_symlink() or not path.is_file():
            continue
        try:
            resolved = path.resolve()
            if not resolved.is_relative_to(work_dir):
                continue
            rel_parts = resolved.relative_to(work_dir).parts
            if any(part in ("dataset", "comparisons") for part in rel_parts):
                continue
            return resolved
        except OSError, ValueError:
            continue
    return None


def clean_job_artifacts(
    *,
    include_dataset_exports: bool = False,
    include_intermediate_checkpoints: bool = False,
    job_ids: list[str] | None = None,
) -> StorageCleanupResult:
    """Clean exported dataset copies and/or intermediate checkpoints for completed jobs."""
    if not include_dataset_exports and not include_intermediate_checkpoints:
        return StorageCleanupResult()

    jobs_root = get_jobs_dir().resolve()
    active_job_ids = {
        t.id for t in collect_active_tasks().tasks if t.kind in ("training", "comparison")
    }
    requested_ids = {jid.strip() for jid in job_ids if jid.strip()} if job_ids else None

    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT id, status, work_dir, output_path, total_steps
            FROM training_jobs
            WHERE status = 'completed'
            """
        ).fetchall()

    freed_bytes = 0
    deleted_count = 0
    deleted_items: list[str] = []
    skipped_items: list[str] = []

    for row in rows:
        job_id = str(row["id"])
        if requested_ids is not None and job_id not in requested_ids:
            continue
        if job_id in active_job_ids:
            skipped_items.append(f"{job_id}: currently active")
            continue

        raw_wd = str(row["work_dir"] or "").strip()
        if not raw_wd:
            continue
        try:
            work_dir = Path(raw_wd).resolve()
        except OSError:
            continue
        if work_dir == jobs_root or not work_dir.is_relative_to(jobs_root) or not work_dir.is_dir():
            continue

        if include_dataset_exports:
            dataset_dir = work_dir / "dataset"
            if dataset_dir.is_dir() and not dataset_dir.is_symlink():
                try:
                    resolved_ds = dataset_dir.resolve()
                    if resolved_ds.is_relative_to(work_dir) and resolved_ds != work_dir:
                        seen_inodes: set[tuple[int, int]] = set()
                        size = _dir_size_bytes(resolved_ds, seen_inodes)
                        shutil.rmtree(resolved_ds)
                        freed_bytes += size
                        deleted_count += 1
                        deleted_items.append(f"{job_id}:dataset")
                except OSError as exc:
                    skipped_items.append(f"{job_id}:dataset ({exc})")

        if include_intermediate_checkpoints:
            output_path_resolved: Path | None = None
            if row["output_path"]:
                try:
                    cand = Path(str(row["output_path"])).resolve()
                    if cand.is_file():
                        output_path_resolved = cand
                except OSError:
                    pass

            checkpoints = _scan_checkpoints(
                job_id,
                work_dir,
                total_steps=int(row["total_steps"] or 0),
                is_completed=True,
            )
            if len(checkpoints) <= 1:
                continue

            protected = [
                cp
                for cp in checkpoints
                if cp.is_final
                or (output_path_resolved is not None and cp.filename == output_path_resolved.name)
            ]
            if not protected:
                skipped_items.append(f"{job_id}: no protected final checkpoint found")
                continue

            protected_names = {cp.filename for cp in protected}
            for cp in checkpoints:
                if cp.filename in protected_names:
                    continue
                target_file = _find_checkpoint_file(work_dir, cp.filename)
                if target_file is None:
                    continue
                try:
                    size = target_file.stat().st_size
                    target_file.unlink()
                    freed_bytes += size
                    deleted_count += 1
                    deleted_items.append(f"{job_id}:{cp.filename}")
                except OSError as exc:
                    skipped_items.append(f"{job_id}:{cp.filename} ({exc})")

    if deleted_count > 0:
        invalidate_disk_usage_cache()

    return StorageCleanupResult(
        freed_bytes=freed_bytes,
        deleted_count=deleted_count,
        deleted_items=deleted_items,
        skipped_items=skipped_items,
    )
