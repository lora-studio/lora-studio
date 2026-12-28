"""Execute a local training job remotely on a connected LoRA Studio Headless GPU server."""

from __future__ import annotations

import asyncio
import contextlib
import json
import re
from pathlib import Path
from typing import TYPE_CHECKING, Any

from backend.dataset import service as dataset_service
from backend.path_safety import safe_subpath, validate_safe_segment
from backend.runners.ai_toolkit.storage import _now_iso
from backend.runners.hw_reports import (
    REMOTE_HW_SNAPSHOT_FILENAME,
    schedule_auto_hardware_report,
)
from backend.runners.remote.client import (
    RemoteApiError,
    download_remote_file,
    get_remote_training_job,
    iter_remote_sse,
    remote_request_json,
    start_remote_training_job,
    stop_remote_training_job,
    upload_dataset_zip,
)
from backend.runners.remote.config import get_remote_server_credentials
from backend.runners.schemas import TrainingConfig, TrainingPhase

if TYPE_CHECKING:
    from backend.runners.ai_toolkit.manager import TrainingManager, _ActiveJob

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


def _safe_artifact_filename(run_name: str, remote_filename: str | None) -> str:
    candidate = (remote_filename or "").strip()
    if candidate:
        stem = candidate[:-12] if candidate.lower().endswith(".safetensors") else candidate
    else:
        stem = run_name
    cleaned = re.sub(r"[^a-zA-Z0-9._-]+", "_", stem).strip("._-") or "lora"
    return f"{validate_safe_segment(cleaned, label='artifact filename')}.safetensors"


def _download_sample_if_new(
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
            "created_at": sample_obj.get("created_at") or _now_iso(),
        }
        with contextlib.suppress(RuntimeError):
            loop.call_soon_threadsafe(
                manager._broadcast, job_id, {"type": "sample", "sample": local_sample}
            )


