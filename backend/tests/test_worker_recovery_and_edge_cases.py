"""Regression tests for Stage 6 backend crash recovery, deletion safety, and edge cases."""

from __future__ import annotations

import asyncio
import io
import shutil
import subprocess
import time
import zipfile
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from backend.config import (
    get_item_variants_dir,
    get_keyframe_cache_dir,
    get_project_uploads_dir,
    get_staging_cache_dir,
)
from backend.dataset.media import exporter
from backend.dataset.media.image_formats import convert_image_for_import
from backend.dataset.schemas import (
    DatasetExportFolderRequest,
    DatasetExportRequest,
    UpscalePreviewCandidate,
    UpscalePreviewSessionStatus,
)
from backend.dataset.service.datasets import delete_dataset_with_workers
from backend.dataset.workers import upscale_manager as upscale_mgr_mod
from backend.dataset.workers import video_fps_manager as video_fps_mgr_mod
from backend.dataset.workers.upscale_preview_manager import (
    UpscalePreviewManager,
    _PreviewSession,
)
from backend.dataset.workers.worker_runs import (
    create_dataset_worker_run,
    get_dataset_worker_run,
)
from backend.runners.ai_toolkit.config_builder import _slugify
from backend.runners.compare.manager import TrainingComparisonManager, _ActiveComparison
from backend.runners.compare.runner_mflux import run_mflux_comparison
from backend.runners.compare.schemas import ComparisonItem, TrainingComparisonState
from backend.runners.diagnostics.common import _free_disk_gb_for_path
from backend.runners.diagnostics.preflight_hardware import append_vram_ram_and_disk_checks
from backend.runners.schemas import BaseModelOption, TrainingConfig


def _png_bytes(color: tuple[int, int, int] = (120, 140, 160)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), color).save(buf, format="PNG")
    return buf.getvalue()


def _fake_icc(colorspace: bytes) -> bytes:
    """Build minimal ICC-like header bytes with the 4-byte colour space signature at 16:20."""
    return b"\x00" * 16 + colorspace + b"\x00" * 108


def test_reconcile_orphaned_worker_runs_and_cleanup_artifacts(api_client: TestClient) -> None:
    from backend.dataset.workers.worker_runs import (
        cleanup_orphaned_worker_artifacts,
        reconcile_orphaned_worker_runs,
    )

    ds = api_client.post("/api/datasets", json={"name": "Recovery Test"}).json()
    ds_id = ds["id"]

    create_dataset_worker_run(
        run_id="run_running",
        dataset_id=ds_id,
        task="upscale",
        model="lanczos",
        total=4,
    )
    create_dataset_worker_run(
        run_id="run_done",
        dataset_id=ds_id,
        task="autotag",
        model="wd14",
        total=2,
    )
    from backend.dataset.workers.worker_runs import finish_dataset_worker_run

    finish_dataset_worker_run(
        run_id="run_done",
        status="completed",
        processed=2,
        total=2,
    )

    # Create staging artifacts alongside real files
    staging_dir = get_staging_cache_dir(create=True)
    stale_manifest = staging_dir / "lora_studio_upscale_old.json"
    stale_manifest.write_text("{}", encoding="utf-8")

    uploads_dir = get_project_uploads_dir(ds_id, create=True)
    real_upload = uploads_dir / "real.png"
    real_upload.write_bytes(_png_bytes())
    stale_upload = uploads_dir / ".staging_abc_item1.mp4"
    stale_upload.write_bytes(b"partial")

    variants_dir = get_item_variants_dir(ds_id, "item1", create=True)
    real_variant = variants_dir / "var1.png"
    real_variant.write_bytes(_png_bytes())
    stale_variant = variants_dir / ".staging_abc_item1.png"
    stale_variant.write_bytes(b"partial")

    kf_dir = get_keyframe_cache_dir(create=True)
    (kf_dir / "old_session").mkdir(exist_ok=True)
    (kf_dir / "old_session" / "frame.png").write_bytes(_png_bytes())

    updated = reconcile_orphaned_worker_runs()
    assert updated == 1

    stopped = get_dataset_worker_run("run_running")
    assert stopped is not None
    assert stopped.status == "stopped"
    assert stopped.finished_at is not None
    assert "restarted" in (stopped.error_message or "").lower()

    done = get_dataset_worker_run("run_done")
    assert done is not None
    assert done.status == "completed"

    cleanup_orphaned_worker_artifacts()
    assert not stale_manifest.exists()
    assert not stale_upload.exists()
    assert not stale_variant.exists()
    assert real_upload.exists()
    assert real_variant.exists()


