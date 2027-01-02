"""Subprocess execution loop for dataset worker managers."""

from __future__ import annotations

import asyncio
import json
import logging
import sqlite3
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import TYPE_CHECKING, Any

from backend.dataset.schemas import WorkerJobStatus
from backend.dataset.workers.worker_diagnosis import diagnose_dataset_worker_failure
from backend.dataset.workers.worker_progress import _PROGRESS_KEYWORDS, format_tqdm_status
from backend.dataset.workers.worker_runs import finish_dataset_worker_run
from backend.process_utils import terminate_process_tree
from backend.runners.hardware_monitor import PeakMemoryTracker
from backend.system.ml_runtime import format_exception

if TYPE_CHECKING:
    from backend.dataset.workers.worker_base import BaseDatasetWorkerManager, WorkerSession

_REPORTABLE_DATASET_TASKS = frozenset({"autotag", "autocrop", "upscale", "video_caption"})
_MAX_STDERR_LINES = 150
logger = logging.getLogger(__name__)


def _drain_stderr_stream[StatusT: WorkerJobStatus](
    manager: BaseDatasetWorkerManager[StatusT],
    loop: asyncio.AbstractEventLoop,
    session: WorkerSession[StatusT],
    proc: subprocess.Popen[str],
    stderr_lines: list[str],
) -> None:
    if proc.stderr is None:
        return
    try:
        for raw_err in proc.stderr:
            parts = [p.strip() for p in raw_err.replace("\r", "\n").splitlines() if p.strip()]
            for part in parts:
                stderr_lines.append(part)
                if len(stderr_lines) > _MAX_STDERR_LINES:
                    del stderr_lines[:-_MAX_STDERR_LINES]
                if any(kw in part for kw in _PROGRESS_KEYWORDS):
                    with session.lock:
                        if session.cancelled or session.status.status != "running":
                            continue
                        session.status.message = format_tqdm_status(part)
                        snap_inner = session.status.model_dump()
                    manager._broadcast_threadsafe(
                        loop, session, {"type": "status", "status": snap_inner}
                    )
    except (OSError, ValueError) as exc:
        logger.warning("Failed draining worker stderr stream: %s", exc)


def _handle_worker_event[StatusT: WorkerJobStatus](
    manager: BaseDatasetWorkerManager[StatusT],
    loop: asyncio.AbstractEventLoop,
    dataset_id: str,
    session: WorkerSession[StatusT],
    payload: dict[str, Any],
    context: Any,
) -> None:
    with session.lock:
        if session.cancelled or session.status.status != "running":
            return

    ev_type = payload.get("type")
    if ev_type == "status":
        with session.lock:
            if session.cancelled or session.status.status != "running":
                return
            session.status.message = str(payload.get("message", ""))
            snap = session.status.model_dump()
        manager._broadcast_threadsafe(loop, session, {"type": "status", "status": snap})
    elif ev_type == "item":
        updated = manager._handle_item_event(dataset_id, payload, context)
        with session.lock:
            if updated is not None:
                session.status.processed = int(payload.get("processed", 0))
                session.status.total = int(payload.get("total", session.status.total))
            if session.cancelled or session.status.status != "running":
                return
            session.status.message = (
                f"{manager.item_progress_verb} {session.status.processed}/{session.status.total}"
            )
            snap = session.status.model_dump()
        manager._broadcast_threadsafe(
            loop,
            session,
            {
                "type": "item",
                "item": updated.model_dump() if updated else None,
                "status": snap,
            },
        )
    elif ev_type == "error":
        err_msg = str(payload.get("message", "Unknown worker error"))
        with session.lock:
            if session.cancelled or session.status.status != "running":
                return
            session.status.error = err_msg
            session.status.status = "failed"
            session.status.message = err_msg
            snap = session.status.model_dump()
        manager._broadcast_threadsafe(loop, session, {"type": "error", "status": snap})
    elif ev_type == "done":
        with session.lock:
            if not session.cancelled and session.status.status != "failed":
                session.status.status = "completed"
                session.status.processed = int(payload.get("processed", session.status.processed))
                session.status.message = str(payload.get("message", "Done"))
                snap = session.status.model_dump()
            else:
                snap = None
        if snap is not None:
            manager._broadcast_threadsafe(loop, session, {"type": "done", "status": snap})


