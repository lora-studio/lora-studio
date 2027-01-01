from __future__ import annotations

import io
import json
from datetime import UTC, datetime
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

from backend.config import get_job_work_dir, get_project_dir
from backend.db import get_conn


def _png_bytes(color: tuple[int, int, int] = (80, 120, 200)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), color).save(buf, format="PNG")
    return buf.getvalue()


def _create_dataset_with_upload(client: TestClient, name: str) -> str:
    ds = client.post("/api/datasets", json={"name": name}).json()
    ds_id = str(ds["id"])
    up = client.post(
        f"/api/datasets/{ds_id}/upload",
        files=[("files", ("sample.png", _png_bytes(), "image/png"))],
    )
    assert up.status_code == 200
    return ds_id


def _insert_training_job(ds_id: str, job_id: str, *, status: str) -> Path:
    work_dir = get_job_work_dir(ds_id, job_id)
    work_dir.mkdir(parents=True, exist_ok=True)
    (work_dir / "checkpoint.safetensors").write_bytes(b"weights" * 32)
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
                str(work_dir),
                now,
            ),
        )
    return work_dir


def test_batch_pin_and_unpin_datasets(api_client: TestClient) -> None:
    ds_a = _create_dataset_with_upload(api_client, "Pin A")
    ds_b = _create_dataset_with_upload(api_client, "Pin B")

    pin_res = api_client.post(
        "/api/datasets/batch/pin",
        json={"dataset_ids": [ds_a, ds_b, ds_a, "missing-id"], "pinned": True},
    )
    assert pin_res.status_code == 200
    body = pin_res.json()
    assert body["succeeded_ids"] == [ds_a, ds_b]
    assert len(body["failed"]) == 1
    assert body["failed"][0]["dataset_id"] == "missing-id"

    assert api_client.get(f"/api/datasets/{ds_a}").json()["pinned"] is True
    assert api_client.get(f"/api/datasets/{ds_b}").json()["pinned"] is True

    unpin_res = api_client.post(
        "/api/datasets/batch/pin",
        json={"dataset_ids": [ds_a, ds_b], "pinned": False},
    )
    assert unpin_res.status_code == 200
    assert unpin_res.json()["succeeded_ids"] == [ds_a, ds_b]
    assert unpin_res.json()["failed"] == []
    assert api_client.get(f"/api/datasets/{ds_a}").json()["pinned"] is False
    assert api_client.get(f"/api/datasets/{ds_b}").json()["pinned"] is False


def test_batch_delete_soft_skips_busy_and_permanent_frees_space(
    api_client: TestClient,
) -> None:
    ds_free = _create_dataset_with_upload(api_client, "Delete Free")
    ds_busy = _create_dataset_with_upload(api_client, "Delete Busy")
    ds_perm = _create_dataset_with_upload(api_client, "Delete Perm")

    _insert_training_job(ds_busy, "job_busy_001", status="running")
    _insert_training_job(ds_perm, "job_perm_001", status="completed")
    perm_dir = get_project_dir(ds_perm, create=False)
    assert perm_dir.is_dir()

    soft_res = api_client.post(
        "/api/datasets/batch/delete",
        json={"dataset_ids": [ds_free, ds_busy, "missing-id"], "permanent": False},
    )
    assert soft_res.status_code == 200
    soft_body = soft_res.json()
    assert soft_body["succeeded_ids"] == [ds_free]
    failed_ids = {entry["dataset_id"] for entry in soft_body["failed"]}
    assert failed_ids == {ds_busy, "missing-id"}

    active_ids = {d["id"] for d in api_client.get("/api/datasets").json()}
    assert ds_free not in active_ids
    assert ds_busy in active_ids

    trashed_ids = {d["id"] for d in api_client.get("/api/datasets/trash").json()["items"]}
    assert ds_free in trashed_ids

    perm_res = api_client.post(
        "/api/datasets/batch/delete",
        json={"dataset_ids": [ds_perm], "permanent": True},
    )
    assert perm_res.status_code == 200
    perm_body = perm_res.json()
    assert perm_body["succeeded_ids"] == [ds_perm]
    assert perm_body["failed"] == []
    assert perm_body["freed_bytes"] > 0
    assert not perm_dir.exists()


def test_batch_restore_and_permanent_delete_trashed(api_client: TestClient) -> None:
    ds_restore_a = _create_dataset_with_upload(api_client, "Restore A")
    ds_restore_b = _create_dataset_with_upload(api_client, "Restore B")
    ds_purge_a = _create_dataset_with_upload(api_client, "Purge A")
    ds_active = _create_dataset_with_upload(api_client, "Still Active")

    _insert_training_job(ds_purge_a, "job_purge_001", status="completed")
    purge_dir = get_project_dir(ds_purge_a, create=False)

    assert (
        api_client.post(
            "/api/datasets/batch/delete",
            json={"dataset_ids": [ds_restore_a, ds_restore_b, ds_purge_a]},
        ).status_code
        == 200
    )

    restore_res = api_client.post(
        "/api/datasets/trash/batch/restore",
        json={"dataset_ids": [ds_restore_a, ds_restore_b, ds_active, "missing-id"]},
    )
    assert restore_res.status_code == 200
    r_body = restore_res.json()
    assert r_body["succeeded_ids"] == [ds_restore_a, ds_restore_b]
    assert {entry["dataset_id"] for entry in r_body["failed"]} == {ds_active, "missing-id"}

    active_ids = {d["id"] for d in api_client.get("/api/datasets").json()}
    assert {ds_restore_a, ds_restore_b, ds_active}.issubset(active_ids)

    purge_res = api_client.post(
        "/api/datasets/trash/batch/permanent-delete",
        json={"dataset_ids": [ds_purge_a, ds_active, "missing-id"]},
    )
    assert purge_res.status_code == 200
    p_body = purge_res.json()
    assert p_body["succeeded_ids"] == [ds_purge_a]
    assert p_body["freed_bytes"] > 0
    assert {entry["dataset_id"] for entry in p_body["failed"]} == {ds_active, "missing-id"}
    assert not purge_dir.exists()
    assert api_client.get(f"/api/datasets/{ds_active}").status_code == 200
