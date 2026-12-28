from __future__ import annotations

import os
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.config import (
    get_data_dir,
    get_jobs_dir,
    get_pip_cache_dir,
    get_upscale_previews_dir,
    get_uv_cache_dir,
)
from backend.db import get_conn, init_db
from backend.system.models.storage import set_managed_models_dir
from backend.system.schemas import ActiveTaskInfo, ActiveTasksResponse
from backend.system.storage import (
    clean_job_artifacts,
    clean_storage_caches,
    delete_managed_hf_models,
    get_storage_overview,
    is_valid_hf_repo_id,
    resolve_training_hf_repo,
    resolve_worker_hf_repo,
    scan_managed_hf_models,
    touch_model_usage,
)
from backend.system.storage import cleanup as cleanup_mod
from backend.system.storage import model_usage as model_usage_mod
from backend.system.storage import overview as overview_mod


def _make_hf_repo(
    hf_home: Path,
    repo_id: str,
    *,
    blob_bytes: int = 1024,
    incomplete_bytes: int = 0,
    age_days: int = 0,
) -> Path:
    org, name = repo_id.split("/", 1)
    repo_dir = hf_home / "hub" / f"models--{org}--{name}"
    blobs_dir = repo_dir / "blobs"
    refs_dir = repo_dir / "refs"
    blobs_dir.mkdir(parents=True, exist_ok=True)
    refs_dir.mkdir(parents=True, exist_ok=True)
    weight = blobs_dir / "sha256_weight"
    weight.write_bytes(b"w" * blob_bytes)
    ref = refs_dir / "main"
    ref.write_text("deadbeef", encoding="utf-8")
    if incomplete_bytes > 0:
        inc = blobs_dir / "sha256_part.incomplete"
        inc.write_bytes(b"p" * incomplete_bytes)
    if age_days > 0:
        old_ts = time.time() - age_days * 86400
        for p in (weight, ref, refs_dir, repo_dir):
            os.utime(p, (old_ts, old_ts))
    return repo_dir


def _insert_dataset(ds_id: str = "ds_storage", name: str = "Storage DS") -> None:
    now = datetime.now(UTC).isoformat()
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO datasets (id, name, created_at, updated_at)
            VALUES (?, ?, ?, ?)
            """,
            (ds_id, name, now, now),
        )


def _insert_job(
    job_id: str,
    dataset_id: str,
    *,
    status: str = "completed",
    base_model: str = "sdxl",
    total_steps: int = 1000,
    work_dir: Path,
    output_path: Path | None = None,
) -> None:
    now = datetime.now(UTC).isoformat()
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO training_jobs (
                id, dataset_id, name, engine, base_model, status,
                config_json, yaml_config, work_dir, current_step, total_steps,
                output_path, created_at, finished_at
            ) VALUES (?, ?, ?, 'ai-toolkit', ?, ?, '{}', '', ?, ?, ?, ?, ?, ?)
            """,
            (
                job_id,
                dataset_id,
                f"Job {job_id}",
                base_model,
                status,
                str(work_dir),
                total_steps,
                total_steps,
                str(output_path) if output_path is not None else None,
                now,
                now if status == "completed" else None,
            ),
        )


def _set_active_tasks(monkeypatch: pytest.MonkeyPatch, tasks: list[ActiveTaskInfo]) -> None:
    resp = ActiveTasksResponse(has_active_tasks=bool(tasks), tasks=tasks)
    monkeypatch.setattr("backend.system.tasks.collect_active_tasks", lambda: resp)
    monkeypatch.setattr(overview_mod, "collect_active_tasks", lambda: resp)
    monkeypatch.setattr(cleanup_mod, "collect_active_tasks", lambda: resp)