def _finalize_worker_run[StatusT: WorkerJobStatus](
    manager: BaseDatasetWorkerManager[StatusT],
    loop: asyncio.AbstractEventLoop,
    session: WorkerSession[StatusT],
    model_name: str,
    stderr_lines: list[str],
    started_mono: float,
    peak_vram_mb: int | None,
    peak_ram_mb: int | None,
) -> dict[str, Any]:
    duration_sec = max(0, min(604_800, int(round(time.monotonic() - started_mono))))
    with session.lock:
        run_id = session.status.job_id
        status_val = session.status.status
        processed = session.status.processed
        total = session.status.total
        err_msg = session.status.error

    diagnosis = None
    if manager.task_kind and status_val == "failed":
        diagnosis = diagnose_dataset_worker_failure(
            manager.task_kind,
            model_name,
            err_msg,
            stderr_lines,
        )
        if diagnosis is not None:
            with session.lock:
                session.status.diagnosis_code = diagnosis.code
                session.status.diagnosis_title = diagnosis.title

    if manager.task_kind and run_id:
        try:
            finish_dataset_worker_run(
                run_id=run_id,
                status=status_val,
                processed=processed,
                total=total,
                error_message=err_msg,
                diagnosis=diagnosis,
                stderr_lines=stderr_lines,
                peak_vram_mb=peak_vram_mb,
                peak_ram_mb=peak_ram_mb,
                duration_sec=duration_sec,
            )
        except (sqlite3.Error, OSError) as exc:
            logger.warning("Failed to persist finished dataset worker run %s: %s", run_id, exc)
        if manager.task_kind in _REPORTABLE_DATASET_TASKS and status_val in {
            "completed",
            "failed",
            "cancelled",
        }:
            from backend.runners.hw_reports import schedule_auto_dataset_hardware_report

            try:
                loop.call_soon_threadsafe(schedule_auto_dataset_hardware_report, run_id)
            except RuntimeError as exc:
                logger.warning(
                    "Failed to schedule dataset hardware report for run %s: %s", run_id, exc
                )

    with session.lock:
        return session.status.model_dump()


