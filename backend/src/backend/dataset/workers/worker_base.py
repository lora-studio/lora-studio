"""Shared lifecycle and SSE streaming base for isolated dataset subprocess workers."""

from __future__ import annotations

import asyncio
import json
import logging
import os
import sqlite3
import subprocess
import sys
import threading
import uuid
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from backend.config import get_ml_python, get_staging_cache_dir
from backend.dataset.schemas import DatasetItem, WorkerJobStatus
from backend.dataset.workers.worker_progress import format_tqdm_status
from backend.dataset.workers.worker_runner import run_worker_subprocess
from backend.path_safety import safe_subpath
from backend.process_utils import strip_inherited_python_env, terminate_process_tree
from backend.sse import EventBroker, format_sse_data
from backend.system.gpu.amd import apply_rocm_runtime_env, get_primary_amd_architecture
from backend.system.ml_runtime import inspect_ml_venv
from backend.system.settings import build_hf_env

logger = logging.getLogger(__name__)


def _is_worker_terminal_event(event: dict[str, Any]) -> bool:
    status_payload = event.get("status")
    return event.get("type") in ("done", "error") or (
        isinstance(status_payload, dict)
        and status_payload.get("status") in ("completed", "cancelled", "failed")
    )


@dataclass
class WorkerSession[StatusT: WorkerJobStatus]:
    status: StatusT
    process: subprocess.Popen[str] | None = None
    subscribers: set[asyncio.Queue[dict[str, Any]]] = field(default_factory=set)
    cancelled: bool = False
    lock: threading.Lock = field(default_factory=threading.Lock)
    broker: EventBroker = field(init=False)

    def __post_init__(self) -> None:
        self.broker = EventBroker(
            subscribers=self.subscribers,
            is_terminal=_is_worker_terminal_event,
        )


