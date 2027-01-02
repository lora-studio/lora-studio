"""SQLite persistence for Dataset Studio subprocess worker runs."""

from __future__ import annotations

import json
import shutil
import sqlite3
from contextlib import suppress
from typing import Any

from pydantic import BaseModel, Field

from backend.config import get_projects_dir, get_staging_cache_dir
from backend.dataset.workers.worker_diagnosis import DatasetWorkerDiagnosis
from backend.db import get_conn
from backend.utils import utc_now_iso

_MAX_RETAINED_RUNS = 100
_MAX_STDERR_LINES = 150
_ALLOWED_UPDATE_COLUMNS = frozenset(
    {
        "hw_report_status",
        "hw_report_id",
        "hw_report_submitted_at",
        "hw_report_error",
        "hw_report_dedupe_key",
    }
)


class DatasetWorkerRun(BaseModel):
    id: str
    dataset_id: str
    task: str
    model: str
    status: str
    processed: int = 0
    total: int = 0
    profile: dict[str, Any] = Field(default_factory=dict)
    error_message: str | None = None
    diagnosis: DatasetWorkerDiagnosis | None = None
    stderr_tail: str | None = None
    peak_vram_mb: int | None = None
    peak_ram_mb: int | None = None
    duration_sec: int | None = None
    hw_report_status: str | None = None
    hw_report_id: str | None = None
    hw_report_submitted_at: str | None = None
    hw_report_error: str | None = None
    hw_report_dedupe_key: str | None = None
    created_at: str
    started_at: str | None = None
    finished_at: str | None = None


def _row_to_run(row: sqlite3.Row) -> DatasetWorkerRun:
    profile: dict[str, Any] = {}
    raw_profile = row["profile_json"]
    if raw_profile:
        try:
            parsed = json.loads(raw_profile)
            if isinstance(parsed, dict):
                profile = parsed
        except json.JSONDecodeError:
            profile = {}

    diagnosis: DatasetWorkerDiagnosis | None = None
    raw_diag = row["diagnosis_json"]
    if raw_diag:
        try:
            diagnosis = DatasetWorkerDiagnosis.model_validate_json(raw_diag)
        except ValueError:
            diagnosis = None

    return DatasetWorkerRun(
        id=str(row["id"]),
        dataset_id=str(row["dataset_id"]),
        task=str(row["task"]),
        model=str(row["model"]),
        status=str(row["status"]),
        processed=int(row["processed"] or 0),
        total=int(row["total"] or 0),
        profile=profile,
        error_message=row["error_message"],
        diagnosis=diagnosis,
        stderr_tail=row["stderr_tail"],
        peak_vram_mb=row["peak_vram_mb"],
        peak_ram_mb=row["peak_ram_mb"],
        duration_sec=row["duration_sec"],
        hw_report_status=row["hw_report_status"],
        hw_report_id=row["hw_report_id"],
        hw_report_submitted_at=row["hw_report_submitted_at"],
        hw_report_error=row["hw_report_error"],
        hw_report_dedupe_key=row["hw_report_dedupe_key"],
        created_at=str(row["created_at"]),
        started_at=row["started_at"],
        finished_at=row["finished_at"],
    )


def create_dataset_worker_run(
    *,
    run_id: str,
    dataset_id: str,
    task: str,
    model: str,
    total: int,
    profile: dict[str, Any] | None = None,
    started_at: str | None = None,
) -> None:
    """Insert a new running dataset worker run record and prune old rows."""
    now = utc_now_iso()
    safe_profile = {k: v for k, v in (profile or {}).items() if v is not None}
    with get_conn() as conn:
        conn.execute(
            """
            INSERT OR REPLACE INTO dataset_worker_runs (
                id, dataset_id, task, model, status, processed, total,
                profile_json, created_at, started_at
            ) VALUES (?, ?, ?, ?, 'running', 0, ?, ?, ?, ?)
            """,
            (
                run_id,
                dataset_id,
                task,
                model,
                int(total),
                json.dumps(safe_profile, separators=(",", ":")),
                now,
                started_at or now,
            ),
        )
        conn.execute(
            """
            DELETE FROM dataset_worker_runs
            WHERE id NOT IN (
                SELECT id FROM dataset_worker_runs
                ORDER BY created_at DESC
                LIMIT ?
            )
            """,
            (_MAX_RETAINED_RUNS,),
        )