def _relay_remote_job_events(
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
                        _download_sample_if_new(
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
                msg = event.get("phase_message")
                pct = event.get("phase_progress")
                with contextlib.suppress(RuntimeError):
                    loop.call_soon_threadsafe(
                        manager._set_phase,
                        job_id,
                        typed_phase,
                        str(msg) if msg is not None else None,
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
                _download_sample_if_new(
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


async def _fail_remote_job(manager: TrainingManager, job_id: str, err: str) -> None:
    manager._emit_log(job_id, f"[Error] {err}")
    await asyncio.to_thread(
        manager._update_job_fields,
        job_id,
        status="failed",
        error_message=err,
        finished_at=_now_iso(),
    )
    schedule_auto_hardware_report(job_id)
    manager._broadcast(job_id, {"type": "status", "status": "failed", "error": err})


def _capture_remote_hw_snapshot(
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


async def execute_remote_job(
    manager: TrainingManager,
    job_id: str,
    config: TrainingConfig,
    dataset_dir: Path,
    output_dir: Path,
    active: _ActiveJob,
) -> None:
    """Upload exported dataset, run training on a remote headless server, and pull outputs."""
    enabled, base_url, token, server_name = await asyncio.to_thread(get_remote_server_credentials)
    if not enabled or not base_url:
        await _fail_remote_job(
            manager,
            job_id,
            "Remote GPU server is not configured or enabled. "
            "Configure it in Settings -> Remote GPU.",
        )
        return

    target_label = server_name or base_url
    ds_summary = await asyncio.to_thread(dataset_service.get_dataset, config.dataset_id)
    ds_name = ds_summary.name if ds_summary else config.name
    ds_resolution = ds_summary.target_resolution if ds_summary else max(config.resolution or [1024])

    manager._set_phase(job_id, "starting", f"Uploading dataset to {target_label}...")
    manager._emit_log(job_id, f"[Remote] Uploading dataset archive to {base_url}...")
    try:
        remote_dataset_id = await asyncio.to_thread(
            upload_dataset_zip,
            base_url,
            token,
            dataset_dir,
            ds_name,
            config.trigger_word,
            ds_resolution,
            modality=ds_summary.modality if ds_summary else None,
        )
    except RemoteApiError as exc:
        await _fail_remote_job(
            manager, job_id, f"Dataset upload to remote server failed: {exc.detail}"
        )
        return

    with active.lock:
        if active.cancelled:
            await asyncio.to_thread(
                manager._update_job_fields, job_id, status="stopped", finished_at=_now_iso()
            )
            manager._broadcast(job_id, {"type": "status", "status": "stopped"})
            return

    remote_payload = config.model_dump(mode="json")
    remote_payload["dataset_id"] = remote_dataset_id
    # Clear engine override so remote server selects its own local backend and never recurses.
    remote_payload["engine"] = None
    remote_payload["ai_toolkit_path"] = None

    manager._set_phase(job_id, "starting", f"Starting remote training job on {target_label}...")
    try:
        started = await asyncio.to_thread(
            start_remote_training_job, base_url, token, remote_payload
        )
    except RemoteApiError as exc:
        await _fail_remote_job(manager, job_id, f"Failed starting remote job: {exc.detail}")
        return

    remote_job_id = str(started["id"])
    with active.lock:
        active.remote_url = base_url
        active.remote_token = token
        active.remote_job_id = remote_job_id
    with contextlib.suppress(OSError):
        meta_path = output_dir.parent / "remote_meta.json"
        meta_payload = json.dumps({"remote_job_id": remote_job_id, "base_url": base_url})
        await asyncio.to_thread(meta_path.write_text, meta_payload, "utf-8")
    remote_engine_name = str(started.get("engine") or "ai-toolkit")
    await asyncio.to_thread(
        _capture_remote_hw_snapshot,
        base_url,
        token,
        remote_job_id,
        remote_engine_name,
        output_dir.parent,
    )
    manager._emit_log(
        job_id,
        f"[Remote] Job {remote_job_id} started on {base_url} (engine: {remote_engine_name})",
    )

    samples_dir = output_dir / "samples"
    seen_samples: set[str] = set()
    loop = asyncio.get_running_loop()

    try:
        terminal_status, terminal_error = await asyncio.to_thread(
            _relay_remote_job_events,
            manager,
            loop,
            job_id,
            active,
            base_url,
            token,
            remote_job_id,
            samples_dir,
            seen_samples,
        )
    except RemoteApiError as exc:
        await _fail_remote_job(manager, job_id, f"Lost connection to remote job: {exc.detail}")
        return

    with active.lock:
        was_cancelled = active.cancelled

    if was_cancelled:
        with contextlib.suppress(RemoteApiError):
            await asyncio.to_thread(stop_remote_training_job, base_url, token, remote_job_id)

    remote_job: dict[str, Any] | None = None
    with contextlib.suppress(RemoteApiError):
        remote_job = await asyncio.to_thread(
            get_remote_training_job, base_url, token, remote_job_id
        )

    if remote_job:
        if terminal_status is None and remote_job.get("status") in (
            "completed",
            "stopped",
            "failed",
        ):
            terminal_status = str(remote_job["status"])
            terminal_error = (
                str(remote_job["error_message"]) if remote_job.get("error_message") else None
            )
        for s_obj in remote_job.get("samples") or ():
            if isinstance(s_obj, dict):
                await asyncio.to_thread(
                    _download_sample_if_new,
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

    local_artifact: Path | None = None
    if remote_job:
        remote_checkpoints = [
            cp
            for cp in (remote_job.get("checkpoints") or ())
            if isinstance(cp, dict) and cp.get("filename")
        ]
        if remote_checkpoints:
            manager._set_phase(job_id, "saving", "Downloading trained LoRA checkpoints...")
            for cp in remote_checkpoints:
                raw_name = str(cp["filename"]).strip()
                try:
                    safe_name = validate_safe_segment(raw_name, label="checkpoint filename")
                    dest_path = safe_subpath(output_dir, safe_name)
                except ValueError:
                    continue
                if not safe_name.lower().endswith(".safetensors"):
                    continue
                with contextlib.suppress(RemoteApiError):
                    downloaded = await asyncio.to_thread(
                        download_remote_file,
                        base_url,
                        token,
                        f"/api/training/jobs/{remote_job_id}/checkpoints/{safe_name}",
                        dest_path,
                        timeout=600.0,
                    )
                    if cp.get("is_final") or local_artifact is None:
                        local_artifact = downloaded
                    manager._emit_log(job_id, f"[Remote] Downloaded checkpoint to {dest_path.name}")
        if local_artifact is None and remote_job.get("has_artifact"):
            manager._set_phase(job_id, "saving", "Downloading trained LoRA artifact...")
            artifact_name = _safe_artifact_filename(
                config.name, remote_job.get("artifact_filename")
            )
            dest_path = safe_subpath(output_dir, artifact_name)
            with contextlib.suppress(RemoteApiError):
                local_artifact = await asyncio.to_thread(
                    download_remote_file,
                    base_url,
                    token,
                    f"/api/training/jobs/{remote_job_id}/export",
                    dest_path,
                    timeout=600.0,
                )
                manager._emit_log(job_id, f"[Remote] Downloaded LoRA artifact to {dest_path.name}")

    final_step = (
        int(remote_job.get("current_step", active.current_step))
        if remote_job
        else active.current_step
    )
    remote_peak_fields: dict[str, int] = {}
    if remote_job:
        raw_peak_vram = remote_job.get("peak_vram_mb")
        if isinstance(raw_peak_vram, (int, float)) and raw_peak_vram > 0:
            remote_peak_fields["peak_vram_mb"] = int(raw_peak_vram)
        raw_peak_ram = remote_job.get("peak_ram_mb")
        if isinstance(raw_peak_ram, (int, float)) and raw_peak_ram > 0:
            remote_peak_fields["peak_ram_mb"] = int(raw_peak_ram)

    if was_cancelled or terminal_status == "stopped":
        await asyncio.to_thread(
            manager._update_job_fields,
            job_id,
            status="stopped",
            current_step=final_step,
            output_path=str(local_artifact) if local_artifact else None,
            finished_at=_now_iso(),
            **remote_peak_fields,
        )
        schedule_auto_hardware_report(job_id)
        manager._broadcast(job_id, {"type": "status", "status": "stopped"})
    elif terminal_status == "completed":
        completed_step = (
            int(remote_job.get("current_step", config.steps)) if remote_job else config.steps
        )
        await asyncio.to_thread(
            manager._update_job_fields,
            job_id,
            status="completed",
            current_step=completed_step,
            output_path=str(local_artifact) if local_artifact else None,
            finished_at=_now_iso(),
            **remote_peak_fields,
        )
        schedule_auto_hardware_report(job_id)
        manager._broadcast(job_id, {"type": "status", "status": "completed"})
    else:
        if remote_peak_fields:
            await asyncio.to_thread(manager._update_job_fields, job_id, **remote_peak_fields)
        err = terminal_error or "Remote training job failed or disconnected unexpectedly."
        await _fail_remote_job(manager, job_id, err)


__all__ = ["execute_remote_job"]
