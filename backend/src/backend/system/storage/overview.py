from __future__ import annotations

import contextlib
import os
from pathlib import Path

from backend.config import (
    get_data_dir,
    get_jobs_dir,
    get_pip_cache_dir,
    get_thumbs_dir,
    get_uploads_dir,
    get_upscale_previews_dir,
    get_uv_cache_dir,
)
from backend.db import get_conn
from backend.path_safety import safe_subpath
from backend.runners.ai_toolkit.storage import _scan_checkpoints
from backend.system.models.disk import (
    _BACKEND_ENGINES_ENTRIES,
    _dir_size_bytes,
    _sum_entries,
    _volume_dev,
    probe_disk_usage,
)
from backend.system.models.settings import get_effective_hf_home
from backend.system.schemas import ActiveTaskInfo, DiskUsageInfo
from backend.system.storage.hf_cache import (
    _incomplete_blobs_info,
    iter_managed_hf_repo_dirs,
    scan_managed_hf_models,
)
from backend.system.storage.schemas import (
    CacheCleanupTarget,
    CleanableCacheItem,
    CleanableJobArtifactItem,
    StorageOverviewResponse,
    StorageOverviewSummary,
)
from backend.system.tasks import collect_active_tasks


def _dir_entries_stats(root: Path) -> tuple[int, int]:
    """Return (total_bytes, direct_entry_count) for children inside root."""
    if not root.is_dir() or root.is_symlink():
        return 0, 0
    seen_inodes: set[tuple[int, int]] = set()
    total_bytes = 0
    count = 0
    try:
        with os.scandir(root) as it:
            for entry in it:
                try:
                    if entry.is_symlink():
                        continue
                    total_bytes += _dir_size_bytes(Path(entry.path), seen_inodes)
                    count += 1
                except OSError:
                    continue
    except OSError:
        return 0, 0
    return total_bytes, count


def collect_hf_incomplete_files(hf_home: Path) -> tuple[int, list[Path]]:
    total = 0
    files: list[Path] = []
    for _, repo_dir in iter_managed_hf_repo_dirs(hf_home):
        repo_bytes, repo_files = _incomplete_blobs_info(repo_dir)
        total += repo_bytes
        files.extend(repo_files)
    return total, files


def collect_orphaned_job_dirs() -> tuple[int, list[Path]]:
    """Return (total_bytes, orphaned_dirs) inside get_jobs_dir() with no DB or active reference."""
    jobs_root = get_jobs_dir().resolve()
    if not jobs_root.is_dir():
        return 0, []

    referenced_dirs: set[Path] = set()
    referenced_names: set[str] = set()
    with get_conn() as conn:
        rows = conn.execute("SELECT id, work_dir FROM training_jobs").fetchall()
    for row in rows:
        referenced_names.add(str(row["id"]))
        raw_work_dir = str(row["work_dir"] or "").strip()
        if raw_work_dir:
            try:
                resolved_wd = Path(raw_work_dir).resolve()
                referenced_dirs.add(resolved_wd)
                referenced_names.add(resolved_wd.name)
            except OSError:
                continue

    for task in collect_active_tasks().tasks:
        if task.kind in ("training", "comparison"):
            referenced_names.add(task.id)

    total_bytes = 0
    orphans: list[Path] = []
    seen_inodes: set[tuple[int, int]] = set()
    try:
        with os.scandir(jobs_root) as it:
            for entry in it:
                try:
                    if entry.is_symlink() or not entry.is_dir(follow_symlinks=False):
                        continue
                    candidate = Path(entry.path).resolve()
                except OSError:
                    continue
                if candidate == jobs_root or not candidate.is_relative_to(jobs_root):
                    continue
                if candidate in referenced_dirs or candidate.name in referenced_names:
                    continue
                orphans.append(candidate)
                total_bytes += _dir_size_bytes(candidate, seen_inodes)
    except OSError:
        return 0, []
    return total_bytes, orphans


def get_cache_blocked_reasons(tasks: list[ActiveTaskInfo]) -> dict[CacheCleanupTarget, str | None]:
    has_installer = any(t.kind in ("runtime_install", "engine_install") for t in tasks)
    has_upscale_preview = any(t.kind == "upscale" and t.id.startswith("preview:") for t in tasks)
    has_model_task = any(
        t.kind in ("training", "comparison", "autotag", "autocrop", "upscale", "video_caption")
        for t in tasks
    )
    return {
        "uv_cache": "Blocked while a runtime or engine installation is running."
        if has_installer
        else None,
        "pip_cache": "Blocked while a runtime or engine installation is running."
        if has_installer
        else None,
        "upscale_previews": "Blocked while an upscale preview is running."
        if has_upscale_preview
        else None,
        "hf_incomplete": "Blocked while a training or ML worker task is active."
        if has_model_task
        else None,
        "orphaned_jobs": None,
    }