def test_model_usage_validation_and_case_insensitive_upsert(tmp_path: Path) -> None:
    assert is_valid_hf_repo_id("black-forest-labs/FLUX.1-dev") is True
    assert is_valid_hf_repo_id("C:\\models\\flux.safetensors") is False
    assert is_valid_hf_repo_id("org/../evil") is False
    assert is_valid_hf_repo_id("only-one-segment") is False
    assert is_valid_hf_repo_id("") is False

    touch_model_usage("C:\\local\\model.safetensors", "training")
    touch_model_usage("Org/MyModel", "autotag")
    touch_model_usage("org/mymodel", "training")

    usage = model_usage_mod.get_model_usage_map()
    assert list(usage.keys()) == ["org/mymodel"]
    _, count, ctx = usage["org/mymodel"]
    assert count == 2
    assert ctx == "training"


def test_resolve_worker_and_training_hf_repos() -> None:
    assert resolve_worker_hf_repo("autotag", "florence2") == "microsoft/Florence-2-base"
    assert resolve_worker_hf_repo("autotag", "heuristic") is None
    assert resolve_worker_hf_repo("video_caption", "qwen25vl3b") == "Qwen/Qwen2.5-VL-3B-Instruct"
    assert resolve_worker_hf_repo("autocrop", "yolo_face") == "deepghs/yolo-face"
    assert resolve_worker_hf_repo("upscale", "realesrgan_x2") == "ai-forever/Real-ESRGAN"
    assert resolve_worker_hf_repo("upscale", "lanczos") is None

    assert resolve_training_hf_repo("custom", "org/custom-repo") == "org/custom-repo"
    assert resolve_training_hf_repo("custom", "C:\\local\\ckpt.safetensors") is None
    assert resolve_training_hf_repo("sdxl") is not None