def run_worker_subprocess[StatusT: WorkerJobStatus](
    manager: BaseDatasetWorkerManager[StatusT],
    loop: asyncio.AbstractEventLoop,
    dataset_id: str,
    session: WorkerSession[StatusT],
    manifest_file: Path,
    model_name: str,
    context: Any,
) -> None:
    """Spawn a worker subprocess, stream its stdout/stderr, and finalize session status."""
    proc: subprocess.Popen[str] | None = None
    err_thread: threading.Thread | None = None
    tracker: PeakMemoryTracker | None = None
    stderr_lines: list[str] = []
    started_mono = time.monotonic()
    peak_vram_mb: int | None = None
    peak_ram_mb: int | None = None
    try:
        with session.lock:
            early_cancelled = session.cancelled
            if early_cancelled:
                session.status.status = "cancelled"
                session.status.message = manager.cancelled_message
        if early_cancelled:
            snap = _finalize_worker_run(
                manager, loop, session, model_name, stderr_lines, started_mono, None, None
            )
            manager._broadcast_threadsafe(loop, session, {"type": "status", "status": snap})
            return

        worker_py, env = manager._select_worker_python(model_name)
        creationflags = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0
        proc = subprocess.Popen(
            [worker_py, str(manager.worker_script), "--manifest", str(manifest_file)],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
            env=env,
            creationflags=creationflags,
        )

        with session.lock:
            if session.cancelled:
                session.process = None
                should_abort = True
            else:
                session.process = proc
                should_abort = False

        if should_abort:
            terminate_process_tree(proc)
            with session.lock:
                session.status.status = "cancelled"
                session.status.message = manager.cancelled_message
            snap = _finalize_worker_run(
                manager, loop, session, model_name, stderr_lines, started_mono, None, None
            )
            manager._broadcast_threadsafe(loop, session, {"type": "status", "status": snap})
            return

        if manager.task_kind and model_name not in manager.offline_models:
            active_proc = proc
            tracker = PeakMemoryTracker(
                interval_sec=1.5,
                pid_getter=lambda: active_proc.pid if active_proc.poll() is None else None,
            )
            tracker.start()

        err_thread = threading.Thread(
            target=_drain_stderr_stream,
            args=(manager, loop, session, proc, stderr_lines),
            daemon=True,
        )
        err_thread.start()

        assert proc.stdout is not None
        for raw_line in proc.stdout:
            line = raw_line.strip()
            if not line:
                continue
            try:
                payload = json.loads(line)
            except json.JSONDecodeError:
                continue
            if not isinstance(payload, dict):
                continue
            _handle_worker_event(manager, loop, dataset_id, session, payload, context)

        err_thread.join(timeout=2.0)
        stderr_text = "\n".join(stderr_lines).strip()
        rc = proc.wait()
        if tracker is not None:
            peak_vram_mb, peak_ram_mb = tracker.stop()
            tracker = None
        with session.lock:
            if session.cancelled:
                session.status.status = "cancelled"
                session.status.message = manager.cancelled_message
            elif rc != 0 and session.status.status == "running":
                session.status.status = "failed"
                session.status.error = stderr_text or f"Worker exited with code {rc}"
                session.status.message = session.status.error
            elif session.status.status == "running":
                session.status.status = "completed"
                session.status.message = manager.finished_message

        snap = _finalize_worker_run(
            manager,
            loop,
            session,
            model_name,
            stderr_lines,
            started_mono,
            peak_vram_mb,
            peak_ram_mb,
        )
        manager._broadcast_threadsafe(loop, session, {"type": "status", "status": snap})
    except Exception as exc:
        err = format_exception(exc)
        if tracker is not None:
            peak_vram_mb, peak_ram_mb = tracker.stop()
            tracker = None
        with session.lock:
            if session.cancelled:
                session.status.status = "cancelled"
                session.status.message = manager.cancelled_message
                event_type = "status"
            else:
                session.status.status = "failed"
                session.status.error = err
                session.status.message = err
                event_type = "error"
        snap = _finalize_worker_run(
            manager,
            loop,
            session,
            model_name,
            stderr_lines,
            started_mono,
            peak_vram_mb,
            peak_ram_mb,
        )
        manager._broadcast_threadsafe(loop, session, {"type": event_type, "status": snap})
    finally:
        if tracker is not None:
            try:
                tracker.stop()
            except (OSError, RuntimeError) as exc:
                logger.warning("Failed stopping worker peak memory tracker: %s", exc)
        if proc is not None:
            if proc.poll() is None:
                terminate_process_tree(proc)
            if proc.stdout is not None:
                try:
                    proc.stdout.close()
                except (OSError, ValueError) as exc:
                    logger.warning("Failed closing worker stdout pipe: %s", exc)
            if proc.stderr is not None:
                try:
                    proc.stderr.close()
                except (OSError, ValueError) as exc:
                    logger.warning("Failed closing worker stderr pipe: %s", exc)
        if err_thread is not None and err_thread.is_alive():
            err_thread.join(timeout=1.0)
        try:
            manager._cleanup_context(context)
        except (sqlite3.Error, OSError) as exc:
            logger.warning("Failed cleaning up worker context: %s", exc)
        with session.lock:
            session.process = None
        manifest_file.unlink(missing_ok=True)
