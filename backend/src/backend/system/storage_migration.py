from __future__ import annotations

import os
import sqlite3
import sys
from datetime import UTC, datetime
from pathlib import Path

from backend.config import (
    get_ai_toolkit_python,
    get_data_dir,
    get_db_path,
    get_mflux_python,
    get_ml_python,
)
from backend.system.schemas import DataDirMigrationPrepResponse
from backend.system.tasks import collect_active_tasks

_KEY_LAST_DATA_DIR = "last_data_dir"
_PORTABLE_DATA_ENTRIES: tuple[str, ...] = (
    "lora_studio.db",
    "lora_studio.db-wal",
    "lora_studio.db-shm",
    "uploads",
    "thumbs",
    "jobs",
    "catalog",
)
_MIGRATION_HEADROOM_BYTES = 512 * 1024 * 1024  # 512 MiB buffer for .venv bootstrap

_DATASET_ITEM_PATH_COLUMNS: tuple[str, ...] = (
    "source_path",
    "original_path",
    "thumb_path",
    "sprite_path",
)
_TRAINING_JOB_PATH_COLUMNS: tuple[str, ...] = (
    "work_dir",
    "output_path",
)


def _now_iso() -> str:
    return datetime.now(UTC).isoformat()


def _normalize_parts(path: Path, *, case_insensitive: bool) -> tuple[str, ...]:
    parts = path.parts
    if case_insensitive:
        return tuple(part.lower() for part in parts)
    return parts


def _rebase_path(
    raw: str | None,
    old_root: Path,
    new_root: Path,
    *,
    case_insensitive: bool | None = None,
) -> str | None:
    """Rebase ``raw`` from ``old_root`` to ``new_root`` if it lies inside ``old_root``."""
    if not raw:
        return raw
    ci = (sys.platform == "win32") if case_insensitive is None else case_insensitive
    old_resolved = old_root.resolve(strict=False)
    new_resolved = new_root.resolve(strict=False)
    candidate = Path(raw).resolve(strict=False)

    old_parts = _normalize_parts(old_resolved, case_insensitive=ci)
    cand_parts = _normalize_parts(candidate, case_insensitive=ci)
    if len(cand_parts) < len(old_parts) or cand_parts[: len(old_parts)] != old_parts:
        return raw

    relative_parts = candidate.parts[len(old_parts) :]
    return str(new_resolved.joinpath(*relative_parts))


def _upsert_last_data_dir(conn: sqlite3.Connection, data_dir: Path) -> None:
    conn.execute(
        """
        INSERT INTO app_settings (key, value, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET
            value = excluded.value,
            updated_at = excluded.updated_at
        """,
        (_KEY_LAST_DATA_DIR, str(data_dir), _now_iso()),
    )


def _rewrite_table_paths(
    conn: sqlite3.Connection,
    table: str,
    columns: tuple[str, ...],
    old_root: Path,
    new_root: Path,
    *,
    case_insensitive: bool,
) -> int:
    col_sql = ", ".join(columns)
    rows = conn.execute(f"SELECT id, {col_sql} FROM {table}").fetchall()
    updated = 0
    for row in rows:
        row_id = row[0]
        new_values: list[str | None] = []
        changed = False
        for idx, _col in enumerate(columns, start=1):
            raw_val = row[idx]
            raw_str = str(raw_val) if raw_val is not None else None
            rebased = _rebase_path(raw_str, old_root, new_root, case_insensitive=case_insensitive)
            if rebased != raw_str:
                changed = True
            new_values.append(rebased)
        if changed:
            set_clause = ", ".join(f"{col} = ?" for col in columns)
            conn.execute(
                f"UPDATE {table} SET {set_clause} WHERE id = ?",
                (*new_values, row_id),
            )
            updated += 1
    return updated