def test_comparison_manager_evicts_finished_active_entry(tmp_path: Path) -> None:
    mgr = TrainingComparisonManager()
    state = TrainingComparisonState(
        job_id="job1",
        status="completed",
        run_id="cmp1",
        progress=100,
    )
    active = _ActiveComparison(
        state=state,
        work_dir=tmp_path,
        dataset_id="ds1",
        finalized=True,
    )
    mgr._active["job1"] = active
    mgr._maybe_evict_active("job1", task_finishing=True)
    assert "job1" not in mgr._active


def test_upscale_preview_manager_prunes_expired_terminal_sessions(tmp_path: Path) -> None:
    mgr = UpscalePreviewManager()
    s_dir = tmp_path / "sess_old"
    s_dir.mkdir(parents=True)
    (s_dir / "out.png").write_bytes(_png_bytes())
    status = UpscalePreviewSessionStatus(
        session_id="sess_old",
        dataset_id="ds1",
        item_id="item1",
        scale=2,
        status="completed",
        original_width=64,
        original_height=64,
        original_file_size=100,
        candidates=[UpscalePreviewCandidate(model="lanczos", status="completed")],
    )
    sess = _PreviewSession(
        status=status,
        session_dir=s_dir,
        source_path=tmp_path / "src.png",
        candidate_paths={},
        finished_at=time.monotonic() - 3600,
    )
    mgr._sessions["sess_old"] = sess

    active = mgr.list_active_sessions()
    assert active == []
    assert "sess_old" not in mgr._sessions
    assert not s_dir.exists()


def test_delete_dataset_stops_active_comparisons(api_client: TestClient) -> None:
    ds = api_client.post("/api/datasets", json={"name": "Compare Delete"}).json()
    ds_id = ds["id"]

    stop_mock = AsyncMock(return_value=1)
    with patch(
        "backend.runners.compare.manager.training_comparison_manager.stop_for_dataset",
        stop_mock,
    ):
        asyncio.run(delete_dataset_with_workers(ds_id, permanent=True))

    stop_mock.assert_awaited_once_with(ds_id)


def test_upscale_manager_skips_deleted_item(tmp_path: Path) -> None:
    staging = tmp_path / ".staging_j1_item1.png"
    staging.write_bytes(_png_bytes())
    ctx = {"model": "lanczos", "scale": 2, "items": {"item1": staging}}

    with patch.object(
        upscale_mgr_mod.service,
        "save_item_upscale_variant",
        side_effect=LookupError("Dataset item not found"),
    ):
        result = upscale_mgr_mod.upscale_manager._handle_item_event(
            "ds1",
            {"item_id": "item1"},
            ctx,
        )

    assert result is None
    assert not staging.exists()


def test_video_fps_manager_skips_deleted_item(tmp_path: Path) -> None:
    staging = tmp_path / ".staging_j1_clip1.mp4"
    target = tmp_path / "clip1.mp4"
    backup = tmp_path / "orig_clip1.mp4"
    staging.write_bytes(b"video-bytes")
    ctx = {"clip1": (staging, target, backup)}

    with (
        patch.object(video_fps_mgr_mod.service, "get_item", return_value=None),
        patch.object(video_fps_mgr_mod.service, "commit_modified_video_item") as commit_mock,
    ):
        result = video_fps_mgr_mod.video_fps_manager._handle_item_event(
            "ds1",
            {"item_id": "clip1"},
            ctx,
        )

    assert result is None
    assert not staging.exists()
    assert not target.exists()
    commit_mock.assert_not_called()


def test_delete_items_endpoint_discards_upscale_previews(api_client: TestClient) -> None:
    ds = api_client.post("/api/datasets", json={"name": "Preview Discard"}).json()
    ds_id = ds["id"]
    up = api_client.post(
        f"/api/datasets/{ds_id}/upload",
        files=[("files", ("a.png", _png_bytes(), "image/png"))],
    )
    item_id = up.json()["items"][0]["id"]

    discard_mock = AsyncMock(return_value=None)
    with patch(
        "backend.dataset.workers.upscale_preview_manager.upscale_preview_manager.discard_for_items",
        discard_mock,
    ):
        resp = api_client.post(
            f"/api/datasets/{ds_id}/items/delete",
            json={"item_ids": [item_id]},
        )

    assert resp.status_code == 200
    discard_mock.assert_awaited_once_with(ds_id, [item_id])


