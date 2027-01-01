from __future__ import annotations

import math
import shutil
from datetime import UTC, datetime, timedelta
from pathlib import Path

from backend.config import get_project_dir, get_projects_dir, is_managed_job_dir
from backend.dataset.schemas import (
    BatchDatasetFailure,
    BatchDatasetsActionResponse,
    DatasetSummary,
    TrashedDatasetSummary,
    TrashListResponse,
    TrashPurgeResponse,
)
from backend.dataset.service.common import (
    _BATCH_UNDO_LOCK,
    _BATCH_UNDO_STORE,
    DatasetBusyError,
)
from backend.dataset.service.datasets import _SUMMARY_SELECT_SQL, _row_to_summary, get_dataset
from backend.db import get_conn
from backend.system.models.disk import invalidate_disk_usage_cache
from backend.system.settings import get_trash_settings
from backend.utils import utc_now_iso

_ACTIVE_JOB_STATUSES = ("pending", "exporting", "running")


def _dir_tree_size_bytes(path: Path) -> int:
    if not path.exists():
        return 0
    if path.is_file():
        try:
            return path.stat().st_size
        except OSError:
            return 0
    total = 0
    for entry in path.rglob("*"):
        try:
            if entry.is_file() and not entry.is_symlink():
                total += entry.stat().st_size
        except OSError:
            continue
    return total


def _resolve_managed_job_dirs(work_dirs: list[str]) -> list[Path]:
    projects_root = get_projects_dir(create=False).resolve()
    resolved_dirs: list[Path] = []
    seen: set[Path] = set()
    for raw in work_dirs:
        cleaned = (raw or "").strip()
        if not cleaned:
            continue
        try:
            candidate = Path(cleaned).resolve()
        except OSError:
            continue
        if not candidate.is_relative_to(projects_root) or not is_managed_job_dir(candidate):
            continue
        if candidate in seen:
            continue
        seen.add(candidate)
        resolved_dirs.append(candidate)
    return resolved_dirs


def _resolve_managed_dataset_dirs(dataset_id: str, job_work_dirs: list[str]) -> list[Path]:
    dirs: list[Path] = []
    project_dir: Path | None = None
    try:
        project_dir = get_project_dir(dataset_id, create=False).resolve()
        dirs.append(project_dir)
    except ValueError:
        pass
    for job_dir in _resolve_managed_job_dirs(job_work_dirs):
        if project_dir is not None and job_dir.is_relative_to(project_dir):
            continue
        dirs.append(job_dir)
    return dirs


def _compute_dataset_managed_size_bytes(dataset_id: str, job_work_dirs: list[str]) -> int:
    return sum(
        _dir_tree_size_bytes(target)
        for target in _resolve_managed_dataset_dirs(dataset_id, job_work_dirs)
    )


def _parse_iso_utc(raw: str) -> datetime:
    parsed = datetime.fromisoformat(raw)
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=UTC)
    return parsed.astimezone(UTC)


def _compute_expiry(
    deleted_at_iso: str,
    retention_days: int,
    now: datetime,
) -> tuple[str | None, int | None]:
    if retention_days <= 0:
        return None, None
    try:
        deleted_dt = _parse_iso_utc(deleted_at_iso)
    except ValueError:
        return None, None
    expires_dt = deleted_dt + timedelta(days=retention_days)
    remaining_seconds = (expires_dt - now).total_seconds()
    days_remaining = 0 if remaining_seconds <= 0 else math.ceil(remaining_seconds / 86400)
    return expires_dt.isoformat(), days_remaining


