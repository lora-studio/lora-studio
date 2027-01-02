from __future__ import annotations

import asyncio
import json
import sqlite3
import uuid
from pathlib import Path

from backend.config import get_project_dir
from backend.dataset.schemas import (
    BatchDatasetFailure,
    BatchDatasetsActionResponse,
    DatasetCreate,
    DatasetSummary,
    DatasetUpdate,
)
from backend.dataset.service.common import (
    DatasetBusyError,
    DatasetNotFoundError,
)
from backend.db import get_conn
from backend.utils import utc_now_iso

_SUMMARY_SELECT_SQL = """
    SELECT
        d.*,
        COALESCE(item_stats.item_count, 0) AS item_count,
        COALESCE(item_stats.tagged_count, 0) AS tagged_count,
        COALESCE(item_stats.excluded_count, 0) AS excluded_count,
        COALESCE(job_stats.run_count, 0) AS run_count,
        COALESCE(job_stats.artifact_count, 0) AS artifact_count,
        COALESCE(job_stats.active_run_count, 0) AS active_run_count
    FROM datasets d
    LEFT JOIN (
        SELECT
            dataset_id,
            COUNT(id) AS item_count,
            SUM(CASE WHEN TRIM(caption) != '' AND status != 'excluded' THEN 1 ELSE 0 END)
                AS tagged_count,
            SUM(CASE WHEN status = 'excluded' THEN 1 ELSE 0 END) AS excluded_count
        FROM dataset_items
        GROUP BY dataset_id
    ) item_stats ON item_stats.dataset_id = d.id
    LEFT JOIN (
        SELECT
            dataset_id,
            COUNT(id) AS run_count,
            SUM(CASE WHEN output_path IS NOT NULL AND TRIM(output_path) != '' THEN 1 ELSE 0 END)
                AS artifact_count,
            SUM(CASE WHEN status IN ('pending', 'exporting', 'running') THEN 1 ELSE 0 END)
                AS active_run_count
        FROM training_jobs
        GROUP BY dataset_id
    ) job_stats ON job_stats.dataset_id = d.id
"""