def collect_cleanable_jobs(active_job_ids: set[str]) -> list[CleanableJobArtifactItem]:
    """Inspect completed jobs for cleanable dataset exports and intermediate checkpoints."""
    jobs_root = get_jobs_dir().resolve()
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT j.id, j.name, j.base_model, j.work_dir, j.output_path,
                   j.total_steps, j.finished_at, d.name AS dataset_name
            FROM training_jobs j
            INNER JOIN datasets d ON d.id = j.dataset_id
            WHERE j.status = 'completed' AND d.deleted_at IS NULL
            ORDER BY COALESCE(j.finished_at, j.created_at) DESC
            """
        ).fetchall()

    items: list[CleanableJobArtifactItem] = []
    for row in rows:
        job_id = str(row["id"])
        if job_id in active_job_ids:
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

        export_bytes = 0
        dataset_dir = work_dir / "dataset"
        if dataset_dir.is_dir() and not dataset_dir.is_symlink():
            seen_inodes: set[tuple[int, int]] = set()
            export_bytes = _dir_size_bytes(dataset_dir, seen_inodes)

        output_path_resolved: Path | None = None
        if row["output_path"]:
            try:
                candidate = Path(str(row["output_path"])).resolve()
                if candidate.is_file():
                    output_path_resolved = candidate
            except OSError:
                pass

        checkpoints = _scan_checkpoints(
            job_id,
            work_dir,
            total_steps=int(row["total_steps"] or 0),
            is_completed=True,
        )
        intermediate_bytes = 0
        intermediate_count = 0
        if len(checkpoints) > 1:
            protected_count = 0
            candidates: list[int] = []
            for cp in checkpoints:
                is_protected = cp.is_final
                if not is_protected and output_path_resolved is not None:
                    is_protected = cp.filename == output_path_resolved.name
                if is_protected:
                    protected_count += 1
                else:
                    candidates.append(cp.size_bytes)
            if protected_count >= 1:
                intermediate_count = len(candidates)
                intermediate_bytes = sum(candidates)

        if export_bytes > 0 or intermediate_bytes > 0:
            items.append(
                CleanableJobArtifactItem(
                    job_id=job_id,
                    job_name=str(row["name"]),
                    dataset_name=str(row["dataset_name"]),
                    base_model=str(row["base_model"]),
                    finished_at=str(row["finished_at"]) if row["finished_at"] else None,
                    export_bytes=export_bytes,
                    intermediate_checkpoint_bytes=intermediate_bytes,
                    intermediate_checkpoint_count=intermediate_count,
                )
            )
    return items


def _compute_active_projects_storage() -> tuple[int, int]:
    uploads_dir = get_uploads_dir()
    thumbs_dir = get_thumbs_dir()
    jobs_root = get_jobs_dir().resolve()
    with get_conn() as conn:
        ds_rows = conn.execute("SELECT id FROM datasets WHERE deleted_at IS NULL").fetchall()
        job_rows = conn.execute(
            """
            SELECT j.work_dir
            FROM training_jobs j
            INNER JOIN datasets d ON d.id = j.dataset_id
            WHERE d.deleted_at IS NULL
            """
        ).fetchall()

    seen_inodes: set[tuple[int, int]] = set()
    total = 0
    for row in ds_rows:
        ds_id = str(row["id"])
        for base in (uploads_dir, thumbs_dir):
            try:
                target = safe_subpath(base, ds_id)
                total += _dir_size_bytes(target, seen_inodes)
            except ValueError:
                continue
    for row in job_rows:
        raw_wd = str(row["work_dir"] or "").strip()
        if not raw_wd:
            continue
        try:
            wd = Path(raw_wd).resolve()
            if wd != jobs_root and wd.is_relative_to(jobs_root):
                total += _dir_size_bytes(wd, seen_inodes)
        except OSError:
            continue
    return total, len(ds_rows)


def get_storage_overview() -> StorageOverviewResponse:
    """Compute a complete overview of disk usage, cached HF models, and reclaimable space."""
    from backend.dataset.service.trash import list_trashed_datasets

    data_dir = get_data_dir().resolve()
    hf_home = Path(get_effective_hf_home()).resolve()

    drives: list[DiskUsageInfo] = []
    with contextlib.suppress(ValueError, OSError):
        drives.append(probe_disk_usage(str(data_dir)))
    if _volume_dev(hf_home) != _volume_dev(data_dir):
        with contextlib.suppress(ValueError, OSError):
            drives.append(probe_disk_usage(str(hf_home)))

    cached_models = scan_managed_hf_models()
    active_tasks = collect_active_tasks().tasks
    active_job_ids = {t.id for t in active_tasks if t.kind in ("training", "comparison")}
    blocked_map = get_cache_blocked_reasons(active_tasks)

    uv_bytes, uv_count = _dir_entries_stats(get_uv_cache_dir())
    pip_bytes, pip_count = _dir_entries_stats(get_pip_cache_dir())
    prev_bytes, prev_count = _dir_entries_stats(get_upscale_previews_dir())
    inc_bytes, inc_files = collect_hf_incomplete_files(hf_home)
    orphan_bytes, orphan_dirs = collect_orphaned_job_dirs()

    cleanable_caches = [
        CleanableCacheItem(
            id="uv_cache",
            label="uv Package Cache",
            description="Downloaded Python wheels cached during backend and runtime installs.",
            bytes=uv_bytes,
            item_count=uv_count,
            blocked_reason=blocked_map["uv_cache"],
        ),
        CleanableCacheItem(
            id="pip_cache",
            label="pip Package Cache",
            description="Fallback pip wheel cache inside the managed Data Directory.",
            bytes=pip_bytes,
            item_count=pip_count,
            blocked_reason=blocked_map["pip_cache"],
        ),
        CleanableCacheItem(
            id="upscale_previews",
            label="Upscale Previews",
            description="Temporary side-by-side preview renders generated in Dataset Editor.",
            bytes=prev_bytes,
            item_count=prev_count,
            blocked_reason=blocked_map["upscale_previews"],
        ),
        CleanableCacheItem(
            id="hf_incomplete",
            label="Incomplete HF Downloads",
            description="Partial *.incomplete weight blobs left by interrupted downloads.",
            bytes=inc_bytes,
            item_count=len(inc_files),
            blocked_reason=blocked_map["hf_incomplete"],
        ),
        CleanableCacheItem(
            id="orphaned_jobs",
            label="Orphaned Job Folders",
            description="Unreferenced folders in jobs/ not linked to any database run.",
            bytes=orphan_bytes,
            item_count=len(orphan_dirs),
            blocked_reason=blocked_map["orphaned_jobs"],
        ),
    ]

    cleanable_jobs = collect_cleanable_jobs(active_job_ids)
    trash_resp = list_trashed_datasets()
    active_projects_bytes, active_projects_count = _compute_active_projects_storage()

    engine_inodes: set[tuple[int, int]] = set()
    engines_bytes = _sum_entries(data_dir, _BACKEND_ENGINES_ENTRIES, engine_inodes)

    models_cache_bytes = sum(m.size_bytes for m in cached_models)
    reclaimable_caches_bytes = sum(c.bytes for c in cleanable_caches)
    reclaimable_exports_bytes = sum(j.export_bytes for j in cleanable_jobs)
    reclaimable_exports_count = sum(1 for j in cleanable_jobs if j.export_bytes > 0)
    reclaimable_ckpt_bytes = sum(j.intermediate_checkpoint_bytes for j in cleanable_jobs)
    reclaimable_ckpt_count = sum(j.intermediate_checkpoint_count for j in cleanable_jobs)

    total_reclaimable = (
        reclaimable_caches_bytes
        + reclaimable_exports_bytes
        + reclaimable_ckpt_bytes
        + trash_resp.total_size_bytes
    )

    summary = StorageOverviewSummary(
        models_cache_bytes=models_cache_bytes,
        models_count=len(cached_models),
        projects_active_bytes=active_projects_bytes,
        projects_active_count=active_projects_count,
        projects_trash_bytes=trash_resp.total_size_bytes,
        projects_trash_count=trash_resp.total_count,
        engines_runtimes_bytes=engines_bytes,
        reclaimable_caches_bytes=reclaimable_caches_bytes,
        reclaimable_job_exports_bytes=reclaimable_exports_bytes,
        reclaimable_job_exports_count=reclaimable_exports_count,
        reclaimable_intermediate_checkpoints_bytes=reclaimable_ckpt_bytes,
        reclaimable_intermediate_checkpoints_count=reclaimable_ckpt_count,
        total_reclaimable_bytes=total_reclaimable,
    )

    return StorageOverviewResponse(
        data_dir=str(data_dir),
        effective_hf_home=str(hf_home),
        drives=drives,
        summary=summary,
        cleanable_caches=cleanable_caches,
        cleanable_jobs=cleanable_jobs,
        cached_models=cached_models,
    )