def list_trashed_datasets() -> TrashListResponse:
    trash_enabled, retention_days = get_trash_settings()
    now = datetime.now(UTC)
    with get_conn() as conn:
        rows = conn.execute(
            f"{_SUMMARY_SELECT_SQL} WHERE d.deleted_at IS NOT NULL ORDER BY d.deleted_at DESC"
        ).fetchall()
        job_rows = conn.execute(
            """
            SELECT j.dataset_id, j.work_dir
            FROM training_jobs j
            INNER JOIN datasets d ON d.id = j.dataset_id
            WHERE d.deleted_at IS NOT NULL AND j.work_dir != ''
            """
        ).fetchall()

    work_dirs_by_ds: dict[str, list[str]] = {}
    for jr in job_rows:
        ds_id = str(jr["dataset_id"])
        work_dirs_by_ds.setdefault(ds_id, []).append(str(jr["work_dir"]))

    items: list[TrashedDatasetSummary] = []
    total_size = 0
    for row in rows:
        base = _row_to_summary(row)
        deleted_at = str(row["deleted_at"])
        expires_at, days_remaining = _compute_expiry(deleted_at, retention_days, now)
        size_bytes = _compute_dataset_managed_size_bytes(
            base.id,
            work_dirs_by_ds.get(base.id, []),
        )
        total_size += size_bytes
        items.append(
            TrashedDatasetSummary(
                **base.model_dump(),
                deleted_at=deleted_at,
                expires_at=expires_at,
                days_remaining=days_remaining,
                size_bytes=size_bytes,
            )
        )

    return TrashListResponse(
        items=items,
        total_count=len(items),
        total_size_bytes=total_size,
        trash_enabled=trash_enabled,
        retention_days=retention_days,
    )


def trash_dataset(dataset_id: str) -> bool:
    """Soft-delete a dataset by marking deleted_at while keeping files on disk."""
    with _BATCH_UNDO_LOCK:
        _BATCH_UNDO_STORE.pop(dataset_id, None)
    now = utc_now_iso()
    with get_conn(immediate=True) as conn:
        ds_row = conn.execute(
            "SELECT deleted_at FROM datasets WHERE id = ?",
            (dataset_id,),
        ).fetchone()
        if ds_row is None or ds_row["deleted_at"] is not None:
            return False
        active_job = conn.execute(
            "SELECT 1 FROM training_jobs WHERE dataset_id = ? AND status IN (?, ?, ?) LIMIT 1",
            (dataset_id, *_ACTIVE_JOB_STATUSES),
        ).fetchone()
        if active_job is not None:
            raise DatasetBusyError(
                "Cannot move project to Trash while a training run is active. Stop training first."
            )
        cursor = conn.execute(
            """
            UPDATE datasets
            SET deleted_at = ?, pinned = 0, pinned_at = NULL
            WHERE id = ? AND deleted_at IS NULL
            """,
            (now, dataset_id),
        )
        return cursor.rowcount > 0


def restore_dataset(dataset_id: str) -> DatasetSummary | None:
    """Restore a soft-deleted dataset from Trash."""
    with get_conn(immediate=True) as conn:
        cursor = conn.execute(
            "UPDATE datasets SET deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL",
            (dataset_id,),
        )
        if cursor.rowcount == 0:
            return None
    return get_dataset(dataset_id)


def permanently_delete_dataset(
    dataset_id: str, *, require_trashed: bool = False
) -> tuple[bool, int]:
    """Delete a dataset (active or trashed) and clean its managed uploads, thumbs, and job dirs."""
    work_dirs: list[str] = []
    trashed_clause = " AND deleted_at IS NOT NULL" if require_trashed else ""
    with get_conn(immediate=True) as conn:
        ds_row = conn.execute(
            f"SELECT id FROM datasets WHERE id = ?{trashed_clause}",
            (dataset_id,),
        ).fetchone()
        if ds_row is None:
            return False, 0
        active_job = conn.execute(
            "SELECT 1 FROM training_jobs WHERE dataset_id = ? AND status IN (?, ?, ?) LIMIT 1",
            (dataset_id, *_ACTIVE_JOB_STATUSES),
        ).fetchone()
        if active_job is not None:
            raise DatasetBusyError(
                "Cannot permanently delete project while a training run is active. "
                "Stop training first."
            )
        job_rows = conn.execute(
            "SELECT work_dir FROM training_jobs WHERE dataset_id = ? AND work_dir != ''",
            (dataset_id,),
        ).fetchall()
        work_dirs = [str(r["work_dir"]) for r in job_rows]
        cursor = conn.execute(
            f"DELETE FROM datasets WHERE id = ?{trashed_clause}",
            (dataset_id,),
        )
        deleted = cursor.rowcount > 0

    if not deleted:
        return False, 0

    with _BATCH_UNDO_LOCK:
        _BATCH_UNDO_STORE.pop(dataset_id, None)

    managed_dirs = _resolve_managed_dataset_dirs(dataset_id, work_dirs)
    freed_bytes = sum(_dir_tree_size_bytes(target) for target in managed_dirs)
    for target_dir in managed_dirs:
        if target_dir.exists():
            shutil.rmtree(target_dir, ignore_errors=True)
    invalidate_disk_usage_cache()
    return True, freed_bytes


