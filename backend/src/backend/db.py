from __future__ import annotations

import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager

from backend.config import get_db_path

SCHEMA_SQL = """
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS datasets (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    trigger_word TEXT NOT NULL DEFAULT '',
    target_resolution INTEGER NOT NULL DEFAULT 1024,
    modality TEXT NOT NULL DEFAULT 'image',
    pinned INTEGER NOT NULL DEFAULT 0,
    pinned_at TEXT,
    deleted_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS dataset_items (
    id TEXT PRIMARY KEY,
    dataset_id TEXT NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
    source_path TEXT NOT NULL,
    original_path TEXT,
    filename TEXT NOT NULL,
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    aspect_ratio REAL NOT NULL,
    bucket_label TEXT NOT NULL DEFAULT '',
    caption TEXT NOT NULL DEFAULT '',
    tags_json TEXT NOT NULL DEFAULT '[]',
    crop_json TEXT,
    thumb_path TEXT,
    status TEXT NOT NULL DEFAULT 'ready',
    file_size INTEGER NOT NULL DEFAULT 0,
    sha256 TEXT,
    dhash TEXT,
    blur_score REAL,
    media_type TEXT NOT NULL DEFAULT 'image',
    duration_sec REAL,
    fps REAL,
    frame_count INTEGER,
    trim_start_sec REAL,
    trim_end_sec REAL,
    sprite_path TEXT,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_dataset_items_dataset_id
    ON dataset_items(dataset_id);

CREATE TABLE IF NOT EXISTS training_jobs (
    id TEXT PRIMARY KEY,
    dataset_id TEXT NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    engine TEXT NOT NULL DEFAULT 'ai-toolkit',
    base_model TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    config_json TEXT NOT NULL,
    yaml_config TEXT NOT NULL DEFAULT '',
    work_dir TEXT NOT NULL DEFAULT '',
    current_step INTEGER NOT NULL DEFAULT 0,
    total_steps INTEGER NOT NULL DEFAULT 0,
    last_loss REAL,
    steps_per_sec REAL,
    eta_seconds INTEGER,
    output_path TEXT,
    error_message TEXT,
    peak_vram_mb INTEGER,
    peak_ram_mb INTEGER,
    hw_report_status TEXT,
    hw_report_id TEXT,
    hw_report_submitted_at TEXT,
    hw_report_error TEXT,
    hw_report_dedupe_key TEXT,
    created_at TEXT NOT NULL,
    started_at TEXT,
    finished_at TEXT
);

CREATE TABLE IF NOT EXISTS training_metrics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    job_id TEXT NOT NULL REFERENCES training_jobs(id) ON DELETE CASCADE,
    step INTEGER NOT NULL,
    loss REAL NOT NULL,
    learning_rate REAL,
    steps_per_sec REAL,
    timestamp TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_training_metrics_job_id
    ON training_metrics(job_id, step);

CREATE TABLE IF NOT EXISTS dataset_worker_runs (
    id TEXT PRIMARY KEY,
    dataset_id TEXT NOT NULL,
    task TEXT NOT NULL,
    model TEXT NOT NULL,
    status TEXT NOT NULL,
    processed INTEGER NOT NULL DEFAULT 0,
    total INTEGER NOT NULL DEFAULT 0,
    profile_json TEXT NOT NULL DEFAULT '{}',
    error_message TEXT,
    diagnosis_json TEXT,
    stderr_tail TEXT,
    peak_vram_mb INTEGER,
    peak_ram_mb INTEGER,
    duration_sec INTEGER,
    hw_report_status TEXT,
    hw_report_id TEXT,
    hw_report_submitted_at TEXT,
    hw_report_error TEXT,
    hw_report_dedupe_key TEXT,
    created_at TEXT NOT NULL,
    started_at TEXT,
    finished_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_dataset_worker_runs_created
    ON dataset_worker_runs(created_at DESC);

CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS model_paths (
    id TEXT PRIMARY KEY,
    path TEXT NOT NULL UNIQUE,
    label TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'manual',
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS indexed_models (
    id TEXT PRIMARY KEY,
    path TEXT NOT NULL UNIQUE,
    filename TEXT NOT NULL,
    source_path_id TEXT NOT NULL REFERENCES model_paths(id) ON DELETE CASCADE,
    format TEXT NOT NULL,
    architecture TEXT NOT NULL,
    component TEXT NOT NULL,
    precision TEXT NOT NULL,
    size_bytes INTEGER NOT NULL DEFAULT 0,
    mtime REAL NOT NULL DEFAULT 0,
    hf_repo TEXT,
    indexed_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_indexed_models_source_path_id
    ON indexed_models(source_path_id);

CREATE TABLE IF NOT EXISTS model_usage (
    repo_id TEXT PRIMARY KEY,
    last_used_at TEXT NOT NULL,
    use_count INTEGER NOT NULL DEFAULT 1,
    last_context TEXT NOT NULL DEFAULT ''
);
"""


