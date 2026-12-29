"""Remote training SSE event relay, sample syncing, and hardware snapshot capture."""

from __future__ import annotations

import asyncio
import contextlib
import json
import re
from pathlib import Path
from typing import TYPE_CHECKING, Any

from backend.path_safety import safe_subpath, validate_safe_segment
from backend.runners.ai_toolkit.log_parser import format_phase_message
from backend.runners.hw_reports import REMOTE_HW_SNAPSHOT_FILENAME
from backend.runners.remote.client import (
    RemoteApiError,
    download_remote_file,
    iter_remote_sse,
    remote_request_json,
)
from backend.runners.schemas import TrainingPhase
from backend.utils import utc_now_iso

if TYPE_CHECKING:
    from backend.runners.jobs.manager import TrainingManager, _ActiveJob

_PHASE_BY_NAME: dict[str, TrainingPhase] = {
    "exporting": "exporting",
    "starting": "starting",
    "downloading": "downloading",
    "loading_model": "loading_model",
    "caching": "caching",
    "training": "training",
    "sampling": "sampling",
    "saving": "saving",
}


def safe_artifact_filename(run_name: str, remote_filename: str | None) -> str:
    candidate = (remote_filename or "").strip()
    if candidate:
        stem = candidate[:-12] if candidate.lower().endswith(".safetensors") else candidate
    else:
        stem = run_name
    cleaned = re.sub(r"[^a-zA-Z0-9._-]+", "_", stem).strip("._-") or "lora"
    return f"{validate_safe_segment(cleaned, label='artifact filename')}.safetensors"


def download_sample_if_new(
    manager: TrainingManager,
    loop: asyncio.AbstractEventLoop,
    job_id: str,
    base_url: str,
    token: str | None,
    remote_job_id: str,
    samples_dir: Path,
    sample_obj: dict[str, Any],
    seen_samples: set[str],
) -> None:
    raw_name = str(sample_obj.get("filename") or "").strip()
    if not raw_name or raw_name in seen_samples:
        return
    try:
        safe_name = validate_safe_segment(raw_name, label="sample filename")
        dest = safe_subpath(samples_dir, safe_name)
    except ValueError:
        return

    with contextlib.suppress(RemoteApiError, OSError):
        download_remote_file(
            base_url,
            token,
            f"/api/training/jobs/{remote_job_id}/samples/{safe_name}",
            dest,
            timeout=60.0,
        )
        seen_samples.add(raw_name)
        raw_media_type = sample_obj.get("media_type")
        media_type = (
            raw_media_type
            if raw_media_type in ("image", "video")
            else ("video" if Path(safe_name).suffix.lower() in {".mp4", ".webm"} else "image")
        )
        local_sample = {
            "filename": safe_name,
            "step": sample_obj.get("step"),
            "url": f"/api/training/jobs/{job_id}/samples/{safe_name}",
            "media_type": media_type,
            "created_at": sample_obj.get("created_at") or utc_now_iso(),
        }
        with contextlib.suppress(RuntimeError):
            loop.call_soon_threadsafe(
                manager._broadcast, job_id, {"type": "sample", "sample": local_sample}
            )