def test_item_rename_rejects_cyrillic_case_collision(api_client: TestClient) -> None:
    ds = api_client.post("/api/datasets", json={"name": "Cyrillic Rename"}).json()
    ds_id = ds["id"]
    up = api_client.post(
        f"/api/datasets/{ds_id}/upload",
        files=[
            ("files", ("one.png", _png_bytes((10, 20, 30)), "image/png")),
            ("files", ("two.png", _png_bytes((40, 50, 60)), "image/png")),
        ],
    )
    assert up.status_code == 200
    items = up.json()["items"]
    id1, id2 = items[0]["id"], items[1]["id"]

    r1 = api_client.patch(f"/api/datasets/{ds_id}/items/{id1}", json={"filename": "Фото.png"})
    assert r1.status_code == 200

    r2 = api_client.patch(f"/api/datasets/{ds_id}/items/{id2}", json={"filename": "фото.png"})
    assert r2.status_code == 400
    assert "already exists" in r2.json()["detail"].lower()


@pytest.mark.parametrize("reserved", ["CON", "nul", "PRN", "AUX", "COM1", "LPT9"])
def test_slugify_guards_windows_reserved_names(reserved: str) -> None:
    slug = _slugify(reserved)
    assert slug.upper() != reserved.upper()
    assert slug.endswith("_run")


def test_slugify_transliterates_cyrillic() -> None:
    slug = _slugify("Мой Портрет")
    assert slug == "Moy_Portret" or slug.lower() == "moy_portret"
    assert slug != "lora_run"


def test_preflight_blocks_when_disk_space_is_zero(tmp_path: Path) -> None:
    with patch("backend.runners.diagnostics.common.shutil.disk_usage") as usage_mock:
        usage_mock.return_value = SimpleNamespace(total=100, used=100, free=0)
        assert _free_disk_gb_for_path(tmp_path) == 0.0

    with patch(
        "backend.runners.diagnostics.common.shutil.disk_usage",
        side_effect=OSError("unavailable"),
    ):
        assert _free_disk_gb_for_path(tmp_path) is None

    model_meta = BaseModelOption(
        id="sdxl",
        name="SDXL",
        arch="sdxl",
        hf_repo="stabilityai/stable-diffusion-xl-base-1.0",
        approx_size_gb=6.5,
        min_vram_gb=12,
        min_ram_gb=16,
        memory_class="medium",
        default_steps=1000,
        default_lr=1e-4,
        default_resolution=[1024],
        description="SDXL base model",
    )
    config = TrainingConfig(dataset_id="ds1", base_model="sdxl", name="test")

    checks_zero: list = []
    append_vram_ram_and_disk_checks(
        checks_zero,
        config,
        model_meta,
        has_gpu=False,
        vram_gb=0.0,
        ram_gb=32.0,
        cached_locally=True,
        free_disk_gb=0.0,
        disk_probe_path=tmp_path,
    )
    disk_checks = [c for c in checks_zero if c.id == "disk_space"]
    assert len(disk_checks) == 1
    assert disk_checks[0].status == "blocker"

    checks_none: list = []
    append_vram_ram_and_disk_checks(
        checks_none,
        config,
        model_meta,
        has_gpu=False,
        vram_gb=0.0,
        ram_gb=32.0,
        cached_locally=True,
        free_disk_gb=None,
        disk_probe_path=tmp_path,
    )
    assert [c for c in checks_none if c.id == "disk_space"] == []


def test_convert_image_drops_non_rgb_icc_and_keeps_rgb_icc(tmp_path: Path) -> None:
    converted_dir = tmp_path / "converted"

    cmyk_src = tmp_path / "cmyk.tif"
    Image.new("CMYK", (16, 16), (0, 0, 0, 0)).save(
        cmyk_src, format="TIFF", icc_profile=_fake_icc(b"CMYK")
    )
    out_cmyk, _ = convert_image_for_import(cmyk_src, converted_dir, "cmyk_out")
    with Image.open(out_cmyk) as img:
        assert not img.info.get("icc_profile")

    gray_src = tmp_path / "gray.tif"
    Image.new("L", (16, 16), 128).save(gray_src, format="TIFF", icc_profile=_fake_icc(b"GRAY"))
    out_gray, _ = convert_image_for_import(gray_src, converted_dir, "gray_out")
    with Image.open(out_gray) as img:
        assert not img.info.get("icc_profile")

    rgb_src = tmp_path / "rgb.tif"
    rgb_icc = _fake_icc(b"RGB ")
    Image.new("RGB", (16, 16), (50, 100, 150)).save(rgb_src, format="TIFF", icc_profile=rgb_icc)
    out_rgb, _ = convert_image_for_import(rgb_src, converted_dir, "rgb_out")
    with Image.open(out_rgb) as img:
        assert img.info.get("icc_profile") == rgb_icc