_DATASET_MIGRATIONS: tuple[tuple[str, str], ...] = (
    ("modality", "TEXT NOT NULL DEFAULT 'image'"),
    ("pinned", "INTEGER NOT NULL DEFAULT 0"),
    ("pinned_at", "TEXT"),
    ("deleted_at", "TEXT"),
)


_DATASET_ITEM_MIGRATIONS: tuple[tuple[str, str], ...] = (
    ("original_path", "TEXT"),
    ("sha256", "TEXT"),
    ("dhash", "TEXT"),
    ("blur_score", "REAL"),
    ("media_type", "TEXT NOT NULL DEFAULT 'image'"),
    ("duration_sec", "REAL"),
    ("fps", "REAL"),
    ("frame_count", "INTEGER"),
    ("trim_start_sec", "REAL"),
    ("trim_end_sec", "REAL"),
    ("sprite_path", "TEXT"),
)


_TRAINING_JOB_MIGRATIONS: tuple[tuple[str, str], ...] = (
    ("peak_vram_mb", "INTEGER"),
    ("peak_ram_mb", "INTEGER"),
    ("hw_report_status", "TEXT"),
    ("hw_report_id", "TEXT"),
    ("hw_report_submitted_at", "TEXT"),
    ("hw_report_error", "TEXT"),
    ("hw_report_dedupe_key", "TEXT"),
)


def _apply_migrations(conn: sqlite3.Connection) -> None:
    ds_cols = {str(row[1]) for row in conn.execute("PRAGMA table_info(datasets)").fetchall()}
    for col_name, col_type in _DATASET_MIGRATIONS:
        if col_name not in ds_cols:
            conn.execute(f"ALTER TABLE datasets ADD COLUMN {col_name} {col_type}")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_datasets_deleted_at ON datasets(deleted_at)")

    cols = {str(row[1]) for row in conn.execute("PRAGMA table_info(dataset_items)").fetchall()}
    for col_name, col_type in _DATASET_ITEM_MIGRATIONS:
        if col_name not in cols:
            conn.execute(f"ALTER TABLE dataset_items ADD COLUMN {col_name} {col_type}")

    job_cols = {str(row[1]) for row in conn.execute("PRAGMA table_info(training_jobs)").fetchall()}
    for col_name, col_type in _TRAINING_JOB_MIGRATIONS:
        if col_name not in job_cols:
            conn.execute(f"ALTER TABLE training_jobs ADD COLUMN {col_name} {col_type}")


def init_db() -> None:
    from backend.system.storage_migration import reconcile_data_dir_paths

    db_path = get_db_path()
    conn = sqlite3.connect(db_path)
    try:
        conn.execute("PRAGMA journal_mode = WAL;")
        conn.execute("PRAGMA foreign_keys = ON;")
        conn.executescript(SCHEMA_SQL)
        _apply_migrations(conn)
        reconcile_data_dir_paths(conn)
        conn.commit()
    finally:
        conn.close()


@contextmanager
def get_conn(*, immediate: bool = False) -> Iterator[sqlite3.Connection]:
    conn = sqlite3.connect(
        get_db_path(),
        timeout=30.0,
        isolation_level=None if immediate else "",
    )
    conn.row_factory = sqlite3.Row
    try:
        conn.execute("PRAGMA busy_timeout = 30000;")
        conn.execute("PRAGMA foreign_keys = ON;")
        if immediate:
            conn.execute("BEGIN IMMEDIATE")
        yield conn
        if immediate:
            conn.execute("COMMIT")
        else:
            conn.commit()
    except Exception:
        if immediate:
            if conn.in_transaction:
                conn.execute("ROLLBACK")
        else:
            conn.rollback()
        raise
    finally:
        conn.close()
