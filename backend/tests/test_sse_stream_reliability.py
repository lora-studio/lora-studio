from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Any

import pytest

from backend.db import get_conn
from backend.runners.compare import manager as compare_manager_mod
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


def test_comparison_finalize_updates_state_atomically_before_persist(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _, job_id, work_dir = _insert_dataset_and_job(tmp_path, status="completed")
    state = TrainingComparisonState(
        job_id=job_id,
        status="running",
        prompts=["ohwx portrait"],
        checkpoint_filenames=[],
        items=[],
    )
    active = _ActiveComparison(state=state, work_dir=work_dir)
    observed: list[tuple[bool, str]] = []

    def _spy_persist_manifest(_work_dir: Path, _snap: TrainingComparisonState) -> None:
        with active.lock:
            observed.append((active.finalized, active.state.status))

    monkeypatch.setattr(compare_manager_mod, "persist_manifest", _spy_persist_manifest)
    training_comparison_manager._finalize(active, "completed", message="Done.")

    assert observed == [(True, "completed")]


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
