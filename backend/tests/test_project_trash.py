from __future__ import annotations

import io
import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

from backend.config import (
    get_job_work_dir,
    get_project_dir,
    get_project_thumbs_dir,
    get_project_uploads_dir,
)
from backend.dataset.service.trash import purge_expired_trashed_datasets
from backend.db import get_conn


def _png_bytes(color: tuple[int, int, int] = (80, 120, 200)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (128, 128), color).save(buf, format="PNG")
    return buf.getvalue()


def _create_dataset_with_upload(client: TestClient, name: str) -> tuple[str, str]:
    ds = client.post("/api/datasets", json={"name": name}).json()
    ds_id = str(ds["id"])
    up = client.post(
        f"/api/datasets/{ds_id}/upload",
        files=[("files", ("sample.png", _png_bytes(), "image/png"))],
    )
    assert up.status_code == 200
    item_id = str(up.json()["items"][0]["id"])
    thumb_resp = client.get(f"/api/datasets/{ds_id}/items/{item_id}/thumb")
    assert thumb_resp.status_code == 200
    return ds_id, item_id


def _insert_training_job(
    ds_id: str,
    job_id: str,
    *,
    status: str = "completed",
    work_dir: Path | None = None,
) -> Path:
    resolved_work_dir = work_dir or get_job_work_dir(ds_id, job_id)
    resolved_work_dir.mkdir(parents=True, exist_ok=True)
    (resolved_work_dir / "checkpoint.safetensors").write_bytes(b"weights" * 64)
    now = datetime.now(UTC).isoformat()
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO training_jobs (
                id, dataset_id, name, engine, base_model, status, config_json,
                yaml_config, work_dir, current_step, total_steps, created_at
            ) VALUES (?, ?, ?, 'ai-toolkit', 'sdxl', ?, ?, '', ?, 0, 100, ?)
            """,
            (
                job_id,
                ds_id,
                f"Job {job_id}",
                status,
                json.dumps({"dataset_id": ds_id, "name": f"Job {job_id}"}),
                str(resolved_work_dir),
                now,
            ),
        )
    return resolved_work_dir


def test_permanent_delete_removes_training_job_work_dirs_and_preserves_external_files(
    api_client: TestClient, tmp_path: Path
) -> None:
    ds_id, _ = _create_dataset_with_upload(api_client, "Job Cleanup Project")

    external_dir = tmp_path / "external_photos"
    external_dir.mkdir(parents=True, exist_ok=True)
    external_file = external_dir / "keep_me.png"
    external_file.write_bytes(_png_bytes((200, 90, 40)))
    imp = api_client.post(
        f"/api/datasets/{ds_id}/import-folder",
        json={"folder_path": str(external_dir), "recursive": False},
    )
    assert imp.status_code == 200
    assert imp.json()["imported_count"] == 1

    job_dir = _insert_training_job(ds_id, "job_cleanup_001", status="completed")
    project_dir = get_project_dir(ds_id, create=False)
    uploads_dir = get_project_uploads_dir(ds_id, create=False)
    thumbs_dir = get_project_thumbs_dir(ds_id, create=False)
    assert uploads_dir.is_dir()
    assert thumbs_dir.is_dir()
    assert job_dir.is_dir()

    perm = api_client.delete(f"/api/datasets/{ds_id}/permanent")
    assert perm.status_code == 200
    body = perm.json()
    assert body["purged_count"] == 1
    assert body["freed_bytes"] > 0

    assert not project_dir.exists()
    assert not uploads_dir.exists()
    assert not thumbs_dir.exists()
    assert not job_dir.exists()
    assert external_file.is_file()


def test_soft_delete_moves_to_trash_and_hides_from_active_lists(
    api_client: TestClient, tmp_path: Path
) -> None:
    ds_id, _ = _create_dataset_with_upload(api_client, "Soft Delete Project")
    pinned = api_client.patch(f"/api/datasets/{ds_id}", json={"pinned": True})
    assert pinned.status_code == 200
    assert pinned.json()["pinned"] is True

    job_dir = _insert_training_job(ds_id, "job_soft_001", status="completed")
    uploads_dir = get_project_uploads_dir(ds_id, create=False)
    thumbs_dir = get_project_thumbs_dir(ds_id, create=False)

    del_resp = api_client.delete(f"/api/datasets/{ds_id}")
    assert del_resp.status_code == 204

    assert api_client.get("/api/datasets").json() == []
    assert api_client.get(f"/api/datasets/{ds_id}").status_code == 404
    assert api_client.get("/api/training/jobs").json() == []
    assert api_client.get("/api/training/jobs/job_soft_001").status_code == 404

    assert uploads_dir.is_dir()
    assert thumbs_dir.is_dir()
    assert job_dir.is_dir()

    trash_resp = api_client.get("/api/datasets/trash")
    assert trash_resp.status_code == 200
    trash = trash_resp.json()
    assert trash["total_count"] == 1
    assert trash["trash_enabled"] is True
    assert trash["retention_days"] == 30
    assert trash["total_size_bytes"] > 0

    entry = trash["items"][0]
    assert entry["id"] == ds_id
    assert entry["pinned"] is False
    assert entry["deleted_at"]
    assert entry["expires_at"]
    assert entry["days_remaining"] == 30
    assert entry["size_bytes"] > 0


def test_restore_from_trash_recovers_dataset_and_jobs(api_client: TestClient) -> None:
    ds_id, _ = _create_dataset_with_upload(api_client, "Restore Project")
    _insert_training_job(ds_id, "job_restore_001", status="completed")

    assert api_client.delete(f"/api/datasets/{ds_id}").status_code == 204
    assert api_client.get("/api/datasets").json() == []
    assert api_client.get("/api/training/jobs").json() == []

    restored = api_client.post(f"/api/datasets/{ds_id}/restore")
    assert restored.status_code == 200
    assert restored.json()["id"] == ds_id

    active_ids = [d["id"] for d in api_client.get("/api/datasets").json()]
    assert ds_id in active_ids
    job_ids = [j["id"] for j in api_client.get("/api/training/jobs").json()]
    assert "job_restore_001" in job_ids
    assert api_client.get("/api/datasets/trash").json()["total_count"] == 0


def test_delete_blocked_when_training_job_active(api_client: TestClient) -> None:
    ds_id, _ = _create_dataset_with_upload(api_client, "Busy Project")
    _insert_training_job(ds_id, "job_running_001", status="running")

    soft_resp = api_client.delete(f"/api/datasets/{ds_id}")
    assert soft_resp.status_code == 409

    perm_resp = api_client.delete(f"/api/datasets/{ds_id}/permanent")
    assert perm_resp.status_code == 409


def test_empty_trash_purges_all_trashed_and_leaves_active_untouched(
    api_client: TestClient, tmp_path: Path
) -> None:
    active_id, _ = _create_dataset_with_upload(api_client, "Active Keep")
    trash_a, _ = _create_dataset_with_upload(api_client, "Trash A")
    trash_b, _ = _create_dataset_with_upload(api_client, "Trash B")
    job_a = _insert_training_job(trash_a, "job_trash_a", status="completed")

    assert api_client.delete(f"/api/datasets/{trash_a}").status_code == 204
    assert api_client.delete(f"/api/datasets/{trash_b}").status_code == 204

    emptied = api_client.post("/api/datasets/trash/empty")
    assert emptied.status_code == 200
    assert emptied.json()["purged_count"] == 2
    assert emptied.json()["freed_bytes"] > 0

    assert api_client.get("/api/datasets/trash").json()["total_count"] == 0
    assert not get_project_dir(trash_a, create=False).exists()
    assert not get_project_dir(trash_b, create=False).exists()
    assert not job_a.exists()
    assert get_project_uploads_dir(active_id, create=False).is_dir()
    assert [d["id"] for d in api_client.get("/api/datasets").json()] == [active_id]


def test_trash_disabled_setting_hard_deletes_immediately(
    api_client: TestClient, tmp_path: Path
) -> None:
    upd = api_client.patch(
        "/api/system/settings",
        json={"trash_enabled": False, "trash_retention_days": 14},
    )
    assert upd.status_code == 200
    assert upd.json()["trash_enabled"] is False
    assert upd.json()["trash_retention_days"] == 14

    ds_id, _ = _create_dataset_with_upload(api_client, "Direct Delete")
    job_dir = _insert_training_job(ds_id, "job_direct_001", status="completed")

    assert api_client.delete(f"/api/datasets/{ds_id}").status_code == 204
    assert api_client.get("/api/datasets/trash").json()["total_count"] == 0
    assert not get_project_dir(ds_id, create=False).exists()
    assert not job_dir.exists()


def test_auto_purge_expired_trashed_datasets(api_client: TestClient, tmp_path: Path) -> None:
    api_client.patch("/api/system/settings", json={"trash_retention_days": 14})
    old_id, _ = _create_dataset_with_upload(api_client, "Expired Project")
    fresh_id, _ = _create_dataset_with_upload(api_client, "Fresh Project")

    assert api_client.delete(f"/api/datasets/{old_id}").status_code == 204
    assert api_client.delete(f"/api/datasets/{fresh_id}").status_code == 204

    old_ts = (datetime.now(UTC) - timedelta(days=15)).isoformat()
    fresh_ts = (datetime.now(UTC) - timedelta(days=5)).isoformat()
    with get_conn() as conn:
        conn.execute("UPDATE datasets SET deleted_at = ? WHERE id = ?", (old_ts, old_id))
        conn.execute("UPDATE datasets SET deleted_at = ? WHERE id = ?", (fresh_ts, fresh_id))

    # When retention_days == 0 (never), nothing is purged
    api_client.patch("/api/system/settings", json={"trash_retention_days": 0})
    never_result = purge_expired_trashed_datasets()
    assert never_result.purged_count == 0
    assert api_client.get("/api/datasets/trash").json()["total_count"] == 2

    # When retention_days == 14, only the 15-day-old project is purged
    api_client.patch("/api/system/settings", json={"trash_retention_days": 14})
    result = purge_expired_trashed_datasets()
    assert result.purged_count == 1
    assert result.freed_bytes > 0
    assert not get_project_dir(old_id, create=False).exists()
    assert get_project_uploads_dir(fresh_id, create=False).is_dir()

    remaining = [item["id"] for item in api_client.get("/api/datasets/trash").json()["items"]]
    assert remaining == [fresh_id]


def test_empty_trash_and_purge_do_not_delete_concurrently_restored_dataset(
    api_client: TestClient, tmp_path: Path, monkeypatch
) -> None:
    import backend.dataset.service.trash as trash_mod

    ds_id, _ = _create_dataset_with_upload(api_client, "Restore Race Project")
    assert api_client.delete(f"/api/datasets/{ds_id}").status_code == 204

    orig_perm_delete = trash_mod.permanently_delete_dataset

    def _restore_then_delete(target_id: str, **kwargs: bool) -> tuple[bool, int]:
        trash_mod.restore_dataset(target_id)
        return orig_perm_delete(target_id, **kwargs)

    monkeypatch.setattr(trash_mod, "permanently_delete_dataset", _restore_then_delete)

    emptied = trash_mod.empty_trash()
    assert emptied.purged_count == 0
    assert api_client.get(f"/api/datasets/{ds_id}").status_code == 200
    assert get_project_uploads_dir(ds_id, create=False).is_dir()