def test_mflux_comparison_terminates_when_cancelled_after_popen(tmp_path: Path) -> None:
    fake_bin = tmp_path / "mflux-generate"
    fake_bin.write_text("#!/bin/sh\n", encoding="utf-8")

    fake_proc = MagicMock(spec=subprocess.Popen)
    fake_proc.stdout = io.StringIO("")
    fake_proc.poll.return_value = None
    fake_proc.wait.return_value = 0

    cancelled_checks = 0

    def _is_cancelled() -> bool:
        nonlocal cancelled_checks
        cancelled_checks += 1
        # False before Popen, True right after set_process(proc)
        return cancelled_checks >= 2

    item = ComparisonItem(
        id="i1",
        label="Base",
        prompt="a photo",
        prompt_index=0,
        seed=42,
        is_base=True,
        checkpoint_label="Base",
    )
    with (
        patch(
            "backend.runners.compare.runner_mflux.inspect_mflux_engine",
            return_value=SimpleNamespace(ready=True, engine_path=str(tmp_path)),
        ),
        patch(
            "backend.runners.compare.runner_mflux.resolve_mflux_generate_cmd",
            return_value=[str(fake_bin)],
        ),
        patch("backend.runners.compare.runner_mflux.subprocess.Popen", return_value=fake_proc),
        patch("backend.runners.compare.runner_mflux.terminate_process_tree") as kill_mock,
    ):
        ok, err = run_mflux_comparison(
            job_id="j1",
            run_id="r1",
            work_dir=tmp_path,
            run_dir=tmp_path / "run",
            custom_path=str(tmp_path),
            items=[item],
            checkpoint_paths={},
            width=512,
            height=512,
            sample_steps=4,
            guidance_scale=1.0,
            is_cancelled=_is_cancelled,
            set_process=lambda _p: None,
            on_item_update=lambda _it: None,
            on_log=lambda _l: None,
        )

    assert (ok, err) == (True, None)
    kill_mock.assert_called()


def test_export_video_dataset_streams_without_pillow(
    api_client: TestClient, tmp_path: Path
) -> None:
    ds = api_client.post("/api/datasets", json={"name": "Video Export"}).json()
    ds_id = ds["id"]

    clip_path = get_project_uploads_dir(ds_id, create=True) / "sample_clip.mp4"
    clip_bytes = b"\x00\x00\x00\x18ftypmp42fakevideo"
    clip_path.write_bytes(clip_bytes)

    from backend.db import get_conn
    from backend.utils import utc_now_iso

    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO dataset_items (
                id, dataset_id, filename, source_path, media_type, width, height,
                aspect_ratio, bucket_label, caption, tags_json, status,
                file_size, sha256, dhash, created_at
            ) VALUES (
                ?, ?, ?, ?, 'video', 640, 480, 1.33, '640x480',
                'a moving scene', '[]', 'tagged', ?, 'sha', 'dh', ?
            )
            """,
            ("vid1", ds_id, "sample_clip.mp4", str(clip_path), len(clip_bytes), utc_now_iso()),
        )

    with patch("backend.dataset.media.exporter.Image.open", side_effect=AssertionError("PIL used")):
        zip_path, _ = exporter.export_dataset_to_zip(
            ds_id,
            DatasetExportRequest(image_format="png", max_resolution=512),
        )
        try:
            with zipfile.ZipFile(zip_path) as zf:
                names = zf.namelist()
                assert "sample_clip.mp4" in names
                assert "sample_clip.txt" in names
                assert zf.read("sample_clip.mp4") == clip_bytes
                assert zf.read("sample_clip.txt").decode("utf-8") == "a moving scene"
        finally:
            zip_path.unlink(missing_ok=True)

        dest_dir = tmp_path / "video_export_out"
        res = exporter.export_dataset_to_folder(
            ds_id,
            DatasetExportFolderRequest(
                destination_path=str(dest_dir),
                image_format="png",
                max_resolution=512,
            ),
        )
        assert res.exported_count == 1
        assert (dest_dir / "sample_clip.mp4").read_bytes() == clip_bytes
        shutil.rmtree(dest_dir, ignore_errors=True)
