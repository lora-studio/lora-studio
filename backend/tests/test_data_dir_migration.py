from __future__ import annotations

import sqlite3
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.config import get_data_dir, get_db_path
from backend.db import init_db
from backend.system.schemas import ActiveTaskInfo, ActiveTasksResponse
from backend.system.storage_migration import (
    _KEY_LAST_DATA_DIR,
    _rebase_path,
    estimate_portable_data_bytes,
    reconcile_data_dir_paths,
)


def _seed_dataset_and_job(db_path: Path, old_dir: Path, external_dir: Path, sibling_dir: Path):
    conn = sqlite3.connect(db_path)
    try:
        conn.execute(
            """
            INSERT INTO datasets (id, name, created_at, updated_at)
            VALUES ('ds1', 'Test DS', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')
            """
        )
        conn.execute(
            """
            INSERT INTO dataset_items (
                id, dataset_id, source_path, original_path, filename,
                width, height, aspect_ratio, thumb_path, sprite_path, created_at
            ) VALUES (?, 'ds1', ?, ?, 'a.png', 512, 512, 1.0, ?, ?, '2026-01-01T00:00:00Z')
            """,
            (
                "item_internal",
                str(old_dir / "projects" / "ds1" / "uploads" / "a.png"),
                str(old_dir / "projects" / "ds1" / "uploads" / "a_orig.png"),
                str(old_dir / "projects" / "ds1" / "thumbs" / "a.webp"),
                str(old_dir / "projects" / "ds1" / "thumbs" / "a_sprite.webp"),
            ),
        )
        conn.execute(
            """
            INSERT INTO dataset_items (
                id, dataset_id, source_path, original_path, filename,
                width, height, aspect_ratio, thumb_path, sprite_path, created_at
            ) VALUES (?, 'ds1', ?, ?, 'b.png', 512, 512, 1.0, ?, NULL, '2026-01-01T00:00:00Z')
            """,
            (
                "item_external",
                str(external_dir / "b.png"),
                str(sibling_dir / "b_orig.png"),
                str(old_dir / "projects" / "ds1" / "thumbs" / "b.webp"),
            ),
        )
        conn.execute(
            """
            INSERT INTO training_jobs (
                id, dataset_id, name, base_model, config_json,
                work_dir, output_path, created_at
            ) VALUES (?, 'ds1', 'Run 1', 'sdxl', '{}', ?, ?, '2026-01-01T00:00:00Z')
            """,
            (
                "job_internal",
                str(old_dir / "projects" / "ds1" / "jobs" / "job_internal"),
                str(
                    old_dir
                    / "projects"
                    / "ds1"
                    / "jobs"
                    / "job_internal"
                    / "output"
                    / "model.safetensors"
                ),
            ),
        )
        conn.execute(
            """
            INSERT INTO training_jobs (
                id, dataset_id, name, base_model, config_json,
                work_dir, output_path, created_at
            ) VALUES (?, 'ds1', 'Run 2', 'sdxl', '{}', ?, ?, '2026-01-01T00:00:00Z')
            """,
            (
                "job_external",
                str(sibling_dir / "jobs" / "job_external"),
                str(external_dir / "out.safetensors"),
            ),
        )
        conn.commit()
    finally:
        conn.close()


def test_reconcile_records_last_data_dir_on_fresh_db(tmp_path: Path, monkeypatch) -> None:
    data_dir = tmp_path / "lora_data"
    monkeypatch.setenv("LORA_STUDIO_DATA_DIR", str(data_dir))
    init_db()

    conn = sqlite3.connect(get_db_path())
    try:
        row = conn.execute(
            "SELECT value FROM app_settings WHERE key = ?", (_KEY_LAST_DATA_DIR,)
        ).fetchone()
        assert row is not None
        assert Path(str(row[0])).resolve() == data_dir.resolve()
    finally:
        conn.close()


def test_reconcile_rewrites_only_internal_paths_and_is_idempotent(
    tmp_path: Path, monkeypatch
) -> None:
    old_dir = tmp_path / "old_data"
    new_dir = tmp_path / "moved_data"
    external_dir = tmp_path / "external_photos"
    sibling_dir = tmp_path / "old_data2"
    old_dir.mkdir(exist_ok=True)
    new_dir.mkdir(exist_ok=True)

    monkeypatch.setenv("LORA_STUDIO_DATA_DIR", str(old_dir))
    init_db()
    _seed_dataset_and_job(get_db_path(), old_dir, external_dir, sibling_dir)

    # Simulate copying DB to the new data directory
    (new_dir / "system").mkdir(parents=True, exist_ok=True)
    (new_dir / "system" / "lora_studio.db").write_bytes(get_db_path().read_bytes())
    monkeypatch.setenv("LORA_STUDIO_DATA_DIR", str(new_dir))
    init_db()

    conn = sqlite3.connect(get_db_path())
    conn.row_factory = sqlite3.Row
    try:
        internal = conn.execute(
            "SELECT source_path, original_path, thumb_path, sprite_path "
            "FROM dataset_items WHERE id = 'item_internal'"
        ).fetchone()
        assert (
            Path(internal["source_path"])
            == new_dir.resolve() / "projects" / "ds1" / "uploads" / "a.png"
        )
        assert (
            Path(internal["original_path"])
            == new_dir.resolve() / "projects" / "ds1" / "uploads" / "a_orig.png"
        )
        assert (
            Path(internal["thumb_path"])
            == new_dir.resolve() / "projects" / "ds1" / "thumbs" / "a.webp"
        )
        assert (
            Path(internal["sprite_path"])
            == new_dir.resolve() / "projects" / "ds1" / "thumbs" / "a_sprite.webp"
        )

        external = conn.execute(
            "SELECT source_path, original_path, thumb_path, sprite_path "
            "FROM dataset_items WHERE id = 'item_external'"
        ).fetchone()
        assert external["source_path"] == str(external_dir / "b.png")
        assert external["original_path"] == str(sibling_dir / "b_orig.png")
        assert (
            Path(external["thumb_path"])
            == new_dir.resolve() / "projects" / "ds1" / "thumbs" / "b.webp"
        )
        assert external["sprite_path"] is None

        job_int = conn.execute(
            "SELECT work_dir, output_path FROM training_jobs WHERE id = 'job_internal'"
        ).fetchone()
        assert (
            Path(job_int["work_dir"])
            == new_dir.resolve() / "projects" / "ds1" / "jobs" / "job_internal"
        )
        assert (
            Path(job_int["output_path"])
            == new_dir.resolve()
            / "projects"
            / "ds1"
            / "jobs"
            / "job_internal"
            / "output"
            / "model.safetensors"
        )

        job_ext = conn.execute(
            "SELECT work_dir, output_path FROM training_jobs WHERE id = 'job_external'"
        ).fetchone()
        assert job_ext["work_dir"] == str(sibling_dir / "jobs" / "job_external")
        assert job_ext["output_path"] == str(external_dir / "out.safetensors")

        # Second run is a no-op
        assert reconcile_data_dir_paths(conn, new_dir) == 0
    finally:
        conn.close()


