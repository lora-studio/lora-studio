from __future__ import annotations

import io
import json
from datetime import UTC, datetime
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

from backend.config import (
    get_data_dir,
    get_job_work_dir,
    get_project_dir,
    get_project_jobs_dir,
    get_project_thumbs_dir,
    get_project_uploads_dir,
    get_projects_dir,
    is_managed_job_dir,
)
from backend.db import get_conn
from backend.runners.jobs.storage import delete_job_record
from backend.system.storage import clean_storage_caches, get_storage_overview


def _png_bytes(color: tuple[int, int, int] = (90, 140, 210)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), color).save(buf, format="PNG")
    return buf.getvalue()


def _create_project_with_media(client: TestClient, name: str) -> tuple[str, str]:
    resp = client.post(
        "/api/datasets",
        json={"name": name, "description": "Описание проекта", "trigger_word": "tok"},
    )
    assert resp.status_code == 201
    ds_id = str(resp.json()["id"])

    up = client.post(
        f"/api/datasets/{ds_id}/upload",
        files=[("files", ("sample.png", _png_bytes(), "image/png"))],
    )
    assert up.status_code == 200
    item_id = str(up.json()["items"][0]["id"])

    thumb = client.get(f"/api/datasets/{ds_id}/items/{item_id}/thumb")
    assert thumb.status_code == 200
    return ds_id, item_id


def _insert_job(ds_id: str, job_id: str, *, status: str = "completed") -> Path:
    work_dir = get_job_work_dir(ds_id, job_id)
    (work_dir / "output").mkdir(parents=True, exist_ok=True)
    (work_dir / "output" / "lora.safetensors").write_bytes(b"weights" * 32)
    now = datetime.now(UTC).isoformat()
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO training_jobs (
                id, dataset_id, name, engine, base_model, status, config_json,
                yaml_config, work_dir, current_step, total_steps, created_at
            ) VALUES (?, ?, ?, 'ai-toolkit', 'sdxl', ?, ?, '', ?, 0, 10, ?)
            """,
            (
                job_id,
                ds_id,
                f"Run {job_id}",
                status,
                json.dumps({"dataset_id": ds_id, "name": f"Run {job_id}"}),
                str(work_dir),
                now,
            ),
        )
    return work_dir


def test_root_data_dir_contains_only_projects_and_system(api_client: TestClient) -> None:
    ds_id, _ = _create_project_with_media(api_client, "Киберпанк Портреты")
    job_dir = _insert_job(ds_id, "job_root_01")

    root_entries = {p.name for p in get_data_dir().iterdir()}
    assert root_entries == {"projects", "system"}

    project_dir = get_project_dir(ds_id, create=False)
    assert (project_dir / "project.json").is_file()
    assert get_project_uploads_dir(ds_id, create=False).is_dir()
    assert get_project_thumbs_dir(ds_id, create=False).is_dir()
    assert job_dir.is_dir()
    assert job_dir == get_project_jobs_dir(ds_id, create=False) / "job_root_01"

    system_dir = get_data_dir() / "system"
    assert (system_dir / "lora_studio.db").is_file()


def test_project_json_created_and_updated_with_unicode(api_client: TestClient) -> None:
    ds_id, _ = _create_project_with_media(api_client, "Мой Проект")
    meta_path = get_project_dir(ds_id, create=False) / "project.json"
    assert meta_path.is_file()

    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    assert meta["id"] == ds_id
    assert meta["name"] == "Мой Проект"
    assert meta["description"] == "Описание проекта"
    assert meta["trigger_word"] == "tok"
    assert meta["modality"] == "image"
    assert meta["created_at"]
    assert meta["updated_at"]

    upd = api_client.patch(
        f"/api/datasets/{ds_id}",
        json={"name": "Обновлённое имя", "trigger_word": "newtok"},
    )
    assert upd.status_code == 200
    updated_meta = json.loads(meta_path.read_text(encoding="utf-8"))
    assert updated_meta["name"] == "Обновлённое имя"
    assert updated_meta["trigger_word"] == "newtok"


def test_is_managed_job_dir_strict_containment(tmp_path: Path) -> None:
    projects_dir = get_projects_dir()
    valid = get_job_work_dir("ds_a", "job_1")
    assert is_managed_job_dir(valid) is True

    assert is_managed_job_dir(projects_dir) is False
    assert is_managed_job_dir(get_project_dir("ds_a")) is False
    assert is_managed_job_dir(get_project_jobs_dir("ds_a")) is False
    assert is_managed_job_dir(get_project_uploads_dir("ds_a") / "batch_1") is False
    assert is_managed_job_dir(valid / "output") is False
    assert is_managed_job_dir(tmp_path / "external" / "ds_a" / "jobs" / "job_1") is False


def test_delete_single_job_keeps_project_files_intact(api_client: TestClient) -> None:
    ds_id, _ = _create_project_with_media(api_client, "Keep Project")
    job_dir = _insert_job(ds_id, "job_single_01")
    assert job_dir.is_dir()

    assert delete_job_record("job_single_01", None) is True
    assert not job_dir.exists()
    assert get_project_dir(ds_id, create=False).is_dir()
    assert (get_project_dir(ds_id, create=False) / "project.json").is_file()
    assert get_project_uploads_dir(ds_id, create=False).is_dir()
    assert get_project_thumbs_dir(ds_id, create=False).is_dir()


def test_permanent_project_delete_removes_entire_project_dir(api_client: TestClient) -> None:
    ds_id, _ = _create_project_with_media(api_client, "Remove Project")
    job_dir = _insert_job(ds_id, "job_perm_01")
    project_dir = get_project_dir(ds_id, create=False)
    assert project_dir.is_dir()
    assert job_dir.is_dir()

    resp = api_client.delete(f"/api/datasets/{ds_id}/permanent")
    assert resp.status_code == 200
    assert not project_dir.exists()


def test_orphan_job_detection_and_cleanup_under_projects(api_client: TestClient) -> None:
    ds_id, _ = _create_project_with_media(api_client, "Orphan Host")
    kept_job = _insert_job(ds_id, "job_kept_01")
    orphan_job = get_job_work_dir(ds_id, "job_orphan_01")
    (orphan_job / "stale.bin").write_bytes(b"z" * 256)

    overview = get_storage_overview()
    assert overview.summary.projects_active_count == 1
    assert overview.summary.projects_active_bytes > 0
    orphan_item = next(c for c in overview.cleanable_caches if c.id == "orphaned_jobs")
    assert orphan_item.item_count == 1
    assert orphan_item.bytes == 256

    res = clean_storage_caches(["orphaned_jobs"])
    assert res.deleted_items == ["orphaned_jobs"]
    assert res.freed_bytes == 256
    assert not orphan_job.exists()
    assert kept_job.is_dir()