def empty_trash() -> TrashPurgeResponse:
    """Permanently delete all datasets currently in Trash."""
    with get_conn() as conn:
        rows = conn.execute("SELECT id FROM datasets WHERE deleted_at IS NOT NULL").fetchall()

    purged_count = 0
    freed_bytes = 0
    for row in rows:
        ds_id = str(row["id"])
        try:
            deleted, freed = permanently_delete_dataset(ds_id, require_trashed=True)
        except DatasetBusyError:
            continue
        if deleted:
            purged_count += 1
            freed_bytes += freed
    return TrashPurgeResponse(purged_count=purged_count, freed_bytes=freed_bytes)


def purge_expired_trashed_datasets() -> TrashPurgeResponse:
    """Permanently remove trashed datasets older than the configured retention window."""
    _, retention_days = get_trash_settings()
    if retention_days <= 0:
        return TrashPurgeResponse(purged_count=0, freed_bytes=0)

    now = datetime.now(UTC)
    cutoff = now - timedelta(days=retention_days)
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT id, deleted_at FROM datasets WHERE deleted_at IS NOT NULL"
        ).fetchall()

    purged_count = 0
    freed_bytes = 0
    for row in rows:
        deleted_at_raw = str(row["deleted_at"])
        try:
            deleted_dt = _parse_iso_utc(deleted_at_raw)
        except ValueError:
            continue
        if deleted_dt > cutoff:
            continue
        try:
            deleted, freed = permanently_delete_dataset(str(row["id"]), require_trashed=True)
        except DatasetBusyError:
            continue
        if deleted:
            purged_count += 1
            freed_bytes += freed
    return TrashPurgeResponse(purged_count=purged_count, freed_bytes=freed_bytes)


def batch_restore_datasets(dataset_ids: list[str]) -> BatchDatasetsActionResponse:
    """Restore multiple soft-deleted datasets from Trash."""
    succeeded_ids: list[str] = []
    failed: list[BatchDatasetFailure] = []
    for ds_id in dict.fromkeys(dataset_ids):
        restored = restore_dataset(ds_id)
        if restored is None:
            failed.append(BatchDatasetFailure(dataset_id=ds_id, reason="Trashed dataset not found"))
        else:
            succeeded_ids.append(ds_id)
    return BatchDatasetsActionResponse(succeeded_ids=succeeded_ids, failed=failed)


def batch_permanently_delete_trashed_datasets(
    dataset_ids: list[str],
) -> BatchDatasetsActionResponse:
    """Permanently delete multiple datasets currently in Trash."""
    succeeded_ids: list[str] = []
    failed: list[BatchDatasetFailure] = []
    freed_bytes = 0
    for ds_id in dict.fromkeys(dataset_ids):
        try:
            deleted, freed = permanently_delete_dataset(ds_id, require_trashed=True)
        except DatasetBusyError as exc:
            failed.append(BatchDatasetFailure(dataset_id=ds_id, reason=str(exc)))
            continue
        if not deleted:
            failed.append(BatchDatasetFailure(dataset_id=ds_id, reason="Trashed dataset not found"))
            continue
        succeeded_ids.append(ds_id)
        freed_bytes += freed
    return BatchDatasetsActionResponse(
        succeeded_ids=succeeded_ids,
        failed=failed,
        freed_bytes=freed_bytes,
    )