def reconcile_data_dir_paths(
    conn: sqlite3.Connection,
    current_data_dir: Path | None = None,
    *,
    case_insensitive: bool | None = None,
) -> int:
    """Rewrite stored absolute paths when the application data directory has moved."""
    ci = (sys.platform == "win32") if case_insensitive is None else case_insensitive
    current = (current_data_dir or get_data_dir()).resolve(strict=False)
    row = conn.execute(
        "SELECT value FROM app_settings WHERE key = ?",
        (_KEY_LAST_DATA_DIR,),
    ).fetchone()
    if row is None or not str(row[0] or "").strip():
        _upsert_last_data_dir(conn, current)
        return 0

    old_root = Path(str(row[0]).strip()).resolve(strict=False)
    if _normalize_parts(old_root, case_insensitive=ci) == _normalize_parts(
        current, case_insensitive=ci
    ):
        return 0

    updated = 0
    updated += _rewrite_table_paths(
        conn,
        "dataset_items",
        _DATASET_ITEM_PATH_COLUMNS,
        old_root,
        current,
        case_insensitive=ci,
    )
    updated += _rewrite_table_paths(
        conn,
        "training_jobs",
        _TRAINING_JOB_PATH_COLUMNS,
        old_root,
        current,
        case_insensitive=ci,
    )
    _upsert_last_data_dir(conn, current)
    return updated


def _dir_size_no_symlinks(root: Path) -> int:
    total = 0
    try:
        with os.scandir(root) as entries:
            for entry in entries:
                try:
                    if entry.is_symlink():
                        continue
                    if entry.is_file(follow_symlinks=False):
                        total += entry.stat(follow_symlinks=False).st_size
                    elif entry.is_dir(follow_symlinks=False):
                        total += _dir_size_no_symlinks(Path(entry.path))
                except OSError:
                    continue
    except OSError:
        return 0
    return total


def estimate_portable_data_bytes(data_dir: Path) -> int:
    """Measure disk usage of portable entries that are copied when moving data_dir."""
    total = 0
    for name in _PORTABLE_DATA_ENTRIES:
        target = data_dir / name
        try:
            if target.is_symlink() or not target.exists():
                continue
            if target.is_file():
                total += target.stat(follow_symlinks=False).st_size
            elif target.is_dir():
                total += _dir_size_no_symlinks(target)
        except OSError:
            continue
    return total


def _flush_wal_and_record_source(data_dir: Path) -> None:
    db_path = get_db_path()
    conn = sqlite3.connect(db_path, timeout=30.0)
    try:
        _upsert_last_data_dir(conn, data_dir)
        conn.commit()
        conn.execute("PRAGMA wal_checkpoint(TRUNCATE);")
    finally:
        conn.close()


def prepare_data_dir_migration() -> DataDirMigrationPrepResponse:
    """Check active tasks, record source data_dir, flush SQLite WAL, and estimate copy size."""
    data_dir = get_data_dir().resolve()
    has_ml_venv = get_ml_python() is not None
    has_ai_toolkit = get_ai_toolkit_python() is not None
    has_mflux = get_mflux_python() is not None

    active = collect_active_tasks()
    if active.has_active_tasks:
        return DataDirMigrationPrepResponse(
            ready=False,
            data_dir=str(data_dir),
            has_ml_venv=has_ml_venv,
            has_ai_toolkit=has_ai_toolkit,
            has_mflux=has_mflux,
            block_reason=(
                "Stop active training, dataset, or installation tasks "
                "before changing the data directory."
            ),
            active_tasks=active.tasks,
        )

    _flush_wal_and_record_source(data_dir)
    estimated = estimate_portable_data_bytes(data_dir)
    return DataDirMigrationPrepResponse(
        ready=True,
        data_dir=str(data_dir),
        estimated_copy_bytes=estimated,
        required_target_bytes=estimated + _MIGRATION_HEADROOM_BYTES,
        has_ml_venv=has_ml_venv,
        has_ai_toolkit=has_ai_toolkit,
        has_mflux=has_mflux,
    )