def test_rebase_path_case_insensitive(tmp_path: Path) -> None:
    old_root = tmp_path / "DataDir"
    new_root = tmp_path / "NewDriveData"
    raw_lower = str(tmp_path / "datadir" / "uploads" / "img.png")

    rebased = _rebase_path(raw_lower, old_root, new_root, case_insensitive=True)
    assert rebased == str(new_root.resolve(strict=False) / "uploads" / "img.png")

    sibling = str(tmp_path / "datadir2" / "uploads" / "img.png")
    assert _rebase_path(sibling, old_root, new_root, case_insensitive=True) == sibling


def test_estimate_portable_data_bytes_excludes_venvs_and_caches(tmp_path: Path) -> None:
    (tmp_path / "projects" / "p1" / "uploads").mkdir(parents=True)
    (tmp_path / "projects" / "p1" / "uploads" / "img.bin").write_bytes(b"a" * 100)
    (tmp_path / "projects" / "p1" / "jobs").mkdir(parents=True)
    (tmp_path / "projects" / "p1" / "jobs" / "ckpt.bin").write_bytes(b"b" * 200)
    (tmp_path / "system" / ".venv").mkdir(parents=True)
    (tmp_path / "system" / ".venv" / "huge.bin").write_bytes(b"x" * 5000)
    (tmp_path / "system" / "ml-venv").mkdir(parents=True)
    (tmp_path / "system" / "ml-venv" / "huge.bin").write_bytes(b"x" * 5000)
    (tmp_path / "system" / "engines").mkdir(parents=True)
    (tmp_path / "system" / "engines" / "huge.bin").write_bytes(b"x" * 5000)
    (tmp_path / "system" / "cache").mkdir(parents=True)
    (tmp_path / "system" / "cache" / "huge.bin").write_bytes(b"x" * 5000)
    (tmp_path / "system" / "logs").mkdir(parents=True)
    (tmp_path / "system" / "logs" / "huge.bin").write_bytes(b"x" * 5000)

    assert estimate_portable_data_bytes(tmp_path) == 300


def test_prepare_migration_endpoint_flushes_wal_and_reports_size() -> None:
    from backend.app import app

    data_dir = get_data_dir()
    (data_dir / "projects" / "p1" / "uploads").mkdir(parents=True, exist_ok=True)
    (data_dir / "projects" / "p1" / "uploads" / "sample.bin").write_bytes(b"1" * 1024)
    (data_dir / "system" / "cache").mkdir(parents=True, exist_ok=True)
    (data_dir / "system" / "cache" / "ignored.bin").write_bytes(b"2" * 8192)

    with TestClient(app) as client:
        resp = client.post("/api/system/storage/prepare-migration")

    assert resp.status_code == 200
    body = resp.json()
    assert body["ready"] is True
    assert Path(body["data_dir"]).resolve() == data_dir.resolve()
    assert body["estimated_copy_bytes"] >= 1024
    assert body["estimated_copy_bytes"] < 8192 + 1024 + get_db_path().stat().st_size
    assert body["required_target_bytes"] == body["estimated_copy_bytes"] + 512 * 1024 * 1024

    wal_path = data_dir / "system" / "lora_studio.db-wal"
    if wal_path.exists():
        assert wal_path.stat().st_size == 0


def test_prepare_migration_blocks_when_active_tasks_exist(monkeypatch: pytest.MonkeyPatch) -> None:
    from backend.app import app
    from backend.system import storage_migration

    fake_task = ActiveTaskInfo(
        kind="training",
        id="job-1",
        label="Training Run",
        subtitle="sdxl",
        detail="Step 10/100",
    )
    monkeypatch.setattr(
        storage_migration,
        "collect_active_tasks",
        lambda: ActiveTasksResponse(has_active_tasks=True, tasks=[fake_task]),
    )

    with TestClient(app) as client:
        resp = client.post("/api/system/storage/prepare-migration")

    assert resp.status_code == 200
    body = resp.json()
    assert body["ready"] is False
    assert body["block_reason"]
    assert len(body["active_tasks"]) == 1
    assert body["active_tasks"][0]["id"] == "job-1"
