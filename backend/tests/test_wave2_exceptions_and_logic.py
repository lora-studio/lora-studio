"""Regression tests for Wave 2 exception narrowing and minor logic bug fixes."""

from __future__ import annotations

import asyncio
import logging
import sqlite3
from pathlib import Path
from typing import Any

import pytest

from backend.dataset.schemas import WorkerJobStatus
from backend.dataset.workers.worker_base import BaseDatasetWorkerManager, WorkerSession
from backend.dataset.workers.worker_runner import _finalize_worker_run
from backend.db import get_conn, init_db
from backend.runners.jobs.manager import TrainingManager, _ActiveJob
from backend.runners.remote.client import RemoteApiError
from backend.system.storage import hf_cache, model_usage


def test_stop_remote_training_job_logs_warning_and_records_unconfirmed_stop(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setenv("LORA_STUDIO_DATA_DIR", str(tmp_path / "data"))
    init_db()

    now = "2026-01-01T00:00:00+00:00"
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO datasets (id, name, created_at, updated_at)
            VALUES ('ds1', 'Remote DS', ?, ?)
            """,
            (now, now),
        )
        conn.execute(
            """
            INSERT INTO training_jobs (
                id, dataset_id, name, engine, base_model, status, config_json, created_at
            )
            VALUES (
                'job_rem', 'ds1', 'Remote Run', 'remote', 'flux-dev', 'running',
                '{"dataset_id":"ds1","name":"Remote Run","base_model":"flux-dev","steps":10}',
                ?
            )
            """,
            (now,),
        )

    import backend.runners.remote.client as remote_client

    def _fail_stop(*_args: Any, **_kwargs: Any) -> None:
        raise RemoteApiError("connection refused")

    monkeypatch.setattr(remote_client, "stop_remote_training_job", _fail_stop)

    mgr = TrainingManager()
    mgr._active["job_rem"] = _ActiveJob(
        remote_url="http://127.0.0.1:9999",
        remote_token=None,
        remote_job_id="rem-42",
    )

    with caplog.at_level(logging.WARNING):
        stopped = asyncio.run(mgr.stop_job("job_rem"))

    assert stopped is not None
    assert stopped.status == "stopped"
    assert stopped.error_message is not None
    assert "remote stop" in stopped.error_message.lower()
    assert any("remote training job" in rec.message.lower() for rec in caplog.records)


def test_storage_and_worker_db_errors_log_warning_and_do_not_swallow_bugs(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    # 1. model_usage: sqlite3.Error logs warning; TypeError propagates
    def _raise_sqlite(**_kw: Any) -> Any:
        raise sqlite3.OperationalError("db locked")

    def _raise_type_err(**_kw: Any) -> Any:
        raise TypeError("unexpected programming bug")

    monkeypatch.setattr(model_usage, "get_conn", _raise_sqlite)
    with caplog.at_level(logging.WARNING):
        model_usage.touch_model_usage("org/repo", "autotag")
        assert model_usage.get_model_usage_map() == {}
    assert any("model usage" in r.message.lower() for r in caplog.records)

    monkeypatch.setattr(model_usage, "get_conn", _raise_type_err)
    with pytest.raises(TypeError, match="unexpected programming bug"):
        model_usage.touch_model_usage("org/repo", "autotag")
    with pytest.raises(TypeError, match="unexpected programming bug"):
        model_usage.get_model_usage_map()

    # 2. hf_cache._count_jobs_by_repo: sqlite3.Error logs warning; TypeError propagates
    caplog.clear()
    monkeypatch.setattr(hf_cache, "get_conn", _raise_sqlite)
    with caplog.at_level(logging.WARNING):
        assert hf_cache._count_jobs_by_repo() == {}
    assert any("hf repos" in r.message.lower() for r in caplog.records)

    monkeypatch.setattr(hf_cache, "get_conn", _raise_type_err)
    with pytest.raises(TypeError, match="unexpected programming bug"):
        hf_cache._count_jobs_by_repo()

    # 3. worker_base._launch_worker logs warning when create_dataset_worker_run fails
    import backend.dataset.workers.worker_runs as worker_runs_mod

    caplog.clear()

    def _fail_create_run(**_kw: Any) -> None:
        raise sqlite3.OperationalError("run insert failed")

    monkeypatch.setattr(worker_runs_mod, "create_dataset_worker_run", _fail_create_run)
    monkeypatch.setattr(BaseDatasetWorkerManager, "_run_worker_thread", lambda *a, **kw: None)

    class _DummyWorkerMgr(BaseDatasetWorkerManager[WorkerJobStatus]):
        status_cls = WorkerJobStatus
        worker_script = tmp_path / "dummy.py"
        job_label = "dummy"
        manifest_prefix = "dummy"
        item_progress_verb = "Done"
        task_kind = "autotag"

    wm = _DummyWorkerMgr()
    with caplog.at_level(logging.WARNING):
        asyncio.run(
            wm._launch_worker(
                dataset_id="ds1",
                job_id="j1",
                model_name="heuristic",
                total=1,
                start_message="start",
                manifest={"items": []},
            )
        )
    assert any("worker run" in r.message.lower() for r in caplog.records)

    # 4. worker_runner._finalize_worker_run logs warning when finish_dataset_worker_run fails
    import backend.dataset.workers.worker_runner as wr_mod

    caplog.clear()

    def _fail_finish_run(**_kw: Any) -> None:
        raise sqlite3.OperationalError("run finish failed")

    monkeypatch.setattr(wr_mod, "finish_dataset_worker_run", _fail_finish_run)
    sess = WorkerSession(status=WorkerJobStatus(job_id="j1", dataset_id="ds1", status="completed"))

    async def _run_finalize() -> None:
        loop = asyncio.get_running_loop()
        _finalize_worker_run(wm, loop, sess, "heuristic", [], 0.0, None, None)

    with caplog.at_level(logging.WARNING):
        asyncio.run(_run_finalize())
    assert any("worker run" in r.message.lower() for r in caplog.records)


def test_app_trash_sweep_logs_sqlite_error(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    import importlib

    app_mod = importlib.import_module("backend.app")

    stop_event = asyncio.Event()

    def _fail_purge() -> Any:
        stop_event.set()
        raise sqlite3.OperationalError("trash db busy")

    monkeypatch.setattr(app_mod, "_TRASH_SWEEP_INTERVAL_SECONDS", 0.01)
    monkeypatch.setattr(app_mod, "purge_expired_trashed_datasets", _fail_purge)

    with caplog.at_level(logging.WARNING):
        asyncio.run(app_mod._trash_sweep_loop(stop_event))
    assert any("trash sweep" in r.message.lower() for r in caplog.records)


def test_select_session_frames_rejects_explicit_empty_list(tmp_path: Path) -> None:
    from backend.dataset.service.video_edit import (
        _KeyframeEntry,
        _KeyframeSession,
        _select_session_frames,
    )

    f0 = tmp_path / "f0.png"
    f1 = tmp_path / "f1.png"
    f0.write_bytes(b"a")
    f1.write_bytes(b"b")
    sess = _KeyframeSession(
        session_id="s1",
        dataset_id="ds1",
        item_id="it1",
        filename="clip.mp4",
        caption="",
        session_dir=tmp_path,
        created_at=0.0,
        frames=[
            _KeyframeEntry(index=0, timestamp_sec=0.0, width=64, height=64, path=f0),
            _KeyframeEntry(index=1, timestamp_sec=1.0, width=64, height=64, path=f1),
        ],
    )

    assert len(_select_session_frames(sess, None)) == 2
    with pytest.raises(ValueError, match="No valid keyframes selected"):
        _select_session_frames(sess, [])


def test_export_video_clip_for_training_preserves_native_fps_on_container_transcode(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import subprocess

    from backend.dataset.media import video_ops
    from backend.workers import _video_ffmpeg

    src = tmp_path / "clip.mov"
    dst = tmp_path / "clip.mp4"
    src.write_bytes(b"fake-video")

    recorded_cmds: list[list[str]] = []

    def _fake_run(cmd: list[str], **_kwargs: Any) -> subprocess.CompletedProcess[str]:
        recorded_cmds.append(list(cmd))
        out_path = Path(cmd[-1])
        out_path.write_bytes(b"transcoded")
        return subprocess.CompletedProcess(cmd, 0, "", "")

    monkeypatch.setattr(_video_ffmpeg.subprocess, "run", _fake_run)
    video_ops.export_video_clip_for_training(src, dst, ffmpeg_exe_override="ffmpeg")

    assert dst.is_file()
    assert len(recorded_cmds) == 1
    assert "-vf" not in recorded_cmds[0]
    assert not any("fps=" in arg for arg in recorded_cmds[0])


def test_detect_scene_cuts_raises_on_ffmpeg_nonzero_exit(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import subprocess

    from backend.workers import _video_keyframes

    clip = tmp_path / "broken.mp4"
    clip.write_bytes(b"corrupt")

    def _fail_run(cmd: list[str], **_kwargs: Any) -> subprocess.CompletedProcess[str]:
        return subprocess.CompletedProcess(cmd, 1, "", "Invalid data found when processing input")

    monkeypatch.setattr(_video_keyframes.subprocess, "run", _fail_run)
    with pytest.raises(RuntimeError, match="Invalid data found"):
        _video_keyframes.detect_scene_cuts(clip, ffmpeg_exe_override="ffmpeg")


def test_delete_items_survives_oserror_on_file_unlink_and_logs_warning(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    from PIL import Image

    from backend.dataset import service as dataset_service
    from backend.dataset.schemas import DatasetCreate

    monkeypatch.setenv("LORA_STUDIO_DATA_DIR", str(tmp_path / "data"))
    init_db()

    ds = dataset_service.create_dataset(DatasetCreate(name="Unlink Test"))
    uploads_dir = tmp_path / "data" / "projects" / ds.id / "uploads"
    uploads_dir.mkdir(parents=True, exist_ok=True)
    p1 = uploads_dir / "a.png"
    p2 = uploads_dir / "b.png"
    Image.new("RGB", (64, 64), (10, 20, 30)).save(p1)
    Image.new("RGB", (64, 64), (30, 20, 10)).save(p2)

    res = dataset_service.import_folder(ds.id, str(uploads_dir))
    assert res.imported_count == 2
    item_ids = [it.id for it in res.items]

    orig_unlink = Path.unlink
    locked_target = p1.resolve()

    def _flaky_unlink(self: Path, missing_ok: bool = False) -> None:
        if self.resolve() == locked_target:
            raise PermissionError("file in use")
        orig_unlink(self, missing_ok=missing_ok)

    monkeypatch.setattr(Path, "unlink", _flaky_unlink)

    with caplog.at_level(logging.WARNING):
        deleted = dataset_service.delete_items(ds.id, item_ids)

    assert deleted == 2
    assert not p2.exists()
    assert any("failed to remove" in r.message.lower() for r in caplog.records)


def test_build_ai_toolkit_yaml_skips_vram_warnings_on_cpu_only_hosts(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from backend.runners.ai_toolkit import config_builder
    from backend.runners.schemas import TrainingConfig
    from backend.system.schemas import (
        CpuInfo,
        EnvironmentInfo,
        MemoryInfo,
        SystemInfoResponse,
    )

    cpu_only_sys = SystemInfoResponse(
        cpu=CpuInfo(
            physical_cores=8,
            logical_cores=16,
            usage_pct=10.0,
        ),
        memory=MemoryInfo(total_mb=65536, available_mb=48000, used_mb=17536, usage_pct=26.7),
        gpus=[],
        environment=EnvironmentInfo(
            os_name="Linux",
            os_version="6.0",
            python_version="3.14.0",
        ),
        recommended_vram_tier="cpu",
        timestamp="2026-01-01T00:00:00Z",
    )
    monkeypatch.setattr(config_builder, "collect_system_info", lambda: cpu_only_sys)

    img_cfg = TrainingConfig(
        dataset_id="ds1",
        name="cpu-img",
        base_model="flux-dev",
        steps=100,
        quantize=False,
    )
    img_preview = config_builder.build_ai_toolkit_yaml(
        img_cfg, str(tmp_path / "ds"), str(tmp_path / "out")
    )
    assert not any("vram" in w.lower() for w in img_preview.warnings)

    vid_cfg = TrainingConfig(
        dataset_id="ds1",
        name="cpu-vid",
        base_model="wan21-1.3b",
        steps=100,
        quantize=False,
    )
    vid_preview = config_builder.build_ai_toolkit_yaml(
        vid_cfg, str(tmp_path / "ds"), str(tmp_path / "out")
    )
    assert not any("vram" in w.lower() for w in vid_preview.warnings)


def test_probe_remote_server_returns_auth_ok_false_on_403_and_500(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from backend.config import APP_VERSION
    from backend.runners.remote import client as remote_client

    for status_code in (403, 500):

        def _fake_req(
            _url: str,
            _token: str | None,
            _method: str,
            path: str,
            timeout: float = 10.0,
            *,
            _code: int = status_code,
        ) -> dict[str, Any]:
            if path == "/api/health":
                return {"version": APP_VERSION, "auth_required": False}
            raise RemoteApiError(f"HTTP {_code}", status_code=_code)

        monkeypatch.setattr(remote_client, "remote_request_json", _fake_req)
        res = remote_client.probe_remote_server("http://127.0.0.1:8000", None)
        assert res.reachable is True
        assert res.auth_ok is False