class BaseDatasetWorkerManager[StatusT: WorkerJobStatus]:
    """Thread-safe subprocess worker manager with concurrent stderr draining and SSE streaming."""

    status_cls: type[StatusT]
    worker_script: Path
    job_label: str
    manifest_prefix: str
    item_progress_verb: str
    task_kind: str = ""
    offline_models: frozenset[str] = frozenset({"heuristic"})
    cancelled_message: str = "Job cancelled and VRAM released."
    finished_message: str = "Job finished."

    def __init__(self) -> None:
        self._sessions: dict[str, WorkerSession[StatusT]] = {}
        self._sessions_lock = threading.Lock()

    def get_status(self, dataset_id: str) -> StatusT:
        with self._sessions_lock:
            session = self._sessions.get(dataset_id)
        if session is None:
            return self.status_cls(dataset_id=dataset_id, status="idle")
        with session.lock:
            return session.status.model_copy()

    def _status_dump(self, session: WorkerSession[StatusT]) -> dict[str, Any]:
        with session.lock:
            return session.status.model_dump()

    def _broadcast(self, session: WorkerSession[StatusT], event: dict[str, Any]) -> None:
        session.broker.publish(event)

    def _broadcast_threadsafe(
        self,
        loop: asyncio.AbstractEventLoop,
        session: WorkerSession[StatusT],
        event: dict[str, Any],
    ) -> None:
        session.broker.publish_threadsafe(loop, event)

    def _select_worker_python(self, model_name: str) -> tuple[str, dict[str, str]]:
        env = build_hf_env(os.environ.copy())
        env["PYTHONIOENCODING"] = "utf-8"
        env["PYTHONUNBUFFERED"] = "1"
        if model_name not in self.offline_models:
            ml_py = get_ml_python()
            if ml_py is not None:
                # Isolate Python 3.12 ml-venv from the backend's Python 3.14 .venv.
                strip_inherited_python_env(env)
                is_rocm = bool(inspect_ml_venv().get("torch_rocm_available"))
                amd_arch = (
                    get_primary_amd_architecture()
                    if is_rocm and sys.platform.startswith("linux")
                    else None
                )
                apply_rocm_runtime_env(env, is_amd_rocm=is_rocm, gpu_architecture=amd_arch)
                return str(ml_py), env
        return sys.executable, env

    def _check_not_running(self, dataset_id: str) -> None:
        with self._sessions_lock:
            existing = self._sessions.get(dataset_id)
        if existing is not None:
            with existing.lock:
                if existing.status.status == "running" and not existing.cancelled:
                    raise RuntimeError(
                        f"A {self.job_label} job is already running for this dataset"
                    )

    def _complete_empty(self, dataset_id: str, model_name: str, message: str) -> StatusT:
        job_id = uuid.uuid4().hex[:10]
        status = self.status_cls(
            job_id=job_id,
            dataset_id=dataset_id,
            status="completed",
            model=model_name,
            processed=0,
            total=0,
            message=message,
        )
        session = WorkerSession(status=status)
        with self._sessions_lock:
            self._sessions[dataset_id] = session
        return status.model_copy()

    async def _launch_worker(
        self,
        *,
        dataset_id: str,
        job_id: str,
        model_name: str,
        total: int,
        start_message: str,
        manifest: dict[str, Any],
        context: Any = None,
        profile: dict[str, Any] | None = None,
    ) -> StatusT:
        manifest_file = safe_subpath(
            get_staging_cache_dir(), f"{self.manifest_prefix}_{job_id}.json"
        )
        manifest_payload = json.dumps(manifest, ensure_ascii=False)
        await asyncio.to_thread(manifest_file.write_text, manifest_payload, "utf-8")

        status = self.status_cls(
            job_id=job_id,
            dataset_id=dataset_id,
            status="running",
            model=model_name,
            processed=0,
            total=total,
            message=start_message,
        )
        session = WorkerSession(status=status)
        conflict = False
        with self._sessions_lock:
            existing = self._sessions.get(dataset_id)
            if existing is not None:
                with existing.lock:
                    if existing.status.status == "running" and not existing.cancelled:
                        conflict = True
            if not conflict:
                self._sessions[dataset_id] = session
        if conflict:
            await asyncio.to_thread(manifest_file.unlink, missing_ok=True)
            raise RuntimeError(f"A {self.job_label} job is already running for this dataset")

        if self.task_kind:
            from backend.dataset.workers.worker_runs import create_dataset_worker_run

            try:
                await asyncio.to_thread(
                    create_dataset_worker_run,
                    run_id=job_id,
                    dataset_id=dataset_id,
                    task=self.task_kind,
                    model=model_name,
                    total=total,
                    profile=profile,
                )
            except (sqlite3.Error, OSError) as exc:
                logger.warning("Failed to record dataset worker run %s: %s", job_id, exc)

        loop = asyncio.get_running_loop()
        thread = threading.Thread(
            target=self._run_worker_thread,
            args=(loop, dataset_id, session, manifest_file, model_name, context),
            daemon=True,
            name=f"{self.manifest_prefix}-{job_id}",
        )
        try:
            thread.start()
        except Exception:
            await asyncio.to_thread(manifest_file.unlink, missing_ok=True)
            with session.lock:
                session.status.status = "failed"
                session.status.error = "Failed to start worker thread"
                session.status.message = "Failed to start worker thread"
            raise
        return status.model_copy()

    def _handle_item_event(
        self,
        dataset_id: str,
        payload: dict[str, Any],
        context: Any,
    ) -> DatasetItem | None:
        raise NotImplementedError

    def _cleanup_context(self, context: Any) -> None:
        """Optional hook called in finally after the worker subprocess finishes or is cancelled."""

    def _run_worker_thread(
        self,
        loop: asyncio.AbstractEventLoop,
        dataset_id: str,
        session: WorkerSession[StatusT],
        manifest_file: Path,
        model_name: str,
        context: Any,
    ) -> None:
        run_worker_subprocess(self, loop, dataset_id, session, manifest_file, model_name, context)

    def list_active_sessions(self) -> list[StatusT]:
        with self._sessions_lock:
            sessions = list(self._sessions.values())
        active: list[StatusT] = []
        for session in sessions:
            with session.lock:
                if session.status.status == "running" and not session.cancelled:
                    active.append(session.status.model_copy())
        return active

    async def stop_all_active(self) -> int:
        with self._sessions_lock:
            items = list(self._sessions.items())
        active_ids: list[str] = []
        for ds_id, session in items:
            with session.lock:
                if session.status.status == "running" and not session.cancelled:
                    active_ids.append(ds_id)
        for ds_id in active_ids:
            await self.stop(ds_id)
        return len(active_ids)

    async def stop(self, dataset_id: str) -> StatusT:
        with self._sessions_lock:
            session = self._sessions.get(dataset_id)
        if session is None:
            return self.status_cls(dataset_id=dataset_id, status="idle")
        with session.lock:
            if session.status.status != "running":
                return session.status.model_copy()
            session.cancelled = True
            proc = session.process
        if proc is not None and proc.poll() is None:
            await asyncio.to_thread(terminate_process_tree, proc, 5.0)
        with session.lock:
            if session.status.status == "running":
                session.status.status = "cancelled"
                session.status.message = self.cancelled_message
            snap = session.status.model_dump()
            status_copy = session.status.model_copy()
        self._broadcast(session, {"type": "status", "status": snap})
        return status_copy

    async def stop_and_clear(self, dataset_id: str) -> None:
        await self.stop(dataset_id)
        with self._sessions_lock:
            self._sessions.pop(dataset_id, None)

    def clear_sessions(self) -> None:
        with self._sessions_lock:
            self._sessions.clear()

    async def subscribe(self, dataset_id: str) -> AsyncIterator[str]:
        with self._sessions_lock:
            session = self._sessions.get(dataset_id)
        if session is None:
            idle = self.status_cls(dataset_id=dataset_id, status="idle")
            yield format_sse_data({"type": "status", "status": idle.model_dump()})
            return

        def _initial_event() -> tuple[dict[str, Any], bool]:
            with session.lock:
                snap = session.status.model_dump()
                is_done = session.status.status in ("completed", "cancelled", "failed")
            return {"type": "status", "status": snap}, is_done

        def _is_done() -> bool:
            with session.lock:
                return session.status.status in ("completed", "cancelled", "failed")

        async for chunk in session.broker.stream(
            initial_event=_initial_event,
            stop_on_event=_is_worker_terminal_event,
            stop_when_empty=_is_done,
            final_event=lambda: {"type": "status", "status": self._status_dump(session)},
            maxsize=256,
        ):
            yield chunk


__all__ = ["BaseDatasetWorkerManager", "WorkerSession", "format_tqdm_status"]