def finish_dataset_worker_run(
    *,
    run_id: str,
    status: str,
    processed: int,
    total: int,
    error_message: str | None = None,
    diagnosis: DatasetWorkerDiagnosis | None = None,
    stderr_lines: list[str] | None = None,
    peak_vram_mb: int | None = None,
    peak_ram_mb: int | None = None,
    duration_sec: int | None = None,
    finished_at: str | None = None,
) -> None:
    """Finalize a dataset worker run record with sanitized error/stderr telemetry."""
    from backend.system.diagnostics.sanitizer import sanitize_diagnostic_text

    sanitized_error = sanitize_diagnostic_text(error_message)[:1000] if error_message else None
    sanitized_stderr: str | None = None
    if stderr_lines:
        tail = stderr_lines[-_MAX_STDERR_LINES:]
        sanitized_stderr = "\n".join(sanitize_diagnostic_text(line) for line in tail)
    diag_json = diagnosis.model_dump_json() if diagnosis is not None else None
    with get_conn() as conn:
        conn.execute(
            """
            UPDATE dataset_worker_runs
            SET status = ?,
                processed = ?,
                total = ?,
                error_message = ?,
                diagnosis_json = ?,
                stderr_tail = ?,
                peak_vram_mb = ?,
                peak_ram_mb = ?,
                duration_sec = ?,
                finished_at = ?
            WHERE id = ?
            """,
            (
                status,
                int(processed),
                int(total),
                sanitized_error,
                diag_json,
                sanitized_stderr,
                peak_vram_mb,
                peak_ram_mb,
                duration_sec,
                finished_at or utc_now_iso(),
                run_id,
            ),
        )


def update_dataset_worker_run_fields(run_id: str, **fields: Any) -> None:
    """Update allowed hardware report tracking columns on a dataset worker run."""
    filtered = {k: v for k, v in fields.items() if k in _ALLOWED_UPDATE_COLUMNS}
    if not filtered:
        return
    assignments = ", ".join(f"{col} = ?" for col in filtered)
    values = [*filtered.values(), run_id]
    with get_conn() as conn:
        conn.execute(f"UPDATE dataset_worker_runs SET {assignments} WHERE id = ?", values)


def get_dataset_worker_run(run_id: str) -> DatasetWorkerRun | None:
    with get_conn() as conn:
        row = conn.execute(
            "SELECT * FROM dataset_worker_runs WHERE id = ?",
            (run_id,),
        ).fetchone()
    return _row_to_run(row) if row is not None else None


def list_dataset_worker_runs(
    limit: int = 20,
    dataset_id: str | None = None,
) -> list[DatasetWorkerRun]:
    capped = max(1, min(100, int(limit)))
    with get_conn() as conn:
        if dataset_id:
            rows = conn.execute(
                """
                SELECT * FROM dataset_worker_runs
                WHERE dataset_id = ?
                ORDER BY created_at DESC
                LIMIT ?
                """,
                (dataset_id, capped),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT * FROM dataset_worker_runs
                ORDER BY created_at DESC
                LIMIT ?
                """,
                (capped,),
            ).fetchall()
    return [_row_to_run(row) for row in rows]


def reconcile_orphaned_worker_runs() -> int:
    """Mark dataset worker runs left in 'running' after a backend restart as stopped."""
    now = utc_now_iso()
    with get_conn() as conn:
        cur = conn.execute(
            """
            UPDATE dataset_worker_runs
            SET status = 'stopped',
                error_message = COALESCE(
                    error_message,
                    'Interrupted because the backend restarted before this task finished.'
                ),
                finished_at = COALESCE(finished_at, ?)
            WHERE status = 'running'
            """,
            (now,),
        )
    return int(cur.rowcount or 0)


def cleanup_orphaned_worker_artifacts() -> None:
    """Remove orphaned staging manifests and partial ``.staging_*`` files inside data_dir."""
    staging_dir = get_staging_cache_dir(create=False)
    if staging_dir.is_dir():
        for child in staging_dir.iterdir():
            if child.is_dir():
                shutil.rmtree(child, ignore_errors=True)
            else:
                with suppress(OSError):
                    child.unlink(missing_ok=True)

    projects_dir = get_projects_dir(create=False)
    if not projects_dir.is_dir():
        return
    for project_dir in projects_dir.iterdir():
        if not project_dir.is_dir():
            continue
        uploads_dir = project_dir / "uploads"
        if not uploads_dir.is_dir():
            continue
        for entry in uploads_dir.glob(".staging_*"):
            if entry.is_file():
                with suppress(OSError):
                    entry.unlink(missing_ok=True)
        variants_root = uploads_dir / "variants"
        if not variants_root.is_dir():
            continue
        for item_dir in variants_root.iterdir():
            if not item_dir.is_dir():
                continue
            for entry in item_dir.glob(".staging_*"):
                if entry.is_file():
                    with suppress(OSError):
                        entry.unlink(missing_ok=True)


__all__ = [
    "DatasetWorkerRun",
    "cleanup_orphaned_worker_artifacts",
    "create_dataset_worker_run",
    "finish_dataset_worker_run",
    "get_dataset_worker_run",
    "list_dataset_worker_runs",
    "reconcile_orphaned_worker_runs",
    "update_dataset_worker_run_fields",
]