def relay_remote_job_events(
    manager: TrainingManager,
    loop: asyncio.AbstractEventLoop,
    job_id: str,
    active: _ActiveJob,
    base_url: str,
    token: str | None,
    remote_job_id: str,
    samples_dir: Path,
    seen_samples: set[str],
) -> tuple[str | None, str | None]:
    """Subscribe to remote SSE stream cleanly until terminal state or local cancellation."""
    terminal_status: str | None = None
    terminal_error: str | None = None
    seen_steps: set[int] = set()
    seen_snapshot = False

    def _is_cancelled() -> bool:
        with active.lock:
            return active.cancelled

    for event in iter_remote_sse(
        base_url,
        token,
        f"/api/training/jobs/{remote_job_id}/stream",
        stop_check=_is_cancelled,
    ):
        ev_type = event.get("type")
        if ev_type == "snapshot":
            if not seen_snapshot:
                seen_snapshot = True
                for line in event.get("logs") or ():
                    if isinstance(line, str) and line:
                        with contextlib.suppress(RuntimeError):
                            loop.call_soon_threadsafe(manager._emit_log, job_id, line)
            job_obj = event.get("job")
            if isinstance(job_obj, dict):
                for m_obj in job_obj.get("metrics") or ():
                    if not isinstance(m_obj, dict):
                        continue
                    step = int(m_obj.get("step", 0))
                    if step in seen_steps:
                        continue
                    seen_steps.add(step)
                    manager._record_metric(
                        job_id,
                        step=step,
                        total_steps=int(job_obj.get("total_steps") or 0),
                        loss=float(m_obj.get("loss", 0.0)),
                        lr=m_obj.get("learning_rate"),
                        steps_per_sec=m_obj.get("steps_per_sec"),
                    )
                for s_obj in job_obj.get("samples") or ():
                    if isinstance(s_obj, dict):
                        download_sample_if_new(
                            manager,
                            loop,
                            job_id,
                            base_url,
                            token,
                            remote_job_id,
                            samples_dir,
                            s_obj,
                            seen_samples,
                        )
                snap_status = job_obj.get("status")
                if snap_status in ("completed", "stopped", "failed"):
                    terminal_status = str(snap_status)
                    terminal_error = (
                        str(job_obj["error_message"]) if job_obj.get("error_message") else None
                    )
                    break

        elif ev_type == "log":
            line = event.get("line")
            if isinstance(line, str) and line:
                with contextlib.suppress(RuntimeError):
                    loop.call_soon_threadsafe(manager._emit_log, job_id, line)

        elif ev_type == "phase":
            phase = event.get("phase")
            typed_phase = _PHASE_BY_NAME.get(phase) if isinstance(phase, str) else None
            if typed_phase is not None:
                raw_msg = event.get("phase_message")
                cleaned_msg = format_phase_message(str(raw_msg)) if raw_msg is not None else ""
                msg = cleaned_msg or None
                pct = event.get("phase_progress")
                with contextlib.suppress(RuntimeError):
                    loop.call_soon_threadsafe(
                        manager._set_phase,
                        job_id,
                        typed_phase,
                        msg,
                        int(pct) if pct is not None else None,
                    )

        elif ev_type == "metric":
            metric_obj = event.get("metric")
            if isinstance(metric_obj, dict):
                step = int(metric_obj.get("step", 0))
                total_steps = int(event.get("total_steps") or 0)
                if step not in seen_steps:
                    seen_steps.add(step)
                    point = manager._record_metric(
                        job_id,
                        step=step,
                        total_steps=total_steps,
                        loss=float(metric_obj.get("loss", 0.0)),
                        lr=metric_obj.get("learning_rate"),
                        steps_per_sec=metric_obj.get("steps_per_sec"),
                    )
                    with active.lock:
                        active.current_step = step
                    with contextlib.suppress(RuntimeError):
                        loop.call_soon_threadsafe(
                            manager._set_phase, job_id, "training", None, None
                        )
                        loop.call_soon_threadsafe(
                            manager._broadcast,
                            job_id,
                            {
                                "type": "metric",
                                "metric": point.model_dump(),
                                "current_step": step,
                                "total_steps": total_steps,
                                "steps_per_sec": metric_obj.get("steps_per_sec"),
                            },
                        )

        elif ev_type == "sample":
            sample_obj = event.get("sample")
            if isinstance(sample_obj, dict):
                download_sample_if_new(
                    manager,
                    loop,
                    job_id,
                    base_url,
                    token,
                    remote_job_id,
                    samples_dir,
                    sample_obj,
                    seen_samples,
                )

        elif ev_type == "status":
            st = event.get("status")
            if st in ("completed", "stopped", "failed"):
                terminal_status = str(st)
                terminal_error = str(event["error"]) if event.get("error") else None
                break

        elif ev_type == "error":
            terminal_status = "failed"
            terminal_error = str(event.get("error") or "Remote stream reported an error.")
            break

    return terminal_status, terminal_error


def capture_remote_hw_snapshot(
    base_url: str,
    token: str | None,
    remote_job_id: str,
    remote_engine: str,
    work_dir: Path,
) -> None:
    """Best-effort capture of remote server hardware info for optional report submission."""
    remote_version: str | None = None
    system_info: dict[str, Any] | None = None
    engine_health: dict[str, Any] | None = None

    with contextlib.suppress(RemoteApiError, Exception):
        health_raw = remote_request_json(base_url, None, "GET", "/api/health", timeout=6.0)
        if isinstance(health_raw, dict) and health_raw.get("version"):
            remote_version = str(health_raw["version"])

    with contextlib.suppress(RemoteApiError, Exception):
        sys_raw = remote_request_json(base_url, token, "GET", "/api/system/info", timeout=8.0)
        if isinstance(sys_raw, dict):
            system_info = sys_raw

    with contextlib.suppress(RemoteApiError, Exception):
        presets_raw = remote_request_json(
            base_url, token, "GET", "/api/training/presets", timeout=8.0
        )
        if isinstance(presets_raw, dict) and isinstance(presets_raw.get("engine_health"), dict):
            engine_health = presets_raw["engine_health"]

    if system_info is None:
        return

    snapshot = {
        "remote_job_id": remote_job_id,
        "remote_version": remote_version,
        "remote_engine": remote_engine,
        "system_info": system_info,
        "engine_health": engine_health,
    }
    with contextlib.suppress(OSError):
        (work_dir / REMOTE_HW_SNAPSHOT_FILENAME).write_text(
            json.dumps(snapshot, indent=2),
            encoding="utf-8",
        )