def test_scan_and_delete_managed_hf_models(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    managed_hf = tmp_path / "managed_hf"
    managed_hf.mkdir()
    external_hf = tmp_path / "external_hf"
    external_hf.mkdir()
    set_managed_models_dir(str(managed_hf))

    img_repo = _make_hf_repo(
        managed_hf,
        "stabilityai/stable-diffusion-xl-base-1.0",
        blob_bytes=4096,
        incomplete_bytes=512,
        age_days=45,
    )
    active_repo = _make_hf_repo(
        managed_hf,
        "Qwen/Qwen2.5-VL-3B-Instruct",
        blob_bytes=2048,
        age_days=2,
    )
    external_repo = _make_hf_repo(
        external_hf,
        "outside/ShouldStay",
        blob_bytes=1024,
    )

    # Mark active_repo as currently used by an active autotag task
    _set_active_tasks(
        monkeypatch,
        [
            ActiveTaskInfo(
                kind="autotag",
                id="ds1",
                label="DS1",
                subtitle="qwen25vl3b",
                detail="Running",
            )
        ],
    )

    # Seed model_usage for img_repo 95 days ago
    old_used = (datetime.now(UTC) - timedelta(days=95)).isoformat()
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO model_usage (repo_id, last_used_at, use_count, last_context)
            VALUES (?, ?, 3, 'training')
            """,
            ("stabilityai/stable-diffusion-xl-base-1.0", old_used),
        )
        conn.execute(
            """
            INSERT INTO model_paths (id, path, label, source, enabled, created_at)
            VALUES ('p1', ?, 'Managed', 'hf_cache', 1, ?)
            """,
            (str(managed_hf), old_used),
        )
        conn.execute(
            """
            INSERT INTO indexed_models (
                id, path, filename, source_path_id, format, architecture,
                component, precision, size_bytes, mtime, hf_repo, indexed_at
            ) VALUES ('m1', ?, 'model.safetensors', 'p1', 'diffusers', 'sdxl',
                      'diffusers_pipeline', 'fp16', 4096, 0, ?, ?)
            """,
            (
                str(img_repo / "snapshots" / "abc"),
                "stabilityai/stable-diffusion-xl-base-1.0",
                old_used,
            ),
        )

    models = scan_managed_hf_models()
    by_id = {m.repo_id: m for m in models}
    assert set(by_id.keys()) == {
        "stabilityai/stable-diffusion-xl-base-1.0",
        "Qwen/Qwen2.5-VL-3B-Instruct",
    }
    assert by_id["stabilityai/stable-diffusion-xl-base-1.0"].category == "image_models"
    assert by_id["stabilityai/stable-diffusion-xl-base-1.0"].incomplete_bytes == 512
    assert by_id["stabilityai/stable-diffusion-xl-base-1.0"].days_since_used >= 94
    assert by_id["stabilityai/stable-diffusion-xl-base-1.0"].use_count == 3
    assert by_id["Qwen/Qwen2.5-VL-3B-Instruct"].in_use is True

    result = delete_managed_hf_models(
        [
            "stabilityai/stable-diffusion-xl-base-1.0",
            "Qwen/Qwen2.5-VL-3B-Instruct",
            "outside/ShouldStay",
            "../escape",
        ]
    )
    assert result.deleted_count == 1
    assert result.deleted_items == ["stabilityai/stable-diffusion-xl-base-1.0"]
    assert result.freed_bytes == 4096 + 512 + len(b"deadbeef")
    assert not img_repo.exists()
    assert active_repo.exists()
    assert external_repo.exists()
    assert any("currently in use" in s for s in result.skipped_items)
    assert any("outside/ShouldStay" in s for s in result.skipped_items)

    with get_conn() as conn:
        assert conn.execute("SELECT COUNT(*) FROM indexed_models").fetchone()[0] == 0
        assert conn.execute("SELECT COUNT(*) FROM model_usage").fetchone()[0] == 0


def test_clean_storage_caches_and_active_guards(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    managed_hf = tmp_path / "hf_cache"
    managed_hf.mkdir()
    set_managed_models_dir(str(managed_hf))
    _make_hf_repo(managed_hf, "org/model-a", blob_bytes=100, incomplete_bytes=333)

    (get_uv_cache_dir() / "wheel.whl").write_bytes(b"u" * 200)
    (get_pip_cache_dir() / "pkg.whl").write_bytes(b"p" * 150)
    (get_upscale_previews_dir() / "sess").mkdir(parents=True, exist_ok=True)
    (get_upscale_previews_dir() / "sess" / "out.png").write_bytes(b"i" * 250)

    _insert_dataset("ds_keep")
    kept_job_dir = get_jobs_dir() / "job_keep"
    kept_job_dir.mkdir(parents=True, exist_ok=True)
    (kept_job_dir / "keep.txt").write_bytes(b"k" * 50)
    _insert_job("job_keep", "ds_keep", status="completed", work_dir=kept_job_dir)

    orphan_dir = get_jobs_dir() / "job_orphan"
    orphan_dir.mkdir(parents=True, exist_ok=True)
    (orphan_dir / "stale.bin").write_bytes(b"o" * 400)

    # While installer is active, uv_cache & pip_cache must be skipped
    _set_active_tasks(
        monkeypatch,
        [ActiveTaskInfo(kind="runtime_install", id="ml-runtime", label="Install", detail="...")],
    )
    res_blocked = clean_storage_caches(["uv_cache", "pip_cache", "upscale_previews"])
    assert res_blocked.deleted_items == ["upscale_previews"]
    assert res_blocked.freed_bytes == 250
    assert (get_uv_cache_dir() / "wheel.whl").is_file()
    assert (get_pip_cache_dir() / "pkg.whl").is_file()
    assert any(s.startswith("uv_cache:") for s in res_blocked.skipped_items)
    assert any(s.startswith("pip_cache:") for s in res_blocked.skipped_items)

    # Once idle, clean everything else; DB-referenced job stays intact
    _set_active_tasks(monkeypatch, [])
    res_all = clean_storage_caches(None)
    assert set(res_all.deleted_items) == {"uv_cache", "pip_cache", "hf_incomplete", "orphaned_jobs"}
    assert res_all.freed_bytes == 200 + 150 + 333 + 400
    assert kept_job_dir.is_dir()
    assert not orphan_dir.exists()
    assert get_uv_cache_dir().is_dir()
    assert get_pip_cache_dir().is_dir()
    assert get_upscale_previews_dir().is_dir()


def test_clean_job_artifacts_preserves_final_and_skips_non_completed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _set_active_tasks(monkeypatch, [])
    _insert_dataset("ds_jobs")

    # Completed job with dataset export + 2 intermediate + 1 final checkpoint
    done_dir = get_jobs_dir() / "job_done"
    (done_dir / "dataset").mkdir(parents=True, exist_ok=True)
    (done_dir / "dataset" / "img1.png").write_bytes(b"d" * 300)
    out_dir = done_dir / "output"
    out_dir.mkdir(parents=True, exist_ok=True)
    step_250 = out_dir / "lora_000000250.safetensors"
    step_500 = out_dir / "lora_000000500.safetensors"
    final_file = out_dir / "lora.safetensors"
    step_250.write_bytes(b"1" * 100)
    step_500.write_bytes(b"2" * 120)
    final_file.write_bytes(b"f" * 150)
    _insert_job(
        "job_done",
        "ds_jobs",
        status="completed",
        work_dir=done_dir,
        output_path=final_file,
    )

    # Failed job must never be cleaned
    failed_dir = get_jobs_dir() / "job_failed"
    (failed_dir / "dataset").mkdir(parents=True, exist_ok=True)
    (failed_dir / "dataset" / "img1.png").write_bytes(b"x" * 99)
    _insert_job("job_failed", "ds_jobs", status="failed", work_dir=failed_dir)

    overview = get_storage_overview()
    assert len(overview.cleanable_jobs) == 1
    assert overview.cleanable_jobs[0].job_id == "job_done"
    assert overview.cleanable_jobs[0].export_bytes == 300
    assert overview.cleanable_jobs[0].intermediate_checkpoint_count == 2
    assert overview.cleanable_jobs[0].intermediate_checkpoint_bytes == 220

    res = clean_job_artifacts(
        include_dataset_exports=True,
        include_intermediate_checkpoints=True,
    )
    assert res.freed_bytes == 300 + 220
    assert not (done_dir / "dataset").exists()
    assert not step_250.exists()
    assert not step_500.exists()
    assert final_file.is_file()
    assert (failed_dir / "dataset" / "img1.png").is_file()


def test_storage_manager_api_endpoints(
    api_client: TestClient,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _set_active_tasks(monkeypatch, [])
    init_db()
    managed_hf = tmp_path / "api_hf"
    managed_hf.mkdir()
    set_managed_models_dir(str(managed_hf))
    _make_hf_repo(managed_hf, "org/api-model", blob_bytes=512, incomplete_bytes=64)
    (get_uv_cache_dir() / "a.whl").write_bytes(b"a" * 128)

    resp = api_client.get("/api/system/storage/overview")
    assert resp.status_code == 200
    data = resp.json()
    assert data["data_dir"] == str(get_data_dir().resolve())
    assert data["summary"]["models_count"] == 1
    assert data["summary"]["models_cache_bytes"] == 512 + 64 + len(b"deadbeef")
    assert data["summary"]["reclaimable_caches_bytes"] == 128 + 64

    clean_resp = api_client.post(
        "/api/system/storage/clean-caches",
        json={"targets": ["uv_cache", "hf_incomplete"]},
    )
    assert clean_resp.status_code == 200
    assert clean_resp.json()["freed_bytes"] == 192

    job_clean_resp = api_client.post(
        "/api/system/storage/clean-job-artifacts",
        json={"include_dataset_exports": False, "include_intermediate_checkpoints": False},
    )
    assert job_clean_resp.status_code == 200
    assert job_clean_resp.json()["freed_bytes"] == 0

    del_resp = api_client.post(
        "/api/system/storage/models/delete",
        json={"repo_ids": ["org/api-model"]},
    )
    assert del_resp.status_code == 200
    assert del_resp.json()["deleted_items"] == ["org/api-model"]
    assert del_resp.json()["freed_bytes"] == 512 + len(b"deadbeef")
