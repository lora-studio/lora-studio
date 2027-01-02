from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Any

import pytest

from backend.dataset.schemas import UpscaleJobStatus
from backend.dataset.workers.worker_base import BaseDatasetWorkerManager, WorkerSession
from backend.db import get_conn
from backend.runners.compare.manager import _ActiveComparison, training_comparison_manager
from backend.runners.compare.schemas import TrainingComparisonState
from backend.runners.jobs.manager import _ActiveJob, training_manager
from backend.runners.schemas import TrainingConfig
from backend.sse import SSE_KEEPALIVE_CHUNK, EventBroker
from backend.utils import utc_now_iso


def _insert_dataset_and_job(tmp_path: Path, *, status: str = "running") -> tuple[str, str, Path]:
    ds_id = "ds-sse-race"
    job_id = "job-sse-race"
    work_dir = tmp_path / "runs" / job_id
    work_dir.mkdir(parents=True, exist_ok=True)
    now = utc_now_iso()
    config = TrainingConfig(
        name="sse-race-test",
        dataset_id=ds_id,
        base_model="sd15",
        steps=10,
        dry_run=True,
    )
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO datasets (id, name, trigger_word, modality, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (ds_id, "SSE Race Dataset", "ohwx", "image", now, now),
        )
        conn.execute(
            """
            INSERT INTO training_jobs (
                id, dataset_id, name, status, base_model, current_step, total_steps,
                config_json, work_dir, created_at, started_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                job_id,
                ds_id,
                config.name,
                status,
                config.base_model,
                0,
                config.steps,
                config.model_dump_json(),
                str(work_dir),
                now,
                now,
            ),
        )
        conn.commit()
    return ds_id, job_id, work_dir


def _parse_sse_json(frame: str) -> dict[str, Any]:
    assert frame.startswith("data: ")
    return json.loads(frame.removeprefix("data: ").strip())


@pytest.mark.anyio
async def test_training_subscribe_does_not_hang_when_job_completes_before_queue_registration(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _, job_id, _ = _insert_dataset_and_job(tmp_path, status="running")
    dummy_task = asyncio.create_task(asyncio.sleep(10))
    active = _ActiveJob(task=dummy_task)
    with training_manager._guard:
        training_manager._active[job_id] = active

    real_add_subscriber = active.broker.add_subscriber

    def _race_add_subscriber(queue: asyncio.Queue[dict[str, Any]]) -> None:
        # Simulate the job completing and broadcasting its terminal event right
        # between subscribe()'s initial DB read and broker queue registration.
        training_manager._update_job_fields(job_id, status="completed", finished_at=utc_now_iso())
        training_manager._broadcast(job_id, {"type": "status", "status": "completed"})
        real_add_subscriber(queue)

    monkeypatch.setattr(active.broker, "add_subscriber", _race_add_subscriber)

    frames: list[str] = []
    try:

        async def _consume() -> None:
            async for chunk in training_manager.subscribe(job_id):
                frames.append(chunk)

        await asyncio.wait_for(_consume(), timeout=1.5)
    finally:
        dummy_task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await dummy_task

    assert len(frames) >= 1
    first = _parse_sse_json(frames[0])
    assert first["type"] == "snapshot"
    assert first["job"]["status"] == "completed"
    assert active.broker.has_subscribers() is False


@pytest.mark.anyio
async def test_comparison_subscribe_does_not_hang_when_finalized_before_queue_registration(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _, job_id, work_dir = _insert_dataset_and_job(tmp_path, status="completed")
    dummy_task = asyncio.create_task(asyncio.sleep(10))
    state = TrainingComparisonState(
        job_id=job_id,
        status="running",
        prompts=["ohwx portrait"],
        checkpoint_filenames=[],
        items=[],
    )
    active = _ActiveComparison(state=state, work_dir=work_dir, task=dummy_task)
    with training_comparison_manager._guard:
        training_comparison_manager._active[job_id] = active

    real_add_subscriber = active.broker.add_subscriber

    def _race_add_subscriber(queue: asyncio.Queue[dict[str, Any]]) -> None:
        training_comparison_manager._finalize(active, "completed", message="Comparison complete.")
        real_add_subscriber(queue)

    monkeypatch.setattr(active.broker, "add_subscriber", _race_add_subscriber)

    frames: list[str] = []
    try:

        async def _consume() -> None:
            async for chunk in training_comparison_manager.subscribe(job_id):
                frames.append(chunk)

        await asyncio.wait_for(_consume(), timeout=1.5)
    finally:
        dummy_task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await dummy_task
        with training_comparison_manager._guard:
            training_comparison_manager._active.pop(job_id, None)

    assert len(frames) >= 1
    first = _parse_sse_json(frames[0])
    assert first["type"] == "snapshot"
    assert first["state"]["status"] == "completed"
    assert active.broker.has_subscribers() is False


@pytest.mark.anyio
async def test_comparison_subscribe_during_persist_waits_for_terminal_status_event(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _, job_id, work_dir = _insert_dataset_and_job(tmp_path, status="completed")
    dummy_task = asyncio.create_task(asyncio.sleep(10))
    state = TrainingComparisonState(
        job_id=job_id,
        status="running",
        prompts=["ohwx portrait"],
        checkpoint_filenames=[],
        items=[],
    )
    active = _ActiveComparison(
        state=state,
        work_dir=work_dir,
        task=dummy_task,
        loop=asyncio.get_running_loop(),
    )
    with training_comparison_manager._guard:
        training_comparison_manager._active[job_id] = active

    real_add_subscriber = active.broker.add_subscriber
    finish_task: asyncio.Task[None] | None = None

    async def _finish_finalize() -> None:
        await asyncio.sleep(0.02)
        with active.lock:
            active.state = active.state.model_copy(
                update={"status": "completed", "message": "Done."}
            )
        training_comparison_manager._broadcast_threadsafe(
            active,
            {"type": "status", "status": "completed", "message": "Done.", "error": None},
        )

    def _mid_finalize_add_subscriber(queue: asyncio.Queue[dict[str, Any]]) -> None:
        nonlocal finish_task
        # Simulate subscribing while persist_manifest/cleanup_old_runs are running:
        # finalized is True, yet active.state.status is intentionally still "running".
        with active.lock:
            active.finalized = True
        real_add_subscriber(queue)
        finish_task = asyncio.create_task(_finish_finalize())

    monkeypatch.setattr(active.broker, "add_subscriber", _mid_finalize_add_subscriber)

    frames: list[str] = []
    try:

        async def _consume() -> None:
            async for chunk in training_comparison_manager.subscribe(job_id):
                frames.append(chunk)

        await asyncio.wait_for(_consume(), timeout=1.5)
    finally:
        if finish_task is not None:
            await finish_task
        dummy_task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await dummy_task
        with training_comparison_manager._guard:
            training_comparison_manager._active.pop(job_id, None)

    parsed = [_parse_sse_json(frame) for frame in frames]
    assert len(parsed) == 2
    assert parsed[0]["type"] == "snapshot"
    assert parsed[0]["state"]["status"] == "running"
    assert parsed[1]["type"] == "status"
    assert parsed[1]["status"] == "completed"
    assert active.broker.has_subscribers() is False


@pytest.mark.anyio
async def test_event_broker_exits_cleanly_on_timeout_when_stop_when_empty_turns_true() -> None:
    broker = EventBroker()
    done = False
    chunks: list[str] = []

    async def _flip_done() -> None:
        await asyncio.sleep(0.01)
        nonlocal done
        done = True

    flipper = asyncio.create_task(_flip_done())
    try:
        async for chunk in broker.stream(
            initial_event={"type": "status", "status": "running"},
            stop_when_empty=lambda: done,
            keepalive_sec=0.05,
        ):
            chunks.append(chunk)
    finally:
        await flipper

    assert len(chunks) == 1
    assert _parse_sse_json(chunks[0]) == {"type": "status", "status": "running"}
    assert SSE_KEEPALIVE_CHUNK not in chunks


class _DummyWorkerManager(BaseDatasetWorkerManager[UpscaleJobStatus]):
    status_cls = UpscaleJobStatus
    worker_script = Path("unused.py")
    job_label = "dummy"
    manifest_prefix = "dummy"
    item_progress_verb = "Processed"


@pytest.mark.anyio
async def test_event_broker_delivers_pending_threadsafe_terminal_event() -> None:
    loop = asyncio.get_running_loop()
    broker = EventBroker(is_terminal=lambda e: e.get("type") == "done")
    state = {"done": False}
    chunks: list[str] = []

    async def _consume() -> None:
        async for chunk in broker.stream(
            initial_event={"type": "status", "status": {"status": "running"}},
            stop_on_event=lambda e: e.get("type") == "done",
            stop_when_empty=lambda: state["done"],
            keepalive_sec=1.0,
        ):
            chunks.append(chunk)
            parsed = _parse_sse_json(chunk)
            if parsed.get("type") == "item":
                # Simulate a worker thread setting terminal status and scheduling
                # the terminal event via call_soon_threadsafe before the stream loop
                # resumes after yielding the final item.
                state["done"] = True
                import threading

                t = threading.Thread(
                    target=broker.publish_threadsafe,
                    args=(loop, {"type": "done", "status": {"status": "completed"}}),
                )
                t.start()
                t.join()

    async def _publish_item() -> None:
        await asyncio.sleep(0.01)
        broker.publish({"type": "item", "item_id": "item-1"})

    publisher = asyncio.create_task(_publish_item())
    try:
        await asyncio.wait_for(_consume(), timeout=1.5)
    finally:
        await publisher

    parsed = [_parse_sse_json(c) for c in chunks if c.startswith("data: ")]
    types = [p["type"] for p in parsed]
    assert "item" in types
    assert "done" in types
    assert broker.has_subscribers() is False


@pytest.mark.anyio
async def test_worker_manager_subscribe_delivers_terminal_event_after_last_item_race() -> None:
    import threading

    loop = asyncio.get_running_loop()
    manager = _DummyWorkerManager()
    session = WorkerSession(
        status=UpscaleJobStatus(
            job_id="job-race-1",
            dataset_id="ds-race-1",
            status="running",
            processed=0,
            total=1,
        )
    )
    with manager._sessions_lock:
        manager._sessions["ds-race-1"] = session

    chunks: list[str] = []

    async def _consume() -> None:
        async for chunk in manager.subscribe("ds-race-1"):
            chunks.append(chunk)
            parsed = _parse_sse_json(chunk)
            if parsed.get("type") == "item":
                with session.lock:
                    session.status.status = "completed"
                    session.status.processed = 1
                    snap = session.status.model_dump()
                t = threading.Thread(
                    target=manager._broadcast_threadsafe,
                    args=(loop, session, {"type": "done", "status": snap}),
                )
                t.start()
                t.join()

    async def _publish_item() -> None:
        await asyncio.sleep(0.01)
        with session.lock:
            session.status.processed = 1
            snap = session.status.model_dump()
        manager._broadcast(session, {"type": "item", "item": {"id": "it-1"}, "status": snap})

    publisher = asyncio.create_task(_publish_item())
    try:
        await asyncio.wait_for(_consume(), timeout=1.5)
    finally:
        await publisher

    parsed = [_parse_sse_json(c) for c in chunks if c.startswith("data: ")]
    types = [p["type"] for p in parsed]
    assert types == ["status", "item", "done"]
    assert parsed[-1]["status"]["status"] == "completed"
    assert session.broker.has_subscribers() is False


@pytest.mark.anyio
async def test_worker_manager_subscribe_emits_final_status_if_completed_without_broadcast() -> None:
    manager = _DummyWorkerManager()
    session = WorkerSession(
        status=UpscaleJobStatus(
            job_id="job-no-bcast",
            dataset_id="ds-no-bcast",
            status="running",
            processed=0,
            total=1,
        )
    )
    with manager._sessions_lock:
        manager._sessions["ds-no-bcast"] = session

    chunks: list[str] = []

    async def _consume() -> None:
        async for chunk in manager.subscribe("ds-no-bcast"):
            chunks.append(chunk)
            parsed = _parse_sse_json(chunk)
            if parsed.get("type") == "item":
                with session.lock:
                    session.status.status = "completed"
                    session.status.processed = 1

    async def _publish_item() -> None:
        await asyncio.sleep(0.01)
        with session.lock:
            snap = session.status.model_dump()
        manager._broadcast(session, {"type": "item", "item": {"id": "it-1"}, "status": snap})

    publisher = asyncio.create_task(_publish_item())
    try:
        await asyncio.wait_for(_consume(), timeout=2.0)
    finally:
        await publisher

    parsed = [_parse_sse_json(c) for c in chunks if c.startswith("data: ")]
    assert parsed[0]["type"] == "status"
    assert parsed[1]["type"] == "item"
    assert parsed[-1]["type"] == "status"
    assert parsed[-1]["status"]["status"] == "completed"
    assert session.broker.has_subscribers() is False


@pytest.mark.anyio
async def test_worker_manager_subscribe_after_completion_returns_status_immediately() -> None:
    manager = _DummyWorkerManager()
    session = WorkerSession(
        status=UpscaleJobStatus(
            job_id="job-done",
            dataset_id="ds-done",
            status="completed",
            processed=2,
            total=2,
        )
    )
    with manager._sessions_lock:
        manager._sessions["ds-done"] = session

    chunks: list[str] = []

    async def _consume() -> None:
        async for chunk in manager.subscribe("ds-done"):
            chunks.append(chunk)

    await asyncio.wait_for(_consume(), timeout=1.0)
    assert len(chunks) == 1
    first = _parse_sse_json(chunks[0])
    assert first["type"] == "status"
    assert first["status"]["status"] == "completed"
    assert session.broker.has_subscribers() is False
