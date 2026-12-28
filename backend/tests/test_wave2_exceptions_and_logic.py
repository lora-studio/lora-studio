"""Regression tests for Wave 2 exception narrowing and minor logic bug fixes."""

from __future__ import annotations

import asyncio
import logging
import sqlite3
from pathlib import Path
from typing import Any

import pytest

from backend.dataset.schemas import WorkerJobStatus
from backend.dataset.worker_base import BaseDatasetWorkerManager, WorkerSession
from backend.dataset.worker_runner import _finalize_worker_run
from backend.db import get_conn, init_db
from backend.runners.ai_toolkit.manager import TrainingManager, _ActiveJob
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
    import backend.dataset.worker_runs as worker_runs_mod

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
    import backend.dataset.worker_runner as wr_mod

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