def _row_to_summary(row: sqlite3.Row) -> DatasetSummary:
    return DatasetSummary(
        id=row["id"],
        name=row["name"],
        description=row["description"],
        trigger_word=row["trigger_word"],
        target_resolution=row["target_resolution"],
        modality=row["modality"] or "image",
        item_count=int(row["item_count"] or 0),
        tagged_count=int(row["tagged_count"] or 0),
        excluded_count=int(row["excluded_count"] or 0),
        run_count=int(row["run_count"] or 0),
        artifact_count=int(row["artifact_count"] or 0),
        active_run_count=int(row["active_run_count"] or 0),
        pinned=bool(row["pinned"]),
        pinned_at=row["pinned_at"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def list_datasets() -> list[DatasetSummary]:
    with get_conn() as conn:
        rows = conn.execute(
            f"{_SUMMARY_SELECT_SQL} "
            "WHERE d.deleted_at IS NULL "
            "ORDER BY d.pinned DESC, COALESCE(d.pinned_at, '') DESC, d.updated_at DESC"
        ).fetchall()

    return [_row_to_summary(row) for row in rows]


def get_dataset(dataset_id: str, *, include_deleted: bool = False) -> DatasetSummary | None:
    clause = "WHERE d.id = ?" if include_deleted else "WHERE d.id = ? AND d.deleted_at IS NULL"
    with get_conn() as conn:
        row = conn.execute(f"{_SUMMARY_SELECT_SQL} {clause}", (dataset_id,)).fetchone()
    if row is None:
        return None
    return _row_to_summary(row)


def write_project_metadata(dataset: DatasetSummary) -> None:
    """Atomically write human-readable metadata into ``projects/<id>/project.json``."""
    project_dir = get_project_dir(dataset.id)
    target = project_dir / "project.json"
    tmp_path = project_dir / f".project.{uuid.uuid4().hex[:8]}.tmp"
    payload = {
        "id": dataset.id,
        "name": dataset.name,
        "description": dataset.description,
        "modality": dataset.modality,
        "trigger_word": dataset.trigger_word,
        "created_at": dataset.created_at,
        "updated_at": dataset.updated_at,
    }
    try:
        tmp_path.write_text(
            json.dumps(payload, indent=2, ensure_ascii=False) + "\n",
            encoding="utf-8",
        )
        tmp_path.replace(target)
    except OSError:
        Path(tmp_path).unlink(missing_ok=True)
        raise


def create_dataset(payload: DatasetCreate) -> DatasetSummary:
    dataset_id = uuid.uuid4().hex[:12]
    now = utc_now_iso()
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO datasets
                (id, name, description, trigger_word, target_resolution, modality,
                 created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                dataset_id,
                payload.name.strip(),
                payload.description.strip(),
                payload.trigger_word.strip(),
                payload.target_resolution,
                payload.modality,
                now,
                now,
            ),
        )
    summary = get_dataset(dataset_id)
    assert summary is not None
    write_project_metadata(summary)
    return summary


def update_dataset(dataset_id: str, payload: DatasetUpdate) -> DatasetSummary | None:
    existing = get_dataset(dataset_id)
    if existing is None:
        return None
    has_content_changes = any(
        value is not None
        for value in (
            payload.name,
            payload.description,
            payload.trigger_word,
            payload.target_resolution,
        )
    )
    now = utc_now_iso()
    next_updated_at = now if has_content_changes else existing.updated_at

    if payload.pinned is None:
        next_pinned = existing.pinned
        next_pinned_at = existing.pinned_at
    elif payload.pinned:
        next_pinned = True
        next_pinned_at = existing.pinned_at if existing.pinned and existing.pinned_at else now
    else:
        next_pinned = False
        next_pinned_at = None

    with get_conn() as conn:
        conn.execute(
            """
            UPDATE datasets
            SET name = ?, description = ?, trigger_word = ?, target_resolution = ?,
                pinned = ?, pinned_at = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                payload.name.strip() if payload.name is not None else existing.name,
                (
                    payload.description.strip()
                    if payload.description is not None
                    else existing.description
                ),
                (
                    payload.trigger_word.strip()
                    if payload.trigger_word is not None
                    else existing.trigger_word
                ),
                (
                    payload.target_resolution
                    if payload.target_resolution is not None
                    else existing.target_resolution
                ),
                int(next_pinned),
                next_pinned_at,
                next_updated_at,
                dataset_id,
            ),
        )
    updated = get_dataset(dataset_id)
    if updated is not None and has_content_changes:
        write_project_metadata(updated)
    return updated


def delete_dataset(dataset_id: str) -> bool:
    from backend.dataset.service.trash import permanently_delete_dataset

    deleted, _ = permanently_delete_dataset(dataset_id)
    return deleted


async def _stop_dataset_workers(dataset_id: str) -> None:
    from backend.dataset.workers.autocrop_manager import autocrop_manager
    from backend.dataset.workers.autotag_manager import autotag_manager
    from backend.dataset.workers.upscale_manager import upscale_manager
    from backend.dataset.workers.upscale_preview_manager import upscale_preview_manager
    from backend.dataset.workers.video_caption_manager import video_caption_manager
    from backend.dataset.workers.video_fps_manager import video_fps_manager
    from backend.dataset.workers.video_split_manager import video_split_manager
    from backend.runners.compare.manager import training_comparison_manager

    await asyncio.gather(
        autotag_manager.stop_and_clear(dataset_id),
        autocrop_manager.stop_and_clear(dataset_id),
        upscale_manager.stop_and_clear(dataset_id),
        upscale_preview_manager.discard_for_dataset(dataset_id),
        video_split_manager.stop_and_clear(dataset_id),
        video_fps_manager.stop_and_clear(dataset_id),
        video_caption_manager.stop_and_clear(dataset_id),
        training_comparison_manager.stop_for_dataset(dataset_id),
        return_exceptions=True,
    )


async def delete_dataset_with_workers(
    dataset_id: str,
    *,
    permanent: bool = False,
) -> int:
    """Stop dataset workers and either move the dataset to Trash or permanently delete it."""
    from backend.dataset.service.trash import permanently_delete_dataset, trash_dataset
    from backend.runners.jobs import training_manager
    from backend.system.settings import get_trash_settings

    if await asyncio.to_thread(get_dataset, dataset_id, include_deleted=permanent) is None:
        raise DatasetNotFoundError("Dataset not found")
    if await asyncio.to_thread(training_manager.has_active_job_for_dataset, dataset_id):
        raise DatasetBusyError(
            "Cannot delete a project while a training run is active. Stop training first."
        )
    await _stop_dataset_workers(dataset_id)
    trash_enabled, _ = await asyncio.to_thread(get_trash_settings)
    if permanent or not trash_enabled:
        deleted, freed_bytes = await asyncio.to_thread(permanently_delete_dataset, dataset_id)
        if not deleted:
            raise DatasetNotFoundError("Dataset not found")
        return freed_bytes
    if not await asyncio.to_thread(trash_dataset, dataset_id):
        raise DatasetNotFoundError("Dataset not found")
    return 0


def batch_pin_datasets(dataset_ids: list[str], *, pinned: bool) -> BatchDatasetsActionResponse:
    """Pin or unpin multiple active datasets, reporting missing IDs in ``failed``."""
    succeeded_ids: list[str] = []
    failed: list[BatchDatasetFailure] = []
    for ds_id in dict.fromkeys(dataset_ids):
        updated = update_dataset(ds_id, DatasetUpdate(pinned=pinned))
        if updated is None:
            failed.append(BatchDatasetFailure(dataset_id=ds_id, reason="Dataset not found"))
        else:
            succeeded_ids.append(ds_id)
    return BatchDatasetsActionResponse(succeeded_ids=succeeded_ids, failed=failed)


async def batch_delete_datasets_with_workers(
    dataset_ids: list[str],
    *,
    permanent: bool = False,
) -> BatchDatasetsActionResponse:
    """Sequentially move to Trash or permanently delete multiple datasets."""
    succeeded_ids: list[str] = []
    failed: list[BatchDatasetFailure] = []
    freed_bytes = 0
    for ds_id in dict.fromkeys(dataset_ids):
        try:
            freed = await delete_dataset_with_workers(ds_id, permanent=permanent)
        except (DatasetNotFoundError, DatasetBusyError) as exc:
            failed.append(BatchDatasetFailure(dataset_id=ds_id, reason=str(exc)))
            continue
        succeeded_ids.append(ds_id)
        freed_bytes += freed
    return BatchDatasetsActionResponse(
        succeeded_ids=succeeded_ids,
        failed=failed,
        freed_bytes=freed_bytes,
    )
