"""Regression tests for Wave 2 backend audit fixes (async I/O, leaks, exceptions, logic)."""

from __future__ import annotations

import asyncio
import io
import threading
from pathlib import Path
from typing import Any

import pytest
from PIL import Image
from starlette.datastructures import UploadFile

from backend.dataset.schemas import UpscalePreviewCandidate, UpscalePreviewSessionStatus
from backend.dataset.service import uploads as uploads_mod
from backend.dataset.workers.upscale_preview_manager import UpscalePreviewManager, _PreviewSession
from backend.dataset.workers.video_caption_manager import VideoCaptionManager
from backend.dataset.workers.worker_base import BaseDatasetWorkerManager
from backend.db import init_db
from backend.runners.jobs.manager import TrainingManager, _ActiveJob
from backend.runners.remote import runner as remote_runner_mod
from backend.runners.schemas import TrainingConfig
from backend.system import auth


def test_auth_middleware_offloads_db_lookup_on_cache_miss(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("LORA_STUDIO_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.delenv(auth.API_TOKEN_ENV_VAR, raising=False)
    init_db()
    auth.invalidate_host_api_token_cache()

    import backend.db as db_mod

    orig_get_conn = db_mod.get_conn
    db_tids: list[int] = []

    def _spy_get_conn(**kwargs: Any) -> Any:
        db_tids.append(threading.get_ident())
        return orig_get_conn(**kwargs)

    monkeypatch.setattr(db_mod, "get_conn", _spy_get_conn)

    async def _noop_app(scope: Any, receive: Any, send: Any) -> None:
        return None

    middleware = auth.ApiTokenAuthMiddleware(_noop_app)

    async def _run() -> int:
        loop_tid = threading.get_ident()
        scope = {"type": "http", "path": "/api/datasets", "method": "GET", "headers": []}

        async def _recv() -> dict[str, Any]:
            return {"type": "http.request", "body": b"", "more_body": False}

        async def _send(_msg: Any) -> None:
            return None

        await middleware(scope, _recv, _send)
        return loop_tid

    loop_tid = asyncio.run(_run())
    assert db_tids, "Expected DB lookup on cold cache"
    assert loop_tid not in db_tids, "Auth middleware ran sync SQLite get_conn() on event loop"


def test_stream_uploads_closes_remaining_files_and_offloads_writes(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(uploads_mod, "_MAX_UPLOAD_TOTAL_BYTES", 16)

    class _TrackingUpload(UploadFile):
        def __init__(self, filename: str, payload: bytes) -> None:
            super().__init__(file=io.BytesIO(payload), filename=filename)
            self.was_closed = False

        async def close(self) -> None:
            self.was_closed = True
            await super().close()

    u1 = _TrackingUpload("first.png", b"X" * 32)
    u2 = _TrackingUpload("second.png", b"Y" * 8)

    with pytest.raises(ValueError, match="maximum allowed size"):
        asyncio.run(
            uploads_mod.stream_uploads_to_dir(
                [u1, u2],
                tmp_path / "dest_err",
                default_filename="image.png",
            )
        )

    assert u1.was_closed is True
    assert u2.was_closed is True

    # Also verify normal write runs off the event loop thread
    monkeypatch.setattr(uploads_mod, "_MAX_UPLOAD_TOTAL_BYTES", 1024 * 1024)
    write_tids: list[int] = []
    orig_open = Path.open

    class _SpyWriter:
        def __init__(self, inner: Any) -> None:
            self._inner = inner

        def write(self, data: Any) -> int:
            write_tids.append(threading.get_ident())
            return int(self._inner.write(data))

        def close(self) -> None:
            self._inner.close()

    def _spy_open(self: Path, *args: Any, **kwargs: Any) -> Any:
        fh = orig_open(self, *args, **kwargs)
        if args and "w" in str(args[0]):
            return _SpyWriter(fh)
        return fh

    monkeypatch.setattr(Path, "open", _spy_open)

    async def _run_ok() -> int:
        loop_tid = threading.get_ident()
        ok_upload = _TrackingUpload("ok.png", b"hello world")
        await uploads_mod.stream_uploads_to_dir(
            [ok_upload],
            tmp_path / "dest_ok",
            default_filename="image.png",
        )
        assert ok_upload.was_closed is True
        return loop_tid

    loop_tid = asyncio.run(_run_ok())
    assert write_tids, "Expected file write to occur"
    assert loop_tid not in write_tids, "Upload chunk write ran synchronously on event loop"


def test_worker_launch_and_ffmpeg_resolve_offloaded_from_event_loop(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import backend.dataset.workers.video_caption_manager as vcap_mod
    import backend.dataset.workers.worker_runs as worker_runs_mod
    from backend.dataset.schemas import DatasetSummary, VideoCaptionStartRequest

    ffmpeg_tids: list[int] = []
    db_run_tids: list[int] = []

    def _spy_ffmpeg() -> tuple[str | None, str | None, str | None]:
        ffmpeg_tids.append(threading.get_ident())
        return ("ffmpeg", "ffprobe", "system")

    def _spy_create_run(**_kwargs: Any) -> None:
        db_run_tids.append(threading.get_ident())

    monkeypatch.setattr(vcap_mod, "resolve_ffmpeg_binaries", _spy_ffmpeg)
    monkeypatch.setattr(worker_runs_mod, "create_dataset_worker_run", _spy_create_run)

    fake_ds = DatasetSummary(
        id="ds1",
        name="Vid",
        description="",
        trigger_word="",
        target_resolution=1024,
        modality="video",
        item_count=0,
        tagged_count=0,
        excluded_count=0,
        created_at="2026-01-01T00:00:00Z",
        updated_at="2026-01-01T00:00:00Z",
    )
    monkeypatch.setattr(vcap_mod.service, "get_dataset", lambda _id: fake_ds)
    monkeypatch.setattr(vcap_mod.service, "list_items", lambda _id: [])

    mgr = VideoCaptionManager()

    async def _run_vcap() -> int:
        loop_tid = threading.get_ident()
        await mgr.start("ds1", VideoCaptionStartRequest(model="heuristic"))
        return loop_tid

    loop_tid = asyncio.run(_run_vcap())
    assert ffmpeg_tids and loop_tid not in ffmpeg_tids

    # Verify BaseDatasetWorkerManager._launch_worker offloads create_dataset_worker_run
    monkeypatch.setattr(BaseDatasetWorkerManager, "_run_worker_thread", lambda *a, **kw: None)

    async def _run_launch() -> int:
        ltid = threading.get_ident()
        res = mgr._launch_worker(
            dataset_id="ds1",
            job_id="job1",
            model_name="heuristic",
            total=1,
            start_message="starting",
            manifest={"items": []},
        )
        if asyncio.iscoroutine(res):
            await res
        return ltid

    launch_tid = asyncio.run(_run_launch())
    assert db_run_tids and launch_tid not in db_run_tids


def test_remote_runner_and_training_manager_offload_db_and_log_io(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    cred_tids: list[int] = []

    def _spy_creds() -> tuple[bool, str | None, str | None, str | None]:
        cred_tids.append(threading.get_ident())
        return (False, None, None, None)

    monkeypatch.setattr(remote_runner_mod, "get_remote_server_credentials", _spy_creds)

    async def _noop_fail(*_args: Any, **_kwargs: Any) -> None:
        return None

    monkeypatch.setattr(remote_runner_mod, "_fail_remote_job", _noop_fail)

    mgr = TrainingManager()
    active = _ActiveJob()
    cfg = TrainingConfig(dataset_id="ds1", name="run", base_model="flux-dev", steps=10)

    async def _run_remote() -> int:
        loop_tid = threading.get_ident()
        await remote_runner_mod.execute_remote_job(
            mgr, "job1", cfg, tmp_path / "ds", tmp_path / "out", active
        )
        return loop_tid

    loop_tid = asyncio.run(_run_remote())
    assert cred_tids and loop_tid not in cred_tids

    # Verify TrainingManager._emit_log writes train.log off the calling event-loop thread
    log_path = tmp_path / "train.log"
    open_tids: list[int] = []
    orig_open = Path.open

    def _spy_log_open(self: Path, *args: Any, **kwargs: Any) -> Any:
        if self == log_path:
            open_tids.append(threading.get_ident())
        return orig_open(self, *args, **kwargs)

    monkeypatch.setattr(Path, "open", _spy_log_open)

    log_mgr = TrainingManager()
    log_mgr._active["jlog"] = _ActiveJob(log_path=log_path)

    async def _run_log() -> int:
        ltid = threading.get_ident()
        log_mgr._emit_log("jlog", "line 1")
        log_mgr._emit_log("jlog", "line 2")
        if hasattr(log_mgr, "_flush_logs"):
            await asyncio.to_thread(log_mgr._flush_logs)
        return ltid

    log_tid = asyncio.run(_run_log())
    assert open_tids, "Expected train.log to be written"
    assert log_tid not in open_tids, "_emit_log opened train.log synchronously on event loop"
    assert log_path.read_text(encoding="utf-8").splitlines() == ["line 1", "line 2"]


def test_upscale_preview_reads_image_outside_session_lock(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    mgr = UpscalePreviewManager()
    session_dir = tmp_path / "preview_sess"
    session_dir.mkdir()
    src = tmp_path / "src.png"
    out_img = session_dir / "lanczos.png"
    Image.new("RGB", (32, 32), (10, 20, 30)).save(src)
    Image.new("RGB", (64, 64), (10, 20, 30)).save(out_img)

    status = UpscalePreviewSessionStatus(
        session_id="sess1",
        dataset_id="ds1",
        item_id="item1",
        scale=2,
        status="running",
        original_width=32,
        original_height=32,
        original_file_size=100,
        message="running",
        candidates=[UpscalePreviewCandidate(model="lanczos", status="queued")],
    )
    session = _PreviewSession(
        status=status,
        session_dir=session_dir,
        source_path=src,
        candidate_paths={"lanczos": out_img},
        offline_first=True,
    )

    monkeypatch.setattr(mgr, "_run_single_model", lambda *_a, **_kw: (True, None))

    lock_held_during_open: list[bool] = []
    orig_img_open = Image.open

    def _spy_img_open(*args: Any, **kwargs: Any) -> Any:
        lock_held_during_open.append(session.lock.locked())
        return orig_img_open(*args, **kwargs)

    monkeypatch.setattr(Image, "open", _spy_img_open)

    async def _run() -> None:
        loop = asyncio.get_running_loop()
        await asyncio.to_thread(mgr._run_preview_sequence, loop, session)

    asyncio.run(_run())
    assert lock_held_during_open == [False]


def test_training_manager_evicts_active_job_without_subscribers(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import backend.runners.jobs.manager as mgr_mod

    mgr = TrainingManager()
    cfg = TrainingConfig(dataset_id="ds1", name="evict", base_model="flux-dev", steps=10)

    async def _fake_execute_job(*_args: Any, **_kwargs: Any) -> None:
        return None

    monkeypatch.setattr(mgr_mod, "execute_job", _fake_execute_job)

    async def _run() -> None:
        active = _ActiveJob()
        mgr._active["job_evict"] = active
        task = asyncio.create_task(
            mgr._execute_job("job_evict", cfg, tmp_path, tmp_path / "ds", tmp_path / "out", "")
        )
        active.task = task
        await task

    asyncio.run(_run())
    assert "job_evict" not in mgr._active


def test_sse_broadcast_evicts_oldest_on_queue_full_for_terminal_events(tmp_path: Path) -> None:
    from backend.dataset.schemas import WorkerJobStatus
    from backend.dataset.workers.worker_base import WorkerSession
    from backend.runners.compare.manager import TrainingComparisonManager, _ActiveComparison
    from backend.runners.compare.schemas import TrainingComparisonState
    from backend.runners.engine_installer.manager import TrainingEngineManager
    from backend.system.ml_runtime.manager import MlRuntimeManager
    from backend.system.updater.manager import HeadlessUpdateManager

    async def _run() -> None:
        loop = asyncio.get_running_loop()

        # 1. TrainingManager
        tm = TrainingManager()
        q1: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=1)
        q1.put_nowait({"type": "log", "line": "old"})
        active_job = _ActiveJob()
        active_job.subscribers.add(q1)
        tm._active["j1"] = active_job
        tm._broadcast("j1", {"type": "status", "status": "completed"})
        assert q1.get_nowait() == {"type": "status", "status": "completed"}

        # 2. TrainingComparisonManager
        cm = TrainingComparisonManager()
        q2: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=1)
        q2.put_nowait({"type": "log", "line": "old"})
        cmp_active = _ActiveComparison(
            state=TrainingComparisonState(job_id="j1", status="running"),
            work_dir=tmp_path,
        )
        cmp_active.subscribers.add(q2)
        cm._broadcast(cmp_active, {"type": "status", "status": "failed", "error": "boom"})
        assert q2.get_nowait()["status"] == "failed"

        # 3. BaseDatasetWorkerManager
        wm: BaseDatasetWorkerManager[WorkerJobStatus] = BaseDatasetWorkerManager()
        q3: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=1)
        q3.put_nowait({"type": "progress", "processed": 1})
        wsess = WorkerSession(status=WorkerJobStatus(dataset_id="ds1", status="completed"))
        wsess.subscribers.add(q3)
        wm._broadcast(wsess, {"type": "done", "status": wsess.status.model_dump()})
        assert q3.get_nowait()["type"] == "done"

        # 4. TrainingEngineManager
        em = TrainingEngineManager()
        q4: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=1)
        q4.put_nowait({"type": "log", "line": "old"})
        em._state.subscribers.add(q4)
        em._emit(loop, {"type": "done", "status": {"status": "ready"}})
        await asyncio.sleep(0)
        assert q4.get_nowait()["type"] == "done"

        # 5. MlRuntimeManager
        mm = MlRuntimeManager()
        q5: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=1)
        q5.put_nowait({"type": "log", "line": "old"})
        mm._state.subscribers.add(q5)
        mm._emit(loop, {"type": "error", "error": "boom"})
        await asyncio.sleep(0)
        assert q5.get_nowait()["type"] == "error"

        # 6. HeadlessUpdateManager
        um = HeadlessUpdateManager()
        q6: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=1)
        q6.put_nowait({"type": "log", "line": "old"})
        um._state.subscribers.add(q6)
        um._emit(loop, {"type": "done", "status": {"status": "ready-to-restart"}})
        await asyncio.sleep(0)
        assert q6.get_nowait()["type"] == "done"

    asyncio.run(_run())


def test_iter_remote_sse_raises_on_idle_timeout(monkeypatch: pytest.MonkeyPatch) -> None:
    import time

    import backend.runners.remote.client as remote_client

    class _TimeoutFp:
        def readline(self) -> bytes:
            time.sleep(0.02)
            raise TimeoutError("timed out")

    class _FakeResp:
        status = 200
        fp = _TimeoutFp()

    class _FakeConn:
        def __init__(self) -> None:
            self.closed = False

        def request(self, *_args: Any, **_kwargs: Any) -> None:
            return None

        def getresponse(self) -> _FakeResp:
            return _FakeResp()

        def close(self) -> None:
            self.closed = True

    fake_conn = _FakeConn()
    monkeypatch.setattr(
        remote_client, "_open_http_connection", lambda _url, timeout=20.0: (fake_conn, "")
    )

    with pytest.raises(remote_client.RemoteApiError, match="timed out"):
        list(
            remote_client.iter_remote_sse(
                "http://127.0.0.1:8000",
                None,
                "/api/training/jobs/j1/stream",
                lambda: False,
                socket_timeout=0.05,
                idle_timeout=0.05,
            )
        )
    assert fake_conn.closed is True


def test_mflux_checkpoint_extract_streams_via_copyfileobj(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import shutil
    import zipfile

    from backend.runners.mflux.runner import extract_all_mflux_checkpoints

    out_dir = tmp_path / "out"
    out_dir.mkdir()
    ckpt_zip = out_dir / "0000100_checkpoint.zip"
    payload = b"safetensors-stream-test" * 16
    with zipfile.ZipFile(ckpt_zip, "w") as zf:
        zf.writestr("adapter.safetensors", payload)

    copy_calls = 0
    orig_copy = shutil.copyfileobj

    def _spy_copy(fsrc: Any, fdst: Any, length: int = 0) -> None:
        nonlocal copy_calls
        copy_calls += 1
        if length:
            orig_copy(fsrc, fdst, length)
        else:
            orig_copy(fsrc, fdst)

    monkeypatch.setattr(shutil, "copyfileobj", _spy_copy)
    extracted = extract_all_mflux_checkpoints(out_dir)
    assert len(extracted) == 1
    assert extracted[0].read_bytes() == payload
    assert copy_calls == 1


def test_updater_cleans_stage_dir_when_extraction_fails(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from backend.system.updater import core as updater_core

    install_dir = tmp_path / "install"
    install_dir.mkdir()

    monkeypatch.setattr(
        updater_core,
        "download_archive_with_progress",
        lambda _url, dest, _cb=None: dest.write_bytes(b"fake"),
    )
    monkeypatch.setattr(updater_core, "verify_sha256", lambda _p, _sha: None)

    def _failing_extract(_tar: Path, stage_dir: Path) -> None:
        stage_dir.mkdir(parents=True, exist_ok=True)
        (stage_dir / "partial.txt").write_text("partial", encoding="utf-8")
        raise RuntimeError("corrupt tar")

    monkeypatch.setattr(updater_core, "safe_extract_tar_gz", _failing_extract)

    with pytest.raises(RuntimeError, match="corrupt tar"):
        updater_core.stage_and_install_release(
            install_dir=install_dir,
            tag="v1.2.3",
            download_url="https://github.com/example/release.tar.gz",
            expected_sha256="0" * 64,
        )

    assert not (install_dir / "releases" / "v1.2.3.tmp").exists()
